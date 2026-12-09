use crate::types::{AppSettings, EncoderPreference, QualityPreset};
use directories::{ProjectDirs, UserDirs};
use std::fs;
use std::path::PathBuf;

pub fn default_save_dir() -> PathBuf {
    if let Some(user_dirs) = UserDirs::new() {
        if let Some(video_dir) = user_dirs.video_dir() {
            return video_dir.join("Cypher Recorder");
        }
        return user_dirs.home_dir().join("Videos").join("Cypher Recorder");
    }
    PathBuf::from("Cypher Recorder")
}

pub fn settings_file_path() -> PathBuf {
    if let Some(proj) = ProjectDirs::from("com", "cypher", "CypherRecorder") {
        return proj.config_dir().join("settings.json");
    }
    PathBuf::from("cypher-recorder-settings.json")
}

pub fn default_settings() -> AppSettings {
    let dir = default_save_dir();
    let _ = fs::create_dir_all(&dir);
    AppSettings {
        save_dir: dir.to_string_lossy().to_string(),
        selected_mic_id: None,
        capture_system_audio: true,
        capture_mic_audio: true,
        show_cursor: true,
        quality: QualityPreset::Balanced,
        encoder_preference: EncoderPreference::Auto,
        shortcut_start_stop: "Ctrl+Shift+R".to_string(),
        shortcut_pause_resume: "Ctrl+Shift+P".to_string(),
        shortcut_screenshot: "Ctrl+Shift+S".to_string(),
    }
}

pub fn load_settings() -> AppSettings {
    let path = settings_file_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&raw) {
            if parsed.save_dir.trim().is_empty() {
                parsed.save_dir = default_save_dir().to_string_lossy().to_string();
            }
            let _ = fs::create_dir_all(&parsed.save_dir);
            return parsed;
        }
    }
    let defaults = default_settings();
    let _ = save_settings(&defaults);
    defaults
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = settings_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {e}"))?;
    }
    if !settings.save_dir.trim().is_empty() {
        fs::create_dir_all(&settings.save_dir)
            .map_err(|e| format!("Failed to create save directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write settings: {e}"))?;
    Ok(())
}
