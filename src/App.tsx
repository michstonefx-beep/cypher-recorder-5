import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  FolderOpen,
  HardDrive,
  Monitor,
  MousePointer,
  Pause,
  Play,
  Radio,
  Settings,
  Square,
  Wrench,
} from 'lucide-react';
import { AudioMeterPanel } from './components/AudioMeterPanel';
import { BuildExportPanel } from './components/BuildExportPanel';
import { DownloadProjectButton } from './components/DownloadProjectButton';
import { RecordingsPanel } from './components/RecordingsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import {
  captureScreenshotCmd,
  deleteRecordingCmd,
  EMPTY_TELEMETRY,
  fetchAudioDevices,
  fetchAudioTelemetry,
  fetchEnvironmentInfo,
  fetchRecordings,
  fetchRecordingStatus,
  fetchSettings,
  IDLE_STATUS,
  isTauriRuntime,
  openRecordingFolderCmd,
  pauseRecordingCmd,
  persistSettings,
  pickSaveDirectory,
  resumeRecordingCmd,
  startRecordingCmd,
  stopRecordingCmd,
  subscribeRecorderEvents,
} from './lib/tauriBridge';
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioTelemetry,
  EnvironmentInfo,
  QualityPreset,
  RecordingEntry,
  RecordingStatus,
} from './types';

type TabId = 'studio' | 'recordings' | 'settings' | 'build';

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export default function App() {
  const isTauri = isTauriRuntime();
  const [activeTab, setActiveTab] = useState<TabId>('studio');

  const [env, setEnv] = useState<EnvironmentInfo>({
    runtime: isTauri ? 'tauri-windows' : 'browser-preview',
    ffmpegAvailable: false,
    ffmpegPath: null,
    ffmpegVersion: null,
    qsvAvailable: false,
    activeEncoderPreview: isTauri ? 'Probing...' : 'Requires compiled Windows .exe',
    screenResolution: '1600 × 900',
    outputResolution: '1920 × 1080',
    targetFps: 30,
  });

  const [settings, setSettings] = useState<AppSettings>({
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
  });

  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [telemetry, setTelemetry] = useState<AudioTelemetry>(EMPTY_TELEMETRY);
  const [status, setStatus] = useState<RecordingStatus>(IDLE_STATUS);
  const [recordings, setRecordings] = useState<RecordingEntry[]>([]);
  const [bannerNotice, setBannerNotice] = useState<{
    kind: 'info' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const loadInitialState = useCallback(async () => {
    const [loadedSettings, loadedEnv, loadedStatus, loadedDevs, loadedTelemetry, loadedRecs] =
      await Promise.all([
        fetchSettings(),
        fetchEnvironmentInfo(),
        fetchRecordingStatus(),
        fetchAudioDevices(),
        fetchAudioTelemetry(),
        fetchRecordings(),
      ]);
    setSettings(loadedSettings);
    setEnv(loadedEnv);
    setStatus(loadedStatus);
    setDevices(loadedDevs);
    setTelemetry(loadedTelemetry);
    setRecordings(loadedRecs);
  }, []);

  useEffect(() => {
    void loadInitialState();

    let unsub: (() => void) | undefined;
    void subscribeRecorderEvents({
      onAudioLevels: (t) => setTelemetry(t),
      onStatus: (s) => setStatus(s),
      onWarning: (msg) => setBannerNotice({ kind: 'warning', text: msg }),
      onError: (msg) => setBannerNotice({ kind: 'error', text: msg }),
      onFinished: (entry) => {
        setBannerNotice({
          kind: 'info',
          text: `Saved recording: ${entry.fileName}`,
        });
        void fetchRecordings().then(setRecordings);
      },
      onScreenshot: (entry) => {
        setBannerNotice({
          kind: 'info',
          text: `Saved screenshot: ${entry.fileName}`,
        });
        void fetchRecordings().then(setRecordings);
      },
    }).then((fn) => {
      unsub = fn;
    });

    return () => {
      if (unsub) unsub();
    };
  }, [loadInitialState]);

  const isRecordingLocked = status.state !== 'idle';

  const handlePatchSettings = useCallback(
    async (patch: Partial<AppSettings>, immediatePersist = true) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      if (immediatePersist) {
        try {
          const saved = await persistSettings(next);
          setSettings(saved);
          if (patch.encoderPreference !== undefined) {
            const refreshedEnv = await fetchEnvironmentInfo();
            setEnv(refreshedEnv);
          }
        } catch (err) {
          setBannerNotice({
            kind: 'error',
            text: err instanceof Error ? err.message : String(err),
          });
        }
      }
    },
    [settings],
  );

  const handleSaveSettingsExplicit = async () => {
    try {
      const saved = await persistSettings(settings);
      setSettings(saved);
      const refreshedEnv = await fetchEnvironmentInfo();
      setEnv(refreshedEnv);
      setSaveStatus('Settings saved');
      setTimeout(() => setSaveStatus(null), 2200);
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handlePickDirectory = async () => {
    const chosen = await pickSaveDirectory();
    if (chosen) {
      await handlePatchSettings({ saveDir: chosen }, true);
      const list = await fetchRecordings();
      setRecordings(list);
    }
  };

  const handleRefreshDevices = async () => {
    const list = await fetchAudioDevices();
    setDevices(list);
  };

  const handleStart = async () => {
    setBannerNotice(null);
    try {
      const next = await startRecordingCmd();
      setStatus(next);
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handlePauseResume = async () => {
    try {
      const next =
        status.state === 'recording'
          ? await pauseRecordingCmd()
          : await resumeRecordingCmd();
      setStatus(next);
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleStop = async () => {
    try {
      await stopRecordingCmd();
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleScreenshot = async () => {
    try {
      await captureScreenshotCmd();
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDeleteRecording = async (filePath: string) => {
    try {
      await deleteRecordingCmd(filePath);
      const list = await fetchRecordings();
      setRecordings(list);
    } catch (err) {
      setBannerNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const navItems: { id: TabId; label: string; icon: typeof Radio }[] = [
    { id: 'studio', label: 'Studio', icon: Radio },
    { id: 'recordings', label: 'Recordings', icon: Film },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'build', label: 'Windows Build', icon: Wrench },
  ];

  const statusLabel =
    status.state === 'recording'
      ? 'Recording Active'
      : status.state === 'paused'
        ? 'Recording Paused'
        : status.state === 'finalizing'
          ? 'Finalizing MP4...'
          : 'Ready to Record';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0B0F17] text-slate-100">
      {/* Left Desktop Sidebar */}
      <aside className="w-56 shrink-0 border-r border-slate-800/90 bg-[#0E1420] flex flex-col justify-between p-4">
        <div className="space-y-6">
          <div className="px-2 pt-1">
            <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
              Cypher Recorder
            </span>
          </div>

          <nav className="space-y-1" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-slate-800/90 text-slate-100'
                      : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-sky-400' : 'text-slate-500'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quiet Shortcut Reference */}
        <div className="border-t border-slate-800/80 pt-3 px-2 space-y-2">
          <p className="text-[11px] font-medium text-slate-500">Global Shortcuts</p>
          <div className="space-y-1 text-[11px] text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span>Record / Stop</span>
              <span className="font-mono text-slate-300">{settings.shortcutStartStop}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Pause / Resume</span>
              <span className="font-mono text-slate-300">{settings.shortcutPauseResume}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Screenshot</span>
              <span className="font-mono text-slate-300">{settings.shortcutScreenshot}</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-8 border-b border-slate-800/90 bg-[#0E1420] px-6 py-3.5 shrink-0">
          <div className="text-sm font-semibold text-slate-100 whitespace-nowrap shrink-0">
            {navItems.find((n) => n.id === activeTab)?.label}
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
            <span>{env.screenResolution}</span>
            <span aria-hidden="true">→</span>
            <span className="text-slate-200 font-medium">{env.outputResolution}</span>
            <span aria-hidden="true">·</span>
            <span>{env.targetFps} FPS</span>
            <span aria-hidden="true">·</span>
            <span>MP4 H.264</span>
          </div>

          <div className="shrink-0">
            {isTauri ? (
              <button
                type="button"
                onClick={() => void openRecordingFolderCmd(settings.saveDir)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Open Folder
              </button>
            ) : (
              <DownloadProjectButton />
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto p-6 space-y-5">
          {!isTauri && activeTab === 'studio' && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-slate-200">
              <div className="space-y-0.5">
                <p className="font-semibold text-sky-300">
                  Browser Preview Mode — Native Windows Capture Inactive
                </p>
                <p className="text-slate-300">
                  Desktop screen capture, WASAPI microphone/loopback meters, and Quick Sync
                  probing run natively inside the compiled Windows 10 Tauri executable.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('build')}
                className="rounded-md border border-sky-400/40 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                View Windows Build Guide
              </button>
            </div>
          )}

          {bannerNotice && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                bannerNotice.kind === 'error'
                  ? 'border-red-500/40 bg-red-500/10 text-red-200'
                  : bannerNotice.kind === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {bannerNotice.kind !== 'info' && (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>{bannerNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                className="text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'studio' && (
            <div className="max-w-5xl space-y-5">
              {/* Primary Recording Deck */}
              <section className="rounded-lg border border-slate-800/90 bg-[#111827] p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-6">
                  {/* Timer + State */}
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 text-xs font-medium">
                      <span
                        className={
                          status.state === 'recording'
                            ? 'text-red-400'
                            : status.state === 'paused'
                              ? 'text-amber-400'
                              : status.state === 'finalizing'
                                ? 'text-sky-400'
                                : 'text-slate-400'
                        }
                      >
                        {statusLabel}
                      </span>
                      {status.activeEncoder && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-slate-400">
                            {status.activeEncoder}
                          </span>
                        </>
                      )}
                      {status.segmentCount > 1 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            Segment {status.segmentCount}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="font-mono text-5xl font-bold tracking-tight text-slate-100 tabular-nums">
                      {formatElapsed(status.elapsedMs)}
                    </div>
                  </div>

                  {/* Primary Transport Controls */}
                  <div className="flex flex-wrap items-center gap-3">
                    {status.state === 'idle' ? (
                      <button
                        type="button"
                        disabled={!isTauri}
                        onClick={() => void handleStart()}
                        className="inline-flex items-center gap-2.5 rounded-md bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                      >
                        <Radio className="h-4 w-4" />
                        Start Recording
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={status.state === 'finalizing'}
                          onClick={() => void handlePauseResume()}
                          className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                        >
                          {status.state === 'paused' ? (
                            <>
                              <Play className="h-4 w-4 text-emerald-400" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="h-4 w-4 text-amber-400" />
                              Pause
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={status.state === 'finalizing'}
                          onClick={() => void handleStop()}
                          className="inline-flex items-center gap-2 rounded-md bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                        >
                          <Square className="h-4 w-4 fill-current" />
                          Stop &amp; Save
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={!isTauri}
                      onClick={() => void handleScreenshot()}
                      className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Camera className="h-4 w-4 text-sky-400" />
                      Screenshot
                    </button>
                  </div>
                </div>

                {/* Quick Capture Controls Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-4 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={isRecordingLocked}
                      onClick={() =>
                        void handlePatchSettings({ showCursor: !settings.showCursor })
                      }
                      aria-pressed={settings.showCursor}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        settings.showCursor
                          ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      <MousePointer className="h-3.5 w-3.5" />
                      {settings.showCursor ? 'Mouse Cursor: Shown' : 'Mouse Cursor: Hidden'}
                    </button>

                    <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 p-0.5">
                      {(['low', 'balanced', 'high'] as QualityPreset[]).map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={isRecordingLocked}
                          onClick={() => void handlePatchSettings({ quality: q })}
                          className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer disabled:opacity-50 ${
                            settings.quality === q
                              ? 'bg-slate-800 text-slate-100'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!isTauri || isRecordingLocked}
                    onClick={() => void handlePickDirectory()}
                    className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 disabled:opacity-60 cursor-pointer disabled:cursor-default max-w-sm truncate"
                    title={settings.saveDir}
                  >
                    <HardDrive className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-mono truncate">{settings.saveDir}</span>
                  </button>
                </div>
              </section>

              {/* Audio Meters & Wireless Mic Health */}
              <AudioMeterPanel
                isTauri={isTauri}
                isRecordingLocked={isRecordingLocked}
                settings={settings}
                devices={devices}
                telemetry={telemetry}
                onUpdateSettings={(patch) => void handlePatchSettings(patch, true)}
                onRefreshDevices={() => void handleRefreshDevices()}
              />

              {/* System & Pipeline Summary */}
              <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-lg border border-slate-800/80 bg-[#111827] p-4 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Monitor className="h-3.5 w-3.5 text-slate-500" />
                    <span>Capture &amp; Upscale</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-100 tabular-nums">
                    {env.screenResolution} → {env.outputResolution}
                  </p>
                  <p className="text-xs text-slate-400">30 FPS · MP4 container</p>
                </div>

                <div className="rounded-lg border border-slate-800/80 bg-[#111827] p-4 space-y-1">
                  <div className="text-xs text-slate-400">Video Encoder</div>
                  <p className="text-sm font-semibold text-slate-100 truncate">
                    {env.activeEncoderPreview}
                  </p>
                  <p className="text-xs text-slate-400">
                    {isTauri
                      ? env.ffmpegAvailable
                        ? 'FFmpeg engine ready'
                        : 'FFmpeg binary missing'
                      : 'Auto Quick Sync + CPU fallback'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-800/80 bg-[#111827] p-4 space-y-1">
                  <div className="text-xs text-slate-400">Saved Clips</div>
                  <p className="text-sm font-semibold text-slate-100 tabular-nums">
                    {recordings.length} {recordings.length === 1 ? 'file' : 'files'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('recordings')}
                    className="text-xs text-sky-400 hover:underline cursor-pointer"
                  >
                    Browse recordings library
                  </button>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'recordings' && (
            <RecordingsPanel
              isTauri={isTauri}
              saveDir={settings.saveDir}
              entries={recordings}
              onRefresh={() => void fetchRecordings().then(setRecordings)}
              onOpenFolder={(p) => void openRecordingFolderCmd(p)}
              onDelete={(p) => void handleDeleteRecording(p)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPanel
              isTauri={isTauri}
              isRecordingLocked={isRecordingLocked}
              settings={settings}
              env={env}
              saveStatus={saveStatus}
              onChange={(patch) => void handlePatchSettings(patch, false)}
              onPickDirectory={() => void handlePickDirectory()}
              onSave={() => void handleSaveSettingsExplicit()}
            />
          )}

          {activeTab === 'build' && <BuildExportPanel />}
        </main>
      </div>
    </div>
  );
}
