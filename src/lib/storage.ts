import type { ReleaseAsset, TrackedRepo } from '../types/app';

export const TRACKED_STORAGE_KEY = 'idroidhub_tracked_v1';

function isValidAsset(value: unknown): value is ReleaseAsset {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const asset = value as Partial<ReleaseAsset>;
  return (
    typeof asset.name === 'string' &&
    typeof asset.downloadUrl === 'string' &&
    typeof asset.size === 'number' &&
    typeof asset.contentType === 'string' &&
    (asset.format === 'ipa' || asset.format === 'tipa')
  );
}

function normalizeTrackedRepo(raw: unknown): TrackedRepo | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Partial<TrackedRepo>;
  if (typeof item.repo !== 'string' || !item.repo.includes('/')) {
    return null;
  }
  const repo = item.repo.trim();
  if (!repo) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const fallbackName = repo.split('/')[1] || repo;
  const assets = Array.isArray(item.assets) ? item.assets.filter(isValidAsset) : [];

  return {
    id: repo.toLowerCase(),
    repo,
    name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : fallbackName,
    repoUrl:
      typeof item.repoUrl === 'string' && item.repoUrl.trim()
        ? item.repoUrl.trim()
        : `https://github.com/${repo}`,
    description: typeof item.description === 'string' ? item.description : '暂无项目简介',
    stars: typeof item.stars === 'number' && Number.isFinite(item.stars) ? item.stars : 0,
    iconUrl: typeof item.iconUrl === 'string' ? item.iconUrl : '',
    version: typeof item.version === 'string' && item.version.trim() ? item.version.trim() : '未知版本',
    releaseName:
      typeof item.releaseName === 'string' && item.releaseName.trim()
        ? item.releaseName.trim()
        : typeof item.version === 'string' && item.version.trim()
          ? item.version.trim()
          : '未知版本',
    publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt : null,
    releaseUrl:
      typeof item.releaseUrl === 'string' && item.releaseUrl.trim()
        ? item.releaseUrl.trim()
        : `https://github.com/${repo}/releases`,
    releaseNotes: typeof item.releaseNotes === 'string' ? item.releaseNotes : '',
    assets,
    addedAt: typeof item.addedAt === 'string' && item.addedAt ? item.addedAt : nowIso,
    lastCheckedAt:
      typeof item.lastCheckedAt === 'string' && item.lastCheckedAt ? item.lastCheckedAt : nowIso,
    latestVersion: typeof item.latestVersion === 'string' ? item.latestVersion : undefined,
    hasUpdate: typeof item.hasUpdate === 'boolean' ? item.hasUpdate : false,
    errorMessage: typeof item.errorMessage === 'string' ? item.errorMessage : undefined,
  };
}

export function loadTrackedRepos(): TrackedRepo[] {
  try {
    const raw = window.localStorage.getItem(TRACKED_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((item) => normalizeTrackedRepo(item))
      .filter((item): item is TrackedRepo => item !== null);
  } catch {
    return [];
  }
}

export function saveTrackedRepos(repos: TrackedRepo[]): void {
  try {
    window.localStorage.setItem(TRACKED_STORAGE_KEY, JSON.stringify(repos));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function exportTrackedJson(repos: TrackedRepo[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      repos,
    },
    null,
    2
  );
}

export function parseAndMergeImportedJson(
  rawJson: string,
  existing: TrackedRepo[]
): { merged: TrackedRepo[]; addedCount: number; updatedCount: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSON 格式无效，请检查文件内容是否完整');
  }

  let list: unknown[];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { repos?: unknown }).repos)
  ) {
    list = (parsed as { repos: unknown[] }).repos;
  } else {
    throw new Error('导入格式不受支持，需要仓库数组或包含 repos 数组的对象');
  }

  if (list.length === 0) {
    return {
      merged: [...existing],
      addedCount: 0,
      updatedCount: 0,
    };
  }

  const repoMap = new Map<string, TrackedRepo>();
  for (const item of existing) {
    repoMap.set(item.repo.toLowerCase(), item);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let validCount = 0;

  for (const rawItem of list) {
    const normalized = normalizeTrackedRepo(rawItem);
    if (!normalized) {
      continue;
    }
    validCount += 1;
    const key = normalized.repo.toLowerCase();
    const prev = repoMap.get(key);
    if (prev) {
      repoMap.set(key, {
        ...prev,
        ...normalized,
        id: key,
        addedAt: prev.addedAt || normalized.addedAt,
      });
      updatedCount += 1;
    } else {
      repoMap.set(key, {
        ...normalized,
        id: key,
      });
      addedCount += 1;
    }
  }

  if (validCount === 0) {
    throw new Error('未在导入数据中找到有效的仓库记录');
  }

  return {
    merged: Array.from(repoMap.values()),
    addedCount,
    updatedCount,
  };
}
