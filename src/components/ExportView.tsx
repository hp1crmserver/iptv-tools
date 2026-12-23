import { useMemo, useState } from 'react';
import { Copy, Download, Check, Tv } from 'lucide-react';
import type { Channel, EpgData, ExportFormat, PlaylistMeta, SmartTvPreset } from '../types/m3u';
import { EXPORT_FORMATS, generateExport, triggerFileDownload } from '../lib/exporters';

interface ExportViewProps {
  channels: Channel[];
  meta: PlaylistMeta;
  epg: EpgData | null;
  onUpdateMeta: (partial: Partial<PlaylistMeta>) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

const PRESETS: Array<{ id: SmartTvPreset; label: string; note: string }> = [
  { id: 'universal', label: 'Universal', note: 'Equilibrio para móviles y TVs' },
  { id: 'tivimate', label: 'TiviMate', note: 'Incluye EPG, números y catchup' },
  { id: 'kodi', label: 'Kodi IPTV Simple', note: 'Compatible con #KODIPROP' },
  { id: 'ssiptv', label: 'SS IPTV', note: 'Usa #EXTGRP para Smart TVs LG/Samsung' },
  { id: 'vlc', label: 'VLC Media Player', note: 'Incluye directivas #EXTVLCOPT' },
  { id: 'ott_navigator', label: 'OTT Navigator', note: 'Atributos completos y catchup' },
];

export function ExportView({
  channels,
  meta,
  epg,
  onUpdateMeta,
  onNotify,
}: ExportViewProps) {
  const [format, setFormat] = useState<ExportFormat>('m3u_plus');
  const [preset, setPreset] = useState<SmartTvPreset>('universal');
  const [onlyEnabled, setOnlyEnabled] = useState(true);
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [includeEpgHeader, setIncludeEpgHeader] = useState(true);
  const [includeDirectives, setIncludeDirectives] = useState(true);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [sortByGroup, setSortByGroup] = useState(false);
  const [copied, setCopied] = useState(false);

  const output = useMemo(
    () =>
      generateExport(channels, meta, epg, {
        format,
        preset,
        onlyEnabled,
        onlyOnline,
        includeEpgHeader,
        includeDirectives,
        includeDiagnostics,
        sortByGroup,
      }),
    [
      channels,
      meta,
      epg,
      format,
      preset,
      onlyEnabled,
      onlyOnline,
      includeEpgHeader,
      includeDirectives,
      includeDiagnostics,
      sortByGroup,
    ]
  );

  const previewText =
    output.content.length > 24000
      ? output.content.slice(0, 24000) + '\n\n... (vista previa truncada; la descarga incluye el archivo completo)'
      : output.content;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(output.content);
      setCopied(true);
      onNotify('success', 'Contenido copiado al portapapeles.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('error', 'No se pudo copiar al portapapeles.');
    }
  };

  const handleDownload = () => {
    triggerFileDownload(output.content, output.filename, output.mimeType);
    onNotify('success', `Archivo ${output.filename} descargado (${output.channelCount} canales).`);
  };

  const selectedMeta = EXPORT_FORMATS.find((f) => f.id === format)!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Exportar lista y guía EPG
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Genera archivos listos para Smart TVs, decodificadores Enigma2, reproductores móviles y aplicaciones web.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Descargar {output.filename}
          </button>
        </div>
      </div>

      {/* Format picker */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {EXPORT_FORMATS.map((f) => {
          const active = format === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFormat(f.id)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                active
                  ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/30'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {f.label}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  .{f.extension}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {f.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Options + live preview split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <label className="block">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nombre del archivo / lista
            </span>
            <input
              type="text"
              value={meta.name}
              onChange={(e) => onUpdateMeta({ name: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>

          <div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              <Tv className="w-3.5 h-3.5 text-slate-500" />
              Perfil Smart TV / Reproductor
            </div>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as SmartTvPreset)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.note}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyEnabled}
                onChange={(e) => setOnlyEnabled(e.target.checked)}
                className="accent-sky-700"
              />
              Solo canales activos
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyOnline}
                onChange={(e) => setOnlyOnline(e.target.checked)}
                className="accent-sky-700"
              />
              Solo enlaces verificados en línea
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={sortByGroup}
                onChange={(e) => setSortByGroup(e.target.checked)}
                className="accent-sky-700"
              />
              Ordenar por grupo y nombre
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeEpgHeader}
                onChange={(e) => setIncludeEpgHeader(e.target.checked)}
                className="accent-sky-700"
              />
              Incluir cabecera EPG (x-tvg-url)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDirectives}
                onChange={(e) => setIncludeDirectives(e.target.checked)}
                className="accent-sky-700"
              />
              Conservar directivas VLC / Kodi
            </label>
            {format === 'json' && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                  className="accent-sky-700"
                />
                Incluir resultados de latencia y velocidad
              </label>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 tabular-nums space-y-1">
            <div>Canales incluidos: <span className="font-semibold text-slate-900 dark:text-slate-100">{output.channelCount}</span></div>
            <div>Tamaño estimado: <span className="font-mono text-slate-900 dark:text-slate-100">{(new Blob([output.content]).size / 1024).toFixed(1)} KB</span></div>
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              Vista previa — {selectedMeta.label}
            </span>
            <span className="font-mono text-slate-500 dark:text-slate-400">
              {output.filename}
            </span>
          </div>
          <pre className="flex-1 p-4 overflow-auto max-h-[460px] text-[11px] font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50/40 dark:bg-slate-950">
            {previewText}
          </pre>
        </div>
      </div>
    </div>
  );
}
