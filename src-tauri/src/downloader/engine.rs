use std::future::pending;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader, Split};
use tokio::process::{Child, Command};
use tokio::sync::oneshot;
use tokio::time::timeout;

use super::{args, DownloadError, DownloadEvent, DownloadSummary, ErrorCode, Media, Tracker};

const GRACE_PERIOD: Duration = Duration::from_secs(4);
const STDERR_TAIL: usize = 20;

#[derive(Debug, Clone)]
pub struct Engine {
    pub program: PathBuf,
    pub ffmpeg: Option<PathBuf>,
}

#[derive(Debug, Clone, Copy)]
pub struct Job<'a> {
    pub url: &'a str,
    pub media: Media,
    pub playlist: bool,
    pub directory: &'a Path,
}

pub async fn run(
    engine: &Engine,
    job: &Job<'_>,
    cancel: oneshot::Receiver<()>,
    on_spawn: impl FnOnce(u32),
    mut on_event: impl FnMut(DownloadEvent),
) -> Result<DownloadSummary, DownloadError> {
    let mut child = command(engine, job)
        .spawn()
        .map_err(|e| DownloadError::new(ErrorCode::EngineMissing, e.to_string()))?;
    if let Some(pid) = child.id() {
        on_spawn(pid);
    }

    let mut stdout = child.stdout.take().map(lines);
    let mut stderr = child.stderr.take().map(lines);
    let mut tracker = Tracker::default();
    let mut log: Vec<String> = Vec::new();
    tokio::pin!(cancel);
    let mut cancel_armed = true;

    while stdout.is_some() || stderr.is_some() {
        let line = tokio::select! {
            result = &mut cancel, if cancel_armed => {
                if result.is_ok() {
                    terminate(&mut child).await;
                    return Err(DownloadError::new(ErrorCode::Cancelled, ""));
                }
                cancel_armed = false;
                continue;
            }
            line = next_line(&mut stdout) => line,
            line = next_line(&mut stderr) => {
                if let Some(text) = line.as_deref().filter(|l| !l.starts_with('@')) {
                    if log.len() == STDERR_TAIL {
                        log.remove(0);
                    }
                    log.push(text.to_owned());
                }
                line
            }
        };
        if let Some(event) = line.and_then(|line| tracker.consume(&line)) {
            on_event(event);
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| DownloadError::new(ErrorCode::Unknown, e.to_string()))?;

    tracker.finish().map_err(|error| {
        error.unwrap_or_else(|| {
            if status.success() {
                DownloadError::new(ErrorCode::NothingDownloaded, "")
            } else {
                DownloadError::classify(&format!("{status}\n{}", log.join("\n")))
            }
        })
    })
}

type Lines<R> = Split<BufReader<R>>;

fn lines<R: AsyncRead + Unpin>(reader: R) -> Lines<R> {
    BufReader::new(reader).split(b'\n')
}

async fn next_line<R: AsyncRead + Unpin>(source: &mut Option<Lines<R>>) -> Option<String> {
    let Some(reader) = source else {
        return pending().await;
    };
    match reader.next_segment().await {
        Ok(Some(bytes)) => Some(String::from_utf8_lossy(&bytes).trim_end().to_owned()),
        Ok(None) | Err(_) => {
            *source = None;
            None
        }
    }
}

fn command(engine: &Engine, job: &Job<'_>) -> Command {
    let mut command = Command::new(&engine.program);
    command
        .args(args::build(job, engine.ffmpeg.as_deref()))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    #[cfg(unix)]
    command.process_group(0);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    command
}

async fn terminate(child: &mut Child) {
    let Some(pid) = child.id() else {
        return;
    };
    interrupt_tree(pid);
    if timeout(GRACE_PERIOD, child.wait()).await.is_err() {
        kill_tree(pid);
        let _ = child.kill().await;
    }
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(unix)]
fn signal_group(pid: u32, signal: libc::c_int) {
    if let Ok(pgid) = libc::pid_t::try_from(pid) {
        unsafe {
            libc::killpg(pgid, signal);
        }
    }
}

#[cfg(unix)]
pub fn interrupt_tree(pid: u32) {
    signal_group(pid, libc::SIGINT);
}

#[cfg(unix)]
fn kill_tree(pid: u32) {
    signal_group(pid, libc::SIGKILL);
}

#[cfg(windows)]
pub fn interrupt_tree(pid: u32) {
    use std::os::windows::process::CommandExt;

    let _ = std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(windows)]
fn kill_tree(pid: u32) {
    interrupt_tree(pid);
}
