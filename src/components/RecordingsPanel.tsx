import { useState } from 'react';
import { FolderOpen, Image as ImageIcon, RefreshCw, Trash2, Video } from 'lucide-react';
import { mediaUrlForPath } from '../lib/tauriBridge';
import type { RecordingEntry } from '../types';

interface RecordingsPanelProps {
  isTauri: boolean;
  saveDir: string;
  entries: RecordingEntry[];
  onRefresh: () => void;
  onOpenFolder: (path: string) => void;
  onDelete: (path: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function RecordingsPanel({
  isTauri,
  saveDir,
  entries,
  onRefresh,
  onOpenFolder,
  onDelete,
}: RecordingsPanelProps) {
  const [selected, setSelected] = useState<RecordingEntry | null>(null);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/90 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Recordings &amp; Screenshots</h2>
          <p className="text-xs text-slate-400 font-mono truncate max-w-xl" title={saveDir}>
            {saveDir}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isTauri}
            onClick={() => onOpenFolder(saveDir)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open Save Folder
          </button>
          <button
            type="button"
            disabled={!isTauri}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {!isTauri ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">
            Local recordings library runs inside the Windows desktop app
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            When running on Windows 10, saved MP4 recordings and PNG screenshots in your chosen
            directory appear here with inline playback and Explorer shortcuts.
          </p>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No recordings found yet</p>
          <p className="text-xs text-slate-400">
            Start a recording or capture a screenshot from the Studio tab to save files here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/60 text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">File</th>
                  <th className="px-3 py-2.5 font-medium">Created</th>
                  <th className="px-3 py-2.5 font-medium text-right">Size</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {entries.map((item) => {
                  const isSelected = selected?.filePath === item.filePath;
                  return (
                    <tr
                      key={item.filePath}
                      onClick={() => setSelected(item)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-500/10' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.kind === 'video' ? (
                            <Video className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          )}
                          <span className="truncate font-medium text-slate-200 max-w-[200px]">
                            {item.fileName}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {item.createdAt}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 tabular-nums text-right whitespace-nowrap">
                        {formatBytes(item.sizeBytes)}
                      </td>
                      <td
                        className="px-4 py-2.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Show in Explorer"
                            onClick={() => onOpenFolder(item.filePath)}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeletePath === item.filePath ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDelete(item.filePath);
                                setConfirmDeletePath(null);
                                if (selected?.filePath === item.filePath) {
                                  setSelected(null);
                                }
                              }}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500 cursor-pointer"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              title="Delete file"
                              onClick={() => setConfirmDeletePath(item.filePath)}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#111827] p-4 flex flex-col justify-between gap-3">
            {selected ? (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-200 truncate">
                    {selected.fileName}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {selected.createdAt} · {formatBytes(selected.sizeBytes)}
                  </p>
                </div>
                <div className="overflow-hidden rounded border border-slate-800 bg-black aspect-video flex items-center justify-center">
                  {selected.kind === 'video' ? (
                    <video
                      key={selected.filePath}
                      src={mediaUrlForPath(selected.filePath)}
                      controls
                      className="h-full w-full"
                    />
                  ) : (
                    <img
                      src={mediaUrlForPath(selected.filePath)}
                      alt={selected.fileName}
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-slate-500 py-14">
                Select a recording or screenshot to preview
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
