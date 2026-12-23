import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Gauge,
  Square,
  Trash2,
  EyeOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Play,
} from 'lucide-react';
import type { Channel, LinkCheckResult, SpeedTestResult } from '../types/m3u';
import {
  checkStreamLink,
  extractUserAgentFromDirectives,
  formatBytes,
  runStreamSpeedTest,
} from '../lib/api';

interface CheckerViewProps {
  channels: Channel[];
  onUpdateCheckResult: (channelId: string, result: LinkCheckResult) => void;
  onUpdateSpeedResult: (channelId: string, result: SpeedTestResult) => void;
  onRemoveOffline: () => void;
  onDisableOffline: () => void;
  onPreview: (target: { name: string; url: string; group?: string }) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

type ResultTab = 'all' | 'online' | 'slow' | 'blocked' | 'offline' | 'tested_speed';

export function CheckerView({
  channels,
  onUpdateCheckResult,
  onUpdateSpeedResult,
  onRemoveOffline,
  onDisableOffline,
  onPreview,
  onNotify,
}: CheckerViewProps) {
  const [concurrency, setConcurrency] = useState(4);
  const [timeoutSec, setTimeoutSec] = useState(7);
  const [runningMode, setRunningMode] = useState<'none' | 'links' | 'speed'>('none');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [activeTab, setActiveTab] = useState<ResultTab>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [customSpeedResult, setCustomSpeedResult] = useState<SpeedTestResult | null>(null);
  const [testingCustom, setTestingCustom] = useState(false);
  const [testingRowId, setTestingRowId] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const summary = useMemo(() => {
    let online = 0;
    let slow = 0;
    let offline = 0;
    let blocked = 0;
    let speedCount = 0;
    let speedSum = 0;
    for (const c of channels) {
      const s = c.checkResult?.status;
      if (s === 'online') online += 1;
      else if (s === 'slow') slow += 1;
      else if (s === 'offline') offline += 1;
      else if (s === 'geo_blocked') blocked += 1;

      if (c.speedResult?.success && c.speedResult.speedMbps > 0) {
        speedCount += 1;
        speedSum += c.speedResult.speedMbps;
      }
    }
    return {
      online,
      slow,
      blocked,
      offline,
      totalIssues: offline + blocked,
      avgMbps: speedCount > 0 ? speedSum / speedCount : 0,
      speedCount,
    };
  }, [channels]);

  const stopRun = () => {
    cancelRef.current = true;
  };

  const runBatchLinkCheck = async (targetChannels: Channel[]) => {
    if (targetChannels.length === 0) return;
    cancelRef.current = false;
    setRunningMode('links');
    setProgress({ done: 0, total: targetChannels.length });

    let cursor = 0;
    let done = 0;

    const worker = async () => {
      while (!cancelRef.current) {
        const idx = cursor++;
        if (idx >= targetChannels.length) break;
        const ch = targetChannels[idx];
        const ua = extractUserAgentFromDirectives(ch.extraDirectives);
        const res = await checkStreamLink(ch.url, timeoutSec * 1000, ua);
        if (!cancelRef.current) {
          onUpdateCheckResult(ch.id, res);
        }
        done += 1;
        setProgress({ done, total: targetChannels.length });
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, targetChannels.length) }, worker);
    await Promise.all(workers);

    const wasCancelled = cancelRef.current;
    setRunningMode('none');
    onNotify(
      'info',
      wasCancelled
        ? `Verificación detenida (${done}/${targetChannels.length}).`
        : `Verificación completada para ${targetChannels.length} enlaces.`
    );
  };

  const runBatchSpeedTest = async (targetChannels: Channel[]) => {
    if (targetChannels.length === 0) return;
    cancelRef.current = false;
    setRunningMode('speed');
    setProgress({ done: 0, total: targetChannels.length });

    let done = 0;
    // Run sequentially or concurrency 2 so bandwidth isn't skewed across simultaneous downloads
    const maxSpeedWorkers = 1;
    let cursor = 0;

    const worker = async () => {
      while (!cancelRef.current) {
        const idx = cursor++;
        if (idx >= targetChannels.length) break;
        const ch = targetChannels[idx];
        setTestingRowId(ch.id);
        const ua = extractUserAgentFromDirectives(ch.extraDirectives);
        const res = await runStreamSpeedTest(ch.url, ua);
        if (!cancelRef.current) {
          onUpdateSpeedResult(ch.id, res);
        }
        done += 1;
        setProgress({ done, total: targetChannels.length });
      }
    };

    await Promise.all(Array.from({ length: maxSpeedWorkers }, worker));
    setTestingRowId(null);
    const wasCancelled = cancelRef.current;
    setRunningMode('none');
    onNotify(
      'info',
      wasCancelled
        ? `Prueba de velocidad detenida (${done}/${targetChannels.length}).`
        : `Prueba de velocidad finalizada (${targetChannels.length} canales).`
    );
  };

  const handleSingleSpeedTest = async (ch: Channel) => {
    setTestingRowId(ch.id);
    try {
      const ua = extractUserAgentFromDirectives(ch.extraDirectives);
      const res = await runStreamSpeedTest(ch.url, ua);
      onUpdateSpeedResult(ch.id, res);
    } finally {
      setTestingRowId(null);
    }
  };

  const handleSingleLinkCheck = async (ch: Channel) => {
    setTestingRowId(ch.id);
    try {
      const ua = extractUserAgentFromDirectives(ch.extraDirectives);
      const res = await checkStreamLink(ch.url, timeoutSec * 1000, ua);
      onUpdateCheckResult(ch.id, res);
    } finally {
      setTestingRowId(null);
    }
  };

  const handleCustomSpeedTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customUrl.trim()) return;
    setTestingCustom(true);
    try {
      const res = await runStreamSpeedTest(customUrl.trim());
      setCustomSpeedResult(res);
    } finally {
      setTestingCustom(false);
    }
  };

  const filtered = useMemo(() => {
    return channels.filter((c) => {
      if (activeTab === 'online') return c.checkResult?.status === 'online';
      if (activeTab === 'slow') return c.checkResult?.status === 'slow';
      if (activeTab === 'blocked') return c.checkResult?.status === 'geo_blocked';
      if (activeTab === 'offline') return c.checkResult?.status === 'offline';
      if (activeTab === 'tested_speed') return Boolean(c.speedResult);
      return true;
    });
  }, [channels, activeTab]);

  const maxSpeed = useMemo(() => {
    return Math.max(
      10,
      ...channels.map((c) => c.speedResult?.speedMbps ?? 0)
    );
  }, [channels]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Verificador de enlaces y velocidad de streaming
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Comprueba qué canales responden, detecta calidades HLS reales y mide la tasa de transferencia efectiva en Mbps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {runningMode !== 'none' ? (
            <button
              type="button"
              onClick={stopRun}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Detener ({progress.done}/{progress.total})
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void runBatchLinkCheck(channels)}
                disabled={channels.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <Activity className="w-3.5 h-3.5" />
                Verificar todos ({channels.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  void runBatchSpeedTest(
                    channels.filter(
                      (c) => c.checkResult?.status !== 'offline' && c.enabled
                    )
                  )
                }
                disabled={channels.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Gauge className="w-3.5 h-3.5" />
                Medir velocidad lote
              </button>
            </>
          )}
        </div>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">En línea</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {summary.online}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Respuesta rápida</div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Lentos</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            {summary.slow}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Latencia &gt; 2.5 s</div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Caídos o bloqueados</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-red-700 dark:text-red-400">
            {summary.offline}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">HTTP 4xx/5xx o timeout</div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Velocidad promedio</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {summary.speedCount > 0 ? `${summary.avgMbps.toFixed(1)} Mbps` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {summary.speedCount} streams medidos
          </div>
        </div>
      </div>

      {/* Progress bar */}
      {runningMode !== 'none' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {runningMode === 'links'
                ? 'Comprobando disponibilidad de enlaces...'
                : 'Midiendo velocidad real de descarga de segmentos...'}
            </span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-700 dark:bg-sky-500 transition-transform origin-left"
              style={{
                transform: `scaleX(${progress.total > 0 ? progress.done / progress.total : 0})`,
              }}
            />
          </div>
        </div>
      )}

      {/* Controls & standalone speed test */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ajustes y limpieza rápida
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">
                Concurrencia: <span className="font-mono tabular-nums">{concurrency}</span>
              </span>
              <input
                type="range"
                min={1}
                max={8}
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="w-full accent-sky-700"
              />
            </label>
            <label className="block">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">
                Tiempo límite: <span className="font-mono tabular-nums">{timeoutSec} s</span>
              </span>
              <input
                type="range"
                min={3}
                max={15}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                className="w-full accent-sky-700"
              />
            </label>
          </div>
          {summary.totalIssues > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onDisableOffline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Desactivar no disponibles ({summary.totalIssues})
              </button>
              <button
                type="button"
                onClick={onRemoveOffline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar no disponibles ({summary.totalIssues})
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Prueba rápida de un enlace individual
          </h3>
          <form onSubmit={handleCustomSpeedTest} className="flex gap-2">
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://servidor.com/live/canal.m3u8"
              className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={testingCustom || !customUrl.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              {testingCustom ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Analizar
            </button>
          </form>
          {customSpeedResult && (
            <div className="text-xs grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Velocidad</div>
                <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {customSpeedResult.success ? `${customSpeedResult.speedMbps} Mbps` : 'Error'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">TTFB</div>
                <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {customSpeedResult.ttfbMs} ms
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Tipo / Res.</div>
                <div className="text-slate-900 dark:text-slate-100">
                  {customSpeedResult.streamType}
                  {customSpeedResult.resolution ? ` · ${customSpeedResult.resolution}` : ''}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Diagnóstico</div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  {customSpeedResult.qualityRating}
                </div>
              </div>
              {customSpeedResult.error && (
                <div className="col-span-full text-red-700 dark:text-red-400">
                  {customSpeedResult.error}
                </div>
              )}
              <div className="col-span-full pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onPreview({
                      name: 'Prueba individual',
                      url: customUrl.trim(),
                      group: 'Verificador',
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline"
                >
                  <Play className="w-3 h-3" />
                  Abrir vista previa de este enlace
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Results filter tabs & table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {[
              { id: 'all' as const, label: `Todos (${channels.length})` },
              { id: 'online' as const, label: `En línea (${summary.online})` },
              { id: 'slow' as const, label: `Lentos (${summary.slow})` },
              { id: 'blocked' as const, label: `Restringidos (${summary.blocked})` },
              { id: 'offline' as const, label: `Caídos (${summary.offline})` },
              { id: 'tested_speed' as const, label: `Con velocidad (${summary.speedCount})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 font-medium text-slate-500 dark:text-slate-400">
                <th className="px-4 py-2.5 min-w-[220px]">Canal</th>
                <th className="px-4 py-2.5">Estado HTTP</th>
                <th className="px-4 py-2.5 text-right">Latencia</th>
                <th className="px-4 py-2.5">Formato / Calidades</th>
                <th className="px-4 py-2.5 min-w-[190px]">Velocidad real</th>
                <th className="px-4 py-2.5 text-right">Probar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((ch) => {
                const check = ch.checkResult;
                const speed = ch.speedResult;
                const pct = speed?.success ? Math.min(100, Math.round((speed.speedMbps / maxSpeed) * 100)) : 0;

                return (
                  <tr key={ch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{ch.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                        {ch.url}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {!check ? (
                        <span className="text-slate-400">Sin verificar</span>
                      ) : check.status === 'online' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          En línea · {check.httpStatus}
                        </span>
                      ) : check.status === 'slow' ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium tabular-nums">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Lento · {check.httpStatus}
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium"
                          title={check.error}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {check.error || `Error ${check.httpStatus}`}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {check ? `${check.latencyMs} ms` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                      {check?.isHls ? (
                        <span className="tabular-nums">
                          HLS
                          {check.variants.length > 0
                            ? ` · ${check.variants.length} calidades (${check.variants[0].resolution || `${check.variants[0].bandwidthKbps} kbps`})`
                            : ''}
                        </span>
                      ) : speed?.streamType && speed.streamType !== 'Desconocido' ? (
                        <span>
                          {speed.streamType}
                          {speed.resolution ? ` · ${speed.resolution}` : ''}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {speed ? (
                        speed.success ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] tabular-nums">
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {speed.speedMbps.toFixed(2)} Mbps
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {speed.qualityRating} · {formatBytes(speed.bytesDownloaded)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  speed.qualityRating === 'Excelente' || speed.qualityRating === 'Bueno'
                                    ? 'bg-emerald-600'
                                    : speed.qualityRating === 'Aceptable'
                                      ? 'bg-amber-500'
                                      : 'bg-red-500'
                                }`}
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-red-700 dark:text-red-400">
                            {speed.error || 'Error en prueba'}
                          </span>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onPreview({ name: ch.name, url: ch.url, group: ch.group })
                          }
                          className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                          title="Vista previa del canal"
                          aria-label={`Previsualizar ${ch.name}`}
                        >
                          <Play className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={testingRowId === ch.id || runningMode !== 'none'}
                          onClick={() => void handleSingleLinkCheck(ch)}
                          className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                          title="Verificar este enlace"
                          aria-label={`Verificar ${ch.name}`}
                        >
                          <Activity className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={testingRowId === ch.id || runningMode !== 'none'}
                          onClick={() => void handleSingleSpeedTest(ch)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                        >
                          {testingRowId === ch.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Gauge className="w-3 h-3" />
                          )}
                          Velocidad
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
