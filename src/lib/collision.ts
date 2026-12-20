import type {
  AltStoreRepoEntry,
  AppEntry,
  AppStoreApp,
  CompatibilityStatus,
} from '../types/app';
import { normalizeAppKey } from './feed';

export interface CollisionMatch {
  id: string;
  sourceName: string;
  sourceKind: 'github' | 'presetRepo' | 'customRepo';
  version: string;
  size: number;
  downloadUrl: string;
  format: 'ipa' | 'tipa';
  assetName: string;
  matchType: 'bundleId' | 'name';
  compatibility?: CompatibilityStatus;
}

function extractNameCandidates(name: string): string[] {
  const keys = new Set<string>();
  const fullKey = normalizeAppKey(name);
  if (fullKey) {
    keys.add(fullKey);
  }
  const head = name.split(/[-:：·—–|]/)[0]?.trim() || '';
  const headKey = normalizeAppKey(head);
  if (headKey.length >= 3) {
    keys.add(headKey);
  }
  return Array.from(keys);
}

function hasNameOverlap(appKeys: string[], targetName: string): boolean {
  const targetFull = normalizeAppKey(targetName);
  if (!targetFull) {
    return false;
  }
  for (const key of appKeys) {
    if (key === targetFull) {
      return true;
    }
  }
  const targetHead = targetName.split(/[-:：·—–|]/)[0]?.trim() || '';
  const targetHeadKey = normalizeAppKey(targetHead);
  if (targetHeadKey.length >= 3) {
    for (const key of appKeys) {
      if (key === targetHeadKey) {
        return true;
      }
    }
  }
  return false;
}

const SOURCE_ORDER: Record<CollisionMatch['sourceKind'], number> = {
  github: 0,
  presetRepo: 1,
  customRepo: 2,
};

export function findCollisionMatches(
  app: AppStoreApp,
  catalogApps: AppEntry[],
  presetRepos: AltStoreRepoEntry[],
  customRepos: AltStoreRepoEntry[]
): CollisionMatch[] {
  const targetBundleId = (app.bundleId || '').trim().toLowerCase();
  const appNameKeys = extractNameCandidates(app.name || '');

  const rawMatches: CollisionMatch[] = [];

  // 第一步：碰撞 GitHub 精选索引
  for (const entry of catalogApps) {
    if (!entry.assets || entry.assets.length === 0) {
      continue;
    }
    if (!hasNameOverlap(appNameKeys, entry.name)) {
      continue;
    }
    const asset = entry.assets[0];
    if (!asset.downloadUrl) {
      continue;
    }
    rawMatches.push({
      id: `gh:${entry.id}`,
      sourceName: 'GitHub 精选',
      sourceKind: 'github',
      version: entry.version,
      size: asset.size || 0,
      downloadUrl: asset.downloadUrl,
      format: asset.format,
      assetName: asset.name,
      matchType: 'name',
      compatibility: entry.compatibility,
    });
  }

  // 第二步：碰撞预置与自定义 AltStore / PlayCover 软件源
  const allRepos: Array<{ repo: AltStoreRepoEntry; kind: 'presetRepo' | 'customRepo' }> = [
    ...presetRepos.map((repo) => ({ repo, kind: 'presetRepo' as const })),
    ...customRepos.map((repo) => ({ repo, kind: 'customRepo' as const })),
  ];

  for (const { repo, kind } of allRepos) {
    for (const repoApp of repo.apps) {
      if (!repoApp.downloadURL) {
        continue;
      }
      const repoBundleId = (repoApp.bundleIdentifier || '').trim().toLowerCase();
      let matchType: 'bundleId' | 'name' | null = null;
      if (targetBundleId && repoBundleId && targetBundleId === repoBundleId) {
        matchType = 'bundleId';
      } else if (hasNameOverlap(appNameKeys, repoApp.name)) {
        matchType = 'name';
      }

      if (!matchType) {
        continue;
      }

      rawMatches.push({
        id: `${kind}:${repo.id}:${repoBundleId || normalizeAppKey(repoApp.name)}`,
        sourceName: repo.name || '外部软件源',
        sourceKind: kind,
        version: repoApp.version || 'latest',
        size: repoApp.size || 0,
        downloadUrl: repoApp.downloadURL,
        format: repoApp.downloadURL.toLowerCase().includes('.tipa') ? 'tipa' : 'ipa',
        assetName: repoApp.downloadURL.split('/').pop()?.split('?')[0] || `${repoApp.name}.ipa`,
        matchType,
      });
    }
  }

  // 按下载直链去重，优先保留 bundleId 精确匹配项
  rawMatches.sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === 'bundleId' ? -1 : 1;
    }
    return SOURCE_ORDER[a.sourceKind] - SOURCE_ORDER[b.sourceKind];
  });

  const seenUrls = new Set<string>();
  const deduped: CollisionMatch[] = [];
  for (const match of rawMatches) {
    const key = match.downloadUrl.trim().toLowerCase();
    if (seenUrls.has(key)) {
      continue;
    }
    seenUrls.add(key);
    deduped.push(match);
  }

  return deduped;
}
