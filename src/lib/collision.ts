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
  format: 'ipa' | 'tipa' | 'apk';
  assetName: string;
  matchType: 'bundleId' | 'name';
  compatibility?: CompatibilityStatus;
}

const NAME_SPLIT_RE = new RegExp('[:：·—–|\\u002d]');

function extractNameCandidates(name: string): string[] {
  const keys = new Set<string>();
  const fullKey = normalizeAppKey(name);
  if (fullKey) {
    keys.add(fullKey);
  }
  const head = name.split(NAME_SPLIT_RE)[0]?.trim() || '';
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
  const targetHead = targetName.split(NAME_SPLIT_RE)[0]?.trim() || '';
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

function parseVersionSegments(raw: string): number[] | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^\d+(?:\.\d+)*/);
  if (!match) {
    return null;
  }
  return match[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
}

export function compareVersionsDesc(a: string, b: string): number {
  const va = parseVersionSegments(a);
  const vb = parseVersionSegments(b);
  if (va && vb) {
    const len = Math.max(va.length, vb.length);
    for (let i = 0; i < len; i += 1) {
      const da = va[i] ?? 0;
      const db = vb[i] ?? 0;
      if (da !== db) {
        return db - da;
      }
    }
    return 0;
  }
  if (va && !vb) return -1;
  if (!va && vb) return 1;
  return 0;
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
  customRepos: AltStoreRepoEntry[],
  discoveredApps: AppEntry[] = []
): CollisionMatch[] {
  const targetBundleId = (app.bundleId || '').trim().toLowerCase();
  const appNameKeys = extractNameCandidates(app.name || '');

  const rawMatches: CollisionMatch[] = [];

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

  for (const entry of discoveredApps) {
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
      id: `ghd:${entry.id}`,
      sourceName: 'GitHub 自动收录',
      sourceKind: 'github',
      version: entry.version,
      size: asset.size || 0,
      downloadUrl: asset.downloadUrl,
      format: asset.format,
      assetName: asset.name,
      matchType: 'name',
      compatibility: undefined,
    });
  }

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

  // 排序优先级：版本号降序 → 含 iDroid 兼容标注的 GitHub 精选 → bundleId 精确匹配 → 预置源 → 自定义源
  rawMatches.sort((a, b) => {
    const verCmp = compareVersionsDesc(a.version, b.version);
    if (verCmp !== 0) {
      return verCmp;
    }
    const aHasCompat = a.sourceKind === 'github' && Boolean(a.compatibility);
    const bHasCompat = b.sourceKind === 'github' && Boolean(b.compatibility);
    if (aHasCompat !== bHasCompat) {
      return aHasCompat ? -1 : 1;
    }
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
