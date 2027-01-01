use std::ffi::OsString;
use std::path::Path;

use super::protocol::{DONE, ITEM, POST, PROGRESS};
use super::{AudioQuality, Job, Media, VideoQuality};

const OUTPUT_TEMPLATE: &str = "%(title).150B [%(id)s].%(ext)s";

impl Media {
    pub fn args(self) -> Vec<&'static str> {
        match self {
            Media::Video(quality) => vec![
                "--format",
                "bv*+ba/b",
                "--format-sort",
                match quality {
                    VideoQuality::Best => "res,fps,vcodec:h264,acodec:aac",
                    VideoQuality::P1080 => "res:1080,fps,vcodec:h264,acodec:aac",
                    VideoQuality::P720 => "res:720,fps,vcodec:h264,acodec:aac",
                    VideoQuality::P480 => "res:480,fps,vcodec:h264,acodec:aac",
                },
                "--merge-output-format",
                "mp4",
            ],
            Media::Audio(quality) => vec![
                "--format",
                "ba/b",
                "--extract-audio",
                "--audio-format",
                "mp3",
                "--audio-quality",
                match quality {
                    AudioQuality::Best => "0",
                    AudioQuality::High => "2",
                    AudioQuality::Medium => "5",
                    AudioQuality::Low => "9",
                },
            ],
        }
    }
}

pub fn build(job: &Job<'_>, ffmpeg: Option<&Path>) -> Vec<OsString> {
    let mut args: Vec<OsString> = [
        "--ignore-config",
        "--encoding",
        "utf-8",
        "--quiet",
        "--progress",
        "--newline",
        "--no-warnings",
        "--color",
        "never",
        "--match-filters",
        "!is_live",
        if job.playlist {
            "--yes-playlist"
        } else {
            "--no-playlist"
        },
    ]
    .into_iter()
    .chain(job.media.args())
    .map(OsString::from)
    .collect();

    for (flag, value) in [
        (
            "--print",
            format!("before_dl:{ITEM}%(.{{title,playlist_index,n_entries,requested_formats.:.format_id}})j"),
        ),
        (
            "--print",
            format!("after_move:{DONE}%(.{{filepath,playlist_index}})j"),
        ),
        (
            "--progress-template",
            format!("download:{PROGRESS}%(progress.{{status,downloaded_bytes,total_bytes,total_bytes_estimate,fragment_index,fragment_count,speed,eta}})j"),
        ),
        (
            "--progress-template",
            format!("postprocess:{POST}%(progress.{{status,postprocessor}})j"),
        ),
    ] {
        args.push(flag.into());
        args.push(value.into());
    }

    if let Some(path) = ffmpeg {
        args.push("--ffmpeg-location".into());
        args.push(path.into());
    }

    args.push("--paths".into());
    args.push(job.directory.into());
    args.push("--output".into());
    args.push(OUTPUT_TEMPLATE.into());
    args.push("--".into());
    args.push(job.url.into());
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_strings(media: Media, playlist: bool, ffmpeg: Option<&Path>) -> Vec<String> {
        build(
            &Job {
                url: "https://youtu.be/x",
                media,
                playlist,
                directory: Path::new("/out"),
            },
            ffmpeg,
        )
        .into_iter()
        .map(|arg| arg.into_string().unwrap())
        .collect()
    }

    #[test]
    fn url_is_always_behind_the_option_terminator() {
        let args = build_strings(Media::Video(VideoQuality::Best), false, None);
        assert_eq!(args[args.len() - 2..], ["--", "https://youtu.be/x"]);
    }

    #[test]
    fn playlist_mode_is_explicit() {
        let media = Media::Audio(AudioQuality::Best);
        assert!(build_strings(media, true, None).contains(&"--yes-playlist".into()));
        assert!(build_strings(media, false, None).contains(&"--no-playlist".into()));
    }

    #[test]
    fn ffmpeg_location_is_only_passed_when_known() {
        let media = Media::Video(VideoQuality::P720);
        assert!(!build_strings(media, false, None).contains(&"--ffmpeg-location".into()));
        let args = build_strings(media, false, Some(Path::new("/bin/ffmpeg")));
        let flag = args.iter().position(|a| a == "--ffmpeg-location").unwrap();
        assert_eq!(args[flag + 1], "/bin/ffmpeg");
    }
}
