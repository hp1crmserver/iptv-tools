import type { Channel, DuplicateGroup, DuplicateMode } from '../types/m3u';
import { diceCoefficient } from './epgParser';
import { createChannelId } from './m3uParser';

export function normalizeUrlForComparison(raw: string): string {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '');
    return `${host}${pathname}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, '').replace(/^https?:\/\//, '');
  }
}

export function normalizeNameForComparison(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(4k|uhd|fhd|hd|sd|hevc|h264|h265|raw|backup|alt|esp|es|lat|la|tv|plus|\+)\b/g, ' ')
    .replace(/[\[\]()|•·:\-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findDuplicates(
  channels: Channel[],
  mode: DuplicateMode,
  similarityThreshold = 0.82
): DuplicateGroup[] {
  if (mode === 'exact_url') {
    const map = new Map<string, Channel[]>();
    for (const ch of channels) {
      const key = ch.url.trim();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ch);
    }
    return Array.from(map.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({
        key,
        label: list[0].name,
        reason: `Misma URL exacta (${list.length} canales)`,
        channels: list,
      }));
  }

  if (mode === 'normalized_url') {
    const map = new Map<string, Channel[]>();
    for (const ch of channels) {
      const key = normalizeUrlForComparison(ch.url);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ch);
    }
    return Array.from(map.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({
        key,
        label: list[0].name,
        reason: `Misma ruta base (${list.length} variantes)`,
        channels: list,
      }));
  }

  if (mode === 'same_tvg_id') {
    const map = new Map<string, Channel[]>();
    for (const ch of channels) {
      const key = ch.tvgId.trim().toLowerCase();
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ch);
    }
    return Array.from(map.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({
        key,
        label: key,
        reason: `Mismo tvg-id (${list.length} canales)`,
        channels: list,
      }));
  }

  // similar_name clustering
  const visited = new Set<string>();
  const groups: DuplicateGroup[] = [];
  const normed = channels.map((ch) => ({
    ch,
    norm: normalizeNameForComparison(ch.name) || ch.name.toLowerCase(),
  }));

  for (let i = 0; i < normed.length; i++) {
    const a = normed[i];
    if (visited.has(a.ch.id) || !a.norm) continue;
    const cluster: Channel[] = [a.ch];

    for (let j = i + 1; j < normed.length; j++) {
      const b = normed[j];
      if (visited.has(b.ch.id) || !b.norm) continue;
      if (a.norm === b.norm || diceCoefficient(a.norm, b.norm) >= similarityThreshold) {
        cluster.push(b.ch);
        visited.add(b.ch.id);
      }
    }

    if (cluster.length > 1) {
      visited.add(a.ch.id);
      groups.push({
        key: `sim_${a.ch.id}`,
        label: a.ch.name,
        reason: `Nombre similar (${cluster.length} coincidencias)`,
        channels: cluster,
      });
    }
  }

  return groups;
}

export function pickBestChannel(
  group: Channel[],
  strategy: 'fastest' | 'most_metadata' | 'first'
): Channel {
  if (strategy === 'first') return group[0];

  if (strategy === 'fastest') {
    return [...group].sort((a, b) => {
      const statusRank = (c: Channel) =>
        c.checkResult?.status === 'online' ? 3 : c.checkResult?.status === 'slow' ? 2 : c.checkResult ? 0 : 1;
      const rankDiff = statusRank(b) - statusRank(a);
      if (rankDiff !== 0) return rankDiff;

      const speedA = a.speedResult?.speedMbps ?? 0;
      const speedB = b.speedResult?.speedMbps ?? 0;
      if (speedB !== speedA) return speedB - speedA;

      const latA = a.checkResult?.latencyMs ?? Number.MAX_SAFE_INTEGER;
      const latB = b.checkResult?.latencyMs ?? Number.MAX_SAFE_INTEGER;
      return latA - latB;
    })[0];
  }

  // most_metadata
  return [...group].sort((a, b) => {
    const score = (c: Channel) =>
      (c.tvgId ? 3 : 0) +
      (c.tvgLogo ? 2 : 0) +
      (c.group && c.group !== 'General' ? 2 : 0) +
      (c.language ? 1 : 0) +
      (c.country ? 1 : 0) +
      (c.chno ? 1 : 0) +
      (c.catchup ? 1 : 0) +
      (c.checkResult?.status === 'online' ? 2 : 0);
    return score(b) - score(a);
  })[0];
}

export function cleanChannelName(raw: string): string {
  return raw
    .replace(/^\s*(ES|ESP|LAT|LA|MX|AR|CO|CL|PE|US|UK|FR|DE|IT|PT|BR)\s*[|:\-_/]\s*/i, '')
    .replace(/^\s*\[[^\]]{1,6}\]\s*/, '')
    .replace(/\b(fhd|full\s*hd|1080p?)\b/gi, 'FHD')
    .replace(/\b(uhd|4k|2160p?)\b/gi, '4K')
    .replace(/\b(hd|720p?)\b/gi, 'HD')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function detectQualityTag(channel: Channel): string {
  const text = `${channel.name} ${channel.checkResult?.variants?.[0]?.resolution ?? ''} ${channel.speedResult?.resolution ?? ''}`;
  if (/3840x2160|\b(4k|uhd|2160p?)\b/i.test(text)) return '4K';
  if (/1920x1080|\b(fhd|full\s*hd|1080p?)\b/i.test(text)) return 'FHD';
  if (/1280x720|\b(hd|720p?)\b/i.test(text)) return 'HD';
  if (/\b(sd|480p?|576p?)\b/i.test(text)) return 'SD';
  return '';
}

const CATEGORY_RULES: Array<{ group: string; pattern: RegExp }> = [
  { group: 'Deportes', pattern: /\b(sport|deport|futbol|fútbol|liga|espn|fox\s*sports|dazn|tenis|nba|f1|golf|box)\b/i },
  { group: 'Cine y Series', pattern: /\b(cine|movie|pelicula|película|film|hbo|starz|tnt|series|axn|warner|cinema|showtime|syfy)\b/i },
  { group: 'Noticias', pattern: /\b(news|noticia|cnn|bbc|rtve|24h|info|euronews|dw|france\s*24|telesur|milenio|cnbc)\b/i },
  { group: 'Documentales', pattern: /\b(docu|discovery|nat\s*geo|national\s*geographic|history|historia|animal|science|odisea|viajar)\b/i },
  { group: 'Infantil', pattern: /\b(kids|infant|cartoon|disney|nick|boomerang|clan|baby|junior|dibujo|anim)\b/i },
  { group: 'Música', pattern: /\b(music|música|mtv|vh1|radio|concert|rock|jazz|pop|hit)\b/i },
  { group: 'Tecnología y Pruebas', pattern: /\b(test|bipbop|mux|akamai|blender|sintel|bunny|steel|demo|stream|hls)\b/i },
];

export function autoCategorizeGroup(name: string): string | null {
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(name)) return rule.group;
  }
  return null;
}

/**
 * Curated public open-source & test HLS streams so users can immediately test
 * the editor, link verifier, real streaming speed tester, duplicate finder, and exporters.
 */
export function buildStarterPlaylist(): Channel[] {
  const entries: Array<Partial<Channel> & { name: string; url: string; group: string }> = [
    {
      name: 'Mux Big Buck Bunny FHD',
      group: 'Cine y Series',
      url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      tvgId: 'bigbuckbunny.demo',
      language: 'en',
      country: 'US',
      chno: '1',
      catchup: 'default',
      catchupDays: '3',
    },
    {
      name: 'Apple Bipbop Avanzado HD',
      group: 'Tecnología y Pruebas',
      url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
      tvgId: 'bipbop.adv',
      language: 'en',
      country: 'US',
      chno: '2',
    },
    {
      name: 'Sintel Open Movie FHD',
      group: 'Cine y Series',
      url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
      tvgId: 'sintel.open',
      language: 'en',
      country: 'NL',
      chno: '3',
    },
    {
      name: 'Tears of Steel 4K Demo',
      group: 'Cine y Series',
      url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
      tvgId: 'tears.steel',
      language: 'en',
      country: 'NL',
      chno: '4',
    },
    {
      name: 'Apple Bipbop Básico SD',
      group: 'Tecnología y Pruebas',
      url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8',
      tvgId: 'bipbop.basic',
      language: 'en',
      country: 'US',
      chno: '5',
    },
    {
      name: 'Mux Big Buck Bunny HD (Duplicado)',
      group: 'General',
      url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      tvgId: '',
      language: 'en',
      country: 'US',
      chno: '6',
    },
    {
      name: 'ES | Enlace Caído de Prueba',
      group: 'Noticias',
      url: 'https://invalid.example.invalid/live/noticias24.m3u8',
      tvgId: 'noticias24.es',
      language: 'es',
      country: 'ES',
      chno: '7',
    },
    {
      name: 'Canal Deportes Demo FHD',
      group: 'Deportes',
      url: 'https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8',
      tvgId: 'deportes.demo',
      language: 'es',
      country: 'ES',
      chno: '8',
    },
    {
      name: 'Radio Pública Stream Test',
      group: 'Música',
      url: 'https://test-streams.mux.dev/pts_shift/master.m3u8',
      tvgId: 'radio.publica',
      language: 'es',
      country: 'MX',
      chno: '9',
    },
    {
      name: 'Sintel Respaldo (Alt)',
      group: 'Cine y Series',
      url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8?backup=1',
      tvgId: 'sintel.open',
      language: 'en',
      country: 'NL',
      chno: '10',
    },
  ];

  return entries.map((e) => ({
    id: createChannelId(),
    name: e.name,
    url: e.url,
    group: e.group,
    tvgId: e.tvgId ?? '',
    tvgName: e.name,
    tvgLogo: e.tvgLogo ?? '',
    language: e.language ?? '',
    country: e.country ?? '',
    chno: e.chno ?? '',
    catchup: e.catchup ?? '',
    catchupDays: e.catchupDays ?? '',
    catchupSource: '',
    extraDirectives: [],
    extraAttrs: {},
    duration: '-1',
    enabled: true,
  }));
}
