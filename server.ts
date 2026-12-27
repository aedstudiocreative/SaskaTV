import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { parseM3U } from './src/utils/m3uParser.ts';
import type { Channel, ParsedPlaylist } from './src/types/tv.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const PLAYLIST_PATH = path.resolve(__dirname, 'public/assets/aistudio/dhanytv_cccbcbad.m3u');
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ALLOWED_FORWARD_HEADERS = new Set([
  'referer',
  'origin',
  'user-agent',
  'usersessiontoken',
  'range',
  'accept',
]);

let cachedPlaylist: ParsedPlaylist | null = null;
let channelHeaderMap = new Map<string, Record<string, string>>();

function loadPlaylist(): ParsedPlaylist {
  if (cachedPlaylist) return cachedPlaylist;
  try {
    const raw = fs.readFileSync(PLAYLIST_PATH, 'utf8');
    const parsed = parseM3U(raw, 'default');
    channelHeaderMap = new Map<string, Record<string, string>>();
    for (const ch of parsed.channels) {
      if (ch.headers) {
        channelHeaderMap.set(ch.id, ch.headers);
      }
    }
    cachedPlaylist = parsed;
    return parsed;
  } catch (err) {
    console.error('Failed to load default playlist:', err);
    return {
      channels: [],
      categories: [],
      updatedAt: new Date().toISOString(),
    };
  }
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local
  }
  if (lower.startsWith('ff')) return true; // Multicast
  if (lower.startsWith('::ffff:')) {
    const v4 = lower.slice(7);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) return isPrivateIpv6(ip);
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol HTTP dan HTTPS yang diizinkan.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Alamat tujuan tidak diizinkan.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('Alamat jaringan privat tidak diizinkan.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Domain tidak dapat diresolusi.');
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('Alamat tujuan berada di jaringan privat.');
    }
  }
  return parsed;
}

function sanitizeCustomHeaders(raw: unknown): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return safe;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string') continue;
    const lower = key.toLowerCase();
    if (!ALLOWED_FORWARD_HEADERS.has(lower)) continue;
    // Strip CR/LF to prevent header injection
    const cleaned = value.replace(/[\r\n]/g, '').trim();
    if (!cleaned || cleaned.length > 2048) continue;
    safe[key] = cleaned;
  }
  return safe;
}

function buildProxyUrl(targetUrl: string, channelId?: string): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (channelId) {
    params.set('channelId', channelId);
  }
  return `/api/proxy?${params.toString()}`;
}

function rewriteM3u8Manifest(
  manifest: string,
  baseUrl: string,
  channelId?: string
): string {
  const resolveAndProxy = (ref: string): string => {
    const trimmed = ref.trim();
    if (!trimmed || trimmed.startsWith('data:')) return trimmed;
    try {
      const absolute = new URL(trimmed, baseUrl).toString();
      if (!absolute.startsWith('http://') && !absolute.startsWith('https://')) {
        return trimmed;
      }
      return buildProxyUrl(absolute, channelId);
    } catch {
      return trimmed;
    }
  };

  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => {
          return `URI="${resolveAndProxy(uri)}"`;
        });
      }
      return resolveAndProxy(trimmed);
    })
    .join('\n');
}

async function fetchWithValidatedRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  maxRedirects = 5
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertPublicHttpUrl(currentUrl);
    const response = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal,
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: safeUrl.toString() };
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }
    return { response, finalUrl: safeUrl.toString() };
  }
  throw new Error('Terlalu banyak pengalihan URL.');
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Warm playlist cache at startup
  const initial = loadPlaylist();
  console.log(`SaskaTV loaded ${initial.channels.length} channels across ${initial.categories.length} groups`);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', channels: loadPlaylist().channels.length });
  });

  app.get('/api/channels', (_req: Request, res: Response) => {
    const playlist = loadPlaylist();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(playlist);
  });

  // Live Auto Scan for Indonesian online radio stations via public Radio Browser API
  let radioCache: { channels: Channel[]; fetchedAt: number } | null = null;
  const RADIO_MIRRORS = [
    'https://de1.api.radio-browser.info',
    'https://at1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
  ];

  app.get('/api/radio/indonesia', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1';
    const rawState = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const limitParam = Math.min(120, Math.max(10, Number(req.query.limit) || 100));

    if (
      !forceRefresh &&
      !rawState &&
      radioCache &&
      Date.now() - radioCache.fetchedAt < 5 * 60 * 1000
    ) {
      res.json({
        channels: radioCache.channels.slice(0, limitParam),
        cached: true,
        scannedAt: new Date(radioCache.fetchedAt).toISOString(),
      });
      return;
    }

    const params = new URLSearchParams({
      countrycode: 'ID',
      hidebroken: 'true',
      order: 'clickcount',
      reverse: 'true',
      limit: String(limitParam),
    });
    if (rawState) {
      params.set('state', rawState);
    }

    interface RadioStationRaw {
      stationuuid?: string;
      name?: string;
      url?: string;
      url_resolved?: string;
      favicon?: string;
      state?: string;
      codec?: string;
      bitrate?: number;
      tags?: string;
      lastcheckok?: number;
    }

    let stations: RadioStationRaw[] | null = null;
    for (const mirror of RADIO_MIRRORS) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(`${mirror}/json/stations/search?${params.toString()}`, {
          headers: {
            'User-Agent': 'SaskaTV/1.0',
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (resp.ok) {
          const json = (await resp.json()) as unknown;
          if (Array.isArray(json)) {
            stations = json as RadioStationRaw[];
            break;
          }
        }
      } catch {
        // Try next mirror
      } finally {
        clearTimeout(timeout);
      }
    }

    if (!stations) {
      res.status(502).json({ error: 'Server pemindai radio Indonesia sedang tidak dapat dijangkau.' });
      return;
    }

    const seenUrls = new Set<string>();
    const channels: Channel[] = [];
    for (const st of stations) {
      if (st.lastcheckok === 0) continue;
      const streamUrl = (st.url_resolved || st.url || '').trim();
      if (!streamUrl.startsWith('https://') && !streamUrl.startsWith('http://')) continue;
      // Skip playlist wrapper files that HTML5 audio cannot stream directly
      if (/\.(pls|m3u|asx|xspf)(\?|$)/i.test(streamUrl)) continue;
      if (seenUrls.has(streamUrl)) continue;
      seenUrls.add(streamUrl);

      const rawName = (st.name || '').trim().replace(/\s+/g, ' ');
      if (!rawName) continue;

      const state = (st.state || '').trim();
      const label = state && !rawName.toLowerCase().includes(state.toLowerCase())
        ? `${rawName} (${state})`
        : rawName;

      const favicon = (st.favicon || '').trim();
      const safeLogo = favicon.startsWith('https://') || favicon.startsWith('http://')
        ? favicon
        : undefined;

      const quality =
        st.bitrate && st.bitrate > 0
          ? `${st.bitrate} kbps`
          : st.codec
            ? st.codec.toUpperCase()
            : undefined;

      const isHttp = streamUrl.startsWith('http://');
      const isHls = /\.m3u8(\?|$)/i.test(streamUrl);
      const idSuffix = (st.stationuuid || String(channels.length)).slice(0, 12);

      channels.push({
        id: `radio-id-${idSuffix}`,
        number: channels.length + 1,
        name: label,
        tvgId: st.tags || state || undefined,
        logo: safeLogo,
        group: 'Radio Indonesia',
        url: streamUrl,
        streamType: isHls ? 'hls' : 'audio',
        quality,
        hasDrm: false,
        isHttp,
        needsProxy: isHttp,
        source: 'custom',
      });
    }

    if (!rawState) {
      radioCache = { channels, fetchedAt: Date.now() };
    }

    res.json({
      channels,
      cached: false,
      scannedAt: new Date().toISOString(),
    });
  });

  // Safe remote M3U importer (prevents CORS issues when users add external playlist URLs)
  app.post('/api/playlist-fetch', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Masukkan URL playlist M3U.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const { response } = await fetchWithValidatedRedirects(
        rawUrl,
        { 'User-Agent': DEFAULT_UA, Accept: '*/*' },
        controller.signal
      );

      if (!response.ok) {
        res.status(502).json({ error: `Gagal mengunduh playlist (HTTP ${response.status}).` });
        return;
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > 6 * 1024 * 1024) {
        res.status(413).json({ error: 'Ukuran file playlist melebihi batas 6 MB.' });
        return;
      }

      const text = await response.text();
      if (text.length > 6 * 1024 * 1024) {
        res.status(413).json({ error: 'Ukuran file playlist melebihi batas 6 MB.' });
        return;
      }

      const start = text.trimStart().slice(0, 64).toLowerCase();
      if (start.startsWith('<!doctype') || start.startsWith('<html')) {
        res.status(422).json({
          error:
            'URL tersebut mengembalikan halaman web (HTML), bukan file playlist M3U. Gunakan tautan raw/langsung ke file .m3u atau .m3u8.',
        });
        return;
      }

      const parsed = parseM3U(text, 'custom');
      if (parsed.channels.length === 0) {
        res.status(422).json({ error: 'Tidak ada saluran valid ditemukan di playlist ini.' });
        return;
      }
      res.json(parsed);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        res.status(504).json({ error: 'Waktu tunggu habis saat mengunduh playlist dari URL tersebut.' });
        return;
      }
      const message = err instanceof Error ? err.message : 'Gagal memuat playlist.';
      res.status(400).json({ error: message });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Streaming proxy with SSRF protection, custom upstream headers, and HLS manifest rewriting
  app.get('/api/proxy', async (req: Request, res: Response) => {
    const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const channelId = typeof req.query.channelId === 'string' ? req.query.channelId.trim() : '';

    if (!targetUrl) {
      res.status(400).json({ error: 'Parameter url wajib diisi.' });
      return;
    }

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Accept: '*/*',
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    };

    // Attach trusted headers from the parsed bundled playlist if channelId matches
    if (channelId && channelHeaderMap.has(channelId)) {
      const trusted = sanitizeCustomHeaders(channelHeaderMap.get(channelId));
      Object.assign(upstreamHeaders, trusted);
    }

    if (typeof req.headers.range === 'string') {
      upstreamHeaders['Range'] = req.headers.range;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    req.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const { response, finalUrl } = await fetchWithValidatedRedirects(
        targetUrl,
        upstreamHeaders,
        controller.signal
      );

      clearTimeout(timeout);

      const contentType = response.headers.get('content-type') || '';
      const lowerUrl = finalUrl.toLowerCase();
      const isM3u8 =
        contentType.toLowerCase().includes('mpegurl') ||
        lowerUrl.includes('.m3u8');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (!response.ok) {
        res.status(response.status).send(`Upstream error: ${response.status}`);
        return;
      }

      if (isM3u8) {
        const text = await response.text();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteM3u8Manifest(
            text,
            finalUrl,
            channelId || undefined
          );
          res.status(200);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.send(rewritten);
          return;
        }
        res.status(200);
        res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
        res.send(text);
        return;
      }

      res.status(response.status);
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      const contentLength = response.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = response.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = response.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      if (!response.body) {
        res.end();
        return;
      }

      // Stream binary segments cleanly without buffering full video chunks in RAM
      const nodeStream = Readable.fromWeb(
        response.body as unknown as import('node:stream/web').ReadableStream
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      clearTimeout(timeout);
      if (!res.headersSent) {
        const msg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Koneksi ke server siaran habis waktu.'
            : err instanceof Error
              ? err.message
              : 'Gagal memuat siaran.';
        res.status(502).json({ error: msg });
      } else {
        res.end();
      }
    }
  });

  // Expose helper check for channel type usage
  app.get('/api/channels/:id', (req: Request, res: Response) => {
    const ch: Channel | undefined = loadPlaylist().channels.find(
      (item) => item.id === req.params.id
    );
    if (!ch) {
      res.status(404).json({ error: 'Saluran tidak ditemukan.' });
      return;
    }
    res.json(ch);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SaskaTV running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
