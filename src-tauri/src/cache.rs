use crate::media::{Result, BLOCK};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::SystemTime,
};

// Serialize metadata changes. Never hold the directory lock during a network read.
static DIRECTORY: Mutex<()> = Mutex::new(());
static LOADS: [Mutex<()>; 32] = [const { Mutex::new(()) }; 32];

pub struct Cache {
    root: PathBuf,
    key: String,
    budget: u64,
}
impl Cache {
    pub fn new(root: PathBuf, parts: &[&str], budget: u64) -> Self {
        let mut hash = Sha256::new();
        for part in parts {
            hash.update((part.len() as u64).to_be_bytes());
            hash.update(part.as_bytes());
        }
        Self {
            root,
            key: hash.finalize().iter().map(|b| format!("{b:02x}")).collect(),
            budget,
        }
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
    fn write(&self, path: &Path, data: &[u8]) -> std::io::Result<()> {
        let _guard = DIRECTORY.lock().unwrap();
        fs::create_dir_all(&self.root)?;
        let mut entries = Vec::new();
        let mut total = data.len() as u64 + 32;
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            let p = entry.path();
            if !entry.file_type()?.is_file() {
                continue;
            }
            if p == path || p.extension().is_some_and(|e| e == "part") {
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
        if total > self.budget {
            return Ok(());
        }
        let tmp = path.with_extension("part");
        let mut f = fs::File::create_new(&tmp)?;
        f.write_all(&Sha256::digest(data))?;
        f.write_all(data)?;
        f.sync_data()?;
        drop(f);
        fs::rename(tmp, path)
    }
    pub fn load(&self, offset: u64, fetch: impl FnOnce() -> Result<Vec<u8>>) -> Result<Vec<u8>> {
        let _guard = LOADS[((offset / BLOCK) % 32) as usize].lock().unwrap();
        let path = self.path(offset);
        if let Some(data) = self.read(&path) {
            return Ok(data);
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
}
