import { useMemo, useState } from 'react';
import { Trash2, Check, CopyCheck, Play } from 'lucide-react';
import type { Channel, DuplicateMode } from '../types/m3u';
import { findDuplicates, pickBestChannel } from '../lib/optimizer';
import { ChannelLogo } from './ChannelLogo';

interface DuplicatesViewProps {
  channels: Channel[];
  onKeepOnly: (keepId: string, removeIds: string[]) => void;
  onBulkDedupe: (idsToRemove: string[]) => void;
  onPreviewChannel: (channel: Channel) => void;
}

export function DuplicatesView({
  channels,
  onKeepOnly,
  onBulkDedupe,
  onPreviewChannel,
}: DuplicatesViewProps) {
  const [mode, setMode] = useState<DuplicateMode>('normalized_url');
  const [threshold, setThreshold] = useState(0.8);

  const duplicateGroups = useMemo(
    () => findDuplicates(channels, mode, threshold),
    [channels, mode, threshold]
  );

  const totalExtraCount = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + (g.channels.length - 1), 0),
    [duplicateGroups]
  );

  const handleResolveAll = (strategy: 'fastest' | 'most_metadata' | 'first') => {
    const toRemove: string[] = [];
    for (const group of duplicateGroups) {
      const winner = pickBestChannel(group.channels, strategy);
      for (const ch of group.channels) {
        if (ch.id !== winner.id) toRemove.push(ch.id);
      }
    }
    if (toRemove.length > 0) {
      onBulkDedupe(toRemove);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Buscador de canales duplicados
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Encuentra enlaces repetidos, variantes con parámetros distintos, nombres similares o IDs EPG duplicados.
          </p>
        </div>

        {duplicateGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleResolveAll('fastest')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap"
            >
              Conservar más rápidos ({totalExtraCount} sobran)
            </button>
            <button
              type="button"
              onClick={() => handleResolveAll('most_metadata')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Conservar más completos
            </button>
            <button
              type="button"
              onClick={() => handleResolveAll('first')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Conservar primeros
            </button>
          </div>
        )}
      </div>

      {/* Mode selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {[
            { id: 'exact_url' as const, label: 'URL exacta' },
            { id: 'normalized_url' as const, label: 'URL normalizada' },
            { id: 'similar_name' as const, label: 'Nombre similar' },
            { id: 'same_tvg_id' as const, label: 'Mismo tvg-id' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === opt.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs">
          {mode === 'similar_name' && (
            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
              <span>Similitud: <span className="font-mono tabular-nums">{Math.round(threshold * 100)}%</span></span>
              <input
                type="range"
                min={0.6}
                max={0.95}
                step={0.05}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-28 accent-sky-700"
              />
            </label>
          )}
          <span className="text-slate-600 dark:text-slate-400 tabular-nums">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{duplicateGroups.length}</span> grupos ·{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">{totalExtraCount}</span> duplicados
          </span>
        </div>
      </div>

      {/* Results */}
      {duplicateGroups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <CopyCheck className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400 mb-3" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No se encontraron duplicados con este criterio
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Prueba cambiando a «URL normalizada» o «Nombre similar» para detectar variantes adicionales.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {duplicateGroups.map((group) => {
            const suggested = pickBestChannel(group.channels, 'fastest');
            return (
              <div
                key={group.key}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {group.label}
                    </span>
                    <span className="mx-2 text-slate-400" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {group.reason}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onKeepOnly(
                        suggested.id,
                        group.channels.filter((c) => c.id !== suggested.id).map((c) => c.id)
                      )
                    }
                    className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
                  >
                    Dejar solo el recomendado
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {group.channels.map((ch) => {
                    const isRecommended = ch.id === suggested.id;
                    return (
                      <div
                        key={ch.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <ChannelLogo src={ch.tvgLogo} name={ch.name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {ch.name}
                              </span>
                              {isRecommended && (
                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                  Recomendado
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xl">
                              {ch.url}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              {ch.group}
                              <span aria-hidden="true"> · </span>
                              EPG: {ch.tvgId || 'vacío'}
                              {ch.checkResult && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  {ch.checkResult.status === 'online'
                                    ? `En línea (${ch.checkResult.latencyMs} ms)`
                                    : ch.checkResult.status === 'slow'
                                      ? `Lento (${ch.checkResult.latencyMs} ms)`
                                      : 'Caído'}
                                </>
                              )}
                              {ch.speedResult?.success && ch.speedResult.speedMbps > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  {ch.speedResult.speedMbps.toFixed(1)} Mbps
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onPreviewChannel(ch)}
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                            title="Vista previa para comparar"
                            aria-label={`Previsualizar ${ch.name}`}
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onKeepOnly(
                                ch.id,
                                group.channels.filter((x) => x.id !== ch.id).map((x) => x.id)
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Conservar este
                          </button>
                          <button
                            type="button"
                            onClick={() => onBulkDedupe([ch.id])}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title="Eliminar solo esta entrada"
                            aria-label={`Eliminar ${ch.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
