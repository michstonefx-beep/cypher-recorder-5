import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioTelemetry,
  EnvironmentInfo,
  RecordingEntry,
  RecordingStatus,
} from '../types';

const PREVIEW_SETTINGS_KEY = 'cypher_recorder_preview_settings_v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function mediaUrlForPath(filePath: string): string {
  if (!isTauriRuntime()) return '';
  return convertFileSrc(filePath);
}

const DEFAULT_PREVIEW_SETTINGS: AppSettings = {
  saveDir: 'C:\\Users\\User\\Videos\\Cypher Recorder',
  selectedMicId: null,
  captureSystemAudio: true,
  captureMicAudio: true,
  showCursor: true,
  quality: 'balanced',
  encoderPreference: 'auto',
  shortcutStartStop: 'Ctrl+Shift+R',
  shortcutPauseResume: 'Ctrl+Shift+P',
  shortcutScreenshot: 'Ctrl+Shift+S',
};

export const EMPTY_TELEMETRY: AudioTelemetry = {
  systemConnected: false,
  systemCapturing: false,
  systemHasSignal: false,
  systemLevel: 0,
  systemDb: -60,
  micSelectedId: null,
  micSelectedName: null,
  micConnected: false,
  micCapturing: false,
  micHasSignal: false,
  micLevel: 0,
  micDb: -60,
  micPacketsReceived: 0,
  micStallMs: 0,
  micWarning: null,
};

export const IDLE_STATUS: RecordingStatus = {
  state: 'idle',
  elapsedMs: 0,
  segmentCount: 0,
  activeEncoder: null,
  outputFile: null,
  warning: null,
};

export async function fetchEnvironmentInfo(): Promise<EnvironmentInfo> {
  if (!isTauriRuntime()) {
    return {
      runtime: 'browser-preview',
      ffmpegAvailable: false,
      ffmpegPath: null,
      ffmpegVersion: null,
      qsvAvailable: false,
      activeEncoderPreview: 'Requires compiled Windows .exe',
      screenResolution: '1600 × 900 (target host)',
      outputResolution: '1920 × 1080',
      targetFps: 30,
    };
  }
  return invoke<EnvironmentInfo>('get_environment_info');
}

export async function fetchAudioDevices(): Promise<AudioDeviceInfo[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<AudioDeviceInfo[]>('list_audio_devices');
}

export async function fetchAudioTelemetry(): Promise<AudioTelemetry> {
  if (!isTauriRuntime()) {
    return EMPTY_TELEMETRY;
  }
  return invoke<AudioTelemetry>('get_audio_telemetry');
}

export async function fetchSettings(): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem(PREVIEW_SETTINGS_KEY);
      if (raw) {
        return { ...DEFAULT_PREVIEW_SETTINGS, ...JSON.parse(raw) };
      }
    } catch {
      // Ignore invalid local preview state
    }
    return DEFAULT_PREVIEW_SETTINGS;
  }
  return invoke<AppSettings>('get_settings');
}

export async function persistSettings(newSettings: AppSettings): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    localStorage.setItem(PREVIEW_SETTINGS_KEY, JSON.stringify(newSettings));
    return newSettings;
  }
  return invoke<AppSettings>('save_settings', { newSettings });
}

export async function pickSaveDirectory(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>('pick_save_directory');
}

export async function startRecordingCmd(): Promise<RecordingStatus> {
  if (!isTauriRuntime()) {
    throw new Error('Desktop capture requires the compiled Windows Cypher Recorder executable.');
  }
  return invoke<RecordingStatus>('start_recording');
}

export async function pauseRecordingCmd(): Promise<RecordingStatus> {
  if (!isTauriRuntime()) {
    throw new Error('Desktop capture requires the compiled Windows Cypher Recorder executable.');
  }
  return invoke<RecordingStatus>('pause_recording');
}

export async function resumeRecordingCmd(): Promise<RecordingStatus> {
  if (!isTauriRuntime()) {
    throw new Error('Desktop capture requires the compiled Windows Cypher Recorder executable.');
  }
  return invoke<RecordingStatus>('resume_recording');
}

export async function stopRecordingCmd(): Promise<RecordingEntry> {
  if (!isTauriRuntime()) {
    throw new Error('Desktop capture requires the compiled Windows Cypher Recorder executable.');
  }
  return invoke<RecordingEntry>('stop_recording');
}

export async function captureScreenshotCmd(): Promise<RecordingEntry> {
  if (!isTauriRuntime()) {
    throw new Error('Screenshot capture requires the compiled Windows Cypher Recorder executable.');
  }
  return invoke<RecordingEntry>('capture_screenshot');
}

export async function fetchRecordingStatus(): Promise<RecordingStatus> {
  if (!isTauriRuntime()) {
    return IDLE_STATUS;
  }
  return invoke<RecordingStatus>('get_recording_status');
}

export async function fetchRecordings(): Promise<RecordingEntry[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<RecordingEntry[]>('list_recordings');
}

export async function openRecordingFolderCmd(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('open_recording_folder', { path });
}

export async function deleteRecordingCmd(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('delete_recording', { path });
}

export async function subscribeRecorderEvents(handlers: {
  onAudioLevels: (telemetry: AudioTelemetry) => void;
  onStatus: (status: RecordingStatus) => void;
  onWarning: (message: string) => void;
  onError: (message: string) => void;
  onFinished: (entry: RecordingEntry) => void;
  onScreenshot: (entry: RecordingEntry) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const unlisteners: UnlistenFn[] = await Promise.all([
    listen<AudioTelemetry>('audio-levels', (e) => handlers.onAudioLevels(e.payload)),
    listen<RecordingStatus>('recording-status', (e) => handlers.onStatus(e.payload)),
    listen<string>('recording-warning', (e) => handlers.onWarning(e.payload)),
    listen<string>('recording-error', (e) => handlers.onError(e.payload)),
    listen<RecordingEntry>('recording-finished', (e) => handlers.onFinished(e.payload)),
    listen<RecordingEntry>('screenshot-captured', (e) => handlers.onScreenshot(e.payload)),
  ]);

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
