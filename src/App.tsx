import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Clock, Compass, Heart, ListVideo, Loader2, Plus, Tv } from 'lucide-react';
import { ChannelGrid } from './components/ChannelGrid';
import { ChannelLogo } from './components/ChannelLogo';
import { ChannelSidebar } from './components/ChannelSidebar';
import { ExitConfirmModal } from './components/ExitConfirmModal';
import { PlaylistModal } from './components/PlaylistModal';
import { VideoPlayer } from './components/VideoPlayer';
import type {
  AppView,
  Channel,
  ParsedPlaylist,
  StreamConnectionMode,
  StreamType,
  WatchHistoryItem,
} from './types/tv';
import { findAlternativeChannels } from './utils/channelMatch';
import { parseM3U, sortCategories } from './utils/m3uParser';
import {
  loadConnectionMode,
  loadCustomPlaylists,
  loadFavorites,
  loadHistory,
  loadLastChannelId,
  loadMuted,
  loadScannedRadio,
  loadVolume,
  saveConnectionMode,
  saveCustomPlaylists,
  saveFavorites,
  saveHistory,
  saveLastChannelId,
  saveMuted,
  saveScannedRadio,
  saveVolume,
  type StoredCustomPlaylist,
} from './utils/storage';

const NAV_ITEMS: { key: AppView; label: string; icon: typeof Tv }[] = [
  { key: 'live', label: 'Live', icon: Tv },
  { key: 'channels', label: 'Saluran', icon: ListVideo },
  { key: 'browse', label: 'Jelajahi', icon: Compass },
  { key: 'favorites', label: 'Favorit', icon: Heart },
  { key: 'history', label: 'Riwayat', icon: Clock },
];

export default function App() {
  const [view, setView] = useState<AppView>('live');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [defaultChannels, setDefaultChannels] = useState<Channel[]>([]);
  const [customPlaylists, setCustomPlaylists] = useState<StoredCustomPlaylist[]>(() =>
    loadCustomPlaylists()
  );
  const [scannedRadio, setScannedRadio] = useState<Channel[]>(() => loadScannedRadio());
  const [isScanningRadio, setIsScanningRadio] = useState(false);
  const [radioScanMessage, setRadioScanMessage] = useState<string | null>(null);

  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavorites());
  const [history, setHistory] = useState<WatchHistoryItem[]>(() => loadHistory());

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [streamFilter, setStreamFilter] = useState<'all' | StreamType>('all');

  const [theaterMode, setTheaterMode] = useState(false);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const [volume, setVolume] = useState<number>(() => loadVolume());
  const [muted, setMuted] = useState<boolean>(() => loadMuted());
  const [connectionMode, setConnectionMode] = useState<StreamConnectionMode>(() =>
    loadConnectionMode()
  );

  // Fetch default playlist from Express API (with direct M3U asset fallback)
  useEffect(() => {
    let cancelled = false;

    const loadDefault = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch('/api/channels');
        if (res.ok) {
          const data = (await res.json()) as ParsedPlaylist;
          if (!cancelled && Array.isArray(data.channels) && data.channels.length > 0) {
            setDefaultChannels(data.channels);
            setLoading(false);
            return;
          }
        }
        throw new Error('Fallback to static playlist');
      } catch {
        try {
          const rawRes = await fetch(
            `${import.meta.env.BASE_URL}assets/aistudio/dhanytv_cccbcbad.m3u`
          );
          if (!rawRes.ok) {
            throw new Error('Gagal memuat daftar saluran SaskaTV.');
          }
          const rawText = await rawRes.text();
          const parsed = parseM3U(rawText, 'default');
          if (!cancelled) {
            setDefaultChannels(parsed.channels);
          }
        } catch (err) {
          if (!cancelled) {
            setLoadError(
              err instanceof Error ? err.message : 'Gagal memuat daftar saluran.'
            );
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
      }
    };

    void loadDefault();
    return () => {
      cancelled = true;
    };
  }, []);

  // Combine default + custom playlists + auto-scanned Indonesian radio cleanly
  const allChannels = useMemo(() => {
    const combined: Channel[] = [...defaultChannels];
    const seenUrls = new Set<string>(defaultChannels.map((ch) => ch.url));

    for (const pl of customPlaylists) {
      const parsed = parseM3U(pl.rawContent, 'custom');
      for (const ch of parsed.channels) {
        if (seenUrls.has(ch.url)) continue;
        seenUrls.add(ch.url);
        combined.push({
          ...ch,
          id: `${pl.id}-${ch.id}`,
          number: combined.length + 1,
        });
      }
    }

    for (const station of scannedRadio) {
      if (seenUrls.has(station.url)) continue;
      seenUrls.add(station.url);
      combined.push({
        ...station,
        number: combined.length + 1,
      });
    }

    return combined;
  }, [defaultChannels, customPlaylists, scannedRadio]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of allChannels) {
      counts.set(ch.group, (counts.get(ch.group) || 0) + 1);
    }
    return sortCategories(counts);
  }, [allChannels]);

  const channelById = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const ch of allChannels) {
      map.set(ch.id, ch);
    }
    return map;
  }, [allChannels]);

  const favoritesSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const historyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of history) {
      map.set(item.channelId, item.watchedAt);
    }
    return map;
  }, [history]);

  // Restore last watched channel or pick first Indonesian channel
  useEffect(() => {
    if (allChannels.length === 0 || activeChannelId) return;
    const savedId = loadLastChannelId();
    if (savedId && channelById.has(savedId)) {
      setActiveChannelId(savedId);
      return;
    }
    const preferred =
      allChannels.find((ch) => ch.group === 'Indonesia Channels' && ch.streamType === 'hls') ||
      allChannels[0];
    if (preferred) {
      setActiveChannelId(preferred.id);
    }
  }, [allChannels, activeChannelId, channelById]);

  const activeChannel = useMemo(
    () => (activeChannelId ? channelById.get(activeChannelId) ?? null : null),
    [activeChannelId, channelById]
  );

  const activeAlternatives = useMemo(
    () => (activeChannel ? findAlternativeChannels(activeChannel, allChannels, 3) : []),
    [activeChannel, allChannels]
  );

  // Filtered channel list for sidebar & browse grid
  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allChannels.filter((ch) => {
      if (selectedCategory === 'FAVORITES' && !favoritesSet.has(ch.id)) {
        return false;
      }
      if (
        selectedCategory !== 'ALL' &&
        selectedCategory !== 'FAVORITES' &&
        ch.group !== selectedCategory
      ) {
        return false;
      }
      if (streamFilter !== 'all') {
        if (streamFilter === 'audio') {
          if (ch.streamType !== 'audio' && !/radio/i.test(ch.group)) {
            return false;
          }
        } else if (ch.streamType !== streamFilter) {
          return false;
        }
      }
      if (q) {
        const numStr = String(ch.number);
        const match =
          ch.name.toLowerCase().includes(q) ||
          ch.group.toLowerCase().includes(q) ||
          numStr === q ||
          numStr.padStart(3, '0').includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [allChannels, selectedCategory, streamFilter, searchQuery, favoritesSet]);

  const favoriteChannels = useMemo(
    () =>
      favoriteIds
        .map((id) => channelById.get(id))
        .filter((ch): ch is Channel => Boolean(ch)),
    [favoriteIds, channelById]
  );

  const historyChannels = useMemo(
    () =>
      history
        .map((item) => channelById.get(item.channelId))
        .filter((ch): ch is Channel => Boolean(ch)),
    [history, channelById]
  );

  // Quick-access strip of popular Indonesian live channels
  const featuredIndonesian = useMemo(() => {
    return allChannels
      .filter((ch) => ch.group === 'Indonesia Channels' && ch.streamType === 'hls')
      .slice(0, 8);
  }, [allChannels]);

  const handleSelectChannel = useCallback((channel: Channel) => {
    setActiveChannelId(channel.id);
    saveLastChannelId(channel.id);
    setView('live');
    setHistory((prev) => {
      const next: WatchHistoryItem[] = [
        { channelId: channel.id, watchedAt: Date.now() },
        ...prev.filter((item) => item.channelId !== channel.id),
      ].slice(0, 60);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleToggleFavorite = useCallback((channelId: string) => {
    setFavoriteIds((prev) => {
      const exists = prev.includes(channelId);
      const next = exists ? prev.filter((id) => id !== channelId) : [channelId, ...prev];
      saveFavorites(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
  }, []);

  const stepChannel = useCallback(
    (delta: number) => {
      const list = filteredChannels.length > 0 ? filteredChannels : allChannels;
      if (list.length === 0) return;
      const idx = list.findIndex((c) => c.id === activeChannelId);
      const nextIdx =
        idx === -1 ? 0 : (idx + delta + list.length) % list.length;
      handleSelectChannel(list[nextIdx]);
    },
    [filteredChannels, allChannels, activeChannelId, handleSelectChannel]
  );

  const handleVolumeChange = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolume(clamped);
    saveVolume(clamped);
    if (clamped > 0 && muted) {
      setMuted(false);
      saveMuted(false);
    }
  }, [muted]);

  const handleSetMuted = useCallback((next: boolean) => {
    setMuted(next);
    saveMuted(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) {
        setVolume(0.85);
        saveVolume(0.85);
      }
      saveMuted(next);
      return next;
    });
  }, [volume]);

  const handleConnectionModeChange = useCallback((mode: StreamConnectionMode) => {
    setConnectionMode(mode);
    saveConnectionMode(mode);
  }, []);

  const handleImportUrl = useCallback(async (url: string, name: string) => {
    const cleanUrl = url.trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleanUrl);
    } catch {
      throw new Error('Format URL tidak valid. Pastikan diawali http:// atau https://');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Hanya URL dengan protokol http:// atau https:// yang didukung.');
    }

    const isHtmlText = (text: string): boolean => {
      const start = text.trimStart().slice(0, 64).toLowerCase();
      return start.startsWith('<!doctype') || start.startsWith('<html') || start.startsWith('<!--');
    };

    let channels: Channel[] | null = null;

    // 1. Try local Express backend endpoint first (bypasses browser CORS in server mode)
    let apiUnavailable = false;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 16000);
      let res: Response;
      try {
        res = await fetch('/api/playlist-fetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleanUrl }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const bodyText = await res.text();
      const looksJson =
        contentType.includes('application/json') ||
        bodyText.trimStart().startsWith('{');

      if (!looksJson || isHtmlText(bodyText) || res.status === 404 || res.status === 405 || res.status === 501) {
        // Static hosting (GitHub Pages / Capacitor APK) returns index.html/404.html instead of API JSON
        apiUnavailable = true;
      } else {
        let data: { error?: string; channels?: Channel[] } | null = null;
        try {
          data = JSON.parse(bodyText) as { error?: string; channels?: Channel[] };
        } catch {
          apiUnavailable = true;
        }
        if (data) {
          if (!res.ok) {
            throw new Error(data.error || `Gagal mengunduh playlist (HTTP ${res.status}).`);
          }
          if (!Array.isArray(data.channels) || data.channels.length === 0) {
            throw new Error('Tidak ada saluran valid ditemukan di playlist ini.');
          }
          channels = data.channels;
        }
      }
    } catch (err) {
      if (err instanceof Error && !apiUnavailable) {
        // Distinguish real API validation/upstream errors from network/abort unavailability
        const isNetworkErr = err.name === 'TypeError' || err.name === 'AbortError';
        if (!isNetworkErr) {
          throw err;
        }
        apiUnavailable = true;
      }
    }

    // 2. Fallback: direct client-side fetch (for GitHub Pages / standalone Android APK)
    if (!channels && apiUnavailable) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      let directRes: Response;
      try {
        directRes = await fetch(cleanUrl, {
          method: 'GET',
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error('Waktu tunggu habis saat mengunduh playlist dari URL tersebut.');
        }
        throw new Error(
          'Tidak dapat mengakses URL playlist langsung (diblokir CORS atau jaringan). Gunakan tab "Unggah File" atau "Tempel M3U".'
        );
      } finally {
        clearTimeout(timeout);
      }

      if (!directRes.ok) {
        throw new Error(`Gagal mengunduh playlist (HTTP ${directRes.status}).`);
      }

      const text = await directRes.text();
      if (text.length > 6 * 1024 * 1024) {
        throw new Error('Ukuran file playlist melebihi batas 6 MB.');
      }
      if (isHtmlText(text)) {
        throw new Error(
          'URL tersebut mengembalikan halaman web (HTML), bukan file playlist M3U. Pastikan gunakan tautan raw/langsung ke file .m3u atau .m3u8.'
        );
      }

      const parsed = parseM3U(text, 'custom');
      if (parsed.channels.length === 0) {
        throw new Error('Tidak ada saluran valid ditemukan di playlist ini.');
      }
      channels = parsed.channels;
    }

    if (!channels || channels.length === 0) {
      throw new Error('Gagal memuat playlist dari URL tersebut.');
    }

    const cleanMeta = (val: string): string =>
      val.replace(/[\r\n"]/g, ' ').trim();

    const lines = ['#EXTM3U'];
    for (const ch of channels) {
      if (!ch.url.startsWith('https://') && !ch.url.startsWith('http://')) continue;
      const safeLogo =
        ch.logo && (ch.logo.startsWith('https://') || ch.logo.startsWith('http://'))
          ? ` tvg-logo="${cleanMeta(ch.logo)}"`
          : '';
      lines.push(`#EXTINF:-1 group-title="${cleanMeta(ch.group)}"${safeLogo},${cleanMeta(ch.name)}`);
      if (ch.headers) {
        lines.push(`#EXTHTTP:${JSON.stringify(ch.headers)}`);
      }
      if (ch.licenseType && ch.clearKey && ch.clearKey.length > 0) {
        lines.push(`#KODIPROP:inputstream.adaptive.license_type=${cleanMeta(ch.licenseType)}`);
        lines.push(
          `#KODIPROP:inputstream.adaptive.license_key=${ch.clearKey
            .map((p) => `${cleanMeta(p.kid)}:${cleanMeta(p.key)}`)
            .join(',')}`
        );
      }
      lines.push(ch.url.replace(/[\r\n]/g, ''));
    }
    const entry: StoredCustomPlaylist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      rawContent: lines.join('\n'),
      addedAt: Date.now(),
    };
    setCustomPlaylists((prev) => {
      const next = [...prev, entry];
      saveCustomPlaylists(next);
      return next;
    });
  }, []);

  const handleImportText = useCallback(async (content: string, name: string) => {
    const parsed = parseM3U(content, 'custom');
    if (parsed.channels.length === 0) {
      throw new Error('Tidak ditemukan saluran valid dalam format M3U tersebut.');
    }
    const entry: StoredCustomPlaylist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      rawContent: content,
      addedAt: Date.now(),
    };
    setCustomPlaylists((prev) => {
      const next = [...prev, entry];
      saveCustomPlaylists(next);
      return next;
    });
  }, []);

  const handleDeleteCustomPlaylist = useCallback((id: string) => {
    setCustomPlaylists((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveCustomPlaylists(next);
      return next;
    });
  }, []);

  const handleScanIndonesianRadio = useCallback(async () => {
    setIsScanningRadio(true);
    setRadioScanMessage(null);
    try {
      let scanned: Channel[] | null = null;

      // Try local Express endpoint first (web server mode)
      try {
        const res = await fetch('/api/radio/indonesia?refresh=1&limit=100');
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { channels?: Channel[] };
          if (Array.isArray(data.channels) && data.channels.length > 0) {
            scanned = data.channels;
          }
        }
      } catch {
        // Fallback to direct Radio Browser API (e.g., standalone Android APK / GitHub Pages)
      }

      if (!scanned) {
        const mirrors = [
          'https://de1.api.radio-browser.info',
          'https://at1.api.radio-browser.info',
          'https://nl1.api.radio-browser.info',
        ];
        type RawRadio = {
          stationuuid?: string;
          name?: string;
          url?: string;
          url_resolved?: string;
          favicon?: string;
          state?: string;
          codec?: string;
          bitrate?: number;
          lastcheckok?: number;
        };
        let rawList: RawRadio[] | null = null;
        for (const mirror of mirrors) {
          try {
            const directRes = await fetch(
              `${mirror}/json/stations/search?countrycode=ID&hidebroken=true&order=clickcount&reverse=true&limit=100`
            );
            if (directRes.ok) {
              const ct = (directRes.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('application/json')) {
                const json = (await directRes.json()) as unknown;
                if (Array.isArray(json) && json.length > 0) {
                  rawList = json as RawRadio[];
                  break;
                }
              }
            }
          } catch {
            // Try next mirror
          }
        }
        if (!rawList) {
          throw new Error('Gagal memindai stasiun radio Indonesia.');
        }

        const seen = new Set<string>();
        scanned = [];
        for (const st of rawList) {
          if (st.lastcheckok === 0) continue;
          const streamUrl = (st.url_resolved || st.url || '').trim();
          if (!streamUrl.startsWith('https://') && !streamUrl.startsWith('http://')) continue;
          // Skip playlist wrapper files that HTML5 audio cannot play directly
          if (/\.(pls|m3u|asx|xspf)(\?|$)/i.test(streamUrl)) continue;
          if (seen.has(streamUrl)) continue;
          seen.add(streamUrl);
          const rawName = (st.name || '').trim().replace(/\s+/g, ' ');
          if (!rawName) continue;
          const state = (st.state || '').trim();
          const label =
            state && !rawName.toLowerCase().includes(state.toLowerCase())
              ? `${rawName} (${state})`
              : rawName;
          const favicon = (st.favicon || '').trim();
          scanned.push({
            id: `radio-id-${(st.stationuuid || String(scanned.length)).slice(0, 12)}`,
            number: scanned.length + 1,
            name: label,
            logo:
              favicon.startsWith('https://') || favicon.startsWith('http://')
                ? favicon
                : undefined,
            group: 'Radio Indonesia',
            url: streamUrl,
            streamType: /\.m3u8(\?|$)/i.test(streamUrl) ? 'hls' : 'audio',
            quality:
              st.bitrate && st.bitrate > 0
                ? `${st.bitrate} kbps`
                : st.codec?.toUpperCase() || undefined,
            hasDrm: false,
            isHttp: streamUrl.startsWith('http://'),
            needsProxy: false,
            source: 'custom',
          });
        }
      }

      if (scanned.length === 0) {
        throw new Error('Tidak ada stasiun radio Indonesia aktif ditemukan.');
      }

      setScannedRadio(scanned);
      saveScannedRadio(scanned);
      setSelectedCategory('Radio Indonesia');
      setStreamFilter('all');
      setSearchQuery('');
      setView('channels');
      setRadioScanMessage(
        `Berhasil memindai ${scanned.length} stasiun radio online Indonesia aktif.`
      );
      window.setTimeout(() => setRadioScanMessage(null), 6000);
    } catch (err) {
      setRadioScanMessage(
        err instanceof Error ? err.message : 'Gagal memindai radio Indonesia.'
      );
    } finally {
      setIsScanningRadio(false);
    }
  }, []);

  // Keep latest navigation/modal state accessible inside native backButton listener
  const backStateRef = useRef({ view, playlistModalOpen, exitConfirmOpen });
  useEffect(() => {
    backStateRef.current = { view, playlistModalOpen, exitConfirmOpen };
  }, [view, playlistModalOpen, exitConfirmOpen]);

  const handleBackNavigation = useCallback(() => {
    const state = backStateRef.current;
    if (state.playlistModalOpen) {
      setPlaylistModalOpen(false);
      return;
    }
    if (state.exitConfirmOpen) {
      setExitConfirmOpen(false);
      return;
    }
    if (state.view !== 'live') {
      setView('live');
      return;
    }
    setExitConfirmOpen(true);
  }, []);

  const handleConfirmExit = useCallback(() => {
    setExitConfirmOpen(false);
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.exitApp();
    }
  }, []);

  // Configure native Android StatusBar, SplashScreen, and hardware Back button
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: '#090B0F' }).catch(() => {});
    void SplashScreen.hide().catch(() => {});

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('backButton', () => {
      handleBackNavigation();
    }).then((handle) => {
      listenerHandle = handle;
    });

    return () => {
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [handleBackNavigation]);

  // Global keyboard shortcuts for fast channel surfing & Escape exit confirmation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape') {
        handleBackNavigation();
        return;
      }
      if (view !== 'live') return;
      if (e.key === 'ArrowUp' || e.key === '[') {
        e.preventDefault();
        stepChannel(-1);
      } else if (e.key === 'ArrowDown' || e.key === ']') {
        e.preventDefault();
        stepChannel(1);
      } else if (e.key.toLowerCase() === 'm') {
        handleToggleMute();
      } else if (e.key.toLowerCase() === 't') {
        setTheaterMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, stepChannel, handleToggleMute, handleBackNavigation]);

  return (
    <div className="min-h-screen flex flex-col bg-[#090B0F] text-[#F8FAFC] pb-[calc(4rem+env(safe-area-inset-bottom))]">
      {/* Clean Minimal Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/8 bg-[#090B0F]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setView('live')}
            className="relative inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group pr-2"
            aria-label="SaskaTV Beranda"
          >
            <span className="relative flex h-8 w-8 items-center justify-center shrink-0">
              <span className="saskatv-logo-sheen flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#F43F5E] via-[#E11D48] to-[#9F1239] border border-white/25">
                <Tv className="h-4 w-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]" />
              </span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="saskatv-sparkle -top-1.5 -right-1.5 h-3.5 w-3.5"
              >
                <path fill="currentColor" d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
              </svg>
            </span>

            <span className="relative font-display text-xl font-extrabold tracking-tight">
              <span className="saskatv-shimmer-saska">Saska</span>
              <span className="saskatv-shimmer-tv">TV</span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="saskatv-sparkle saskatv-sparkle-delay-1 -top-1 -right-2.5 h-3 w-3"
              >
                <path fill="currentColor" d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
              </svg>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="saskatv-sparkle saskatv-sparkle-delay-2 -bottom-0.5 left-9 h-2.5 w-2.5"
              >
                <path fill="currentColor" d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
              </svg>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPlaylistModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Playlist
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-[1600px] px-4 sm:px-6 py-5 sm:py-6">
        {loading ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="h-8 w-8 text-[#E11D48] animate-spin" />
            <p className="font-display text-base font-medium text-white">Memuat daftar saluran SaskaTV...</p>
          </div>
        ) : loadError ? (
          <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-center">
            <p className="font-display text-lg font-semibold text-white">Gagal memuat playlist</p>
            <p className="text-sm text-slate-400 max-w-md">{loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 px-4 py-2 rounded-lg bg-[#E11D48] hover:bg-[#F43F5E] text-xs font-semibold text-white cursor-pointer"
            >
              Muat Ulang Halaman
            </button>
          </div>
        ) : view === 'live' ? (
          <div className={`mx-auto w-full space-y-8 transition-all duration-200 ${theaterMode ? 'max-w-[1600px]' : 'max-w-5xl'}`}>
            <VideoPlayer
              channel={activeChannel}
              isFavorite={activeChannel ? favoritesSet.has(activeChannel.id) : false}
              onToggleFavorite={handleToggleFavorite}
              onPrevChannel={() => stepChannel(-1)}
              onNextChannel={() => stepChannel(1)}
              theaterMode={theaterMode}
              onToggleTheaterMode={() => setTheaterMode((prev) => !prev)}
              volume={volume}
              muted={muted}
              onVolumeChange={handleVolumeChange}
              onSetMuted={handleSetMuted}
              connectionMode={connectionMode}
              onConnectionModeChange={handleConnectionModeChange}
              reloadToken={reloadToken}
              onReload={() => setReloadToken((n) => n + 1)}
              alternatives={activeAlternatives}
              onSelectChannel={handleSelectChannel}
            />

            {/* Popular Indonesian Channels quick-switch rail */}
            {featuredIndonesian.length > 0 && (
              <section className="pt-6 border-t border-white/8 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Saluran Indonesia Populer
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('Indonesia Channels');
                      setView('channels');
                    }}
                    className="text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Lihat semua
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {featuredIndonesian.map((ch) => {
                    const isActive = ch.id === activeChannelId;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleSelectChannel(ch)}
                        className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-colors min-w-0 cursor-pointer ${
                          isActive
                            ? 'bg-[#E11D48]/12 border-rose-500/35 text-white'
                            : 'bg-[#11151D] border-white/8 hover:bg-[#171C26] text-slate-200'
                        }`}
                      >
                        <ChannelLogo name={ch.name} logo={ch.logo} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{ch.name}</p>
                          <p className="font-mono text-[10px] text-slate-500 tabular-nums mt-0.5">
                            Ch {String(ch.number).padStart(3, '0')}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : view === 'channels' ? (
          <div className="mx-auto w-full max-w-3xl">
            <ChannelSidebar
              channels={filteredChannels}
              categories={categories}
              activeChannelId={activeChannelId}
              favorites={favoritesSet}
              selectedCategory={selectedCategory}
              searchQuery={searchQuery}
              streamFilter={streamFilter}
              onSelectChannel={handleSelectChannel}
              onToggleFavorite={handleToggleFavorite}
              onCategoryChange={setSelectedCategory}
              onSearchChange={setSearchQuery}
              onStreamFilterChange={setStreamFilter}
              onScanRadio={handleScanIndonesianRadio}
              isScanningRadio={isScanningRadio}
              radioScanMessage={radioScanMessage}
              className="h-[calc(100vh-210px)] min-h-[460px]"
            />
          </div>
        ) : view === 'browse' ? (
          <ChannelGrid
            mode="browse"
            channels={filteredChannels}
            categories={categories}
            activeChannelId={activeChannelId}
            favorites={favoritesSet}
            selectedCategory={selectedCategory}
            searchQuery={searchQuery}
            streamFilter={streamFilter}
            onSelectChannel={handleSelectChannel}
            onToggleFavorite={handleToggleFavorite}
            onCategoryChange={setSelectedCategory}
            onSearchChange={setSearchQuery}
            onStreamFilterChange={setStreamFilter}
            onScanRadio={handleScanIndonesianRadio}
            isScanningRadio={isScanningRadio}
          />
        ) : view === 'favorites' ? (
          <ChannelGrid
            mode="favorites"
            channels={favoriteChannels}
            categories={categories}
            activeChannelId={activeChannelId}
            favorites={favoritesSet}
            selectedCategory={selectedCategory}
            searchQuery={searchQuery}
            streamFilter={streamFilter}
            onSelectChannel={handleSelectChannel}
            onToggleFavorite={handleToggleFavorite}
            onCategoryChange={setSelectedCategory}
            onSearchChange={setSearchQuery}
            onStreamFilterChange={setStreamFilter}
            onGoToBrowse={() => {
              setSelectedCategory('ALL');
              setView('browse');
            }}
          />
        ) : (
          <ChannelGrid
            mode="history"
            channels={historyChannels}
            categories={categories}
            activeChannelId={activeChannelId}
            favorites={favoritesSet}
            selectedCategory={selectedCategory}
            searchQuery={searchQuery}
            streamFilter={streamFilter}
            historyTimestamps={historyMap}
            onSelectChannel={handleSelectChannel}
            onToggleFavorite={handleToggleFavorite}
            onCategoryChange={setSelectedCategory}
            onSearchChange={setSearchQuery}
            onStreamFilterChange={setStreamFilter}
            onClearHistory={handleClearHistory}
            onGoToBrowse={() => {
              setSelectedCategory('ALL');
              setView('browse');
            }}
          />
        )}
      </main>

      <footer className="border-t border-white/8 mt-4">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-3 text-center text-xs text-slate-500">
          SaskaTV @ {new Date().getFullYear()} | Aed Studio Creative
        </div>
      </footer>

      {/* Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi utama"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#090B0F]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto max-w-xl h-16 grid grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setView(item.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-[2px] w-8 rounded-b-full bg-[#E11D48]" />
                )}
                <Icon className={`h-5 w-5 ${active ? 'text-[#E11D48]' : ''}`} />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <PlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        defaultChannelCount={defaultChannels.length}
        customPlaylists={customPlaylists}
        onImportUrl={handleImportUrl}
        onImportText={handleImportText}
        onDeleteCustomPlaylist={handleDeleteCustomPlaylist}
      />

      <ExitConfirmModal
        isOpen={exitConfirmOpen}
        onCancel={() => setExitConfirmOpen(false)}
        onConfirm={handleConfirmExit}
      />
    </div>
  );
}
