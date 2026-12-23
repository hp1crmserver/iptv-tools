import { useEffect, useState } from 'react';
import { X, Activity, Gauge, Trash2, Loader2, Play } from 'lucide-react';
import type { Channel } from '../types/m3u';
import { ChannelLogo } from './ChannelLogo';
import {
  checkStreamLink,
  extractUserAgentFromDirectives,
  formatBytes,
  runStreamSpeedTest,
} from '../lib/api';

interface ChannelEditorDrawerProps {
  channel: Channel | null;
  isNew?: boolean;
  groups: string[];
  onClose: () => void;
  onSave: (channel: Channel) => void;
  onDelete?: (id: string) => void;
  onPreview?: (target: { name: string; url: string; group?: string }) => void;
}

export function ChannelEditorDrawer({
  channel,
  isNew = false,
  groups,
  onClose,
  onSave,
  onDelete,
  onPreview,
}: ChannelEditorDrawerProps) {
  const [draft, setDraft] = useState<Channel | null>(channel);
  const [directivesText, setDirectivesText] = useState('');
  const [checking, setChecking] = useState(false);
  const [testingSpeed, setTestingSpeed] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(channel);
    setDirectivesText(channel?.extraDirectives.join('\n') ?? '');
    setError('');
  }, [channel]);

  if (!draft) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      setError('El nombre del canal es obligatorio.');
      return;
    }
    if (!draft.url.trim()) {
      setError('La URL del streaming es obligatoria.');
      return;
    }
    if (/^(javascript|data|vbscript):/i.test(draft.url.trim())) {
      setError('El protocolo de la URL no está permitido.');
      return;
    }
    const extraDirectives = directivesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    onSave({
      ...draft,
      name: draft.name.trim(),
      url: draft.url.trim(),
      group: draft.group.trim() || 'General',
      tvgName: draft.tvgName.trim() || draft.name.trim(),
      extraDirectives,
    });
    onClose();
  };

  const handleCheck = async () => {
    if (!draft.url.trim()) return;
    setChecking(true);
    try {
      const ua = extractUserAgentFromDirectives(
        directivesText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      );
      const result = await checkStreamLink(draft.url.trim(), 7000, ua);
      setDraft((prev) => (prev ? { ...prev, checkResult: result } : null));
    } finally {
      setChecking(false);
    }
  };

  const handleSpeedTest = async () => {
    if (!draft.url.trim()) return;
    setTestingSpeed(true);
    try {
      const ua = extractUserAgentFromDirectives(
        directivesText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      );
      const result = await runStreamSpeedTest(draft.url.trim(), ua);
      setDraft((prev) => (prev ? { ...prev, speedResult: result } : null));
    } finally {
      setTestingSpeed(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <ChannelLogo src={draft.tvgLogo} name={draft.name || 'Canal'} size="md" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {isNew ? 'Nuevo canal' : draft.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {draft.group || 'General'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            aria-label="Cerrar editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form body */}
        <form id="channel-editor-form" onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Quick diagnostics actions */}
          <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking || !draft.url.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              Comprobar enlace
            </button>
            <button
              type="button"
              onClick={handleSpeedTest}
              disabled={testingSpeed || !draft.url.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {testingSpeed ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5" />}
              Probar velocidad
            </button>
            {onPreview && (
              <button
                type="button"
                onClick={() =>
                  onPreview({
                    name: draft.name.trim() || 'Vista previa',
                    url: draft.url.trim(),
                    group: draft.group,
                  })
                }
                disabled={!draft.url.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Vista previa
              </button>
            )}
            <label className="ml-auto inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                className="accent-sky-700"
              />
              Canal activo
            </label>
          </div>

          {(draft.checkResult || draft.speedResult) && (
            <div className="grid grid-cols-2 gap-4 py-3 px-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Estado HTTP</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {draft.checkResult
                    ? `${draft.checkResult.status === 'online' ? 'En línea' : draft.checkResult.status === 'slow' ? 'Lento' : draft.checkResult.status === 'geo_blocked' ? 'Bloqueado' : 'Caído'} · ${draft.checkResult.httpStatus || 'ERR'} · ${draft.checkResult.latencyMs} ms`
                    : 'Sin comprobar'}
                </div>
                {draft.checkResult?.error && (
                  <div className="text-red-600 dark:text-red-400 mt-0.5">{draft.checkResult.error}</div>
                )}
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Velocidad de streaming</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {draft.speedResult
                    ? draft.speedResult.success
                      ? `${draft.speedResult.speedMbps} Mbps · ${draft.speedResult.qualityRating}`
                      : 'Error en prueba'
                    : 'Sin medir'}
                </div>
                {draft.speedResult?.success && draft.speedResult.bytesDownloaded > 0 && (
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {formatBytes(draft.speedResult.bytesDownloaded)} · TTFB {draft.speedResult.ttfbMs} ms
                    {draft.speedResult.resolution ? ` · ${draft.speedResult.resolution}` : ''}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="space-y-4">
            <Field label="Nombre visible">
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={inputCls}
                placeholder="Ej. Canal Noticias FHD"
              />
            </Field>

            <Field label="URL del stream">
              <input
                type="url"
                value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                className={`${inputCls} font-mono text-xs`}
                placeholder="https://servidor.com/live/canal.m3u8"
              />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Grupo (group-title)">
                <input
                  type="text"
                  list="iptv-tools-groups-datalist"
                  value={draft.group}
                  onChange={(e) => setDraft({ ...draft, group: e.target.value })}
                  className={inputCls}
                  placeholder="General"
                />
                <datalist id="iptv-tools-groups-datalist">
                  {groups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </Field>

              <Field label="Número (tvg-chno)">
                <input
                  type="text"
                  value={draft.chno}
                  onChange={(e) => setDraft({ ...draft, chno: e.target.value })}
                  className={`${inputCls} tabular-nums`}
                  placeholder="101"
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="ID de EPG (tvg-id)">
                <input
                  type="text"
                  value={draft.tvgId}
                  onChange={(e) => setDraft({ ...draft, tvgId: e.target.value })}
                  className={`${inputCls} font-mono text-xs`}
                  placeholder="noticias24.es"
                />
              </Field>

              <Field label="Nombre EPG (tvg-name)">
                <input
                  type="text"
                  value={draft.tvgName}
                  onChange={(e) => setDraft({ ...draft, tvgName: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>

            <Field label="URL del logotipo (tvg-logo)">
              <input
                type="url"
                value={draft.tvgLogo}
                onChange={(e) => setDraft({ ...draft, tvgLogo: e.target.value })}
                className={`${inputCls} font-mono text-xs`}
                placeholder="https://ejemplo.com/logos/canal.png"
              />
            </Field>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Field label="Idioma">
                <input
                  type="text"
                  value={draft.language}
                  onChange={(e) => setDraft({ ...draft, language: e.target.value })}
                  className={inputCls}
                  placeholder="es"
                />
              </Field>
              <Field label="País">
                <input
                  type="text"
                  value={draft.country}
                  onChange={(e) => setDraft({ ...draft, country: e.target.value })}
                  className={inputCls}
                  placeholder="ES"
                />
              </Field>
              <Field label="Catchup">
                <input
                  type="text"
                  value={draft.catchup}
                  onChange={(e) => setDraft({ ...draft, catchup: e.target.value })}
                  className={inputCls}
                  placeholder="default"
                />
              </Field>
              <Field label="Días">
                <input
                  type="text"
                  value={draft.catchupDays}
                  onChange={(e) => setDraft({ ...draft, catchupDays: e.target.value })}
                  className={`${inputCls} tabular-nums`}
                  placeholder="7"
                />
              </Field>
            </div>

            <Field label="Directivas extra (#EXTVLCOPT / #KODIPROP)">
              <textarea
                rows={3}
                value={directivesText}
                onChange={(e) => setDirectivesText(e.target.value)}
                placeholder={`#EXTVLCOPT:http-user-agent=CustomAgent/1.0`}
                className={`${inputCls} font-mono text-xs`}
              />
            </Field>
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800">
          {!isNew && onDelete ? (
            <button
              type="button"
              onClick={() => {
                onDelete(draft.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Eliminar
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="channel-editor-form"
              className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors"
            >
              Guardar cambios
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  'w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600/30 focus:border-sky-600';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
        {label}
      </span>
      {children}
    </label>
  );
}
