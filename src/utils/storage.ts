import type { Channel, StreamConnectionMode, WatchHistoryItem } from '../types/tv';

const KEYS = {
  favorites: 'saskatv_favorites_v1',
  history: 'saskatv_history_v1',
  lastChannel: 'saskatv_last_channel_v1',
  volume: 'saskatv_volume_v1',
  muted: 'saskatv_muted_v1',
  connectionMode: 'saskatv_connection_mode_v1',
  customPlaylists: 'saskatv_custom_playlists_v1',
  scannedRadio: 'saskatv_radio_id_v1',
} as const;

export interface StoredCustomPlaylist {
  id: string;
  name: string;
  rawContent: string;
  addedAt: number;
}

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.favorites);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  try {
    localStorage.setItem(KEYS.favorites, JSON.stringify(ids));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadHistory(): WatchHistoryItem[] {
  try {
    const raw = localStorage.getItem(KEYS.history);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WatchHistoryItem =>
        Boolean(item) &&
        typeof item.channelId === 'string' &&
        typeof item.watchedAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveHistory(items: WatchHistoryItem[]): void {
  try {
    localStorage.setItem(KEYS.history, JSON.stringify(items.slice(0, 60)));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadLastChannelId(): string | null {
  try {
    return localStorage.getItem(KEYS.lastChannel);
  } catch {
    return null;
  }
}

export function saveLastChannelId(id: string): void {
  try {
    localStorage.setItem(KEYS.lastChannel, id);
  } catch {
    // Ignore
  }
}

export function loadVolume(): number {
  try {
    const val = Number(localStorage.getItem(KEYS.volume));
    if (Number.isFinite(val) && val >= 0 && val <= 1) return val;
    return 0.85;
  } catch {
    return 0.85;
  }
}

export function saveVolume(volume: number): void {
  try {
    localStorage.setItem(KEYS.volume, String(Math.max(0, Math.min(1, volume))));
  } catch {
    // Ignore
  }
}

export function loadMuted(): boolean {
  try {
    return localStorage.getItem(KEYS.muted) === '1';
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(KEYS.muted, muted ? '1' : '0');
  } catch {
    // Ignore
  }
}

export function loadConnectionMode(): StreamConnectionMode {
  try {
    const val = localStorage.getItem(KEYS.connectionMode);
    if (val === 'auto' || val === 'proxy' || val === 'direct') return val;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveConnectionMode(mode: StreamConnectionMode): void {
  try {
    localStorage.setItem(KEYS.connectionMode, mode);
  } catch {
    // Ignore
  }
}

export function loadCustomPlaylists(): StoredCustomPlaylist[] {
  try {
    const raw = localStorage.getItem(KEYS.customPlaylists);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredCustomPlaylist =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.rawContent === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomPlaylists(items: StoredCustomPlaylist[]): void {
  try {
    localStorage.setItem(KEYS.customPlaylists, JSON.stringify(items));
  } catch {
    // Ignore if playlist exceeds localStorage quota
  }
}

export function loadScannedRadio(): Channel[] {
  try {
    const raw = localStorage.getItem(KEYS.scannedRadio);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Channel =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.url === 'string' &&
          (item.url.startsWith('https://') || item.url.startsWith('http://'))
      )
      .map((item) => ({
        ...item,
        logo:
          typeof item.logo === 'string' &&
          (item.logo.startsWith('https://') || item.logo.startsWith('http://'))
            ? item.logo
            : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveScannedRadio(channels: Channel[]): void {
  try {
    localStorage.setItem(KEYS.scannedRadio, JSON.stringify(channels.slice(0, 120)));
  } catch {
    // Ignore storage quota issues
  }
}
