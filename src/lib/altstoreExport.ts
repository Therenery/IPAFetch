import type { ReleaseAsset, TrackedRepo } from '../types/app';
import { loadGitHubPat } from './storage';
import type { AltStoreGistSyncState } from './storage';

const GIST_FILE_NAME = 'ipafetch-tracked-source.json';
const GIST_API_BASE = 'https://api.github.com/gists';

export interface AltStoreExportVersion {
  version: string;
  date: string;
  localizedDescription: string;
  downloadURL: string;
  size: number;
}

export interface AltStoreExportApp {
  name: string;
  bundleIdentifier: string;
  developerName: string;
  localizedDescription: string;
  iconURL: string;
  tintColor: string;
  version: string;
  versionDate: string;
  versionDescription: string;
  downloadURL: string;
  size: number;
  versions: AltStoreExportVersion[];
}

export interface AltStoreExportSource {
  name: string;
  identifier: string;
  subtitle: string;
  description: string;
  iconURL: string;
  tintColor: string;
  sourceURL?: string;
  apps: AltStoreExportApp[];
  news: [];
}

export interface AltStoreExportResult {
  source: AltStoreExportSource;
  json: string;
  exportedCount: number;
  skippedCount: number;
  skippedRepos: string[];
}

export function normalizeAltStoreVersion(raw?: string | null): string {
  const cleaned = (raw || '').trim().replace(/^[vV]+/, '').trim();
  return cleaned || '1.0.0';
}

function sanitizeBundleSegment(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    return 'app-unknown';
  }
  if (!/^[a-z]/.test(cleaned)) {
    return `app-${cleaned}`;
  }
  return cleaned;
}

export function buildDeterministicBundleId(repo: string): string {
  const parts = repo.trim().split('/').filter(Boolean);
  const owner = sanitizeBundleSegment(parts[0] || 'owner');
  const name = sanitizeBundleSegment(parts[1] || parts[0] || 'repo');
  return `com.ipafetch.${owner}.${name}`;
}

function isValidHttpUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function pickPrimaryInstallAsset(assets: ReleaseAsset[] | undefined): ReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) {
    return null;
  }
  for (const asset of assets) {
    if ((asset.format === 'ipa' || asset.format === 'tipa') && isValidHttpUrl(asset.downloadUrl)) {
      return asset;
    }
  }
  for (const asset of assets) {
    const lowerUrl = (asset.downloadUrl || '').split('?')[0].split('#')[0].toLowerCase();
    if ((lowerUrl.endsWith('.ipa') || lowerUrl.endsWith('.tipa')) && isValidHttpUrl(asset.downloadUrl)) {
      return asset;
    }
  }
  return null;
}

function resolveIconUrl(item: TrackedRepo): string {
  if (isValidHttpUrl(item.iconUrl)) {
    return item.iconUrl.trim();
  }
  if (item.repo.toLowerCase() === 'therenery/ipafetch') {
    return 'https://raw.githubusercontent.com/Therenery/IPAFetch/main/public/logo.svg';
  }
  return 'https://github.githubassets.com/favicons/favicon.png';
}

export function generateAltStoreSourceFromTracked(tracked: TrackedRepo[]): AltStoreExportResult {
  const apps: AltStoreExportApp[] = [];
  const skippedRepos: string[] = [];

  for (const item of tracked) {
    const asset = pickPrimaryInstallAsset(item.assets);
    if (!asset) {
      skippedRepos.push(item.repo || item.name);
      continue;
    }

    const version = normalizeAltStoreVersion(item.latestVersion || item.version);
    const versionDate = item.publishedAt || item.lastCheckedAt || new Date().toISOString();
    const versionDescription = (item.releaseNotes || item.description || `${item.name} ${version}`).trim().slice(0, 1200);
    const localizedDescription = (item.description || item.name || '由 IPAFetch 追踪列表导出').trim();
    const developerName = item.repo.split('/')[0] || item.name;
    const downloadURL = asset.downloadUrl.trim();
    const size = Number.isFinite(asset.size) && asset.size > 0 ? Math.floor(asset.size) : 0;
    const iconURL = resolveIconUrl(item);

    const versionEntry: AltStoreExportVersion = {
      version,
      date: versionDate,
      localizedDescription: versionDescription,
      downloadURL,
      size,
    };

    apps.push({
      name: item.name || item.repo.split('/')[1] || item.repo,
      bundleIdentifier: buildDeterministicBundleId(item.repo),
      developerName,
      localizedDescription,
      iconURL,
      tintColor: '#2563EB',
      version,
      versionDate,
      versionDescription,
      downloadURL,
      size,
      versions: [versionEntry],
    });
  }

  const source: AltStoreExportSource = {
    name: 'IPAFetch 追踪订阅源',
    identifier: 'com.ipafetch.tracked-source',
    subtitle: '由 IPAFetch 从本地追踪列表自动生成',
    description: '仅索引 GitHub Releases 官方安装包直链，不托管任何第三方安装包文件。',
    iconURL: 'https://raw.githubusercontent.com/Therenery/IPAFetch/main/public/logo.svg',
    tintColor: '#2563EB',
    apps,
    news: [],
  };

  return {
    source,
    json: JSON.stringify(source, null, 2),
    exportedCount: apps.length,
    skippedCount: skippedRepos.length,
    skippedRepos,
  };
}

export function normalizeStableGistRawUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/(\/raw\/)[0-9a-f]{40}(\/)/i, '$1');
}

interface RawGistResponse {
  id?: string;
  html_url?: string;
  files?: Record<string, { raw_url?: string }>;
}

function buildGistAuthError(status: number, scopesHeader: string | null): Error {
  if (status === 401) {
    return new Error('GitHub Token 无效或已过期，请在 Token 设置中重新填写带 gist 权限的令牌。');
  }
  if (status === 403 || status === 404) {
    const scopes = (scopesHeader || '').toLowerCase();
    if (scopes && !scopes.includes('gist')) {
      return new Error('当前 GitHub Token 缺少 gist 权限，请重新生成并勾选 gist 权限后保存。');
    }
    if (status === 403) {
      return new Error('同步 Gist 被拒绝，请确认 GitHub Token 具备 gist 权限或稍后重试。');
    }
  }
  return new Error(`同步 GitHub Gist 失败，状态码 ${status}`);
}

export async function syncTrackedSourceToGist(
  jsonContent: string,
  options?: { existingGistId?: string; exportedCount?: number }
): Promise<AltStoreGistSyncState> {
  const pat = loadGitHubPat();
  if (!pat) {
    throw new Error('请先在「API 与 Token 设置」中填入带 gist 权限的 GitHub Token。');
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${pat}`,
    'Content-Type': 'application/json',
  };

  const payload = JSON.stringify({
    description: 'IPAFetch 追踪列表 AltStore 订阅源（仅含官方直链元数据）',
    public: false,
    files: {
      [GIST_FILE_NAME]: {
        content: jsonContent,
      },
    },
  });

  let response: Response;
  const existingGistId = options?.existingGistId?.trim();

  if (existingGistId) {
    response = await fetch(`${GIST_API_BASE}/${encodeURIComponent(existingGistId)}`, {
      method: 'PATCH',
      headers,
      body: payload,
    });
    if (response.status === 404) {
      // 旧 Gist 已被删除，自动创建新的 Secret Gist
      response = await fetch(GIST_API_BASE, {
        method: 'POST',
        headers,
        body: payload,
      });
    }
  } else {
    response = await fetch(GIST_API_BASE, {
      method: 'POST',
      headers,
      body: payload,
    });
  }

  if (!response.ok) {
    throw buildGistAuthError(response.status, response.headers.get('x-oauth-scopes'));
  }

  const data = (await response.json()) as RawGistResponse;
  const gistId = typeof data.id === 'string' ? data.id.trim() : '';
  const rawUrlRaw = data.files?.[GIST_FILE_NAME]?.raw_url;
  if (!gistId || !rawUrlRaw) {
    throw new Error('Gist 返回数据缺少订阅直链，请稍后重试。');
  }

  return {
    gistId,
    rawUrl: normalizeStableGistRawUrl(rawUrlRaw),
    ...(typeof data.html_url === 'string' && data.html_url.trim()
      ? { htmlUrl: data.html_url.trim() }
      : {}),
    lastSyncedAt: new Date().toISOString(),
    ...(typeof options?.exportedCount === 'number'
      ? { exportedCount: options.exportedCount }
      : {}),
  };
}
