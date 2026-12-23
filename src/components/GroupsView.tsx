import { useMemo, useState } from 'react';
import {
  ArrowUp,
  ArrowDown,
  Pencil,
  Check,
  X,
  Merge,
  Trash2,
  Eye,
  EyeOff,
  FolderSync,
} from 'lucide-react';
import type { Channel } from '../types/m3u';

interface GroupsViewProps {
  channels: Channel[];
  groups: string[];
  onRenameGroup: (oldName: string, newName: string) => void;
  onMergeGroups: (source: string, target: string) => void;
  onReorderGroups: (newOrder: string[]) => void;
  onApplyGroupOrderToChannels: () => void;
  onToggleGroupEnabled: (group: string, enabled: boolean) => void;
  onDeleteGroup: (group: string) => void;
  onAutoCategorize: () => void;
}

export function GroupsView({
  channels,
  groups,
  onRenameGroup,
  onMergeGroups,
  onReorderGroups,
  onApplyGroupOrderToChannels,
  onToggleGroupEnabled,
  onDeleteGroup,
  onAutoCategorize,
}: GroupsViewProps) {
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');

  const summary = useMemo(() => {
    const map = new Map<
      string,
      { total: number; enabled: number; online: number; offline: number; withEpg: number }
    >();
    for (const g of groups) {
      map.set(g, { total: 0, enabled: 0, online: 0, offline: 0, withEpg: 0 });
    }
    for (const ch of channels) {
      const g = ch.group || 'General';
      if (!map.has(g)) {
        map.set(g, { total: 0, enabled: 0, online: 0, offline: 0, withEpg: 0 });
      }
      const stat = map.get(g)!;
      stat.total += 1;
      if (ch.enabled) stat.enabled += 1;
      if (ch.checkResult?.status === 'online' || ch.checkResult?.status === 'slow') stat.online += 1;
      if (ch.checkResult?.status === 'offline' || ch.checkResult?.status === 'geo_blocked') {
        stat.offline += 1;
      }
      if (ch.tvgId.trim()) stat.withEpg += 1;
    }
    return map;
  }, [channels, groups]);

  const moveGroup = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= groups.length) return;
    const next = [...groups];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onReorderGroups(next);
  };

  const handleMerge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSource || !mergeTarget || mergeSource === mergeTarget) return;
    onMergeGroups(mergeSource, mergeTarget);
    setMergeSource('');
    setMergeTarget('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Organizador de grupos
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Renombra, fusiona, reordena categorías y clasifica canales automáticamente por nombre.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAutoCategorize}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FolderSync className="w-3.5 h-3.5" />
            Autoclasificar por tema
          </button>
          <button
            type="button"
            onClick={onApplyGroupOrderToChannels}
            className="px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Aplicar orden a la lista
          </button>
        </div>
      </div>

      {/* Merge two groups bar */}
      {groups.length >= 2 && (
        <form
          onSubmit={handleMerge}
          className="flex flex-wrap items-end gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Grupo de origen
            </label>
            <select
              value={mergeSource}
              onChange={(e) => setMergeSource(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">Seleccionar grupo...</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g} ({summary.get(g)?.total ?? 0})
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Mover todos hacia
            </label>
            <select
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">Seleccionar destino...</option>
              {groups
                .filter((g) => g !== mergeSource)
                .map((g) => (
                  <option key={g} value={g}>
                    {g} ({summary.get(g)?.total ?? 0})
                  </option>
                ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={!mergeSource || !mergeTarget || mergeSource === mergeTarget}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 whitespace-nowrap"
          >
            <Merge className="w-3.5 h-3.5" />
            Fusionar grupos
          </button>
        </form>
      )}

      {/* Groups table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 font-medium text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 w-20">Orden</th>
                <th className="px-4 py-3">Nombre del grupo</th>
                <th className="px-4 py-3 text-right">Canales</th>
                <th className="px-4 py-3 text-right">Activos</th>
                <th className="px-4 py-3 text-right">En línea / Caídos</th>
                <th className="px-4 py-3 text-right">Con EPG</th>
                <th className="px-4 py-3 text-right w-44">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {groups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Aún no hay grupos. Importa una lista o añade canales primero.
                  </td>
                </tr>
              ) : (
                groups.map((g, idx) => {
                  const st = summary.get(g) ?? { total: 0, enabled: 0, online: 0, offline: 0, withEpg: 0 };
                  const isEditing = editingGroup === g;
                  const allEnabled = st.total > 0 && st.enabled === st.total;

                  return (
                    <tr key={g} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveGroup(idx, -1)}
                            className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                            aria-label={`Subir grupo ${g}`}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === groups.length - 1}
                            onClick={() => moveGroup(idx, 1)}
                            className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                            aria-label={`Bajar grupo ${g}`}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {isEditing ? (
                          <div className="flex items-center gap-2 max-w-xs">
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && renameValue.trim()) {
                                  onRenameGroup(g, renameValue.trim());
                                  setEditingGroup(null);
                                }
                                if (e.key === 'Escape') setEditingGroup(null);
                              }}
                              className="flex-1 px-2.5 py-1 text-xs rounded border border-sky-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameValue.trim()) onRenameGroup(g, renameValue.trim());
                                setEditingGroup(null);
                              }}
                              className="p-1 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
                              aria-label="Confirmar cambio"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGroup(null)}
                              className="p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                              aria-label="Cancelar cambio"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="font-medium text-slate-900 dark:text-slate-100">{g}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {st.total}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {st.enabled}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <span className="text-emerald-700 dark:text-emerald-400">{st.online}</span>
                        <span className="mx-1 text-slate-400">/</span>
                        <span className="text-red-700 dark:text-red-400">{st.offline}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {st.withEpg}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroup(g);
                              setRenameValue(g);
                            }}
                            className="p-1.5 rounded text-slate-500 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Renombrar grupo"
                            aria-label={`Renombrar ${g}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleGroupEnabled(g, !allEnabled)}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={allEnabled ? 'Ocultar grupo completo' : 'Activar grupo completo'}
                            aria-label={allEnabled ? `Ocultar ${g}` : `Activar ${g}`}
                          >
                            {allEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGroup(g)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title="Eliminar grupo y sus canales"
                            aria-label={`Eliminar ${g}`}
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
      </div>
    </div>
  );
}
