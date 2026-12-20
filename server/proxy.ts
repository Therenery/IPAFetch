import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ServerConfig } from './config.js';
import {
  HttpError,
  MemoryCache,
  RateLimiter,
  getClientIp,
  hasBinaryMagicBytes,
  isAllowedContentType,
  validateOrigin,
  validateProxyTarget,
} from './security.js';

export interface ProxyCacheEntry {
  body: Uint8Array;
  contentType: string;
}

const MAX_REDIRECTS = 3;
const UPSTREAM_TIMEOUT_MS = 15000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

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

function sendCachedOrFresh(
  res: ServerResponse,
  entry: ProxyCacheEntry,
  origin: string,
  cacheStatus: 'HIT' | 'MISS'
): void {
  res.writeHead(200, {
    'Content-Type': entry.contentType,
    'X-Cache': cacheStatus,
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  });
  res.end(entry.body);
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
        throw new HttpError(413, '上游响应体积超过允许上限');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export async function handleProxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  config: ServerConfig,
  limiter: RateLimiter,
  cache: MemoryCache<ProxyCacheEntry>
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

  const rawTarget = url.searchParams.get('url');
  if (!rawTarget || rawTarget.trim() === '') {
    sendJsonError(res, 400, '缺少 url 查询参数', originCheck.origin);
    return;
  }

  try {
    let currentUrl = await validateProxyTarget(rawTarget.trim());
    const initialKey = currentUrl.toString();
    const cached = cache.get(initialKey);
    if (cached) {
      sendCachedOrFresh(res, cached, originCheck.origin, 'HIT');
      return;
    }

    let response: Response | null = null;
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      const upstream = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: {
          'User-Agent': `IPAFetch-Gateway/${config.version}`,
          Accept: 'application/json, text/plain, application/vnd.github+json, text/json',
        },
      });

      if (REDIRECT_STATUSES.has(upstream.status)) {
        const location = upstream.headers.get('location');
        await upstream.body?.cancel().catch(() => {});
        if (!location) {
          throw new HttpError(502, '上游重定向缺少目标地址');
        }
        if (redirectCount >= MAX_REDIRECTS) {
          throw new HttpError(502, '上游重定向次数过多');
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = await validateProxyTarget(resolved);
        continue;
      }

      response = upstream;
      break;
    }

    if (!response) {
      throw new HttpError(502, '上游请求未能完成');
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const status = response.status >= 400 && response.status < 600 ? response.status : 502;
      sendJsonError(res, status, '上游返回异常状态', originCheck.origin);
      return;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!isAllowedContentType(contentType)) {
      await response.body?.cancel().catch(() => {});
      throw new HttpError(415, '上游响应类型不受支持');
    }

    const contentLengthRaw = response.headers.get('content-length');
    if (contentLengthRaw) {
      const declaredLength = Number.parseInt(contentLengthRaw, 10);
      if (Number.isFinite(declaredLength) && declaredLength > config.proxyMaxBytes) {
        await response.body?.cancel().catch(() => {});
        throw new HttpError(413, '上游响应体积超过允许上限');
      }
    }

    const body = await readStreamWithLimit(response, config.proxyMaxBytes);
    if (hasBinaryMagicBytes(body)) {
      throw new HttpError(415, '检测到二进制文件特征，已拒绝转发');
    }

    const entry: ProxyCacheEntry = {
      body,
      contentType,
    };
    cache.set(initialKey, entry);
    sendCachedOrFresh(res, entry, originCheck.origin, 'MISS');
  } catch (err) {
    if (err instanceof HttpError) {
      sendJsonError(res, err.status, err.message, originCheck.origin);
      return;
    }
    sendJsonError(res, 502, '上游请求失败', originCheck.origin);
  }
}
