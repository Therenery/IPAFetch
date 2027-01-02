import http from 'node:http';
import https from 'node:https';
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import type { LookupFunction } from 'node:net';
import type { ServerConfig } from './config.js';
import {
  HttpError,
  MemoryCache,
  RateLimiter,
  type ValidatedProxyAddress,
  type ValidatedProxyTarget,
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
const upstreamRequests = new WeakMap<IncomingMessage, ClientRequest>();

function abortUpstream(response: IncomingMessage): void {
  const req = upstreamRequests.get(response);
  if (req) {
    upstreamRequests.delete(response);
    req.destroy();
  }
  response.destroy();
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  message: string,
  origin?: string | null
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': 'sandbox',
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
    'Content-Security-Policy': 'sandbox',
    'X-Cache': cacheStatus,
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  });
  res.end(entry.body);
}

export function createPinnedLookup(
  addresses: ValidatedProxyAddress[]
): LookupFunction {
  const safeList = addresses.length > 0 ? addresses : [];
  return (_hostname, options, callback) => {
    if (safeList.length === 0) {
      (callback as (err: Error | null, address: string, family: number) => void)(
        new Error('No validated addresses available'),
        '',
        4
      );
      return;
    }
    const opts = typeof options === 'object' && options !== null ? options : undefined;
    if (opts?.all) {
      (
        callback as (
          err: Error | null,
          addresses: Array<{ address: string; family: number }>
        ) => void
      )(null, safeList);
      return;
    }
    const first = safeList[0];
    (callback as (err: Error | null, address: string, family: number) => void)(
      null,
      first.address,
      first.family
    );
  };
}

export function requestPinnedTarget(
  target: ValidatedProxyTarget,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<IncomingMessage> {
  const isHttps = target.url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const port = target.url.port
    ? Number.parseInt(target.url.port, 10)
    : isHttps
      ? 443
      : 80;
  const sniHostname = target.url.hostname.replace(/^\[|\]$/g, '');
  const pinnedAddresses: ValidatedProxyAddress[] =
    target.addresses && target.addresses.length > 0
      ? target.addresses
      : [{ address: target.address, family: target.family }];

  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname: sniHostname,
        port,
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        headers: {
          ...headers,
          Host: target.url.host,
        },
        agent: false,
        lookup: createPinnedLookup(pinnedAddresses),
        ...(isHttps ? { servername: sniHostname } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      },
      (response) => {
        upstreamRequests.set(response, req);
        resolve(response);
      }
    );

    req.on('error', reject);
    req.end();
  });
}

async function readIncomingWithLimit(
  response: IncomingMessage,
  maxBytes: number
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  return new Promise<Uint8Array>((resolve, reject) => {
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      abortUpstream(response);
      reject(err);
    };

    response.on('data', (chunk) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        fail(new HttpError(413, '上游响应体积超过允许上限'));
        return;
      }
      chunks.push(buf);
    });

    response.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    response.on('error', (err) => fail(err));
    response.on('aborted', () => fail(new HttpError(502, '上游响应连接中断')));
  });
}

function getSingleHeader(res: IncomingMessage, name: string): string {
  const val = res.headers[name];
  if (typeof val === 'string') {
    return val;
  }
  if (Array.isArray(val) && val.length > 0) {
    return val[0];
  }
  return '';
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

  const clientIp = getClientIp(req, config.trustProxy, config.trustedProxies);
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
    let currentTarget = await validateProxyTarget(rawTarget.trim());
    const initialKey = currentTarget.url.toString();
    const cached = cache.get(initialKey);
    if (cached) {
      sendCachedOrFresh(res, cached, originCheck.origin, 'HIT');
      return;
    }

    let response: IncomingMessage | null = null;
    const requestHeaders: Record<string, string> = {
      'User-Agent': `IPAFetch-Gateway/${config.version}`,
      Accept: 'application/json, text/plain, application/vnd.github+json, text/json',
    };

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      const upstream = await requestPinnedTarget(
        currentTarget,
        requestHeaders,
        UPSTREAM_TIMEOUT_MS
      );
      const statusCode = upstream.statusCode ?? 0;

      if (REDIRECT_STATUSES.has(statusCode)) {
        const location = getSingleHeader(upstream, 'location');
        abortUpstream(upstream);
        if (!location) {
          throw new HttpError(502, '上游重定向缺少目标地址');
        }
        if (redirectCount >= MAX_REDIRECTS) {
          throw new HttpError(502, '上游重定向次数过多');
        }
        const resolved = new URL(location, currentTarget.url).toString();
        currentTarget = await validateProxyTarget(resolved);
        continue;
      }

      response = upstream;
      break;
    }

    if (!response) {
      throw new HttpError(502, '上游请求未能完成');
    }

    const statusCode = response.statusCode ?? 0;
    if (statusCode < 200 || statusCode >= 300) {
      abortUpstream(response);
      const status = statusCode >= 400 && statusCode < 600 ? statusCode : 502;
      sendJsonError(res, status, '上游返回异常状态', originCheck.origin);
      return;
    }

    const contentType = getSingleHeader(response, 'content-type');
    if (!isAllowedContentType(contentType)) {
      abortUpstream(response);
      throw new HttpError(415, '上游响应类型不受支持');
    }

    const contentLengthRaw = getSingleHeader(response, 'content-length');
    if (contentLengthRaw) {
      const declaredLength = Number.parseInt(contentLengthRaw, 10);
      if (Number.isFinite(declaredLength) && declaredLength > config.proxyMaxBytes) {
        abortUpstream(response);
        throw new HttpError(413, '上游响应体积超过允许上限');
      }
    }

    const body = await readIncomingWithLimit(response, config.proxyMaxBytes);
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
