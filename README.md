# Sheldon File Converter

A private, in-browser file converter for images, audio, and video.

## Features

- Convert JPG and PNG images to PDF, or convert images to PNG, JPG, or WEBP
- Convert audio to MP3 or WAV
- Convert video to MP4 or WEBM
- Extract MP3 or WAV audio from MP4 and MKV video
- Set an optional maximum output size; lossy formats retry with stronger compression
- Drag-and-drop uploads
- Local FFmpeg processing with no server uploads

## Development

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
npm run preview
```

## Portable desktop builds

Install dependencies once while online, then package the offline desktop app:

```bash
npm install
npm run package:linux
```

On Windows, run `npm run package:win` to create the portable `.exe` and setup
installer `.exe`. The setup installer lets you choose an installation folder
and creates Start Menu and desktop shortcuts. On Linux, `npm run package:win:portable`
creates the portable Windows `.exe`; building the setup installer from Linux
requires Wine. The Linux `.AppImage` is created by `npm run package:linux`.
Desktop packages are written to `release/`.
After pushing the project to GitHub, the **Build desktop packages** workflow can
also be started manually to download Windows and Linux packages from its run.
On Linux, run `chmod +x run-linux.sh && ./run-linux.sh`; it launches the AppImage
if present, or starts the desktop app from the installed project dependencies.
After packaging, the app converts files locally and does not need an internet
connection.
