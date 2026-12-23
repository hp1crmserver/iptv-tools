export type LinkStatus = 'unchecked' | 'checking' | 'online' | 'slow' | 'offline' | 'geo_blocked';

export interface HlsVariant {
  bandwidthKbps: number;
  resolution?: string;
  codecs?: string;
  url: string;
}

export interface LinkCheckResult {
  status: Exclude<LinkStatus, 'unchecked' | 'checking'>;
  httpStatus: number;
  latencyMs: number;
  contentType: string;
  isHls: boolean;
  variants: HlsVariant[];
  redirected: boolean;
  finalUrl: string;
  checkedAt: string;
  error?: string;
}

export interface SpeedTestResult {
  success: boolean;
  ttfbMs: number;
  durationMs: number;
  bytesDownloaded: number;
  speedMbps: number;
  declaredBitrateKbps?: number;
  resolution?: string;
  codecs?: string;
  segmentCount?: number;
  variantsCount?: number;
  streamType: string;
  qualityRating: 'Excelente' | 'Bueno' | 'Aceptable' | 'Lento' | 'Error';
  recommendedUse: string;
  error?: string;
  testedAt: string;
}

export interface Channel {
  id: string;
  name: string;
  url: string;
  group: string;
  tvgId: string;
  tvgName: string;
  tvgLogo: string;
  language: string;
  country: string;
  chno: string;
  catchup: string;
  catchupDays: string;
  catchupSource: string;
  extraDirectives: string[];
  extraAttrs: Record<string, string>;
  duration: string;
  enabled: boolean;
  notes?: string;
  checkResult?: LinkCheckResult;
  speedResult?: SpeedTestResult;
}

export interface PlaylistMeta {
  name: string;
  epgUrl: string;
  epgShift: string;
  rawHeaderAttrs: Record<string, string>;
  updatedAt: string;
}

export interface PlaylistWorkspace {
  id: string;
  meta: PlaylistMeta;
  channels: Channel[];
  groupOrder: string[];
}

export interface EpgChannelInfo {
  id: string;
  displayNames: string[];
  icon?: string;
}

export interface EpgProgram {
  channelId: string;
  title: string;
  desc?: string;
  category?: string;
  start: string; // ISO string
  stop: string; // ISO string
}

export interface EpgData {
  sourceUrl?: string;
  importedAt: string;
  channels: EpgChannelInfo[];
  programs: EpgProgram[];
}

export type DuplicateMode = 'exact_url' | 'normalized_url' | 'similar_name' | 'same_tvg_id';

export interface DuplicateGroup {
  key: string;
  label: string;
  reason: string;
  channels: Channel[];
}

export type ExportFormat =
  | 'm3u_plus'
  | 'm3u_simple'
  | 'm3u8'
  | 'json'
  | 'xmltv'
  | 'csv'
  | 'xspf'
  | 'enigma2'
  | 'txt';

export type SmartTvPreset = 'universal' | 'tivimate' | 'kodi' | 'ssiptv' | 'vlc' | 'ott_navigator';

export type AppSection =
  | 'channels'
  | 'groups'
  | 'epg'
  | 'checker'
  | 'duplicates'
  | 'tools'
  | 'export';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  text: string;
}
