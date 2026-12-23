import type { Channel, PlaylistMeta } from '../types/m3u';

export function createChannelId(): string {
  return `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Parse key="value" or key=value attributes cleanly even when quoted values contain commas or spaces.
 */
function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]+))/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const key = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = value.trim();
  }
  return attrs;
}

/**
 * Extract the display name after the final unquoted comma in an #EXTINF line.
 */
function extractDisplayName(extinfBody: string): { head: string; title: string } {
  let inQuotes = false;
  let quoteChar = '';
  let lastComma = -1;

  for (let i = 0; i < extinfBody.length; i++) {
    const ch = extinfBody[i];
    if ((ch === '"' || ch === "'") && extinfBody[i - 1] !== '\\') {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (quoteChar === ch) {
        inQuotes = false;
      }
    } else if (ch === ',' && !inQuotes) {
      lastComma = i;
    }
  }

  if (lastComma === -1) {
    return { head: extinfBody, title: '' };
  }
  return {
    head: extinfBody.slice(0, lastComma),
    title: extinfBody.slice(lastComma + 1).trim(),
  };
}

function isSafeDisplayUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
  return true;
}

export interface ParseM3UResult {
  meta: Partial<PlaylistMeta>;
  channels: Channel[];
  warnings: string[];
}

export function parseM3U(content: string): ParseM3UResult {
  const cleaned = content.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  const meta: Partial<PlaylistMeta> = {
    rawHeaderAttrs: {},
  };
  const channels: Channel[] = [];
  const warnings: string[] = [];

  let pendingExtinf: {
    duration: string;
    attrs: Record<string, string>;
    title: string;
  } | null = null;
  let pendingGroup = '';
  let pendingDirectives: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      const headerAttrs = parseAttributes(line.slice('#EXTM3U'.length));
      meta.rawHeaderAttrs = headerAttrs;
      if (headerAttrs['x-tvg-url']) meta.epgUrl = headerAttrs['x-tvg-url'];
      else if (headerAttrs['url-tvg']) meta.epgUrl = headerAttrs['url-tvg'];
      if (headerAttrs['tvg-shift']) meta.epgShift = headerAttrs['tvg-shift'];
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      const body = line.slice('#EXTINF:'.length).trim();
      const { head, title } = extractDisplayName(body);
      const durationMatch = head.match(/^(-?\d+(?:\.\d+)?)/);
      const duration = durationMatch ? durationMatch[1] : '-1';
      const attrSource = durationMatch ? head.slice(durationMatch[0].length) : head;
      const attrs = parseAttributes(attrSource);
      pendingExtinf = { duration, attrs, title };
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      pendingGroup = line.slice('#EXTGRP:'.length).trim();
      continue;
    }

    if (
      line.startsWith('#EXTVLCOPT:') ||
      line.startsWith('#KODIPROP:') ||
      line.startsWith('#EXTHTTP:')
    ) {
      pendingDirectives.push(line);
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Treat as stream URL
    if (!isSafeDisplayUrl(line)) {
      warnings.push(`Línea ${i + 1}: URL omitida por esquema no seguro.`);
      pendingExtinf = null;
      pendingGroup = '';
      pendingDirectives = [];
      continue;
    }

    const attrs = pendingExtinf?.attrs ?? {};
    const knownKeys = new Set([
      'tvg-id',
      'tvg-name',
      'tvg-logo',
      'group-title',
      'tvg-language',
      'tvg-country',
      'tvg-chno',
      'catchup',
      'catchup-days',
      'catchup-source',
    ]);
    const extraAttrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (!knownKeys.has(k)) {
        extraAttrs[k] = v;
      }
    }

    const inferredName =
      pendingExtinf?.title ||
      attrs['tvg-name'] ||
      inferNameFromUrl(line);

    const channel: Channel = {
      id: createChannelId(),
      name: inferredName,
      url: line,
      group: attrs['group-title'] || pendingGroup || 'General',
      tvgId: attrs['tvg-id'] || '',
      tvgName: attrs['tvg-name'] || inferredName,
      tvgLogo: attrs['tvg-logo'] || '',
      language: attrs['tvg-language'] || '',
      country: attrs['tvg-country'] || '',
      chno: attrs['tvg-chno'] || '',
      catchup: attrs['catchup'] || '',
      catchupDays: attrs['catchup-days'] || '',
      catchupSource: attrs['catchup-source'] || '',
      extraDirectives: pendingDirectives,
      extraAttrs,
      duration: pendingExtinf?.duration ?? '-1',
      enabled: true,
    };

    channels.push(channel);
    pendingExtinf = null;
    pendingGroup = '';
    pendingDirectives = [];
  }

  return { meta, channels, warnings };
}

function inferNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (!segment) return parsed.hostname;
    return decodeURIComponent(segment).replace(/\.(m3u8?|ts|mp4)$/i, '').replace(/[_-]+/g, ' ');
  } catch {
    return 'Canal sin nombre';
  }
}

export function extractGroupOrder(channels: Channel[], existingOrder: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const g of existingOrder) {
    if (g && !seen.has(g)) {
      seen.add(g);
      result.push(g);
    }
  }

  for (const ch of channels) {
    const g = ch.group || 'General';
    if (!seen.has(g)) {
      seen.add(g);
      result.push(g);
    }
  }

  // Keep only groups that have at least one channel (unless user just created an empty one manually in GroupsView)
  return result.filter((g) => channels.some((ch) => (ch.group || 'General') === g));
}

function escapeAttr(value: string): string {
  return value.replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
}

export interface StringifyM3UOptions {
  extended?: boolean;
  includeEpgHeader?: boolean;
  includeDirectives?: boolean;
  includeExtGrp?: boolean;
  includeChno?: boolean;
  includeCatchup?: boolean;
}

export function stringifyM3U(
  channels: Channel[],
  meta: PlaylistMeta,
  options: StringifyM3UOptions = {}
): string {
  const {
    extended = true,
    includeEpgHeader = true,
    includeDirectives = true,
    includeExtGrp = false,
    includeChno = true,
    includeCatchup = true,
  } = options;

  const headerParts: string[] = ['#EXTM3U'];
  if (includeEpgHeader && meta.epgUrl?.trim()) {
    headerParts.push(`x-tvg-url="${escapeAttr(meta.epgUrl)}"`);
    headerParts.push(`url-tvg="${escapeAttr(meta.epgUrl)}"`);
  }
  if (meta.epgShift?.trim()) {
    headerParts.push(`tvg-shift="${escapeAttr(meta.epgShift)}"`);
  }

  const lines: string[] = [headerParts.join(' ')];

  for (const ch of channels) {
    if (!extended) {
      lines.push(`#EXTINF:${ch.duration || '-1'},${ch.name}`);
      lines.push(ch.url);
      continue;
    }

    const attrList: string[] = [];
    if (ch.tvgId) attrList.push(`tvg-id="${escapeAttr(ch.tvgId)}"`);
    if (ch.tvgName || ch.name) attrList.push(`tvg-name="${escapeAttr(ch.tvgName || ch.name)}"`);
    if (includeChno && ch.chno) attrList.push(`tvg-chno="${escapeAttr(ch.chno)}"`);
    if (ch.tvgLogo) attrList.push(`tvg-logo="${escapeAttr(ch.tvgLogo)}"`);
    if (ch.language) attrList.push(`tvg-language="${escapeAttr(ch.language)}"`);
    if (ch.country) attrList.push(`tvg-country="${escapeAttr(ch.country)}"`);
    if (includeCatchup && ch.catchup) attrList.push(`catchup="${escapeAttr(ch.catchup)}"`);
    if (includeCatchup && ch.catchupDays) attrList.push(`catchup-days="${escapeAttr(ch.catchupDays)}"`);
    if (includeCatchup && ch.catchupSource) attrList.push(`catchup-source="${escapeAttr(ch.catchupSource)}"`);
    if (ch.group) attrList.push(`group-title="${escapeAttr(ch.group)}"`);

    for (const [k, v] of Object.entries(ch.extraAttrs ?? {})) {
      if (v) attrList.push(`${k}="${escapeAttr(v)}"`);
    }

    const attrString = attrList.length > 0 ? ` ${attrList.join(' ')}` : '';
    lines.push(`#EXTINF:${ch.duration || '-1'}${attrString},${ch.name}`);
    if (includeExtGrp && ch.group) {
      lines.push(`#EXTGRP:${ch.group}`);
    }
    if (includeDirectives && ch.extraDirectives?.length) {
      for (const dir of ch.extraDirectives) {
        lines.push(dir);
      }
    }
    lines.push(ch.url);
  }

  return lines.join('\n') + '\n';
}

/**
 * Try importing JSON exported by IPTV-Tools or common IPTV JSON arrays.
 */
export function parseJsonPlaylist(content: string): ParseM3UResult {
  const parsed = JSON.parse(content);
  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.channels)
      ? parsed.channels
      : [];

  const meta: Partial<PlaylistMeta> = {
    name: typeof parsed?.playlist?.name === 'string' ? parsed.playlist.name : undefined,
    epgUrl:
      typeof parsed?.playlist?.epgUrl === 'string'
        ? parsed.playlist.epgUrl
        : typeof parsed?.epgUrl === 'string'
          ? parsed.epgUrl
          : undefined,
    rawHeaderAttrs: {},
  };

  const channels: Channel[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const url = String(item.url ?? item.stream_url ?? item.streamUrl ?? '').trim();
    if (!url || !isSafeDisplayUrl(url)) continue;

    channels.push({
      id: createChannelId(),
      name: String(item.name ?? item.title ?? inferNameFromUrl(url)).trim(),
      url,
      group: String(item.group ?? item.category ?? item.groupTitle ?? 'General').trim() || 'General',
      tvgId: String(item.tvgId ?? item.tvg_id ?? item.epgId ?? '').trim(),
      tvgName: String(item.tvgName ?? item.tvg_name ?? item.name ?? '').trim(),
      tvgLogo: String(item.tvgLogo ?? item.tvg_logo ?? item.logo ?? '').trim(),
      language: String(item.language ?? item.tvg_language ?? '').trim(),
      country: String(item.country ?? item.tvg_country ?? '').trim(),
      chno: String(item.chno ?? item.number ?? '').trim(),
      catchup: String(item.catchup ?? '').trim(),
      catchupDays: String(item.catchupDays ?? item.catchup_days ?? '').trim(),
      catchupSource: String(item.catchupSource ?? item.catchup_source ?? '').trim(),
      extraDirectives: Array.isArray(item.extraDirectives)
        ? item.extraDirectives.filter((d: unknown) => typeof d === 'string')
        : [],
      extraAttrs: {},
      duration: String(item.duration ?? '-1'),
      enabled: item.enabled !== false,
    });
  }

  return { meta, channels, warnings: [] };
}
