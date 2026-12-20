import type { AltStoreApp, AltStoreRepoEntry, AltStoreVersion } from '../types/app';
import { buildGatewayProxyUrl } from './gateway';

export const DEFAULT_CORS_PROXIES: string[] = [
  'https://corsproxy.io/?url=',
  'https://api.allorigins.win/raw?url=',
];

const FETCH_TIMEOUT_MS = 12000;
const MAX_EXPANDED_URLS = 15;

export interface BatchImportResult {
  succeeded: AltStoreRepoEntry[];
  failed: Array<{ url: string; reason: string }>;
}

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

function extractBundleIdFromLookup(raw: unknown): string {
  if (!isHttpUrl(raw)) {
    return '';
  }
  try {
    const parsed = new URL(raw.trim());
    return cleanString(parsed.searchParams.get('bundleId') ?? parsed.searchParams.get('bundleID'));
  } catch {
    return '';
  }
}

function isPlayCoverEntry(item: Record<string, unknown>): boolean {
  return (
    'link' in item ||
    'downloadUrl' in item ||
    'url' in item ||
    'bundleID' in item ||
    'bundleId' in item ||
    'icon' in item ||
    'itunesLookup' in item
  );
}

function normalizePlayCoverItem(raw: unknown): AltStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const name = cleanString(item.name, cleanString(item.title, cleanString(item.appName)));

  const versions: AltStoreVersion[] = Array.isArray(item.versions)
    ? item.versions
        .map((entry) => normalizeVersionItem(entry))
        .filter((entry): entry is AltStoreVersion => entry !== null)
    : [];

  const candidateUrls = [
    item.downloadURL,
    item.downloadUrl,
    item.link,
    item.url,
    versions[0]?.downloadURL,
  ];
  const downloadURL = candidateUrls.find((u): u is string => isHttpUrl(u))?.trim() ?? '';
  if (!downloadURL) {
    return null;
  }

  const bundleFromField = cleanString(
    item.bundleIdentifier,
    cleanString(item.bundleID, cleanString(item.bundleId))
  );
  const bundleFromLookup = extractBundleIdFromLookup(item.itunesLookup);
  const resolvedName = name || bundleFromField || bundleFromLookup || '';
  if (!resolvedName) {
    return null;
  }

  const bundleIdentifier =
    bundleFromField ||
    bundleFromLookup ||
    `unknown.${resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}`;

  const version = cleanString(
    item.version,
    cleanString(item.latestVersion, versions[0]?.version || '未知版本')
  );
  const versionDate =
    cleanString(item.versionDate) ||
    cleanString(item.date) ||
    cleanString(item.updatedAt) ||
    versions[0]?.date ||
    null;
  const localizedDescription = cleanString(
    item.localizedDescription,
    cleanString(item.description, cleanString(item.subtitle, cleanString(item.notes)))
  );
  const versionDescription = cleanString(
    item.versionDescription,
    versions[0]?.localizedDescription || ''
  );
  const topSize = cleanNumber(item.size, cleanNumber(item.fileSize, cleanNumber(item.fileSizeBytes, 0)));
  const size = topSize > 0 ? topSize : versions[0]?.size || 0;
  const iconCandidate = [item.iconURL, item.iconUrl, item.icon].find((u): u is string => isHttpUrl(u));
  const iconURL = iconCandidate ? iconCandidate.trim() : '';
  const tintColor = cleanString(item.tintColor) || undefined;
  const developerName = cleanString(
    item.developerName,
    cleanString(item.developer, cleanString(item.author, '未知开发者'))
  );

  const normalizedVersions: AltStoreVersion[] =
    versions.length > 0
      ? versions
      : [
          {
            version,
            date: versionDate,
            localizedDescription: versionDescription || localizedDescription,
            downloadURL,
            size,
          },
        ];

  return {
    bundleIdentifier,
    name: resolvedName,
    developerName,
    localizedDescription,
    iconURL,
    tintColor,
    version,
    versionDate,
    versionDescription,
    downloadURL,
    size,
    versions: normalizedVersions,
  };
}

function normalizeAnyAppItem(raw: unknown): AltStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const hasStandardAltStoreFields =
    typeof item.downloadURL === 'string' && typeof item.bundleIdentifier === 'string';
  if (!hasStandardAltStoreFields && isPlayCoverEntry(item)) {
    return normalizePlayCoverItem(item) ?? normalizeAppItem(item);
  }
  return normalizeAppItem(item) ?? normalizePlayCoverItem(item);
}

function deriveSourceDisplayName(sourceUrl: string, fallback: string): string {
  try {
    const parsed = new URL(sourceUrl);
    if (parsed.hostname) {
      return `${fallback} · ${parsed.hostname}`;
    }
  } catch {
    // 忽略地址解析异常并使用默认名称
  }
  return fallback;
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
  const cleanedSourceUrl = sourceUrl.trim();

  if (Array.isArray(raw)) {
    const apps = raw
      .map((entry) => normalizePlayCoverItem(entry) ?? normalizeAppItem(entry))
      .filter((entry): entry is AltStoreApp => entry !== null);

    if (apps.length === 0) {
      throw new Error('列表格式源数据中未找到包含有效下载链接的应用');
    }

    const name =
      cleanString(meta?.name) || deriveSourceDisplayName(cleanedSourceUrl, 'PlayCover IPA 源');

    return {
      id: buildRepoId(cleanedSourceUrl, cleanedSourceUrl, meta?.id),
      name,
      identifier: cleanedSourceUrl,
      sourceUrl: cleanedSourceUrl,
      description: '兼容 PlayCover IPA Library 列表格式',
      iconUrl: apps[0]?.iconURL || '',
      isPreset: meta?.isPreset ?? false,
      updatedAt: new Date().toISOString(),
      appsCount: apps.length,
      apps,
      fetchStatus: 'ok',
    };
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('源数据格式无效，需要 AltStore 或 PlayCover IPA Library JSON 数据');
  }

  const obj = raw as Record<string, unknown>;
  const rawList = Array.isArray(obj.apps)
    ? obj.apps
    : Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.packages)
        ? obj.packages
        : null;

  if (!rawList) {
    throw new Error('源数据缺少 apps、items 或 packages 应用列表，无法识别为软件源');
  }

  const usesAlternateList = !Array.isArray(obj.apps);
  const apps = rawList
    .map((entry) => (usesAlternateList ? normalizePlayCoverItem(entry) ?? normalizeAppItem(entry) : normalizeAnyAppItem(entry)))
    .filter((entry): entry is AltStoreApp => entry !== null);

  if (apps.length === 0) {
    throw new Error('该软件源中未找到包含有效下载链接的应用');
  }

  const identifier = cleanString(obj.identifier, cleanedSourceUrl);
  const name =
    cleanString(meta?.name) ||
    cleanString(obj.name, usesAlternateList ? deriveSourceDisplayName(cleanedSourceUrl, 'IPA 软件源') : '未命名软件源');
  const description = cleanString(obj.description, cleanString(obj.subtitle));
  const iconCandidate = [obj.iconURL, obj.iconUrl, obj.icon].find((u): u is string => isHttpUrl(u));
  const iconUrl = iconCandidate ? iconCandidate.trim() : apps[0]?.iconURL || '';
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

async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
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
    return await response.text();
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown> {
  const text = await fetchTextWithTimeout(url, timeoutMs);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('返回内容无法解析为有效 JSON');
  }
}

async function fetchRawTextWithFallback(
  url: string,
  proxies: string[] = DEFAULT_CORS_PROXIES
): Promise<string> {
  const errors: string[] = [];

  const gatewayProxyUrl = await buildGatewayProxyUrl(url);
  if (gatewayProxyUrl) {
    const resolvedGatewayUrl = gatewayProxyUrl.startsWith('/api/')
      ? `.${gatewayProxyUrl}`
      : gatewayProxyUrl;
    try {
      return await fetchTextWithTimeout(resolvedGatewayUrl, FETCH_TIMEOUT_MS);
    } catch (err) {
      errors.push(`自有网关失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

  try {
    return await fetchTextWithTimeout(url, FETCH_TIMEOUT_MS);
  } catch (err) {
    errors.push(`直连失败：${err instanceof Error ? err.message : '网络异常'}`);
  }

  const proxyList = Array.isArray(proxies)
    ? proxies.filter((p) => typeof p === 'string' && p.trim())
    : [];
  for (const proxy of proxyList) {
    const proxiedUrl = `${proxy.trim()}${encodeURIComponent(url)}`;
    try {
      return await fetchTextWithTimeout(proxiedUrl, FETCH_TIMEOUT_MS);
    } catch (err) {
      errors.push(`代理通道失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

  const detail = errors.length > 0 ? `，详情：${errors[0]}` : '';
  const channelLabel = gatewayProxyUrl ? '自有网关、直连与代理通道' : '直连与代理通道';
  throw new Error(`${channelLabel}均未能读取该地址${detail}`);
}

export function extractUrlsFromText(raw: string): string[] {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  const tokens = raw.split(/[\s,，;；]+/);
  for (const token of tokens) {
    const cleaned = token.trim();
    if (!cleaned || !isHttpUrl(cleaned)) {
      continue;
    }
    const normalized = cleaned;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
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

async function importUrlsConcurrently(
  urls: string[],
  proxies: string[] = DEFAULT_CORS_PROXIES
): Promise<BatchImportResult> {
  const succeeded: AltStoreRepoEntry[] = [];
  const failed: Array<{ url: string; reason: string }> = [];

  const settled = await Promise.allSettled(
    urls.map((targetUrl) => fetchAltStoreSource(targetUrl, proxies))
  );

  settled.forEach((outcome, index) => {
    const targetUrl = urls[index];
    if (outcome.status === 'fulfilled') {
      succeeded.push(outcome.value);
    } else {
      const reason = outcome.reason instanceof Error ? outcome.reason.message : '导入失败';
      failed.push({ url: targetUrl, reason });
    }
  });

  return { succeeded, failed };
}

export async function batchImportSources(
  rawText: string,
  proxies: string[] = DEFAULT_CORS_PROXIES
): Promise<BatchImportResult> {
  const urls = extractUrlsFromText(rawText);
  if (urls.length === 0) {
    return { succeeded: [], failed: [] };
  }

  if (urls.length === 1) {
    const singleUrl = urls[0];
    let rawResponse: string;
    try {
      rawResponse = await fetchRawTextWithFallback(singleUrl, proxies);
    } catch (err) {
      return {
        succeeded: [],
        failed: [
          {
            url: singleUrl,
            reason: err instanceof Error ? err.message : '未能读取该软件源',
          },
        ],
      };
    }

    let parsedJson: unknown;
    let isJson = false;
    try {
      parsedJson = JSON.parse(rawResponse) as unknown;
      isJson = true;
    } catch {
      isJson = false;
    }

    if (isJson) {
      try {
        const entry = normalizeAltStoreJson(parsedJson, singleUrl, { isPreset: false });
        return { succeeded: [entry], failed: [] };
      } catch (err) {
        return {
          succeeded: [],
          failed: [
            {
              url: singleUrl,
              reason: err instanceof Error ? err.message : '源数据解析失败',
            },
          ],
        };
      }
    }

    const expandedUrls = extractUrlsFromText(rawResponse)
      .filter((candidate) => candidate !== singleUrl)
      .slice(0, MAX_EXPANDED_URLS);

    if (expandedUrls.length > 0) {
      return await importUrlsConcurrently(expandedUrls, proxies);
    }

    return {
      succeeded: [],
      failed: [
        {
          url: singleUrl,
          reason: '返回内容无法解析为有效 JSON，也未包含可展开的软件源链接',
        },
      ],
    };
  }

  return await importUrlsConcurrently(urls, proxies);
}
