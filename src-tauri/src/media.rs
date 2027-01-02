//! Desktop only. No caller-supplied URLs, redirects or filesystem paths.
use reqwest::blocking::Client;
use std::{
    io::Read,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

pub const BLOCK: u64 = 1024 * 1024;
pub type Result<T> = std::result::Result<T, &'static str>;

pub fn interval(range: &str, size: u64) -> Option<(u64, u64)> {
    let end = size.checked_sub(1)?;
    let (a, b) = range.strip_prefix("bytes=")?.split_once('-')?;
    if a.is_empty() {
        let len = b.parse::<u64>().ok()?;
        return (len > 0).then_some((size.saturating_sub(len), end));
    }
    let start = a.parse::<u64>().ok()?;
    let limit = if b.is_empty() {
        end
    } else {
        end.min(b.parse().ok()?)
    };
    (start <= limit).then_some((start, limit))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    size: String,
    version: String,
    mime_type: String,
    trashed: bool,
    capabilities: Capabilities,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Capabilities {
    can_download: bool,
}

pub struct Drive {
    client: Client,
    url: String,
    token: String,
    pub version: String,
    pub size: u64,
    pub mime: String,
}
fn valid_id(id: &str) -> bool {
    (1..=256).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}
impl Drive {
    pub fn open(id: &str, token: String) -> Result<Self> {
        if !valid_id(id) || token.is_empty() {
            return Err("invalid");
        }
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(12))
            .build()
            .map_err(|_| "client")?;
        let url = format!("https://www.googleapis.com/drive/v3/files/{id}");
        let response = client
            .get(&url)
            .bearer_auth(&token)
            .query(&[
                (
                    "fields",
                    "size,version,mimeType,trashed,capabilities(canDownload)",
                ),
                ("supportsAllDrives", "true"),
            ])
            .send()
            .map_err(|_| "network")?;
        if !response.status().is_success() {
            return Err("permission");
        }
        let info: Info = response.json().map_err(|_| "metadata")?;
        let size = info.size.parse().map_err(|_| "size")?;
        if size == 0
            || info.trashed
            || !info.capabilities.can_download
            || !info.mime_type.starts_with("video/")
        {
            return Err("unavailable");
        }
        Ok(Self {
            client,
            url,
            token,
            version: info.version,
            size,
            mime: info.mime_type,
        })
    }
    pub fn block(&self, start: u64, stop: &AtomicBool) -> Result<Vec<u8>> {
        if start >= self.size {
            return Err("range");
        }
        let end = (self.size - start).min(BLOCK) + start - 1;
        for attempt in 0..2 {
            if stop.load(Ordering::Acquire) {
                return Err("cancel");
            }
            let response = self
                .client
                .get(&self.url)
                .query(&[("alt", "media"), ("supportsAllDrives", "true")])
                .bearer_auth(&self.token)
                .header("Range", format!("bytes={start}-{end}"))
                .send()
                .map_err(|_| "network")?;
            match response.status().as_u16() {
                401 | 403 => return Err("permission"),
                416 => return Err("range"),
                429 | 503 if attempt == 0 => {
                    let seconds = match response.headers().get("retry-after") {
                        Some(v) => v
                            .to_str()
                            .ok()
                            .and_then(|v| v.parse::<u64>().ok())
                            .ok_or("defer")?,
                        None => 1,
                    };
                    if seconds > 3 {
                        return Err("defer");
                    }
                    std::thread::sleep(Duration::from_secs(seconds));
                    continue;
                }
                206 => {}
                _ => return Err("status"),
            }
            let expected = format!("bytes {start}-{end}/{}", self.size);
            if response
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                != Some(&expected)
            {
                return Err("range");
            }
            let mut data = Vec::new();
            response
                .take(end - start + 2)
                .read_to_end(&mut data)
                .map_err(|_| "read")?;
            if data.len() as u64 != end - start + 1 || stop.load(Ordering::Acquire) {
                return Err("incomplete");
            }
            return Ok(data);
        }
        Err("retry")
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ranges() {
        assert_eq!(interval("bytes=0-", 10), Some((0, 9)));
        assert_eq!(interval("bytes=-3", 10), Some((7, 9)));
        assert_eq!(interval("bytes=1-100", 10), Some((1, 9)));
        for bad in ["bytes=10-", "bytes=2-1", "bytes=-0", "bytes=0-1,4-6", "wat"] {
            assert_eq!(interval(bad, 10), None)
        }
        assert!(!valid_id("../x"));
        assert!(!valid_id("https://example.com"));
        assert!(valid_id("a_b-9"));
    }
}
