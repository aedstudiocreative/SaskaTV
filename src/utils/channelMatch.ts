import type { Channel } from '../types/tv';

const STRIP_SUFFIX_RE =
  /\s*(\([^)]*\)|\[[^\]]*\]|\b(hd|sd|fhd|uhd|4k|1080p?|720p?|480p?|360p?|backup|alt|live|tv|channel|feed|vision\+?|denstv)\b)\s*/gi;

export function normalizeChannelName(name: string): string {
  return name
    .toLowerCase()
    .replace(STRIP_SUFFIX_RE, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Finds alternative mirror streams in the playlist that likely carry the same channel.
 * Prioritizes non-DRM HLS streams and HTTPS streams for best browser compatibility.
 */
export function findAlternativeChannels(
  active: Channel,
  allChannels: Channel[],
  maxResults = 3
): Channel[] {
  const base = normalizeChannelName(active.name);
  if (base.length < 2) return [];

  const matches: { ch: Channel; score: number }[] = [];
  for (const ch of allChannels) {
    if (ch.id === active.id || ch.url === active.url) continue;
    const candidate = normalizeChannelName(ch.name);
    if (!candidate) continue;

    const exact = candidate === base;
    const prefixMatch =
      !exact &&
      base.length >= 4 &&
      (candidate.startsWith(base + ' ') || base.startsWith(candidate + ' '));

    if (!exact && !prefixMatch) continue;

    let score = exact ? 100 : 60;
    if (ch.streamType === 'hls') score += 20;
    if (!ch.hasDrm) score += 15;
    if (!ch.isHttp) score += 10;
    if (!ch.needsProxy) score += 5;

    matches.push({ ch, score });
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map((m) => m.ch);
}
