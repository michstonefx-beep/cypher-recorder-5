use crate::audio::AudioEngine;
use crate::types::{
    AppSettings, EncoderPreference, EnvironmentInfo, QualityPreset, RecordingEntry, RecordingState,
    RecordingStatus,
};
use chrono::Local;
use std::fs;
use std::io::Write;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct ActiveSegment {
    child: Child,
    segment_path: PathBuf,
    started_at: Instant,
}

struct RecorderInner {
    state: RecordingState,
    accumulated_ms: u64,
    active_segment: Option<ActiveSegment>,
    segments: Vec<PathBuf>,
    temp_dir: Option<PathBuf>,
    final_output_path: Option<PathBuf>,
    active_encoder: Option<String>,
    session_settings: Option<AppSettings>,
    last_warning: Option<String>,
}

pub struct RecorderManager {
    inner: Arc<Mutex<RecorderInner>>,
}

impl RecorderManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(RecorderInner {
                state: RecordingState::Idle,
                accumulated_ms: 0,
                active_segment: None,
                segments: Vec::new(),
                temp_dir: None,
                final_output_path: None,
                active_encoder: None,
                session_settings: None,
                last_warning: None,
            })),
        }
    }

    pub fn spawn_status_ticker(&self, app: AppHandle) {
        let inner = Arc::clone(&self.inner);
        thread::Builder::new()
            .name("cypher-status-ticker".to_string())
            .spawn(move || loop {
                thread::sleep(Duration::from_millis(250));
                let status = {
                    let guard = match inner.lock() {
                        Ok(g) => g,
                        Err(_) => continue,
                    };
                    if guard.state == RecordingState::Idle {
                        continue;
                    }
                    build_status(&guard)
                };
                let _ = app.emit("recording-status", status);
            })
            .ok();
    }

    pub fn status(&self) -> RecordingStatus {
        let guard = self.inner.lock().unwrap();
        build_status(&guard)
    }

    pub fn start(
        &self,
        app: &AppHandle,
        audio: &AudioEngine,
        settings: &AppSettings,
    ) -> Result<RecordingStatus, String> {
        let mut guard = self.inner.lock().map_err(|_| "Recorder lock poisoned")?;
        if guard.state != RecordingState::Idle {
            return Err("A recording is already active or finalizing.".to_string());
        }

        let ffmpeg = resolve_ffmpeg_path(app)
            .ok_or_else(|| "FFmpeg binary not found. Place ffmpeg.exe alongside the app or install FFmpeg on PATH.".to_string())?;

        fs::create_dir_all(&settings.save_dir)
            .map_err(|e| format!("Unable to access save directory '{}': {e}", settings.save_dir))?;

        let timestamp = Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
        let temp_dir = PathBuf::from(&settings.save_dir).join(format!(".cypher_tmp_{timestamp}"));
        fs::create_dir_all(&temp_dir)
            .map_err(|e| format!("Failed to create temp segment directory: {e}"))?;

        let final_output = PathBuf::from(&settings.save_dir).join(format!("Cypher_{timestamp}.mp4"));
        let encoder = choose_encoder(&ffmpeg, settings.encoder_preference);

        let seg_path = temp_dir.join("seg_000.mkv");
        let seg = spawn_ffmpeg_segment(&ffmpeg, &seg_path, &encoder, settings, audio)?;

        guard.state = RecordingState::Recording;
        guard.accumulated_ms = 0;
        guard.active_segment = Some(seg);
        guard.segments = vec![seg_path];
        guard.temp_dir = Some(temp_dir);
        guard.final_output_path = Some(final_output);
        guard.active_encoder = Some(encoder);
        guard.session_settings = Some(settings.clone());
        guard.last_warning = None;

        let status = build_status(&guard);
        let _ = app.emit("recording-status", status.clone());
        Ok(status)
    }

    pub fn pause(&self, app: &AppHandle, audio: &AudioEngine) -> Result<RecordingStatus, String> {
        let mut guard = self.inner.lock().map_err(|_| "Recorder lock poisoned")?;
        if guard.state != RecordingState::Recording {
            return Err("Recording is not currently running.".to_string());
        }

        audio.set_paused(true);
        audio.stop_pipe();

        if let Some(mut seg) = guard.active_segment.take() {
            guard.accumulated_ms += seg.started_at.elapsed().as_millis() as u64;
            stop_ffmpeg_gracefully(&mut seg.child);
        }

        guard.state = RecordingState::Paused;
        let status = build_status(&guard);
        let _ = app.emit("recording-status", status.clone());
        Ok(status)
    }

    pub fn resume(&self, app: &AppHandle, audio: &AudioEngine) -> Result<RecordingStatus, String> {
        let mut guard = self.inner.lock().map_err(|_| "Recorder lock poisoned")?;
        if guard.state != RecordingState::Paused {
            return Err("Recording is not paused.".to_string());
        }

        let ffmpeg = resolve_ffmpeg_path(app)
            .ok_or_else(|| "FFmpeg binary not found when resuming recording.".to_string())?;
        let temp_dir = guard
            .temp_dir
            .clone()
            .ok_or_else(|| "Missing temp segment directory.".to_string())?;
        let encoder = guard
            .active_encoder
            .clone()
            .unwrap_or_else(|| "libx264".to_string());
        let settings = guard
            .session_settings
            .clone()
            .ok_or_else(|| "Missing recording session settings.".to_string())?;

        let idx = guard.segments.len();
        let seg_path = temp_dir.join(format!("seg_{idx:03}.mkv"));
        let seg = spawn_ffmpeg_segment(&ffmpeg, &seg_path, &encoder, &settings, audio)?;

        guard.segments.push(seg_path);
        guard.active_segment = Some(seg);
        guard.state = RecordingState::Recording;

        let status = build_status(&guard);
        let _ = app.emit("recording-status", status.clone());
        Ok(status)
    }

    pub fn stop(&self, app: &AppHandle, audio: &AudioEngine) -> Result<RecordingEntry, String> {
        let (active_seg, segments, temp_dir, final_output) = {
            let mut guard = self.inner.lock().map_err(|_| "Recorder lock poisoned")?;
            if guard.state != RecordingState::Recording && guard.state != RecordingState::Paused {
                return Err("No active recording to stop.".to_string());
            }
            guard.state = RecordingState::Finalizing;
            let _ = app.emit("recording-status", build_status(&guard));

            let seg = guard.active_segment.take();
            if let Some(ref s) = seg {
                guard.accumulated_ms += s.started_at.elapsed().as_millis() as u64;
            }
            (
                seg,
                guard.segments.clone(),
                guard.temp_dir.clone(),
                guard
                    .final_output_path
                    .clone()
                    .ok_or_else(|| "Missing output path".to_string())?,
            )
        };

        audio.set_paused(false);
        audio.stop_pipe();

        if let Some(mut seg) = active_seg {
            stop_ffmpeg_gracefully(&mut seg.child);
        }

        let ffmpeg = resolve_ffmpeg_path(app)
            .ok_or_else(|| "FFmpeg missing during MP4 finalization.".to_string())?;

        let valid_segments: Vec<PathBuf> = segments
            .into_iter()
            .filter(|p| p.exists() && fs::metadata(p).map(|m| m.len() > 0).unwrap_or(false))
            .collect();

        let finalize_res = if valid_segments.is_empty() {
            Err("No valid video segment was captured by FFmpeg.".to_string())
        } else if valid_segments.len() == 1 {
            remux_single_mp4(&ffmpeg, &valid_segments[0], &final_output)
        } else if let Some(ref tdir) = temp_dir {
            concat_mp4_segments(&ffmpeg, tdir, &valid_segments, &final_output)
        } else {
            Err("Missing temp directory for segment merge.".to_string())
        };

        // Reset state back to Idle regardless of finalize result
        {
            let mut guard = self.inner.lock().map_err(|_| "Recorder lock poisoned")?;
            guard.state = RecordingState::Idle;
            guard.accumulated_ms = 0;
            guard.active_segment = None;
            guard.segments.clear();
            guard.temp_dir = None;
            guard.final_output_path = None;
            guard.active_encoder = None;
            guard.session_settings = None;
            let _ = app.emit("recording-status", build_status(&guard));
        }

        finalize_res?;

        // Clean temporary segment folder only after verifying output MP4 exists
        if let Some(tdir) = temp_dir {
            let _ = fs::remove_dir_all(tdir);
        }

        let meta = fs::metadata(&final_output)
            .map_err(|e| format!("Saved file verification failed: {e}"))?;
        let entry = RecordingEntry {
            file_name: final_output
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "Cypher.mp4".to_string()),
            file_path: final_output.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            created_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
            kind: "video".to_string(),
        };

        let _ = app.emit("recording-finished", entry.clone());
        Ok(entry)
    }
}

fn build_status(guard: &RecorderInner) -> RecordingStatus {
    let active_ms = guard
        .active_segment
        .as_ref()
        .map(|s| s.started_at.elapsed().as_millis() as u64)
        .unwrap_or(0);
    RecordingStatus {
        state: guard.state,
        elapsed_ms: guard.accumulated_ms + active_ms,
        segment_count: guard.segments.len() as u32,
        active_encoder: guard.active_encoder.clone(),
        output_file: guard
            .final_output_path
            .as_ref()
            .map(|p| p.to_string_lossy().to_string()),
        warning: guard.last_warning.clone(),
    }
}

fn apply_windows_flags(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

pub fn resolve_ffmpeg_path(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("ffmpeg.exe"));
            candidates.push(dir.join("ffmpeg-x86_64-pc-windows-msvc.exe"));
            candidates.push(dir.join("ffmpeg"));
            candidates.push(dir.join("binaries").join("ffmpeg-x86_64-pc-windows-msvc.exe"));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("ffmpeg.exe"));
        candidates.push(res_dir.join("binaries").join("ffmpeg.exe"));
    }

    for path in candidates {
        if path.exists() {
            return Some(path);
        }
    }

    // Fallback to PATH
    let mut cmd = Command::new("ffmpeg");
    cmd.arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    apply_windows_flags(&mut cmd);
    if cmd.status().map(|s| s.success()).unwrap_or(false) {
        return Some(PathBuf::from("ffmpeg"));
    }
    None
}

fn test_qsv_hardware(ffmpeg: &Path) -> bool {
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=64x64:d=0.1",
        "-frames:v",
        "1",
        "-c:v",
        "h264_qsv",
        "-look_ahead",
        "0",
        "-f",
        "null",
        "-",
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::null());
    apply_windows_flags(&mut cmd);
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

fn choose_encoder(ffmpeg: &Path, pref: EncoderPreference) -> String {
    match pref {
        EncoderPreference::CpuX264 => "libx264".to_string(),
        EncoderPreference::QuickSync => {
            if test_qsv_hardware(ffmpeg) {
                "h264_qsv".to_string()
            } else {
                "libx264".to_string()
            }
        }
        EncoderPreference::Auto => {
            if test_qsv_hardware(ffmpeg) {
                "h264_qsv".to_string()
            } else {
                "libx264".to_string()
            }
        }
    }
}

pub fn probe_environment(app: &AppHandle, settings: &AppSettings) -> EnvironmentInfo {
    let screen_resolution = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let s = m.size();
            format!("{} × {}", s.width, s.height)
        })
        .unwrap_or_else(|| "Primary Desktop".to_string());

    let ffmpeg_path = resolve_ffmpeg_path(app);
    let mut ffmpeg_version = None;
    let mut qsv_available = false;

    if let Some(ref ff) = ffmpeg_path {
        let mut ver_cmd = Command::new(ff);
        ver_cmd.arg("-version");
        apply_windows_flags(&mut ver_cmd);
        if let Ok(out) = ver_cmd.output() {
            if let Ok(txt) = String::from_utf8(out.stdout) {
                ffmpeg_version = txt.lines().next().map(|l| l.trim().to_string());
            }
        }
        qsv_available = test_qsv_hardware(ff);
    }

    let active_encoder_preview = match (ffmpeg_path.is_some(), settings.encoder_preference, qsv_available) {
        (false, _, _) => "FFmpeg missing".to_string(),
        (true, EncoderPreference::CpuX264, _) => "libx264 (CPU)".to_string(),
        (true, EncoderPreference::QuickSync, true) => "h264_qsv (Intel Quick Sync)".to_string(),
        (true, EncoderPreference::QuickSync, false) => "libx264 (QSV unavailable -> CPU fallback)".to_string(),
        (true, EncoderPreference::Auto, true) => "h264_qsv (Intel Quick Sync)".to_string(),
        (true, EncoderPreference::Auto, false) => "libx264 (CPU fallback)".to_string(),
    };

    EnvironmentInfo {
        runtime: "tauri-windows".to_string(),
        ffmpeg_available: ffmpeg_path.is_some(),
        ffmpeg_path: ffmpeg_path.map(|p| p.to_string_lossy().to_string()),
        ffmpeg_version,
        qsv_available,
        active_encoder_preview,
        screen_resolution,
        output_resolution: "1920 × 1080".to_string(),
        target_fps: 30,
    }
}

fn spawn_ffmpeg_segment(
    ffmpeg: &Path,
    seg_path: &Path,
    encoder: &str,
    settings: &AppSettings,
    audio: &AudioEngine,
) -> Result<ActiveSegment, String> {
    let use_audio = settings.capture_system_audio || settings.capture_mic_audio;
    let listener = if use_audio {
        let l = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("Failed to bind local audio pipe: {e}"))?;
        l.set_nonblocking(true)
            .map_err(|e| format!("Failed to configure audio listener: {e}"))?;
        Some(l)
    } else {
        None
    };

    let mut args: Vec<String> = vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "warning".into(),
        "-y".into(),
        "-f".into(),
        "gdigrab".into(),
        "-framerate".into(),
        "30".into(),
        "-draw_mouse".into(),
        if settings.show_cursor { "1" } else { "0" }.into(),
        "-i".into(),
        "desktop".into(),
    ];

    if let Some(ref l) = listener {
        let port = l.local_addr().map_err(|e| e.to_string())?.port();
        args.extend([
            "-thread_queue_size".into(),
            "512".into(),
            "-f".into(),
            "s16le".into(),
            "-ar".into(),
            "48000".into(),
            "-ac".into(),
            "2".into(),
            "-i".into(),
            format!("tcp://127.0.0.1:{port}"),
        ]);
    }

    // Upscale 1600x900 (or any desktop resolution) cleanly to 1920x1080 @ 30fps
    args.extend([
        "-vf".into(),
        "scale=1920:1080:flags=bicubic,format=yuv420p".into(),
        "-r".into(),
        "30".into(),
        "-g".into(),
        "60".into(),
    ]);

    if encoder == "h264_qsv" {
        let q = match settings.quality {
            QualityPreset::Low => "28",
            QualityPreset::Balanced => "23",
            QualityPreset::High => "18",
        };
        args.extend([
            "-c:v".into(),
            "h264_qsv".into(),
            "-preset".into(),
            "faster".into(),
            "-global_quality".into(),
            q.into(),
            "-look_ahead".into(),
            "0".into(),
        ]);
    } else {
        let crf = match settings.quality {
            QualityPreset::Low => "26",
            QualityPreset::Balanced => "23",
            QualityPreset::High => "19",
        };
        // Capped at 3 threads on 2C/4T i5-4300U so Windows & WASAPI stay responsive
        args.extend([
            "-c:v".into(),
            "libx264".into(),
            "-preset".into(),
            "veryfast".into(),
            "-crf".into(),
            crf.into(),
            "-tune".into(),
            "zerolatency".into(),
            "-threads".into(),
            "3".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
        ]);
    }

    if use_audio {
        args.extend([
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            "160k".into(),
            "-ac".into(),
            "2".into(),
            "-ar".into(),
            "48000".into(),
        ]);
    }

    // Write crash-safe Matroska intermediate segment, remuxed to faststart MP4 on Stop
    args.push(seg_path.to_string_lossy().to_string());

    let mut cmd = Command::new(ffmpeg);
    cmd.args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    apply_windows_flags(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start FFmpeg process: {e}"))?;

    let stderr_log = Arc::new(Mutex::new(String::new()));
    if let Some(stderr_pipe) = child.stderr.take() {
        let log_clone = Arc::clone(&stderr_log);
        thread::Builder::new()
            .name("cypher-ffmpeg-stderr".to_string())
            .spawn(move || {
                use std::io::{BufRead, BufReader};
                let reader = BufReader::new(stderr_pipe);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut guard) = log_clone.lock() {
                        if guard.len() > 8192 {
                            guard.clear();
                        }
                        guard.push_str(&line);
                        guard.push('\n');
                    }
                }
            })
            .ok();
    }

    if let Some(l) = listener {
        let start = Instant::now();
        loop {
            match l.accept() {
                Ok((stream, _)) => {
                    audio.start_pipe(stream);
                    break;
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if let Ok(Some(status)) = child.try_wait() {
                        thread::sleep(Duration::from_millis(50));
                        let err_msg = stderr_log
                            .lock()
                            .map(|g| g.trim().to_string())
                            .unwrap_or_default();
                        return Err(format!(
                            "FFmpeg exited early ({status}): {err_msg}"
                        ));
                    }
                    if start.elapsed() > Duration::from_secs(6) {
                        let _ = child.kill();
                        return Err("Timed out waiting for FFmpeg audio pipe connection.".to_string());
                    }
                    thread::sleep(Duration::from_millis(15));
                }
                Err(e) => {
                    let _ = child.kill();
                    return Err(format!("Audio pipe accept error: {e}"));
                }
            }
        }
    }

    Ok(ActiveSegment {
        child,
        segment_path: seg_path.to_path_buf(),
        started_at: Instant::now(),
    })
}

fn stop_ffmpeg_gracefully(child: &mut Child) {
    if let Some(ref mut stdin) = child.stdin {
        let _ = stdin.write_all(b"q\n");
        let _ = stdin.flush();
    }
    let deadline = Instant::now() + Duration::from_secs(6);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) if Instant::now() < deadline => {
                thread::sleep(Duration::from_millis(50));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return;
            }
        }
    }
}

fn remux_single_mp4(ffmpeg: &Path, input: &Path, output: &Path) -> Result<(), String> {
    let input_str = input.to_string_lossy();
    let output_str = output.to_string_lossy();
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-fflags",
        "+genpts",
        "-i",
        input_str.as_ref(),
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        output_str.as_ref(),
    ]);
    apply_windows_flags(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| format!("Failed to finalize MP4: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "MP4 finalization failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(())
}

fn concat_mp4_segments(
    ffmpeg: &Path,
    temp_dir: &Path,
    segments: &[PathBuf],
    output: &Path,
) -> Result<(), String> {
    let concat_list = temp_dir.join("concat.txt");
    let mut list_content = String::new();
    for seg in segments {
        let escaped = seg
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "'\\''");
        list_content.push_str(&format!("file '{escaped}'\n"));
    }
    fs::write(&concat_list, list_content)
        .map_err(|e| format!("Failed to write concat manifest: {e}"))?;

    let concat_str = concat_list.to_string_lossy();
    let output_str = output.to_string_lossy();
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-fflags",
        "+genpts",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        concat_str.as_ref(),
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        output_str.as_ref(),
    ]);
    apply_windows_flags(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| format!("Failed to merge paused segments: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "Segment merge failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(())
}

pub fn capture_screenshot_png(app: &AppHandle, settings: &AppSettings) -> Result<RecordingEntry, String> {
    let ffmpeg = resolve_ffmpeg_path(app)
        .ok_or_else(|| "FFmpeg binary not found for screenshot capture.".to_string())?;
    fs::create_dir_all(&settings.save_dir)
        .map_err(|e| format!("Unable to create save directory: {e}"))?;

    let timestamp = Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
    let out_path = PathBuf::from(&settings.save_dir)
        .join(format!("Cypher_Screenshot_{timestamp}.png"));
    let out_str = out_path.to_string_lossy();

    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "gdigrab",
        "-framerate",
        "1",
        "-draw_mouse",
        if settings.show_cursor { "1" } else { "0" },
        "-i",
        "desktop",
        "-frames:v",
        "1",
        "-vf",
        "scale=1920:1080:flags=bicubic",
        out_str.as_ref(),
    ]);
    apply_windows_flags(&mut cmd);

    let out = cmd
        .output()
        .map_err(|e| format!("Screenshot command failed: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "Screenshot capture error: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    let meta = fs::metadata(&out_path)
        .map_err(|e| format!("Screenshot file verification failed: {e}"))?;

    let entry = RecordingEntry {
        file_name: out_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default(),
        file_path: out_path.to_string_lossy().to_string(),
        size_bytes: meta.len(),
        created_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        kind: "screenshot".to_string(),
    };
    let _ = app.emit("screenshot-captured", entry.clone());
    Ok(entry)
}

pub fn list_saved_recordings(save_dir: &str) -> Vec<RecordingEntry> {
    let dir = Path::new(save_dir);
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        let kind = match ext.as_str() {
            "mp4" => "video",
            "png" => "screenshot",
            _ => continue,
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let created_at = meta
            .modified()
            .ok()
            .map(|t| {
                let dt: chrono::DateTime<Local> = t.into();
                dt.format("%Y-%m-%d %H:%M:%S").to_string()
            })
            .unwrap_or_default();
        list.push(RecordingEntry {
            file_name: entry.file_name().to_string_lossy().to_string(),
            file_path: path.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            created_at,
            kind: kind.to_string(),
        });
    }
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    list
}
