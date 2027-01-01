use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    InvalidUrl,
    FolderMissing,
    Busy,
    Cancelled,
    EngineMissing,
    FfmpegMissing,
    NothingDownloaded,
    Unavailable,
    AgeRestricted,
    SignInRequired,
    Network,
    DiskFull,
    PermissionDenied,
    EngineOutdated,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DownloadError {
    pub code: ErrorCode,
    pub detail: String,
}

const PATTERNS: [(ErrorCode, &[&str]); 9] = [
    (
        ErrorCode::DiskFull,
        &["no space left", "not enough space", "errno 28"],
    ),
    (
        ErrorCode::PermissionDenied,
        &["permission denied", "read-only file system", "errno 13"],
    ),
    (
        ErrorCode::FfmpegMissing,
        &[
            "ffmpeg not found",
            "ffmpeg is not installed",
            "ffprobe and ffmpeg not found",
        ],
    ),
    (
        ErrorCode::AgeRestricted,
        &["confirm your age", "age-restricted", "age restricted"],
    ),
    (
        ErrorCode::SignInRequired,
        &[
            "not a bot",
            "members-only",
            "join this channel",
            "login required",
        ],
    ),
    (
        ErrorCode::Unavailable,
        &[
            "video unavailable",
            "private video",
            "video is private",
            "has been removed",
            "no longer available",
            "not available in your country",
            "premieres in",
            "live event will begin",
            "playlist does not exist",
            "http error 404",
        ],
    ),
    (
        ErrorCode::EngineOutdated,
        &[
            "http error 403",
            "requested format is not available",
            "only images are available",
            "failed to extract",
            "unable to extract",
            "signature extraction failed",
            "nsig extraction failed",
        ],
    ),
    (
        ErrorCode::Network,
        &[
            "getaddrinfo failed",
            "name resolution",
            "name or service not known",
            "nodename nor servname",
            "failed to resolve",
            "timed out",
            "connection refused",
            "connection reset",
            "connection aborted",
            "network is unreachable",
            "unable to download webpage",
            "unable to download api page",
            "http error 429",
            "http error 5",
        ],
    ),
    (
        ErrorCode::InvalidUrl,
        &["is not a valid url", "unsupported url"],
    ),
];

impl DownloadError {
    pub fn new(code: ErrorCode, detail: impl Into<String>) -> Self {
        Self {
            code,
            detail: detail.into(),
        }
    }

    pub fn classify(message: &str) -> Self {
        let haystack = message.to_lowercase();
        let code = PATTERNS
            .iter()
            .find(|(_, needles)| needles.iter().any(|needle| haystack.contains(needle)))
            .map_or(ErrorCode::Unknown, |(code, _)| *code);
        Self::new(code, message)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_known_engine_messages() {
        for (message, code) in [
            (
                "[youtube] x: Private video. Sign in if you've been granted access to this video",
                ErrorCode::Unavailable,
            ),
            (
                "[youtube] x: Video unavailable. This video has been removed by the uploader",
                ErrorCode::Unavailable,
            ),
            (
                "[youtube] x: Sign in to confirm your age. This video may be inappropriate",
                ErrorCode::AgeRestricted,
            ),
            (
                "[youtube] x: Sign in to confirm you\u{2019}re not a bot. Use --cookies",
                ErrorCode::SignInRequired,
            ),
            (
                "[youtube] x: Unable to download API page: [Errno 11001] getaddrinfo failed",
                ErrorCode::Network,
            ),
            (
                "unable to download video data: HTTP Error 403: Forbidden",
                ErrorCode::EngineOutdated,
            ),
            (
                "[youtube] x: Requested format is not available. Use --list-formats",
                ErrorCode::EngineOutdated,
            ),
            (
                "unable to write data: [Errno 28] No space left on device",
                ErrorCode::DiskFull,
            ),
            (
                "unable to open for writing: [Errno 13] Permission denied: 'x.part'",
                ErrorCode::PermissionDenied,
            ),
            (
                "Postprocessing: ffprobe and ffmpeg not found. Please install",
                ErrorCode::FfmpegMissing,
            ),
            ("something nobody has seen before", ErrorCode::Unknown),
        ] {
            assert_eq!(DownloadError::classify(message).code, code, "{message}");
        }
    }

    #[test]
    fn http_404_wins_over_the_generic_network_message() {
        let message = "Unable to download webpage: HTTP Error 404: Not Found";
        assert_eq!(
            DownloadError::classify(message).code,
            ErrorCode::Unavailable
        );
    }
}
