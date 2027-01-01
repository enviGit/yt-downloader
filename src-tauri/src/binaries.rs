use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::downloader::Engine;

const EXE: &str = std::env::consts::EXE_SUFFIX;
const BUNDLES_FFMPEG: bool = cfg!(any(target_os = "windows", target_os = "macos"));

pub fn locate(app: &AppHandle) -> Engine {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .unwrap_or_default();

    Engine {
        program: locate_yt_dlp(&exe_dir),
        ffmpeg: BUNDLES_FFMPEG
            .then(|| locate_ffmpeg(app, &exe_dir))
            .flatten(),
    }
}

fn locate_yt_dlp(exe_dir: &Path) -> PathBuf {
    let bundled = exe_dir.join(format!("yt-dlp{EXE}"));
    if cfg!(debug_assertions) && !bundled.is_file() {
        return Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("yt-dlp-{}{EXE}", env!("TAURI_ENV_TARGET_TRIPLE")));
    }
    bundled
}

fn locate_ffmpeg(app: &AppHandle, exe_dir: &Path) -> Option<PathBuf> {
    let directory = [
        app.path().resource_dir().ok(),
        Some(exe_dir.to_path_buf()),
        cfg!(debug_assertions).then(|| PathBuf::from(env!("CARGO_MANIFEST_DIR"))),
    ]
    .into_iter()
    .flatten()
    .map(|base| base.join("ffmpeg_bin"))
    .find(|dir| dir.join(format!("ffmpeg{EXE}")).is_file())?;

    let ffmpeg = directory.join(format!("ffmpeg{EXE}"));
    unblock(&ffmpeg);
    unblock(&directory.join(format!("ffprobe{EXE}")));
    Some(strip_verbatim_prefix(&ffmpeg))
}

fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    path.to_str()
        .and_then(|raw| raw.strip_prefix(r"\\?\"))
        .filter(|rest| !rest.starts_with("UNC"))
        .map_or_else(|| path.to_path_buf(), PathBuf::from)
}

#[cfg(windows)]
fn unblock(path: &Path) {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    let _ = std::fs::remove_file(stream);
}

#[cfg(not(windows))]
fn unblock(_path: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_only_the_drive_verbatim_prefix() {
        for (input, expected) in [
            (r"\\?\C:\App\ffmpeg.exe", r"C:\App\ffmpeg.exe"),
            (r"C:\App\ffmpeg.exe", r"C:\App\ffmpeg.exe"),
            (r"\\?\UNC\srv\app\ffmpeg.exe", r"\\?\UNC\srv\app\ffmpeg.exe"),
            ("/opt/app/ffmpeg", "/opt/app/ffmpeg"),
        ] {
            assert_eq!(
                strip_verbatim_prefix(Path::new(input)),
                PathBuf::from(expected)
            );
        }
    }
}
