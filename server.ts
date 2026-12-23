import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '4mb' }));

// Baseline security headers for API and HTML responses
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const PLAYER_USER_AGENTS = [
  'VLC/3.0.21 LibVLC/3.0.21',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Lavf/60.16.100',
];

function sanitizeUserAgent(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\r\n\0]/g, '').trim().slice(0, 256);
  return cleaned.length > 0 ? cleaned : null;
}

function buildUserAgentQueue(customUa?: string | null): string[] {
  const queue: string[] = [];
  if (customUa) queue.push(customUa);
  for (const ua of PLAYER_USER_AGENTS) {
    if (!queue.includes(ua)) queue.push(ua);
  }
  return queue;
}

// --- SSRF-safe URL validation & manual redirect handling ---

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (ip.startsWith('ff')) return true; // multicast
  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) {
      return isBlockedIpv4(tail);
    }
    return true;
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) return isBlockedIpv6(ip);
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.internal',
  'ip6-localhost',
  'ip6-loopback',
]);

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new Error('URL vacía o inválida.');
  }
  if (rawUrl.length > 2048) {
    throw new Error('La URL excede la longitud máxima permitida.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Formato de URL inválido.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Solo se admiten protocolos http y https.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('No se admiten credenciales incrustadas en la URL.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Dirección de destino no permitida.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('No se permiten direcciones IP privadas o internas.');
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('No se pudo resolver el dominio del servidor.');
  }

  if (!records || records.length === 0) {
    throw new Error('No se encontró ninguna dirección IP para el dominio.');
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('El destino apunta a una red privada o no permitida.');
    }
  }

  return parsed;
}

interface SafeFetchResult {
  response: globalThis.Response;
  finalUrl: string;
  redirectCount: number;
}

async function safeFetch(
  rawUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxRedirects?: number;
  } = {}
): Promise<SafeFetchResult> {
  const maxRedirects = options.maxRedirects ?? 5;
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 8000, 1500), 20000);
  let currentUrl = rawUrl;
  let redirectCount = 0;

  while (redirectCount <= maxRedirects) {
    const validated = await assertSafeExternalUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(validated.toString(), {
        method: options.method ?? 'GET',
        headers: {
          'User-Agent': PLAYER_USER_AGENTS[0],
          Accept: '*/*',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          ...(options.headers ?? {}),
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect =
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308;

      if (isRedirect) {
        const location = response.headers.get('location');
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        if (!location) {
          return { response, finalUrl: validated.toString(), redirectCount };
        }
        currentUrl = new URL(location, validated).toString();
        redirectCount += 1;
        continue;
      }

      return { response, finalUrl: validated.toString(), redirectCount };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Demasiadas redirecciones al conectar con el enlace.');
}

async function fetchWithPlayerFallback(
  rawUrl: string,
  options: {
    customUserAgent?: string | null;
    timeoutMs?: number;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<SafeFetchResult> {
  const agents = buildUserAgentQueue(options.customUserAgent);
  const timeoutMs = options.timeoutMs ?? 8000;
  let lastResult: SafeFetchResult | null = null;
  let lastError: unknown = null;

  for (let i = 0; i < agents.length; i++) {
    const ua = agents[i];
    try {
      const res = await safeFetch(rawUrl, {
        method: 'GET',
        timeoutMs,
        headers: {
          'User-Agent': ua,
          ...(options.extraHeaders ?? {}),
        },
      });
      const status = res.response.status;
      const shouldRetry =
        status === 400 ||
        status === 401 ||
        status === 403 ||
        status === 405 ||
        status === 406 ||
        status === 429 ||
        status === 501;

      if (!shouldRetry || i === agents.length - 1) {
        return res;
      }

      try {
        await res.response.body?.cancel();
      } catch {
        // ignore
      }
      lastResult = res;
    } catch (err) {
      lastError = err;
      // Don't retry SSRF / invalid URL / DNS errors across multiple UAs
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('privada') ||
        msg.includes('no permitida') ||
        msg.includes('protocolos') ||
        msg.includes('Formato de URL') ||
        msg.includes('resolver el dominio') ||
        msg.includes('credenciales')
      ) {
        throw err;
      }
      if (i === agents.length - 1) {
        throw err;
      }
    }
  }

  if (lastResult) return lastResult;
  throw lastError instanceof Error ? lastError : new Error('No se pudo conectar con el servidor.');
}

async function readUpToBytes(
  response: globalThis.Response,
  maxBytes: number,
  maxDurationMs: number
): Promise<{ bytes: Uint8Array; durationMs: number; truncated: boolean }> {
  const reader = response.body?.getReader();
  const started = performance.now();

  if (!reader) {
    return { bytes: new Uint8Array(0), durationMs: 0, truncated: false };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      if (performance.now() - started > maxDurationMs) {
        truncated = true;
        await reader.cancel();
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const remaining = maxBytes - total;
        if (value.byteLength >= remaining) {
          chunks.push(value.slice(0, remaining));
          total += remaining;
          truncated = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } catch {
    // partial read is acceptable for streaming tests
  }

  const durationMs = Math.max(1, Math.round(performance.now() - started));
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { bytes: merged, durationMs, truncated };
}

interface HlsVariant {
  bandwidthKbps: number;
  resolution?: string;
  codecs?: string;
  url: string;
}

function parseHlsMasterVariants(manifest: string, baseUrl: string): HlsVariant[] {
  const lines = manifest.split(/\r?\n/).map((l) => l.trim());
  const variants: HlsVariant[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

    const attrText = line.slice('#EXT-X-STREAM-INF:'.length);
    const bwMatch = attrText.match(/BANDWIDTH=(\d+)/i);
    const resMatch = attrText.match(/RESOLUTION=(\d+x\d+)/i);
    const codecMatch = attrText.match(/CODECS="([^"]+)"/i);

    let nextUrl = '';
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j] && !lines[j].startsWith('#')) {
        nextUrl = lines[j];
        i = j;
        break;
      }
    }

    if (nextUrl) {
      try {
        const absolute = new URL(nextUrl, baseUrl).toString();
        variants.push({
          bandwidthKbps: bwMatch ? Math.round(Number(bwMatch[1]) / 1000) : 0,
          resolution: resMatch?.[1],
          codecs: codecMatch?.[1],
          url: absolute,
        });
      } catch {
        // skip invalid variant URL
      }
    }
  }

  return variants.sort((a, b) => b.bandwidthKbps - a.bandwidthKbps);
}

function parseFirstMediaSegment(manifest: string, baseUrl: string): { segmentUrl: string | null; segmentCount: number } {
  const lines = manifest.split(/\r?\n/).map((l) => l.trim());
  let segmentCount = 0;
  let firstSegment: string | null = null;

  for (const line of lines) {
    if (!line || line.startsWith('#')) continue;
    segmentCount += 1;
    if (!firstSegment) {
      try {
        firstSegment = new URL(line, baseUrl).toString();
      } catch {
        // ignore invalid line
      }
    }
  }

  return { segmentUrl: firstSegment, segmentCount };
}

function classifyNetworkError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return 'Tiempo de espera agotado.';
    }
    return err.message;
  }
  return 'No se pudo conectar con el servidor.';
}

// --- API Routes ---

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Fetch remote M3U/M3U8 or XMLTV EPG file
app.post('/api/fetch-playlist', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const customUserAgent = sanitizeUserAgent(req.body?.userAgent);
  const maxBytes = 15 * 1024 * 1024; // 15 MB

  try {
    const { response, finalUrl } = await fetchWithPlayerFallback(rawUrl, {
      customUserAgent,
      timeoutMs: 15000,
    });

    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      res.status(502).json({
        ok: false,
        status: response.status,
        error: `El servidor respondió con estado HTTP ${response.status}.`,
      });
      return;
    }

    const { bytes } = await readUpToBytes(response, maxBytes, 15000);
    const content = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    res.json({
      ok: true,
      content,
      finalUrl,
      contentType: response.headers.get('content-type') || 'text/plain',
      bytes: bytes.byteLength,
      status: response.status,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: classifyNetworkError(err),
    });
  }
});

// Check a single stream link for availability, latency, and HLS variants
app.post('/api/check-link', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const customUserAgent = sanitizeUserAgent(req.body?.userAgent);
  const timeoutMs =
    typeof req.body?.timeoutMs === 'number'
      ? Math.min(Math.max(req.body.timeoutMs, 2000), 15000)
      : 7000;

  const startedAt = performance.now();

  try {
    const result = await fetchWithPlayerFallback(rawUrl, {
      customUserAgent,
      timeoutMs,
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    const httpStatus = result.response.status;
    const contentType = result.response.headers.get('content-type') || '';
    const isManifestCandidate =
      /mpegurl|m3u/i.test(contentType) ||
      /\.m3u8?(\?|$)/i.test(result.finalUrl);

    let isHls = false;
    let variants: HlsVariant[] = [];

    if (httpStatus >= 200 && httpStatus < 400) {
      if (isManifestCandidate) {
        const { bytes } = await readUpToBytes(result.response, 128 * 1024, 3500);
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        if (text.includes('#EXTM3U')) {
          isHls = true;
          variants = parseHlsMasterVariants(text, result.finalUrl).slice(0, 6);
        }
      } else {
        // Read a tiny snippet just to detect extensionless HLS playlists, then close stream immediately
        const { bytes } = await readUpToBytes(result.response, 4096, 1500);
        const snippet = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        if (snippet.startsWith('#EXTM3U')) {
          isHls = true;
          variants = parseHlsMasterVariants(snippet, result.finalUrl).slice(0, 6);
        }
      }
    } else {
      try {
        await result.response.body?.cancel();
      } catch {
        // ignore
      }
    }

    let status: 'online' | 'slow' | 'offline' | 'geo_blocked' = 'online';
    let error: string | undefined;

    if (httpStatus === 403 || httpStatus === 451) {
      status = 'geo_blocked';
      error =
        httpStatus === 451
          ? 'Bloqueado por región o motivo legal (451).'
          : 'Acceso restringido (403 — puede requerir otra IP o User-Agent).';
    } else if (httpStatus >= 400 || httpStatus === 0) {
      status = 'offline';
      error = `Error HTTP ${httpStatus}.`;
    } else if (latencyMs > 2500) {
      status = 'slow';
    }

    res.json({
      ok: true,
      url: rawUrl,
      finalUrl: result.finalUrl,
      status,
      httpStatus,
      latencyMs,
      contentType,
      isHls,
      variants,
      redirected: result.redirectCount > 0,
      checkedAt: new Date().toISOString(),
      error,
    });
  } catch (err) {
    res.json({
      ok: true,
      url: rawUrl,
      finalUrl: rawUrl,
      status: 'offline',
      httpStatus: 0,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      contentType: '',
      isHls: false,
      variants: [],
      redirected: false,
      checkedAt: new Date().toISOString(),
      error: classifyNetworkError(err),
    });
  }
});

// Real streaming speed & quality tester
app.post('/api/speed-test', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const customUserAgent = sanitizeUserAgent(req.body?.userAgent);
  const maxSampleBytes = 1.5 * 1024 * 1024; // 1.5 MB cap
  const maxDownloadMs = 4500;

  try {
    const startTtfb = performance.now();
    const { response, finalUrl } = await fetchWithPlayerFallback(rawUrl, {
      customUserAgent,
      timeoutMs: 9000,
    });
    const ttfbMs = Math.max(1, Math.round(performance.now() - startTtfb));

    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      res.json({
        ok: true,
        url: rawUrl,
        success: false,
        ttfbMs,
        durationMs: 0,
        bytesDownloaded: 0,
        speedMbps: 0,
        streamType: 'Desconocido',
        qualityRating: 'Error',
        recommendedUse: 'No disponible',
        error: `El servidor respondió HTTP ${response.status}.`,
        testedAt: new Date().toISOString(),
      });
      return;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const looksLikeHls =
      contentType.includes('mpegurl') ||
      contentType.includes('m3u') ||
      /\.m3u8?(\?|$)/i.test(finalUrl);

    if (looksLikeHls) {
      const { bytes: manifestBytes } = await readUpToBytes(response, 256 * 1024, 5000);
      const manifestText = new TextDecoder('utf-8', { fatal: false }).decode(manifestBytes);

      if (manifestText.includes('#EXTM3U')) {
        const variants = parseHlsMasterVariants(manifestText, finalUrl);
        let mediaUrl = finalUrl;
        let mediaText = manifestText;
        let declaredBitrateKbps = 0;
        let resolution: string | undefined;
        let codecs: string | undefined;

        if (variants.length > 0) {
          // Pick middle-to-high variant to reflect realistic HD playback speed
          const picked = variants[0];
          declaredBitrateKbps = picked.bandwidthKbps;
          resolution = picked.resolution;
          codecs = picked.codecs;
          mediaUrl = picked.url;

          const mediaFetch = await safeFetch(mediaUrl, { method: 'GET', timeoutMs: 8000 });
          if (mediaFetch.response.ok) {
            const mediaRead = await readUpToBytes(mediaFetch.response, 256 * 1024, 5000);
            mediaText = new TextDecoder('utf-8', { fatal: false }).decode(mediaRead.bytes);
            mediaUrl = mediaFetch.finalUrl;
          } else {
            try {
              await mediaFetch.response.body?.cancel();
            } catch {
              // ignore
            }
          }
        }

        const { segmentUrl, segmentCount } = parseFirstMediaSegment(mediaText, mediaUrl);

        if (segmentUrl) {
          const segStart = performance.now();
          const segFetch = await safeFetch(segmentUrl, { method: 'GET', timeoutMs: 9000 });
          const segTtfb = Math.max(1, Math.round(performance.now() - segStart));

          if (segFetch.response.ok) {
            const sample = await readUpToBytes(segFetch.response, maxSampleBytes, maxDownloadMs);
            const speedMbps =
              sample.bytes.byteLength > 0 && sample.durationMs > 0
                ? Number(((sample.bytes.byteLength * 8) / (sample.durationMs / 1000) / 1_000_000).toFixed(2))
                : 0;

            const rating = rateSpeed(speedMbps, segTtfb);
            res.json({
              ok: true,
              url: rawUrl,
              finalUrl,
              success: true,
              ttfbMs: segTtfb,
              durationMs: sample.durationMs,
              bytesDownloaded: sample.bytes.byteLength,
              speedMbps,
              declaredBitrateKbps: declaredBitrateKbps || undefined,
              resolution,
              codecs,
              segmentCount,
              variantsCount: variants.length,
              streamType: 'HLS',
              qualityRating: rating.label,
              recommendedUse: rating.use,
              testedAt: new Date().toISOString(),
            });
            return;
          } else {
            try {
              await segFetch.response.body?.cancel();
            } catch {
              // ignore
            }
          }
        }

        // Fallback if manifest loaded but no media segment URL was accessible
        res.json({
          ok: true,
          url: rawUrl,
          finalUrl,
          success: true,
          ttfbMs,
          durationMs: 0,
          bytesDownloaded: manifestBytes.byteLength,
          speedMbps: 0,
          declaredBitrateKbps: declaredBitrateKbps || undefined,
          resolution,
          codecs,
          segmentCount,
          variantsCount: variants.length,
          streamType: 'HLS',
          qualityRating: ttfbMs < 1200 ? 'Aceptable' : 'Lento',
          recommendedUse: 'Manifiesto válido (sin segmento accesible)',
          testedAt: new Date().toISOString(),
        });
        return;
      }
    }

    // Direct stream (MP4, MPEG-TS, audio, etc.)
    const sample = await readUpToBytes(response, maxSampleBytes, maxDownloadMs);
    const speedMbps =
      sample.bytes.byteLength > 0 && sample.durationMs > 0
        ? Number(((sample.bytes.byteLength * 8) / (sample.durationMs / 1000) / 1_000_000).toFixed(2))
        : 0;
    const rating = rateSpeed(speedMbps, ttfbMs);
    const streamType = contentType.includes('audio')
      ? 'Audio'
      : contentType.includes('mp4') || /\.mp4(\?|$)/i.test(finalUrl)
        ? 'MP4/VOD'
        : 'Directo';

    res.json({
      ok: true,
      url: rawUrl,
      finalUrl,
      success: true,
      ttfbMs,
      durationMs: sample.durationMs,
      bytesDownloaded: sample.bytes.byteLength,
      speedMbps,
      streamType,
      qualityRating: rating.label,
      recommendedUse: rating.use,
      testedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.json({
      ok: true,
      url: rawUrl,
      success: false,
      ttfbMs: 0,
      durationMs: 0,
      bytesDownloaded: 0,
      speedMbps: 0,
      streamType: 'Desconocido',
      qualityRating: 'Error',
      recommendedUse: 'No disponible',
      error: classifyNetworkError(err),
      testedAt: new Date().toISOString(),
    });
  }
});

function rateSpeed(speedMbps: number, ttfbMs: number): { label: 'Excelente' | 'Bueno' | 'Aceptable' | 'Lento'; use: string } {
  if (speedMbps >= 15 && ttfbMs <= 1200) {
    return { label: 'Excelente', use: '4K / FHD muy estable' };
  }
  if (speedMbps >= 6 && ttfbMs <= 2000) {
    return { label: 'Bueno', use: 'Full HD 1080p fluido' };
  }
  if (speedMbps >= 2.5) {
    return { label: 'Aceptable', use: 'HD 720p / móvil' };
  }
  return { label: 'Lento', use: 'SD / posible buffering' };
}

// --- Static / Vite integration ---

const PORT = Number(process.env.PORT || 3000);
const isRunningCompiledServer =
  path.basename(__filename) === 'server.js' && path.basename(__dirname) === 'dist';
const resolvedDistDir = isRunningCompiledServer
  ? __dirname
  : path.resolve(__dirname, 'dist');
const isProduction = process.env.NODE_ENV === 'production' || isRunningCompiledServer;

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (fs.existsSync(resolvedDistDir)) {
      app.use(express.static(resolvedDistDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(resolvedDistDir, 'index.html'));
      });
    } else {
      app.get('*', (_req, res) => {
        res.status(503).send('IPTV-Tools v1.0: ejecuta "npm run build" antes de iniciar en producción.');
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IPTV-Tools v1.0 listening on http://localhost:${PORT} (${isProduction ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start IPTV-Tools server:', err);
  process.exit(1);
});
