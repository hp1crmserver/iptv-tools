import type { Channel, EpgChannelInfo, EpgData, EpgProgram } from '../types/m3u';

/**
 * Convert XMLTV date format (e.g. "20261222140000 +0000") to ISO string.
 */
function parseXmltvDate(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4}|Z)?/);
  if (!m) {
    const fallback = Date.parse(trimmed);
    return Number.isNaN(fallback) ? new Date().toISOString() : new Date(fallback).toISOString();
  }
  const [, y, mo, d, h, mi, s, tz] = m;
  let offset = 'Z';
  if (tz && tz !== 'Z') {
    offset = `${tz.slice(0, 3)}:${tz.slice(3, 5)}`;
  }
  const isoCandidate = `${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`;
  const parsed = Date.parse(isoCandidate);
  return Number.isNaN(parsed) ? new Date().toISOString() : new Date(parsed).toISOString();
}

export function formatXmltvDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '20260101000000 +0000';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())} +0000`;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function parseXmltv(xmlText: string, sourceUrl?: string): EpgData {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('El archivo XMLTV no tiene un formato XML válido.');
  }

  const channelNodes = Array.from(doc.querySelectorAll('tv > channel'));
  const channels: EpgChannelInfo[] = channelNodes.map((node) => {
    const id = node.getAttribute('id') || '';
    const displayNames = Array.from(node.querySelectorAll('display-name'))
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean);
    const icon = node.querySelector('icon')?.getAttribute('src') || undefined;
    return { id, displayNames, icon };
  });

  const programmeNodes = Array.from(doc.querySelectorAll('tv > programme'));
  // Cap in-memory programs for browser responsiveness while keeping plenty of schedule data
  const programs: EpgProgram[] = programmeNodes.slice(0, 12000).map((node) => ({
    channelId: node.getAttribute('channel') || '',
    start: parseXmltvDate(node.getAttribute('start') || ''),
    stop: parseXmltvDate(node.getAttribute('stop') || ''),
    title: (node.querySelector('title')?.textContent || 'Sin título').trim(),
    desc: (node.querySelector('desc')?.textContent || '').trim() || undefined,
    category: (node.querySelector('category')?.textContent || '').trim() || undefined,
  }));

  return {
    sourceUrl,
    importedAt: new Date().toISOString(),
    channels,
    programs,
  };
}

export function getNowAndNext(
  epg: EpgData | null,
  tvgId: string,
  nowMs = Date.now()
): { now?: EpgProgram; next?: EpgProgram } {
  if (!epg || !tvgId) return {};
  const list = epg.programs
    .filter((p) => p.channelId.toLowerCase() === tvgId.toLowerCase())
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  let now: EpgProgram | undefined;
  let next: EpgProgram | undefined;

  for (const p of list) {
    const s = Date.parse(p.start);
    const e = Date.parse(p.stop);
    if (s <= nowMs && nowMs < e) {
      now = p;
    } else if (s >= nowMs && !next) {
      next = p;
      break;
    }
  }

  return { now, next };
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(hd|fhd|uhd|4k|sd|hevc|h264|h265|raw|es|lat|sp|tv|channel|canal)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export interface EpgMatchSuggestion {
  channelId: string;
  channelName: string;
  currentTvgId: string;
  suggestedTvgId: string;
  suggestedDisplayName: string;
  confidence: number; // 0..100
}

export function computeEpgMatches(channels: Channel[], epg: EpgData): EpgMatchSuggestion[] {
  const suggestions: EpgMatchSuggestion[] = [];
  if (!epg.channels.length) return suggestions;

  const index = epg.channels.map((ec) => ({
    ec,
    normId: normalizeForMatch(ec.id),
    normNames: ec.displayNames.map(normalizeForMatch).filter(Boolean),
  }));

  for (const ch of channels) {
    if (ch.tvgId && epg.channels.some((ec) => ec.id.toLowerCase() === ch.tvgId.toLowerCase())) {
      continue;
    }
    const target = normalizeForMatch(ch.tvgName || ch.name);
    if (!target) continue;

    let bestScore = 0;
    let best: EpgChannelInfo | null = null;

    for (const entry of index) {
      const candidates = [entry.normId, ...entry.normNames].filter(Boolean);
      for (const c of candidates) {
        if (c === target) {
          bestScore = 100;
          best = entry.ec;
          break;
        }
        if (c.includes(target) || target.includes(c)) {
          const score = Math.round((Math.min(c.length, target.length) / Math.max(c.length, target.length)) * 90);
          if (score > bestScore) {
            bestScore = score;
            best = entry.ec;
          }
        } else {
          const dice = diceCoefficient(target, c);
          const score = Math.round(dice * 85);
          if (score > bestScore) {
            bestScore = score;
            best = entry.ec;
          }
        }
      }
      if (bestScore === 100) break;
    }

    if (best && bestScore >= 60) {
      suggestions.push({
        channelId: ch.id,
        channelName: ch.name,
        currentTvgId: ch.tvgId,
        suggestedTvgId: best.id,
        suggestedDisplayName: best.displayNames[0] || best.id,
        confidence: bestScore,
      });
    }
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence);
}

export function diceCoefficient(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      matches += 1;
    }
  }

  return (2 * matches) / (a.length + b.length - 2);
}

/**
 * Generate a standards-compliant XMLTV file for Smart TVs & mobile players.
 * If an EPG is loaded, includes real matching programs; otherwise generates
 * valid XMLTV channel stubs (with optional placeholder guide slots).
 */
export function generateXmltv(
  channels: Channel[],
  epg: EpgData | null,
  includeEmptyStubs = true
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE tv SYSTEM "xmltv.dtd">',
    '<tv generator-info-name="IPTV-Tools v1.0">',
  ];

  const validChannels = channels.filter((c) => c.enabled);
  const idSet = new Set<string>();

  for (const ch of validChannels) {
    const xmlId = (ch.tvgId || slugifyChannelId(ch.name)).trim();
    if (!xmlId || idSet.has(xmlId)) continue;
    idSet.add(xmlId);

    lines.push(`  <channel id="${escapeXml(xmlId)}">`);
    lines.push(`    <display-name>${escapeXml(ch.name)}</display-name>`);
    if (ch.tvgName && ch.tvgName !== ch.name) {
      lines.push(`    <display-name>${escapeXml(ch.tvgName)}</display-name>`);
    }
    if (ch.tvgLogo) {
      lines.push(`    <icon src="${escapeXml(ch.tvgLogo)}" />`);
    }
    lines.push('  </channel>');
  }

  if (epg && epg.programs.length > 0) {
    for (const p of epg.programs) {
      if (!idSet.has(p.channelId)) continue;
      lines.push(
        `  <programme start="${formatXmltvDate(p.start)}" stop="${formatXmltvDate(p.stop)}" channel="${escapeXml(p.channelId)}">`
      );
      lines.push(`    <title lang="es">${escapeXml(p.title)}</title>`);
      if (p.desc) lines.push(`    <desc lang="es">${escapeXml(p.desc)}</desc>`);
      if (p.category) lines.push(`    <category lang="es">${escapeXml(p.category)}</category>`);
      lines.push('  </programme>');
    }
  } else if (includeEmptyStubs) {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    const stop = new Date(start.getTime() + 60 * 60 * 1000);
    for (const ch of validChannels) {
      const xmlId = (ch.tvgId || slugifyChannelId(ch.name)).trim();
      if (!xmlId) continue;
      lines.push(
        `  <programme start="${formatXmltvDate(start.toISOString())}" stop="${formatXmltvDate(stop.toISOString())}" channel="${escapeXml(xmlId)}">`
      );
      lines.push(`    <title lang="es">${escapeXml(ch.name)} — Emisión en directo</title>`);
      if (ch.group) lines.push(`    <category lang="es">${escapeXml(ch.group)}</category>`);
      lines.push('  </programme>');
    }
  }

  lines.push('</tv>');
  return lines.join('\n') + '\n';
}

export function slugifyChannelId(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '') || 'canal';
}
