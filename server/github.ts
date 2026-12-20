import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ServerConfig } from './config.js';
import {
  HttpError,
  MemoryCache,
  RateLimiter,
  getClientIp,
  isAllowedContentType,
  validateOrigin,
} from './security.js';

export interface GitHubCacheEntry {
  status: number;
  body: Uint8Array;
  contentType: string;
}

const GITHUB_API_BASE = 'https://api.github.com';
const UPSTREAM_TIMEOUT_MS = 15000;
const REPO_PATTERN = /^\/repos\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;
const RELEASES_PATTERN = /^\/repos\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/releases$/;

function sendJsonError(
  res: ServerResponse,
  status: number,
  message: string,
  origin?: string | null
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify({ error: message }));
}

function isSafeSegment(segment: string): boolean {
  return segment.length > 0 && segment !== '.' && segment !== '..';
}

function clampPerPage(raw: string | null, min: number, max: number): string | null {
  if (raw === null || raw.trim() === '') {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    return String(max);
  }
  const clamped = Math.min(Math.max(parsed, min), max);
  return String(clamped);
}

function buildWhitelistedGitHubUrl(url: URL): string | null {
  const rawSubPath = url.pathname.startsWith('/api/github')
    ? url.pathname.slice('/api/github'.length)
    : '';
  const subPath = rawSubPath.length > 1 ? rawSubPath.replace(/\/+$/, '') : rawSubPath;

  const repoMatch = REPO_PATTERN.exec(subPath);
  if (repoMatch) {
    const owner = repoMatch[1];
    const repo = repoMatch[2];
    if (!isSafeSegment(owner) || !isSafeSegment(repo)) {
      return null;
    }
    return `${GITHUB_API_BASE}/repos/${owner}/${repo}`;
  }

  const releasesMatch = RELEASES_PATTERN.exec(subPath);
  if (releasesMatch) {
    const owner = releasesMatch[1];
    const repo = releasesMatch[2];
    if (!isSafeSegment(owner) || !isSafeSegment(repo)) {
      return null;
    }
    const params = new URLSearchParams();
    const perPage = clampPerPage(url.searchParams.get('per_page'), 1, 10);
    if (perPage !== null) {
      params.set('per_page', perPage);
    }
    const query = params.toString();
    return `${GITHUB_API_BASE}/repos/${owner}/${repo}/releases${query ? `?${query}` : ''}`;
  }

  if (subPath === '/search/repositories') {
    const params = new URLSearchParams();
    const q = url.searchParams.get('q');
    const sort = url.searchParams.get('sort');
    const order = url.searchParams.get('order');
    const perPage = clampPerPage(url.searchParams.get('per_page'), 1, 20);
    const page = clampPerPage(url.searchParams.get('page'), 1, 10);
    if (q !== null) {
      params.set('q', q);
    }
    if (sort !== null) {
      params.set('sort', sort);
    }
    if (order !== null) {
      params.set('order', order);
    }
    if (perPage !== null) {
      params.set('per_page', perPage);
    }
    if (page !== null) {
      params.set('page', page);
    }
    const query = params.toString();
    return `${GITHUB_API_BASE}/search/repositories${query ? `?${query}` : ''}`;
  }

  return null;
}

async function readStreamWithLimit(
  response: Response,
  maxBytes: number
): Promise<Uint8Array> {
  if (!response.body) {
    return new Uint8Array(0);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, 'GitHub 响应体积超过允许上限');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

function sendEntry(
  res: ServerResponse,
  entry: GitHubCacheEntry,
  origin: string,
  cacheStatus: 'HIT' | 'MISS'
): void {
  res.writeHead(entry.status, {
    'Content-Type': entry.contentType,
    'X-Cache': cacheStatus,
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  });
  res.end(entry.body);
}

export async function handleGitHubRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  config: ServerConfig,
  limiter: RateLimiter,
  cache: MemoryCache<GitHubCacheEntry>
): Promise<void> {
  if (req.method !== 'GET') {
    sendJsonError(res, 405, '仅支持 GET 请求');
    return;
  }

  const originCheck = validateOrigin(req, config);
  if (!originCheck.allowed || !originCheck.origin) {
    sendJsonError(res, 403, '来源校验未通过');
    return;
  }

  const clientIp = getClientIp(req, config.trustProxy);
  if (!limiter.allow(clientIp)) {
    sendJsonError(res, 429, '请求过于频繁，请稍后再试', originCheck.origin);
    return;
  }

  const upstreamUrl = buildWhitelistedGitHubUrl(url);
  if (!upstreamUrl) {
    sendJsonError(res, 403, '该 GitHub 接口路径未列入白名单', originCheck.origin);
    return;
  }

  const cached = cache.get(upstreamUrl);
  if (cached) {
    sendEntry(res, cached, originCheck.origin, 'HIT');
    return;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `IPAFetch-Gateway/${config.version}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (config.githubToken) {
    headers['Authorization'] = `Bearer ${config.githubToken}`;
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers,
    });

    const contentType = upstream.headers.get('content-type') || '';
    if (!isAllowedContentType(contentType)) {
      await upstream.body?.cancel().catch(() => {});
      sendJsonError(res, 502, 'GitHub 返回了非 JSON 响应', originCheck.origin);
      return;
    }

    const body = await readStreamWithLimit(upstream, config.proxyMaxBytes);
    const entry: GitHubCacheEntry = {
      status: upstream.status,
      body,
      contentType,
    };

    if (upstream.status === 200) {
      cache.set(upstreamUrl, entry);
    }

    sendEntry(res, entry, originCheck.origin, 'MISS');
  } catch (err) {
    if (err instanceof HttpError) {
      sendJsonError(res, err.status, err.message, originCheck.origin);
      return;
    }
    sendJsonError(res, 502, 'GitHub 上游请求失败', originCheck.origin);
  }
}
