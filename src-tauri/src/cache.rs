use crate::media::{Result, BLOCK};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, Weak,
    },
    time::SystemTime,
};

// Serialize metadata changes. Never hold the directory lock during a network read.
static DIRECTORY: Mutex<()> = Mutex::new(());
// Exact paths avoid blocking a seek 32 MiB away behind an unrelated network read.
static LOADS: Mutex<Vec<(PathBuf, Weak<Mutex<()>>)>> = Mutex::new(Vec::new());

fn block_lock(path: &Path) -> Arc<Mutex<()>> {
    let mut loads = LOADS.lock().unwrap();
    loads.retain(|(_, lock)| lock.strong_count() > 0);
    if let Some(lock) = loads
        .iter()
        .find(|(p, _)| p == path)
        .and_then(|(_, lock)| lock.upgrade())
    {
        return lock;
    }
    let lock = Arc::new(Mutex::new(()));
    loads.push((path.to_owned(), Arc::downgrade(&lock)));
    lock
}

pub struct Cache {
    root: PathBuf,
    key: String,
    budget: u64,
    revoked: AtomicBool,
}
impl Cache {
    pub fn new(root: PathBuf, parts: &[&str], budget: u64) -> Self {
        let mut hash = Sha256::new();
        for part in parts {
            hash.update((part.len() as u64).to_be_bytes());
            hash.update(part.as_bytes());
        }
        let cache = Self {
            root,
            key: hash.finalize().iter().map(|b| format!("{b:02x}")).collect(),
            budget,
            revoked: AtomicBool::new(false),
        };
        let _guard = DIRECTORY.lock().unwrap();
        let _ = cache.prune(None, 0);
        cache
    }
    fn path(&self, offset: u64) -> PathBuf {
        self.root.join(format!("{}-{offset}.block", self.key))
    }
    fn read(&self, path: &Path) -> Option<Vec<u8>> {
        let meta = fs::symlink_metadata(path).ok()?;
        if !meta.is_file() || meta.len() <= 32 || meta.len() > BLOCK + 32 {
            return None;
        }
        let data = fs::read(path).ok()?;
        let (digest, body) = data.split_at_checked(32)?;
        if Sha256::digest(body)[..] != *digest {
            return None;
        }
        let _ = fs::OpenOptions::new()
            .write(true)
            .open(path)
            .and_then(|file| file.set_modified(SystemTime::now()));
        Some(body.to_vec())
    }
    // Caller holds DIRECTORY. Reconcile the budget on open even on a warm cache.
    fn prune(&self, replace: Option<&Path>, mut total: u64) -> std::io::Result<()> {
        let mut entries = Vec::new();
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            let p = entry.path();
            if !entry.file_type()?.is_file() {
                continue;
            }
            if Some(p.as_path()) == replace || p.extension().is_some_and(|e| e == "part") {
                fs::remove_file(p)?;
                continue;
            }
            if p.extension().is_some_and(|e| e == "block") {
                let m = entry.metadata()?;
                total += m.len();
                entries.push((m.modified()?, p, m.len()))
            }
        }
        entries.sort_unstable();
        for (_, p, len) in entries {
            if total <= self.budget {
                break;
            }
            fs::remove_file(p)?;
            total -= len;
        }
        Ok(())
    }
    pub fn revoke(&self) {
        self.revoked.store(true, Ordering::Release);
        let _guard = DIRECTORY.lock().unwrap();
        let prefix = format!("{}-", self.key);
        if let Ok(entries) = fs::read_dir(&self.root) {
            for entry in entries.flatten() {
                let path = entry.path();
                if entry.file_name().to_string_lossy().starts_with(&prefix)
                    && path
                        .extension()
                        .is_some_and(|e| e == "block" || e == "part")
                {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }
    fn write(&self, path: &Path, data: &[u8]) -> std::io::Result<()> {
        let _guard = DIRECTORY.lock().unwrap();
        let bytes = data.len() as u64 + 32;
        if bytes > self.budget || self.revoked.load(Ordering::Acquire) {
            return Ok(());
        }
        fs::create_dir_all(&self.root)?;
        self.prune(Some(path), bytes)?;
        let tmp = path.with_extension("part");
        let mut f = fs::File::create_new(&tmp)?;
        let written = f
            .write_all(&Sha256::digest(data))
            .and_then(|_| f.write_all(data))
            .and_then(|_| f.sync_data());
        drop(f);
        let saved = written.and_then(|_| fs::rename(&tmp, path));
        if saved.is_err() {
            let _ = fs::remove_file(tmp);
        }
        saved
    }
    pub fn load(&self, offset: u64, fetch: impl FnOnce() -> Result<Vec<u8>>) -> Result<Vec<u8>> {
        let path = self.path(offset);
        let lock = block_lock(&path);
        let _guard = lock.lock().unwrap();
        if self.revoked.load(Ordering::Acquire) {
            return Err("permission");
        }
        if self.budget > 0 {
            if let Some(data) = self.read(&path) {
                return Ok(data);
            }
        }
        let data = fetch()?;
        // A full or read-only cache must not interrupt online playback.
        if !data.is_empty() && data.len() <= BLOCK as usize {
            let _ = self.write(&path, &data);
        }
        Ok(data)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolation_eviction_corruption() {
        let dir = std::env::temp_dir().join(format!("replay-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let c = Cache::new(dir.clone(), &["u", "p", "f", "1"], 70);
        c.load(0, || Ok(vec![1])).unwrap();
        assert_eq!(c.load(0, || panic!()).unwrap(), vec![1]);
        for parts in [
            ["v", "p", "f", "1"],
            ["u", "q", "f", "1"],
            ["u", "p", "f", "2"],
        ] {
            assert!(Cache::new(dir.clone(), &parts, 70)
                .load(0, || Err("miss"))
                .is_err())
        }
        fs::write(c.path(0), [0; 33]).unwrap();
        assert_eq!(c.load(0, || Ok(vec![2])).unwrap(), vec![2]);
        c.load(BLOCK, || Ok(vec![3; 10])).unwrap();
        assert!(!c.path(0).exists());
        fs::remove_dir_all(dir).unwrap()
    }

    #[test]
    fn cold_concurrent_then_warm_seek() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            Barrier,
        };
        let dir = std::env::temp_dir().join(format!("replay-concurrent-{}", std::process::id()));
        let c = Cache::new(dir.clone(), &["u", "p", "f", "1"], BLOCK);
        let calls = AtomicUsize::new(0);
        let start = Barrier::new(3);
        std::thread::scope(|scope| {
            for _ in 0..3 {
                scope.spawn(|| {
                    start.wait();
                    let data = c
                        .load(BLOCK, || {
                            calls.fetch_add(1, Ordering::Relaxed);
                            std::thread::sleep(std::time::Duration::from_millis(20));
                            Ok(vec![7; 1000])
                        })
                        .unwrap();
                    assert_eq!(data, vec![7; 1000]);
                });
            }
        });
        assert_eq!(calls.load(Ordering::Relaxed), 1);
        let reopened = Cache::new(dir.clone(), &["u", "p", "f", "1"], BLOCK);
        assert_eq!(reopened.load(BLOCK, || panic!()).unwrap(), vec![7; 1000]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unrelated_seek_never_queues_behind_a_slow_read() {
        let c = Cache::new(std::env::temp_dir().join("replay-no-disk"), &["seek"], 0);
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::scope(|scope| {
            let result = c.load(0, || {
                scope.spawn(|| tx.send(c.load(32 * BLOCK, || Ok(vec![42]))).unwrap());
                rx.recv_timeout(std::time::Duration::from_secs(1)).unwrap()
            });
            assert_eq!(result, Ok(vec![42]));
        });
    }

    #[test]
    fn opening_prunes_interrupted_writes_and_respects_smaller_budget() {
        let dir = std::env::temp_dir().join(format!("replay-budget-{}", std::process::id()));
        let c = Cache::new(dir.clone(), &["u"], BLOCK);
        c.load(0, || Ok(vec![1])).unwrap();
        let part = c.path(BLOCK).with_extension("part");
        fs::write(&part, [1]).unwrap();
        let reopened = Cache::new(dir.clone(), &["u"], 0);
        assert!(!part.exists());
        assert!(!c.path(0).exists());
        assert_eq!(reopened.load(0, || Ok(vec![2])), Ok(vec![2]));
        assert!(!c.path(0).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn revocation_stops_late_writes_without_crossing_profiles() {
        let dir = std::env::temp_dir().join(format!("replay-revoke-{}", std::process::id()));
        let revoked = Cache::new(dir.clone(), &["u", "p", "f", "1"], BLOCK);
        let other = Cache::new(dir.clone(), &["u", "q", "f", "1"], BLOCK);
        revoked.load(0, || Ok(vec![1])).unwrap();
        other.load(0, || Ok(vec![2])).unwrap();
        revoked.revoke();
        revoked.write(&revoked.path(BLOCK), &[3]).unwrap();
        assert!(!revoked.path(0).exists());
        assert!(!revoked.path(BLOCK).exists());
        assert_eq!(revoked.load(0, || panic!()), Err("permission"));
        assert_eq!(other.load(0, || panic!()), Ok(vec![2]));
        fs::remove_dir_all(dir).unwrap();
    }
}
