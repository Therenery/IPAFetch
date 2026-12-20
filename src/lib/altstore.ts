import type { AltStoreApp, AltStoreRepoEntry, AltStoreVersion } from '../types/app';
import { buildGatewayProxyUrl } from './gateway';

export const DEFAULT_CORS_PROXIES: string[] = [
  'https://corsproxy.io/?url=',
  'https://api.allorigins.win/raw?url=',
];

const FETCH_TIMEOUT_MS = 12000;

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function cleanString(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed || fallback;
}

function cleanNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num) && num >= 0) {
      return num;
    }
  }
  return fallback;
}

function normalizeVersionItem(raw: unknown): AltStoreVersion | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const downloadURL = isHttpUrl(item.downloadURL) ? item.downloadURL.trim() : '';
  if (!downloadURL) {
    return null;
  }
  const version = cleanString(item.version, '未知版本');
  const dateRaw = cleanString(item.date);
  return {
    version,
    date: dateRaw || null,
    localizedDescription: cleanString(item.localizedDescription),
    downloadURL,
    size: cleanNumber(item.size, 0),
  };
}

function normalizeAppItem(raw: unknown): AltStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const name = cleanString(item.name);
  if (!name) {
    return null;
  }

  const versions: AltStoreVersion[] = Array.isArray(item.versions)
    ? item.versions
        .map((entry) => normalizeVersionItem(entry))
        .filter((entry): entry is AltStoreVersion => entry !== null)
    : [];

  const topDownloadURL = isHttpUrl(item.downloadURL) ? item.downloadURL.trim() : '';
  const latestVersion = versions[0];
  const downloadURL = topDownloadURL || latestVersion?.downloadURL || '';
  if (!downloadURL) {
    return null;
  }

  const bundleIdentifier = cleanString(
    item.bundleIdentifier,
    `unknown.${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}`
  );
  const version = cleanString(item.version, latestVersion?.version || '未知版本');
  const versionDate = cleanString(item.versionDate) || latestVersion?.date || null;
  const versionDescription = cleanString(
    item.versionDescription,
    latestVersion?.localizedDescription || ''
  );
  const topSize = cleanNumber(item.size, 0);
  const size = topSize > 0 ? topSize : latestVersion?.size || 0;
  const iconURL = isHttpUrl(item.iconURL) ? item.iconURL.trim() : '';
  const tintColor = cleanString(item.tintColor) || undefined;

  return {
    bundleIdentifier,
    name,
    developerName: cleanString(item.developerName, '未知开发者'),
    localizedDescription: cleanString(item.localizedDescription, cleanString(item.subtitle)),
    iconURL,
    tintColor,
    version,
    versionDate,
    versionDescription,
    downloadURL,
    size,
    versions,
  };
}

function buildRepoId(identifier: string, sourceUrl: string, overrideId?: string): string {
  if (overrideId && overrideId.trim()) {
    return overrideId.trim();
  }
  const base = (identifier || sourceUrl).trim().toLowerCase();
  const slug = base.replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug ? `alt-${slug.slice(0, 80)}` : `alt-${Date.now()}`;
}

export function normalizeAltStoreJson(
  raw: unknown,
  sourceUrl: string,
  meta?: { id?: string; name?: string; isPreset?: boolean }
): AltStoreRepoEntry {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('源数据格式无效，需要标准的 AltStore JSON 对象');
  }

  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.apps)) {
    throw new Error('源数据缺少 apps 应用列表，无法识别为 AltStore 或 SideStore 软件源');
  }

  const apps = obj.apps
    .map((entry) => normalizeAppItem(entry))
    .filter((entry): entry is AltStoreApp => entry !== null);

  if (apps.length === 0) {
    throw new Error('该软件源中未找到包含有效下载链接的应用');
  }

  const cleanedSourceUrl = sourceUrl.trim();
  const identifier = cleanString(obj.identifier, cleanedSourceUrl);
  const name = cleanString(meta?.name) || cleanString(obj.name, '未命名软件源');
  const description = cleanString(obj.description, cleanString(obj.subtitle));
  const iconUrl = isHttpUrl(obj.iconURL) ? obj.iconURL.trim() : apps[0]?.iconURL || '';
  const tintColor = cleanString(obj.tintColor) || undefined;
  const website = isHttpUrl(obj.website) ? obj.website.trim() : undefined;

  return {
    id: buildRepoId(identifier, cleanedSourceUrl, meta?.id),
    name,
    identifier,
    sourceUrl: cleanedSourceUrl,
    description,
    iconUrl,
    tintColor,
    website,
    isPreset: meta?.isPreset ?? false,
    updatedAt: new Date().toISOString(),
    appsCount: apps.length,
    apps,
    fetchStatus: 'ok',
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error('返回内容无法解析为有效 JSON');
    }
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchAltStoreSource(
  rawUrl: string,
  proxies: string[] = DEFAULT_CORS_PROXIES
): Promise<AltStoreRepoEntry> {
  const url = rawUrl.trim();
  if (!isHttpUrl(url)) {
    throw new Error('请输入以 http:// 或 https:// 开头的合法软件源地址');
  }

  const errors: string[] = [];

  const gatewayProxyUrl = await buildGatewayProxyUrl(url);
  if (gatewayProxyUrl) {
    const resolvedGatewayUrl = gatewayProxyUrl.startsWith('/api/')
      ? `.${gatewayProxyUrl}`
      : gatewayProxyUrl;
    try {
      const gatewayData = await fetchJsonWithTimeout(resolvedGatewayUrl, FETCH_TIMEOUT_MS);
      return normalizeAltStoreJson(gatewayData, url, { isPreset: false });
    } catch (err) {
      errors.push(`自有网关失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

  try {
    const directData = await fetchJsonWithTimeout(url, FETCH_TIMEOUT_MS);
    return normalizeAltStoreJson(directData, url, { isPreset: false });
  } catch (err) {
    errors.push(`直连失败：${err instanceof Error ? err.message : '网络异常'}`);
  }

  const proxyList = Array.isArray(proxies) ? proxies.filter((p) => typeof p === 'string' && p.trim()) : [];
  for (const proxy of proxyList) {
    const proxiedUrl = `${proxy.trim()}${encodeURIComponent(url)}`;
    try {
      const proxyData = await fetchJsonWithTimeout(proxiedUrl, FETCH_TIMEOUT_MS);
      return normalizeAltStoreJson(proxyData, url, { isPreset: false });
    } catch (err) {
      errors.push(`代理通道失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

  const detail = errors.length > 0 ? `，详情：${errors[0]}` : '';
  const channelLabel = gatewayProxyUrl ? '自有网关、直连与代理通道' : '直连与代理通道';
  throw new Error(
    `${channelLabel}均未能读取该软件源，可能被跨域策略拦截、源地址不可达，或内容格式不符合规范${detail}`
  );
}
