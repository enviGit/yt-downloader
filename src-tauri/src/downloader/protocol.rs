use serde::{Deserialize, Serialize};

use super::{DownloadError, DownloadSummary};

pub const ITEM: &str = "@item ";
pub const PROGRESS: &str = "@progress ";
pub const POST: &str = "@post ";
pub const DONE: &str = "@done ";
const ERROR: &str = "ERROR: ";

const PRIMARY_STREAM_SHARE: f64 = 0.85;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    Merging,
    Converting,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum DownloadEvent {
    Item {
        title: String,
        index: Option<u32>,
        total: Option<u32>,
    },
    Progress {
        percent: f64,
        speed: Option<f64>,
        eta: Option<f64>,
    },
    Processing {
        stage: Stage,
    },
    ItemDone {
        path: String,
    },
    ItemFailed {
        error: DownloadError,
    },
}

#[derive(Deserialize)]
struct ItemLine {
    title: Option<String>,
    playlist_index: Option<u32>,
    n_entries: Option<u32>,
    #[serde(rename = "requested_formats.:.format_id", default)]
    streams: Option<Vec<serde::de::IgnoredAny>>,
}

#[derive(Deserialize)]
struct ProgressLine {
    status: Option<String>,
    downloaded_bytes: Option<f64>,
    total_bytes: Option<f64>,
    total_bytes_estimate: Option<f64>,
    fragment_index: Option<f64>,
    fragment_count: Option<f64>,
    speed: Option<f64>,
    eta: Option<f64>,
}

impl ProgressLine {
    fn fraction(&self) -> Option<f64> {
        let ratio = |part: Option<f64>, whole: Option<f64>| match (part, whole) {
            (Some(part), Some(whole)) if whole > 0.0 => Some((part / whole).clamp(0.0, 1.0)),
            _ => None,
        };
        ratio(self.downloaded_bytes, self.total_bytes)
            .or_else(|| ratio(self.fragment_index, self.fragment_count))
            .or_else(|| ratio(self.downloaded_bytes, self.total_bytes_estimate))
    }
}

#[derive(Deserialize)]
struct PostLine {
    status: Option<String>,
    postprocessor: Option<String>,
}

#[derive(Deserialize)]
struct DoneLine {
    filepath: String,
}

#[derive(Debug)]
pub struct Tracker {
    stream_count: usize,
    stream_index: usize,
    percent: f64,
    files: Vec<String>,
    errors: Vec<DownloadError>,
}

impl Default for Tracker {
    fn default() -> Self {
        Self {
            stream_count: 1,
            stream_index: 0,
            percent: 0.0,
            files: Vec::new(),
            errors: Vec::new(),
        }
    }
}

impl Tracker {
    pub fn consume(&mut self, line: &str) -> Option<DownloadEvent> {
        let line = line.trim();
        if let Some(json) = line.strip_prefix(PROGRESS) {
            self.on_progress(serde_json::from_str(json).ok()?)
        } else if let Some(json) = line.strip_prefix(ITEM) {
            Some(self.on_item(serde_json::from_str(json).ok()?))
        } else if let Some(json) = line.strip_prefix(POST) {
            on_post(serde_json::from_str(json).ok()?)
        } else if let Some(json) = line.strip_prefix(DONE) {
            let DoneLine { filepath } = serde_json::from_str(json).ok()?;
            self.files.push(filepath.clone());
            Some(DownloadEvent::ItemDone { path: filepath })
        } else {
            let error = DownloadError::classify(line.strip_prefix(ERROR)?);
            self.errors.push(error.clone());
            Some(DownloadEvent::ItemFailed { error })
        }
    }

    pub fn finish(mut self) -> Result<DownloadSummary, Option<DownloadError>> {
        if self.files.is_empty() {
            Err(self.errors.pop())
        } else {
            Ok(DownloadSummary {
                files: self.files,
                failed: self.errors.len(),
            })
        }
    }

    fn on_item(&mut self, item: ItemLine) -> DownloadEvent {
        self.stream_count = item.streams.map_or(1, |s| s.len().max(1));
        self.stream_index = 0;
        self.percent = 0.0;
        DownloadEvent::Item {
            title: item.title.unwrap_or_default(),
            index: item.playlist_index,
            total: item.n_entries,
        }
    }

    fn on_progress(&mut self, progress: ProgressLine) -> Option<DownloadEvent> {
        let finished = progress.status.as_deref() == Some("finished");
        let fraction = if finished { 1.0 } else { progress.fraction()? };
        let (offset, share) = self.stream_window();

        self.percent = self.percent.max((offset + share * fraction) * 100.0);
        if finished {
            self.stream_index += 1;
        }

        Some(DownloadEvent::Progress {
            percent: self.percent.min(100.0),
            speed: progress.speed.filter(|s| *s > 0.0),
            eta: progress.eta.filter(|e| *e >= 0.0),
        })
    }

    fn stream_window(&self) -> (f64, f64) {
        if self.stream_count == 1 {
            return (0.0, 1.0);
        }
        if self.stream_index == 0 {
            return (0.0, PRIMARY_STREAM_SHARE);
        }
        let secondary = self.stream_count - 1;
        let share = (1.0 - PRIMARY_STREAM_SHARE) / secondary as f64;
        let position = (self.stream_index - 1).min(secondary - 1) as f64;
        (PRIMARY_STREAM_SHARE + share * position, share)
    }
}

fn on_post(post: PostLine) -> Option<DownloadEvent> {
    if post.status.as_deref() != Some("started") {
        return None;
    }
    let stage = match post.postprocessor.as_deref()? {
        "Merger" => Stage::Merging,
        "ExtractAudio" => Stage::Converting,
        _ => return None,
    };
    Some(DownloadEvent::Processing { stage })
}

#[cfg(test)]
mod tests {
    use super::super::ErrorCode;
    use super::*;

    const VIDEO_ITEM: &str =
        r#"@item {"title": "Clip", "requested_formats.:.format_id": ["137", "140"]}"#;

    fn percent(event: Option<DownloadEvent>) -> f64 {
        match event {
            Some(DownloadEvent::Progress { percent, .. }) => percent,
            other => panic!("expected progress, got {other:?}"),
        }
    }

    fn assert_close(actual: f64, expected: f64) {
        assert!((actual - expected).abs() < 1e-6, "{actual} != {expected}");
    }

    #[test]
    fn audio_stream_keeps_moving_after_video_finishes() {
        let mut tracker = Tracker::default();
        tracker.consume(VIDEO_ITEM);

        let half =
            r#"@progress {"status": "downloading", "downloaded_bytes": 50, "total_bytes": 100}"#;
        let finished = r#"@progress {"status": "finished", "total_bytes": 100}"#;

        assert_close(percent(tracker.consume(half)), 42.5);
        assert_close(percent(tracker.consume(finished)), 85.0);
        assert_close(percent(tracker.consume(half)), 92.5);
        assert_close(percent(tracker.consume(finished)), 100.0);
        assert_close(percent(tracker.consume(finished)), 100.0);
    }

    #[test]
    fn progress_never_moves_backwards_within_an_item() {
        let mut tracker = Tracker::default();
        let line = |estimate: u32| {
            format!(
                r#"@progress {{"status": "downloading", "downloaded_bytes": 50, "total_bytes_estimate": {estimate}}}"#
            )
        };
        assert_close(percent(tracker.consume(&line(100))), 50.0);
        assert_close(percent(tracker.consume(&line(200))), 50.0);
        assert_close(percent(tracker.consume(&line(80))), 62.5);
    }

    #[test]
    fn next_playlist_item_restarts_progress() {
        let mut tracker = Tracker::default();
        tracker.consume(r#"@progress {"status": "finished"}"#);
        let event = tracker
            .consume(r#"@item {"title": "B", "playlist_index": 2, "n_entries": 9}"#)
            .unwrap();
        assert_eq!(
            event,
            DownloadEvent::Item {
                title: "B".into(),
                index: Some(2),
                total: Some(9)
            }
        );
        let quarter =
            r#"@progress {"status": "downloading", "fragment_index": 1, "fragment_count": 4}"#;
        assert_close(percent(tracker.consume(quarter)), 25.0);
    }

    #[test]
    fn unknown_size_and_zero_totals_do_not_produce_nan() {
        let mut tracker = Tracker::default();
        assert!(tracker
            .consume(r#"@progress {"status": "downloading", "downloaded_bytes": 10}"#)
            .is_none());
        assert!(tracker
            .consume(
                r#"@progress {"status": "downloading", "downloaded_bytes": 0, "total_bytes": 0}"#
            )
            .is_none());
    }

    #[test]
    fn decodes_escaped_unicode_paths() {
        let mut tracker = Tracker::default();
        let event = tracker.consume(
            r#"@done {"filepath": "C:\\Users\\Pawe\u0142\\\ud83c\udfb5 \u97f3\u697d [x].mp3"}"#,
        );
        assert_eq!(
            event,
            Some(DownloadEvent::ItemDone {
                path: "C:\\Users\\Paweł\\🎵 音楽 [x].mp3".into()
            })
        );
    }

    #[test]
    fn only_relevant_postprocessors_are_reported() {
        let mut tracker = Tracker::default();
        let started =
            |name: &str| format!(r#"@post {{"status": "started", "postprocessor": "{name}"}}"#);
        assert_eq!(
            tracker.consume(&started("Merger")),
            Some(DownloadEvent::Processing {
                stage: Stage::Merging
            })
        );
        assert_eq!(
            tracker.consume(&started("ExtractAudio")),
            Some(DownloadEvent::Processing {
                stage: Stage::Converting
            })
        );
        assert!(tracker.consume(&started("MoveFiles")).is_none());
        assert!(tracker
            .consume(r#"@post {"status": "finished", "postprocessor": "Merger"}"#)
            .is_none());
    }

    #[test]
    fn noise_and_malformed_lines_are_ignored() {
        let mut tracker = Tracker::default();
        for line in [
            "",
            "@progress",
            "@progress {",
            "@item []",
            "@done {}",
            "[youtube] x: Downloading webpage",
            "\u{fffd}\u{fffd}",
        ] {
            assert!(tracker.consume(line).is_none(), "{line}");
        }
        assert_eq!(tracker.finish(), Err(None));
    }

    #[test]
    fn partially_failed_playlist_is_still_a_success() {
        let mut tracker = Tracker::default();
        tracker.consume(r#"@done {"filepath": "/a.mp4"}"#);
        tracker.consume("ERROR: [youtube] x: Private video");
        tracker.consume(r#"@done {"filepath": "/c.mp4"}"#);
        let summary = tracker.finish().unwrap();
        assert_eq!(summary.files, ["/a.mp4", "/c.mp4"]);
        assert_eq!(summary.failed, 1);
    }

    #[test]
    fn total_failure_reports_the_last_error() {
        let mut tracker = Tracker::default();
        tracker.consume("ERROR: [youtube] x: Private video");
        let error = tracker.finish().unwrap_err().unwrap();
        assert_eq!(error.code, ErrorCode::Unavailable);
    }

    #[test]
    fn events_serialize_to_the_shape_used_by_the_frontend() {
        let event = DownloadEvent::Processing {
            stage: Stage::Converting,
        };
        assert_eq!(
            serde_json::to_string(&event).unwrap(),
            r#"{"kind":"processing","stage":"converting"}"#
        );
        let event = DownloadEvent::ItemFailed {
            error: DownloadError::new(ErrorCode::DiskFull, "x"),
        };
        assert_eq!(
            serde_json::to_string(&event).unwrap(),
            r#"{"kind":"itemFailed","error":{"code":"diskFull","detail":"x"}}"#
        );
    }
}
