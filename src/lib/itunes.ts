import type { AppStoreApp, AppStoreCountry } from '../types/app';
import { detectGatewayBase } from './gateway';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';

export type AppStoreGenre = 'all' | '6014' | '6002' | '6005' | '6016' | '6007' | '6008';

export const APP_STORE_GENRES: Array<{
  id: AppStoreGenre;
  label: string;
}> = [
  { id: 'all', label: '总榜' },
  { id: '6014', label: '游戏' },
  { id: '6002', label: '工具' },
  { id: '6005', label: '社交' },
  { id: '6016', label: '影音' },
  { id: '6007', label: '效率' },
  { id: '6008', label: '摄影' },
];

export const APP_STORE_COUNTRIES: Array<{
  code: AppStoreCountry;
  label: string;
  shortLabel: string;
}> = [
  { code: 'cn', label: '国区 CN', shortLabel: 'CN' },
  { code: 'us', label: '美区 US', shortLabel: 'US' },
  { code: 'hk', label: '港区 HK', shortLabel: 'HK' },
  { code: 'jp', label: '日区 JP', shortLabel: 'JP' },
];

const ITUNES_BASE = 'https://itunes.apple.com';
const PUBLIC_CORS_PROXY = 'https://api.allorigins.win/raw?url=';
const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const JSONP_TIMEOUT_MS = 10000;
const APP_ID_PATTERN = /^\d{4,15}$/;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const topCache = new Map<string, CacheEntry<AppStoreApp[]>>();
const lookupCache = new Map<string, CacheEntry<AppStoreApp | null>>();
let jsonpSeq = 0;

export function upgradeIconUrl(url: string): string {
  if (typeof url !== 'string') {
    return '';
  }
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return '';
  }
  return trimmed.replace(/\/\d+x\d+bb\./i, '/256x256bb.');
}

function getCache<T>(store: Map<string, CacheEntry<T>>, key: string): { hit: boolean; value?: T } {
  const entry = store.get(key);
  if (!entry) {
    return { hit: false };
  }
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function setCache<T>(store: Map<string, CacheEntry<T>>, key: string, value: T): void {
  store.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function buildGatewayPrefix(base: string): string {
  return base === '' ? '.' : base.replace(/\/+$/, '');
}

function clampLimit(limit: number, fallback: number, max: number): number {
  if (!Number.isFinite(limit) || limit < 1) {
    return fallback;
  }
  return Math.min(Math.floor(limit), max);
}

function normalizeRssEntry(
  raw: Record<string, unknown>,
  country: AppStoreCountry,
  rank: number
): AppStoreApp | null {
  const idObj = raw.id as Record<string, unknown> | undefined;
  const idAttrs = (idObj?.attributes ?? {}) as Record<string, unknown>;
  const id = String(idAttrs['im:id'] ?? '').trim();
  const bundleId = String(idAttrs['im:bundleId'] ?? '').trim();
  const nameObj = raw['im:name'] as Record<string, unknown> | undefined;
  const name = String(nameObj?.label ?? '').trim();
  if (!id || !name) {
    return null;
  }

  const artistObj = raw['im:artist'] as Record<string, unknown> | undefined;
  const summaryObj = raw.summary as Record<string, unknown> | undefined;
  const categoryObj = raw.category as Record<string, unknown> | undefined;
  const categoryAttrs = (categoryObj?.attributes ?? {}) as Record<string, unknown>;
  const priceObj = raw['im:price'] as Record<string, unknown> | undefined;
  const priceLabel = String(priceObj?.label ?? '免费').trim() || '免费';
  const images = Array.isArray(raw['im:image']) ? raw['im:image'] : [];
  const lastImage = images[images.length - 1] as Record<string, unknown> | undefined;
  const iconUrl = upgradeIconUrl(String(lastImage?.label ?? ''));
  const linkRaw = raw.link;
  const linkObj = (Array.isArray(linkRaw) ? linkRaw[0] : linkRaw) as
    | Record<string, unknown>
    | undefined;
  const linkAttrs = (linkObj?.attributes ?? {}) as Record<string, unknown>;
  const storeUrl = String(
    linkAttrs.href ?? `https://apps.apple.com/${country}/app/id${id}`
  ).trim();

  return {
    id,
    bundleId,
    name,
    developer: String(artistObj?.label ?? '未知开发者').trim() || '未知开发者',
    iconUrl,
    category: String(categoryAttrs.label ?? '应用').trim() || '应用',
    country,
    version: '',
    description: String(summaryObj?.label ?? '').trim(),
    fileSizeBytes: 0,
    storeUrl,
    priceLabel,
    rank,
  };
}

function normalizeLookupItem(
  raw: Record<string, unknown>,
  country: AppStoreCountry
): AppStoreApp | null {
  const id = String(raw.trackId ?? '').trim();
  const name = String(raw.trackName ?? '').trim();
  if (!id || !name) {
    return null;
  }

  const sizeNum = Number.parseInt(String(raw.fileSizeBytes ?? '0'), 10);
  const priceLabel =
    typeof raw.formattedPrice === 'string' && raw.formattedPrice.trim()
      ? raw.formattedPrice.trim()
      : '免费';

  return {
    id,
    bundleId: String(raw.bundleId ?? '').trim(),
    name,
    developer: String(raw.artistName ?? '未知开发者').trim() || '未知开发者',
    iconUrl: upgradeIconUrl(
      String(raw.artworkUrl512 ?? raw.artworkUrl100 ?? raw.artworkUrl60 ?? '')
    ),
    category: String(raw.primaryGenreName ?? '应用').trim() || '应用',
    country,
    version: String(raw.version ?? '').trim(),
    description: String(raw.description ?? '').trim(),
    fileSizeBytes: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : 0,
    storeUrl: String(
      raw.trackViewUrl ?? `https://apps.apple.com/${country}/app/id${id}`
    ).trim(),
    priceLabel,
  };
}

function normalizeGatewayApp(
  raw: unknown,
  country: AppStoreCountry
): AppStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const id = String(item.id ?? '').trim();
  const name = String(item.name ?? '').trim();
  if (!id || !name) {
    return null;
  }
  const fileSizeBytes = Number(item.fileSizeBytes ?? 0);
  const rank =
    typeof item.rank === 'number' && Number.isFinite(item.rank) ? item.rank : undefined;

  return {
    id,
    bundleId: String(item.bundleId ?? '').trim(),
    name,
    developer: String(item.developer ?? '未知开发者').trim() || '未知开发者',
    iconUrl: upgradeIconUrl(String(item.iconUrl ?? '')),
    category: String(item.category ?? '应用').trim() || '应用',
    country,
    version: String(item.version ?? '').trim(),
    description: String(item.description ?? '').trim(),
    fileSizeBytes: Number.isFinite(fileSizeBytes) && fileSizeBytes > 0 ? fileSizeBytes : 0,
    storeUrl: String(
      item.storeUrl ?? `https://apps.apple.com/${country}/app/id${id}`
    ).trim(),
    priceLabel: String(item.priceLabel ?? '免费').trim() || '免费',
    ...(rank !== undefined ? { rank } : {}),
  };
}

function parseRssPayload(data: unknown, country: AppStoreCountry): AppStoreApp[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const feed = (data as Record<string, unknown>).feed;
  if (!feed || typeof feed !== 'object') {
    return [];
  }
  const rawEntry = (feed as Record<string, unknown>).entry;
  const entries = Array.isArray(rawEntry)
    ? rawEntry
    : rawEntry && typeof rawEntry === 'object'
      ? [rawEntry]
      : [];

  const apps: AppStoreApp[] = [];
  entries.forEach((entry, idx) => {
    if (entry && typeof entry === 'object') {
      const normalized = normalizeRssEntry(entry as Record<string, unknown>, country, idx + 1);
      if (normalized) {
        apps.push(normalized);
      }
    }
  });
  return apps;
}

function parseResultsPayload(data: unknown, country: AppStoreCountry): AppStoreApp[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const results = (data as Record<string, unknown>).results;
  if (!Array.isArray(results)) {
    return [];
  }
  const apps: AppStoreApp[] = [];
  for (const item of results) {
    if (item && typeof item === 'object') {
      const normalized = normalizeLookupItem(item as Record<string, unknown>, country);
      if (normalized) {
        apps.push(normalized);
      }
    }
  }
  return apps;
}

class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/javascript, */*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new HttpStatusError(response.status);
    }
    const text = await response.text();
    return JSON.parse(text) as unknown;
  } finally {
    window.clearTimeout(timer);
  }
}

function fetchITunesJsonp(url: string, timeoutMs = JSONP_TIMEOUT_MS): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!url.startsWith(`${ITUNES_BASE}/`)) {
      reject(new Error('仅允许向苹果官方接口发起 JSONP 请求'));
      return;
    }

    jsonpSeq += 1;
    const callbackName = `__ipafetchItunesJsonp_${Date.now()}_${jsonpSeq}`;
    const win = window as unknown as Record<string, unknown>;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
      try {
        delete win[callbackName];
      } catch {
        win[callbackName] = undefined;
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(new Error('苹果官方接口 JSONP 请求超时'));
    }, timeoutMs);

    win[callbackName] = (payload: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(payload);
    };

    const separator = url.includes('?') ? '&' : '?';
    script.src = `${url}${separator}callback=${encodeURIComponent(callbackName)}`;
    script.async = true;
    script.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(new Error('苹果官方接口 JSONP 加载失败'));
    };

    const parent = document.head || document.body || document.documentElement;
    parent.appendChild(script);
  });
}

async function tryGatewayJson(pathWithQuery: string): Promise<unknown | null> {
  const base = await detectGatewayBase();
  if (base === null) {
    return null;
  }
  const gatewayUrl = `${buildGatewayPrefix(base)}/api/itunes${pathWithQuery}`;
  try {
    return await fetchJsonWithTimeout(gatewayUrl);
  } catch (err) {
    if (err instanceof HttpStatusError && err.status >= 400 && err.status < 500) {
      throw err;
    }
    return null;
  }
}

export async function fetchAppStoreTop(
  country: AppStoreCountry,
  limit = 100,
  forceRefresh = false,
  genre: AppStoreGenre = 'all'
): Promise<AppStoreApp[]> {
  const safeLimit = clampLimit(limit, 100, 100);
  const cacheKey = `${country}:${safeLimit}:${genre}`;

  if (!forceRefresh) {
    const cached = getCache(topCache, cacheKey);
    if (cached.hit && cached.value) {
      return cached.value;
    }
  }

  const genreQuery = genre === 'all' ? '' : `&genre=${encodeURIComponent(genre)}`;
  const gatewayPayload = await tryGatewayJson(
    `/top?country=${country}&limit=${safeLimit}${genreQuery}`
  );
  if (gatewayPayload && typeof gatewayPayload === 'object') {
    const rawApps = (gatewayPayload as Record<string, unknown>).apps;
    if (Array.isArray(rawApps)) {
      const apps = rawApps
        .map((item) => normalizeGatewayApp(item, country))
        .filter((item): item is AppStoreApp => item !== null);
      setCache(topCache, cacheKey, apps);
      return apps;
    }
  }

  const genreSegment = genre === 'all' ? '' : `/genre=${genre}`;
  const directUrl = `${ITUNES_BASE}/${country}/rss/topfreeapplications/limit=${safeLimit}${genreSegment}/json`;
  try {
    const directPayload = await fetchJsonWithTimeout(directUrl);
    const apps = parseRssPayload(directPayload, country);
    setCache(topCache, cacheKey, apps);
    return apps;
  } catch {
    // 直连失败后尝试原生免跨域拉取或公共 CORS 代理
  }

  if (hasNativeFetchBridge()) {
    try {
      const rawText = await nativeFetchText(directUrl, FETCH_TIMEOUT_MS);
      const nativePayload = JSON.parse(rawText) as unknown;
      const apps = parseRssPayload(nativePayload, country);
      setCache(topCache, cacheKey, apps);
      return apps;
    } catch {
      // 原生桥接失败后回退公共 CORS 代理
    }
  }

  const proxiedUrl = `${PUBLIC_CORS_PROXY}${encodeURIComponent(directUrl)}`;
  const proxyPayload = await fetchJsonWithTimeout(proxiedUrl);
  const apps = parseRssPayload(proxyPayload, country);
  setCache(topCache, cacheKey, apps);
  return apps;
}

export async function searchAppStore(
  term: string,
  country: AppStoreCountry,
  limit = 25
): Promise<AppStoreApp[]> {
  const trimmed = term.trim();
  if (!trimmed) {
    return [];
  }
  const safeLimit = clampLimit(limit, 25, 50);

  const gatewayPayload = await tryGatewayJson(
    `/search?term=${encodeURIComponent(trimmed)}&country=${country}&limit=${safeLimit}`
  );
  if (gatewayPayload && typeof gatewayPayload === 'object') {
    const rawApps = (gatewayPayload as Record<string, unknown>).apps;
    if (Array.isArray(rawApps)) {
      return rawApps
        .map((item) => normalizeGatewayApp(item, country))
        .filter((item): item is AppStoreApp => item !== null);
    }
  }

  const directUrl = `${ITUNES_BASE}/search?term=${encodeURIComponent(trimmed)}&country=${country}&entity=software&limit=${safeLimit}`;
  try {
    const directPayload = await fetchJsonWithTimeout(directUrl);
    return parseResultsPayload(directPayload, country);
  } catch {
    // 直连失败后自动回退 JSONP
  }

  const jsonpPayload = await fetchITunesJsonp(directUrl);
  return parseResultsPayload(jsonpPayload, country);
}

export async function lookupAppStoreApp(
  id: string,
  country: AppStoreCountry
): Promise<AppStoreApp | null> {
  const trimmed = id.trim();
  if (!APP_ID_PATTERN.test(trimmed)) {
    return null;
  }
  const cacheKey = `${country}:${trimmed}`;
  const cached = getCache(lookupCache, cacheKey);
  if (cached.hit) {
    return cached.value ?? null;
  }

  const gatewayPayload = await tryGatewayJson(
    `/lookup?id=${encodeURIComponent(trimmed)}&country=${country}`
  );
  if (gatewayPayload && typeof gatewayPayload === 'object' && 'app' in gatewayPayload) {
    const rawApp = (gatewayPayload as Record<string, unknown>).app;
    const normalized = rawApp ? normalizeGatewayApp(rawApp, country) : null;
    setCache(lookupCache, cacheKey, normalized);
    return normalized;
  }

  const directUrl = `${ITUNES_BASE}/lookup?id=${encodeURIComponent(trimmed)}&country=${country}`;
  try {
    const directPayload = await fetchJsonWithTimeout(directUrl);
    const app = parseResultsPayload(directPayload, country)[0] ?? null;
    setCache(lookupCache, cacheKey, app);
    return app;
  } catch {
    // 直连失败后自动回退 JSONP
  }

  const jsonpPayload = await fetchITunesJsonp(directUrl);
  const app = parseResultsPayload(jsonpPayload, country)[0] ?? null;
  setCache(lookupCache, cacheKey, app);
  return app;
}
