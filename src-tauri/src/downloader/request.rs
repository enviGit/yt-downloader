use std::path::PathBuf;

use serde::Deserialize;
use tauri::Url;

use super::{DownloadError, ErrorCode};

const ALLOWED_HOSTS: [&str; 7] = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "www.youtube-nocookie.com",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum VideoQuality {
    #[serde(rename = "best")]
    Best,
    #[serde(rename = "1080p")]
    P1080,
    #[serde(rename = "720p")]
    P720,
    #[serde(rename = "480p")]
    P480,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioQuality {
    Best,
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "format", content = "quality", rename_all = "lowercase")]
pub enum Media {
    Video(VideoQuality),
    Audio(AudioQuality),
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    pub url: String,
    #[serde(flatten)]
    pub media: Media,
    #[serde(default)]
    pub playlist: bool,
    #[serde(default)]
    pub directory: Option<PathBuf>,
}

pub fn normalize_url(input: &str) -> Result<String, DownloadError> {
    let invalid = || DownloadError::new(ErrorCode::InvalidUrl, input);
    let trimmed = input.trim();

    if trimmed.is_empty() || trimmed.contains(|c: char| c.is_whitespace() || c.is_control()) {
        return Err(invalid());
    }

    let candidate = if trimmed.contains("://") {
        trimmed.to_owned()
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&candidate).map_err(|_| invalid())?;

    let is_supported = matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
        && url.path().len() > 1;

    if is_supported {
        Ok(url.into())
    } else {
        Err(invalid())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_every_supported_host_and_shape() {
        for url in [
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
            "http://youtube.com/watch?v=aqz-KE-bpKQ",
            "https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=10s",
            "https://music.youtube.com/playlist?list=OLAK5uy_abc",
            "https://youtu.be/aqz-KE-bpKQ?si=token",
            "https://www.youtube.com/shorts/aqz-KE-bpKQ",
            "HTTPS://WWW.YouTube.COM/watch?v=aqz-KE-bpKQ",
        ] {
            assert!(normalize_url(url).is_ok(), "{url}");
        }
    }

    #[test]
    fn trims_whitespace_and_adds_missing_scheme() {
        assert_eq!(
            normalize_url("  youtu.be/aqz-KE-bpKQ\n").unwrap(),
            "https://youtu.be/aqz-KE-bpKQ"
        );
    }

    #[test]
    fn rejects_foreign_hosts_and_lookalikes() {
        for url in [
            "https://example.com/watch?v=aqz-KE-bpKQ",
            "https://youtube.com.evil.test/watch?v=aqz-KE-bpKQ",
            "https://notyoutube.com/watch?v=aqz-KE-bpKQ",
            "https://youtube.com@evil.test/watch",
            "https://user:pass@youtube.com/watch?v=aqz-KE-bpKQ",
            "https://youtube.com:8080/watch?v=aqz-KE-bpKQ",
            "https://evil.test/?u=https://youtube.com/watch",
            "file:///etc/passwd",
            "ftp://youtube.com/watch",
        ] {
            assert_eq!(
                normalize_url(url).unwrap_err().code,
                ErrorCode::InvalidUrl,
                "{url}"
            );
        }
    }

    #[test]
    fn rejects_option_injection_and_malformed_input() {
        for url in [
            "",
            "   ",
            "--exec=calc.exe",
            "-o/tmp/x",
            "https://youtube.com",
            "https://youtube.com/",
            "https://youtu.be/a b",
            "https://youtu.be/a\nhttps://youtu.be/b",
            "https://youtu.be/a\0b",
        ] {
            assert!(normalize_url(url).is_err(), "{url:?}");
        }
    }

    #[test]
    fn deserializes_the_frontend_payload() {
        let request: DownloadRequest = serde_json::from_str(
            r#"{"url":"u","format":"video","quality":"1080p","playlist":true,"directory":null}"#,
        )
        .unwrap();
        assert_eq!(request.media, Media::Video(VideoQuality::P1080));
        assert!(request.playlist);
        assert!(request.directory.is_none());
    }

    #[test]
    fn rejects_quality_from_the_other_format() {
        let payload = r#"{"url":"u","format":"audio","quality":"1080p"}"#;
        assert!(serde_json::from_str::<DownloadRequest>(payload).is_err());
    }
}
