import type {
  AssetFormat,
  GitHubSearchRepo,
  ReleaseAsset,
  TrackedRepo,
} from '../types/app';
import { getGitHubApiBase } from './gateway';

const GITHUB_DIRECT_BASE = 'https://api.github.com';

const GITHUB_API_HEADERS: HeadersInit = {
  Accept: 'application/vnd.github+json',
};

function resolveRequestBase(baseUrl: string): string {
  return baseUrl.startsWith('/api/') ? `.${baseUrl}` : baseUrl;
}

async function fetchGitHubApi(path: string, init?: RequestInit): Promise<Response> {
  const { baseUrl, usingGateway } = await getGitHubApiBase();
  const primaryBase = usingGateway ? resolveRequestBase(baseUrl) : baseUrl;
  try {
    const response = await fetch(`${primaryBase}${path}`, init);
    if (usingGateway && response.status >= 500) {
      return fetch(`${GITHUB_DIRECT_BASE}${path}`, init);
    }
    return response;
  } catch (err) {
    if (usingGateway) {
      return fetch(`${GITHUB_DIRECT_BASE}${path}`, init);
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

function throwForResponseStatus(response: Response, targetLabel: string): void {
  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub API 请求达到频率限制，请稍后重试');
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

  const [repoRes, releasesRes] = await Promise.all([
    fetchGitHubApi(`/repos/${parsedRepo}`, {
      headers: GITHUB_API_HEADERS,
    }),
    fetchGitHubApi(`/repos/${parsedRepo}/releases?per_page=5`, {
      headers: GITHUB_API_HEADERS,
    }),
  ]);

  throwForResponseStatus(repoRes, parsedRepo);
  throwForResponseStatus(releasesRes, parsedRepo);

  const repoData = (await repoRes.json()) as RawGitHubRepo;
  const releasesData = (await releasesRes.json()) as RawGitHubRelease[];

  if (!Array.isArray(releasesData)) {
    throw new Error('无法解析该仓库的发布记录');
  }

  let matchedRelease: RawGitHubRelease | null = null;
  let matchedAssets: ReleaseAsset[] = [];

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
      matchedRelease = release;
      matchedAssets = assets;
      break;
    }
  }

  if (!matchedRelease) {
    throw new Error(`仓库 ${parsedRepo} 最近 5 个正式发布版本中未发现 .ipa 或 .tipa 安装包`);
  }

  const nowIso = new Date().toISOString();
  const fullRepo = repoData.full_name || parsedRepo;
  const version = matchedRelease.tag_name || matchedRelease.name || '未知版本';

  return {
    id: fullRepo.toLowerCase(),
    repo: fullRepo,
    name: repoData.name || fullRepo.split('/')[1] || fullRepo,
    repoUrl: repoData.html_url || `https://github.com/${fullRepo}`,
    description: repoData.description?.trim() || '暂无项目简介',
    stars: repoData.stargazers_count ?? 0,
    iconUrl: fullRepo.toLowerCase() === 'therenery/ipafetch' ? './logo.svg' : repoData.owner?.avatar_url ?? '',
    version,
    releaseName: matchedRelease.name?.trim() || version,
    publishedAt: matchedRelease.published_at ?? null,
    releaseUrl: matchedRelease.html_url || `https://github.com/${fullRepo}/releases`,
    releaseNotes: matchedRelease.body ?? '',
    assets: matchedAssets,
    addedAt: nowIso,
    lastCheckedAt: nowIso,
    hasUpdate: false,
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

  const response = await fetchGitHubApi(
    `/search/repositories?q=${query}&sort=updated&order=desc&per_page=${safePerPage}&page=${safePage}`,
    {
      headers: GITHUB_API_HEADERS,
    }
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
  const response = await fetchGitHubApi(
    `/search/repositories?q=${encoded}&sort=stars&per_page=12`,
    {
      headers: GITHUB_API_HEADERS,
    }
  );

  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub 搜索请求达到频率限制，请稍后重试');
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
