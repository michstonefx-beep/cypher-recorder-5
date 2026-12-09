use crate::types::{AudioDeviceInfo, AudioTelemetry};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::collections::VecDeque;
use std::io::Write;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const TARGET_SAMPLE_RATE: u32 = 48_000;
const CHANNELS: usize = 2;
const TICK_MS: u64 = 20;
const FRAMES_PER_TICK: usize = (TARGET_SAMPLE_RATE as usize * TICK_MS as usize) / 1000; // 960 frames
const SAMPLES_PER_TICK: usize = FRAMES_PER_TICK * CHANNELS; // 1920 f32 samples
const MAX_RING_SAMPLES: usize = SAMPLES_PER_TICK * 8; // 160ms cap to prevent drift/latency

pub enum AudioCommand {
    Configure {
        mic_id: Option<String>,
        capture_system: bool,
        capture_mic: bool,
    },
    StartPipe(TcpStream),
    SetPaused(bool),
    StopPipe,
    RefreshDevices,
}

#[derive(Default)]
struct SharedBuffer {
    ring: VecDeque<f32>,
    last_rms: f32,
    last_peak: f32,
}

impl SharedBuffer {
    fn push_stereo_48k(&mut self, samples: &[f32]) {
        let mut sum_sq = 0.0f32;
        let mut peak = 0.0f32;
        for &s in samples {
            sum_sq += s * s;
            let abs = s.abs();
            if abs > peak {
                peak = abs;
            }
            if self.ring.len() >= MAX_RING_SAMPLES {
                self.ring.pop_front();
            }
            self.ring.push_back(s);
        }
        if !samples.is_empty() {
            let rms = (sum_sq / samples.len() as f32).sqrt();
            self.last_rms = self.last_rms * 0.45 + rms * 0.55;
            self.last_peak = peak.max(self.last_peak * 0.7);
        }
    }

    fn pop_samples(&mut self, count: usize, out: &mut Vec<f32>) {
        out.clear();
        out.reserve(count);
        for _ in 0..count {
            out.push(self.ring.pop_front().unwrap_or(0.0));
        }
        // Decay meters smoothly when buffer is drained/silent
        self.last_rms *= 0.85;
        self.last_peak *= 0.82;
    }
}

pub struct AudioEngine {
    tx: mpsc::Sender<AudioCommand>,
    latest_telemetry: Arc<Mutex<AudioTelemetry>>,
}

impl AudioEngine {
    pub fn start(
        app: AppHandle,
        initial_mic_id: Option<String>,
        capture_system: bool,
        capture_mic: bool,
    ) -> Self {
        let (tx, rx) = mpsc::channel::<AudioCommand>();
        let latest_telemetry = Arc::new(Mutex::new(AudioTelemetry::default()));
        let telemetry_clone = Arc::clone(&latest_telemetry);

        thread::Builder::new()
            .name("cypher-audio-engine".to_string())
            .spawn(move || {
                run_audio_thread(
                    app,
                    rx,
                    telemetry_clone,
                    initial_mic_id,
                    capture_system,
                    capture_mic,
                );
            })
            .expect("failed to spawn audio thread");

        Self {
            tx,
            latest_telemetry,
        }
    }

    pub fn configure(&self, mic_id: Option<String>, capture_system: bool, capture_mic: bool) {
        let _ = self.tx.send(AudioCommand::Configure {
            mic_id,
            capture_system,
            capture_mic,
        });
    }

    pub fn start_pipe(&self, stream: TcpStream) {
        let _ = self.tx.send(AudioCommand::StartPipe(stream));
    }

    pub fn set_paused(&self, paused: bool) {
        let _ = self.tx.send(AudioCommand::SetPaused(paused));
    }

    pub fn stop_pipe(&self) {
        let _ = self.tx.send(AudioCommand::StopPipe);
    }

    pub fn refresh_devices(&self) {
        let _ = self.tx.send(AudioCommand::RefreshDevices);
    }

    pub fn get_telemetry(&self) -> AudioTelemetry {
        self.latest_telemetry
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }
}

pub fn list_input_devices() -> Vec<AudioDeviceInfo> {
    let host = cpal::default_host();
    let default_name = host
        .default_input_device()
        .and_then(|d| d.name().ok());

    let mut devices_out = Vec::new();
    if let Ok(devices) = host.input_devices() {
        for dev in devices {
            let Ok(name) = dev.name() else {
                continue;
            };
            let cfg = dev.default_input_config().ok();
            let (sample_rate, channels, is_connected) = match cfg {
                Some(c) => (c.sample_rate().0, c.channels(), true),
                None => (48_000, 1, false),
            };
            devices_out.push(AudioDeviceInfo {
                id: name.clone(),
                is_default: default_name.as_deref() == Some(name.as_str()),
                name,
                is_connected,
                sample_rate,
                channels,
            });
        }
    }
    devices_out
}

fn to_dbfs(rms: f32) -> (f32, f32) {
    if rms <= 1e-6 {
        return (0.0, -60.0);
    }
    let db = (20.0 * rms.log10()).clamp(-60.0, 0.0);
    let norm = ((db + 60.0) / 60.0).clamp(0.0, 1.0);
    (norm, db)
}

fn convert_to_stereo_48k(
    input: &[f32],
    src_channels: usize,
    src_rate: u32,
) -> Vec<f32> {
    if input.is_empty() || src_channels == 0 {
        return Vec::new();
    }
    let src_frames = input.len() / src_channels;
    if src_frames == 0 {
        return Vec::new();
    }

    // First downmix/upmix to stereo at source rate
    let mut stereo = Vec::with_capacity(src_frames * 2);
    for f in 0..src_frames {
        let base = f * src_channels;
        if src_channels == 1 {
            let s = input[base];
            stereo.push(s);
            stereo.push(s);
        } else {
            stereo.push(input[base]);
            stereo.push(input[base + 1]);
        }
    }

    if src_rate == TARGET_SAMPLE_RATE || src_frames < 2 {
        return stereo;
    }

    // Linear resampling to 48000 Hz
    let ratio = TARGET_SAMPLE_RATE as f64 / src_rate as f64;
    let dst_frames = ((src_frames as f64) * ratio).round().max(1.0) as usize;
    let mut out = Vec::with_capacity(dst_frames * 2);
    for df in 0..dst_frames {
        let src_pos = (df as f64) / ratio;
        let idx = (src_pos.floor() as usize).min(src_frames - 1);
        let next = (idx + 1).min(src_frames - 1);
        let frac = (src_pos - idx as f64) as f32;

        let l0 = stereo[idx * 2];
        let r0 = stereo[idx * 2 + 1];
        let l1 = stereo[next * 2];
        let r1 = stereo[next * 2 + 1];

        out.push(l0 + (l1 - l0) * frac);
        out.push(r0 + (r1 - r0) * frac);
    }
    out
}

fn open_stream_into_buffer(
    device: &cpal::Device,
    supported: &cpal::SupportedStreamConfig,
    buf: Arc<Mutex<SharedBuffer>>,
    last_cb_ms: Arc<AtomicU64>,
    packets_counter: Arc<AtomicU64>,
    err_flag: Arc<AtomicBool>,
    epoch: Instant,
) -> Result<cpal::Stream, String> {
    let config: cpal::StreamConfig = supported.clone().into();
    let src_channels = config.channels as usize;
    let src_rate = config.sample_rate.0;

    let err_flag_cb = Arc::clone(&err_flag);
    let err_fn = move |_err| {
        err_flag_cb.store(true, Ordering::Relaxed);
    };

    let stream = match supported.sample_format() {
        cpal::SampleFormat::F32 => device.build_input_stream(
            &config,
            move |data: &[f32], _| {
                let stereo = convert_to_stereo_48k(data, src_channels, src_rate);
                if let Ok(mut guard) = buf.lock() {
                    guard.push_stereo_48k(&stereo);
                }
                last_cb_ms.store(epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
                packets_counter.fetch_add(1, Ordering::Relaxed);
            },
            err_fn,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            &config,
            move |data: &[i16], _| {
                let floats: Vec<f32> = data.iter().map(|&s| s as f32 / 32768.0).collect();
                let stereo = convert_to_stereo_48k(&floats, src_channels, src_rate);
                if let Ok(mut guard) = buf.lock() {
                    guard.push_stereo_48k(&stereo);
                }
                last_cb_ms.store(epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
                packets_counter.fetch_add(1, Ordering::Relaxed);
            },
            err_fn,
            None,
        ),
        cpal::SampleFormat::I32 => device.build_input_stream(
            &config,
            move |data: &[i32], _| {
                let floats: Vec<f32> = data.iter().map(|&s| s as f32 / 2_147_483_648.0).collect();
                let stereo = convert_to_stereo_48k(&floats, src_channels, src_rate);
                if let Ok(mut guard) = buf.lock() {
                    guard.push_stereo_48k(&stereo);
                }
                last_cb_ms.store(epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
                packets_counter.fetch_add(1, Ordering::Relaxed);
            },
            err_fn,
            None,
        ),
        cpal::SampleFormat::U16 => device.build_input_stream(
            &config,
            move |data: &[u16], _| {
                let floats: Vec<f32> = data
                    .iter()
                    .map(|&s| (s as f32 - 32768.0) / 32768.0)
                    .collect();
                let stereo = convert_to_stereo_48k(&floats, src_channels, src_rate);
                if let Ok(mut guard) = buf.lock() {
                    guard.push_stereo_48k(&stereo);
                }
                last_cb_ms.store(epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
                packets_counter.fetch_add(1, Ordering::Relaxed);
            },
            err_fn,
            None,
        ),
        other => {
            return Err(format!("Unsupported sample format: {other:?}"));
        }
    }
    .map_err(|e| format!("Failed to build audio stream: {e}"))?;

    stream
        .play()
        .map_err(|e| format!("Failed to start audio stream: {e}"))?;
    err_flag.store(false, Ordering::Relaxed);
    Ok(stream)
}

fn run_audio_thread(
    app: AppHandle,
    rx: mpsc::Receiver<AudioCommand>,
    latest_telemetry: Arc<Mutex<AudioTelemetry>>,
    mut selected_mic_id: Option<String>,
    mut capture_system: bool,
    mut capture_mic: bool,
) {
    let epoch = Instant::now();
    let host = cpal::default_host();

    let sys_buf = Arc::new(Mutex::new(SharedBuffer::default()));
    let mic_buf = Arc::new(Mutex::new(SharedBuffer::default()));

    let sys_last_cb_ms = Arc::new(AtomicU64::new(0));
    let sys_packets = Arc::new(AtomicU64::new(0));
    let sys_err = Arc::new(AtomicBool::new(false));

    let mic_last_cb_ms = Arc::new(AtomicU64::new(0));
    let mic_packets = Arc::new(AtomicU64::new(0));
    let mic_err = Arc::new(AtomicBool::new(false));

    let mut sys_stream: Option<cpal::Stream> = None;
    let mut mic_stream: Option<cpal::Stream> = None;
    let mut mic_connected = false;
    let mut mic_resolved_name: Option<String> = None;
    let mut sys_connected = false;

    let mut active_pipe: Option<TcpStream> = None;
    let mut paused = false;
    let mut last_reconnect_attempt = Instant::now() - Duration::from_secs(10);
    let mut last_warning_emitted: Option<String> = None;
    let mut tick_count: u64 = 0;

    let mut sys_scratch = Vec::with_capacity(SAMPLES_PER_TICK);
    let mut mic_scratch = Vec::with_capacity(SAMPLES_PER_TICK);
    let mut pcm_bytes = Vec::with_capacity(SAMPLES_PER_TICK * 2);

    let rebuild_streams = |host: &cpal::Host,
                           capture_sys: bool,
                           capture_mic: bool,
                           mic_id: &Option<String>,
                           sys_stream: &mut Option<cpal::Stream>,
                           mic_stream: &mut Option<cpal::Stream>,
                           sys_connected: &mut bool,
                           mic_connected: &mut bool,
                           mic_resolved_name: &mut Option<String>| {
        // System loopback stream (Windows WASAPI allows building an input stream on default output device)
        *sys_stream = None;
        *sys_connected = false;
        if capture_sys {
            if let Some(out_dev) = host.default_output_device() {
                if let Ok(cfg) = out_dev.default_output_config() {
                    if let Ok(stream) = open_stream_into_buffer(
                        &out_dev,
                        &cfg,
                        Arc::clone(&sys_buf),
                        Arc::clone(&sys_last_cb_ms),
                        Arc::clone(&sys_packets),
                        Arc::clone(&sys_err),
                        epoch,
                    ) {
                        *sys_stream = Some(stream);
                        *sys_connected = true;
                    }
                }
            }
        }

        // Microphone input stream
        *mic_stream = None;
        *mic_connected = false;
        *mic_resolved_name = None;
        if capture_mic {
            let target_dev = if let Some(wanted) = mic_id {
                host.input_devices()
                    .ok()
                    .and_then(|mut devs| devs.find(|d| d.name().ok().as_deref() == Some(wanted.as_str())))
            } else {
                host.default_input_device()
            };

            if let Some(dev) = target_dev {
                let name = dev.name().ok();
                *mic_resolved_name = name;
                if let Ok(cfg) = dev.default_input_config() {
                    if let Ok(stream) = open_stream_into_buffer(
                        &dev,
                        &cfg,
                        Arc::clone(&mic_buf),
                        Arc::clone(&mic_last_cb_ms),
                        Arc::clone(&mic_packets),
                        Arc::clone(&mic_err),
                        epoch,
                    ) {
                        *mic_stream = Some(stream);
                        *mic_connected = true;
                    }
                }
            } else if let Some(wanted) = mic_id {
                *mic_resolved_name = Some(wanted.clone());
            }
        }
    };

    rebuild_streams(
        &host,
        capture_system,
        capture_mic,
        &selected_mic_id,
        &mut sys_stream,
        &mut mic_stream,
        &mut sys_connected,
        &mut mic_connected,
        &mut mic_resolved_name,
    );

    let mut next_tick = Instant::now();

    loop {
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                AudioCommand::Configure {
                    mic_id,
                    capture_system: cs,
                    capture_mic: cm,
                } => {
                    selected_mic_id = mic_id;
                    capture_system = cs;
                    capture_mic = cm;
                    mic_packets.store(0, Ordering::Relaxed);
                    mic_last_cb_ms.store(epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
                    rebuild_streams(
                        &host,
                        capture_system,
                        capture_mic,
                        &selected_mic_id,
                        &mut sys_stream,
                        &mut mic_stream,
                        &mut sys_connected,
                        &mut mic_connected,
                        &mut mic_resolved_name,
                    );
                }
                AudioCommand::StartPipe(stream) => {
                    let _ = stream.set_nodelay(true);
                    active_pipe = Some(stream);
                    paused = false;
                }
                AudioCommand::SetPaused(p) => {
                    paused = p;
                }
                AudioCommand::StopPipe => {
                    active_pipe = None;
                    paused = false;
                }
                AudioCommand::RefreshDevices => {
                    rebuild_streams(
                        &host,
                        capture_system,
                        capture_mic,
                        &selected_mic_id,
                        &mut sys_stream,
                        &mut mic_stream,
                        &mut sys_connected,
                        &mut mic_connected,
                        &mut mic_resolved_name,
                    );
                }
            }
        }

        // Pop aligned 20ms frame chunks
        let (sys_rms, mic_rms) = {
            let s_rms = if let Ok(mut g) = sys_buf.lock() {
                g.pop_samples(SAMPLES_PER_TICK, &mut sys_scratch);
                g.last_rms
            } else {
                sys_scratch.clear();
                sys_scratch.resize(SAMPLES_PER_TICK, 0.0);
                0.0
            };
            let m_rms = if let Ok(mut g) = mic_buf.lock() {
                g.pop_samples(SAMPLES_PER_TICK, &mut mic_scratch);
                g.last_rms
            } else {
                mic_scratch.clear();
                mic_scratch.resize(SAMPLES_PER_TICK, 0.0);
                0.0
            };
            (s_rms, m_rms)
        };

        // Write steady mixed PCM stream into FFmpeg pipe if recording and not paused
        if !paused {
            if let Some(ref mut pipe) = active_pipe {
                pcm_bytes.clear();
                for i in 0..SAMPLES_PER_TICK {
                    let s = if capture_system { sys_scratch[i] } else { 0.0 };
                    let m = if capture_mic { mic_scratch[i] } else { 0.0 };
                    let mixed = (s + m).clamp(-1.0, 1.0);
                    let sample_i16 = (mixed * 32767.0) as i16;
                    pcm_bytes.extend_from_slice(&sample_i16.to_le_bytes());
                }
                if pipe.write_all(&pcm_bytes).is_err() {
                    active_pipe = None;
                }
            }
        }

        // Watchdog for wireless microphone connection vs actual frame capture
        let now_ms = epoch.elapsed().as_millis() as u64;
        let mic_pkts = mic_packets.load(Ordering::Relaxed);
        let mic_last = mic_last_cb_ms.load(Ordering::Relaxed);
        let mic_stall_ms = if mic_pkts == 0 {
            if mic_connected {
                now_ms.saturating_sub(mic_last)
            } else {
                0
            }
        } else {
            now_ms.saturating_sub(mic_last)
        };

        let mic_has_err = mic_err.load(Ordering::Relaxed);
        let mic_capturing = capture_mic
            && mic_connected
            && !mic_has_err
            && mic_pkts > 0
            && mic_stall_ms < 1600;

        // Auto-attempt wireless mic reconnect every 2.5s if enabled and disconnected/errored
        if capture_mic
            && (!mic_connected || mic_has_err || (mic_pkts > 0 && mic_stall_ms > 2500))
            && last_reconnect_attempt.elapsed() > Duration::from_millis(2500)
        {
            last_reconnect_attempt = Instant::now();
            rebuild_streams(
                &host,
                capture_system,
                capture_mic,
                &selected_mic_id,
                &mut sys_stream,
                &mut mic_stream,
                &mut sys_connected,
                &mut mic_connected,
                &mut mic_resolved_name,
            );
        }

        let mic_warning = if !capture_mic {
            None
        } else if !mic_connected {
            Some("Selected microphone is disconnected or unavailable in Windows.".to_string())
        } else if mic_has_err {
            Some("Microphone stream interrupted (wireless device may have disconnected).".to_string())
        } else if mic_stall_ms >= 1600 {
            Some("Microphone is connected, but no audio frames are arriving from the device.".to_string())
        } else {
            None
        };

        if mic_warning != last_warning_emitted {
            if let Some(ref w) = mic_warning {
                if active_pipe.is_some() {
                    let _ = app.emit("recording-warning", w.clone());
                }
            }
            last_warning_emitted = mic_warning.clone();
        }

        tick_count += 1;
        if tick_count % 3 == 0 {
            let (sys_level, sys_db) = to_dbfs(sys_rms);
            let (mic_level, mic_db) = to_dbfs(mic_rms);

            let telemetry = AudioTelemetry {
                system_connected: capture_system && sys_connected,
                system_capturing: capture_system && sys_connected && !sys_err.load(Ordering::Relaxed),
                system_has_signal: capture_system && sys_db > -55.0,
                system_level,
                system_db,
                mic_selected_id: selected_mic_id.clone(),
                mic_selected_name: mic_resolved_name.clone(),
                mic_connected: capture_mic && mic_connected,
                mic_capturing,
                mic_has_signal: mic_capturing && mic_db > -55.0,
                mic_level,
                mic_db,
                mic_packets_received: mic_pkts,
                mic_stall_ms,
                mic_warning,
            };

            if let Ok(mut g) = latest_telemetry.lock() {
                *g = telemetry.clone();
            }
            let _ = app.emit("audio-levels", telemetry);
        }

        next_tick += Duration::from_millis(TICK_MS);
        let now = Instant::now();
        if next_tick > now {
            thread::sleep(next_tick - now);
        } else {
            next_tick = now;
        }
    }
}
