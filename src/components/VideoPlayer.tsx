import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RectangleHorizontal,
  RefreshCw,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Channel, StreamConnectionMode } from '../types/tv';
import { ChannelLogo } from './ChannelLogo';

interface QualityOption {
  id: number;
  label: string;
}

interface VideoPlayerProps {
  channel: Channel | null;
  isFavorite: boolean;
  onToggleFavorite: (channelId: string) => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  theaterMode: boolean;
  onToggleTheaterMode: () => void;
  volume: number;
  muted: boolean;
  onVolumeChange: (val: number) => void;
  onSetMuted: (muted: boolean) => void;
  connectionMode: StreamConnectionMode;
  onConnectionModeChange: (mode: StreamConnectionMode) => void;
  reloadToken: number;
  onReload: () => void;
  alternatives?: Channel[];
  onSelectChannel?: (channel: Channel) => void;
}

function buildProxyUrl(targetUrl: string, channelId: string): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  params.set('channelId', channelId);
  return `/api/proxy?${params.toString()}`;
}

function mapClearKeys(channel: Channel): Record<string, string> | undefined {
  if (!channel.clearKey || channel.clearKey.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const pair of channel.clearKey) {
    out[pair.kid] = pair.key;
  }
  return out;
}

type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export function VideoPlayer({
  channel,
  isFavorite,
  onToggleFavorite,
  onPrevChannel,
  onNextChannel,
  theaterMode,
  onToggleTheaterMode,
  volume,
  muted,
  onVolumeChange,
  onSetMuted,
  connectionMode,
  onConnectionModeChange,
  reloadToken,
  onReload,
  alternatives = [],
  onSelectChannel,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shakaRef = useRef<any>(null);
  const hideTimerRef = useRef<number | null>(null);
  const triedProxyRef = useRef(false);
  const triedDirectRef = useRef(false);

  const [status, setStatus] = useState<PlayerStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [usingProxy, setUsingProxy] = useState(false);
  const [connectionOverride, setConnectionOverride] = useState<'proxy' | 'direct' | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);
  const [activeResolution, setActiveResolution] = useState<string | null>(null);
  const [hasVideoFrame, setHasVideoFrame] = useState(false);
  const [audioBars, setAudioBars] = useState<number[]>([28, 52, 36, 70, 44, 62, 34, 58, 40]);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isAudioStream = channel?.streamType === 'audio';
  const isRadioGroup = Boolean(
    channel && (isAudioStream || /radio/i.test(channel.group))
  );

  const getActiveMediaEl = useCallback((): HTMLMediaElement | null => {
    return isAudioStream ? audioRef.current : videoRef.current;
  }, [isAudioStream]);

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      if (!settingsOpen) {
        setControlsVisible(false);
      }
    }, 3200);
  }, [settingsOpen]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Subtle animated bars only when radio audio is actively playing
  useEffect(() => {
    if (!isRadioGroup || status !== 'playing') return;
    const timer = window.setInterval(() => {
      setAudioBars((prev) =>
        prev.map((_, idx) => 22 + Math.round(((Math.sin(Date.now() / 220 + idx * 1.1) + 1) / 2) * 66))
      );
    }, 180);
    return () => window.clearInterval(timer);
  }, [isRadioGroup, status]);

  // Keep active media volume & mute synced (both video & dedicated radio audio)
  useEffect(() => {
    const clamped = Math.max(0, Math.min(1, volume));
    const shouldMute = muted || clamped === 0;
    for (const el of [videoRef.current, audioRef.current]) {
      if (!el) continue;
      el.volume = clamped;
      el.muted = shouldMute;
    }
  }, [volume, muted, channel?.id, status]);

  // Reset per-channel retry state when channel, reload, or mode changes
  useEffect(() => {
    triedProxyRef.current = false;
    triedDirectRef.current = false;
    setConnectionOverride(null);
    setHasVideoFrame(false);
    setSettingsOpen(false);
  }, [channel?.id, reloadToken, connectionMode]);

  const destroyEngines = useCallback(async () => {
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // Ignore teardown errors
      }
      hlsRef.current = null;
    }
    if (shakaRef.current) {
      try {
        await shakaRef.current.destroy();
      } catch {
        // Ignore teardown errors
      }
      shakaRef.current = null;
    }
  }, []);

  const attemptAutoFallback = useCallback(
    (currentlyUsingProxy: boolean, reason: string): boolean => {
      if (connectionMode === 'auto') {
        if (!currentlyUsingProxy && !triedProxyRef.current) {
          triedProxyRef.current = true;
          setConnectionOverride('proxy');
          return true;
        }
        if (currentlyUsingProxy && !triedDirectRef.current) {
          triedDirectRef.current = true;
          setConnectionOverride('direct');
          return true;
        }
      }
      setStatus('error');
      setErrorMessage(reason);
      return false;
    },
    [connectionMode]
  );

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!channel || (channel.streamType === 'audio' ? !audio : !video)) {
      setStatus('idle');
      return;
    }

    let cancelled = false;

    const shouldUseProxy =
      connectionOverride === 'proxy'
        ? true
        : connectionOverride === 'direct'
          ? false
          : connectionMode === 'proxy' ||
            (connectionMode === 'auto' && channel.needsProxy);

    if (shouldUseProxy) {
      triedProxyRef.current = true;
    } else {
      triedDirectRef.current = true;
    }

    setUsingProxy(shouldUseProxy);
    setStatus('loading');
    setErrorMessage(null);
    setQualities([]);
    setSelectedQuality(-1);
    setActiveResolution(null);
    setHasVideoFrame(false);

    const startPlayback = async () => {
      await destroyEngines();
      if (cancelled) return;

      // Clean & pause inactive media element so two streams never overlap
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }

      const resolvedUrl = shouldUseProxy
        ? buildProxyUrl(channel.url, channel.id)
        : channel.url;

      const tryAutoProxyFallback = (reason: string) => {
        return attemptAutoFallback(shouldUseProxy, reason);
      };

      const safePlay = (el: HTMLMediaElement) => {
        el.volume = Math.max(0, Math.min(1, volume));
        el.muted = muted || volume === 0;
        el.play().catch((err: unknown) => {
          if (cancelled) return;
          // Autoplay blocked with sound: allow user to click play
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            setStatus('paused');
          }
        });
      };

      // Handle live radio audio streams via dedicated <audio> element
      if (channel.streamType === 'audio' && audio) {
        audio.src = resolvedUrl;
        audio.load();
        safePlay(audio);
        return;
      }

      if (!video) return;

      // Handle DASH (.mpd) with Shaka Player + ClearKey DRM
      if (channel.streamType === 'dash') {
        try {
          const shakaModule = await import('shaka-player');
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const shaka = (shakaModule as any).default ?? shakaModule;
          if (cancelled) return;

          shaka.polyfill?.installAll?.();
          if (!shaka.Player.isBrowserSupported()) {
            setStatus('error');
            setErrorMessage('Browser ini belum mendukung pemutaran siaran DASH.');
            return;
          }

          const player = new shaka.Player();
          await player.attach(video);
          if (cancelled) {
            await player.destroy();
            return;
          }
          shakaRef.current = player;

          const clearKeys = mapClearKeys(channel);
          player.configure({
            streaming: {
              bufferingGoal: 12,
              rebufferingGoal: 2,
              retryParameters: { maxAttempts: 2, timeout: 12000 },
            },
            ...(clearKeys ? { drm: { clearKeys } } : {}),
          });

          if (shouldUseProxy) {
            const netEngine = player.getNetworkingEngine();
            const requestType = shaka.net.NetworkingEngine.RequestType;
            // Rewrite resolved absolute segment/manifest URLs through /api/proxy
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            netEngine.registerRequestFilter((type: number, request: any) => {
              if (
                type !== requestType.MANIFEST &&
                type !== requestType.SEGMENT
              ) {
                return;
              }
              request.uris = request.uris.map((u: string) => {
                if (u.startsWith('/api/proxy') || u.includes('/api/proxy?')) return u;
                if (u.startsWith('http://') || u.startsWith('https://')) {
                  return buildProxyUrl(u, channel.id);
                }
                return u;
              });
            });
          }

          player.addEventListener('error', () => {
            if (cancelled) return;
            tryAutoProxyFallback(
              channel.hasDrm
                ? 'Siaran DASH terproteksi gagal dimuat. Server mungkin dibatasi wilayah atau offline.'
                : 'Siaran DASH tidak dapat dijangkau saat ini.'
            );
          });

          await player.load(channel.url);
          if (cancelled) return;

          const tracks = player.getVariantTracks() || [];
          const seen = new Set<number>();
          const parsedQualities: QualityOption[] = [];
          for (const t of tracks) {
            if (t.height && !seen.has(t.height)) {
              seen.add(t.height);
              parsedQualities.push({ id: t.height, label: `${t.height}p` });
            }
          }
          parsedQualities.sort((a, b) => b.id - a.id);
          setQualities(parsedQualities);

          safePlay(video);
        } catch {
          if (cancelled) return;
          tryAutoProxyFallback(
            channel.hasDrm
              ? 'Siaran DASH ClearKey tidak tersedia atau dibatasi oleh server.'
              : 'Gagal memuat manifest siaran DASH.'
          );
        }
        return;
      }

      // Handle HLS (.m3u8) via hls.js or native Safari HLS
      if (channel.streamType === 'hls') {
        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 30,
            manifestLoadingTimeOut: 12000,
            fragLoadingTimeOut: 14000,
            maxLoadingDelay: 4,
            manifestLoadingMaxRetry: 1,
            levelLoadingMaxRetry: 1,
            fragLoadingMaxRetry: 2,
          });
          hlsRef.current = hls;

          hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
            if (cancelled) return;
            const seen = new Set<number>();
            const list: QualityOption[] = [];
            data.levels.forEach((lvl, idx) => {
              const h = lvl.height || 0;
              if (h > 0 && !seen.has(h)) {
                seen.add(h);
                list.push({ id: idx, label: `${h}p` });
              }
            });
            list.sort((a, b) => {
              const ha = data.levels[a.id]?.height || 0;
              const hb = data.levels[b.id]?.height || 0;
              return hb - ha;
            });
            setQualities(list);
            safePlay(video);
          });

          hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
            if (cancelled) return;
            const lvl = hls.levels[data.level];
            if (lvl?.height) {
              setActiveResolution(`${lvl.height}p`);
            }
          });

          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (cancelled || !data.fatal) return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }
            hls.destroy();
            hlsRef.current = null;
            tryAutoProxyFallback(
              'Siaran sedang tidak tersedia, offline, atau dibatasi dari jaringan ini.'
            );
          });

          hls.loadSource(resolvedUrl);
          hls.attachMedia(video);
          return;
        }

        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = resolvedUrl;
          safePlay(video);
          return;
        }
      }

      // Direct fallback for MP4 / other video streams
      video.src = resolvedUrl;
      safePlay(video);
    };

    void startPlayback();

    return () => {
      cancelled = true;
      void destroyEngines();
    };
  }, [channel, connectionMode, connectionOverride, reloadToken, destroyEngines, attemptAutoFallback]);

  const handleSelectQuality = (id: number) => {
    setSelectedQuality(id);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = id;
    } else if (shakaRef.current) {
      if (id === -1) {
        shakaRef.current.configure({ abr: { enabled: true } });
      } else {
        shakaRef.current.configure({ abr: { enabled: false } });
        const tracks = shakaRef.current.getVariantTracks() || [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const match = tracks.find((t: any) => t.height === id);
        if (match) {
          shakaRef.current.selectVariantTrack(match, true);
        }
      }
    }
    setSettingsOpen(false);
  };

  const togglePlayPause = () => {
    const el = getActiveMediaEl();
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {
        setStatus('error');
        setErrorMessage('Siaran tidak dapat diputar.');
      });
    } else {
      el.pause();
    }
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleSpeakerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const el = getActiveMediaEl();
    const isCurrentlyMuted = muted || volume === 0;

    if (isCurrentlyMuted) {
      const restoredVol = volume > 0 ? volume : 0.85;
      if (volume === 0) {
        onVolumeChange(restoredVol);
      }
      onSetMuted(false);
      for (const media of [videoRef.current, audioRef.current]) {
        if (!media) continue;
        media.volume = restoredVol;
        media.muted = false;
      }
      if (el && el.paused && status === 'paused') {
        el.play().catch(() => {});
      }
    } else {
      onSetMuted(true);
      for (const media of [videoRef.current, audioRef.current]) {
        if (!media) continue;
        media.muted = true;
      }
    }
    scheduleHideControls();
  };

  const handleSliderVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const nextVol = Math.max(0, Math.min(1, Number(e.target.value)));
    for (const media of [videoRef.current, audioRef.current]) {
      if (!media) continue;
      media.volume = nextVol;
      media.muted = nextVol === 0;
    }
    onVolumeChange(nextVol);
    onSetMuted(nextVol === 0);
    scheduleHideControls();
  };

  const togglePiP = async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection
    }
  };

  if (!channel) {
    return (
      <div className="aspect-video w-full rounded-xl bg-[#11151D] border border-white/8 flex flex-col items-center justify-center gap-3 text-center px-6">
        <ChannelLogo name="SaskaTV" size="lg" />
        <h2 className="font-display text-lg font-semibold text-white">Pilih saluran untuk mulai menonton</h2>
        <p className="text-sm text-slate-400 max-w-sm">
          Telusuri ribuan saluran TV live Indonesia dan internasional dari panel saluran.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div
        ref={containerRef}
        onMouseMove={scheduleHideControls}
        onMouseEnter={scheduleHideControls}
        onMouseLeave={() => {
          if (status === 'playing' && !settingsOpen) setControlsVisible(false);
        }}
        className="group relative aspect-video w-full overflow-hidden rounded-xl bg-black border border-white/10 select-none"
      >
        {/* Dedicated Audio element for live radio streams */}
        <audio
          ref={audioRef}
          preload="auto"
          muted={muted || volume === 0}
          onCanPlay={() => {
            if (isAudioStream && status === 'loading') {
              setStatus('playing');
            }
          }}
          onPlaying={() => {
            if (!isAudioStream) return;
            setStatus('playing');
            setErrorMessage(null);
          }}
          onPause={() => {
            if (!isAudioStream) return;
            if (status !== 'error' && status !== 'loading') setStatus('paused');
          }}
          onWaiting={() => {
            if (!isAudioStream) return;
            if (status === 'playing') setStatus('loading');
          }}
          onError={(e) => {
            if (!isAudioStream) return;
            // Ignore empty src errors fired during teardown/channel switch
            if (!e.currentTarget.getAttribute('src')) return;
            attemptAutoFallback(
              usingProxy,
              'Stasiun radio sedang offline, berpindah server, atau diblokir oleh jaringan ini.'
            );
          }}
          className="hidden"
        />

        <video
          ref={videoRef}
          playsInline
          muted={muted || volume === 0}
          onClick={togglePlayPause}
          onDoubleClick={toggleFullscreen}
          onPlaying={() => {
            if (isAudioStream) return;
            setStatus('playing');
            setErrorMessage(null);
            if (videoRef.current?.videoWidth) {
              setHasVideoFrame(true);
            }
            if (videoRef.current?.videoHeight && !activeResolution) {
              setActiveResolution(`${videoRef.current.videoHeight}p`);
            }
          }}
          onLoadedData={() => {
            if (isAudioStream) return;
            if (videoRef.current?.videoWidth) {
              setHasVideoFrame(true);
            }
          }}
          onPause={() => {
            if (isAudioStream) return;
            if (status !== 'error' && status !== 'loading') setStatus('paused');
          }}
          onWaiting={() => {
            if (isAudioStream) return;
            if (status === 'playing') setStatus('loading');
          }}
          onError={(e) => {
            if (isAudioStream || channel.streamType === 'hls' || channel.streamType === 'dash') return;
            if (!e.currentTarget.getAttribute('src')) return;
            attemptAutoFallback(
              usingProxy,
              channel.streamType === 'ts'
                ? 'Format siaran MPEG-TS (.ts) tidak didukung langsung oleh browser ini.'
                : 'Gagal memutar aliran siaran. Server mungkin offline atau tidak mendukung browser.'
            );
          }}
          className="h-full w-full object-contain bg-black cursor-pointer"
        />

        {/* Radio Audio Studio Backdrop (also shown for audio-only HLS radio streams) */}
        {(isAudioStream || (isRadioGroup && !hasVideoFrame)) && status !== 'error' && (
          <div
            onClick={togglePlayPause}
            className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-gradient-to-br from-[#141923] via-[#0D1017] to-[#1A0D12] cursor-pointer px-4"
          >
            <div className="flex items-center gap-4 max-w-full">
              <ChannelLogo name={channel.name} logo={channel.logo} isAudio size="lg" />
              <div className="min-w-0">
                <p className="font-display text-lg sm:text-xl font-bold text-white truncate">{channel.name}</p>
                <p className="text-xs sm:text-sm text-slate-400 flex items-center gap-1.5 mt-0.5">
                  <Radio className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  <span className="truncate">
                    {status === 'playing'
                      ? 'Radio Streaming Langsung'
                      : status === 'paused'
                        ? 'Dijeda — ketuk untuk memutar'
                        : 'Menghubungkan ke stasiun radio...'}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex items-end gap-1.5 h-16" aria-hidden="true">
              {audioBars.map((height, idx) => (
                <div
                  key={idx}
                  style={{ height: `${status === 'playing' ? height : 18}%` }}
                  className="w-2 rounded-sm bg-rose-500/80 transition-all duration-150"
                />
              ))}
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {status === 'loading' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55">
            <Loader2 className="h-8 w-8 text-rose-500 animate-spin" />
            <div className="text-center">
              <p className="text-sm font-medium text-white">Menghubungkan ke {channel.name}</p>
              <p className="text-xs text-slate-400 mt-0.5">
                {usingProxy ? 'Melalui proxy server SaskaTV' : 'Koneksi langsung'}
              </p>
            </div>
          </div>
        )}

        {/* Error Overlay */}
        {status === 'error' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3.5 bg-[#0B0E14]/96 px-5 text-center overflow-y-auto py-4">
            <div className="h-11 w-11 rounded-full bg-rose-500/12 border border-rose-500/25 flex items-center justify-center text-rose-400 shrink-0">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="max-w-md space-y-1">
              <h3 className="font-display text-sm sm:text-base font-semibold text-white">
                Tidak dapat memutar {channel.name}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {errorMessage || 'Server siaran tidak merespons atau sedang gangguan.'}
              </p>
              {channel.hasDrm && (
                <p className="text-[11px] text-slate-500">
                  Siaran terproteksi DRM mungkin membutuhkan pemutar eksternal seperti VLC atau Kodi.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onReload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Coba Ulang
              </button>
              {!usingProxy ? (
                <button
                  type="button"
                  onClick={() => setConnectionOverride('proxy')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Coba via Proxy
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConnectionOverride('direct')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Coba Langsung
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(channel.url).then(() => {
                    setCopiedUrl(true);
                    window.setTimeout(() => setCopiedUrl(false), 2000);
                  }).catch(() => {});
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/8 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedUrl ? 'URL Tersalin' : 'Salin URL'}
              </button>
              <button
                type="button"
                onClick={onNextChannel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/8 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                Berikutnya
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {alternatives.length > 0 && onSelectChannel && (
              <div className="pt-2 border-t border-white/8 w-full max-w-md space-y-2">
                <p className="text-[11px] font-medium text-slate-400">
                  Saluran Alternatif Tersedia:
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {alternatives.map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => onSelectChannel(alt)}
                      className="px-3 py-1.5 rounded-lg bg-[#171C26] hover:bg-[#1E2634] border border-white/10 text-[11px] font-medium text-slate-200 hover:text-white transition-colors cursor-pointer truncate max-w-[180px]"
                    >
                      {alt.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Top Overlay Gradient & Live Status */}
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent transition-opacity duration-200 ${
            controlsVisible || status !== 'playing' ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
              {String(channel.number).padStart(3, '0')}
            </span>
            <span className="text-sm font-medium text-white truncate">{channel.name}</span>
          </div>
          {status === 'playing' && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-white shrink-0">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Siaran Langsung</span>
            </div>
          )}
        </div>

        {/* Bottom Controls Bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 px-3 sm:px-4 pt-10 pb-3 bg-gradient-to-t from-black/92 via-black/60 to-transparent transition-opacity duration-200 ${
            controlsVisible || status === 'paused' || settingsOpen || muted ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={togglePlayPause}
                className="h-10 w-10 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label={status === 'playing' ? 'Jeda' : 'Putar'}
              >
                {status === 'playing' ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={onPrevChannel}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label="Saluran sebelumnya"
                title="Saluran sebelumnya (↑)"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={onNextChannel}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label="Saluran berikutnya"
                title="Saluran berikutnya (↓)"
              >
                <ChevronRight className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-1.5 ml-1">
                <button
                  type="button"
                  onClick={handleSpeakerClick}
                  className={`h-10 w-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    muted || volume === 0
                      ? 'text-rose-400 bg-rose-500/15 hover:bg-rose-500/25'
                      : 'text-slate-100 hover:text-white hover:bg-white/15'
                  }`}
                  aria-label={muted || volume === 0 ? 'Nyalakan suara' : 'Bisukan suara'}
                  title={muted || volume === 0 ? 'Nyalakan suara (M)' : 'Bisukan suara (M)'}
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4.5 w-4.5" />
                  ) : (
                    <Volume2 className="h-4.5 w-4.5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={handleSliderVolumeChange}
                  aria-label="Volume"
                  className="hidden sm:block w-20 accent-rose-500 cursor-pointer"
                />
              </div>

              {activeResolution && (
                <span className="hidden md:inline-block ml-2 font-mono text-[11px] text-slate-300 tabular-nums">
                  {activeResolution}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 relative">
              <button
                type="button"
                onClick={onReload}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label="Muat ulang siaran"
                title="Muat ulang siaran"
              >
                <RefreshCw className="h-4 w-4" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                  aria-label="Pengaturan pemutar"
                  title="Kualitas & koneksi"
                >
                  <Settings2 className="h-4 w-4" />
                </button>

                {settingsOpen && (
                  <div className="absolute right-0 bottom-11 z-30 w-56 rounded-xl bg-[#11151D] border border-white/12 p-3 shadow-2xl space-y-3">
                    <div>
                      <p className="text-[11px] font-medium text-slate-400 mb-1.5">Kualitas Video</p>
                      <div className="space-y-0.5 max-h-36 overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => handleSelectQuality(-1)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                            selectedQuality === -1
                              ? 'bg-rose-500/20 text-rose-200 font-medium'
                              : 'text-slate-300 hover:bg-white/8'
                          }`}
                        >
                          Otomatis {activeResolution ? `(${activeResolution})` : ''}
                        </button>
                        {qualities.map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => handleSelectQuality(q.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                              selectedQuality === q.id
                                ? 'bg-rose-500/20 text-rose-200 font-medium'
                                : 'text-slate-300 hover:bg-white/8'
                            }`}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-white/8">
                      <p className="text-[11px] font-medium text-slate-400 mb-1.5">Jalur Koneksi</p>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { key: 'auto', label: 'Auto' },
                            { key: 'proxy', label: 'Proxy' },
                            { key: 'direct', label: 'Direct' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              onConnectionModeChange(opt.key);
                              setSettingsOpen(false);
                            }}
                            className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                              connectionMode === opt.key
                                ? 'bg-[#E11D48] text-white'
                                : 'bg-[#090B0F] text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {document.pictureInPictureEnabled && channel.streamType !== 'audio' && (
                <button
                  type="button"
                  onClick={togglePiP}
                  className="hidden sm:flex h-9 w-9 rounded-lg items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                  aria-label="Picture in Picture"
                  title="Gambar dalam gambar"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleTheaterMode}
                className="hidden lg:flex h-9 w-9 rounded-lg items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label="Mode teater"
                title={theaterMode ? 'Keluar mode teater (T)' : 'Mode teater (T)'}
              >
                <RectangleHorizontal className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
                title="Layar penuh (F)"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Now Playing Info Bar (below player — clean unboxed metadata) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-3.5 min-w-0">
          <ChannelLogo
            name={channel.name}
            logo={channel.logo}
            isAudio={channel.streamType === 'audio'}
            size="lg"
          />
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
              {channel.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 mt-1">
              <span className="font-mono tabular-nums text-slate-300">
                Saluran {String(channel.number).padStart(3, '0')}
              </span>
              <span aria-hidden="true">·</span>
              <span>{channel.group}</span>
              {channel.quality && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{channel.quality}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="uppercase">{channel.streamType}</span>
              {channel.hasDrm && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>ClearKey</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{usingProxy ? 'Via Proxy' : 'Langsung'}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleFavorite(channel.id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isFavorite
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20'
                : 'bg-[#11151D] text-slate-200 border border-white/10 hover:bg-[#171C26]'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
            {isFavorite ? 'Favorit' : 'Simpan'}
          </button>

          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#11151D] border border-white/10 hover:bg-[#171C26] text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang
          </button>
        </div>
      </div>
    </div>
  );
}
