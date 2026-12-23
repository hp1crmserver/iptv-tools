import { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Activity,
  Gauge,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  ArrowUpDown,
  Play,
} from 'lucide-react';
import type { Channel, EpgData } from '../types/m3u';
import { ChannelLogo } from './ChannelLogo';
import { getNowAndNext } from '../lib/epgParser';
import { detectQualityTag } from '../lib/optimizer';

interface ChannelsViewProps {
  channels: Channel[];
  groups: string[];
  epg: EpgData | null;
  onEditChannel: (channel: Channel) => void;
  onNewChannel: () => void;
  onDeleteChannels: (ids: string[]) => void;
  onBulkGroupChange: (ids: string[], group: string) => void;
  onBulkToggleEnabled: (ids: string[], enabled: boolean) => void;
  onMoveChannel: (id: string, direction: 'up' | 'down') => void;
  onCheckSelected: (ids: string[]) => void;
  onSpeedTestSelected: (ids: string[]) => void;
  onPreviewChannel: (channel: Channel) => void;
  onOpenImport: () => void;
}

type StatusFilter = 'all' | 'online' | 'slow' | 'offline' | 'unchecked' | 'disabled' | 'no_epg';
type SortKey = 'order' | 'name' | 'group' | 'latency' | 'speed';

export function ChannelsView({
  channels,
  groups,
  epg,
  onEditChannel,
  onNewChannel,
  onDeleteChannels,
  onBulkGroupChange,
  onBulkToggleEnabled,
  onMoveChannel,
  onCheckSelected,
  onSpeedTestSelected,
  onPreviewChannel,
  onOpenImport,
}: ChannelsViewProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('order');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [targetGroup, setTargetGroup] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = channels.filter((ch) => {
      if (groupFilter !== 'ALL' && ch.group !== groupFilter) return false;
      if (statusFilter === 'online' && ch.checkResult?.status !== 'online') return false;
      if (statusFilter === 'slow' && ch.checkResult?.status !== 'slow') return false;
      if (
        statusFilter === 'offline' &&
        ch.checkResult?.status !== 'offline' &&
        ch.checkResult?.status !== 'geo_blocked'
      ) {
        return false;
      }
      if (statusFilter === 'unchecked' && ch.checkResult) return false;
      if (statusFilter === 'disabled' && ch.enabled) return false;
      if (statusFilter === 'no_epg' && ch.tvgId.trim().length > 0) return false;

      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.group.toLowerCase().includes(q) ||
        ch.url.toLowerCase().includes(q) ||
        ch.tvgId.toLowerCase().includes(q)
      );
    });

    if (sortKey !== 'order') {
      const mult = sortDir === 'asc' ? 1 : -1;
      list = [...list].sort((a, b) => {
        if (sortKey === 'name') return a.name.localeCompare(b.name, 'es') * mult;
        if (sortKey === 'group') return a.group.localeCompare(b.group, 'es') * mult;
        if (sortKey === 'latency') {
          const la = a.checkResult?.latencyMs ?? 999999;
          const lb = b.checkResult?.latencyMs ?? 999999;
          return (la - lb) * mult;
        }
        if (sortKey === 'speed') {
          const sa = a.speedResult?.speedMbps ?? -1;
          const sb = b.speedResult?.speedMbps ?? -1;
          return (sa - sb) * mult;
        }
        return 0;
      });
    }

    return list;
  }, [channels, search, groupFilter, statusFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const selectedArray = Array.from(selectedIds).filter((id) => channels.some((c) => c.id === id));
  const allVisibleSelected =
    pageItems.length > 0 && pageItems.every((c) => selectedIds.has(c.id));

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'speed' ? 'desc' : 'asc');
    }
  };

  const stats = useMemo(() => {
    let online = 0;
    let offline = 0;
    let withEpg = 0;
    for (const c of channels) {
      if (c.checkResult?.status === 'online' || c.checkResult?.status === 'slow') online += 1;
      if (c.checkResult?.status === 'offline' || c.checkResult?.status === 'geo_blocked') offline += 1;
      if (c.tvgId.trim()) withEpg += 1;
    }
    return { total: channels.length, online, offline, withEpg, groups: groups.length };
  }, [channels, groups.length]);

  const clearSelection = () => setSelectedIds(new Set());

  if (channels.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Tu lista está vacía
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
          Importa un archivo M3U, M3U8 o JSON desde tu equipo o desde una URL, o añade canales manualmente.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={onOpenImport}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Importar lista
          </button>
          <button
            type="button"
            onClick={onNewChannel}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Añadir canal
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Compact unboxed summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
        <MetricCell label="Canales totales" value={stats.total} note={`${stats.groups} grupos`} />
        <MetricCell label="En línea" value={stats.online} note="última comprobación" tone="green" />
        <MetricCell label="Caídos / bloqueados" value={stats.offline} note="para revisar" tone={stats.offline > 0 ? 'red' : undefined} />
        <MetricCell label="Con ID de EPG" value={stats.withEpg} note={`${stats.total > 0 ? Math.round((stats.withEpg / stats.total) * 100) : 0}% mapeado`} />
      </div>

      {/* Filter & search toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nombre, grupo, tvg-id o URL..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600/30 focus:border-sky-600"
            />
          </div>

          <select
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por grupo"
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-600"
          >
            <option value="ALL">Todos los grupos ({groups.length})</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
            aria-label="Filtrar por estado"
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-600"
          >
            <option value="all">Cualquier estado</option>
            <option value="online">En línea</option>
            <option value="slow">Lentos</option>
            <option value="offline">Caídos o bloqueados</option>
            <option value="unchecked">Sin comprobar</option>
            <option value="no_epg">Sin tvg-id</option>
            <option value="disabled">Desactivados</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewChannel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo canal
          </button>
        </div>
      </div>

      {/* Bulk action bar when channels are selected */}
      {selectedArray.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {selectedArray.length} seleccionados
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>

          <button
            type="button"
            onClick={() => onCheckSelected(selectedArray)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Activity className="w-3 h-3" />
            Verificar
          </button>
          <button
            type="button"
            onClick={() => onSpeedTestSelected(selectedArray)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Gauge className="w-3 h-3" />
            Medir velocidad
          </button>
          <button
            type="button"
            onClick={() => onBulkToggleEnabled(selectedArray, true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Eye className="w-3 h-3" />
            Activar
          </button>
          <button
            type="button"
            onClick={() => onBulkToggleEnabled(selectedArray, false)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <EyeOff className="w-3 h-3" />
            Ocultar
          </button>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              list="bulk-group-options"
              value={targetGroup}
              onChange={(e) => setTargetGroup(e.target.value)}
              placeholder="Mover a grupo..."
              className="w-36 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <datalist id="bulk-group-options">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={() => {
                if (!targetGroup.trim()) return;
                onBulkGroupChange(selectedArray, targetGroup.trim());
                setTargetGroup('');
                clearSelection();
              }}
              className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium whitespace-nowrap"
            >
              Aplicar
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onDeleteChannels(selectedArray);
              clearSelection();
            }}
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-red-700 dark:text-red-400 hover:bg-red-100/70 dark:hover:bg-red-950/60 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Eliminar
          </button>
        </div>
      )}

      {/* Channel data grid */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      const next = new Set(selectedIds);
                      for (const item of pageItems) {
                        if (e.target.checked) next.add(item.id);
                        else next.delete(item.id);
                      }
                      setSelectedIds(next);
                    }}
                    aria-label="Seleccionar todos los canales visibles"
                    className="accent-sky-700"
                  />
                </th>
                <th className="w-12 px-2 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => setSortKey('order')}
                    className="hover:text-slate-900 dark:hover:text-slate-100 tabular-nums"
                  >
                    #
                  </button>
                </th>
                <th className="px-3 py-3 min-w-[260px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Canal
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-3 min-w-[140px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('group')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Grupo
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-3 min-w-[150px] hidden xl:table-cell">EPG (tvg-id)</th>
                <th className="px-3 py-3 min-w-[120px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('latency')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Estado
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right min-w-[100px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('speed')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Velocidad
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right w-32">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Ningún canal coincide con los filtros actuales.
                  </td>
                </tr>
              ) : (
                pageItems.map((ch, idx) => {
                  const absIdx = (safePage - 1) * pageSize + idx;
                  const quality = detectQualityTag(ch);
                  const epgInfo = epg && ch.tvgId ? getNowAndNext(epg, ch.tvgId) : {};
                  const checked = selectedIds.has(ch.id);

                  return (
                    <tr
                      key={ch.id}
                      className={`group transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        !ch.enabled ? 'opacity-55' : ''
                      } ${checked ? 'bg-sky-50/50 dark:bg-sky-950/20' : ''}`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(ch.id);
                            else next.delete(ch.id);
                            setSelectedIds(next);
                          }}
                          aria-label={`Seleccionar ${ch.name}`}
                          className="accent-sky-700"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                        {ch.chno || absIdx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ChannelLogo src={ch.tvgLogo} name={ch.name} size="sm" />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onEditChannel(ch)}
                              className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 dark:hover:text-sky-400 truncate block max-w-[300px] text-left"
                            >
                              {ch.name}
                            </button>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[320px]">
                              <span className="font-mono truncate">{ch.url}</span>
                              {quality && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">
                                    {quality}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {ch.group}
                      </td>
                      <td className="px-3 py-2.5 hidden xl:table-cell">
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[180px]">
                          {ch.tvgId || '—'}
                        </div>
                        {epgInfo.now && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                            Ahora: {epgInfo.now.title}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <StatusInline channel={ch} />
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {ch.speedResult?.success && ch.speedResult.speedMbps > 0 ? (
                          <span>{ch.speedResult.speedMbps.toFixed(1)} Mbps</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          {sortKey === 'order' && groupFilter === 'ALL' && !search && statusFilter === 'all' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onMoveChannel(ch.id, 'up')}
                                className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Subir canal"
                                aria-label={`Subir ${ch.name}`}
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onMoveChannel(ch.id, 'down')}
                                className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Bajar canal"
                                aria-label={`Bajar ${ch.name}`}
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onPreviewChannel(ch)}
                            className="p-1.5 rounded text-slate-500 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Vista previa del canal"
                            aria-label={`Previsualizar ${ch.name}`}
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditChannel(ch)}
                            className="p-1.5 rounded text-slate-500 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Editar canal"
                            aria-label={`Editar ${ch.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteChannels([ch.id])}
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title="Eliminar canal"
                            aria-label={`Eliminar ${ch.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Mostrando {pageItems.length} de {filtered.length} canales
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                Anterior
              </button>
              <span className="tabular-nums font-mono">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCell({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: number;
  note: string;
  tone?: 'green' | 'red';
}) {
  const valueClass =
    tone === 'green'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'red'
        ? 'text-red-700 dark:text-red-400'
        : 'text-slate-900 dark:text-slate-100';

  return (
    <div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${valueClass}`}>
        {value.toLocaleString('es-ES')}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{note}</div>
    </div>
  );
}

function StatusInline({ channel }: { channel: Channel }) {
  const res = channel.checkResult;
  if (!res) {
    return <span className="text-slate-400 dark:text-slate-500">Sin verificar</span>;
  }
  if (res.status === 'online') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        En línea · {res.latencyMs} ms
      </span>
    );
  }
  if (res.status === 'slow') {
    return (
      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium tabular-nums">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Lento · {res.latencyMs} ms
      </span>
    );
  }
  if (res.status === 'geo_blocked') {
    return (
      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Bloqueado ({res.httpStatus})
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium"
      title={res.error}
    >
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      Caído{res.httpStatus ? ` (${res.httpStatus})` : ''}
    </span>
  );
}
