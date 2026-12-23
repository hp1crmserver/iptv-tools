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

export function extractUserAgentFromDirectives(directives?: string[]): string | undefined {
  if (!directives?.length) return undefined;
  for (const line of directives) {
    const m = line.match(/^#EXTVLCOPT:http-user-agent=(.+)$/i);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return undefined;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json');
}

function isBackendMissing(res: Response): boolean {
  return res.status === 404 || res.status === 405 || !isJsonResponse(res);
}

export async function fetchRemoteFile(url: string): Promise<FetchRemoteResult> {
  try {
    const res = await fetch('/api/fetch-playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!isBackendMissing(res)) {
      const data = await res.json();
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          error: data?.error || 'No se pudo descargar el archivo desde la URL indicada.',
        };
      }
      return data;
    }
  } catch {
    // Fall through to direct browser fetch when hosted statically (e.g. GitHub Pages)
  }

  try {
    const direct = await fetch(url, { method: 'GET' });
    if (!direct.ok) {
      return {
        ok: false,
        status: direct.status,
        error: `El servidor respondió HTTP ${direct.status}.`,
      };
    }
    const content = await direct.text();
    return {
      ok: true,
      content,
      finalUrl: direct.url || url,
      contentType: direct.headers.get('content-type') || 'text/plain',
      bytes: new Blob([content]).size,
      status: direct.status,
    };
  } catch {
    return {
      ok: false,
      error:
        'No se pudo descargar desde el navegador por restricción CORS. Usa la versión con servidor Node.js o descarga el archivo localmente.',
    };
  }
}

async function checkLinkInBrowser(url: string, timeoutMs: number): Promise<LinkCheckResult> {
  if (!/^https?:\/\//i.test(url.trim())) {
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
      error: 'Solo se admiten URLs http:// o https://.',
    };
  }

  const startedAt = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    const httpStatus = res.status;
    const contentType = res.headers.get('content-type') || '';
    let isHls = false;

    if (res.ok && (/mpegurl|m3u/i.test(contentType) || /\.m3u8?(\?|$)/i.test(url))) {
      try {
        const text = await res.text();
        isHls = text.includes('#EXTM3U');
      } catch {
        // ignore body read error
      }
    }

    const status =
      httpStatus === 403 || httpStatus === 451
        ? 'geo_blocked'
        : httpStatus >= 400
          ? 'offline'
          : latencyMs > 2500
            ? 'slow'
            : 'online';

    return {
      status,
      httpStatus,
      latencyMs,
      contentType,
      isHls,
      variants: [],
      redirected: res.redirected,
      finalUrl: res.url || url,
      checkedAt: new Date().toISOString(),
      error:
        status === 'geo_blocked'
          ? `Acceso restringido (${httpStatus}).`
          : status === 'offline'
            ? `Error HTTP ${httpStatus}.`
            : undefined,
    };
  } catch {
    // CORS blocks reading response headers, so probe reachability with no-cors
    const pingController = new AbortController();
    const pingTimer = window.setTimeout(() => pingController.abort(), Math.min(timeoutMs, 5000));
    try {
      await fetch(url, { method: 'GET', mode: 'no-cors', signal: pingController.signal });
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      return {
        status: latencyMs > 2500 ? 'slow' : 'online',
        httpStatus: 200,
        latencyMs,
        contentType: '',
        isHls: /\.m3u8?(\?|$)/i.test(url),
        variants: [],
        redirected: false,
        finalUrl: url,
        checkedAt: new Date().toISOString(),
        error: 'Responde desde el navegador (estado exacto oculto por CORS).',
      };
    } catch {
      return {
        status: 'offline',
        httpStatus: 0,
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        contentType: '',
        isHls: false,
        variants: [],
        redirected: false,
        finalUrl: url,
        checkedAt: new Date().toISOString(),
        error: 'Sin respuesta o enlace caído.',
      };
    } finally {
      window.clearTimeout(pingTimer);
    }
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkStreamLink(
  url: string,
  timeoutMs = 7000,
  userAgent?: string
): Promise<LinkCheckResult> {
  try {
    const res = await fetch('/api/check-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, timeoutMs, userAgent }),
    });
    if (isBackendMissing(res)) {
      return await checkLinkInBrowser(url, timeoutMs);
    }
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
  } catch {
    return await checkLinkInBrowser(url, timeoutMs);
  }
}

export async function runStreamSpeedTest(
  url: string,
  userAgent?: string
): Promise<SpeedTestResult> {
  try {
    const res = await fetch('/api/speed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, userAgent }),
    });
    if (isBackendMissing(res)) {
      return {
        success: false,
        ttfbMs: 0,
        durationMs: 0,
        bytesDownloaded: 0,
        speedMbps: 0,
        streamType: 'Desconocido',
        qualityRating: 'Error',
        recommendedUse: 'No disponible',
        error:
          'La medición exacta de velocidad requiere desplegar IPTV-Tools con el servidor Node.js (Docker / Render / Railway).',
        testedAt: new Date().toISOString(),
      };
    }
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
