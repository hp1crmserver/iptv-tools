import { useMemo, useRef, useState } from 'react';
import { Upload, Link2, Loader2, Check, Calendar, Trash2 } from 'lucide-react';
import type { Channel, EpgData, PlaylistMeta } from '../types/m3u';
import {
  computeEpgMatches,
  getNowAndNext,
  parseXmltv,
  slugifyChannelId,
} from '../lib/epgParser';
import { fetchRemoteFile } from '../lib/api';

interface EpgViewProps {
  channels: Channel[];
  meta: PlaylistMeta;
  epg: EpgData | null;
  onUpdateMeta: (partial: Partial<PlaylistMeta>) => void;
  onSetEpg: (epg: EpgData | null) => void;
  onApplyTvgMappings: (updates: Array<{ channelId: string; tvgId: string }>) => void;
  onAutoFillTvgIds: () => void;
}

export function EpgView({
  channels,
  meta,
  epg,
  onUpdateMeta,
  onSetEpg,
  onApplyTvgMappings,
  onAutoFillTvgIds,
}: EpgViewProps) {
  const [epgUrlInput, setEpgUrlInput] = useState(meta.epgUrl || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const suggestions = useMemo(() => {
    if (!epg) return [];
    return computeEpgMatches(channels, epg);
  }, [channels, epg]);

  const mappedCount = useMemo(
    () => channels.filter((c) => c.tvgId.trim().length > 0).length,
    [channels]
  );

  const handleLoadFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!epgUrlInput.trim()) {
      setError('Introduce la URL del archivo XMLTV.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetchRemoteFile(epgUrlInput.trim());
      if (!res.ok || !res.content) {
        setError(res.error || 'No se pudo descargar el archivo XMLTV.');
        return;
      }
      const parsed = parseXmltv(res.content, res.finalUrl || epgUrlInput.trim());
      onSetEpg(parsed);
      onUpdateMeta({ epgUrl: epgUrlInput.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al procesar el archivo XMLTV.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (file: File) => {
    setError('');
    try {
      const text = await file.text();
      const parsed = parseXmltv(text, file.name);
      onSetEpg(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'El archivo XMLTV no es válido.');
    }
  };

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.tvgId.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q)
    );
  }, [channels, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Guía EPG y mapeo XMLTV
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configura la cabecera x-tvg-url, importa un XMLTV para asociar canales y previsualiza la programación.
          </p>
        </div>
        <button
          type="button"
          onClick={onAutoFillTvgIds}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          Autocompletar tvg-id vacíos
        </button>
      </div>

      {/* EPG header & source card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cabecera de la lista M3U
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Se incluirá en <span className="font-mono">x-tvg-url</span> y <span className="font-mono">url-tvg</span> al exportar para Smart TVs.
            </p>
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                URL de guía EPG (XMLTV)
              </span>
              <input
                type="url"
                value={meta.epgUrl}
                onChange={(e) => {
                  onUpdateMeta({ epgUrl: e.target.value });
                  setEpgUrlInput(e.target.value);
                }}
                placeholder="https://ejemplo.com/guia-epg.xml"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Desfase horario (tvg-shift)
                </span>
                <input
                  type="text"
                  value={meta.epgShift}
                  onChange={(e) => onUpdateMeta({ epgShift: e.target.value })}
                  placeholder="0, +1, -5"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600"
                />
              </label>
              <div className="flex flex-col justify-end">
                <div className="text-xs text-slate-500 dark:text-slate-400">Canales con EPG</div>
                <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {mappedCount} / {channels.length}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cargar archivo XMLTV
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Analiza IDs y programas reales desde una URL o un archivo <span className="font-mono">.xml</span> local.
              </p>
            </div>
            {epg && (
              <button
                type="button"
                onClick={() => onSetEpg(null)}
                className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
                title="Quitar EPG cargada"
                aria-label="Quitar EPG cargada"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <form onSubmit={handleLoadFromUrl} className="flex gap-2">
            <input
              type="url"
              value={epgUrlInput}
              onChange={(e) => setEpgUrlInput(e.target.value)}
              placeholder="https://ejemplo.com/xmltv.xml"
              className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              Cargar
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <input
              ref={fileRef}
              type="file"
              accept=".xml,.xmltv,application/xml,text/xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileChange(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Subir archivo .xml
            </button>

            {epg && (
              <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                <Calendar className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                {epg.channels.length} canales · {epg.programs.length} programas
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>
      </div>

      {/* Fuzzy match suggestions */}
      {epg && suggestions.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Coincidencias sugeridas ({suggestions.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Asigna automáticamente los IDs detectados por similitud con la guía XMLTV cargada.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onApplyTvgMappings(
                  suggestions.map((s) => ({ channelId: s.channelId, tvgId: s.suggestedTvgId }))
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Aplicar todas
            </button>
          </div>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {suggestions.map((s) => (
                  <tr key={s.channelId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {s.channelName}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-sky-700 dark:text-sky-400">
                      {s.suggestedTvgId}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                      {s.suggestedDisplayName}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {s.confidence}%
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onApplyTvgMappings([{ channelId: s.channelId, tvgId: s.suggestedTvgId }])
                        }
                        className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
                      >
                        Asignar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual tvg-id mapping table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Asignación manual de EPG
          </h3>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar canal o tvg-id..."
            className="w-60 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 font-medium text-slate-500 dark:text-slate-400">
                <th className="px-5 py-2.5">Canal</th>
                <th className="px-4 py-2.5">Grupo</th>
                <th className="px-4 py-2.5 min-w-[220px]">tvg-id</th>
                <th className="px-5 py-2.5">Programación actual / siguiente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredChannels.slice(0, 120).map((ch) => {
                const { now, next } = getNowAndNext(epg, ch.tvgId);
                return (
                  <tr key={ch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-2 font-medium text-slate-900 dark:text-slate-100">
                      {ch.name}
                    </td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {ch.group}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="text"
                        list="epg-channel-ids"
                        value={ch.tvgId}
                        onChange={(e) =>
                          onApplyTvgMappings([{ channelId: ch.id, tvgId: e.target.value }])
                        }
                        placeholder={slugifyChannelId(ch.name)}
                        className="w-full px-2.5 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600"
                      />
                    </td>
                    <td className="px-5 py-2 text-slate-600 dark:text-slate-400">
                      {now ? (
                        <div>
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            Ahora: {now.title}
                          </span>
                          {next && (
                            <span className="text-slate-500"> · Sig: {next.title}</span>
                          )}
                        </div>
                      ) : next ? (
                        <span>Próx: {next.title}</span>
                      ) : (
                        <span className="text-slate-400">Sin programación en guía</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {epg && (
            <datalist id="epg-channel-ids">
              {epg.channels.map((ec) => (
                <option key={ec.id} value={ec.id}>
                  {ec.displayNames[0] || ec.id}
                </option>
              ))}
            </datalist>
          )}
        </div>
      </div>
    </div>
  );
}
