export type QualityPreset = 'low' | 'balanced' | 'high';
export type EncoderPreference = 'auto' | 'quick_sync' | 'cpu_x264';
export type RecordingState = 'idle' | 'recording' | 'paused' | 'finalizing';

export interface AppSettings {
  saveDir: string;
  selectedMicId: string | null;
  captureSystemAudio: boolean;
  captureMicAudio: boolean;
  showCursor: boolean;
  quality: QualityPreset;
  encoderPreference: EncoderPreference;
  shortcutStartStop: string;
  shortcutPauseResume: string;
  shortcutScreenshot: string;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
  isConnected: boolean;
  sampleRate: number;
  channels: number;
}

export interface AudioTelemetry {
  systemConnected: boolean;
  systemCapturing: boolean;
  systemHasSignal: boolean;
  systemLevel: number;
  systemDb: number;
  micSelectedId: string | null;
  micSelectedName: string | null;
  micConnected: boolean;
  micCapturing: boolean;
  micHasSignal: boolean;
  micLevel: number;
  micDb: number;
  micPacketsReceived: number;
  micStallMs: number;
  micWarning: string | null;
}

export interface EnvironmentInfo {
  runtime: 'tauri-windows' | 'browser-preview';
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  ffmpegVersion: string | null;
  qsvAvailable: boolean;
  activeEncoderPreview: string;
  screenResolution: string;
  outputResolution: string;
  targetFps: number;
}

export interface RecordingStatus {
  state: RecordingState;
  elapsedMs: number;
  segmentCount: number;
  activeEncoder: string | null;
  outputFile: string | null;
  warning: string | null;
}

export interface RecordingEntry {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAt: string;
  kind: 'video' | 'screenshot';
}
