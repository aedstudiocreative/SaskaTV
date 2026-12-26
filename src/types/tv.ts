export type StreamType = 'hls' | 'dash' | 'ts' | 'audio' | 'other';

export interface ClearKeyPair {
  kid: string;
  key: string;
}

export interface Channel {
  id: string;
  number: number;
  name: string;
  tvgId?: string;
  logo?: string;
  group: string;
  url: string;
  streamType: StreamType;
  quality?: string;
  headers?: Record<string, string>;
  clearKey?: ClearKeyPair[];
  licenseType?: string;
  hasDrm: boolean;
  isHttp: boolean;
  needsProxy: boolean;
  source: 'default' | 'custom';
}

export interface CategorySummary {
  name: string;
  count: number;
}

export interface ParsedPlaylist {
  epgUrl?: string;
  channels: Channel[];
  categories: CategorySummary[];
  updatedAt: string;
}

export interface WatchHistoryItem {
  channelId: string;
  watchedAt: number;
}

export type AppView = 'live' | 'channels' | 'browse' | 'favorites' | 'history';

export type StreamConnectionMode = 'auto' | 'proxy' | 'direct';
