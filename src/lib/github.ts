import type {
  AssetFormat,
  GitHubRateLimitInfo,
  GitHubSearchRepo,
  ReleaseAsset,
  TrackedRepo,
} from '../types/app';
import { buildGatewayProxyUrl, getGitHubApiBase } from './gateway';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';
import { loadGitHubPat } from './storage';

const GITHUB_DIRECT_BASE = 'https://api.github.com';
const GITHUB_FETCH_TIMEOUT_MS = 12_000;
const GITHUB_RETRY_BACKOFF_MS = 400;
const RELEASE_CACHE_KEY = 'ipafetch_release_cache_v1';
const RELEASE_CACHE_TTL_MS = 15 * 60 * 1000;
const RELEASE_CACHE_MAX_ENTRIES = 200;
const ATOM_FETCH_TIMEOUT_MS = 10_000;
const ATOM_CORS_PROXIES = [
  'https://corsproxy.io/?url=',
  'https://api.allorigins.win/raw?url=',
];

interface ReleaseCacheEntry {
  hasIpa: boolean;
  checkedAt: number;
  version?: string;
}

let releaseCacheMem: Map<string, ReleaseCacheEntry> | null = null;

function ensureReleaseCacheLoaded(): Map<string, ReleaseCacheEntry> {
  if (releaseCacheMem) {
    return releaseCacheMem;
  }
  const map = new Map<string, ReleaseCacheEntry>();
  try {
    const raw = window.localStorage.getItem(RELEASE_CACHE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (!v || typeof v !== 'object') continue;
          const rec = v as Partial<ReleaseCacheEntry>;
          if (typeof rec.hasIpa !== 'boolean' || typeof rec.checkedAt !== 'number') continue;
          if (now - rec.checkedAt < RELEASE_CACHE_TTL_MS) {
            map.set(k.toLowerCase(), {
              hasIpa: rec.hasIpa,
              checkedAt: rec.checkedAt,
              ...(typeof rec.version === 'string' && rec.version ? { version: rec.version } : {}),
            });
          }
        }
      }
    }
  } catch {
    // 忽略本地存储读取异常
  }
  releaseCacheMem = map;
  return map;
}

function persistReleaseCache(map: Map<string, ReleaseCacheEntry>): void {
  const now = Date.now();
  for (const [key, val] of map.entries()) {
    if (now - val.checkedAt >= RELEASE_CACHE_TTL_MS) {
      map.delete(key);
    }
  }
  if (map.size > RELEASE_CACHE_MAX_ENTRIES) {
    const sorted = Array.from(map.entries()).sort((a, b) => a[1].checkedAt - b[1].checkedAt);
    const excess = sorted.length - RELEASE_CACHE_MAX_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      map.delete(sorted[i][0]);
    }
  }
  try {
    const obj: Record<string, ReleaseCacheEntry> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // 忽略存储空间不足异常
  }
}

function getCachedReleaseInfo(repoFullName: string): ReleaseCacheEntry | null {
  const key = repoFullName.trim().toLowerCase();
  if (!key) return null;
  const map = ensureReleaseCacheLoaded();
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.checkedAt >= RELEASE_CACHE_TTL_MS) {
    map.delete(key);
    return null;
  }
  return entry;
}

function setCachedReleaseInfo(repoFullName: string, hasIpa: boolean, version?: string): void {
  const key = repoFullName.trim().toLowerCase();
  if (!key) return;
  const map = ensureReleaseCacheLoaded();
  map.set(key, {
    hasIpa,
    checkedAt: Date.now(),
    ...(version ? { version } : {}),
  });
  persistReleaseCache(map);
}

interface ParsedAtomRelease {
  version: string;
  updatedAt: string | null;
  releaseUrl: string;
  title: string;
}

function extractTagFromHref(href: string): string {
  const match = href.match(/\/releases\/tag\/([^/?#]+)/i);
  if (!match || !match[1]) {
    return '';
  }
  try {
    return decodeURIComponent(match[1]).trim();
  } catch {
    return match[1].trim();
  }
}

function parseReleasesAtomXml(xmlText: string, ownerRepo: string): ParsedAtomRelease | null {
  if (!xmlText || !xmlText.includes('<entry')) {
    return null;
  }

  try {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      if (!doc.querySelector('parsererror')) {
        const entry = doc.querySelector('entry');
        if (entry) {
          const linkEl = entry.querySelector('link[href]');
          const href = linkEl?.getAttribute('href')?.trim() || '';
          const updated = entry.querySelector('updated')?.textContent?.trim() || null;
          const title = entry.querySelector('title')?.textContent?.trim() || '';
          const idText = entry.querySelector('id')?.textContent?.trim() || '';
          const idTag = idText.includes('/') ? idText.split('/').pop()?.trim() || '' : '';
          const version = extractTagFromHref(href) || title || idTag;
          if (version) {
            return {
              version,
              updatedAt: updated,
              releaseUrl: href || `https://github.com/${ownerRepo}/releases/tag/${encodeURIComponent(version)}`,
              title: title || version,
            };
          }
        }
      }
    }
  } catch {
    // 回退至正则解析
  }

  const entryMatch = xmlText.match(/<entry[\s\S]*?<\/entry>/i);
  if (!entryMatch) {
    return null;
  }
  const block = entryMatch[0];
  const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
  const updatedMatch = block.match(/<updated>([^<]+)<\/updated>/i);
  const titleMatch = block.match(/<title[^>]*>([^<]+)<\/title>/i);
  const href = hrefMatch?.[1]?.trim() || '';
  const title = titleMatch?.[1]?.trim() || '';
  const version = extractTagFromHref(href) || title;
  if (!version) {
    return null;
  }
  return {
    version,
    updatedAt: updatedMatch?.[1]?.trim() || null,
    releaseUrl: href || `https://github.com/${ownerRepo}/releases/tag/${encodeURIComponent(version)}`,
    title: title || version,
  };
}

async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/atom+xml, application/xml, text/xml, text/plain;q=0.9',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchGitHubReleasesAtom(ownerRepo: string): Promise<ParsedAtomRelease | null> {
  const atomUrl = `https://github.com/${ownerRepo}/releases.atom`;

  if (hasNativeFetchBridge()) {
    try {
      const text = await nativeFetchText(atomUrl);
      const parsed = parseReleasesAtomXml(text, ownerRepo);
      if (parsed) return parsed;
    } catch {
      // 忽略并继续尝试代理兜底
    }
  }

  try {
    const gatewayProxy = await buildGatewayProxyUrl(atomUrl);
    if (gatewayProxy) {
      const reqUrl = gatewayProxy.startsWith('/api/') ? `.${gatewayProxy}` : gatewayProxy;
      const text = await fetchTextWithTimeout(reqUrl, ATOM_FETCH_TIMEOUT_MS);
      const parsed = parseReleasesAtomXml(text, ownerRepo);
      if (parsed) return parsed;
    }
  } catch {
    // 忽略并继续尝试公共代理兜底
  }

  for (const prefix of ATOM_CORS_PROXIES) {
    try {
      const text = await fetchTextWithTimeout(
        `${prefix}${encodeURIComponent(atomUrl)}`,
        ATOM_FETCH_TIMEOUT_MS
      );
      const parsed = parseReleasesAtomXml(text, ownerRepo);
      if (parsed) return parsed;
    } catch {
      // 尝试下一个代理
    }
  }

  return null;
}

const GITHUB_API_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
};

let latestRateLimit: GitHubRateLimitInfo | null = null;
const rateLimitListeners = new Set<(info: GitHubRateLimitInfo | null) => void>();

export function getLastRateLimitInfo(): GitHubRateLimitInfo | null {
  return latestRateLimit;
}

export function subscribeRateLimit(
  listener: (info: GitHubRateLimitInfo | null) => void
): () => void {
  rateLimitListeners.add(listener);
  return () => {
    rateLimitListeners.delete(listener);
  };
}

function recordRateLimit(
  response: Response,
  source: 'direct' | 'gateway'
): GitHubRateLimitInfo | null {
  const remainingRaw = response.headers.get('x-ratelimit-remaining');
  const limitRaw = response.headers.get('x-ratelimit-limit');
  const resetRaw = response.headers.get('x-ratelimit-reset');
  if (remainingRaw === null || limitRaw === null) {
    return null;
  }
  const remaining = Number.parseInt(remainingRaw, 10);
  const limit = Number.parseInt(limitRaw, 10);
  if (!Number.isFinite(remaining) || !Number.isFinite(limit)) {
    return null;
  }
  const resetSec = resetRaw ? Number.parseInt(resetRaw, 10) : NaN;
  const info: GitHubRateLimitInfo = {
    remaining,
    limit,
    resetAt: Number.isFinite(resetSec) && resetSec > 0 ? resetSec * 1000 : null,
    source,
  };
  latestRateLimit = info;
  for (const listener of rateLimitListeners) {
    listener(info);
  }
  return info;
}

export class GitHubRateLimitError extends Error {
  readonly resetAt: number | null;

  constructor(resetAt: number | null, message?: string) {
    const defaultMsg = resetAt
      ? formatRateLimitMessage(resetAt)
      : 'GitHub API 请求达到频率限制，请稍后重试';
    super(message || defaultMsg);
    this.name = 'GitHubRateLimitError';
    this.resetAt = resetAt;
  }
}

export function formatRateLimitMessage(resetAt: number | null): string {
  if (!resetAt) {
    return '已触及 GitHub 频率限制，请稍后重试';
  }
  const diffMs = resetAt - Date.now();
  if (diffMs <= 0) {
    return '已触及 GitHub 频率限制，配额即将重置';
  }
  const mins = Math.max(1, Math.ceil(diffMs / 60_000));
  return `已触及 GitHub 频率限制，约 ${mins} 分钟后重置`;
}

function resolveRequestBase(baseUrl: string): string {
  return baseUrl.startsWith('/api/') ? `.${baseUrl}` : baseUrl;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs = GITHUB_FETCH_TIMEOUT_MS,
  retries = 1
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      if (
        attempt < retries &&
        (response.status === 502 || response.status === 503 || response.status === 504)
      ) {
        await delay(GITHUB_RETRY_BACKOFF_MS);
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await delay(GITHUB_RETRY_BACKOFF_MS);
        continue;
      }
      if (isAbortError(err)) {
        throw new Error(`GitHub API 请求超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络后重试`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('GitHub API 请求失败');
}

async function fetchGitHubApi(
  path: string,
  extraHeaders?: Record<string, string>
): Promise<{ response: Response; rateLimit: GitHubRateLimitInfo | null }> {
  const pat = loadGitHubPat();
  const baseHeaders: Record<string, string> = {
    ...GITHUB_API_HEADERS,
    ...(extraHeaders ?? {}),
  };

  // 用户本地配置 PAT 时直连 GitHub 官方接口，避免令牌经过第三方网关
  if (pat) {
    const response = await fetchWithTimeoutAndRetry(`${GITHUB_DIRECT_BASE}${path}`, {
      headers: {
        ...baseHeaders,
        Authorization: `Bearer ${pat}`,
      },
    });
    const rateLimit = recordRateLimit(response, 'direct');
    return { response, rateLimit };
  }

  const { baseUrl, usingGateway } = await getGitHubApiBase();
  const primaryBase = usingGateway ? resolveRequestBase(baseUrl) : baseUrl;
  try {
    const response = await fetchWithTimeoutAndRetry(`${primaryBase}${path}`, {
      headers: baseHeaders,
    });
    if (usingGateway && response.status >= 500) {
      const fallbackRes = await fetchWithTimeoutAndRetry(`${GITHUB_DIRECT_BASE}${path}`, {
        headers: baseHeaders,
      });
      return { response: fallbackRes, rateLimit: recordRateLimit(fallbackRes, 'direct') };
    }
    const source = usingGateway ? 'gateway' : 'direct';
    return { response, rateLimit: recordRateLimit(response, source) };
  } catch (err) {
    if (usingGateway) {
      const fallbackRes = await fetchWithTimeoutAndRetry(`${GITHUB_DIRECT_BASE}${path}`, {
        headers: baseHeaders,
      });
      return { response: fallbackRes, rateLimit: recordRateLimit(fallbackRes, 'direct') };
    }
    throw err;
  }
}

interface RawGitHubRepo {
  full_name: string;
  name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  owner?: {
    avatar_url?: string;
  };
}

interface RawGitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type: string;
}

interface RawGitHubRelease {
  tag_name: string;
  name: string | null;
  draft: boolean;
  published_at: string | null;
  html_url: string;
  body: string | null;
  assets: RawGitHubAsset[];
}

interface RawGitHubSearchItem {
  id: number;
  full_name: string;
  name: string;
  description: string | null;
  stargazers_count: number;
  html_url: string;
  owner?: {
    avatar_url?: string;
  };
  updated_at: string;
  language: string | null;
  topics?: string[];
}

interface RawGitHubSearchResponse {
  items?: RawGitHubSearchItem[];
}

export function parseGitHubRepo(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  let candidate = trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
        return null;
      }
      candidate = url.pathname;
    } catch {
      return null;
    }
  } else if (/^(?:www\.)?github\.com\//i.test(candidate)) {
    candidate = candidate.replace(/^(?:www\.)?github\.com\//i, '');
  }

  candidate = candidate.split('?')[0].split('#')[0];
  candidate = candidate.replace(/^\/+|\/+$/g, '');

  const parts = candidate.split('/').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  const validSegment = /^[A-Za-z0-9._-]+$/;
  if (!validSegment.test(owner) || !validSegment.test(repo)) {
    return null;
  }

  return `${owner}/${repo}`;
}

function getAssetFormat(name: string, preferApk = false): AssetFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.apk') && preferApk) {
    return 'apk';
  }
  if (lower.endsWith('.tipa')) {
    return 'tipa';
  }
  if (lower.endsWith('.ipa')) {
    return 'ipa';
  }
  return null;
}

function extractReleaseMatch(
  releasesData: RawGitHubRelease[],
  preferApk: boolean
): { release: RawGitHubRelease; assets: ReleaseAsset[] } | null {
  for (const release of releasesData) {
    if (release.draft) {
      continue;
    }
    const assets: ReleaseAsset[] = [];
    for (const asset of release.assets ?? []) {
      const format = getAssetFormat(asset.name, preferApk);
      if (!format) {
        continue;
      }
      assets.push({
        name: asset.name,
        downloadUrl: asset.browser_download_url,
        size: asset.size,
        contentType: asset.content_type,
        format,
      });
    }
    if (assets.length > 0) {
      if (preferApk) {
        assets.sort((a, b) => {
          const wa = a.format === 'apk' ? 0 : 1;
          const wb = b.format === 'apk' ? 0 : 1;
          return wa - wb;
        });
      }
      return { release, assets };
    }
  }
  return null;
}

function parseResetAtFromResponse(response: Response): number | null {
  const resetRaw = response.headers.get('x-ratelimit-reset');
  const sec = resetRaw ? Number.parseInt(resetRaw, 10) : NaN;
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : null;
}

export function isRateLimitResponse(response: Response): boolean {
  if (response.status === 429) {
    return true;
  }
  if (response.status === 403) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    const retryAfter = response.headers.get('retry-after');
    return remaining === '0' || Boolean(retryAfter);
  }
  return false;
}

function throwForResponseStatus(response: Response, targetLabel: string): void {
  if (isRateLimitResponse(response)) {
    throw new GitHubRateLimitError(parseResetAtFromResponse(response));
  }
  if (response.status === 403) {
    throw new Error(`访问被 GitHub 拒绝（403），请检查本地 PAT 权限或确认仓库 ${targetLabel} 为公开状态`);
  }
  if (response.status === 404) {
    throw new Error(`未找到仓库 ${targetLabel}，请核对仓库名称`);
  }
  if (!response.ok) {
    throw new Error(`GitHub API 请求失败，状态码 ${response.status}`);
  }
}

export async function sniffGitHubRepo(
  repoInput: string,
  options?: { preferApk?: boolean }
): Promise<TrackedRepo> {
  const preferApk = Boolean(options?.preferApk);
  const parsedRepo = parseGitHubRepo(repoInput);
  if (!parsedRepo) {
    throw new Error('请输入有效的 GitHub 仓库地址或 owner/repo 格式');
  }

  if (!preferApk) {
    const cached = getCachedReleaseInfo(parsedRepo);
    if (cached && !cached.hasIpa) {
      throw new Error(`仓库 ${parsedRepo} 最近 5 个正式发布版本中未发现 .ipa 或 .tipa 安装包`);
    }
  }

  const [repoResult, releasesResult] = await Promise.all([
    fetchGitHubApi(`/repos/${parsedRepo}`),
    fetchGitHubApi(`/repos/${parsedRepo}/releases?per_page=5`),
  ]);

  throwForResponseStatus(repoResult.response, parsedRepo);
  throwForResponseStatus(releasesResult.response, parsedRepo);

  const repoData = (await repoResult.response.json()) as RawGitHubRepo;
  const releasesData = (await releasesResult.response.json()) as RawGitHubRelease[];

  if (!Array.isArray(releasesData)) {
    throw new Error('无法解析该仓库的发布记录');
  }

  const matched = extractReleaseMatch(releasesData, preferApk);
  if (!matched) {
    if (!preferApk) {
      setCachedReleaseInfo(parsedRepo, false);
    }
    throw new Error(`仓库 ${parsedRepo} 最近 5 个正式发布版本中未发现 .ipa 或 .tipa 安装包`);
  }

  const nowIso = new Date().toISOString();
  const fullRepo = repoData.full_name || parsedRepo;
  const version = matched.release.tag_name || matched.release.name || '未知版本';
  if (!preferApk) {
    setCachedReleaseInfo(fullRepo, true, version);
  }

  return {
    id: fullRepo.toLowerCase(),
    repo: fullRepo,
    name: repoData.name || fullRepo.split('/')[1] || fullRepo,
    repoUrl: repoData.html_url || `https://github.com/${fullRepo}`,
    description: repoData.description?.trim() || '暂无项目简介',
    stars: repoData.stargazers_count ?? 0,
    iconUrl: fullRepo.toLowerCase() === 'therenery/ipafetch' ? './logo.svg' : repoData.owner?.avatar_url ?? '',
    version,
    releaseName: matched.release.name?.trim() || version,
    publishedAt: matched.release.published_at ?? null,
    releaseUrl: matched.release.html_url || `https://github.com/${fullRepo}/releases`,
    releaseNotes: matched.release.body ?? '',
    assets: matched.assets,
    addedAt: nowIso,
    lastCheckedAt: nowIso,
    hasUpdate: false,
    etag: repoResult.response.headers.get('etag') || undefined,
    releasesEtag: releasesResult.response.headers.get('etag') || undefined,
  };
}

export interface TrackedCheckResult {
  status: 'not-modified' | 'updated' | 'unchanged';
  repo: TrackedRepo;
  rateLimit: GitHubRateLimitInfo | null;
  viaAtomFallback?: boolean;
}

export async function checkTrackedRepoUpdate(
  existing: TrackedRepo,
  options?: { preferApk?: boolean }
): Promise<TrackedCheckResult> {
  const preferApk = Boolean(options?.preferApk);
  const parsedRepo = parseGitHubRepo(existing.repo) || existing.repo;
  const condHeaders: Record<string, string> = {};
  if (existing.releasesEtag) {
    condHeaders['If-None-Match'] = existing.releasesEtag;
  }

  const { response, rateLimit } = await fetchGitHubApi(
    `/repos/${parsedRepo}/releases?per_page=5`,
    condHeaders
  );

  const nowIso = new Date().toISOString();
  if (response.status === 304) {
    return {
      status: 'not-modified',
      repo: {
        ...existing,
        lastCheckedAt: nowIso,
        errorMessage: undefined,
      },
      rateLimit,
    };
  }

  if (response.status === 403 || response.status === 429) {
    const atom = await fetchGitHubReleasesAtom(parsedRepo);
    if (atom) {
      const changed = Boolean(atom.version) && atom.version !== existing.version;
      return {
        status: changed ? 'updated' : 'unchanged',
        viaAtomFallback: true,
        repo: {
          ...existing,
          publishedAt: atom.updatedAt || existing.publishedAt,
          releaseUrl: atom.releaseUrl || existing.releaseUrl,
          lastCheckedAt: nowIso,
          hasUpdate: changed ? true : existing.hasUpdate,
          latestVersion: changed ? atom.version : existing.latestVersion,
          errorMessage: changed
            ? '当前通过 Atom 兜底检测到新版本，API 限流恢复后可获取直链'
            : undefined,
        },
        rateLimit,
      };
    }
    throw new GitHubRateLimitError(parseResetAtFromResponse(response));
  }

  throwForResponseStatus(response, parsedRepo);

  const releasesData = (await response.json()) as RawGitHubRelease[];
  if (!Array.isArray(releasesData)) {
    throw new Error('无法解析该仓库的发布记录');
  }

  const matched = extractReleaseMatch(releasesData, preferApk);
  const nextEtag = response.headers.get('etag') || existing.releasesEtag;

  if (!matched) {
    if (!preferApk) {
      setCachedReleaseInfo(parsedRepo, false);
    }
    return {
      status: 'unchanged',
      repo: {
        ...existing,
        lastCheckedAt: nowIso,
        releasesEtag: nextEtag,
        errorMessage: undefined,
      },
      rateLimit,
    };
  }

  const version = matched.release.tag_name || matched.release.name || existing.version;
  if (!preferApk) {
    setCachedReleaseInfo(parsedRepo, true, version);
  }
  const changed = Boolean(version) && version !== existing.version;

  // 顺带使用 ETag 条件请求刷新仓库真实星标（失败静默降级）
  let refreshedStars = existing.stars;
  let refreshedRepoEtag = existing.etag;
  try {
    const repoHeaders: Record<string, string> = {};
    if (existing.etag) {
      repoHeaders['If-None-Match'] = existing.etag;
    }
    const repoRes = await fetchGitHubApi(`/repos/${parsedRepo}`, repoHeaders);
    if (repoRes.response.status === 200) {
      const repoJson = (await repoRes.response.json()) as RawGitHubRepo;
      if (typeof repoJson.stargazers_count === 'number' && Number.isFinite(repoJson.stargazers_count)) {
        refreshedStars = repoJson.stargazers_count;
      }
      refreshedRepoEtag = repoRes.response.headers.get('etag') || refreshedRepoEtag;
    }
  } catch {
    // 星标刷新失败不影响版本检查结果
  }

  return {
    status: changed ? 'updated' : 'unchanged',
    repo: {
      ...existing,
      stars: refreshedStars,
      etag: refreshedRepoEtag,
      version,
      releaseName: matched.release.name?.trim() || version,
      publishedAt: matched.release.published_at ?? existing.publishedAt,
      releaseUrl: matched.release.html_url || existing.releaseUrl,
      releaseNotes: matched.release.body ?? existing.releaseNotes,
      assets: matched.assets,
      lastCheckedAt: nowIso,
      releasesEtag: nextEtag,
      hasUpdate: changed ? true : existing.hasUpdate,
      latestVersion: changed ? version : existing.latestVersion,
      errorMessage: undefined,
    },
    rateLimit,
  };
}

export interface ExplorePageResult {
  items: GitHubSearchRepo[];
  hasMore: boolean;
  rateLimited: boolean;
}

export async function exploreGitHubIpaRepos(
  page: number,
  perPage = 10
): Promise<ExplorePageResult> {
  const safePage = Math.max(1, Math.min(page, 10));
  const safePerPage = Math.max(1, Math.min(perPage, 20));
  const query = encodeURIComponent(
    'ios ipa OR trollstore OR sideload in:name,description,topics stars:>30'
  );

  const { response } = await fetchGitHubApi(
    `/search/repositories?q=${query}&sort=updated&order=desc&per_page=${safePerPage}&page=${safePage}`
  );

  if (isRateLimitResponse(response)) {
    return { items: [], hasMore: false, rateLimited: true };
  }
  if (!response.ok) {
    throw new Error(`探索加载失败，状态码 ${response.status}`);
  }

  const data = (await response.json()) as RawGitHubSearchResponse & {
    total_count?: number;
  };
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: GitHubSearchRepo[] = rawItems.map((item) => ({
    id: item.id,
    fullName: item.full_name,
    name: item.name,
    description: item.description?.trim() || '暂无项目简介',
    stars: item.stargazers_count ?? 0,
    htmlUrl: item.html_url,
    avatarUrl: item.owner?.avatar_url ?? '',
    updatedAt: item.updated_at,
    language: item.language ?? null,
    topics: Array.isArray(item.topics) ? item.topics : [],
  }));

  const hasMore = rawItems.length >= safePerPage && safePage < 10;
  return { items, hasMore, rateLimited: false };
}

export async function searchGitHubIpaRepos(query: string): Promise<GitHubSearchRepo[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const encoded = encodeURIComponent(`${trimmed} ios ipa`);
  const { response } = await fetchGitHubApi(
    `/search/repositories?q=${encoded}&sort=stars&per_page=12`
  );

  if (isRateLimitResponse(response)) {
    throw new GitHubRateLimitError(parseResetAtFromResponse(response));
  }
  if (response.status === 403) {
    throw new Error('GitHub 搜索被拒绝（403），请检查本地 PAT 权限或稍后重试');
  }
  if (!response.ok) {
    throw new Error(`GitHub 搜索失败，状态码 ${response.status}`);
  }

  const data = (await response.json()) as RawGitHubSearchResponse;
  const items = Array.isArray(data.items) ? data.items : [];

  return items.map((item) => ({
    id: item.id,
    fullName: item.full_name,
    name: item.name,
    description: item.description?.trim() || '暂无项目简介',
    stars: item.stargazers_count ?? 0,
    htmlUrl: item.html_url,
    avatarUrl: item.owner?.avatar_url ?? '',
    updatedAt: item.updated_at,
    language: item.language ?? null,
    topics: Array.isArray(item.topics) ? item.topics : [],
  }));
}

export async function hasSufficientGitHubQuotaForPrecheck(): Promise<{
  recommended: boolean;
  reason: string;
}> {
  if (loadGitHubPat()) {
    return { recommended: true, reason: '已配置本地 GitHub Token' };
  }
  const { usingGateway } = await getGitHubApiBase();
  if (usingGateway) {
    return { recommended: true, reason: '已通过自托管网关访问' };
  }
  if (latestRateLimit && latestRateLimit.remaining >= 20) {
    return { recommended: true, reason: `当前剩余配额 ${latestRateLimit.remaining}` };
  }
  return {
    recommended: false,
    reason: '未配置 Token 且未连接自托管网关，为避免耗尽公共配额默认关闭预检',
  };
}

export async function checkRepoHasIpaAsset(
  repoFullName: string
): Promise<{ hasIpa: boolean; rateLimited?: boolean; fromCache?: boolean }> {
  const parsedRepo = parseGitHubRepo(repoFullName);
  if (!parsedRepo) {
    return { hasIpa: false, fromCache: true };
  }

  const cached = getCachedReleaseInfo(parsedRepo);
  if (cached) {
    return { hasIpa: cached.hasIpa, fromCache: true };
  }

  const { response } = await fetchGitHubApi(`/repos/${parsedRepo}/releases?per_page=5`);
  if (response.status === 403 || response.status === 429) {
    return { hasIpa: true, rateLimited: true };
  }
  if (!response.ok) {
    if (response.status === 404) {
      setCachedReleaseInfo(parsedRepo, false);
    }
    return { hasIpa: false };
  }

  const releasesData = (await response.json()) as RawGitHubRelease[];
  if (!Array.isArray(releasesData)) {
    return { hasIpa: false };
  }
  const matched = extractReleaseMatch(releasesData, false);
  const version = matched ? matched.release.tag_name || matched.release.name || undefined : undefined;
  setCachedReleaseInfo(parsedRepo, Boolean(matched), version);
  return { hasIpa: Boolean(matched) };
}

export interface IpaPrecheckFilterResult {
  items: GitHubSearchRepo[];
  filteredOutCount: number;
  rateLimited: boolean;
  uncheckedCount: number;
}

export async function filterReposWithIpaPrecheck(
  repos: GitHubSearchRepo[],
  options?: {
    concurrency?: number;
    onProgress?: (checked: number, total: number) => void;
    isCancelled?: () => boolean;
  }
): Promise<IpaPrecheckFilterResult> {
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 4, 6));
  const total = repos.length;
  if (total === 0) {
    return { items: [], filteredOutCount: 0, rateLimited: false, uncheckedCount: 0 };
  }

  const verdict: Array<'keep' | 'drop' | 'unchecked'> = new Array(total).fill('unchecked');
  let nextIndex = 0;
  let checked = 0;
  let rateLimited = false;

  const worker = async () => {
    while (!rateLimited && !options?.isCancelled?.()) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= total) {
        return;
      }
      const repo = repos[idx];
      try {
        const res = await checkRepoHasIpaAsset(repo.fullName);
        if (res.rateLimited) {
          rateLimited = true;
          verdict[idx] = 'unchecked';
          return;
        }
        verdict[idx] = res.hasIpa ? 'keep' : 'drop';
      } catch {
        verdict[idx] = 'unchecked';
      } finally {
        checked += 1;
        options?.onProgress?.(checked, total);
      }
    }
  };

  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(concurrency, total); i += 1) {
    workers.push(worker());
  }
  await Promise.all(workers);

  const kept: GitHubSearchRepo[] = [];
  let filteredOutCount = 0;
  let uncheckedCount = 0;
  for (let i = 0; i < total; i += 1) {
    if (verdict[i] === 'drop') {
      filteredOutCount += 1;
    } else {
      kept.push(repos[i]);
      if (verdict[i] === 'unchecked') {
        uncheckedCount += 1;
      }
    }
  }

  return {
    items: kept,
    filteredOutCount,
    rateLimited,
    uncheckedCount,
  };
}
