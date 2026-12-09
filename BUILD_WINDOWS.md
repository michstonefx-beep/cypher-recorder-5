# Building Cypher Recorder for Windows 10 (64-bit)

Cypher Recorder is a genuine Windows desktop application built with **Tauri v2**, a **Rust** native backend (`cpal` WASAPI audio capture + process management), and a **bundled FFmpeg** recording engine.

Your target PC requires **no Python, no Node.js, and no Rust** to run the finished `.exe` installer or portable executable.

---

## Option 1: Cloud Build via GitHub Actions (Zero Dev Tools on Your PC)

If you don't want to install Rust, Visual Studio Build Tools, or Node.js on your Windows 10 laptop:

1. Download the project ZIP from Cypher Recorder (or push this folder to a private/public GitHub repository).
2. Open the repository on GitHub and click the **Actions** tab.
3. Select **Build Cypher Recorder (Windows x64)** and click **Run workflow**.
4. When finished (~4–6 minutes), download the **Cypher-Recorder-Windows-x64** artifact containing:
   - `Cypher Recorder_1.0.0_x64-setup.exe` (Windows NSIS installer with FFmpeg bundled)
   - `Cypher Recorder_1.0.0_x64_en-US.msi`
   - `Cypher-Recorder-Portable-win64.zip` (extract and run `Cypher Recorder.exe` directly)

---

## Option 2: Build Locally on Windows 10

Prerequisites (only needed on the build machine, **not** on end-user machines):
- [Node.js 20+](https://nodejs.org/)
- [Rustup](https://rustup.rs/) (`x86_64-pc-windows-msvc`)
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (Desktop development with C++)

Run in PowerShell from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

The script automatically downloads static `ffmpeg.exe`, bundles the frontend, compiles Rust with LTO enabled, and outputs installers in `src-tauri\target\release\bundle\nsis\`.

---

## Hardware Notes for Intel Core i5-4300U / 6 GB RAM / 1600×900

- **Output Resolution**: Captures the full `1600 × 900` desktop via Windows `gdigrab` and upscales cleanly to `1920 × 1080` at `30 FPS` in MP4 (`H.264 + AAC`).
- **Intel Quick Sync (`h264_qsv`)**: Automatically tested at startup via a 1-frame hardware probe (`-look_ahead 0` for Haswell HD 4400 compatibility). If Quick Sync succeeds, hardware encoding runs with minimal CPU load; if unavailable, it automatically falls back to `libx264 -preset veryfast -threads 3` (leaving 1 logical thread free for Windows and WASAPI audio).
- **Audio Engine**: Captures Windows system audio via WASAPI loopback (no "Stereo Mix" driver setting required) and your selected wireless microphone via WASAPI input, mixed at 48 kHz stereo with a 1.6 s packet-stall watchdog that alerts you if your wireless mic stops delivering audio frames.
- **Pause / Resume & Corruption Protection**: Active segments write fragmented MP4 atoms (`+frag_keyframe+empty_moov+default_base_moof`), pause cleanly flushes and closes each segment (`'q'` via stdin), and Stop runs a lossless `-c copy -movflags +faststart` merge so A/V stays synchronized across pauses.

---

## Checklist of Physical Windows 10 PC Tests

Because this project was authored in a Linux cloud environment without a Windows 10 GPU/WASAPI host attached, verify these items on your physical laptop after installing:

1. **Quick Sync Probe**: Confirm whether the Hardware Probe badge reports `h264_qsv (Intel Quick Sync)` or `libx264 (CPU fallback)` on your specific Intel HD Graphics driver version.
2. **Wireless Mic Disconnect Watchdog**: Start a recording, turn off or move out of range with your wireless microphone, and verify the UI warns *"Microphone is connected, but no audio frames are arriving"* or *"Wireless microphone disconnected"* while video + system audio continue saving cleanly.
3. **Pause / Resume Sync**: Record 15 s -> Pause 10 s -> Resume 15 s -> Stop, and play the resulting MP4 to verify smooth audio/video alignment across the pause boundary.
4. **Global Shortcuts**: Test `Ctrl+Shift+R`, `Ctrl+Shift+P`, and `Ctrl+Shift+S` while another full-screen or desktop window has focus.
