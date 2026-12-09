use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QualityPreset {
    Low,
    Balanced,
    High,
}

impl Default for QualityPreset {
    fn default() -> Self {
        Self::Balanced
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EncoderPreference {
    Auto,
    QuickSync,
    CpuX264,
}

impl Default for EncoderPreference {
    fn default() -> Self {
        Self::Auto
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub save_dir: String,
    pub selected_mic_id: Option<String>,
    pub capture_system_audio: bool,
    pub capture_mic_audio: bool,
    pub show_cursor: bool,
    pub quality: QualityPreset,
    pub encoder_preference: EncoderPreference,
    pub shortcut_start_stop: String,
    pub shortcut_pause_resume: String,
    pub shortcut_screenshot: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub is_connected: bool,
    pub sample_rate: u32,
    pub channels: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudioTelemetry {
    pub system_connected: bool,
    pub system_capturing: bool,
    pub system_has_signal: bool,
    pub system_level: f32,
    pub system_db: f32,
    pub mic_selected_id: Option<String>,
    pub mic_selected_name: Option<String>,
    pub mic_connected: bool,
    pub mic_capturing: bool,
    pub mic_has_signal: bool,
    pub mic_level: f32,
    pub mic_db: f32,
    pub mic_packets_received: u64,
    pub mic_stall_ms: u64,
    pub mic_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentInfo {
    pub runtime: String,
    pub ffmpeg_available: bool,
    pub ffmpeg_path: Option<String>,
    pub ffmpeg_version: Option<String>,
    pub qsv_available: bool,
    pub active_encoder_preview: String,
    pub screen_resolution: String,
    pub output_resolution: String,
    pub target_fps: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RecordingState {
    Idle,
    Recording,
    Paused,
    Finalizing,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub state: RecordingState,
    pub elapsed_ms: u64,
    pub segment_count: u32,
    pub active_encoder: Option<String>,
    pub output_file: Option<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingEntry {
    pub file_name: String,
    pub file_path: String,
    pub size_bytes: u64,
    pub created_at: String,
    pub kind: String,
}
