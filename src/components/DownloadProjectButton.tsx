import { useState } from 'react';
import { Download } from 'lucide-react';

interface DownloadProjectButtonProps {
  label?: string;
  className?: string;
}

function isValidZipBytes(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 100) return false;
  const view = new Uint8Array(buf, 0, 4);
  return view[0] === 0x50 && view[1] === 0x4b && (view[2] === 0x03 || view[2] === 0x05);
}

async function fetchValidZip(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return isValidZipBytes(buf) ? buf : null;
  } catch {
    return null;
  }
}

export function DownloadProjectButton({
  label = 'Download Project (.zip)',
  className = '',
}: DownloadProjectButtonProps) {
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDownload = async () => {
    setDownloading(true);
    setErrorMsg(null);
    try {
      let zipBuf = await fetchValidZip('/api/download-project');
      if (!zipBuf) {
        zipBuf = await fetchValidZip('/cypher-recorder-tauri-project.zip');
      }
      if (!zipBuf) {
        setErrorMsg('Download failed. Refresh the page and try again.');
        return;
      }

      const blob = new Blob([zipBuf], { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'cypher-recorder-tauri-project.zip';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={downloading}
        onClick={() => void handleDownload()}
        className={
          className ||
          'inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className="h-3.5 w-3.5" />
        {downloading ? 'Preparing ZIP...' : label}
      </button>
      {errorMsg && <span className="text-[11px] text-red-400">{errorMsg}</span>}
    </div>
  );
}
