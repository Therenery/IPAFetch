import type { AltStoreApp, AltStoreRepoEntry, AltStoreVersion } from '../types/app';
import { buildGatewayProxyUrl } from './gateway';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';

export const DEFAULT_CORS_PROXIES: string[] = [
  'https://corsproxy.io/?url=',
  'https://api.allorigins.win/raw?url=',
];

const FETCH_TIMEOUT_MS = 12000;
const MAX_EXPANDED_URLS = 15;
const MAX_BATCH_CONCURRENCY = 4;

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
  const downloadURL = [
    item.downloadURL,
    item.downloadUrl,
    item.down,
    item.ipaURL,
    item.ipaUrl,
    item.link,
    item.url,
  ]
    .find((u): u is string => isHttpUrl(u))
    ?.trim() ?? '';
  if (!downloadURL) {
    return null;
  }
  const version = cleanString(item.version, cleanString(item.ver, '未知版本'));
  const dateRaw = cleanString(item.date, cleanString(item.versionDate, cleanString(item.updatedAt)));
  return {
    version,
    date: dateRaw || null,
    localizedDescription: cleanString(
      item.localizedDescription,
      cleanString(item.versionDescription, cleanString(item.description))
    ),
    downloadURL,
    size: cleanNumber(item.size, cleanNumber(item.fileSize, cleanNumber(item.fileSizeBytes, 0))),
  };
}

function normalizeAppItem(raw: unknown): AltStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const name = cleanString(item.name, cleanString(item.title, cleanString(item.appName)));
  if (!name) {
    return null;
  }

  const versions: AltStoreVersion[] = Array.isArray(item.versions)
    ? item.versions
        .map((entry) => normalizeVersionItem(entry))
        .filter((entry): entry is AltStoreVersion => entry !== null)
    : [];

  const topDownloadURL = [
    item.downloadURL,
    item.downloadUrl,
    item.down,
    item.ipaURL,
    item.ipaUrl,
    item.link,
    item.url,
  ]
    .find((u): u is string => isHttpUrl(u))
    ?.trim() ?? '';
  const latestVersion = versions[0];
  const downloadURL = topDownloadURL || latestVersion?.downloadURL || '';
  if (!downloadURL) {
    return null;
  }

  const bundleIdentifier = cleanString(
    item.bundleIdentifier,
    cleanString(
      item.bundleID,
      cleanString(item.bundleId, `unknown.${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}`)
    )
  );
  const version = cleanString(item.version, latestVersion?.version || '未知版本');
  const versionDate =
    cleanString(item.versionDate) || cleanString(item.date) || latestVersion?.date || null;
  const versionDescription = cleanString(
    item.versionDescription,
    latestVersion?.localizedDescription || ''
  );
  const topSize = cleanNumber(item.size, cleanNumber(item.fileSize, cleanNumber(item.fileSizeBytes, 0)));
  const size = topSize > 0 ? topSize : latestVersion?.size || 0;
  const iconURL =
    [item.iconURL, item.iconUrl, item.icon, item.image]
      .find((u): u is string => isHttpUrl(u))
      ?.trim() ?? '';
  const tintColor = cleanString(item.tintColor) || undefined;

  return {
    bundleIdentifier,
    name,
    developerName: cleanString(
      item.developerName,
      cleanString(item.dev, cleanString(item.developer, cleanString(item.author, '未知开发者')))
    ),
    localizedDescription: cleanString(
      item.localizedDescription,
      cleanString(item.description, cleanString(item.subtitle))
    ),
    iconURL,
    tintColor,
    version,
    versionDate,
    versionDescription,
    downloadURL,
    size,
    versions:
      versions.length > 0
        ? versions
        : [
            {
              version,
              date: versionDate,
              localizedDescription: versionDescription,
              downloadURL,
              size,
            },
          ],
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
    'down' in item ||
    'downloadUrl' in item ||
    'ipaURL' in item ||
    'ipaUrl' in item ||
    'url' in item ||
    'bundleID' in item ||
    'bundleId' in item ||
    'icon' in item ||
    'image' in item ||
    'dev' in item ||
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
    item.down,
    item.ipaURL,
    item.ipaUrl,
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
  const iconCandidate = [item.iconURL, item.iconUrl, item.icon, item.image].find((u): u is string =>
    isHttpUrl(u)
  );
  const iconURL = iconCandidate ? iconCandidate.trim() : '';
  const tintColor = cleanString(item.tintColor) || undefined;
  const developerName = cleanString(
    item.developerName,
    cleanString(item.dev, cleanString(item.developer, cleanString(item.author, '未知开发者')))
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


function parseVersionSegments(ver: string): number[] {
  const cleaned = ver.trim().replace(/^v/i, '');
  const parts = cleaned.match(/\d+/g);
  return parts ? parts.map((n) => Number.parseInt(n, 10)) : [];
}

function compareVersionsDesc(a: AltStoreVersion, b: AltStoreVersion): number {
  const segA = parseVersionSegments(a.version || '');
  const segB = parseVersionSegments(b.version || '');
  const len = Math.max(segA.length, segB.length);
  for (let i = 0; i < len; i++) {
    const va = segA[i] ?? 0;
    const vb = segB[i] ?? 0;
    if (va !== vb) {
      return vb - va;
    }
  }
  const timeA = a.date ? Date.parse(a.date) : 0;
  const timeB = b.date ? Date.parse(b.date) : 0;
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeB - timeA;
  }
  return (b.version || '').localeCompare(a.version || '');
}

export function foldRepoAppsByBundleId(apps: AltStoreApp[]): AltStoreApp[] {
  if (apps.length <= 1) {
    return apps;
  }
  const groups = new Map<string, AltStoreApp[]>();
  for (const app of apps) {
    const rawBundle = (app.bundleIdentifier || '').trim().toLowerCase();
    const key =
      rawBundle && !rawBundle.startsWith('unknown.')
        ? `bundle::${rawBundle}`
        : `name::${(app.name || '').trim().toLowerCase()}`;
    const list = groups.get(key);
    if (list) {
      list.push(app);
    } else {
      groups.set(key, [app]);
    }
  }

  const folded: AltStoreApp[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) {
      const single = list[0];
      const sorted = single.versions.length > 1
        ? [...single.versions].sort(compareVersionsDesc)
        : single.versions;
      folded.push(sorted === single.versions ? single : { ...single, versions: sorted });
      continue;
    }

    const versionMap = new Map<string, AltStoreVersion>();
    let bestIcon = '';
    let bestDesc = '';
    let bestDev = '';
    let bestTint: string | undefined;
    let bestName = '';
    let bestBundle = '';

    for (const item of list) {
      if (!bestName && item.name) bestName = item.name;
      if (!bestBundle && item.bundleIdentifier) bestBundle = item.bundleIdentifier;
      if (!bestIcon && item.iconURL) bestIcon = item.iconURL;
      if (item.localizedDescription && item.localizedDescription.length > bestDesc.length) {
        bestDesc = item.localizedDescription;
      }
      if ((!bestDev || bestDev === '未知开发者') && item.developerName) {
        bestDev = item.developerName;
      }
      if (!bestTint && item.tintColor) bestTint = item.tintColor;

      const entries: AltStoreVersion[] =
        item.versions && item.versions.length > 0
          ? item.versions
          : [
              {
                version: item.version,
                date: item.versionDate,
                localizedDescription: item.versionDescription || item.localizedDescription,
                downloadURL: item.downloadURL,
                size: item.size,
              },
            ];

      for (const v of entries) {
        if (!v.downloadURL) continue;
        const vKey = `${(v.version || '').trim().toLowerCase()}|${v.downloadURL.trim().toLowerCase()}`;
        const existing = versionMap.get(vKey);
        if (!existing || (v.size > existing.size) || (!existing.date && v.date)) {
          versionMap.set(vKey, v);
        }
      }
    }

    const mergedVersions = Array.from(versionMap.values()).sort(compareVersionsDesc);
    const newest = mergedVersions[0];
    const base = list[0];
    folded.push({
      bundleIdentifier: bestBundle || base.bundleIdentifier,
      name: bestName || base.name,
      developerName: bestDev || base.developerName || '未知开发者',
      localizedDescription: bestDesc || base.localizedDescription,
      iconURL: bestIcon || base.iconURL,
      tintColor: bestTint ?? base.tintColor,
      version: newest?.version || base.version,
      versionDate: newest?.date ?? base.versionDate,
      versionDescription: newest?.localizedDescription || base.versionDescription,
      downloadURL: newest?.downloadURL || base.downloadURL,
      size: newest?.size ?? base.size,
      versions: mergedVersions.length > 0 ? mergedVersions : base.versions,
    });
  }
  return folded;
}

export function normalizeAltStoreJson(
  raw: unknown,
  sourceUrl: string,
  meta?: { id?: string; name?: string; isPreset?: boolean }
): AltStoreRepoEntry {
  const cleanedSourceUrl = sourceUrl.trim();

  if (Array.isArray(raw)) {
    const apps = foldRepoAppsByBundleId(
      raw
        .map((entry) => normalizePlayCoverItem(entry) ?? normalizeAppItem(entry))
        .filter((entry): entry is AltStoreApp => entry !== null)
    );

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

  // 兼容 Scarlet 专有分类格式（顶层含 META，其余键下为各分类应用数组）
  if (obj.META && typeof obj.META === 'object' && !Array.isArray(obj.META)) {
    const scarletMeta = obj.META as Record<string, unknown>;
    const scarletApps: AltStoreApp[] = [];
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'META' || key === 'news' || !Array.isArray(value)) {
        continue;
      }
      for (const entry of value) {
        const normalized = normalizePlayCoverItem(entry) ?? normalizeAppItem(entry);
        if (normalized) {
          scarletApps.push(normalized);
        }
      }
    }
    if (scarletApps.length > 0) {
      const foldedScarlet = foldRepoAppsByBundleId(scarletApps);
      const repoName =
        cleanString(meta?.name) ||
        cleanString(scarletMeta.repoName, cleanString(scarletMeta.name, deriveSourceDisplayName(cleanedSourceUrl, 'Scarlet 软件源')));
      const repoIcon =
        [scarletMeta.repoIcon, scarletMeta.icon, obj.iconURL, obj.icon]
          .find((u): u is string => isHttpUrl(u))
          ?.trim() || scarletApps[0]?.iconURL || '';
      return {
        id: buildRepoId(cleanString(scarletMeta.identifier, cleanedSourceUrl), cleanedSourceUrl, meta?.id),
        name: repoName,
        identifier: cleanString(scarletMeta.identifier, cleanedSourceUrl),
        sourceUrl: cleanedSourceUrl,
        description: cleanString(scarletMeta.description, '兼容 Scarlet 分类软件源格式'),
        iconUrl: repoIcon,
        website: isHttpUrl(scarletMeta.website) ? scarletMeta.website.trim() : undefined,
        isPreset: meta?.isPreset ?? false,
        updatedAt: new Date().toISOString(),
        appsCount: foldedScarlet.length,
        apps: foldedScarlet,
        fetchStatus: 'ok',
      };
    }
  }

  const rawList = Array.isArray(obj.apps)
    ? obj.apps
    : Array.isArray(obj.appRepositories)
      ? obj.appRepositories
      : Array.isArray(obj.items)
        ? obj.items
        : Array.isArray(obj.packages)
          ? obj.packages
          : null;

  if (!rawList) {
    throw new Error('源数据缺少 apps、appRepositories、items 或 Scarlet 分类应用列表，无法识别为软件源');
  }

  const usesAlternateList = !Array.isArray(obj.apps);
  const apps = foldRepoAppsByBundleId(
    rawList
      .map((entry) => (usesAlternateList ? normalizePlayCoverItem(entry) ?? normalizeAppItem(entry) : normalizeAnyAppItem(entry)))
      .filter((entry): entry is AltStoreApp => entry !== null)
  );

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

function summarizeErrors(errors: string[], limit = 2): string {
  const unique: string[] = [];
  for (const item of errors) {
    const trimmed = item.trim();
    if (trimmed && !unique.includes(trimmed)) {
      unique.push(trimmed);
    }
    if (unique.length >= limit) {
      break;
    }
  }
  return unique.join('；');
}

async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
  } catch (err) {
    if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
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

  if (hasNativeFetchBridge()) {
    try {
      return await nativeFetchText(url, FETCH_TIMEOUT_MS);
    } catch (err) {
      errors.push(`原生直连失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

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

  const summary = summarizeErrors(errors);
  const detail = summary ? `，详情：${summary}` : '';
  const channelLabel = hasNativeFetchBridge()
    ? '原生直连、网关与代理通道'
    : gatewayProxyUrl
      ? '自有网关、直连与代理通道'
      : '直连与代理通道';
  const shellHint = hasNativeFetchBridge()
    ? ''
    : '；如在手机端使用，建议安装 IPAFetch 伴侣壳可免跨域直连';
  throw new Error(`${channelLabel}均未能读取该地址${detail}${shellHint}`);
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

  if (hasNativeFetchBridge()) {
    try {
      const text = await nativeFetchText(url, FETCH_TIMEOUT_MS);
      const nativeData = JSON.parse(text) as unknown;
      return normalizeAltStoreJson(nativeData, url, { isPreset: false });
    } catch (err) {
      errors.push(`原生直连失败：${err instanceof Error ? err.message : '网络异常'}`);
    }
  }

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

  const summary = summarizeErrors(errors);
  const detail = summary ? `，详情：${summary}` : '';
  const channelLabel = hasNativeFetchBridge()
    ? '原生直连、网关与代理通道'
    : gatewayProxyUrl
      ? '自有网关、直连与代理通道'
      : '直连与代理通道';
  const shellHint = hasNativeFetchBridge()
    ? ''
    : '；在手机端使用 IPAFetch 伴侣壳可绕开浏览器 CORS 限制';
  throw new Error(
    `${channelLabel}均未能读取该软件源，可能被跨域策略拦截、源地址不可达，或内容格式不符合规范${detail}${shellHint}`
  );
}

async function importUrlsConcurrently(
  urls: string[],
  proxies: string[] = DEFAULT_CORS_PROXIES,
  concurrency = MAX_BATCH_CONCURRENCY
): Promise<BatchImportResult> {
  const succeeded: AltStoreRepoEntry[] = [];
  const failed: Array<{ url: string; reason: string }> = [];
  if (urls.length === 0) {
    return { succeeded, failed };
  }

  const outcomes: Array<
    | { ok: true; entry: AltStoreRepoEntry }
    | { ok: false; url: string; reason: string }
  > = new Array(urls.length);

  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), urls.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < urls.length) {
      const current = nextIndex;
      nextIndex += 1;
      const targetUrl = urls[current];
      try {
        const entry = await fetchAltStoreSource(targetUrl, proxies);
        outcomes[current] = { ok: true, entry };
      } catch (err) {
        const reason = err instanceof Error ? err.message : '导入失败';
        outcomes[current] = { ok: false, url: targetUrl, reason };
      }
    }
  });

  await Promise.all(workers);

  for (const outcome of outcomes) {
    if (outcome.ok) {
      succeeded.push(outcome.entry);
    } else {
      failed.push({ url: outcome.url, reason: outcome.reason });
    }
  }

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
