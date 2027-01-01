<div align="center">

<img src="src/assets/app-icon.svg" alt="" width="96" />

# YT Downloader

**Save YouTube videos, music and whole playlists as MP4 or MP3.**<br />
A small desktop app for Windows and macOS, built with Tauri, Rust and plain JavaScript.

[![CI](https://github.com/enviGit/yt-downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/enviGit/yt-downloader/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/enviGit/yt-downloader)](https://github.com/enviGit/yt-downloader/releases/latest)
[![License: MIT](https://img.shields.io/github/license/enviGit/yt-downloader)](LICENSE)

[Download](https://github.com/enviGit/yt-downloader/releases/latest) · [Features](#features) · [Development](#development) · [Architecture](#architecture)

<img src="docs/images/download-video.png" alt="Downloading a video: title, progress bar, speed and remaining time" width="720" />

</div>

| Playlists | Built-in preview |
| --- | --- |
| <img src="docs/images/playlist-audio.png" alt="Playlist download with the status of each item" /> | <img src="docs/images/audio-preview.png" alt="Finished MP3 download with a player, light theme" /> |

## Features

- **Video or audio.** MP4 in the best available quality, 1080p, 720p or 480p, or MP3 in four quality levels.
- **Playlists.** Each item has its own status. A private or deleted video does not stop the rest. If a video link also points to a playlist, the app asks which one you want.
- **Live progress.** Title, percentage, speed and remaining time, including the merging and conversion steps.
- **Cancel and resume.** Stop a download at any time. Start it again to continue from the partial file.
- **Preview.** Play the finished file in the app or show it in its folder.
- **Clear errors.** Private videos, sign-in requirements, connection problems and a full disk each get their own message, with the raw log one click away.
- **Your look, your language.** Six themes (four dark, two light) and ten languages: English, Spanish, French, German, Italian, Portuguese, Polish, Chinese, Japanese and Korean.
- **Keyboard friendly.** Every control works without a mouse.

## Installation

Get the installer from the [latest release](https://github.com/enviGit/yt-downloader/releases/latest). yt-dlp and FFmpeg are included.

| System | File |
| --- | --- |
| Windows 10/11 (x64) | `YTDownloader_x.y.z_x64-setup.exe` or `.msi` |
| macOS (Apple Silicon) | `YTDownloader_x.y.z_aarch64.dmg` |

The builds are not code-signed, so the system may warn you on first launch:

- **Windows:** choose *More info*, then *Run anyway*.
- **macOS:** move the app to *Applications*, then run:

  ```bash
  xattr -dr com.apple.quarantine /Applications/YTDownloader.app
  ```

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "YouTube rejected the request" | YouTube changes often, and older yt-dlp versions stop working. Install the newest release of the app. |
| "YouTube requires signing in" | YouTube is limiting your network. Wait a while or try without a VPN. |
| The file is saved but has no preview | The system player does not support its codec, which is common for videos above 1080p. Open the file in a player such as VLC. |
| A live stream does not download | Live streams are skipped. Try again once the recording is available. |

## Development

You need [Node.js 22+](https://nodejs.org), [Rust](https://rustup.rs), [Git LFS](https://git-lfs.com) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/enviGit/yt-downloader.git
```

```bash
cd yt-downloader && git lfs pull && npm ci
```

```bash
npm run fetch:yt-dlp
```

```bash
npm run tauri dev
```

`fetch:yt-dlp` replaces the yt-dlp binary for your platform with the latest release and verifies its SHA-256 checksum. Pass a version to pin one: `npm run fetch:yt-dlp -- 2026.12.12`.

FFmpeg for Windows and Apple Silicon is in `src-tauri/ffmpeg_bin/`. Linux works for development only and uses FFmpeg from `PATH`.

### Commands

| Command | Purpose |
| --- | --- |
| `npm run tauri build` | Build the installers |
| `npm run test:unit` | Link parsing, formatting, versions, translation completeness |
| `npm run test:e2e` | The interface in Chromium with a simulated backend |
| `cargo test` | Backend unit tests (run in `src-tauri/`) |
| `cargo test -- --include-ignored` | Also runs real yt-dlp and FFmpeg against a local server |
| `npm run screenshots` | Regenerate the images in this README |
| `node update-version.js 1.2.3` | Set the version in every manifest |

Run `npx playwright install chromium` once before the interface tests. The `--include-ignored` tests need `yt-dlp` and `ffmpeg` on `PATH`. Set `YT_DLP` to use a specific yt-dlp binary.

### Releasing

1. Run `node update-version.js x.y.z` and add an `## x.y.z` section to [CHANGELOG.md](CHANGELOG.md).
2. Open a pull request. The workflow builds the installers and attaches them to the run, so you can test them.
3. Merge it into `main`. The workflow builds again with the latest yt-dlp, starts the installed app on Windows and macOS, and publishes the release with the changelog section as notes. If any step fails, the release stays a draft.

Running the workflow manually only creates or refreshes the draft.

## Architecture

```text
src/                     Interface: HTML, CSS and ES modules, no bundler
  main.js                State and rendering
  js/                    Link parsing, formatting, version comparison, select component
  i18n.js                Translations
src-tauri/src/
  lib.rs                 Tauri commands
  session.rs             One active download, cancellation, cleanup on exit
  binaries.rs            Locates yt-dlp and FFmpeg
  downloader/            Independent of Tauri's runtime
    request.rs           Link validation and request types
    args.rs              yt-dlp arguments and format selection
    protocol.rs          yt-dlp output to typed events
    engine.rs            Process lifecycle
    error.rs             Error classification
```

yt-dlp runs as a child process and reports through JSON templates, so the app does not depend on the wording of its console output. Events reach the interface over a Tauri channel. The interface can read only the files it has just downloaded, and links are checked against a list of YouTube hosts on both sides.

## Legal

Download only content you own or have permission to save, and follow the YouTube Terms of Service and the law in your country. This project is not affiliated with YouTube or Google.

The app bundles [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) and [FFmpeg](https://ffmpeg.org) (LGPL/GPL), which keep their own licenses. The app itself is available under the [MIT License](LICENSE).
