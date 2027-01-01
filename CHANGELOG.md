# Changelog

## 0.3.1

### Fixed

- The playlist list no longer shows an unnecessary horizontal scrollbar during a download.

## 0.3.0

### Added

- Cancel a running download and resume it later from the partial file.
- Choose between one video and the whole playlist when a link contains both.
- Status of every playlist item. Unavailable videos no longer stop or fail the rest.
- "Show in folder" button for the finished file.
- Clear error messages in all ten languages, with the technical log available on demand.
- Full keyboard control.

### Changed

- New interface with the same six themes.
- "Best" video quality now includes resolutions above 1080p. The built-in preview may not support them.
- MP3 quality levels show their approximate real bitrate.
- Live streams are skipped.
- Each release now ships the latest yt-dlp.

### Fixed

- A second click no longer starts a parallel download.
- The progress bar no longer stops at 84% while audio is downloading.
- Downloading a file that already exists shows the file instead of an empty message.
- 1080p, 720p and 480p now select the right quality for Shorts.
- Very long titles no longer exceed the file name limit.
- The update check no longer offers an older version.
- The playlist list is readable in light themes.
- Closing the app also stops yt-dlp.

### Security

- The interface can read only downloaded files instead of the whole disk.
- Links are validated in the backend before they reach yt-dlp.

Earlier versions are described on the [releases page](https://github.com/enviGit/yt-downloader/releases).
