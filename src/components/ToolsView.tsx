import { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  Replace,
  ShieldCheck,
  Wand2,
  Code2,
  ImageOff,
  RefreshCw,
  Globe,
  Link2,
  ListPlus,
  Layers,
  Scissors,
  Trash2,
  Download,
  Merge,
  Image as ImageIcon,
} from 'lucide-react';
import type { Channel, PlaylistMeta } from '../types/m3u';
import { createChannelId, parseM3U, stringifyM3U } from '../lib/m3uParser';
import { cleanChannelName } from '../lib/optimizer';
import { slugifyChannelId } from '../lib/epgParser';
import { triggerFileDownload } from '../lib/exporters';

interface ToolsViewProps {
  channels: Channel[];
  groups: string[];
  meta: PlaylistMeta;
  onReplaceAllChannels: (next: Channel[], label: string) => void;
  onOpenImport: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

const COUNTRY_PREFIX_REGEX =
  /^\s*(?:\[\s*(ES|ESP|MX|AR|CO|CL|PE|UY|VE|EC|US|UK|GB|FR|DE|IT|PT|BR|LAT|LA|INT)\s*\]|(ES|ESP|MX|AR|CO|CL|PE|UY|VE|EC|US|UK|GB|FR|DE|IT|PT|BR|LAT|LA)\s*[|:\-_/])\s*/i;

export function ToolsView({
  channels,
  groups,
  meta,
  onReplaceAllChannels,
  onOpenImport,
  onNotify,
}: ToolsViewProps) {
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceTarget, setReplaceTarget] = useState<'url' | 'name' | 'group' | 'tvgId'>('url');
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [logoTemplate, setLogoTemplate] = useState('https://cdn.ejemplo.com/logos/{slug}.png');
  const [logoOverwriteAll, setLogoOverwriteAll] = useState(false);
  const [bulkUrlsText, setBulkUrlsText] = useState('');
  const [bulkUrlsGroup, setBulkUrlsGroup] = useState('General');
  const [chunkSize, setChunkSize] = useState(500);
  const [rawText, setRawText] = useState(() => stringifyM3U(channels, meta));
  const [rawSyncedCount, setRawSyncedCount] = useState(channels.length);

  const httpCount = useMemo(
    () => channels.filter((c) => /^http:\/\//i.test(c.url)).length,
    [channels]
  );

  const queryParamCount = useMemo(
    () => channels.filter((c) => c.url.includes('?') || c.url.includes('#')).length,
    [channels]
  );

  const countryMatchCount = useMemo(
    () => channels.filter((c) => COUNTRY_PREFIX_REGEX.test(c.name)).length,
    [channels]
  );

  const missingLogoCount = useMemo(
    () => channels.filter((c) => !c.tvgLogo.trim()).length,
    [channels]
  );

  const normalizePreview = useMemo(() => {
    return channels
      .map((c) => ({ before: c.name, after: cleanChannelName(c.name) }))
      .filter((x) => x.before !== x.after);
  }, [channels]);

  const exactDuplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let dups = 0;
    for (const c of channels) {
      const key = c.url.trim();
      if (seen.has(key)) dups += 1;
      else seen.add(key);
    }
    return dups;
  }, [channels]);

  const domainStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of channels) {
      let host = 'desconocido';
      try {
        host = new URL(c.url).hostname.toLowerCase();
      } catch {
        host = 'url-inválida';
      }
      counts.set(host, (counts.get(host) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([host, count]) => ({ host, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [channels]);

  const handleNormalizeNames = () => {
    if (normalizePreview.length === 0) {
      onNotify('info', 'Todos los nombres ya están normalizados.');
      return;
    }
    const next = channels.map((c) => ({
      ...c,
      name: cleanChannelName(c.name) || c.name,
    }));
    onReplaceAllChannels(next, `Se normalizaron ${normalizePreview.length} nombres.`);
  };

  const handleUpgradeHttps = () => {
    if (httpCount === 0) {
      onNotify('info', 'Todos los enlaces ya utilizan HTTPS.');
      return;
    }
    const next = channels.map((c) => ({
      ...c,
      url: c.url.replace(/^http:\/\//i, 'https://'),
      tvgLogo: c.tvgLogo ? c.tvgLogo.replace(/^http:\/\//i, 'https://') : '',
    }));
    onReplaceAllChannels(next, `Se actualizaron ${httpCount} enlaces de HTTP a HTTPS.`);
  };

  const handleStripQueryParams = () => {
    if (queryParamCount === 0) {
      onNotify('info', 'Ningún enlace contiene parámetros de consulta (? o #).');
      return;
    }
    const next = channels.map((c) => ({
      ...c,
      url: c.url.split('?')[0].split('#')[0].replace(/\/+$/, ''),
    }));
    onReplaceAllChannels(next, `Se limpiaron parámetros en ${queryParamCount} URLs.`);
  };

  const handleExtractCountryCodes = () => {
    if (countryMatchCount === 0) {
      onNotify('info', 'No se detectaron prefijos de país en los nombres.');
      return;
    }
    let updated = 0;
    const next = channels.map((c) => {
      const match = c.name.match(COUNTRY_PREFIX_REGEX);
      if (!match) return c;
      const rawCode = (match[1] || match[2] || '').toUpperCase();
      const normalizedCode = rawCode === 'ESP' ? 'ES' : rawCode;
      const cleaned = c.name.replace(COUNTRY_PREFIX_REGEX, '').trim();
      updated += 1;
      return {
        ...c,
        name: cleaned || c.name,
        country: c.country || normalizedCode,
      };
    });
    onReplaceAllChannels(next, `Se extrajo el código de país en ${updated} canales.`);
  };

  const handleSyncTvgNames = () => {
    const next = channels.map((c) => ({
      ...c,
      tvgName: c.name,
      tvgId: c.tvgId.trim() ? c.tvgId : slugifyChannelId(c.name),
    }));
    onReplaceAllChannels(next, 'tvg-name y tvg-id vacíos sincronizados con el nombre visible.');
  };

  const handleRemoveExactDuplicates = () => {
    if (exactDuplicateCount === 0) {
      onNotify('info', 'No hay URLs exactamente duplicadas.');
      return;
    }
    const seen = new Set<string>();
    const next = channels.filter((c) => {
      const key = c.url.trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    onReplaceAllChannels(next, `Se eliminaron ${exactDuplicateCount} duplicados exactos.`);
  };

  const handleCleanBrokenLogos = () => {
    const next = channels.map((c) => ({
      ...c,
      tvgLogo: c.tvgLogo && /^https?:\/\//i.test(c.tvgLogo.trim()) ? c.tvgLogo.trim() : '',
    }));
    onReplaceAllChannels(next, 'Se limpiaron las URLs de logotipos inválidas.');
  };

  const handleApplyLogoTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = logoTemplate.trim();
    if (!/^https?:\/\//i.test(tpl)) {
      onNotify('error', 'La plantilla debe comenzar con http:// o https://');
      return;
    }
    let changed = 0;
    const next = channels.map((c) => {
      if (!logoOverwriteAll && c.tvgLogo.trim()) return c;
      const slug = slugifyChannelId(c.name);
      const idVal = c.tvgId.trim() || slug;
      const generated = tpl
        .replace(/\{slug\}/g, encodeURIComponent(slug))
        .replace(/\{tvgId\}/g, encodeURIComponent(idVal))
        .replace(/\{name\}/g, encodeURIComponent(c.name));
      changed += 1;
      return { ...c, tvgLogo: generated };
    });
    if (changed === 0) {
      onNotify('info', 'Todos los canales ya tienen logotipo asignado.');
      return;
    }
    onReplaceAllChannels(next, `Se aplicó la plantilla de logotipos a ${changed} canales.`);
  };

  const handleBulkAddUrls = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkUrlsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const additions: Channel[] = [];
    let skipped = 0;

    for (const line of lines) {
      let name = '';
      let url = '';
      const commaIdx = line.lastIndexOf(',http');
      if (commaIdx !== -1) {
        name = line.slice(0, commaIdx).trim();
        url = line.slice(commaIdx + 1).trim();
      } else {
        url = line;
      }

      if (!/^https?:\/\//i.test(url)) {
        skipped += 1;
        continue;
      }

      if (!name) {
        try {
          const parsed = new URL(url);
          const last = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
          name = decodeURIComponent(last).replace(/\.(m3u8?|ts|mp4)$/i, '').replace(/[_-]+/g, ' ');
        } catch {
          name = `Canal ${channels.length + additions.length + 1}`;
        }
      }

      additions.push({
        id: createChannelId(),
        name,
        url,
        group: bulkUrlsGroup.trim() || 'General',
        tvgId: '',
        tvgName: name,
        tvgLogo: '',
        language: '',
        country: '',
        chno: String(channels.length + additions.length + 1),
        catchup: '',
        catchupDays: '',
        catchupSource: '',
        extraDirectives: [],
        extraAttrs: {},
        duration: '-1',
        enabled: true,
      });
    }

    if (additions.length === 0) {
      onNotify('error', 'No se encontraron enlaces http:// o https:// válidos.');
      return;
    }

    onReplaceAllChannels(
      [...channels, ...additions],
      `Se añadieron ${additions.length} canales${skipped ? ` (${skipped} omitidos)` : ''}.`
    );
    setBulkUrlsText('');
  };

  const handleDeleteDomain = (host: string) => {
    const toKeep = channels.filter((c) => {
      try {
        return new URL(c.url).hostname.toLowerCase() !== host;
      } catch {
        return host !== 'url-inválida';
      }
    });
    const removed = channels.length - toKeep.length;
    if (removed === 0) return;
    onReplaceAllChannels(toKeep, `Se eliminaron ${removed} canales de ${host}.`);
  };

  const handleDownloadChunks = () => {
    const enabledList = channels.filter((c) => c.enabled);
    if (enabledList.length === 0) {
      onNotify('info', 'No hay canales activos para dividir.');
      return;
    }
    const size = Math.max(10, chunkSize);
    const totalParts = Math.ceil(enabledList.length / size);
    const baseName =
      meta.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'iptv-tools';

    for (let i = 0; i < totalParts; i++) {
      const slice = enabledList.slice(i * size, (i + 1) * size);
      const content = stringifyM3U(slice, meta, { extended: true, includeEpgHeader: true });
      triggerFileDownload(
        content,
        `${baseName}-parte-${i + 1}-de-${totalParts}.m3u`,
        'audio/x-mpegurl;charset=utf-8'
      );
    }
    onNotify('success', `Se generaron ${totalParts} archivo(s) de hasta ${size} canales.`);
  };

  const handleDownloadSingleGroup = (groupName: string) => {
    const subset = channels.filter((c) => c.enabled && c.group === groupName);
    if (subset.length === 0) return;
    const slug =
      groupName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-') || 'grupo';
    const content = stringifyM3U(subset, meta, { extended: true, includeEpgHeader: true });
    triggerFileDownload(content, `${slug}.m3u`, 'audio/x-mpegurl;charset=utf-8');
    onNotify('success', `Grupo «${groupName}» exportado (${subset.length} canales).`);
  };

  const handleSortGlobal = (mode: 'group_name' | 'name_asc' | 'name_desc' | 'speed_desc') => {
    const next = [...channels];
    if (mode === 'group_name') {
      next.sort((a, b) => a.group.localeCompare(b.group, 'es') || a.name.localeCompare(b.name, 'es'));
    } else if (mode === 'name_asc') {
      next.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } else if (mode === 'name_desc') {
      next.sort((a, b) => b.name.localeCompare(a.name, 'es'));
    } else {
      next.sort((a, b) => (b.speedResult?.speedMbps ?? -1) - (a.speedResult?.speedMbps ?? -1));
    }
    onReplaceAllChannels(next, 'Lista reordenada correctamente.');
  };

  const handleRenumber = () => {
    const next = channels.map((c, idx) => ({ ...c, chno: String(idx + 1) }));
    onReplaceAllChannels(next, 'Canales renumerados del 1 al ' + next.length + '.');
  };

  const handleFindReplace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!findText) return;
    let count = 0;
    const next = channels.map((c) => {
      const current = c[replaceTarget];
      if (!current.includes(findText)) return c;
      count += 1;
      return { ...c, [replaceTarget]: current.split(findText).join(replaceText) };
    });
    if (count === 0) {
      onNotify('info', 'No se encontraron coincidencias para reemplazar.');
      return;
    }
    onReplaceAllChannels(next, `Se reemplazó el texto en ${count} canales.`);
  };

  const handleApplyPrefixSuffix = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefix && !suffix) return;
    const next = channels.map((c) => ({
      ...c,
      name: `${prefix}${c.name}${suffix}`.trim(),
    }));
    onReplaceAllChannels(next, 'Prefijo y sufijo aplicados a todos los canales.');
    setPrefix('');
    setSuffix('');
  };

  const handleSyncFromGrid = () => {
    setRawText(stringifyM3U(channels, meta));
    setRawSyncedCount(channels.length);
    onNotify('info', 'Editor M3U sincronizado con la tabla actual.');
  };

  const handleApplyRawM3u = () => {
    const parsed = parseM3U(rawText);
    if (parsed.channels.length === 0) {
      onNotify('error', 'No se encontraron canales válidos en el texto M3U.');
      return;
    }
    onReplaceAllChannels(
      parsed.channels,
      `Lista actualizada desde código M3U (${parsed.channels.length} canales).`
    );
    setRawSyncedCount(parsed.channels.length);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Herramientas de optimización
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Limpieza avanzada, combinación de varias listas, análisis de servidores, división para Smart TVs y edición directa M3U.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <Merge className="w-3.5 h-3.5" />
          Mezclar varias listas
        </button>
      </div>

      {/* Quick optimizers grid (6 focused cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <Wand2 className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Limpiar nombres de canales
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Quita prefijos como <span className="font-mono">ES |</span> o etiquetas <span className="font-mono">[RAW]</span> y unifica <span className="font-mono">HD</span>, <span className="font-mono">FHD</span> y <span className="font-mono">4K</span>.
            </p>
            {normalizePreview.length > 0 && (
              <div className="mt-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                {normalizePreview.slice(0, 2).map((p, i) => (
                  <div key={i} className="truncate">
                    <span className="line-through text-slate-400">{p.before}</span> →{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">{p.after}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleNormalizeNames}
            className="w-full py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors"
          >
            Normalizar ({normalizePreview.length} cambios)
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <ShieldCheck className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Actualizar HTTP a HTTPS
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Convierte enlaces inseguros a HTTPS para mejorar compatibilidad en navegadores modernos y Smart TVs.
            </p>
            <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {httpCount} canales actualmente usan <span className="font-mono">http://</span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleUpgradeHttps}
            className="w-full py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Convertir a HTTPS
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <Link2 className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Limpiar parámetros de URL
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Elimina cadenas de consulta (<span className="font-mono">?backup=1</span>, tokens de rastreo) y barras finales sobrantes.
            </p>
            <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {queryParamCount} enlaces con parámetros extra
            </div>
          </div>
          <button
            type="button"
            onClick={handleStripQueryParams}
            className="w-full py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Quitar parámetros
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <Globe className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Extraer código de país
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Detecta prefijos como <span className="font-mono">[ES]</span>, <span className="font-mono">MX |</span> o <span className="font-mono">AR:</span> y los mueve al campo <span className="font-mono">tvg-country</span>.
            </p>
            <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {countryMatchCount} canales con prefijo de país
            </div>
          </div>
          <button
            type="button"
            onClick={handleExtractCountryCodes}
            className="w-full py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Extraer países
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <Layers className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Depuración rápida
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Elimina enlaces exactamente repetidos o sincroniza <span className="font-mono">tvg-name</span> y <span className="font-mono">tvg-id</span> vacíos.
            </p>
            <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {exactDuplicateCount} duplicados exactos detectados
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleRemoveExactDuplicates}
              className="flex-1 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Quitar duplicados
            </button>
            <button
              type="button"
              onClick={handleSyncTvgNames}
              className="flex-1 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Sincronizar EPG
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <ImageOff className="w-4 h-4 text-sky-700 dark:text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Limpiar logotipos y numerar
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Depura URLs de <span className="font-mono">tvg-logo</span> inválidas o asigna números secuenciales (<span className="font-mono">tvg-chno</span>).
            </p>
            <div className="mt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {missingLogoCount} canales sin logotipo
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCleanBrokenLogos}
              className="flex-1 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Limpiar logos
            </button>
            <button
              type="button"
              onClick={handleRenumber}
              className="flex-1 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Renumerar
            </button>
          </div>
        </div>
      </div>

      {/* Find & Replace + Sort & Prefix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleFindReplace}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Replace className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Buscar y reemplazar en lote
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">Campo</span>
              <select
                value={replaceTarget}
                onChange={(e) => setReplaceTarget(e.target.value as 'url' | 'name' | 'group' | 'tvgId')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="url">URL del stream</option>
                <option value="name">Nombre</option>
                <option value="group">Grupo</option>
                <option value="tvgId">tvg-id</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">Buscar</span>
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="dominio-viejo.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>
            <label className="block">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">Reemplazar por</span>
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="dominio-nuevo.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={!findText}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-40 rounded-lg"
          >
            Ejecutar reemplazo
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ArrowDownAZ className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Orden global y prefijos
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSortGlobal('group_name')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Grupo + A–Z
            </button>
            <button
              type="button"
              onClick={() => handleSortGlobal('name_asc')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Nombre A–Z
            </button>
            <button
              type="button"
              onClick={() => handleSortGlobal('name_desc')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Nombre Z–A
            </button>
            <button
              type="button"
              onClick={() => handleSortGlobal('speed_desc')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Más rápidos primero
            </button>
          </div>
          <form onSubmit={handleApplyPrefixSuffix} className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="Prefijo (ej. ES | )"
              className="flex-1 min-w-[130px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              placeholder="Sufijo (ej.  [TV])"
              className="flex-1 min-w-[130px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!prefix && !suffix}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
            >
              Añadir
            </button>
          </form>
        </div>
      </div>

      {/* Logo template + Bulk add URLs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleApplyLogoTemplate}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-slate-500" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Asignar logotipos por plantilla
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Variables disponibles: <span className="font-mono">{'{slug}'}</span>, <span className="font-mono">{'{tvgId}'}</span>, <span className="font-mono">{'{name}'}</span>
              </p>
            </div>
          </div>
          <input
            type="text"
            value={logoTemplate}
            onChange={(e) => setLogoTemplate(e.target.value)}
            placeholder="https://tu-servidor.com/logos/{slug}.png"
            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={logoOverwriteAll}
                onChange={(e) => setLogoOverwriteAll(e.target.checked)}
                className="accent-sky-700"
              />
              Sobrescribir logotipos existentes
            </label>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap"
            >
              Aplicar plantilla
            </button>
          </div>
        </form>

        <form
          onSubmit={handleBulkAddUrls}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ListPlus className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Añadir canales en lote
              </h3>
            </div>
            <input
              type="text"
              list="tools-group-list"
              value={bulkUrlsGroup}
              onChange={(e) => setBulkUrlsGroup(e.target.value)}
              placeholder="Grupo"
              className="w-36 px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <datalist id="tools-group-list">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
          <textarea
            rows={4}
            value={bulkUrlsText}
            onChange={(e) => setBulkUrlsText(e.target.value)}
            placeholder={`Una URL por línea o Nombre,URL:\nCanal Uno HD,https://ejemplo.com/uno.m3u8\nhttps://ejemplo.com/dos.m3u8`}
            className="w-full px-3 py-2 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!bulkUrlsText.trim()}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-40 rounded-lg whitespace-nowrap"
            >
              Añadir a la lista
            </button>
          </div>
        </form>
      </div>

      {/* Domain inspector + Playlist splitter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Servidores y dominios principales
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identifica qué hosts alojan más canales o elimina un servidor caído completo.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto text-xs">
            {domainStats.length === 0 ? (
              <div className="p-6 text-center text-slate-500 dark:text-slate-400">
                Sin canales cargados.
              </div>
            ) : (
              domainStats.map((d) => (
                <div
                  key={d.host}
                  className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                    {d.host}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {d.count} {d.count === 1 ? 'canal' : 'canales'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteDomain(d.host)}
                      className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded"
                      title={`Eliminar todos los canales de ${d.host}`}
                      aria-label={`Eliminar canales de ${d.host}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-slate-500" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Divisor de lista para Smart TVs
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Divide listas muy grandes en bloques más ligeros o descarga un grupo por separado.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs">
              <span className="block text-slate-600 dark:text-slate-400 mb-1">
                Canales por archivo
              </span>
              <input
                type="number"
                min={10}
                max={10000}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value) || 500)}
                className="w-32 px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>
            <button
              type="button"
              onClick={handleDownloadChunks}
              disabled={channels.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-45 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar por bloques
            </button>
          </div>

          {groups.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Exportar un grupo individual en .m3u:
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {groups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => handleDownloadSingleGroup(g)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="w-3 h-3 text-slate-400" />
                    {g}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bidirectional raw M3U editor */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-slate-500" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Editor directo de código M3U
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sincronizado con {rawSyncedCount} canales. Edita manualmente y aplica los cambios a la tabla.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSyncFromGrid}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recargar desde tabla
            </button>
            <button
              type="button"
              onClick={handleApplyRawM3u}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg whitespace-nowrap"
            >
              Aplicar cambios
            </button>
          </div>
        </div>
        <textarea
          rows={10}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          spellCheck={false}
          className="w-full p-4 font-mono text-xs leading-relaxed bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none"
        />
      </div>
    </div>
  );
}
