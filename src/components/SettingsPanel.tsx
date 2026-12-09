import { FolderOpen, Save } from 'lucide-react';
import type { AppSettings, EncoderPreference, EnvironmentInfo, QualityPreset } from '../types';

interface SettingsPanelProps {
  isTauri: boolean;
  isRecordingLocked: boolean;
  settings: AppSettings;
  env: EnvironmentInfo;
  saveStatus: string | null;
  onChange: (patch: Partial<AppSettings>) => void;
  onPickDirectory: () => void;
  onSave: () => void;
}

export function SettingsPanel({
  isTauri,
  isRecordingLocked,
  settings,
  env,
  saveStatus,
  onChange,
  onPickDirectory,
  onSave,
}: SettingsPanelProps) {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/90 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Recording Settings</h2>
          <p className="text-xs text-slate-400">
            Tuned for Windows 10 · 1600 × 900 upscaled to 1920 × 1080 @ 30 FPS
          </p>
        </div>

        <div className="flex items-center gap-3">
          {saveStatus && <span className="text-xs text-emerald-400">{saveStatus}</span>}
          <button
            type="button"
            disabled={isRecordingLocked}
            onClick={onSave}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            Save Settings
          </button>
        </div>
      </div>

      {/* Video & Encoding */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-200">Video &amp; Hardware Encoding</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">Quality Preset</span>
            <select
              disabled={isRecordingLocked}
              value={settings.quality}
              onChange={(e) => onChange({ quality: e.target.value as QualityPreset })}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none disabled:opacity-50"
            >
              <option value="low">Low (Smallest file, lowest CPU load)</option>
              <option value="balanced">Balanced (CRF 23 — Recommended for i5-4300U)</option>
              <option value="high">High (CRF 18/19 — Sharpest text &amp; UI)</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">H.264 Encoder Strategy</span>
            <select
              disabled={isRecordingLocked}
              value={settings.encoderPreference}
              onChange={(e) =>
                onChange({ encoderPreference: e.target.value as EncoderPreference })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none disabled:opacity-50"
            >
              <option value="auto">Auto (Intel Quick Sync → CPU x264 fallback)</option>
              <option value="quick_sync">Prefer Intel Quick Sync (h264_qsv)</option>
              <option value="cpu_x264">Force CPU x264 (3-thread cap)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1 border-t border-slate-800/70">
          <div className="space-y-0.5">
            <span className="text-xs font-medium text-slate-200 block">
              Capture Mouse Cursor
            </span>
            <span className="text-xs text-slate-400 block">
              Include the Windows pointer in both MP4 recordings and PNG screenshots
            </span>
          </div>
          <button
            type="button"
            disabled={isRecordingLocked}
            onClick={() => onChange({ showCursor: !settings.showCursor })}
            aria-pressed={settings.showCursor}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              settings.showCursor
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {settings.showCursor ? 'Cursor Visible' : 'Cursor Hidden'}
          </button>
        </div>

        <div className="text-xs text-slate-400 border-t border-slate-800/70 pt-3 flex flex-wrap gap-x-4 gap-y-1">
          <span>Output: 1920 × 1080 MP4 (H.264 + AAC 48 kHz)</span>
          <span>·</span>
          <span>Frame Rate: 30 FPS</span>
          <span>·</span>
          <span>Detected Encoder: {env.activeEncoderPreview}</span>
        </div>
      </section>

      {/* Storage Location */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-200">Save Location</h3>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            disabled={isRecordingLocked}
            value={settings.saveDir}
            onChange={(e) => onChange({ saveDir: e.target.value })}
            className="flex-1 min-w-[240px] rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!isTauri || isRecordingLocked}
            onClick={onPickDirectory}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Browse Folder
          </button>
        </div>
      </section>

      {/* Keyboard Shortcuts */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Global Keyboard Shortcuts</h3>
          <p className="text-xs text-slate-400">
            Work even when Cypher Recorder is minimized in the background on Windows 10
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">Start / Stop</span>
            <input
              type="text"
              value={settings.shortcutStartStop}
              onChange={(e) => onChange({ shortcutStartStop: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">Pause / Resume</span>
            <input
              type="text"
              value={settings.shortcutPauseResume}
              onChange={(e) => onChange({ shortcutPauseResume: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">Screenshot</span>
            <input
              type="text"
              value={settings.shortcutScreenshot}
              onChange={(e) => onChange({ shortcutScreenshot: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>
      </section>
    </div>
  );
}
