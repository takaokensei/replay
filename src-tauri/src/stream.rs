use crate::{
    cache::Cache,
    media::{interval, Drive, Result, BLOCK},
};
use std::{
    io::{self, Read},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::Manager;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

#[derive(Default)]
pub struct Sessions(Mutex<Option<(String, Arc<AtomicBool>)>>);

pub trait Source: Send + Sync {
    fn size(&self) -> u64;
    fn block(&self, offset: u64, stop: &AtomicBool) -> Result<Vec<u8>>;
}
struct Online(Drive, Cache);
impl Source for Online {
    fn size(&self) -> u64 {
        self.0.size
    }
    fn block(&self, offset: u64, stop: &AtomicBool) -> Result<Vec<u8>> {
        let result = self.1.load(offset, || self.0.block(offset, stop));
        match result {
            Err("permission" | "unavailable") => {
                stop.store(true, Ordering::Release);
                self.1.revoke();
            }
            Err("expired") => stop.store(true, Ordering::Release),
            _ => {}
        }
        result
    }
}

struct Body {
    source: Arc<dyn Source>,
    stop: Arc<AtomicBool>,
    position: u64,
    end: u64,
    bytes: Vec<u8>,
}
impl Read for Body {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if self.position > self.end || out.is_empty() {
            return Ok(0);
        }
        if self.stop.load(Ordering::Acquire) {
            return Err(io::Error::other("closed"));
        }
        let index = (self.position % BLOCK) as usize;
        if self.bytes.is_empty() {
            self.bytes = self
                .source
                .block(self.position - index as u64, &self.stop)
                .map_err(io::Error::other)?;
        }
        if self.bytes.len() <= index || self.stop.load(Ordering::Acquire) {
            return Err(io::Error::other("incomplete"));
        }
        let n = (self.bytes.len() - index)
            .min(out.len())
            .min((self.end - self.position + 1) as usize);
        out[..n].copy_from_slice(&self.bytes[index..index + n]);
        self.position += n as u64;
        if index + n == self.bytes.len() {
            self.bytes.clear()
        }
        Ok(n)
    }
}
fn header(key: &str, value: &str) -> Header {
    Header::from_bytes(key, value).unwrap()
}
fn serve(req: Request, path: &str, source: Arc<dyn Source>, stop: Arc<AtomicBool>) {
    if req.url() != path || !matches!(req.method(), Method::Head | Method::Get) {
        let _ = req.respond(Response::empty(404));
        return;
    }
    let size = source.size();
    let mut headers = vec![
        header("Content-Type", "video/mp4"),
        header("Accept-Ranges", "bytes"),
        header("Cache-Control", "private, no-store"),
    ];
    let (status, start, end) =
        if let Some(h) = req.headers().iter().find(|h| h.field.equiv("Range")) {
            let Some((a, b)) = interval(h.value.as_str(), size) else {
                let _ = req.respond(
                    Response::empty(416)
                        .with_header(header("Content-Range", &format!("bytes */{size}"))),
                );
                return;
            };
            headers.push(header("Content-Range", &format!("bytes {a}-{b}/{size}")));
            (206, a, b)
        } else {
            (200, 0, size - 1)
        };
    // tiny_http commits headers before reading Body. Fetch the first block
    // before sending 206 so Cinema can recover from an upstream failure.
    let bytes = if req.method() == &Method::Head {
        Vec::new()
    } else {
        match source.block(start - start % BLOCK, &stop) {
            Ok(data) if !stop.load(Ordering::Acquire) => data,
            result => {
                let status = match result {
                    Err("expired" | "permission") => 403,
                    Err("unavailable") => 404,
                    Err("defer" | "network") => 503,
                    _ => 502,
                };
                let _ = req.respond(
                    Response::empty(status)
                        .with_header(header("Cache-Control", "private, no-store")),
                );
                return;
            }
        }
    };
    let body = Body {
        source,
        stop,
        position: start,
        end,
        bytes,
    };
    let _ = req.respond(
        Response::new(
            StatusCode(status),
            headers,
            body,
            Some((end - start + 1) as usize),
            None,
        )
        .with_chunked_threshold(usize::MAX),
    );
}
pub fn start(sessions: &Sessions, source: Arc<dyn Source>) -> Result<String> {
    if source.size() == 0 || source.size() > usize::MAX as u64 {
        return Err("size");
    }
    let mut random = [0; 24];
    getrandom::fill(&mut random).map_err(|_| "random")?;
    let path = format!(
        "/{}.mp4",
        random
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    );
    let server = Arc::new(Server::http("127.0.0.1:0").map_err(|_| "bind")?);
    let url = format!("http://{}{path}", server.server_addr());
    let stop = Arc::new(AtomicBool::new(false));
    if let Some((_, old)) = sessions
        .0
        .lock()
        .unwrap()
        .replace((url.clone(), stop.clone()))
    {
        old.store(true, Ordering::Release)
    }
    for _ in 0..3 {
        let (server, stop, path, source) =
            (server.clone(), stop.clone(), path.clone(), source.clone());
        thread::spawn(move || {
            while !stop.load(Ordering::Acquire) {
                match server.recv_timeout(Duration::from_millis(250)) {
                    Ok(Some(req)) => serve(req, &path, source.clone(), stop.clone()),
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        });
    }
    Ok(url)
}
fn cache_budget(setting: Option<&str>) -> u64 {
    setting
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(512)
        .min(8192)
        * BLOCK
}

#[tauri::command]
pub async fn open_media(
    app: tauri::AppHandle,
    id: String,
    token: String,
    account: String,
    profile: String,
) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        if account.is_empty() || profile.is_empty() {
            return Err("profile");
        }
        let drive = Drive::open(&id, token)?;
        if drive.mime != "video/mp4" {
            return Err("format");
        }
        let root = app
            .path()
            .app_cache_dir()
            .map_err(|_| "cache")?
            .join("stream-v1");
        let cache = Cache::new(
            root,
            &[&account, &profile, &id, &drive.version],
            cache_budget(std::env::var("REPLAY_CACHE_MIB").ok().as_deref()),
        );
        start(&app.state::<Sessions>(), Arc::new(Online(drive, cache)))
    })
    .await
    .map_err(|_| "open")?
}
#[tauri::command]
pub fn close_media(sessions: tauri::State<Sessions>, url: String) {
    let mut current = sessions.0.lock().unwrap();
    if let Some((id, stop)) = current.as_ref() {
        if *id == url {
            stop.store(true, Ordering::Release);
            *current = None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Fixture;
    impl Source for Fixture {
        fn size(&self) -> u64 {
            BLOCK + 5
        }
        fn block(&self, n: u64, _: &AtomicBool) -> Result<Vec<u8>> {
            Ok(if n == 0 {
                vec![1; BLOCK as usize]
            } else {
                vec![2; 5]
            })
        }
    }
    #[test]
    fn budgets() {
        assert_eq!(cache_budget(None), 512 * BLOCK);
        assert_eq!(cache_budget(Some("invalid")), 512 * BLOCK);
        assert_eq!(cache_budget(Some("0")), 0);
        assert_eq!(cache_budget(Some("128")), 128 * BLOCK);
        assert_eq!(cache_budget(Some("99999")), 8192 * BLOCK);
    }

    #[test]
    fn first_read_failure_does_not_advertise_success() {
        struct Broken;
        impl Source for Broken {
            fn size(&self) -> u64 {
                5
            }
            fn block(&self, _: u64, _: &AtomicBool) -> Result<Vec<u8>> {
                Err("defer")
            }
        }
        let sessions = Sessions::default();
        let url = start(&sessions, Arc::new(Broken)).unwrap();
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(3))
            .no_proxy()
            .build()
            .unwrap();
        assert_eq!(client.head(&url).send().unwrap().status(), 200);
        let response = client.get(&url).header("Range", "bytes=0-").send().unwrap();
        sessions
            .0
            .lock()
            .unwrap()
            .take()
            .unwrap()
            .1
            .store(true, Ordering::Release);
        assert_eq!(response.status(), 503);
        assert!(response.bytes().unwrap().is_empty());
    }

    #[test]
    fn private_http() {
        let sessions = Sessions::default();
        let url = start(&sessions, Arc::new(Fixture)).unwrap();
        let client = reqwest::blocking::Client::builder()
            .no_proxy()
            .build()
            .unwrap();
        assert_eq!(
            client.head(&url).send().unwrap().headers()["content-length"],
            (BLOCK + 5).to_string()
        );
        let r = client
            .get(&url)
            .header("Range", format!("bytes={}-", BLOCK - 1))
            .send()
            .unwrap();
        assert_eq!(r.status(), 206);
        assert_eq!(&r.bytes().unwrap()[..], &[1, 2, 2, 2, 2, 2]);
        assert_eq!(
            client
                .get(&url)
                .header("Range", "bytes=9999999-")
                .send()
                .unwrap()
                .status(),
            416
        );
        assert_eq!(client.get(format!("{url}x")).send().unwrap().status(), 404);
        sessions
            .0
            .lock()
            .unwrap()
            .take()
            .unwrap()
            .1
            .store(true, Ordering::Release);
    }
}
