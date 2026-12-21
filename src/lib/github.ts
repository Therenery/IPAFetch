import type {
  AssetFormat,
  GitHubRateLimitInfo,
  GitHubSearchRepo,
  ReleaseAsset,
  TrackedRepo,
} from '../types/app';
import { getGitHubApiBase } from './gateway';
import { loadGitHubPat } from './storage';

const GITHUB_DIRECT_BASE = 'https://api.github.com';

const GITHUB_API_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
};

let latestRateLimit: GitHubRateLimitInfo | null = null;
const rateLimitListeners = new Set<(info: GitHubRateLimitInfo | null) => void>();

export function getLastRateLimitInfo(): GitHubRateLimitInfo | null {
  return latestRateLimit;
}

export function subscribeRateLimit(
  listener: (info: GitHubRateLimitInfo | null) => void
): () => void {
  rateLimitListeners.add(listener);
  return () => {
    rateLimitListeners.delete(listener);
  };
}

function recordRateLimit(
  response: Response,
  source: 'direct' | 'gateway'
): GitHubRateLimitInfo | null {
  const remainingRaw = response.headers.get('x-ratelimit-remaining');
  const limitRaw = response.headers.get('x-ratelimit-limit');
  const resetRaw = response.headers.get('x-ratelimit-reset');
  if (remainingRaw === null || limitRaw === null) {
    return null;
  }
  const remaining = Number.parseInt(remainingRaw, 10);
  const limit = Number.parseInt(limitRaw, 10);
  if (!Number.isFinite(remaining) || !Number.isFinite(limit)) {
    return null;
  }
  const resetSec = resetRaw ? Number.parseInt(resetRaw, 10) : NaN;
  const info: GitHubRateLimitInfo = {
    remaining,
    limit,
    resetAt: Number.isFinite(resetSec) && resetSec > 0 ? resetSec * 1000 : null,
    source,
  };
  latestRateLimit = info;
  for (const listener of rateLimitListeners) {
    listener(info);
  }
  return info;
}

export class GitHubRateLimitError extends Error {
  readonly resetAt: number | null;

  constructor(resetAt: number | null, message?: string) {
    const defaultMsg = resetAt
      ? formatRateLimitMessage(resetAt)
      : 'GitHub API 请求达到频率限制，请稍后重试';
    super(message || defaultMsg);
    this.name = 'GitHubRateLimitError';
    this.resetAt = resetAt;
  }
}

export function formatRateLimitMessage(resetAt: number | null): string {
  if (!resetAt) {
    return '已触及 GitHub 频率限制，请稍后重试';
  }
  const diffMs = resetAt - Date.now();
  if (diffMs <= 0) {
    return '已触及 GitHub 频率限制，配额即将重置';
  }
  const mins = Math.max(1, Math.ceil(diffMs / 60_000));
  return `已触及 GitHub 频率限制，约 ${mins} 分钟后重置`;
}

function resolveRequestBase(baseUrl: string): string {
  return baseUrl.startsWith('/api/') ? `.${baseUrl}` : baseUrl;
}

async function fetchGitHubApi(
  path: string,
  extraHeaders?: Record<string, string>
): Promise<{ response: Response; rateLimit: GitHubRateLimitInfo | null }> {
  const pat = loadGitHubPat();
  const baseHeaders: Record<string, string> = {
    ...GITHUB_API_HEADERS,
    ...(extraHeaders ?? {}),
  };

  // 用户本地配置 PAT 时直连 GitHub 官方接口，避免令牌经过第三方网关
  if (pat) {
    const response = await fetch(`${GITHUB_DIRECT_BASE}${path}`, {
      headers: {
        ...baseHeaders,
        Authorization: `Bearer ${pat}`,
      },
    });
    const rateLimit = recordRateLimit(response, 'direct');
    return { response, rateLimit };
  }

  const { baseUrl, usingGateway } = await getGitHubApiBase();
  const primaryBase = usingGateway ? resolveRequestBase(baseUrl) : baseUrl;
  try {
    const response = await fetch(`${primaryBase}${path}`, { headers: baseHeaders });
    if (usingGateway && response.status >= 500) {
      const fallbackRes = await fetch(`${GITHUB_DIRECT_BASE}${path}`, { headers: baseHeaders });
      return { response: fallbackRes, rateLimit: recordRateLimit(fallbackRes, 'direct') };
    }
    const source = usingGateway ? 'gateway' : 'direct';
    return { response, rateLimit: recordRateLimit(response, source) };
  } catch (err) {
    if (usingGateway) {
      const fallbackRes = await fetch(`${GITHUB_DIRECT_BASE}${path}`, { headers: baseHeaders });
      return { response: fallbackRes, rateLimit: recordRateLimit(fallbackRes, 'direct') };
    }
    throw err;
  }
}

interface RawGitHubRepo {
  full_name: string;
  name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  owner?: {
    avatar_url?: string;
  };
}

interface RawGitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type: string;
}

interface RawGitHubRelease {
  tag_name: string;
  name: string | null;
  draft: boolean;
  published_at: string | null;
  html_url: string;
  body: string | null;
  assets: RawGitHubAsset[];
}

interface RawGitHubSearchItem {
  id: number;
  full_name: string;
  name: string;
  description: string | null;
  stargazers_count: number;
  html_url: string;
  owner?: {
    avatar_url?: string;
  };
  updated_at: string;
  language: string | null;
  topics?: string[];
}

interface RawGitHubSearchResponse {
  items?: RawGitHubSearchItem[];
}

export function parseGitHubRepo(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  let candidate = trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (url.hostname.toLowerCase() !== 'github.com' && url.hostname.toLowerCase() !== 'www.github.com') {
        return null;
      }
      candidate = url.pathname;
    } catch {
      return null;
    }
  } else if (/^(?:www\.)?github\.com\//i.test(candidate)) {
    candidate = candidate.replace(/^(?:www\.)?github\.com\//i, '');
  }

  candidate = candidate.split('?')[0].split('#')[0];
  candidate = candidate.replace(/^\/+|\/+$/g, '');

  const parts = candidate.split('/').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  const validSegment = /^[A-Za-z0-9._-]+$/;
  if (!validSegment.test(owner) || !validSegment.test(repo)) {
    return null;
  }

  return `${owner}/${repo}`;
}

function getAssetFormat(name: string, preferApk = false): AssetFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.apk') && preferApk) {
    return 'apk';
  }
  if (lower.endsWith('.tipa')) {
    return 'tipa';
  }
  if (lower.endsWith('.ipa')) {
    return 'ipa';
  }
  return null;
}

function extractReleaseMatch(
  releasesData: RawGitHubRelease[],
  preferApk: boolean
): { release: RawGitHubRelease; assets: ReleaseAsset[] } | null {
  for (const release of releasesData) {
    if (release.draft) {
      continue;
    }
    const assets: ReleaseAsset[] = [];
    for (const asset of release.assets ?? []) {
      const format = getAssetFormat(asset.name, preferApk);
      if (!format) {
        continue;
      }
      assets.push({
        name: asset.name,
        downloadUrl: asset.browser_download_url,
        size: asset.size,
        contentType: asset.content_type,
        format,
      });
    }
    if (assets.length > 0) {
      if (preferApk) {
        assets.sort((a, b) => {
          const wa = a.format === 'apk' ? 0 : 1;
          const wb = b.format === 'apk' ? 0 : 1;
          return wa - wb;
        });
      }
      return { release, assets };
    }
  }
  return null;
}

function parseResetAtFromResponse(response: Response): number | null {
  const resetRaw = response.headers.get('x-ratelimit-reset');
  const sec = resetRaw ? Number.parseInt(resetRaw, 10) : NaN;
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : null;
}

function throwForResponseStatus(response: Response, targetLabel: string): void {
  if (response.status === 403 || response.status === 429) {
    throw new GitHubRateLimitError(parseResetAtFromResponse(response));
  }
  if (response.status === 404) {
    throw new Error(`未找到仓库 ${targetLabel}，请核对仓库名称`);
  }
  if (!response.ok) {
    throw new Error(`GitHub API 请求失败，状态码 ${response.status}`);
  }
}

export async function sniffGitHubRepo(
  repoInput: string,
  options?: { preferApk?: boolean }
): Promise<TrackedRepo> {
  const preferApk = Boolean(options?.preferApk);
  const parsedRepo = parseGitHubRepo(repoInput);
  if (!parsedRepo) {
    throw new Error('请输入有效的 GitHub 仓库地址或 owner/repo 格式');
  }

  const [repoResult, releasesResult] = await Promise.all([
    fetchGitHubApi(`/repos/${parsedRepo}`),
    fetchGitHubApi(`/repos/${parsedRepo}/releases?per_page=5`),
  ]);

  throwForResponseStatus(repoResult.response, parsedRepo);
  throwForResponseStatus(releasesResult.response, parsedRepo);

  const repoData = (await repoResult.response.json()) as RawGitHubRepo;
  const releasesData = (await releasesResult.response.json()) as RawGitHubRelease[];

  if (!Array.isArray(releasesData)) {
    throw new Error('无法解析该仓库的发布记录');
  }

  const matched = extractReleaseMatch(releasesData, preferApk);
  if (!matched) {
    throw new Error(`仓库 ${parsedRepo} 最近 5 个正式发布版本中未发现 .ipa 或 .tipa 安装包`);
  }

  const nowIso = new Date().toISOString();
  const fullRepo = repoData.full_name || parsedRepo;
  const version = matched.release.tag_name || matched.release.name || '未知版本';

  return {
    id: fullRepo.toLowerCase(),
    repo: fullRepo,
    name: repoData.name || fullRepo.split('/')[1] || fullRepo,
    repoUrl: repoData.html_url || `https://github.com/${fullRepo}`,
    description: repoData.description?.trim() || '暂无项目简介',
    stars: repoData.stargazers_count ?? 0,
    iconUrl: fullRepo.toLowerCase() === 'therenery/ipafetch' ? './logo.svg' : repoData.owner?.avatar_url ?? '',
    version,
    releaseName: matched.release.name?.trim() || version,
    publishedAt: matched.release.published_at ?? null,
    releaseUrl: matched.release.html_url || `https://github.com/${fullRepo}/releases`,
    releaseNotes: matched.release.body ?? '',
    assets: matched.assets,
    addedAt: nowIso,
    lastCheckedAt: nowIso,
    hasUpdate: false,
    etag: repoResult.response.headers.get('etag') || undefined,
    releasesEtag: releasesResult.response.headers.get('etag') || undefined,
  };
}

export interface TrackedCheckResult {
  status: 'not-modified' | 'updated' | 'unchanged';
  repo: TrackedRepo;
  rateLimit: GitHubRateLimitInfo | null;
}

export async function checkTrackedRepoUpdate(
  existing: TrackedRepo,
  options?: { preferApk?: boolean }
): Promise<TrackedCheckResult> {
  const preferApk = Boolean(options?.preferApk);
  const parsedRepo = parseGitHubRepo(existing.repo) || existing.repo;
  const condHeaders: Record<string, string> = {};
  if (existing.releasesEtag) {
    condHeaders['If-None-Match'] = existing.releasesEtag;
  }

  const { response, rateLimit } = await fetchGitHubApi(
    `/repos/${parsedRepo}/releases?per_page=5`,
    condHeaders
  );

  const nowIso = new Date().toISOString();
  if (response.status === 304) {
    return {
      status: 'not-modified',
      repo: {
        ...existing,
        lastCheckedAt: nowIso,
        errorMessage: undefined,
      },
      rateLimit,
    };
  }

  throwForResponseStatus(response, parsedRepo);

  const releasesData = (await response.json()) as RawGitHubRelease[];
  if (!Array.isArray(releasesData)) {
    throw new Error('无法解析该仓库的发布记录');
  }

  const matched = extractReleaseMatch(releasesData, preferApk);
  const nextEtag = response.headers.get('etag') || existing.releasesEtag;

  if (!matched) {
    return {
      status: 'unchanged',
      repo: {
        ...existing,
        lastCheckedAt: nowIso,
        releasesEtag: nextEtag,
        errorMessage: undefined,
      },
      rateLimit,
    };
  }

  const version = matched.release.tag_name || matched.release.name || existing.version;
  const changed = Boolean(version) && version !== existing.version;

  return {
    status: changed ? 'updated' : 'unchanged',
    repo: {
      ...existing,
      version,
      releaseName: matched.release.name?.trim() || version,
      publishedAt: matched.release.published_at ?? existing.publishedAt,
      releaseUrl: matched.release.html_url || existing.releaseUrl,
      releaseNotes: matched.release.body ?? existing.releaseNotes,
      assets: matched.assets,
      lastCheckedAt: nowIso,
      releasesEtag: nextEtag,
      hasUpdate: changed ? true : existing.hasUpdate,
      latestVersion: changed ? version : existing.latestVersion,
      errorMessage: undefined,
    },
    rateLimit,
  };
}

export interface ExplorePageResult {
  items: GitHubSearchRepo[];
  hasMore: boolean;
  rateLimited: boolean;
}

export async function exploreGitHubIpaRepos(
  page: number,
  perPage = 10
): Promise<ExplorePageResult> {
  const safePage = Math.max(1, Math.min(page, 10));
  const safePerPage = Math.max(1, Math.min(perPage, 20));
  const query = encodeURIComponent(
    'ios ipa OR trollstore OR sideload in:name,description,topics stars:>30'
  );

  const { response } = await fetchGitHubApi(
    `/search/repositories?q=${query}&sort=updated&order=desc&per_page=${safePerPage}&page=${safePage}`
  );

  if (response.status === 403 || response.status === 429) {
    return { items: [], hasMore: false, rateLimited: true };
  }
  if (!response.ok) {
    throw new Error(`探索加载失败，状态码 ${response.status}`);
  }

  const data = (await response.json()) as RawGitHubSearchResponse & {
    total_count?: number;
  };
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: GitHubSearchRepo[] = rawItems.map((item) => ({
    id: item.id,
    fullName: item.full_name,
    name: item.name,
    description: item.description?.trim() || '暂无项目简介',
    stars: item.stargazers_count ?? 0,
    htmlUrl: item.html_url,
    avatarUrl: item.owner?.avatar_url ?? '',
    updatedAt: item.updated_at,
    language: item.language ?? null,
    topics: Array.isArray(item.topics) ? item.topics : [],
  }));

  const hasMore = rawItems.length >= safePerPage && safePage < 10;
  return { items, hasMore, rateLimited: false };
}

export async function searchGitHubIpaRepos(query: string): Promise<GitHubSearchRepo[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const encoded = encodeURIComponent(`${trimmed} ios ipa`);
  const { response } = await fetchGitHubApi(
    `/search/repositories?q=${encoded}&sort=stars&per_page=12`
  );

  if (response.status === 403 || response.status === 429) {
    throw new GitHubRateLimitError(parseResetAtFromResponse(response));
  }
  if (!response.ok) {
    throw new Error(`GitHub 搜索失败，状态码 ${response.status}`);
  }

  const data = (await response.json()) as RawGitHubSearchResponse;
  const items = Array.isArray(data.items) ? data.items : [];

  return items.map((item) => ({
    id: item.id,
    fullName: item.full_name,
    name: item.name,
    description: item.description?.trim() || '暂无项目简介',
    stars: item.stargazers_count ?? 0,
    htmlUrl: item.html_url,
    avatarUrl: item.owner?.avatar_url ?? '',
    updatedAt: item.updated_at,
    language: item.language ?? null,
    topics: Array.isArray(item.topics) ? item.topics : [],
  }));
}
