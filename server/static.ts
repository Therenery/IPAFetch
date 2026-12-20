import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { ServerConfig } from './config.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const SPECIAL_DATA_FILES = new Map<string, string>([
  ['/data/apps.json', 'apps.json'],
  ['/data/repo_apps.json', 'repo_apps.json'],
  ['/data/discovered_apps.json', 'discovered_apps.json'],
]);

function isRegularFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function getCacheControl(requestPath: string): string {
  const lower = requestPath.toLowerCase();
  if (
    lower === '/sw.js' ||
    lower === '/manifest.webmanifest' ||
    lower === '/index.html' ||
    lower === '/' ||
    (lower.startsWith('/data/') && lower.endsWith('.json'))
  ) {
    return 'no-cache, must-revalidate';
  }
  if (lower.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  cacheControl: string
): void {
  const contentType = getContentType(filePath);
  const content = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': content.byteLength,
    'Cache-Control': cacheControl,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(content);
}

function sendText(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(message);
}

function isInsideRoot(rootDir: string, candidatePath: string): boolean {
  const rel = path.relative(rootDir, candidatePath);
  if (!rel) {
    return true;
  }
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function handleStaticRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  config: ServerConfig
): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, '仅支持 GET 或 HEAD 请求');
    return;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    sendText(res, 400, '请求路径编码无效');
    return;
  }

  if (decodedPath.includes('\0')) {
    sendText(res, 400, '请求路径包含非法字符');
    return;
  }

  const distRoot = path.resolve(config.distDir);

  // 双索引优先从独立数据目录读取，缺失时回退到 dist/data
  const specialFile = SPECIAL_DATA_FILES.get(decodedPath);
  if (specialFile) {
    if (config.dataDir) {
      const dataRoot = path.resolve(config.dataDir);
      const overridePath = path.resolve(dataRoot, specialFile);
      if (isInsideRoot(dataRoot, overridePath) && isRegularFile(overridePath)) {
        sendFile(req, res, overridePath, 'no-cache, must-revalidate');
        return;
      }
    }
    const fallbackPath = path.resolve(distRoot, 'data', specialFile);
    if (isInsideRoot(distRoot, fallbackPath) && isRegularFile(fallbackPath)) {
      sendFile(req, res, fallbackPath, 'no-cache, must-revalidate');
      return;
    }
    sendText(res, 404, '索引文件不存在');
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const targetPath = path.resolve(distRoot, relativePath || 'index.html');
  if (!isInsideRoot(distRoot, targetPath)) {
    sendText(res, 403, '禁止越界访问路径');
    return;
  }

  if (isRegularFile(targetPath)) {
    const cachePath = relativePath ? decodedPath : '/index.html';
    sendFile(req, res, targetPath, getCacheControl(cachePath));
    return;
  }

  // 无扩展名的未知路径回退到 SPA 入口文件
  if (path.extname(decodedPath) === '') {
    const indexPath = path.resolve(distRoot, 'index.html');
    if (isRegularFile(indexPath)) {
      sendFile(req, res, indexPath, 'no-cache, must-revalidate');
      return;
    }
  }

  sendText(res, 404, '资源未找到');
}
