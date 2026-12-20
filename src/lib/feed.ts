import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AppCategory,
  AppEntry,
  CompatibilityStatus,
} from '../types/app';

export interface FeedItem {
  id: string;
  kind: 'github' | 'repoApp';
  name: string;
  description: string;
  iconUrl: string;
  version: string;
  updatedAt: string | null;
  stars: number;
  size: number;
  sourceLabel: string;
  extraSources: string[];
  isCustomRepo: boolean;
  isDiscovered?: boolean;
  compatibility?: CompatibilityStatus;
  category?: AppCategory;
  platforms?: string[];
  format?: 'ipa' | 'tipa' | 'apk';
  repoName?: string;
  catalogApp?: AppEntry;
  repoApp?: AltStoreApp;
}

export function normalizeAppKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function getLatestAssetSize(app: AppEntry): number {
  if (!app.assets || app.assets.length === 0) {
    return 0;
  }
  return app.assets[0].size || 0;
}

function getLatestAssetFormat(app: AppEntry): 'ipa' | 'tipa' | 'apk' {
  if (!app.assets || app.assets.length === 0) {
    return 'ipa';
  }
  return app.assets[0].format;
}

function appendUniqueSource(item: FeedItem, label: string): void {
  if (!label || item.sourceLabel === label || item.extraSources.includes(label)) {
    return;
  }
  item.extraSources.push(label);
}

function parseTimeMs(iso: string | null | undefined): number {
  if (!iso) {
    return 0;
  }
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildUnifiedFeed(
  apps: AppEntry[],
  presetRepos: AltStoreRepoEntry[],
  customRepos: AltStoreRepoEntry[],
  discoveredApps: AppEntry[] = []
): FeedItem[] {
  const result: FeedItem[] = [];
  const byNameKey = new Map<string, FeedItem>();
  const byBundleId = new Map<string, FeedItem>();
  const byRepoName = new Set<string>();

  // 第一步：优先收录全部 GitHub 精选，保留 iDroid 兼容徽章与 Star 数据
  for (const app of apps) {
    const item: FeedItem = {
      id: `gh:${app.id}`,
      kind: 'github',
      name: app.name,
      description: app.description,
      iconUrl: app.iconUrl,
      version: app.version,
      updatedAt: app.publishedAt,
      stars: app.stars,
      size: getLatestAssetSize(app),
      sourceLabel: 'GitHub 精选',
      extraSources: [],
      isCustomRepo: false,
      compatibility: app.compatibility,
      category: app.category,
      platforms: app.platforms,
      format: getLatestAssetFormat(app),
      repoName: app.repo,
      catalogApp: app,
    };
    result.push(item);
    const nameKey = normalizeAppKey(app.name);
    if (nameKey) {
      byNameKey.set(nameKey, item);
    }
    const repoKey = (app.repo || '').trim().toLowerCase();
    if (repoKey) {
      byRepoName.add(repoKey);
    }
  }

  // 第二步：合并预置源与用户自定义源，按 bundleIdentifier 与归一化名称智能去重
  const allRepos: Array<{ repo: AltStoreRepoEntry; isCustom: boolean }> = [
    ...presetRepos.map((repo) => ({ repo, isCustom: false })),
    ...customRepos.map((repo) => ({ repo, isCustom: true })),
  ];

  for (const { repo, isCustom } of allRepos) {
    const repoLabel = repo.name || '外部软件源';
    for (const app of repo.apps) {
      const nameKey = normalizeAppKey(app.name);
      const bundleKey = (app.bundleIdentifier || '').trim().toLowerCase();

      const existing =
        (bundleKey ? byBundleId.get(bundleKey) : undefined) ||
        (nameKey ? byNameKey.get(nameKey) : undefined);

      if (existing) {
        appendUniqueSource(existing, repoLabel);
        if (existing.kind === 'repoApp') {
          const existingTime = parseTimeMs(existing.updatedAt);
          const candidateTime = parseTimeMs(app.versionDate);
          if (candidateTime > existingTime) {
            existing.version = app.version;
            existing.updatedAt = app.versionDate;
            existing.size = app.size;
            existing.description = app.localizedDescription || existing.description;
            existing.repoApp = app;
          }
          if (!existing.iconUrl && app.iconURL) {
            existing.iconUrl = app.iconURL;
          }
        }
        if (bundleKey && !byBundleId.has(bundleKey)) {
          byBundleId.set(bundleKey, existing);
        }
        continue;
      }

      const item: FeedItem = {
        id: `repo:${repo.id}:${bundleKey || nameKey || app.name}`,
        kind: 'repoApp',
        name: app.name,
        description: app.localizedDescription || `${app.developerName} 发布的开源或独立应用`,
        iconUrl: app.iconURL,
        version: app.version,
        updatedAt: app.versionDate,
        stars: 0,
        size: app.size,
        sourceLabel: repoLabel,
        extraSources: [],
        isCustomRepo: isCustom,
        format: app.downloadURL.toLowerCase().includes('.tipa') ? 'tipa' : 'ipa',
        repoName: repoLabel,
        repoApp: app,
      };
      result.push(item);
      if (nameKey) {
        byNameKey.set(nameKey, item);
      }
      if (bundleKey) {
        byBundleId.set(bundleKey, item);
      }
    }
  }

  // 第三步：合并自动发现索引，按仓库名与归一化名称去重，保留人工精选与软件源结果优先
  for (const app of discoveredApps) {
    const repoKey = (app.repo || '').trim().toLowerCase();
    const nameKey = normalizeAppKey(app.name);
    if ((repoKey && byRepoName.has(repoKey)) || (nameKey && byNameKey.has(nameKey))) {
      continue;
    }

    const item: FeedItem = {
      id: `ghd:${app.id}`,
      kind: 'github',
      name: app.name,
      description: app.description,
      iconUrl: app.iconUrl,
      version: app.version,
      updatedAt: app.publishedAt,
      stars: app.stars,
      size: getLatestAssetSize(app),
      sourceLabel: 'GitHub 自动收录',
      extraSources: [],
      isCustomRepo: false,
      isDiscovered: true,
      category: app.category,
      platforms: app.platforms,
      format: getLatestAssetFormat(app),
      repoName: app.repo,
      catalogApp: app,
    };
    result.push(item);
    if (repoKey) {
      byRepoName.add(repoKey);
    }
    if (nameKey) {
      byNameKey.set(nameKey, item);
    }
  }

  return result;
}

export function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = (seed >>> 0) || 1;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
