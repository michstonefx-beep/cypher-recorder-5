import { Terminal } from 'lucide-react';
import { DownloadProjectButton } from './DownloadProjectButton';

export function BuildExportPanel() {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/90 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Windows 10 Build &amp; Installer</h2>
          <p className="text-xs text-slate-400">
            Compile the native Tauri + Rust + FFmpeg executable via GitHub Actions or PowerShell
          </p>
        </div>

        <DownloadProjectButton
          label="Download Complete Project (.zip)"
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        />
      </div>

      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-200">
          01. Cloud Build on GitHub Actions (No Dev Tools Required on Your PC)
        </h3>
        <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
          <li>Download the complete Tauri + Rust project ZIP using the button above.</li>
          <li>Upload or push the extracted folder to a GitHub repository.</li>
          <li>
            Open the repository&apos;s <strong className="text-slate-100">Actions</strong> tab and
            run <strong className="text-slate-100">Build Cypher Recorder (Windows x64)</strong>.
          </li>
          <li>
            Download the generated artifact containing{' '}
            <code className="font-mono text-sky-300">Cypher Recorder_1.0.0_x64-setup.exe</code>{' '}
            and the portable ZIP with <code className="font-mono text-sky-300">ffmpeg.exe</code>{' '}
            already bundled.
          </li>
        </ol>
      </section>

      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-200">
          02. Local Windows Build Script
        </h3>
        <p className="text-xs text-slate-400">
          If building directly on a Windows machine with Node.js, Rustup, and Visual Studio C++
          Build Tools installed:
        </p>
        <div className="flex items-center gap-2 rounded border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-sky-300 overflow-x-auto">
          <Terminal className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span>powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1</span>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-2.5">
        <h3 className="text-sm font-semibold text-slate-200">
          03. Target Hardware Architecture Verification Checklist
        </h3>
        <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
          <li>
            <strong className="text-slate-100">Video Pipeline:</strong> Windows{' '}
            <code className="font-mono text-slate-200">gdigrab</code> desktop capture (1600 × 900)
            upscaled via bicubic filter to <strong className="text-slate-100">1920 × 1080</strong>{' '}
            @ 30 FPS in H.264 MP4.
          </li>
          <li>
            <strong className="text-slate-100">Encoder Probe:</strong> Tests{' '}
            <code className="font-mono text-slate-200">h264_qsv</code> (with{' '}
            <code className="font-mono text-slate-200">-look_ahead 0</code> for Intel HD 4400) and
            falls back automatically to <code className="font-mono text-slate-200">libx264</code>{' '}
            capped at 3 threads for the 2C/4T i5-4300U.
          </li>
          <li>
            <strong className="text-slate-100">Audio Stability:</strong> Rust{' '}
            <code className="font-mono text-slate-200">cpal</code> WASAPI loopback + mic mixer at
            48 kHz keeps steady PCM timing so wireless mic drops warn you immediately without
            halting or corrupting the video file.
          </li>
          <li>
            <strong className="text-slate-100">Pause / Resume Integrity:</strong> Writes fragmented
            MP4 segments during capture and runs a lossless{' '}
            <code className="font-mono text-slate-200">-c copy -movflags +faststart</code> merge on
            Stop.
          </li>
        </ul>
      </section>
    </div>
  );
}
