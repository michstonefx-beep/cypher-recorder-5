mod audio;
mod recorder;
mod settings;
mod types;

use crate::audio::{list_input_devices, AudioEngine};
use crate::recorder::{
    capture_screenshot_png, list_saved_recordings, probe_environment, RecorderManager,
};
use crate::settings::{load_settings, save_settings as persist_settings};
use crate::types::{
    AppSettings, AudioDeviceInfo, AudioTelemetry, EnvironmentInfo, RecordingEntry, RecordingState,
    RecordingStatus,
};
use std::fs;
#[cfg(windows)]
use std::process::Command;
use std::str::FromStr;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

struct AppState {
    settings: Mutex<AppSettings>,
    audio: AudioEngine,
    recorder: RecorderManager,
}

#[tauri::command]
fn get_environment_info(app: AppHandle, state: State<'_, AppState>) -> EnvironmentInfo {
    let settings = state.settings.lock().unwrap().clone();
    probe_environment(&app, &settings)
}

#[tauri::command]
fn list_audio_devices(state: State<'_, AppState>) -> Vec<AudioDeviceInfo> {
    state.audio.refresh_devices();
    list_input_devices()
}

#[tauri::command]
fn get_audio_telemetry(state: State<'_, AppState>) -> AudioTelemetry {
    state.audio.get_telemetry()
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    new_settings: AppSettings,
) -> Result<AppSettings, String> {
    persist_settings(&new_settings)?;
    {
        let mut guard = state.settings.lock().unwrap();
        *guard = new_settings.clone();
    }
    state.audio.configure(
        new_settings.selected_mic_id.clone(),
        new_settings.capture_system_audio,
        new_settings.capture_mic_audio,
    );
    register_shortcuts(&app, &new_settings);
    Ok(new_settings)
}

#[tauri::command]
fn pick_save_directory(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let current = state.settings.lock().unwrap().save_dir.clone();
    let picked = rfd::FileDialog::new()
        .set_directory(&current)
        .pick_folder();
    Ok(picked.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
fn start_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    let settings = state.settings.lock().unwrap().clone();
    state.recorder.start(&app, &state.audio, &settings)
}

#[tauri::command]
fn pause_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    state.recorder.pause(&app, &state.audio)
}

#[tauri::command]
fn resume_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    state.recorder.resume(&app, &state.audio)
}

#[tauri::command]
fn stop_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingEntry, String> {
    state.recorder.stop(&app, &state.audio)
}

#[tauri::command]
fn capture_screenshot(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingEntry, String> {
    let settings = state.settings.lock().unwrap().clone();
    capture_screenshot_png(&app, &settings)
}

#[tauri::command]
fn get_recording_status(state: State<'_, AppState>) -> RecordingStatus {
    state.recorder.status()
}

#[tauri::command]
fn list_recordings(state: State<'_, AppState>) -> Vec<RecordingEntry> {
    let save_dir = state.settings.lock().unwrap().save_dir.clone();
    list_saved_recordings(&save_dir)
}

#[tauri::command]
fn open_recording_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let p = std::path::Path::new(&path);
        if p.is_file() {
            Command::new("explorer")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        } else {
            Command::new("explorer")
                .arg(&path)
                .spawn()
                .map_err(|e| format!("Failed to open folder: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("Explorer folder reveal is available on Windows.".to_string())
    }
}

#[tauri::command]
fn delete_recording(path: String) -> Result<(), String> {
    fs::remove_file(&path).map_err(|e| format!("Failed to delete file: {e}"))
}

fn register_shortcuts(app: &AppHandle, settings: &AppSettings) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let bindings = [
        (settings.shortcut_start_stop.clone(), "start-stop"),
        (settings.shortcut_pause_resume.clone(), "pause-resume"),
        (settings.shortcut_screenshot.clone(), "screenshot"),
    ];

    for (combo, action) in bindings {
        if combo.trim().is_empty() {
            continue;
        }
        if let Ok(shortcut) = Shortcut::from_str(&combo) {
            let action_name = action.to_string();
            let _ = gs.on_shortcut(shortcut, move |app_handle, _sc, event| {
                if event.state() == ShortcutState::Pressed {
                    handle_shortcut_action(app_handle, &action_name);
                }
            });
        }
    }
}

fn handle_shortcut_action(app: &AppHandle, action: &str) {
    let state = app.state::<AppState>();
    let settings = state.settings.lock().unwrap().clone();
    match action {
        "start-stop" => {
            let status = state.recorder.status();
            let res = if status.state == RecordingState::Idle {
                state.recorder.start(app, &state.audio, &settings).map(|_| ())
            } else {
                state.recorder.stop(app, &state.audio).map(|_| ())
            };
            if let Err(err) = res {
                let _ = app.emit("recording-error", err);
            }
        }
        "pause-resume" => {
            let status = state.recorder.status();
            let res = match status.state {
                RecordingState::Recording => state.recorder.pause(app, &state.audio).map(|_| ()),
                RecordingState::Paused => state.recorder.resume(app, &state.audio).map(|_| ()),
                _ => Ok(()),
            };
            if let Err(err) = res {
                let _ = app.emit("recording-error", err);
            }
        }
        "screenshot" => {
            if let Err(err) = capture_screenshot_png(app, &settings) {
                let _ = app.emit("recording-error", err);
            }
        }
        _ => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let initial_settings = load_settings();
            let audio = AudioEngine::start(
                app.handle().clone(),
                initial_settings.selected_mic_id.clone(),
                initial_settings.capture_system_audio,
                initial_settings.capture_mic_audio,
            );
            let recorder = RecorderManager::new();
            recorder.spawn_status_ticker(app.handle().clone());

            register_shortcuts(app.handle(), &initial_settings);

            app.manage(AppState {
                settings: Mutex::new(initial_settings),
                audio,
                recorder,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                let status = state.recorder.status();
                if status.state == RecordingState::Recording || status.state == RecordingState::Paused {
                    let _ = state.recorder.stop(app, &state.audio);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_environment_info,
            list_audio_devices,
            get_audio_telemetry,
            get_settings,
            save_settings,
            pick_save_directory,
            start_recording,
            pause_recording,
            resume_recording,
            stop_recording,
            capture_screenshot,
            get_recording_status,
            list_recordings,
            open_recording_folder,
            delete_recording,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cypher Recorder");
}
