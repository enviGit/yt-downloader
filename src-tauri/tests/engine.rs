use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use tempfile::TempDir;
use tokio::sync::oneshot;
use yt_downloader_lib::downloader::{
    run, AudioQuality, DownloadError, DownloadEvent, DownloadSummary, Engine, ErrorCode, Job,
    Media, Stage, VideoQuality,
};

const VIDEO: Media = Media::Video(VideoQuality::Best);
const AUDIO: Media = Media::Audio(AudioQuality::Medium);

struct Response {
    content_type: &'static str,
    body: Vec<u8>,
    throttled: bool,
}

struct Site {
    base: String,
    _assets: TempDir,
}

fn ffmpeg(args: &[&str], dir: &Path) {
    let status = Command::new("ffmpeg")
        .args(["-v", "error", "-y"])
        .args(args)
        .current_dir(dir)
        .status()
        .expect("ffmpeg must be installed");
    assert!(status.success());
}

fn feed(base: &str, items: &[(&str, &str)]) -> Vec<u8> {
    let items: String = items
        .iter()
        .map(|(title, path)| {
            format!("<item><title>{title}</title><link>{base}/{path}</link></item>")
        })
        .collect();
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Mix</title>{items}</channel></rss>"#
    )
    .into_bytes()
}

fn serve(mut stream: TcpStream, routes: &HashMap<String, Response>) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request = String::new();
    reader.read_line(&mut request)?;
    let mut header = String::new();
    while reader.read_line(&mut header)? > 2 {
        header.clear();
    }

    let mut parts = request.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let path = parts.next().unwrap_or_default().trim_start_matches('/');

    let Some(response) = routes.get(path) else {
        return stream.write_all(
            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
    };
    write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        response.content_type,
        response.body.len()
    )?;
    if method == "HEAD" {
        return Ok(());
    }
    if !response.throttled {
        return stream.write_all(&response.body);
    }
    for chunk in response.body.chunks(2048) {
        stream.write_all(chunk)?;
        thread::sleep(Duration::from_millis(200));
    }
    Ok(())
}

fn site() -> &'static Site {
    static SITE: OnceLock<Site> = OnceLock::new();
    SITE.get_or_init(|| {
        let assets = TempDir::new().unwrap();
        let dir = assets.path();
        ffmpeg(
            &[
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=320x180:d=4",
                "-f",
                "lavfi",
                "-i",
                "sine=d=4",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                "clip.mp4",
            ],
            dir,
        );
        ffmpeg(
            &[
                "-i",
                "clip.mp4",
                "-c",
                "copy",
                "-f",
                "dash",
                "-seg_duration",
                "2",
                "dash.mpd",
            ],
            dir,
        );

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let long_title = "とても長い音楽のタイトル".repeat(12);

        let mut routes: HashMap<String, Response> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .map(|path| {
                let content_type = match path.extension().and_then(|e| e.to_str()) {
                    Some("mpd") => "application/dash+xml",
                    _ => "video/mp4",
                };
                let body = std::fs::read(&path).unwrap();
                let name = path.file_name().unwrap().to_string_lossy().into_owned();
                (
                    name,
                    Response {
                        content_type,
                        body,
                        throttled: false,
                    },
                )
            })
            .collect();
        let clip = routes["clip.mp4"].body.clone();
        for (name, content_type, body, throttled) in [
            ("other.mp4", "video/mp4", clip.clone(), false),
            ("slow.mp4", "video/mp4", clip, true),
            (
                "mixed.xml",
                "application/rss+xml",
                feed(
                    &base,
                    &[
                        ("First", "clip.mp4"),
                        ("Gone", "gone.mp4"),
                        ("Third", "other.mp4"),
                    ],
                ),
                false,
            ),
            (
                "long.xml",
                "application/rss+xml",
                feed(&base, &[(&long_title, "clip.mp4")]),
                false,
            ),
            ("empty.xml", "application/rss+xml", feed(&base, &[]), false),
        ] {
            routes.insert(
                name.into(),
                Response {
                    content_type,
                    body,
                    throttled,
                },
            );
        }

        let routes = Arc::new(routes);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let routes = Arc::clone(&routes);
                thread::spawn(move || serve(stream, &routes));
            }
        });
        Site {
            base,
            _assets: assets,
        }
    })
}

fn yt_dlp() -> PathBuf {
    std::env::var_os("YT_DLP").map_or_else(|| "yt-dlp".into(), PathBuf::from)
}

async fn download(
    url: &str,
    media: Media,
    directory: &Path,
) -> (Result<DownloadSummary, DownloadError>, Vec<DownloadEvent>) {
    let engine = Engine {
        program: yt_dlp(),
        ffmpeg: None,
    };
    let (_cancel, receiver) = oneshot::channel();
    let mut events = Vec::new();
    let job = Job {
        url,
        media,
        playlist: true,
        directory,
    };
    let result = run(&engine, &job, receiver, |_| {}, |event| events.push(event)).await;
    (result, events)
}

fn percentages(events: &[DownloadEvent]) -> Vec<f64> {
    events
        .iter()
        .filter_map(|event| match event {
            DownloadEvent::Progress { percent, .. } => Some(*percent),
            _ => None,
        })
        .collect()
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn repeated_download_still_returns_the_file() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/clip.mp4", site().base);

    let (first, events) = download(&url, VIDEO, out.path()).await;
    let first = first.unwrap();
    assert!(Path::new(&first.files[0]).is_file());
    assert_eq!(percentages(&events).last(), Some(&100.0));

    let (second, _) = download(&url, VIDEO, out.path()).await;
    assert_eq!(second.unwrap(), first);
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn separate_streams_are_merged_with_monotonic_progress() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/dash.mpd", site().base);
    let (summary, events) = download(&url, VIDEO, out.path()).await;

    let summary = summary.unwrap();
    assert!(summary.files[0].ends_with(".mp4"));
    assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 1);
    assert!(events.contains(&DownloadEvent::Processing {
        stage: Stage::Merging
    }));

    let percentages = percentages(&events);
    assert!(percentages.is_sorted(), "{percentages:?}");
    assert!(percentages.iter().any(|p| (*p - 85.0).abs() < 1e-6));
    assert_eq!(percentages.last(), Some(&100.0));
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn audio_is_converted_to_mp3() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/clip.mp4", site().base);
    let (summary, events) = download(&url, AUDIO, out.path()).await;

    let file = summary.unwrap().files.remove(0);
    assert!(file.ends_with(".mp3"));
    assert!(Path::new(&file).is_file());
    assert!(events.contains(&DownloadEvent::Processing {
        stage: Stage::Converting
    }));
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn playlist_survives_a_broken_entry() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/mixed.xml", site().base);
    let (summary, events) = download(&url, VIDEO, out.path()).await;

    let summary = summary.unwrap();
    assert_eq!((summary.files.len(), summary.failed), (2, 1));
    assert!(events.contains(&DownloadEvent::Item {
        title: "Third".into(),
        index: Some(3),
        total: Some(3)
    }));
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn overlong_unicode_titles_are_shortened() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/long.xml", site().base);
    let (summary, _) = download(&url, VIDEO, out.path()).await;

    let file = PathBuf::from(&summary.unwrap().files[0]);
    assert!(file.is_file());
    let name = file.file_name().unwrap().to_str().unwrap();
    assert!(name.len() <= 255 && name.starts_with("とても"), "{name}");
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn failures_are_mapped_to_error_codes() {
    let out = TempDir::new().unwrap();
    let closed_port = TcpListener::bind("127.0.0.1:0")
        .and_then(|listener| listener.local_addr())
        .unwrap();
    for (url, code) in [
        (format!("{}/gone.mp4", site().base), ErrorCode::Unavailable),
        (
            format!("{}/empty.xml", site().base),
            ErrorCode::NothingDownloaded,
        ),
        (format!("http://{closed_port}/clip.mp4"), ErrorCode::Network),
    ] {
        let (result, _) = download(&url, VIDEO, out.path()).await;
        assert_eq!(result.unwrap_err().code, code, "{url}");
    }
}

#[tokio::test]
async fn missing_engine_is_reported() {
    let out = TempDir::new().unwrap();
    let engine = Engine {
        program: out.path().join("absent"),
        ffmpeg: None,
    };
    let (_cancel, receiver) = oneshot::channel();
    let job = Job {
        url: "https://youtu.be/x",
        media: VIDEO,
        playlist: false,
        directory: out.path(),
    };
    let error = run(&engine, &job, receiver, |_| {}, |_| {})
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::EngineMissing);
}

#[tokio::test]
#[ignore = "requires yt-dlp and ffmpeg"]
async fn cancelling_stops_the_whole_process_tree() {
    let out = TempDir::new().unwrap();
    let url = format!("{}/slow.mp4", site().base);
    let engine = Engine {
        program: yt_dlp(),
        ffmpeg: None,
    };
    let job = Job {
        url: &url,
        media: VIDEO,
        playlist: false,
        directory: out.path(),
    };

    let (cancel, receiver) = oneshot::channel();
    let mut cancel = Some(cancel);
    let mut cancelled_at = None;
    let mut pid = 0;

    let result = run(
        &engine,
        &job,
        receiver,
        |id| pid = id,
        |event| {
            if matches!(event, DownloadEvent::Progress { .. }) {
                if let Some(cancel) = cancel.take() {
                    cancelled_at = Some(Instant::now());
                    cancel.send(()).unwrap();
                }
            }
        },
    )
    .await;

    assert_eq!(result.unwrap_err().code, ErrorCode::Cancelled);
    assert!(cancelled_at.unwrap().elapsed() < Duration::from_secs(6));
    assert!(pid > 0);
    #[cfg(unix)]
    assert_eq!(unsafe { libc::killpg(pid as libc::pid_t, 0) }, -1);

    let partial = || -> u64 {
        std::fs::read_dir(out.path())
            .unwrap()
            .map(|entry| entry.unwrap().metadata().unwrap().len())
            .sum()
    };
    let before = partial();
    thread::sleep(Duration::from_millis(800));
    assert_eq!(partial(), before);
}

#[test]
#[ignore = "requires yt-dlp and ffmpeg"]
fn format_selection_honours_the_requested_quality() {
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    for (fixture, media, expected) in [
        ("landscape", Media::Video(VideoQuality::Best), "313+140"),
        ("landscape", Media::Video(VideoQuality::P1080), "137+140"),
        ("landscape", Media::Video(VideoQuality::P720), "136+140"),
        ("landscape", Media::Video(VideoQuality::P480), "135+140"),
        ("portrait", Media::Video(VideoQuality::P1080), "137+140"),
        ("only_720p", Media::Video(VideoQuality::P1080), "136+140"),
        ("only_720p", Media::Video(VideoQuality::P480), "18"),
        ("landscape", Media::Audio(AudioQuality::Best), "251"),
    ] {
        let output = Command::new(yt_dlp())
            .args(["--ignore-config", "--simulate", "--print", "format_id"])
            .args(media.args())
            .arg("--load-info-json")
            .arg(fixtures.join(format!("{fixture}.info.json")))
            .output()
            .unwrap();
        let selected = String::from_utf8_lossy(&output.stdout);
        assert_eq!(selected.trim(), expected, "{fixture} {media:?}");
    }
}
