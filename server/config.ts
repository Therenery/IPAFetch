import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  port: number;
  host: string;
  distDir: string;
  dataDir: string;
  allowedOrigins: string[];
  allowLocalhost: boolean;
  githubToken: string;
  proxyMaxBytes: number;
  proxyCacheTtlMs: number;
  githubCacheTtlMs: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  trustProxy: boolean;
  trustedProxies: string[];
  syncIntervalHours: number;
  indexSourceBase: string;
  version: string;
}

const DEFAULT_INDEX_SOURCE_BASE =
  'https://raw.githubusercontent.com/Therenery/IPAFetch/main/public/data';
const DEFAULT_TRUSTED_PROXIES = ['127.0.0.1', '::1'];

function parseInteger(raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    return fallback;
  }
  return parsed;
}

function parseNumber(raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < min) {
    return fallback;
  }
  return parsed;
}

export function parseBoolean(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return defaultValue;
}

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, '').toLowerCase())
    .filter((item) => item.length > 0);
}

function parseTrustedProxies(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === '') {
    return [...DEFAULT_TRUSTED_PROXIES];
  }
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  return parsed.length > 0 ? parsed : [...DEFAULT_TRUSTED_PROXIES];
}

function readPackageVersion(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const pkgPath = path.resolve(currentDir, '..', 'package.json');
  try {
    const raw = readFileSync(pkgPath, 'utf8');
    const pkg = JSON.parse(raw) as { version?: unknown };
    if (typeof pkg.version === 'string' && pkg.version.trim().length > 0) {
      return pkg.version.trim();
    }
  } catch {
    // 忽略读取异常并回退占位版本
  }
  return '0.0.0';
}

function resolveDefaultDistDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, '..', 'dist');
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const distDir = process.env.DIST_DIR
    ? path.resolve(process.env.DIST_DIR)
    : resolveDefaultDistDir();

  const base: ServerConfig = {
    port: parseInteger(process.env.PORT, 8080, 0),
    host: (process.env.HOST || '0.0.0.0').trim(),
    distDir,
    dataDir: process.env.DATA_DIR || '',
    allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGINS),
    allowLocalhost: parseBoolean(process.env.ALLOW_LOCALHOST, true),
    githubToken: (process.env.GITHUB_TOKEN || '').trim(),
    proxyMaxBytes: parseInteger(process.env.PROXY_MAX_BYTES, 5 * 1024 * 1024, 1),
    proxyCacheTtlMs: parseInteger(process.env.PROXY_CACHE_TTL_MS, 300000, 0),
    githubCacheTtlMs: parseInteger(process.env.GITHUB_CACHE_TTL_MS, 600000, 0),
    rateLimitMax: parseInteger(process.env.RATE_LIMIT_MAX, 60, 1),
    rateLimitWindowMs: parseInteger(process.env.RATE_LIMIT_WINDOW_MS, 60000, 1000),
    trustProxy: parseBoolean(process.env.TRUST_PROXY, false),
    trustedProxies: parseTrustedProxies(process.env.TRUSTED_PROXIES),
    syncIntervalHours: parseNumber(process.env.SYNC_INTERVAL_HOURS, 6, 0),
    indexSourceBase: (process.env.INDEX_SOURCE_BASE || DEFAULT_INDEX_SOURCE_BASE)
      .trim()
      .replace(/\/+$/, ''),
    version: readPackageVersion(),
  };

  return {
    ...base,
    ...overrides,
    allowedOrigins: (overrides.allowedOrigins ?? base.allowedOrigins).map((item) =>
      item.trim().replace(/\/+$/, '').toLowerCase()
    ),
    trustedProxies: (overrides.trustedProxies ?? base.trustedProxies)
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0),
    indexSourceBase: (overrides.indexSourceBase ?? base.indexSourceBase)
      .trim()
      .replace(/\/+$/, ''),
  };
}
