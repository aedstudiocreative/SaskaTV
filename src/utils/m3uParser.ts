import type { CategorySummary, Channel, ClearKeyPair, ParsedPlaylist, StreamType } from '../types/tv.ts';

const PRIORITY_GROUPS: string[] = [
  'Indonesia Channels',
  'Nasional',
  'TVRI',
  'Local Channels',
  'Indonesian Entertainment & Movies',
  'Sports',
  'WorldCup 2026',
  'News',
  'Premium Movies',
  'HBO Group',
  'Kids',
  'Animation & Anime',
  'Documentary',
  'Entertainment',
  'Series',
  'Music',
  'Family',
  'Moslem Channel',
  'Religious',
  'VOD INDO',
  'Internet Radio',
  'General',
  'International',
  'Malaysia',
  'Singapore',
  'Brunei',
  'Thailand',
  'Vietnam',
  'Philippines',
  'Japan',
  'Korea',
  'China',
  'Hong Kong',
  'India',
  'Australia',
  'United Kingdom',
  'United States',
  'Canada',
  'Germany',
  'France',
  'Italy',
  'Spain',
  'Turkey',
  'Saudi Arabia',
  'UAE & Arab',
  'Qatar',
  'Egypt',
  'Brazil',
  'Argentina',
];

const AUDIO_EXT_RE = /\.(mp3|aac|aacp|ogg|m4a|flac|opus)(\?|$)/i;
const AUDIO_HOST_RE = /(radiojar|revma\.com|zeno\.fm|streamtheworld|icecast|shoutcast|somafm)/i;

function normalizeLogoUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return undefined;
}

function inferQuality(name: string): string | undefined {
  if (/\b4K\b|\bUHD\b/i.test(name)) return '4K';
  if (/\bFHD\b|\b1080p?\b/i.test(name)) return '1080p';
  if (/\b720p?\b/i.test(name)) return '720p';
  if (/\bHD\b/i.test(name)) return 'HD';
  if (/\b480p?\b/i.test(name)) return '480p';
  if (/\b360p?\b/i.test(name)) return '360p';
  return undefined;
}

function inferStreamType(
  url: string,
  group: string,
  manifestHint?: string
): StreamType {
  const lower = url.toLowerCase();
  const hint = (manifestHint || '').toLowerCase();
  if (hint === 'dash' || hint === 'mpd' || /\.mpd(\?|$)/i.test(lower)) {
    return 'dash';
  }
  if (hint === 'hls' || /\.m3u8(\?|$)/i.test(lower) || lower.includes('/hls/')) {
    return 'hls';
  }
  if (/\.ts(\?|$)/i.test(lower)) {
    return 'ts';
  }
  if (
    group.toLowerCase().includes('radio') ||
    AUDIO_EXT_RE.test(lower) ||
    AUDIO_HOST_RE.test(lower)
  ) {
    return 'audio';
  }
  return 'other';
}

function parseClearKey(raw: string): ClearKeyPair[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Support comma-separated hex kid:key pairs
  if (/^[0-9a-fA-F]+:[0-9a-fA-F]+/.test(trimmed)) {
    const pairs: ClearKeyPair[] = [];
    for (const part of trimmed.split(',')) {
      const [kid, key] = part.trim().split(':');
      if (kid && key && /^[0-9a-fA-F]{16,}$/.test(kid) && /^[0-9a-fA-F]{16,}$/.test(key)) {
        pairs.push({ kid: kid.toLowerCase(), key: key.toLowerCase() });
      }
    }
    return pairs.length > 0 ? pairs : undefined;
  }

  return undefined;
}

function mergeHeader(
  target: Record<string, string>,
  rawKey: string,
  rawVal: string
): void {
  const val = rawVal.trim();
  if (!val) return;
  const k = rawKey.trim().toLowerCase();
  if (k === 'referer' || k === 'referrer' || k === 'http-referrer') {
    target['Referer'] = val;
  } else if (k === 'origin' || k === 'http-origin') {
    target['Origin'] = val;
  } else if (k === 'user-agent' || k === 'http-user-agent') {
    target['User-Agent'] = val;
  } else if (k === 'usersessiontoken') {
    target['userSessionToken'] = val;
  }
}

function parsePipeHeaders(
  segment: string,
  headers: Record<string, string>
): { licenseType?: string; licenseKey?: string } {
  const out: { licenseType?: string; licenseKey?: string } = {};
  const parts = segment.split(/[|&]/);
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    let val = rawVal;
    try {
      val = decodeURIComponent(rawVal);
    } catch {
      // Keep raw value if percent-encoding is malformed
    }
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'license_type') {
      out.licenseType = val;
    } else if (lowerKey === 'license_key') {
      out.licenseKey = val;
    } else {
      mergeHeader(headers, key, val);
    }
  }
  return out;
}

const ATTR_REGEX_MAP: Record<string, RegExp> = {
  'url-tvg': /url-tvg="([^"]*)"/i,
  'x-tvg-url': /x-tvg-url="([^"]*)"/i,
  'tvg-name': /tvg-name="([^"]*)"/i,
  'tvg-id': /tvg-id="([^"]*)"/i,
  'tvg-logo': /tvg-logo="([^"]*)"/i,
  'group-title': /group-title="([^"]*)"/i,
};

function extractAttr(line: string, attr: string): string | undefined {
  const re = ATTR_REGEX_MAP[attr];
  if (!re) return undefined;
  const match = line.match(re);
  return match ? match[1].trim() : undefined;
}

function hashId(seed: string, index: number): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ch-${(h >>> 0).toString(36)}-${index}`;
}

export function sortCategories(counts: Map<string, number>): CategorySummary[] {
  const priorityMap = new Map<string, number>();
  PRIORITY_GROUPS.forEach((name, idx) => priorityMap.set(name, idx));

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => {
      const pa = priorityMap.has(a.name) ? (priorityMap.get(a.name) as number) : 999;
      const pb = priorityMap.has(b.name) ? (priorityMap.get(b.name) as number) : 999;
      if (pa !== pb) return pa - pb;
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });
}

export function parseM3U(
  content: string,
  source: 'default' | 'custom' = 'default'
): ParsedPlaylist {
  const lines = content.split(/\r?\n/);
  let epgUrl: string | undefined;

  const channels: Channel[] = [];
  const categoryCounts = new Map<string, number>();

  let currentExtinf: {
    name: string;
    tvgId?: string;
    logo?: string;
    group: string;
  } | null = null;
  let currentHeaders: Record<string, string> = {};
  let currentManifestHint: string | undefined;
  let currentLicenseType: string | undefined;
  let currentLicenseKey: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      epgUrl = extractAttr(line, 'url-tvg') || extractAttr(line, 'x-tvg-url');
      continue;
    }

    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.lastIndexOf(',');
      const rawTitle = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : '';
      const tvgName = extractAttr(line, 'tvg-name');
      const tvgId = extractAttr(line, 'tvg-id');
      const tvgLogo = normalizeLogoUrl(extractAttr(line, 'tvg-logo'));
      const rawGroup = extractAttr(line, 'group-title');
      const group = rawGroup && rawGroup.length > 0 ? rawGroup : 'Lainnya';
      const name = rawTitle || tvgName || `Channel ${channels.length + 1}`;

      currentExtinf = { name, tvgId, logo: tvgLogo, group };
      currentHeaders = {};
      currentManifestHint = undefined;
      currentLicenseType = undefined;
      currentLicenseKey = undefined;
      continue;
    }

    if (line.startsWith('#EXTHTTP:')) {
      const jsonText = line.slice('#EXTHTTP:'.length).trim();
      try {
        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') {
            mergeHeader(currentHeaders, k, v);
          }
        }
      } catch {
        // Ignore malformed JSON header directive
      }
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length).trim();
      const eqIdx = opt.indexOf('=');
      if (eqIdx !== -1) {
        const k = opt.slice(0, eqIdx);
        const v = opt.slice(eqIdx + 1);
        mergeHeader(currentHeaders, k, v);
      }
      continue;
    }

    if (line.startsWith('#KODIPROP:')) {
      const prop = line.slice('#KODIPROP:'.length).trim();
      const eqIdx = prop.indexOf('=');
      if (eqIdx !== -1) {
        const k = prop.slice(0, eqIdx).trim().toLowerCase();
        const v = prop.slice(eqIdx + 1).trim();
        if (k === 'inputstream.adaptive.manifest_type') {
          currentManifestHint = v;
        } else if (k === 'inputstream.adaptive.license_type') {
          currentLicenseType = v;
        } else if (k === 'inputstream.adaptive.license_key') {
          currentLicenseKey = v;
        } else if (k === 'inputstream.adaptive.stream_headers') {
          const parsedInline = parsePipeHeaders(v, currentHeaders);
          if (parsedInline.licenseType) currentLicenseType = parsedInline.licenseType;
          if (parsedInline.licenseKey) currentLicenseKey = parsedInline.licenseKey;
        }
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (currentExtinf && (line.startsWith('http://') || line.startsWith('https://'))) {
      let cleanUrl = line;
      const pipeIdx = line.indexOf('|');
      if (pipeIdx !== -1) {
        cleanUrl = line.slice(0, pipeIdx).trim();
        const extra = line.slice(pipeIdx + 1);
        const parsedInline = parsePipeHeaders(extra, currentHeaders);
        if (parsedInline.licenseType) currentLicenseType = parsedInline.licenseType;
        if (parsedInline.licenseKey) currentLicenseKey = parsedInline.licenseKey;
      }

      try {
        // Validate URL syntax
        const parsedUrl = new URL(cleanUrl);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          currentExtinf = null;
          continue;
        }
      } catch {
        currentExtinf = null;
        continue;
      }

      const streamType = inferStreamType(cleanUrl, currentExtinf.group, currentManifestHint);
      const clearKey = currentLicenseKey ? parseClearKey(currentLicenseKey) : undefined;
      const hasDrm = Boolean(currentLicenseType || clearKey);
      const isHttp = cleanUrl.startsWith('http://');
      const headerEntries = Object.keys(currentHeaders);
      const hasHeaders = headerEntries.length > 0;
      const needsProxy = isHttp || hasHeaders;

      const idx = channels.length;
      const channel: Channel = {
        id: `${source === 'custom' ? 'u-' : ''}${hashId(`${currentExtinf.name}|${cleanUrl}`, idx)}`,
        number: idx + 1,
        name: currentExtinf.name,
        tvgId: currentExtinf.tvgId,
        logo: currentExtinf.logo,
        group: currentExtinf.group,
        url: cleanUrl,
        streamType,
        quality: inferQuality(currentExtinf.name),
        headers: hasHeaders ? { ...currentHeaders } : undefined,
        clearKey,
        licenseType: currentLicenseType,
        hasDrm,
        isHttp,
        needsProxy,
        source,
      };

      channels.push(channel);
      categoryCounts.set(channel.group, (categoryCounts.get(channel.group) || 0) + 1);
      currentExtinf = null;
      currentHeaders = {};
      currentManifestHint = undefined;
      currentLicenseType = undefined;
      currentLicenseKey = undefined;
    }
  }

  return {
    epgUrl,
    channels,
    categories: sortCategories(categoryCounts),
    updatedAt: new Date().toISOString(),
  };
}
