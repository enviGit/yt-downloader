mod binaries;
pub mod downloader;
mod session;

use std::path::Path;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, RunEvent, State};

use downloader::{
    normalize_url, DownloadError, DownloadEvent, DownloadRequest, DownloadSummary, ErrorCode, Job,
};
use session::Session;

#[tauri::command]
fn file_exists(path: &Path) -> bool {
    path.is_file()
}

#[tauri::command]
fn directory_exists(path: &Path) -> bool {
    path.is_dir()
}

#[tauri::command]
fn cancel_download(session: State<'_, Session>) {
    session.cancel();
}

#[tauri::command]
async fn start_download(
    app: AppHandle,
    session: State<'_, Session>,
    request: DownloadRequest,
    on_event: Channel<DownloadEvent>,
) -> Result<DownloadSummary, DownloadError> {
    let url = normalize_url(&request.url)?;
    let directory = match request.directory {
        Some(directory) if directory.is_dir() => directory,
        Some(directory) => {
            return Err(DownloadError::new(
                ErrorCode::FolderMissing,
                directory.to_string_lossy(),
            ))
        }
        None => app
            .path()
            .download_dir()
            .or_else(|_| app.path().home_dir())
            .map_err(|e| DownloadError::new(ErrorCode::FolderMissing, e.to_string()))?,
    };
    let (guard, cancel) = session
        .begin()
        .ok_or_else(|| DownloadError::new(ErrorCode::Busy, ""))?;

    let summary = downloader::run(
        &binaries::locate(&app),
        &Job {
            url: &url,
            media: request.media,
            playlist: request.playlist,
            directory: &directory,
        },
        cancel,
        |pid| guard.attach(pid),
        |event| {
            let _ = on_event.send(event);
        },
    )
    .await?;

    let scope = app.asset_protocol_scope();
    for file in &summary.files {
        let _ = scope.allow_file(file);
    }
    Ok(summary)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Session::default())
        .invoke_handler(tauri::generate_handler![
            start_download,
            cancel_download,
            file_exists,
            directory_exists
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the application")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit) {
                app.state::<Session>().shutdown();
            }
        });
}
