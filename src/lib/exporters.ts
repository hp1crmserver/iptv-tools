import type { Channel, EpgData, ExportFormat, PlaylistMeta, SmartTvPreset } from '../types/m3u';
import { stringifyM3U } from './m3uParser';
import { escapeXml, generateXmltv } from './epgParser';

export interface ExportOptions {
  format: ExportFormat;
  preset: SmartTvPreset;
  onlyEnabled: boolean;
  onlyOnline: boolean;
  includeEpgHeader: boolean;
  includeDirectives: boolean;
  includeDiagnostics: boolean;
  sortByGroup: boolean;
}

export interface FormatMeta {
  id: ExportFormat;
  label: string;
  extension: string;
  mimeType: string;
  description: string;
}

export const EXPORT_FORMATS: FormatMeta[] = [
  {
    id: 'm3u_plus',
    label: 'M3U Plus',
    extension: 'm3u',
    mimeType: 'audio/x-mpegurl;charset=utf-8',
    description: 'Estándar extendido con grupos, logotipos y EPG para TiviMate, Smarters y Televizo.',
  },
  {
    id: 'm3u8',
    label: 'M3U8 (UTF-8)',
    extension: 'm3u8',
    mimeType: 'application/vnd.apple.mpegurl;charset=utf-8',
    description: 'Formato UTF-8 compatible con VLC, Kodi, Apple TV y navegadores.',
  },
  {
    id: 'json',
    label: 'JSON',
    extension: 'json',
    mimeType: 'application/json;charset=utf-8',
    description: 'Estructura completa con grupos, metadatos, EPG y diagnóstico de enlaces para apps.',
  },
  {
    id: 'xmltv',
    label: 'XMLTV (EPG)',
    extension: 'xml',
    mimeType: 'application/xml;charset=utf-8',
    description: 'Guía electrónica de programación filtrada para los canales activos de tu lista.',
  },
  {
    id: 'm3u_simple',
    label: 'M3U Simple',
    extension: 'm3u',
    mimeType: 'audio/x-mpegurl;charset=utf-8',
    description: 'Versión ligera sin atributos adicionales para Smart TVs antiguos.',
  },
  {
    id: 'csv',
    label: 'CSV (Excel)',
    extension: 'csv',
    mimeType: 'text/csv;charset=utf-8',
    description: 'Hoja de cálculo con todos los atributos, estado HTTP, latencia y velocidad.',
  },
  {
    id: 'xspf',
    label: 'XSPF (VLC)',
    extension: 'xspf',
    mimeType: 'application/xspf+xml;charset=utf-8',
    description: 'Lista XML nativa para VLC Media Player en escritorio y móvil.',
  },
  {
    id: 'enigma2',
    label: 'Enigma2 Bouquet',
    extension: 'tv',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Formato userbouquet para decodificadores Enigma2 y OpenPLi.',
  },
  {
    id: 'txt',
    label: 'TXT (URLs)',
    extension: 'txt',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Lista plana de nombre y enlace para copias rápidas o pruebas externas.',
  },
];

function csvCell(value: string | number | boolean | undefined): string {
  const s = value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateExport(
  channels: Channel[],
  meta: PlaylistMeta,
  epg: EpgData | null,
  options: ExportOptions
): { content: string; filename: string; mimeType: string; channelCount: number } {
  const formatMeta = EXPORT_FORMATS.find((f) => f.id === options.format) ?? EXPORT_FORMATS[0];
  const slug =
    meta.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'lista-iptv-tools';

  let list = [...channels];
  if (options.onlyEnabled) {
    list = list.filter((c) => c.enabled);
  }
  if (options.onlyOnline) {
    list = list.filter((c) => c.checkResult?.status === 'online' || c.checkResult?.status === 'slow');
  }
  if (options.sortByGroup) {
    list.sort((a, b) => a.group.localeCompare(b.group, 'es') || a.name.localeCompare(b.name, 'es'));
  }

  let content = '';
  const includeExtGrp = options.preset === 'ssiptv' || options.preset === 'ott_navigator';
  const includeChno = options.preset !== 'ssiptv';

  switch (options.format) {
    case 'm3u_plus':
    case 'm3u8':
      content = stringifyM3U(list, meta, {
        extended: true,
        includeEpgHeader: options.includeEpgHeader,
        includeDirectives: options.includeDirectives && options.preset !== 'ssiptv',
        includeExtGrp,
        includeChno,
        includeCatchup: options.preset === 'tivimate' || options.preset === 'ott_navigator' || options.preset === 'universal',
      });
      break;

    case 'm3u_simple':
      content = stringifyM3U(list, meta, {
        extended: false,
        includeEpgHeader: false,
        includeDirectives: false,
      });
      break;

    case 'json': {
      const groupsMap = new Map<string, number>();
      for (const c of list) {
        groupsMap.set(c.group, (groupsMap.get(c.group) ?? 0) + 1);
      }
      const payload = {
        playlist: {
          name: meta.name,
          epgUrl: meta.epgUrl || null,
          epgShift: meta.epgShift || null,
          totalChannels: list.length,
          exportedAt: new Date().toISOString(),
          preset: options.preset,
        },
        groups: Array.from(groupsMap.entries()).map(([name, count]) => ({ name, count })),
        channels: list.map((c, idx) => ({
          order: idx + 1,
          name: c.name,
          group: c.group,
          url: c.url,
          tvgId: c.tvgId || null,
          tvgName: c.tvgName || c.name,
          tvgLogo: c.tvgLogo || null,
          chno: c.chno || null,
          language: c.language || null,
          country: c.country || null,
          catchup: c.catchup || null,
          catchupDays: c.catchupDays || null,
          enabled: c.enabled,
          ...(c.extraDirectives.length ? { extraDirectives: c.extraDirectives } : {}),
          ...(options.includeDiagnostics && (c.checkResult || c.speedResult)
            ? {
                diagnostics: {
                  status: c.checkResult?.status ?? 'unchecked',
                  httpStatus: c.checkResult?.httpStatus ?? null,
                  latencyMs: c.checkResult?.latencyMs ?? null,
                  isHls: c.checkResult?.isHls ?? null,
                  speedMbps: c.speedResult?.speedMbps ?? null,
                  qualityRating: c.speedResult?.qualityRating ?? null,
                },
              }
            : {}),
        })),
      };
      content = JSON.stringify(payload, null, 2);
      break;
    }

    case 'xmltv':
      content = generateXmltv(list, epg, true);
      break;

    case 'csv': {
      const headers = [
        'Orden',
        'Nombre',
        'Grupo',
        'URL',
        'tvg-id',
        'tvg-name',
        'tvg-logo',
        'Numero',
        'Idioma',
        'Pais',
        'Activo',
        'Estado',
        'HTTP',
        'Latencia (ms)',
        'Velocidad (Mbps)',
      ];
      const rows = list.map((c, idx) =>
        [
          idx + 1,
          c.name,
          c.group,
          c.url,
          c.tvgId,
          c.tvgName,
          c.tvgLogo,
          c.chno,
          c.language,
          c.country,
          c.enabled ? 'Si' : 'No',
          c.checkResult?.status ?? 'sin verificar',
          c.checkResult?.httpStatus ?? '',
          c.checkResult?.latencyMs ?? '',
          c.speedResult?.speedMbps ?? '',
        ]
          .map(csvCell)
          .join(',')
      );
      content = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
      break;
    }

    case 'xspf': {
      const lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<playlist xmlns="http://xspf.org/ns/0/" version="1">',
        `  <title>${escapeXml(meta.name)}</title>`,
        '  <trackList>',
      ];
      for (const c of list) {
        lines.push('    <track>');
        lines.push(`      <location>${escapeXml(c.url)}</location>`);
        lines.push(`      <title>${escapeXml(c.name)}</title>`);
        if (c.group) lines.push(`      <album>${escapeXml(c.group)}</album>`);
        if (c.tvgLogo) lines.push(`      <image>${escapeXml(c.tvgLogo)}</image>`);
        lines.push('    </track>');
      }
      lines.push('  </trackList>', '</playlist>');
      content = lines.join('\n') + '\n';
      break;
    }

    case 'enigma2': {
      const lines = [`#NAME ${meta.name}`];
      list.forEach((c, idx) => {
        const sid = (idx + 1).toString(16).toUpperCase().padStart(4, '0');
        const encodedUrl = c.url.replace(/:/g, '%3a');
        lines.push(`#SERVICE 4097:0:1:${sid}:0:0:0:0:0:0:${encodedUrl}:${c.name}`);
        lines.push(`#DESCRIPTION ${c.name}`);
      });
      content = lines.join('\n') + '\n';
      break;
    }

    case 'txt': {
      content = list.map((c) => `${c.name} | ${c.group}\n${c.url}`).join('\n\n') + '\n';
      break;
    }
  }

  return {
    content,
    filename: `${slug}.${formatMeta.extension}`,
    mimeType: formatMeta.mimeType,
    channelCount: list.length,
  };
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
