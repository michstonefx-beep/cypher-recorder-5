import { AlertTriangle, Mic, MicOff, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import type { AppSettings, AudioDeviceInfo, AudioTelemetry } from '../types';

interface AudioMeterPanelProps {
  isTauri: boolean;
  isRecordingLocked: boolean;
  settings: AppSettings;
  devices: AudioDeviceInfo[];
  telemetry: AudioTelemetry;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshDevices: () => void;
}

function MeterBar({ level, active, warn }: { level: number; active: boolean; warn?: boolean }) {
  const pct = Math.round(Math.min(1, Math.max(0, level)) * 100);
  return (
    <div className="h-2.5 w-full overflow-hidden rounded bg-slate-900 border border-slate-800">
      <div
        className={`h-full transition-[width] duration-75 ${
          warn
            ? 'bg-amber-500'
            : !active
              ? 'bg-slate-700'
              : pct > 88
                ? 'bg-red-500'
                : pct > 68
                  ? 'bg-amber-400'
                  : 'bg-emerald-500'
        }`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function AudioMeterPanel({
  isTauri,
  isRecordingLocked,
  settings,
  devices,
  telemetry,
  onUpdateSettings,
  onRefreshDevices,
}: AudioMeterPanelProps) {
  const micStateText = !settings.captureMicAudio
    ? 'Disabled'
    : !isTauri
      ? 'Awaiting Windows runtime'
      : telemetry.micConnected
        ? 'Connected'
        : 'Disconnected';

  const micCaptureText = !settings.captureMicAudio
    ? 'Off'
    : !isTauri
      ? 'Inactive'
      : telemetry.micCapturing
        ? telemetry.micHasSignal
          ? 'Capturing Audio'
          : 'Stream Active (Silence)'
        : telemetry.micConnected
          ? 'Connected — No Audio Frames'
          : 'Not Capturing';

  const sysStateText = !settings.captureSystemAudio
    ? 'Disabled'
    : !isTauri
      ? 'Awaiting Windows runtime'
      : telemetry.systemConnected
        ? telemetry.systemHasSignal
          ? 'Capturing Desktop Audio'
          : 'Loopback Ready (Idle)'
        : 'Output Device Unavailable';

  return (
    <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-5 space-y-5">
      <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Audio Sources</h2>
          <p className="text-xs text-slate-400">
            WASAPI system loopback and microphone capture mixed at 48 kHz stereo
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshDevices}
          disabled={!isTauri}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Scan Devices
        </button>
      </div>

      {/* System Audio Row */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isRecordingLocked}
              onClick={() =>
                onUpdateSettings({ captureSystemAudio: !settings.captureSystemAudio })
              }
              aria-pressed={settings.captureSystemAudio}
              className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                settings.captureSystemAudio
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {settings.captureSystemAudio ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              System Audio
            </button>
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <span
                className={
                  settings.captureSystemAudio && telemetry.systemConnected
                    ? 'text-emerald-400 font-medium'
                    : 'text-slate-400'
                }
              >
                {sysStateText}
              </span>
            </div>
          </div>

          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {isTauri && settings.captureSystemAudio
              ? `${telemetry.systemDb.toFixed(1)} dBFS`
              : '-- dBFS'}
          </span>
        </div>

        <MeterBar
          level={settings.captureSystemAudio ? telemetry.systemLevel : 0}
          active={isTauri && settings.captureSystemAudio && telemetry.systemConnected}
        />
      </div>

      <div className="border-t border-slate-800/70" />

      {/* Microphone Row */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isRecordingLocked}
              onClick={() =>
                onUpdateSettings({ captureMicAudio: !settings.captureMicAudio })
              }
              aria-pressed={settings.captureMicAudio}
              className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                settings.captureMicAudio
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {settings.captureMicAudio ? (
                <Mic className="h-3.5 w-3.5" />
              ) : (
                <MicOff className="h-3.5 w-3.5" />
              )}
              Microphone
            </button>

            <select
              aria-label="Select Microphone Device"
              disabled={!settings.captureMicAudio || isRecordingLocked || !isTauri}
              value={settings.selectedMicId ?? ''}
              onChange={(e) =>
                onUpdateSettings({
                  selectedMicId: e.target.value === '' ? null : e.target.value,
                })
              }
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none disabled:opacity-50 max-w-[280px]"
            >
              <option value="">
                {isTauri
                  ? 'Windows Default Microphone'
                  : 'Select microphone on Windows PC'}
              </option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.isDefault ? '(Default)' : ''}
                </option>
              ))}
            </select>
          </div>

          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {isTauri && settings.captureMicAudio
              ? `${telemetry.micDb.toFixed(1)} dBFS`
              : '-- dBFS'}
          </span>
        </div>

        <MeterBar
          level={settings.captureMicAudio && telemetry.micCapturing ? telemetry.micLevel : 0}
          active={isTauri && settings.captureMicAudio && telemetry.micCapturing}
          warn={Boolean(isTauri && settings.captureMicAudio && telemetry.micWarning)}
        />

        {/* Explicit Connection vs. Capture Diagnostic Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Device:{' '}
              <strong
                className={
                  !settings.captureMicAudio
                    ? 'font-medium text-slate-500'
                    : telemetry.micConnected
                      ? 'font-medium text-emerald-400'
                      : isTauri
                        ? 'font-medium text-red-400'
                        : 'font-medium text-slate-400'
                }
              >
                {micStateText}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Capture:{' '}
              <strong
                className={
                  !settings.captureMicAudio
                    ? 'font-medium text-slate-500'
                    : telemetry.micCapturing
                      ? 'font-medium text-emerald-400'
                      : isTauri && telemetry.micConnected
                        ? 'font-medium text-amber-400'
                        : 'font-medium text-slate-400'
                }
              >
                {micCaptureText}
              </strong>
            </span>
          </div>

          {isTauri && settings.captureMicAudio && (
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              Frames: {telemetry.micPacketsReceived.toLocaleString()}
            </span>
          )}
        </div>

        {isTauri && settings.captureMicAudio && telemetry.micWarning && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>{telemetry.micWarning}</span>
          </div>
        )}
      </div>
    </section>
  );
}
