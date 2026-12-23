import type { LinkCheckResult, SpeedTestResult } from '../types/m3u';

export interface FetchRemoteResult {
  ok: boolean;
  content?: string;
  finalUrl?: string;
  contentType?: string;
  bytes?: number;
  status?: number;
  error?: string;
}

export async function fetchRemoteFile(url: string): Promise<FetchRemoteResult> {
  const res = await fetch('/api/fetch-playlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data?.error || 'No se pudo descargar el archivo desde la URL indicada.',
    };
  }
  return data;
}

export async function checkStreamLink(url: string, timeoutMs = 7000): Promise<LinkCheckResult> {
  try {
    const res = await fetch('/api/check-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, timeoutMs }),
    });
    const data = await res.json();
    if (!data?.ok) {
      throw new Error(data?.error || 'Error en la comprobación.');
    }
    return {
      status: data.status,
      httpStatus: data.httpStatus ?? 0,
      latencyMs: data.latencyMs ?? 0,
      contentType: data.contentType ?? '',
      isHls: Boolean(data.isHls),
      variants: Array.isArray(data.variants) ? data.variants : [],
      redirected: Boolean(data.redirected),
      finalUrl: data.finalUrl || url,
      checkedAt: data.checkedAt || new Date().toISOString(),
      error: data.error,
    };
  } catch (err) {
    return {
      status: 'offline',
      httpStatus: 0,
      latencyMs: 0,
      contentType: '',
      isHls: false,
      variants: [],
      redirected: false,
      finalUrl: url,
      checkedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Error de red al comprobar el enlace.',
    };
  }
}

export async function runStreamSpeedTest(url: string): Promise<SpeedTestResult> {
  try {
    const res = await fetch('/api/speed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    return {
      success: Boolean(data?.success),
      ttfbMs: data?.ttfbMs ?? 0,
      durationMs: data?.durationMs ?? 0,
      bytesDownloaded: data?.bytesDownloaded ?? 0,
      speedMbps: data?.speedMbps ?? 0,
      declaredBitrateKbps: data?.declaredBitrateKbps,
      resolution: data?.resolution,
      codecs: data?.codecs,
      segmentCount: data?.segmentCount,
      variantsCount: data?.variantsCount,
      streamType: data?.streamType || 'Desconocido',
      qualityRating: data?.qualityRating || 'Error',
      recommendedUse: data?.recommendedUse || 'No disponible',
      error: data?.error,
      testedAt: data?.testedAt || new Date().toISOString(),
    };
  } catch (err) {
    return {
      success: false,
      ttfbMs: 0,
      durationMs: 0,
      bytesDownloaded: 0,
      speedMbps: 0,
      streamType: 'Desconocido',
      qualityRating: 'Error',
      recommendedUse: 'No disponible',
      error: err instanceof Error ? err.message : 'No se pudo completar la prueba de velocidad.',
      testedAt: new Date().toISOString(),
    };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return 'hace unos seg.';
  if (diffSec < 3600) return `hace ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `hace ${Math.floor(diffSec / 3600)} h`;
  return new Date(iso).toLocaleDateString('es-ES');
}
