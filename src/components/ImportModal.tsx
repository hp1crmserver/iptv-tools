import { useRef, useState } from 'react';
import {
  Upload,
  Link2,
  FileText,
  X,
  Loader2,
  FolderPlus,
  Trash2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { fetchRemoteFile } from '../lib/api';
import { parseJsonPlaylist, parseM3U } from '../lib/m3uParser';
import { normalizeUrlForComparison } from '../lib/optimizer';
import type { Channel, PlaylistMeta } from '../types/m3u';

interface ImportModalProps {
  open: boolean;
  existingChannels: Channel[];
  onClose: () => void;
  onImport: (payload: {
    channels: Channel[];
    meta: Partial<PlaylistMeta>;
    mode: 'replace' | 'merge';
    sourceLabel: string;
    warnings: string[];
    dedupedCount: number;
  }) => void;
}

type ImportTab = 'file' | 'url' | 'paste';

interface QueuedSource {
  id: string;
  label: string;
  channels: Channel[];
  meta: Partial<PlaylistMeta>;
  warnings: string[];
  error?: string;
}

function cleanSourceLabel(raw: string): string {
  return raw
    .replace(/\.(m3u8?|txt|json)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim() || 'Lista importada';
}

export function ImportModal({ open, existingChannels, onClose, onImport }: ImportModalProps) {
  const [tab, setTab] = useState<ImportTab>('file');
  const [mode, setMode] = useState<'replace' | 'merge'>('merge');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [groupBySource, setGroupBySource] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [pasteInput, setPasteInput] = useState('');
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<QueuedSource[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const parseRawToQueueItem = (raw: string, label: string): QueuedSource => {
    const id = `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const trimmed = raw.trim();
    if (!trimmed) {
      return { id, label, channels: [], meta: {}, warnings: [], error: 'Contenido vacío' };
    }
    try {
      const isJson = trimmed.startsWith('{') || trimmed.startsWith('[');
      const parsed = isJson ? parseJsonPlaylist(trimmed) : parseM3U(trimmed);
      if (parsed.channels.length === 0) {
        return {
          id,
          label,
          channels: [],
          meta: parsed.meta,
          warnings: parsed.warnings,
          error: 'Sin canales válidos',
        };
      }
      return {
        id,
        label,
        channels: parsed.channels,
        meta: parsed.meta,
        warnings: parsed.warnings,
      };
    } catch (err) {
      return {
        id,
        label,
        channels: [],
        meta: {},
        warnings: [],
        error: err instanceof Error ? err.message : 'Error al interpretar',
      };
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    setError('');
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const added: QueuedSource[] = [];
    for (const file of files) {
      if (file.size > 20 * 1024 * 1024) {
        added.push({
          id: `src_${Math.random().toString(36).slice(2, 8)}`,
          label: file.name,
          channels: [],
          meta: {},
          warnings: [],
          error: 'Supera 20 MB',
        });
        continue;
      }
      try {
        const text = await file.text();
        added.push(parseRawToQueueItem(text, file.name));
      } catch {
        added.push({
          id: `src_${Math.random().toString(36).slice(2, 8)}`,
          label: file.name,
          channels: [],
          meta: {},
          warnings: [],
          error: 'No se pudo leer el archivo',
        });
      }
    }

    setQueue((prev) => [...prev, ...added]);
    // Automatically switch to merge if the user queued multiple files
    if (files.length > 1 || queue.length > 0) {
      setMode('merge');
    }
  };

  const handleRemoteFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const urls = urlInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      setError('Introduce una o varias URLs HTTP o HTTPS (una por línea).');
      return;
    }

    setLoading(true);
    try {
      const results = await Promise.all(
        urls.map(async (u): Promise<QueuedSource> => {
          const res = await fetchRemoteFile(u);
          if (!res.ok || !res.content) {
            return {
              id: `src_${Math.random().toString(36).slice(2, 8)}`,
              label: u,
              channels: [],
              meta: {},
              warnings: [],
              error: res.error || 'No se pudo descargar',
            };
          }
          const shortName = (() => {
            try {
              const parsed = new URL(res.finalUrl || u);
              const last = parsed.pathname.split('/').filter(Boolean).pop();
              return last || parsed.hostname;
            } catch {
              return u;
            }
          })();
          return parseRawToQueueItem(res.content, shortName);
        })
      );
      setQueue((prev) => [...prev, ...results]);
      setUrlInput('');
      if (results.length > 1 || queue.length > 0) {
        setMode('merge');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAddPasteToQueue = () => {
    setError('');
    if (!pasteInput.trim()) {
      setError('El texto pegado está vacío.');
      return;
    }
    const item = parseRawToQueueItem(pasteInput, `Lista pegada ${queue.length + 1}`);
    if (item.error) {
      setError(item.error);
      return;
    }
    setQueue((prev) => [...prev, item]);
    setPasteInput('');
  };

  const validSources = queue.filter((q) => !q.error && q.channels.length > 0);
  const totalQueuedChannels = validSources.reduce((acc, q) => acc + q.channels.length, 0);

  const handleConfirmImport = () => {
    if (validSources.length === 0) {
      setError('Añade al menos una lista válida antes de importar.');
      return;
    }

    const seenUrls = new Set<string>();
    if (mode === 'merge' && skipDuplicates) {
      for (const ch of existingChannels) {
        seenUrls.add(normalizeUrlForComparison(ch.url));
      }
    }

    const mergedChannels: Channel[] = [];
    const mergedWarnings: string[] = [];
    let mergedMeta: Partial<PlaylistMeta> = {};
    let dedupedCount = 0;

    for (const src of validSources) {
      const sourceGroupPrefix = cleanSourceLabel(src.label);
      mergedWarnings.push(...src.warnings);
      if (!mergedMeta.epgUrl && src.meta.epgUrl) {
        mergedMeta = { ...mergedMeta, epgUrl: src.meta.epgUrl };
      }
      if (!mergedMeta.epgShift && src.meta.epgShift) {
        mergedMeta = { ...mergedMeta, epgShift: src.meta.epgShift };
      }
      if (validSources.length === 1 && src.meta.name) {
        mergedMeta = { ...mergedMeta, name: src.meta.name };
      }

      for (const ch of src.channels) {
        if (skipDuplicates) {
          const norm = normalizeUrlForComparison(ch.url);
          if (seenUrls.has(norm)) {
            dedupedCount += 1;
            continue;
          }
          seenUrls.add(norm);
        }
        mergedChannels.push(
          groupBySource
            ? { ...ch, group: `${sourceGroupPrefix} · ${ch.group || 'General'}` }
            : ch
        );
      }
    }

    if (mergedChannels.length === 0) {
      setError('Todos los canales de las listas seleccionadas ya existían (duplicados omitidos).');
      return;
    }

    const label =
      validSources.length === 1
        ? validSources[0].label
        : `${validSources.length} listas combinadas`;

    onImport({
      channels: mergedChannels,
      meta: mergedMeta,
      mode,
      sourceLabel: label,
      warnings: mergedWarnings,
      dedupedCount,
    });

    setQueue([]);
    setUrlInput('');
    setPasteInput('');
    setError('');
    onClose();
  };

  const handleClose = () => {
    setError('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2 id="import-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Importar y mezclar listas
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Sube uno o varios archivos (.m3u, .m3u8, .txt, .json) o varias URLs para combinarlos
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Cerrar ventana"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Source tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
            {[
              { id: 'file' as const, label: 'Archivos locales', icon: Upload },
              { id: 'url' as const, label: 'Varias URLs', icon: Link2 },
              { id: 'paste' as const, label: 'Pegar texto', icon: FileText },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setError('');
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {tab === 'file' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files?.length) {
                  void handleFilesSelected(e.dataTransfer.files);
                }
              }}
              className={`border border-dashed rounded-xl p-8 text-center transition-colors ${
                dragging
                  ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/30'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-slate-400 dark:text-slate-500 mb-2.5" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Arrastra uno o varios archivos .m3u, .m3u8 o .json
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Puedes añadir más archivos en varias tandas antes de pulsar «Importar».
              </p>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".m3u,.m3u8,.txt,.json,audio/x-mpegurl,application/json"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Seleccionar archivos
              </button>
            </div>
          )}

          {tab === 'url' && (
            <form onSubmit={handleRemoteFetch} className="space-y-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  URLs remotas (una por línea para descargar y mezclar)
                </span>
                <textarea
                  rows={4}
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={`https://ejemplo.com/espana.m3u8\nhttps://ejemplo.com/deportes.m3u`}
                  className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600/30 focus:border-sky-600"
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Se descargan mediante el servidor local sin bloqueos CORS.
                </p>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {loading ? 'Descargando...' : 'Añadir a la cola'}
                </button>
              </div>
            </form>
          )}

          {tab === 'paste' && (
            <div className="space-y-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Contenido M3U o JSON
                </span>
                <textarea
                  rows={6}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder={`#EXTM3U x-tvg-url="https://ejemplo.com/epg.xml"\n#EXTINF:-1 tvg-id="canal1" group-title="Noticias",Canal Noticias HD\nhttps://ejemplo.com/live/noticias.m3u8`}
                  className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600/30 focus:border-sky-600"
                />
              </label>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddPasteToQueue}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 rounded-lg transition-colors whitespace-nowrap"
                >
                  Añadir texto a la cola
                </button>
              </div>
            </div>
          )}

          {/* Queued lists preview */}
          {queue.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                  Listas en cola ({validSources.length} válidas · {totalQueuedChannels} canales)
                </span>
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-slate-500 hover:text-red-700 dark:hover:text-red-400"
                >
                  Vaciar cola
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-44 overflow-y-auto">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.error ? (
                        <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.label}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {item.error ? item.error : `${item.channels.length} canales`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                      className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400 shrink-0"
                      aria-label={`Quitar ${item.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Merge options */}
          <div className="space-y-3 py-3.5 px-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 font-medium">
                <FolderPlus className="w-4 h-4 text-slate-500" />
                <span>Modo de importación</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                    className="accent-sky-700"
                  />
                  Mezclar con la lista actual
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                    className="accent-sky-700"
                  />
                  Reemplazar lista actual
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="accent-sky-700"
                />
                Omitir URLs duplicadas al mezclar
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={groupBySource}
                  onChange={(e) => setGroupBySource(e.target.checked)}
                  className="accent-sky-700"
                />
                Prefijar grupo con nombre de cada lista
              </label>
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {validSources.length > 0
              ? `${validSources.length} lista(s) · ${totalQueuedChannels} canales listos`
              : 'Sin listas en cola'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={validSources.length === 0}
              onClick={handleConfirmImport}
              className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              {mode === 'merge' ? 'Mezclar e importar' : 'Importar lista'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
