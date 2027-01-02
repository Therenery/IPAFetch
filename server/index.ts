import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type ServerConfig } from './config.js';
import { handleGitHubRequest, type GitHubCacheEntry } from './github.js';
import { handleITunesRequest, type ITunesCacheEntry } from './itunes.js';
import { handleProxyRequest, type ProxyCacheEntry } from './proxy.js';
import { MemoryCache, RateLimiter } from './security.js';
import { handleStaticRequest } from './static.js';

const SYNC_FILES = ['apps.json', 'repo_apps.json', 'discovered_apps.json'];
const SYNC_TIMEOUT_MS = 20000;

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

export function createAppServer(overrides?: Partial<ServerConfig>): Server {
  const config = loadConfig(overrides);
  const proxyLimiter = new RateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  const githubLimiter = new RateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  const itunesLimiter = new RateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  const proxyCache = new MemoryCache<ProxyCacheEntry>(
    config.proxyCacheTtlMs,
    200,
    64 * 1024 * 1024,
    (entry) => entry.body.byteLength
  );
  const githubCache = new MemoryCache<GitHubCacheEntry>(
    config.githubCacheTtlMs,
    200,
    32 * 1024 * 1024,
    (entry) => entry.body.byteLength
  );
  const itunesCache = new MemoryCache<ITunesCacheEntry>(
    config.githubCacheTtlMs,
    200,
    32 * 1024 * 1024,
    (entry) => entry.body.byteLength
  );

  const server = createServer(async (req, res) => {
    applySecurityHeaders(res);

    let url: URL;
    try {
      const host = typeof req.headers.host === 'string' && req.headers.host.trim()
        ? req.headers.host.trim()
        : 'localhost';
      url = new URL(req.url || '/', `http://${host}`);
    } catch {
      sendJson(res, 400, { error: '请求地址无效' });
      return;
    }

    try {
      if (url.pathname === '/api/health') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: '仅支持 GET 请求' });
          return;
        }
        sendJson(res, 200, {
          status: 'ok',
          version: config.version,
          uptimeSeconds: Math.floor(process.uptime()),
          gateway: 'ipafetch',
        });
        return;
      }

      if (url.pathname === '/api/proxy') {
        await handleProxyRequest(req, res, url, config, proxyLimiter, proxyCache);
        return;
      }

      if (url.pathname === '/api/github' || url.pathname.startsWith('/api/github/')) {
        await handleGitHubRequest(req, res, url, config, githubLimiter, githubCache);
        return;
      }

      if (url.pathname.startsWith('/api/itunes/')) {
        await handleITunesRequest(req, res, url, config, itunesLimiter, itunesCache);
        return;
      }

      handleStaticRequest(req, res, url, config);
    } catch {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 500, { error: '服务内部异常' });
      }
    }
  });

  server.on('close', () => {
    proxyLimiter.dispose();
    githubLimiter.dispose();
    itunesLimiter.dispose();
  });

  return server;
}

async function syncSingleIndex(config: ServerConfig, fileName: string): Promise<void> {
  const sourceUrl = `${config.indexSourceBase}/${fileName}`;
  const response = await fetch(sourceUrl, {
    method: 'GET',
    signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    headers: {
      'User-Agent': `IPAFetch-Gateway/${config.version}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`同步 ${fileName} 失败，状态码 ${response.status}`);
  }

  const text = await response.text();
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== 'object') {
    throw new Error(`同步 ${fileName} 失败，JSON 结构无效`);
  }

  const targetDir = path.resolve(config.dataDir);
  mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, fileName);
  const tempPath = `${targetPath}.${Date.now()}.tmp`;
  try {
    writeFileSync(tempPath, text, 'utf8');
    renameSync(tempPath, targetPath);
  } catch (err) {
    try {
      unlinkSync(tempPath);
    } catch {
      // 忽略临时文件清理失败
    }
    throw err;
  }
}

async function syncIndexes(config: ServerConfig): Promise<void> {
  if (!config.dataDir) {
    return;
  }
  for (const fileName of SYNC_FILES) {
    try {
      await syncSingleIndex(config, fileName);
      console.log(`[sync] 已更新 ${fileName}`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error(`[sync] 更新异常: ${detail}`);
    }
  }
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const config = loadConfig();
  const server = createAppServer(config);

  server.listen(config.port, config.host, () => {
    console.log(
      `IPAFetch gateway v${config.version} listening on http://${config.host}:${config.port}`
    );
  });

  if (config.syncIntervalHours > 0) {
    const intervalMs = Math.max(60000, Math.round(config.syncIntervalHours * 3600 * 1000));
    void syncIndexes(config);
    const timer = setInterval(() => {
      void syncIndexes(config);
    }, intervalMs);
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref(): void }).unref();
    }
  }
}
