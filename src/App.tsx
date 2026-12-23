/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Tv,
  FolderKanban,
  Calendar,
  Activity,
  CopyCheck,
  Wrench,
  Download,
  Upload,
  Menu,
  X,
  Sun,
  Moon,
  Undo2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AppSection,
  Channel,
  EpgData,
  LinkCheckResult,
  PlaylistMeta,
  SpeedTestResult,
  ToastKind,
  ToastMessage,
} from './types/m3u';
import { createChannelId, extractGroupOrder } from './lib/m3uParser';
import { autoCategorizeGroup, buildStarterPlaylist, findDuplicates } from './lib/optimizer';
import { slugifyChannelId } from './lib/epgParser';
import {
  checkStreamLink,
  extractUserAgentFromDirectives,
  runStreamSpeedTest,
} from './lib/api';
import { ChannelsView } from './components/ChannelsView';
import { GroupsView } from './components/GroupsView';
import { EpgView } from './components/EpgView';
import { CheckerView } from './components/CheckerView';
import { DuplicatesView } from './components/DuplicatesView';
import { ToolsView } from './components/ToolsView';
import { ExportView } from './components/ExportView';
import { ImportModal } from './components/ImportModal';
import { ChannelEditorDrawer } from './components/ChannelEditorDrawer';
import { ChannelPreviewModal, type PreviewTarget } from './components/ChannelPreviewModal';

const STORAGE_KEY_PLAYLIST = 'canalgrid_playlist_v1';
const STORAGE_KEY_META = 'canalgrid_meta_v1';
const STORAGE_KEY_GROUPS = 'canalgrid_group_order_v1';
const STORAGE_KEY_THEME = 'canalgrid_theme_v1';
const STORAGE_KEY_EPG = 'canalgrid_epg_v1';

const DEFAULT_META: PlaylistMeta = {
  name: 'Lista Principal',
  epgUrl: '',
  epgShift: '0',
  rawHeaderAttrs: {},
  updatedAt: new Date().toISOString(),
};

const NAV_ITEMS: Array<{ id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'channels', label: 'Canales', icon: Tv },
  { id: 'groups', label: 'Grupos y orden', icon: FolderKanban },
  { id: 'epg', label: 'Guía EPG', icon: Calendar },
  { id: 'checker', label: 'Verificador y velocidad', icon: Activity },
  { id: 'duplicates', label: 'Duplicados', icon: CopyCheck },
  { id: 'tools', label: 'Herramientas', icon: Wrench },
  { id: 'export', label: 'Exportar', icon: Download },
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [section, setSection] = useState<AppSection>('channels');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_THEME);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return false;
    } catch {
      return false;
    }
  });

  const [channels, setChannels] = useState<Channel[]>(() => {
    const saved = loadJson<Channel[] | null>(STORAGE_KEY_PLAYLIST, null);
    if (saved !== null && Array.isArray(saved)) return saved;
    return buildStarterPlaylist();
  });

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const [meta, setMeta] = useState<PlaylistMeta>(() =>
    loadJson<PlaylistMeta>(STORAGE_KEY_META, DEFAULT_META)
  );

  const [groupOrder, setGroupOrder] = useState<string[]>(() =>
    loadJson<string[]>(STORAGE_KEY_GROUPS, [])
  );

  const [epg, setEpg] = useState<EpgData | null>(() =>
    loadJson<EpgData | null>(STORAGE_KEY_EPG, null)
  );

  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [isNewChannel, setIsNewChannel] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [undoStack, setUndoStack] = useState<Channel[][]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimerRef = useRef<Map<string, number>>(new Map());

  // Sync dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_KEY_THEME, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Persist playlist state
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PLAYLIST, JSON.stringify(channels));
    } catch {
      // ignore quota errors
    }
  }, [channels]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_META, JSON.stringify(meta));
    } catch {
      // ignore
    }
  }, [meta]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_GROUPS, JSON.stringify(groupOrder));
    } catch {
      // ignore
    }
  }, [groupOrder]);

  useEffect(() => {
    try {
      if (epg) localStorage.setItem(STORAGE_KEY_EPG, JSON.stringify(epg));
      else localStorage.removeItem(STORAGE_KEY_EPG);
    } catch {
      // ignore quota errors
    }
  }, [epg]);

  const notify = useCallback((kind: ToastKind, text: string) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, kind, text }]);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimerRef.current.delete(id);
    }, 3600);
    toastTimerRef.current.set(id, timer);
  }, []);

  const commitChannels = useCallback(
    (updater: (prev: Channel[]) => Channel[], toastText?: string) => {
      setChannels((prev) => {
        setUndoStack((stack) => [...stack.slice(-14), prev]);
        return updater(prev);
      });
      setMeta((m) => ({ ...m, updatedAt: new Date().toISOString() }));
      if (toastText) notify('success', toastText);
    },
    [notify]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setChannels(previous);
      notify('info', 'Último cambio deshecho.');
      return stack.slice(0, -1);
    });
  }, [notify]);

  // Keyboard shortcut Ctrl+Z / Cmd+Z
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (!inInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, undoStack.length]);

  const groups = useMemo(
    () => extractGroupOrder(channels, groupOrder),
    [channels, groupOrder]
  );

  const duplicateCount = useMemo(
    () => findDuplicates(channels, 'normalized_url').reduce((acc, g) => acc + g.channels.length - 1, 0),
    [channels]
  );

  const activeNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];

  // --- Handlers ---

  const handleImport = (payload: {
    channels: Channel[];
    meta: Partial<PlaylistMeta>;
    mode: 'replace' | 'merge';
    sourceLabel: string;
    warnings: string[];
    dedupedCount: number;
  }) => {
    commitChannels((prev) =>
      payload.mode === 'replace' ? payload.channels : [...prev, ...payload.channels]
    );
    setMeta((prev) => ({
      ...prev,
      ...(payload.meta.name ? { name: payload.meta.name } : {}),
      ...(payload.meta.epgUrl ? { epgUrl: payload.meta.epgUrl } : {}),
      ...(payload.meta.epgShift ? { epgShift: payload.meta.epgShift } : {}),
      updatedAt: new Date().toISOString(),
    }));
    if (payload.mode === 'replace') {
      setGroupOrder([]);
    }
    const dedupeNote =
      payload.dedupedCount > 0 ? ` (${payload.dedupedCount} duplicados omitidos)` : '';
    notify(
      'success',
      `Se ${payload.mode === 'replace' ? 'importaron' : 'mezclaron'} ${payload.channels.length} canales desde ${payload.sourceLabel}${dedupeNote}.`
    );
    if (payload.warnings.length > 0) {
      notify('info', `${payload.warnings.length} aviso(s) durante la lectura.`);
    }
    setSection('channels');
  };

  const handleNewChannel = () => {
    setIsNewChannel(true);
    setEditingChannel({
      id: createChannelId(),
      name: '',
      url: '',
      group: 'General',
      tvgId: '',
      tvgName: '',
      tvgLogo: '',
      language: '',
      country: '',
      chno: String(channels.length + 1),
      catchup: '',
      catchupDays: '',
      catchupSource: '',
      extraDirectives: [],
      extraAttrs: {},
      duration: '-1',
      enabled: true,
    });
  };

  const handleSaveChannel = (updated: Channel) => {
    if (isNewChannel) {
      commitChannels((prev) => [...prev, updated], `Canal «${updated.name}» añadido.`);
    } else {
      commitChannels(
        (prev) => prev.map((c) => (c.id === updated.id ? updated : c)),
        `Canal «${updated.name}» actualizado.`
      );
    }
  };

  const handleDeleteChannels = (ids: string[]) => {
    const idSet = new Set(ids);
    commitChannels(
      (prev) => prev.filter((c) => !idSet.has(c.id)),
      ids.length === 1 ? 'Canal eliminado.' : `${ids.length} canales eliminados.`
    );
  };

  const handleBulkGroupChange = (ids: string[], group: string) => {
    const idSet = new Set(ids);
    commitChannels(
      (prev) => prev.map((c) => (idSet.has(c.id) ? { ...c, group } : c)),
      `${ids.length} canales movidos a «${group}».`
    );
  };

  const handleBulkToggleEnabled = (ids: string[], enabled: boolean) => {
    const idSet = new Set(ids);
    commitChannels(
      (prev) => prev.map((c) => (idSet.has(c.id) ? { ...c, enabled } : c)),
      enabled ? `${ids.length} canales activados.` : `${ids.length} canales ocultados.`
    );
  };

  const handleMoveChannel = (id: string, direction: 'up' | 'down') => {
    commitChannels((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleUpdateCheckResult = useCallback((channelId: string, result: LinkCheckResult) => {
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, checkResult: result } : c))
    );
  }, []);

  const handleUpdateSpeedResult = useCallback((channelId: string, result: SpeedTestResult) => {
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, speedResult: result } : c))
    );
  }, []);

  const handleCheckSelected = async (ids: string[]) => {
    const targets = channels.filter((c) => ids.includes(c.id));
    if (targets.length === 0) return;
    notify('info', `Verificando ${targets.length} canales...`);
    await Promise.all(
      targets.map(async (ch) => {
        const ua = extractUserAgentFromDirectives(ch.extraDirectives);
        const res = await checkStreamLink(ch.url, 7000, ua);
        handleUpdateCheckResult(ch.id, res);
      })
    );
    notify('success', `Verificación completada para ${targets.length} canales.`);
  };

  const handleSpeedTestSelected = async (ids: string[]) => {
    const targets = channels.filter((c) => ids.includes(c.id));
    if (targets.length === 0) return;
    notify('info', `Midiendo velocidad de ${targets.length} canales...`);
    for (const ch of targets) {
      const ua = extractUserAgentFromDirectives(ch.extraDirectives);
      const res = await runStreamSpeedTest(ch.url, ua);
      handleUpdateSpeedResult(ch.id, res);
    }
    notify('success', `Medición de velocidad completada (${targets.length} canales).`);
  };

  const handleRenameGroup = (oldName: string, newName: string) => {
    if (oldName === newName) return;
    commitChannels(
      (prev) => prev.map((c) => (c.group === oldName ? { ...c, group: newName } : c)),
      `Grupo «${oldName}» renombrado a «${newName}».`
    );
    setGroupOrder((prev) => prev.map((g) => (g === oldName ? newName : g)));
  };

  const handleMergeGroups = (source: string, target: string) => {
    commitChannels(
      (prev) => prev.map((c) => (c.group === source ? { ...c, group: target } : c)),
      `Grupo «${source}» fusionado en «${target}».`
    );
    setGroupOrder((prev) => prev.filter((g) => g !== source));
  };

  const handleApplyGroupOrderToChannels = () => {
    const rank = new Map<string, number>();
    groups.forEach((g, idx) => rank.set(g, idx));
    commitChannels(
      (prev) =>
        [...prev].sort(
          (a, b) =>
            (rank.get(a.group) ?? 9999) - (rank.get(b.group) ?? 9999) ||
            a.name.localeCompare(b.name, 'es')
        ),
      'Lista reordenada según el orden de grupos.'
    );
  };

  const handleAutoCategorize = () => {
    let changed = 0;
    commitChannels((prev) =>
      prev.map((c) => {
        const match = autoCategorizeGroup(c.name);
        if (match && match !== c.group) {
          changed += 1;
          return { ...c, group: match };
        }
        return c;
      })
    );
    notify(
      'info',
      changed > 0
        ? `Se reclasificaron ${changed} canales automáticamente.`
        : 'No se detectaron cambios necesarios de categoría.'
    );
  };

  const handleApplyTvgMappings = (updates: Array<{ channelId: string; tvgId: string }>) => {
    const map = new Map(updates.map((u) => [u.channelId, u.tvgId]));
    commitChannels((prev) =>
      prev.map((c) => (map.has(c.id) ? { ...c, tvgId: map.get(c.id)! } : c))
    );
    if (updates.length > 1) {
      notify('success', `Se asignaron ${updates.length} IDs de EPG.`);
    }
  };

  const handleAutoFillTvgIds = () => {
    let filled = 0;
    commitChannels((prev) =>
      prev.map((c) => {
        if (c.tvgId.trim()) return c;
        filled += 1;
        return { ...c, tvgId: slugifyChannelId(c.name) };
      })
    );
    notify('success', `Se generaron ${filled} identificadores tvg-id.`);
  };

  const handleRemoveOffline = () => {
    const count = channels.filter(
      (c) => c.checkResult?.status === 'offline' || c.checkResult?.status === 'geo_blocked'
    ).length;
    if (count === 0) return;
    commitChannels(
      (prev) =>
        prev.filter(
          (c) => c.checkResult?.status !== 'offline' && c.checkResult?.status !== 'geo_blocked'
        ),
      `Se eliminaron ${count} enlaces caídos.`
    );
  };

  const handleDisableOffline = () => {
    const count = channels.filter(
      (c) => c.checkResult?.status === 'offline' || c.checkResult?.status === 'geo_blocked'
    ).length;
    if (count === 0) return;
    commitChannels(
      (prev) =>
        prev.map((c) =>
          c.checkResult?.status === 'offline' || c.checkResult?.status === 'geo_blocked'
            ? { ...c, enabled: false }
            : c
        ),
      `Se desactivaron ${count} enlaces caídos.`
    );
  };

  const handleResetDemo = () => {
    commitChannels(() => buildStarterPlaylist(), 'Lista de ejemplo restaurada.');
    setGroupOrder([]);
  };

  const handleClearAll = () => {
    setChannels([]);
    setGroupOrder([]);
    setEpg(null);
    setUndoStack([]);
    setEditingChannel(null);
    setMeta({
      ...DEFAULT_META,
      updatedAt: new Date().toISOString(),
    });
    try {
      localStorage.setItem(STORAGE_KEY_PLAYLIST, JSON.stringify([]));
      localStorage.removeItem(STORAGE_KEY_GROUPS);
      localStorage.removeItem(STORAGE_KEY_EPG);
      localStorage.setItem(STORAGE_KEY_META, JSON.stringify({ ...DEFAULT_META, updatedAt: new Date().toISOString() }));
    } catch {
      // ignore
    }
    setClearConfirmOpen(false);
    setMobileMenuOpen(false);
    setSection('channels');
    notify('info', 'Se limpió todo el contenido cargado en la aplicación.');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand mark: single clean text element */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setSection('channels');
            setMobileMenuOpen(false);
          }}
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          IPTV-Tools
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Cerrar menú"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation items */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Secciones principales">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          const hint =
            id === 'channels'
              ? channels.length
              : id === 'groups'
                ? groups.length
                : id === 'duplicates' && duplicateCount > 0
                  ? duplicateCount
                  : null;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSection(id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 font-medium'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {hint !== null && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    id === 'duplicates'
                      ? 'text-amber-700 dark:text-amber-400 font-medium'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {hint}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom workspace utilities */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={handleResetDemo}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          Cargar lista de ejemplo
        </button>
        <button
          type="button"
          disabled={channels.length === 0 && !epg && !meta.epgUrl}
          onClick={() => setClearConfirmOpen(true)}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:hover:bg-transparent rounded-lg transition-colors whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          Limpiar todo
        </button>
        <button
          type="button"
          onClick={() => setDarkMode((d) => !d)}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5 shrink-0" /> : <Moon className="w-3.5 h-3.5 shrink-0" />}
          {darkMode ? 'Modo claro' : 'Modo oscuro'}
        </button>
        <div className="px-3 pt-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono">
          IPTV-Tools · v1.0
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile drawer sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Top bar */}
        <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Abrir navegación"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                {meta.name}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title="Deshacer (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Deshacer</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar
            </button>
            <button
              type="button"
              onClick={() => setSection('export')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar
            </button>
          </div>
        </header>

        {/* Main viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
          {section === 'channels' && (
            <ChannelsView
              channels={channels}
              groups={groups}
              epg={epg}
              onEditChannel={(ch) => {
                setIsNewChannel(false);
                setEditingChannel(ch);
              }}
              onNewChannel={handleNewChannel}
              onDeleteChannels={handleDeleteChannels}
              onBulkGroupChange={handleBulkGroupChange}
              onBulkToggleEnabled={handleBulkToggleEnabled}
              onMoveChannel={handleMoveChannel}
              onCheckSelected={(ids) => void handleCheckSelected(ids)}
              onSpeedTestSelected={(ids) => void handleSpeedTestSelected(ids)}
              onPreviewChannel={(ch) =>
                setPreviewTarget({ name: ch.name, url: ch.url, group: ch.group })
              }
              onOpenImport={() => setImportOpen(true)}
            />
          )}

          {section === 'groups' && (
            <GroupsView
              channels={channels}
              groups={groups}
              onRenameGroup={handleRenameGroup}
              onMergeGroups={handleMergeGroups}
              onReorderGroups={setGroupOrder}
              onApplyGroupOrderToChannels={handleApplyGroupOrderToChannels}
              onToggleGroupEnabled={(g, enabled) => {
                const ids = channels.filter((c) => c.group === g).map((c) => c.id);
                handleBulkToggleEnabled(ids, enabled);
              }}
              onDeleteGroup={(g) => {
                const ids = channels.filter((c) => c.group === g).map((c) => c.id);
                handleDeleteChannels(ids);
              }}
              onAutoCategorize={handleAutoCategorize}
            />
          )}

          {section === 'epg' && (
            <EpgView
              channels={channels}
              meta={meta}
              epg={epg}
              onUpdateMeta={(partial) => setMeta((prev) => ({ ...prev, ...partial }))}
              onSetEpg={(next) => {
                setEpg(next);
                if (next) {
                  notify(
                    'success',
                    `Guía EPG cargada (${next.channels.length} canales, ${next.programs.length} programas).`
                  );
                } else {
                  notify('info', 'Guía EPG eliminada.');
                }
              }}
              onApplyTvgMappings={handleApplyTvgMappings}
              onAutoFillTvgIds={handleAutoFillTvgIds}
            />
          )}

          {section === 'checker' && (
            <CheckerView
              channels={channels}
              onUpdateCheckResult={handleUpdateCheckResult}
              onUpdateSpeedResult={handleUpdateSpeedResult}
              onRemoveOffline={handleRemoveOffline}
              onDisableOffline={handleDisableOffline}
              onPreview={(t) => setPreviewTarget(t)}
              onNotify={notify}
            />
          )}

          {section === 'duplicates' && (
            <DuplicatesView
              channels={channels}
              onKeepOnly={(_keepId, removeIds) => handleDeleteChannels(removeIds)}
              onBulkDedupe={handleDeleteChannels}
              onPreviewChannel={(ch) =>
                setPreviewTarget({ name: ch.name, url: ch.url, group: ch.group })
              }
            />
          )}

          {section === 'tools' && (
            <ToolsView
              channels={channels}
              groups={groups}
              meta={meta}
              onReplaceAllChannels={(next, label) => commitChannels(() => next, label)}
              onOpenImport={() => setImportOpen(true)}
              onNotify={notify}
            />
          )}

          {section === 'export' && (
            <ExportView
              channels={channels}
              meta={meta}
              epg={epg}
              onUpdateMeta={(partial) => setMeta((prev) => ({ ...prev, ...partial }))}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <ImportModal
        open={importOpen}
        existingChannels={channels}
        onClose={() => setImportOpen(false)}
        onImport={handleImport}
      />

      {clearConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-all-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 id="clear-all-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                ¿Limpiar todo lo cargado?
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Se borrarán los {channels.length} canales, el orden de grupos, la guía EPG cargada y el historial de cambios guardado localmente. Esta acción no se puede deshacer.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClearConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                Sí, borrar todo
              </button>
            </div>
          </div>
        </div>
      )}

      <ChannelEditorDrawer
        channel={editingChannel}
        isNew={isNewChannel}
        groups={groups}
        onClose={() => setEditingChannel(null)}
        onSave={handleSaveChannel}
        onDelete={(id) => handleDeleteChannels([id])}
        onPreview={(t) => setPreviewTarget(t)}
      />

      <ChannelPreviewModal
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
        onChecked={(url, result) => {
          setChannels((prev) =>
            prev.map((c) => (c.url.trim() === url.trim() ? { ...c, checkResult: result } : c))
          );
        }}
      />

      {/* Non-blocking toast notifications */}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-2.5 rounded-lg border text-xs font-medium shadow-sm ${
              t.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                : t.kind === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
