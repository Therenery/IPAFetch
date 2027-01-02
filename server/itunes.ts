import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ServerConfig } from './config.js';
import {
  MemoryCache,
  RateLimiter,
  getClientIp,
  validateOrigin,
} from './security.js';

export type AppStoreCountry = 'cn' | 'us' | 'hk' | 'jp';

export interface AppStoreAppRecord {
  id: string;
  bundleId: string;
  name: string;
  developer: string;
  iconUrl: string;
  category: string;
  country: AppStoreCountry;
  version: string;
  description: string;
  fileSizeBytes: number;
  storeUrl: string;
  priceLabel: string;
  rank?: number;
}

export interface ITunesCacheEntry {
  status: number;
  body: Uint8Array;
  contentType: string;
}

const ALLOWED_COUNTRIES = new Set<string>(['cn', 'us', 'hk', 'jp']);
const ALLOWED_GENRES = new Set<string>(['all', '6014', '6002', '6005', '6016', '6007', '6008']);
const ITUNES_BASE = 'https://itunes.apple.com';
const UPSTREAM_TIMEOUT_MS = 15000;
const APP_ID_PATTERN = /^\d{4,15}$/;

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  origin?: string | null,
  extraHeaders?: Record<string, string>
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

function parseGenre(raw: string | null): string | null {
  const normalized = (raw || 'all').trim().toLowerCase();
  if (!ALLOWED_GENRES.has(normalized)) {
    return null;
  }
  return normalized;
}

function parseCountry(raw: string | null): AppStoreCountry | null {
  const normalized = (raw || 'cn').trim().toLowerCase();
  if (!ALLOWED_COUNTRIES.has(normalized)) {
    return null;
  }
  return normalized as AppStoreCountry;
}

function clampLimit(raw: string | null, fallback: number, max: number): number {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) {
    return fallback;
  }
  return Math.min(n, max);
}

function upgradeIconUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed.startsWith('http')) {
    return '';
  }
  return trimmed.replace(/\/\d+x\d+bb\./i, '/256x256bb.');
}

function normalizeRssEntry(entry: Record<string, unknown>, country: AppStoreCountry, rank: number): AppStoreAppRecord | null {
  const idObj = entry.id as Record<string, unknown> | undefined;
  const attrs = (idObj?.attributes ?? {}) as Record<string, unknown>;
  const id = String(attrs['im:id'] ?? '').trim();
  const bundleId = String(attrs['im:bundleId'] ?? '').trim();
  const nameObj = entry['im:name'] as Record<string, unknown> | undefined;
  const name = String(nameObj?.label ?? '').trim();
  if (!id || !name) {
    return null;
  }

  const artistObj = entry['im:artist'] as Record<string, unknown> | undefined;
  const summaryObj = entry.summary as Record<string, unknown> | undefined;
  const categoryObj = entry.category as Record<string, unknown> | undefined;
  const categoryAttrs = (categoryObj?.attributes ?? {}) as Record<string, unknown>;
  const priceObj = entry['im:price'] as Record<string, unknown> | undefined;
  const priceLabel = String(priceObj?.label ?? '免费').trim() || '免费';
  const images = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
  const lastImg = images[images.length - 1] as Record<string, unknown> | undefined;
  const iconUrl = upgradeIconUrl(String(lastImg?.label ?? ''));
  const linkObj = entry.link as Record<string, unknown> | undefined;
  const linkAttrs = (linkObj?.attributes ?? {}) as Record<string, unknown>;
  const storeUrl = String(linkAttrs.href ?? `https://apps.apple.com/${country}/app/id${id}`).trim();

  return {
    id,
    bundleId,
    name,
    developer: String(artistObj?.label ?? '未知开发者').trim(),
    iconUrl,
    category: String(categoryAttrs.label ?? '应用').trim(),
    country,
    version: '',
    description: String(summaryObj?.label ?? '').trim(),
    fileSizeBytes: 0,
    storeUrl,
    priceLabel,
    rank,
  };
}

function normalizeLookupItem(item: Record<string, unknown>, country: AppStoreCountry): AppStoreAppRecord | null {
  const id = String(item.trackId ?? '').trim();
  const name = String(item.trackName ?? '').trim();
  if (!id || !name) {
    return null;
  }
  const sizeNum = Number.parseInt(String(item.fileSizeBytes ?? '0'), 10);
  const priceLabel =
    typeof item.formattedPrice === 'string' && item.formattedPrice.trim()
      ? item.formattedPrice.trim()
      : '免费';

  return {
    id,
    bundleId: String(item.bundleId ?? '').trim(),
    name,
    developer: String(item.artistName ?? '未知开发者').trim(),
    iconUrl: upgradeIconUrl(String(item.artworkUrl512 ?? item.artworkUrl100 ?? item.artworkUrl60 ?? '')),
    category: String(item.primaryGenreName ?? '应用').trim(),
    country,
    version: String(item.version ?? '').trim(),
    description: String(item.description ?? '').trim(),
    fileSizeBytes: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : 0,
    storeUrl: String(item.trackViewUrl ?? `https://apps.apple.com/${country}/app/id${id}`).trim(),
    priceLabel,
  };
}

async function fetchAppleJson(
  upstreamUrl: string,
  version: string
): Promise<Record<string, unknown>> {
  const response = await fetch(upstreamUrl, {
    method: 'GET',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    headers: {
      'User-Agent': `IPAFetch-Gateway/${version}`,
      Accept: 'application/json,text/javascript,*/*',
    },
  });
  if (!response.ok) {
    throw new Error(`上游返回 HTTP ${response.status}`);
  }
  const rawText = await response.text();
  return JSON.parse(rawText) as Record<string, unknown>;
}

const ALLOWED_CACHE_PARAMS = ['country', 'entity', 'genre', 'id', 'limit', 'term'];

export function buildITunesCacheKey(subPath: string, params: URLSearchParams): string {
  const normalized = new URLSearchParams();
  for (const key of ALLOWED_CACHE_PARAMS) {
    const val = params.get(key);
    if (val !== null && val.trim() !== '') {
      normalized.set(key, val.trim());
    }
  }
  return `${subPath}:${normalized.toString()}`;
}

export async function handleITunesRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  config: ServerConfig,
  limiter: RateLimiter,
  cache: MemoryCache<ITunesCacheEntry>
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: '仅支持 GET 请求' });
    return;
  }

  const originResult = validateOrigin(req, config);
  if (!originResult.allowed || !originResult.origin) {
    sendJson(res, 403, { error: '请求来源未在允许列表中' });
    return;
  }
  const origin = originResult.origin;

  const clientIp = getClientIp(req, config.trustProxy, config.trustedProxies);
  if (!limiter.allow(clientIp)) {
    sendJson(res, 429, { error: '请求过于频繁，请稍后再试' }, origin);
    return;
  }

  const subPath = url.pathname.slice('/api/itunes'.length).replace(/\/+$/, '');
  const country = parseCountry(url.searchParams.get('country'));
  if (!country) {
    sendJson(res, 400, { error: '仅支持 cn、us、hk、jp 地区代码' }, origin);
    return;
  }

  const cacheKey = buildITunesCacheKey(subPath, url.searchParams);
  const cached = cache.get(cacheKey);
  if (cached) {
    res.writeHead(cached.status, {
      'Content-Type': cached.contentType,
      'Cache-Control': 'public, max-age=600',
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'X-Cache': 'HIT',
    });
    res.end(cached.body);
    return;
  }

  let payload: unknown;
  try {
    if (subPath === '/top') {
      const limit = clampLimit(url.searchParams.get('limit'), 100, 100);
      const genre = parseGenre(url.searchParams.get('genre'));
      if (!genre) {
        sendJson(res, 400, { error: '不支持的榜单分类代码 genre' }, origin);
        return;
      }
      const genreSegment = genre === 'all' ? '' : `/genre=${genre}`;
      const upstream = `${ITUNES_BASE}/${country}/rss/topfreeapplications/limit=${limit}${genreSegment}/json`;
      const data = await fetchAppleJson(upstream, config.version);
      const feed = (data.feed ?? {}) as Record<string, unknown>;
      const rawEntries = Array.isArray(feed.entry) ? feed.entry : [];
      const apps: AppStoreAppRecord[] = [];
      rawEntries.forEach((raw, idx) => {
        if (raw && typeof raw === 'object') {
          const parsed = normalizeRssEntry(raw as Record<string, unknown>, country, idx + 1);
          if (parsed) apps.push(parsed);
        }
      });
      payload = { country, genre, total: apps.length, apps };
    } else if (subPath === '/search') {
      const term = (url.searchParams.get('term') || '').trim();
      if (!term) {
        sendJson(res, 400, { error: '缺少搜索关键词 term' }, origin);
        return;
      }
      const limit = clampLimit(url.searchParams.get('limit'), 25, 50);
      const upstream = `${ITUNES_BASE}/search?term=${encodeURIComponent(term)}&country=${country}&entity=software&limit=${limit}`;
      const data = await fetchAppleJson(upstream, config.version);
      const results = Array.isArray(data.results) ? data.results : [];
      const apps: AppStoreAppRecord[] = [];
      for (const raw of results) {
        if (raw && typeof raw === 'object') {
          const parsed = normalizeLookupItem(raw as Record<string, unknown>, country);
          if (parsed) apps.push(parsed);
        }
      }
      payload = { country, term, total: apps.length, apps };
    } else if (subPath === '/lookup') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!APP_ID_PATTERN.test(id)) {
        sendJson(res, 400, { error: '无效的数字 App ID' }, origin);
        return;
      }
      const upstream = `${ITUNES_BASE}/lookup?id=${encodeURIComponent(id)}&country=${country}`;
      const data = await fetchAppleJson(upstream, config.version);
      const results = Array.isArray(data.results) ? data.results : [];
      const first = results[0] && typeof results[0] === 'object'
        ? normalizeLookupItem(results[0] as Record<string, unknown>, country)
        : null;
      payload = { country, app: first };
    } else {
      sendJson(res, 404, { error: '不支持的 iTunes 接口路径' }, origin);
      return;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '请求苹果官方接口失败';
    sendJson(res, 502, { error: msg }, origin);
    return;
  }

  const bodyBytes = new TextEncoder().encode(JSON.stringify(payload));
  cache.set(cacheKey, {
    status: 200,
    body: bodyBytes,
    contentType: 'application/json; charset=utf-8',
  });

  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=600',
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'X-Cache': 'MISS',
  });
  res.end(bodyBytes);
}
