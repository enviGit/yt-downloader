mod args;
mod engine;
mod error;
mod protocol;
mod request;

pub use engine::{interrupt_tree, run, Engine, Job};
pub use error::{DownloadError, ErrorCode};
pub use protocol::{DownloadEvent, Stage, Tracker};
pub use request::{normalize_url, AudioQuality, DownloadRequest, Media, VideoQuality};

use serde::Serialize;

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSummary {
    pub files: Vec<String>,
    pub failed: usize,
}
