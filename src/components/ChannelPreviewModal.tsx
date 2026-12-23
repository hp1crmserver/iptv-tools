import { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import {
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Expand,
  RotateCw,
  Copy,
  Check,
  Activity,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { LinkCheckResult } from '../types/m3u';
import { checkStreamLink } from '../lib/api';

export interface PreviewTarget {
  name: string;
  url: string;
  group?: string;
}

interface ChannelPreviewModalProps {
  target: PreviewTarget | null;
  onClose: () => void;
  onChecked?: (url: string, result: LinkCheckResult) => void;
}

interface QualityLevel {
  index: number;
  label: string;
}

export function ChannelPreviewModal({
  target,
  onClose,
  onChecked,
}: ChannelPreviewModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resolution, setResolution] = useState('');
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState(-1);
  const [reloadTick, setReloadTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState('');

  useEffect(() => {
    if (!target) return;

    const video = videoRef.current;
    if (!video) return;

    // Clean up previous instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setLoading(true);
    setError('');
    setResolution('');
    setLevels([]);
    setSelectedLevel(-1);
    setCheckNote('');
    setPlaying(false);

    const url = target.url.trim();
    if (!/^https?:\/\//i.test(url)) {
      setLoading(false);
      setError('Solo se pueden previsualizar enlaces con protocolo http:// o https://.');
      return;
    }

    const attemptPlay = async () => {
      try {
        video.muted = muted;
        await video.play();
        setPlaying(true);
      } catch {
        // Fallback to muted autoplay if browser blocked audio
        try {
          video.muted = true;
          setMuted(true);
          await video.play();
          setPlaying(true);
        } catch {
          setPlaying(false);
        }
      }
    };

    const looksLikeHls = /\.m3u8?(\?|$)/i.test(url) || url.toLowerCase().includes('m3u8');
    let cancelled = false;

    const cleanupVideo = () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    if (looksLikeHls) {
      void import('hls.js')
        .then(({ default: HlsLib }) => {
          if (cancelled) return;
          if (HlsLib.isSupported()) {
            const hls = new HlsLib({
              enableWorker: true,
              lowLatencyMode: true,
              backBufferLength: 30,
            });
            hlsRef.current = hls;

            hls.loadSource(url);
            hls.attachMedia(video);

            hls.on(HlsLib.Events.MANIFEST_PARSED, (_evt, data) => {
              if (cancelled) return;
              setLoading(false);
              const parsedLevels: QualityLevel[] = data.levels.map((lvl, idx) => ({
                index: idx,
                label: lvl.height
                  ? `${lvl.height}p`
                  : lvl.bitrate
                    ? `${Math.round(lvl.bitrate / 1000)}k`
                    : `Nivel ${idx + 1}`,
              }));
              setLevels(parsedLevels);
              void attemptPlay();
            });

            hls.on(HlsLib.Events.ERROR, (_evt, data) => {
              if (cancelled || !data.fatal) return;
              setLoading(false);
              if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR) {
                setError(
                  'No se pudo cargar el stream (posible enlace caído, geobloqueo o restricción CORS del servidor).'
                );
              } else if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR) {
                setError('Error al decodificar el formato de vídeo del canal.');
              } else {
                setError('No fue posible reproducir este enlace en el navegador.');
              }
              hls.destroy();
              hlsRef.current = null;
            });
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = url;
            video.addEventListener(
              'loadedmetadata',
              () => {
                if (!cancelled) {
                  setLoading(false);
                  void attemptPlay();
                }
              },
              { once: true }
            );
            video.addEventListener(
              'error',
              () => {
                if (!cancelled) {
                  setLoading(false);
                  setError('El navegador no pudo reproducir este enlace HLS.');
                }
              },
              { once: true }
            );
          } else {
            setLoading(false);
            setError('Tu navegador no admite reproducción HLS directa.');
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLoading(false);
            setError('No se pudo inicializar el reproductor HLS.');
          }
        });
      return cleanupVideo;
    }

    video.src = url;
    const onLoaded = () => {
      if (!cancelled) {
        setLoading(false);
        void attemptPlay();
      }
    };
    const onErr = () => {
      if (!cancelled) {
        setLoading(false);
        setError(
          'Formato no compatible con reproducción web directa o servidor bloqueado por CORS. Puedes probarlo con VLC.'
        );
      }
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onErr, { once: true });

    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onErr);
      cleanupVideo();
    };
  }, [target, reloadTick]);

  // Keep mute in sync without re-mounting HLS
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  if (!target) return null;

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const handleQualityChange = (lvlIndex: number) => {
    setSelectedLevel(lvlIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = lvlIndex;
    }
  };

  const handleFullscreen = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.requestFullscreen) {
      void v.requestFullscreen();
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleQuickCheck = async () => {
    setChecking(true);
    setCheckNote('');
    try {
      const res = await checkStreamLink(target.url);
      if (onChecked) onChecked(target.url, res);
      if (res.status === 'online') {
        setCheckNote(`Servidor responde OK (${res.httpStatus} · ${res.latencyMs} ms). Si el vídeo falla aquí, suele ser por CORS.`);
      } else if (res.status === 'slow') {
        setCheckNote(`Servidor lento (${res.httpStatus} · ${res.latencyMs} ms).`);
      } else {
        setCheckNote(res.error || `Enlace no disponible (HTTP ${res.httpStatus}).`);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className={`fixed z-40 bottom-4 right-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden transition-[width] ${
        expanded ? 'w-[min(94vw,680px)]' : 'w-[min(92vw,380px)]'
      }`}
      role="region"
      aria-label={`Vista previa de ${target.name}`}
    >
      {/* Title bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {target.name}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {target.group || 'Vista previa'}
            {resolution ? ` · ${resolution}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            title="Recargar señal"
            aria-label="Recargar señal"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            title={expanded ? 'Reducir ventana' : 'Ampliar ventana'}
            aria-label={expanded ? 'Reducir ventana' : 'Ampliar ventana'}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-500 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
            title="Cerrar vista previa"
            aria-label="Cerrar vista previa"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Video canvas */}
      <div className="relative bg-slate-950 aspect-video flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onWaiting={() => setLoading(true)}
          onPlaying={() => setLoading(false)}
          onResize={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setResolution(`${v.videoWidth}×${v.videoHeight}`);
            }
          }}
          className="w-full h-full object-contain"
        />

        {loading && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/60 text-slate-200 text-xs">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Cargando señal...</span>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-5 text-center bg-slate-950/90 text-slate-200">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
            <p className="text-xs leading-relaxed text-slate-200">{error}</p>
            <button
              type="button"
              onClick={() => void handleQuickCheck()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg bg-sky-700 hover:bg-sky-600 text-white disabled:opacity-60"
            >
              {checking ? <Loader2 className="w-3 h-3 animate-spin" /> : <Activity className="w-3 h-3" />}
              Comprobar enlace en servidor
            </button>
            {checkNote && (
              <p className="text-[11px] text-slate-300 leading-snug max-w-xs">{checkNote}</p>
            )}
          </div>
        )}
      </div>

      {/* Control bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-200 dark:border-slate-800 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={togglePlay}
            className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            title={playing ? 'Pausar' : 'Reproducir'}
            aria-label={playing ? 'Pausar' : 'Reproducir'}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            title={muted ? 'Activar sonido' : 'Silenciar'}
            aria-label={muted ? 'Activar sonido' : 'Silenciar'}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyUrl()}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Copiar URL del stream"
            aria-label="Copiar URL del stream"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {levels.length > 1 && (
            <select
              value={selectedLevel}
              onChange={(e) => handleQualityChange(Number(e.target.value))}
              aria-label="Calidad de vídeo"
              className="px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
            >
              <option value={-1}>Auto</option>
              {levels.map((lvl) => (
                <option key={lvl.index} value={lvl.index}>
                  {lvl.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleFullscreen}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Pantalla completa"
            aria-label="Pantalla completa"
          >
            <Expand className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
