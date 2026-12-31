export type AppCategory = '模拟器' | '实用工具' | '影音阅读' | '游戏移植';

export type CompatibilityStatus = 'verified' | 'playable' | 'issues' | 'untested';

export type AssetFormat = 'ipa' | 'tipa' | 'apk';

export type FetchStatus = 'ok' | 'cached' | 'error';

export interface AppSource {
  id: string;
  name: string;
  repo: string;
  category: AppCategory;
  compatibility: CompatibilityStatus;
  compatNotes: string;
  customDescription?: string;
  platforms?: string[];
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
  customDescription?: string;
  platforms?: string[];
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
  etag?: string;
  releasesEtag?: string;
}

export interface GitHubRateLimitInfo {
  remaining: number;
  limit: number;
  resetAt: number | null;
  source: 'direct' | 'gateway';
}

export interface TelegramBotConfig {
  id: string;
  name: string;
  username: string;
  payloadTemplate: string;
  note?: string;
  dailyCount: number;
  dailyCountDate: string;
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

export interface AltStoreVersion {
  version: string;
  date: string | null;
  localizedDescription: string;
  downloadURL: string;
  size: number;
}

export interface AltStoreApp {
  bundleIdentifier: string;
  name: string;
  developerName: string;
  localizedDescription: string;
  iconURL: string;
  tintColor?: string;
  version: string;
  versionDate: string | null;
  versionDescription: string;
  downloadURL: string;
  size: number;
  versions: AltStoreVersion[];
}

export interface AltStoreRepoEntry {
  id: string;
  name: string;
  identifier: string;
  sourceUrl: string;
  description: string;
  iconUrl: string;
  tintColor?: string;
  website?: string;
  isPreset: boolean;
  updatedAt: string;
  appsCount: number;
  apps: AltStoreApp[];
  fetchStatus: FetchStatus;
  errorMessage?: string;
}

export interface FailedAltRepoRecord {
  id: string;
  url: string;
  reason: string;
  usedCache: boolean;
}

export interface RepoAppsIndex {
  generatedAt: string;
  totalRepos: number;
  totalApps: number;
  failedRepos: FailedAltRepoRecord[];
  repos: AltStoreRepoEntry[];
}

export interface ExternalSearchTemplate {
  id: string;
  name: string;
  urlTemplate: string;
}

export type AppStoreCountry = 'cn' | 'us' | 'hk' | 'jp';

export interface AppStoreApp {
  id: string;
  bundleId: string;
  name: string;
  developer: string;
  iconUrl: string;
  category: string;
  country: AppStoreCountry;
  version: string;
  description: string;
  fileSizeBytes: number;
  storeUrl: string;
  priceLabel: string;
  rank?: number;
}

export interface ExternalAppTemplate {
  id: string;
  name: string;
  urlTemplate: string;
  isPreset?: boolean;
}

export interface TrackedAppStoreItem {
  id: string; // `${country}:${trackId}`
  trackId: string;
  bundleId: string;
  country: AppStoreCountry;
  name: string;
  developer: string;
  iconUrl: string;
  storeUrl: string;
  installedVersion: string;
  officialVersion: string;
  releaseNotes?: string;
  currentVersionReleaseDate?: string | null;
  fileSizeBytes?: number;
  addedAt: string;
  lastCheckedAt: string;
  errorMessage?: string;
}

export interface ExternalJumpTemplateItem {
  id: string;
  name: string;
  urlTemplate: string;
}

export interface IPAFetchBackup {
  version: 2;
  exportedAt: string;
  tracked: TrackedRepo[];
  trackedAppStore?: TrackedAppStoreItem[];
  customRepos: AltStoreRepoEntry[];
  searchTemplates: ExternalSearchTemplate[];
  appTemplates?: ExternalAppTemplate[];
  externalTemplates?: ExternalJumpTemplateItem[];
  telegramBots?: TelegramBotConfig[];
  blockedFeedIds?: string[];
  preferFirefox?: boolean;
  githubMirror?: {
    enabled: boolean;
    prefix: string;
  };
}
