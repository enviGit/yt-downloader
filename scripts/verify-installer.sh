#!/usr/bin/env bash
set -euo pipefail

bundle=src-tauri/target/release/bundle

case "$(uname -s)" in
  Darwin)
    mount=$(mktemp -d)
    hdiutil attach -quiet -nobrowse -readonly -mountpoint "$mount" "$bundle"/dmg/*.dmg
    trap 'hdiutil detach -quiet -force "$mount"' EXIT
    contents="$mount/YTDownloader.app/Contents"
    app="$contents/MacOS/yt-downloader"
    engine="$contents/MacOS/yt-dlp"
    ffmpeg="$contents/Resources/ffmpeg_bin/ffmpeg"
    ffprobe="$contents/Resources/ffmpeg_bin/ffprobe"
    ;;
  *)
    MSYS_NO_PATHCONV=1 "$(echo "$bundle"/nsis/*-setup.exe)" /S
    root="$(cygpath -u "$LOCALAPPDATA")/YTDownloader"
    app="$root/yt-downloader.exe"
    engine="$root/yt-dlp.exe"
    ffmpeg="$root/ffmpeg_bin/ffmpeg.exe"
    ffprobe="$root/ffmpeg_bin/ffprobe.exe"
    ;;
esac

echo "yt-dlp $("$engine" --version)"
"$ffmpeg" -hide_banner -version | sed -n 1p
"$ffprobe" -hide_banner -version | sed -n 1p

"$app" &
pid=$!
sleep 10
kill -0 "$pid"
kill "$pid"
wait "$pid" || true
echo "The app starts and keeps running"
