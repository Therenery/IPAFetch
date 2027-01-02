import { lookup } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { ServerConfig } from './config.js';

const BLOCKED_EXTENSIONS = [
  '.ipa',
  '.tipa',
  '.zip',
  '.apk',
  '.exe',
  '.dmg',
  '.pkg',
  '.tar',
  '.gz',
  '.7z',
  '.rar',
  '.bin',
  '.deb',
  '.msi',
  '.iso',
  '.mp4',
];

const ALLOWED_CONTENT_TYPES = new Set([
  'application/json',
  'text/plain',
  'application/vnd.github+json',
  'text/json',
  'application/atom+xml',
  'application/xml',
  'text/xml',
]);

const REJECTED_EXACT_CONTENT_TYPES = new Set([
  'application/octet-stream',
  'application/zip',
  'application/pdf',
]);

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export class HttpError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function isPrivateIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224 && a <= 239) return true;
  if (a >= 240) return true;
  return false;
}

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null;
    }
    const n = Number.parseInt(part, 10);
    if (n < 0 || n > 255) {
      return null;
    }
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function expandIpv6(ip: string): number[] | null {
  const lower = ip.toLowerCase();
  let working = lower;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.includes('.')) {
    const tail = working.slice(lastColon + 1);
    const v4 = parseIpv4(tail);
    if (!v4) {
      return null;
    }
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);

  if (halves.length === 1 && left.length !== 8) {
    return null;
  }
  if (halves.length === 2 && missing < 1) {
    return null;
  }

  const groups =
    halves.length === 2
      ? [...left, ...Array<string>(missing).fill('0'), ...right]
      : left;

  if (groups.length !== 8) {
    return null;
  }

  const values: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) {
      return null;
    }
    values.push(Number.parseInt(g, 16));
  }
  return values;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  let cleaned = ip.trim();
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIndex = cleaned.indexOf('%');
  if (zoneIndex !== -1) {
    cleaned = cleaned.slice(0, zoneIndex);
  }

  const version = isIP(cleaned);
  if (version === 0) {
    return true;
  }

  if (version === 4) {
    const octets = parseIpv4(cleaned);
    if (!octets) {
      return true;
    }
    return isPrivateIpv4Octets(octets[0], octets[1], octets[2]);
  }

  const groups = expandIpv6(cleaned);
  if (!groups) {
    return true;
  }

  const allZero = groups.every((g) => g === 0);
  if (allZero) {
    return true;
  }

  const isLoopback =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1;
  if (isLoopback) {
    return true;
  }

  // 检查 IPv4 映射地址 ::ffff:x.x.x.x 与兼容地址 ::x.x.x.x
  const prefixZero =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;
  if (prefixZero && (groups[5] === 0xffff || groups[5] === 0)) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    return isPrivateIpv4Octets(a, b, c);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;

  return false;
}

function stripIpv6Brackets(hostname: string): string {
  const lower = hostname.trim().toLowerCase();
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower;
}

function safeDecodePathname(pathname: string): string {
  try {
    return decodeURIComponent(pathname).toLowerCase();
  } catch {
    return pathname.toLowerCase();
  }
}

export interface ValidatedProxyAddress {
  address: string;
  family: 4 | 6;
}

export interface ValidatedProxyTarget {
  url: URL;
  address: string;
  family: 4 | 6;
  addresses?: ValidatedProxyAddress[];
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

export async function validateProxyTarget(
  rawUrl: string,
  lookupFn: DnsLookupFn = lookup
): Promise<ValidatedProxyTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, '目标链接格式无效');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(403, '仅允许 http 或 https 协议');
  }

  if (parsed.username || parsed.password) {
    throw new HttpError(403, '禁止在目标链接中携带认证信息');
  }

  const decodedPath = safeDecodePathname(parsed.pathname);
  for (const ext of BLOCKED_EXTENSIONS) {
    if (decodedPath.endsWith(ext)) {
      throw new HttpError(403, '禁止代理二进制或安装包后缀资源');
    }
  }

  const host = stripIpv6Brackets(parsed.hostname);
  if (!host || host === 'localhost' || host.endsWith('.localhost')) {
    throw new HttpError(403, '禁止访问本地或保留地址');
  }

  const hostIpVersion = isIP(host);
  if (hostIpVersion !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new HttpError(403, '禁止访问内网或保留地址');
    }
    return {
      url: parsed,
      address: host,
      family: hostIpVersion === 6 ? 6 : 4,
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(host, { all: true });
  } catch {
    throw new HttpError(403, '目标域名解析失败');
  }

  if (!records || records.length === 0) {
    throw new HttpError(403, '目标域名解析结果为空');
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new HttpError(403, '目标域名解析命中内网或保留地址');
    }
  }

  const validatedAddresses: ValidatedProxyAddress[] = records.map((record) => ({
    address: record.address,
    family: record.family === 6 ? 6 : 4,
  }));
  const chosen = validatedAddresses[0];
  return {
    url: parsed,
    address: chosen.address,
    family: chosen.family,
    addresses: validatedAddresses,
  };
}

export function isAllowedContentType(contentType: string): boolean {
  if (!contentType) {
    return false;
  }
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  if (!mediaType) {
    return false;
  }
  if (REJECTED_EXACT_CONTENT_TYPES.has(mediaType)) {
    return false;
  }
  if (
    mediaType.startsWith('video/') ||
    mediaType.startsWith('audio/') ||
    mediaType.startsWith('image/')
  ) {
    return false;
  }
  return ALLOWED_CONTENT_TYPES.has(mediaType);
}

export function hasBinaryMagicBytes(buf: Uint8Array): boolean {
  if (buf.length < 2) {
    return false;
  }

  // GZIP 魔数
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    return true;
  }

  // PE 可执行文件魔数 MZ
  if (buf[0] === 0x4d && buf[1] === 0x5a) {
    return true;
  }

  if (buf.length < 4) {
    return false;
  }

  // ZIP 与 IPA 魔数
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    if (
      (buf[2] === 0x03 && buf[3] === 0x04) ||
      (buf[2] === 0x05 && buf[3] === 0x06) ||
      (buf[2] === 0x07 && buf[3] === 0x08)
    ) {
      return true;
    }
  }

  // ELF 魔数
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return true;
  }

  // Mach-O 32 位、64 位与通用胖二进制魔数
  const b0 = buf[0];
  const b1 = buf[1];
  const b2 = buf[2];
  const b3 = buf[3];
  const isMachOBe32 = b0 === 0xfe && b1 === 0xed && b2 === 0xfa && b3 === 0xce;
  const isMachOLe32 = b0 === 0xce && b1 === 0xfa && b2 === 0xed && b3 === 0xfe;
  const isMachOBe64 = b0 === 0xfe && b1 === 0xed && b2 === 0xfa && b3 === 0xcf;
  const isMachOLe64 = b0 === 0xcf && b1 === 0xfa && b2 === 0xed && b3 === 0xfe;
  const isMachOFatBe = b0 === 0xca && b1 === 0xfe && b2 === 0xba && b3 === 0xbe;
  const isMachOFatLe = b0 === 0xbe && b1 === 0xba && b2 === 0xfe && b3 === 0xca;

  return (
    isMachOBe32 ||
    isMachOLe32 ||
    isMachOBe64 ||
    isMachOLe64 ||
    isMachOFatBe ||
    isMachOFatLe
  );
}

function getHeaderString(req: IncomingMessage, name: string): string {
  const value = req.headers[name];
  if (typeof value === 'string') {
    return value.trim();
  }
  if (Array.isArray(value) && value.length > 0) {
    return value[0].trim();
  }
  return '';
}

export function validateOrigin(
  req: IncomingMessage,
  config: ServerConfig
): { allowed: boolean; origin: string | null } {
  const rawOrigin = getHeaderString(req, 'origin');
  const rawReferer = getHeaderString(req, 'referer');
  const candidate = rawOrigin || rawReferer;

  if (!candidate) {
    return { allowed: false, origin: null };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { allowed: false, origin: null };
  }

  if (parsed.origin === 'null') {
    return { allowed: false, origin: null };
  }

  const normalizedOrigin = parsed.origin.toLowerCase();

  // 允许与当前 Host 同源的请求
  const hostHeader = getHeaderString(req, 'host').toLowerCase();
  if (hostHeader && parsed.host.toLowerCase() === hostHeader) {
    return { allowed: true, origin: normalizedOrigin };
  }

  if (config.allowedOrigins.includes(normalizedOrigin)) {
    return { allowed: true, origin: normalizedOrigin };
  }

  if (
    config.allowLocalhost &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase())
  ) {
    return { allowed: true, origin: normalizedOrigin };
  }

  return { allowed: false, origin: null };
}

export function normalizeIp(raw: string): string {
  let cleaned = raw.trim().toLowerCase();
  if (!cleaned) {
    return '';
  }
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIndex = cleaned.indexOf('%');
  if (zoneIndex !== -1) {
    cleaned = cleaned.slice(0, zoneIndex);
  }

  const version = isIP(cleaned);
  if (version === 4) {
    return cleaned;
  }
  if (version === 6) {
    const groups = expandIpv6(cleaned);
    if (
      groups &&
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff
    ) {
      const a = (groups[6] >> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >> 8) & 0xff;
      const d = groups[7] & 0xff;
      return `${a}.${b}.${c}.${d}`;
    }
    return cleaned;
  }
  return '';
}

function ipv4ToUint32(ip: string): number | null {
  const octets = parseIpv4(ip);
  if (!octets) {
    return null;
  }
  return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
}

function ipv6ToBigInt(ip: string): bigint | null {
  const groups = expandIpv6(ip);
  if (!groups) {
    return null;
  }
  let value = 0n;
  for (const g of groups) {
    value = (value << 16n) | BigInt(g);
  }
  return value;
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  const normalizedIp = normalizeIp(ip);
  if (!normalizedIp) {
    return false;
  }
  const slashIndex = cidr.indexOf('/');
  if (slashIndex === -1) {
    return normalizedIp === normalizeIp(cidr);
  }

  const networkRaw = cidr.slice(0, slashIndex).trim();
  const prefixRaw = cidr.slice(slashIndex + 1).trim();
  if (!/^\d+$/.test(prefixRaw)) {
    return false;
  }
  const prefix = Number.parseInt(prefixRaw, 10);
  const networkIp = normalizeIp(networkRaw);
  const ipVersion = isIP(normalizedIp);
  const netVersion = isIP(networkIp);
  if (ipVersion === 0 || ipVersion !== netVersion) {
    return false;
  }

  if (ipVersion === 4) {
    if (prefix < 0 || prefix > 32) {
      return false;
    }
    const ipVal = ipv4ToUint32(normalizedIp);
    const netVal = ipv4ToUint32(networkIp);
    if (ipVal === null || netVal === null) {
      return false;
    }
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (ipVal & mask) === (netVal & mask);
  }

  if (prefix < 0 || prefix > 128) {
    return false;
  }
  const ipVal = ipv6ToBigInt(normalizedIp);
  const netVal = ipv6ToBigInt(networkIp);
  if (ipVal === null || netVal === null) {
    return false;
  }
  const shift = BigInt(128 - prefix);
  return prefix === 0 ? true : (ipVal >> shift) === (netVal >> shift);
}

export function isTrustedProxyIp(ip: string, trustedProxies: string[]): boolean {
  const normalized = normalizeIp(ip);
  if (!normalized) {
    return false;
  }
  return trustedProxies.some((rule) => isIpInCidr(normalized, rule));
}

export function getClientIp(
  req: IncomingMessage,
  trustProxy: boolean,
  trustedProxies: string[] = ['127.0.0.1', '::1']
): string {
  const remoteIp = normalizeIp(req.socket.remoteAddress || '') || 'unknown';
  if (!trustProxy || !isTrustedProxyIp(remoteIp, trustedProxies)) {
    return remoteIp;
  }

  const forwarded = getHeaderString(req, 'x-forwarded-for');
  if (forwarded) {
    const chain = forwarded
      .split(',')
      .map((part) => normalizeIp(part))
      .filter((part) => part.length > 0);
    if (chain.length > 0) {
      // 从右向左剥离可信代理，取最右侧第一个不可信 IP，避免被客户端伪造左侧头绕过限流
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        if (!isTrustedProxyIp(chain[i], trustedProxies)) {
          return chain[i];
        }
      }
      return chain[0];
    }
  }

  const realIp = normalizeIp(getHeaderString(req, 'x-real-ip'));
  if (realIp) {
    return realIp;
  }

  return remoteIp;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, RateBucket>();
  private timer: unknown = null;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;

    const intervalMs = Math.max(windowMs, 10000);
    const handle = setInterval(() => this.cleanup(), intervalMs);
    if (typeof handle === 'object' && handle !== null && 'unref' in handle) {
      (handle as { unref(): void }).unref();
    }
    this.timer = handle;
  }

  public allow(ip: string): boolean {
    const now = Date.now();
    const existing = this.buckets.get(ip);

    if (!existing || now >= existing.resetAt) {
      this.buckets.set(ip, { count: 1, resetAt: now + this.windowMs });
      return true;
    }

    if (existing.count >= this.maxRequests) {
      return false;
    }

    existing.count += 1;
    return true;
  }

  public cleanup(): void {
    const now = Date.now();
    for (const [key, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }

  public dispose(): void {
    if (this.timer !== null) {
      clearInterval(this.timer as number);
      this.timer = null;
    }
    this.buckets.clear();
  }
}

interface CacheEntry<T> {
  value: T;
  bytes: number;
  expiresAt: number;
}

export class MemoryCache<T> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;
  private readonly getEntryBytes: (value: T) => number;
  private readonly store = new Map<string, CacheEntry<T>>();
  private totalBytes = 0;

  constructor(
    ttlMs: number,
    maxEntries = 200,
    maxTotalBytes = Number.POSITIVE_INFINITY,
    getEntryBytes: (value: T) => number = () => 0
  ) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.maxTotalBytes = maxTotalBytes;
    this.getEntryBytes = getEntryBytes;
  }

  public get size(): number {
    return this.store.size;
  }

  public get byteSize(): number {
    return this.totalBytes;
  }

  public get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }
    if (Date.now() >= entry.expiresAt) {
      this.deleteEntry(key, entry);
      return undefined;
    }
    // 刷新 LRU 顺序
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  public set(key: string, value: T): void {
    if (this.ttlMs <= 0) {
      return;
    }
    const rawBytes = this.getEntryBytes(value);
    const bytes = Number.isFinite(rawBytes) && rawBytes > 0 ? rawBytes : 0;
    if (bytes > this.maxTotalBytes) {
      return;
    }

    const existing = this.store.get(key);
    if (existing) {
      this.deleteEntry(key, existing);
    }

    this.evictExpired();
    while (
      this.store.size > 0 &&
      (this.store.size >= this.maxEntries || this.totalBytes + bytes > this.maxTotalBytes)
    ) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldest = this.store.get(oldestKey);
      if (oldest) {
        this.deleteEntry(oldestKey, oldest);
      } else {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      bytes,
      expiresAt: Date.now() + this.ttlMs,
    });
    this.totalBytes += bytes;
  }

  private deleteEntry(key: string, entry: CacheEntry<T>): void {
    if (this.store.delete(key)) {
      this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
    }
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now >= entry.expiresAt) {
        this.deleteEntry(key, entry);
      }
    }
  }
}
