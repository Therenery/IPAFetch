export type AppCategory = '模拟器' | '实用工具' | '影音阅读' | '游戏移植';

export type CompatibilityStatus = 'verified' | 'playable' | 'issues' | 'untested';

export type AssetFormat = 'ipa' | 'tipa';

export type FetchStatus = 'ok' | 'cached' | 'error';

export interface AppSource {
  id: string;
  name: string;
  repo: string;
  category: AppCategory;
  compatibility: CompatibilityStatus;
  compatNotes: string;
  tags: string[];
  assetRegex?: string;
}

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  contentType: string;
  format: AssetFormat;
}

export interface AppEntry {
  id: string;
  name: string;
  repo: string;
  repoUrl: string;
  category: AppCategory;
  compatibility: CompatibilityStatus;
  compatNotes: string;
  tags: string[];
  description: string;
  stars: number;
  iconUrl: string;
  version: string;
  releaseName: string;
  publishedAt: string | null;
  releaseUrl: string;
  releaseNotes: string;
  assets: ReleaseAsset[];
  fetchStatus: FetchStatus;
  errorMessage?: string;
}

export interface FailedRepoRecord {
  id: string;
  repo: string;
  reason: string;
  usedCache: boolean;
}

export interface AppsIndex {
  generatedAt: string;
  totalCount: number;
  failedRepos: FailedRepoRecord[];
  apps: AppEntry[];
}

export interface TrackedRepo {
  id: string;
  repo: string;
  name: string;
  repoUrl: string;
  description: string;
  stars: number;
  iconUrl: string;
  version: string;
  releaseName: string;
  publishedAt: string | null;
  releaseUrl: string;
  releaseNotes: string;
  assets: ReleaseAsset[];
  addedAt: string;
  lastCheckedAt: string;
  latestVersion?: string;
  hasUpdate?: boolean;
  errorMessage?: string;
}

export interface GitHubSearchRepo {
  id: number;
  fullName: string;
  name: string;
  description: string;
  stars: number;
  htmlUrl: string;
  avatarUrl: string;
  updatedAt: string;
  language: string | null;
  topics: string[];
}
