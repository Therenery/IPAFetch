import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AltStoreVersion,
  AppStoreCountry,
  ExternalAppTemplate,
  ExternalSearchTemplate,
  IPAFetchBackup,
  ReleaseAsset,
  TelegramBotConfig,
  TrackedAppStoreItem,
  TrackedRepo,
} from '../types/app';
import {
  DEFAULT_APP_TEMPLATES,
  DEFAULT_TELEGRAM_BOTS,
  LEGACY_PRESET_TEMPLATE_IDS,
} from './templates';
import {
  DEFAULT_EXTERNAL_TEMPLATES,
  normalizeExternalTemplate,
} from './externalTemplates';
import type { ExternalJumpTemplate } from './externalTemplates';
import {
  DEFAULT_GITHUB_MIRROR_CONFIG,
  normalizeMirrorPrefix,
} from './downloadMirror';
import type { GitHubMirrorConfig } from './downloadMirror';

export const TRACKED_STORAGE_KEY = 'idroidhub_tracked_v1';
export const CUSTOM_REPOS_STORAGE_KEY = 'ipafetch_custom_repos_v1';
export const SEARCH_TEMPLATES_STORAGE_KEY = 'ipafetch_search_templates_v1';
export const APP_TEMPLATES_STORAGE_KEY = 'ipafetch_app_templates_v1';
export const BOOTSTRAP_SEEDED_KEY = 'ipafetch_bootstrap_seeded_v1';
export const ONBOARDING_DONE_KEY = 'ipafetch_onboarding_v1';
export const DEVICE_PROFILE_KEY = 'ipafetch_device_profile';
export const ENABLED_CHANNELS_KEY = 'ipafetch_enabled_channels_v1';

export type DeviceProfile = 'idroid' | 'ios' | 'browser';
export type OpenSourceChannelId = 'emulators-games' | 'media-reading' | 'tools-dev';

export const OPEN_SOURCE_CHANNELS: Array<{
  id: OpenSourceChannelId;
  label: string;
  description: string;
  categories: string[];
}> = [
  {
    id: 'emulators-games',
    label: '开源模拟器与游戏移植',
    description: '掌机与主机模拟器、开源游戏客户端与移植版。',
    categories: ['模拟器', '游戏移植'],
  },
  {
    id: 'media-reading',
    label: '影音阅读与社区',
    description: '开源播放器、漫画阅读、流媒体与社区客户端。',
    categories: ['影音阅读'],
  },
  {
    id: 'tools-dev',
    label: '效率与开发工具',
    description: '文件管理、终端、笔记、系统工具与其他实用项目。',
    categories: ['实用工具'],
  },
];

export const ALL_OPEN_SOURCE_CHANNEL_IDS: OpenSourceChannelId[] = OPEN_SOURCE_CHANNELS.map(
  (item) => item.id
);

export function loadDeviceProfile(): DeviceProfile | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_PROFILE_KEY);
    if (raw === 'idroid' || raw === 'ios' || raw === 'browser') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveDeviceProfile(profile: DeviceProfile): void {
  try {
    window.localStorage.setItem(DEVICE_PROFILE_KEY, profile);
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadEnabledChannels(): OpenSourceChannelId[] {
  try {
    const raw = window.localStorage.getItem(ENABLED_CHANNELS_KEY);
    if (!raw) {
      return [...ALL_OPEN_SOURCE_CHANNEL_IDS];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...ALL_OPEN_SOURCE_CHANNEL_IDS];
    }
    const valid = parsed.filter(
      (item): item is OpenSourceChannelId =>
        item === 'emulators-games' || item === 'media-reading' || item === 'tools-dev'
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : [...ALL_OPEN_SOURCE_CHANNEL_IDS];
  } catch {
    return [...ALL_OPEN_SOURCE_CHANNEL_IDS];
  }
}

export function saveEnabledChannels(channels: OpenSourceChannelId[]): void {
  const safe =
    channels.length > 0 ? Array.from(new Set(channels)) : [...ALL_OPEN_SOURCE_CHANNEL_IDS];
  try {
    window.localStorage.setItem(ENABLED_CHANNELS_KEY, JSON.stringify(safe));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function isOnboardingCompleted(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(): void {
  try {
    window.localStorage.setItem(ONBOARDING_DONE_KEY, '1');
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function shouldShowOnboarding(
  customRepos: AltStoreRepoEntry[],
  trackedRepos: TrackedRepo[]
): boolean {
  if (isOnboardingCompleted()) {
    return false;
  }
  const hasCustomRepos = customRepos.length > 0;
  const hasUserTrackedRepos = trackedRepos.some(
    (item) => item.repo.toLowerCase() !== 'therenery/ipafetch'
  );
  if (hasCustomRepos || hasUserTrackedRepos) {
    // 老用户免打扰，自动标记为已完成
    markOnboardingCompleted();
    return false;
  }
  return true;
}
export const TG_BOT_STORAGE_KEY = 'ipafetch_tg_bot_v1';
export const TELEGRAM_BOTS_STORAGE_KEY = 'ipafetch_tg_bots_v2';
export const ACTIVE_TG_BOT_ID_KEY = 'ipafetch_active_tg_bot_v1';
export const DEFAULT_TG_BOT = 'eeveedecrypterbot';

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeTelegramBot(
  raw: unknown,
  todayKey: string = getLocalDateKey()
): TelegramBotConfig | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Partial<TelegramBotConfig>;
  const cleanedUser = sanitizeTgBotUsername(String(rec.username || ''));
  const rawTrimmed = String(rec.username || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/^https?:\/\/t\.me\//i, '')
    .split(/[/?#]/)[0]
    .trim();
  if (!/^[a-zA-Z0-9_]{3,64}$/.test(rawTrimmed)) {
    return null;
  }
  const username = rawTrimmed || cleanedUser;
  const name =
    typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : username;
  const payloadTemplate =
    typeof rec.payloadTemplate === 'string' && rec.payloadTemplate.trim()
      ? rec.payloadTemplate.trim()
      : '{url}';
  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : `bot-${username.toLowerCase()}`;
  const isToday = rec.dailyCountDate === todayKey;
  const dailyCount =
    isToday && typeof rec.dailyCount === 'number' && Number.isFinite(rec.dailyCount) && rec.dailyCount >= 0
      ? Math.floor(rec.dailyCount)
      : 0;

  return {
    id,
    name,
    username,
    payloadTemplate,
    ...(typeof rec.note === 'string' && rec.note.trim() ? { note: rec.note.trim() } : {}),
    dailyCount,
    dailyCountDate: todayKey,
  };
}

export function loadTelegramBots(todayKey: string = getLocalDateKey()): TelegramBotConfig[] {
  try {
    const raw = window.localStorage.getItem(TELEGRAM_BOTS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const normalized = parsed
          .map((item) => normalizeTelegramBot(item, todayKey))
          .filter((item): item is TelegramBotConfig => item !== null);
        if (normalized.length > 0) {
          return normalized;
        }
      }
    }

    // 平滑迁移旧版单机器人配置
    const defaults = DEFAULT_TELEGRAM_BOTS.map((bot) => ({
      ...bot,
      dailyCount: 0,
      dailyCountDate: todayKey,
    }));
    const legacyRaw = window.localStorage.getItem(TG_BOT_STORAGE_KEY);
    if (legacyRaw && legacyRaw.trim()) {
      const legacyUser = sanitizeTgBotUsername(legacyRaw);
      if (legacyUser.toLowerCase() !== DEFAULT_TG_BOT.toLowerCase()) {
        return [
          ...defaults,
          {
            id: `bot-legacy-${legacyUser.toLowerCase()}`,
            name: `@${legacyUser}`,
            username: legacyUser,
            payloadTemplate: '{url}',
            note: '由旧版配置自动迁移',
            dailyCount: 0,
            dailyCountDate: todayKey,
          },
        ];
      }
    }
    return defaults;
  } catch {
    return DEFAULT_TELEGRAM_BOTS.map((bot) => ({
      ...bot,
      dailyCount: 0,
      dailyCountDate: todayKey,
    }));
  }
}

export function saveTelegramBots(bots: TelegramBotConfig[]): void {
  try {
    window.localStorage.setItem(TELEGRAM_BOTS_STORAGE_KEY, JSON.stringify(bots));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadActiveTgBotId(bots: TelegramBotConfig[]): string {
  try {
    const stored = window.localStorage.getItem(ACTIVE_TG_BOT_ID_KEY);
    if (stored && bots.some((b) => b.id === stored)) {
      return stored;
    }
    const legacyRaw = window.localStorage.getItem(TG_BOT_STORAGE_KEY);
    if (legacyRaw && legacyRaw.trim()) {
      const legacyUser = sanitizeTgBotUsername(legacyRaw).toLowerCase();
      const matched = bots.find((b) => b.username.toLowerCase() === legacyUser);
      if (matched) {
        return matched.id;
      }
    }
  } catch {
    // ignore
  }
  return bots[0]?.id ?? DEFAULT_TELEGRAM_BOTS[0].id;
}

export function saveActiveTgBotId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_TG_BOT_ID_KEY, id);
  } catch {
    // ignore
  }
}

export function incrementBotDailyCount(
  bots: TelegramBotConfig[],
  botId: string,
  todayKey: string = getLocalDateKey()
): TelegramBotConfig[] {
  return bots.map((bot) => {
    if (bot.id !== botId) {
      return bot;
    }
    const baseCount = bot.dailyCountDate === todayKey ? bot.dailyCount : 0;
    return {
      ...bot,
      dailyCount: baseCount + 1,
      dailyCountDate: todayKey,
    };
  });
}
export const LAST_SYNC_AT_KEY = 'ipafetch_last_sync_at_v1';
export const DISCOVER_MODE_STORAGE_KEY = 'ipafetch_discover_mode_v1';
export const GITHUB_PAT_STORAGE_KEY = 'ipafetch_github_pat_v1';
export const GITHUB_MIRROR_STORAGE_KEY = 'ipafetch_github_mirror_v1';
export const EXTERNAL_TEMPLATES_STORAGE_KEY = 'ipafetch_external_templates_v1';
export const TRACKED_APPSTORE_STORAGE_KEY = 'ipafetch_tracked_appstore_v1';
export const PREFER_FIREFOX_STORAGE_KEY = 'ipafetch_prefer_firefox_v1';
export const DISCLAIMER_ACCEPTED_KEY = 'ipafetch_disclaimer_accepted_v1';
export const BLOCKED_FEED_IDS_KEY = 'ipafetch_blocked_feed_ids_v1';
export const SEEN_DISCOVER_IDS_KEY = 'ipafetch_seen_discover_ids_v1';
export const ALTSTORE_GIST_SYNC_KEY = 'ipafetch_altstore_gist_sync_v1';

const MAX_SEEN_DISCOVER_IDS = 2000;

export interface AltStoreGistSyncState {
  gistId: string;
  rawUrl: string;
  htmlUrl?: string;
  lastSyncedAt: string;
  exportedCount?: number;
}

function normalizeStringIdList(raw: unknown, maxLen?: number): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }
  if (typeof maxLen === 'number' && maxLen > 0 && result.length > maxLen) {
    return result.slice(result.length - maxLen);
  }
  return result;
}

export function loadBlockedFeedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(BLOCKED_FEED_IDS_KEY);
    if (!raw) return [];
    return normalizeStringIdList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveBlockedFeedIds(ids: string[]): void {
  const safe = normalizeStringIdList(ids);
  try {
    window.localStorage.setItem(BLOCKED_FEED_IDS_KEY, JSON.stringify(safe));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadSeenDiscoverIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SEEN_DISCOVER_IDS_KEY);
    if (!raw) return [];
    return normalizeStringIdList(JSON.parse(raw), MAX_SEEN_DISCOVER_IDS);
  } catch {
    return [];
  }
}

export function saveSeenDiscoverIds(ids: string[]): void {
  const safe = normalizeStringIdList(ids, MAX_SEEN_DISCOVER_IDS);
  try {
    window.localStorage.setItem(SEEN_DISCOVER_IDS_KEY, JSON.stringify(safe));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadAltStoreGistSync(): AltStoreGistSyncState | null {
  try {
    const raw = window.localStorage.getItem(ALTSTORE_GIST_SYNC_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Partial<AltStoreGistSyncState>;
    if (typeof rec.gistId !== 'string' || !rec.gistId.trim()) return null;
    if (typeof rec.rawUrl !== 'string' || !rec.rawUrl.trim()) return null;
    if (typeof rec.lastSyncedAt !== 'string' || !rec.lastSyncedAt.trim()) return null;
    return {
      gistId: rec.gistId.trim(),
      rawUrl: rec.rawUrl.trim(),
      ...(typeof rec.htmlUrl === 'string' && rec.htmlUrl.trim() ? { htmlUrl: rec.htmlUrl.trim() } : {}),
      lastSyncedAt: rec.lastSyncedAt.trim(),
      ...(typeof rec.exportedCount === 'number' && Number.isFinite(rec.exportedCount)
        ? { exportedCount: Math.max(0, Math.floor(rec.exportedCount)) }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveAltStoreGistSync(state: AltStoreGistSyncState | null): void {
  try {
    if (!state) {
      window.localStorage.removeItem(ALTSTORE_GIST_SYNC_KEY);
    } else {
      window.localStorage.setItem(ALTSTORE_GIST_SYNC_KEY, JSON.stringify(state));
    }
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function isDisclaimerAccepted(): boolean {
  try {
    return window.localStorage.getItem(DISCLAIMER_ACCEPTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markDisclaimerAccepted(): void {
  try {
    window.localStorage.setItem(DISCLAIMER_ACCEPTED_KEY, '1');
  } catch {
    // 忽略隐私模式异常
  }
}

export function loadPreferFirefox(): boolean {
  try {
    return window.localStorage.getItem(PREFER_FIREFOX_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePreferFirefox(prefer: boolean): void {
  try {
    window.localStorage.setItem(PREFER_FIREFOX_STORAGE_KEY, prefer ? '1' : '0');
  } catch {
    // 忽略隐私模式异常
  }
}

export function loadExternalTemplates(): ExternalJumpTemplate[] {
  try {
    const raw = window.localStorage.getItem(EXTERNAL_TEMPLATES_STORAGE_KEY);
    if (!raw) {
      return [...DEFAULT_EXTERNAL_TEMPLATES];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_EXTERNAL_TEMPLATES];
    }
    return parsed
      .map((item) => normalizeExternalTemplate(item))
      .filter((item): item is ExternalJumpTemplate => item !== null);
  } catch {
    return [...DEFAULT_EXTERNAL_TEMPLATES];
  }
}

export function saveExternalTemplates(templates: ExternalJumpTemplate[]): void {
  const safe = templates
    .map((item) => normalizeExternalTemplate(item))
    .filter((item): item is ExternalJumpTemplate => item !== null);
  try {
    window.localStorage.setItem(EXTERNAL_TEMPLATES_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // 忽略隐私模式异常
  }
}

function normalizeTrackedAppStoreItem(raw: unknown): TrackedAppStoreItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<TrackedAppStoreItem>;
  const trackId = typeof rec.trackId === 'string' ? rec.trackId.trim() : '';
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  if (!/^\d{4,15}$/.test(trackId) || !name) return null;
  const country: AppStoreCountry =
    rec.country === 'us' || rec.country === 'hk' || rec.country === 'jp' ? rec.country : 'cn';
  const nowIso = new Date().toISOString();
  return {
    id: `${country}:${trackId}`,
    trackId,
    bundleId: typeof rec.bundleId === 'string' ? rec.bundleId.trim() : '',
    country,
    name,
    developer: typeof rec.developer === 'string' ? rec.developer.trim() : '',
    iconUrl: typeof rec.iconUrl === 'string' ? rec.iconUrl.trim() : '',
    storeUrl:
      typeof rec.storeUrl === 'string' && rec.storeUrl.trim()
        ? rec.storeUrl.trim()
        : `https://apps.apple.com/${country}/app/id${trackId}`,
    installedVersion: typeof rec.installedVersion === 'string' ? rec.installedVersion.trim() : '',
    officialVersion: typeof rec.officialVersion === 'string' ? rec.officialVersion.trim() : '',
    ...(typeof rec.releaseNotes === 'string' && rec.releaseNotes
      ? { releaseNotes: rec.releaseNotes }
      : {}),
    ...(typeof rec.currentVersionReleaseDate === 'string' || rec.currentVersionReleaseDate === null
      ? { currentVersionReleaseDate: rec.currentVersionReleaseDate }
      : {}),
    ...(typeof rec.fileSizeBytes === 'number' && Number.isFinite(rec.fileSizeBytes) && rec.fileSizeBytes > 0
      ? { fileSizeBytes: rec.fileSizeBytes }
      : {}),
    addedAt: typeof rec.addedAt === 'string' && rec.addedAt ? rec.addedAt : nowIso,
    lastCheckedAt:
      typeof rec.lastCheckedAt === 'string' && rec.lastCheckedAt ? rec.lastCheckedAt : nowIso,
    ...(typeof rec.errorMessage === 'string' && rec.errorMessage
      ? { errorMessage: rec.errorMessage }
      : {}),
  };
}

export function loadTrackedAppStore(): TrackedAppStoreItem[] {
  try {
    const raw = window.localStorage.getItem(TRACKED_APPSTORE_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeTrackedAppStoreItem(item))
      .filter((item): item is TrackedAppStoreItem => item !== null);
  } catch {
    return [];
  }
}

export function saveTrackedAppStore(items: TrackedAppStoreItem[]): void {
  try {
    window.localStorage.setItem(TRACKED_APPSTORE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // 忽略隐私模式异常
  }
}

export function loadGitHubMirrorConfig(): GitHubMirrorConfig {
  try {
    const raw = window.localStorage.getItem(GITHUB_MIRROR_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_GITHUB_MIRROR_CONFIG };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_GITHUB_MIRROR_CONFIG };
    }
    const rec = parsed as Partial<GitHubMirrorConfig>;
    const normalized = typeof rec.prefix === 'string' ? normalizeMirrorPrefix(rec.prefix) : null;
    if (!normalized) {
      return { enabled: false, prefix: '' };
    }
    return {
      enabled: Boolean(rec.enabled),
      prefix: normalized,
    };
  } catch {
    return { ...DEFAULT_GITHUB_MIRROR_CONFIG };
  }
}

export function saveGitHubMirrorConfig(config: GitHubMirrorConfig): void {
  const normalized = config.prefix ? normalizeMirrorPrefix(config.prefix) : null;
  const safe: GitHubMirrorConfig = normalized
    ? { enabled: Boolean(config.enabled), prefix: normalized }
    : { enabled: false, prefix: '' };
  try {
    window.localStorage.setItem(GITHUB_MIRROR_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadGitHubPat(): string {
  try {
    return (window.localStorage.getItem(GITHUB_PAT_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveGitHubPat(token: string): void {
  const cleaned = token.trim();
  try {
    if (!cleaned) {
      window.localStorage.removeItem(GITHUB_PAT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GITHUB_PAT_STORAGE_KEY, cleaned);
    }
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function clearGitHubPat(): void {
  try {
    window.localStorage.removeItem(GITHUB_PAT_STORAGE_KEY);
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function sanitizeTgBotUsername(raw: string): string {
  const cleaned = raw.trim().replace(/^@+/, '').replace(/^https?:\/\/t\.me\//i, '').split(/[/?#]/)[0].trim();
  if (/^[a-zA-Z0-9_]{3,64}$/.test(cleaned)) {
    return cleaned;
  }
  return DEFAULT_TG_BOT;
}

export function loadTgBotUsername(): string {
  try {
    const raw = window.localStorage.getItem(TG_BOT_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_TG_BOT;
    }
    return sanitizeTgBotUsername(raw);
  } catch {
    return DEFAULT_TG_BOT;
  }
}

export function saveTgBotUsername(raw: string): string {
  const normalized = sanitizeTgBotUsername(raw);
  try {
    window.localStorage.setItem(TG_BOT_STORAGE_KEY, normalized);
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
  return normalized;
}

export function loadLastSyncAt(): number {
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_AT_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveLastSyncAt(ts: number = Date.now()): void {
  try {
    window.localStorage.setItem(LAST_SYNC_AT_KEY, String(Math.floor(ts)));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadDiscoverMode(): 'store' | 'opensource' {
  try {
    const raw = window.localStorage.getItem(DISCOVER_MODE_STORAGE_KEY);
    return raw === 'opensource' ? 'opensource' : 'store';
  } catch {
    return 'store';
  }
}

export function saveDiscoverMode(mode: 'store' | 'opensource'): void {
  try {
    window.localStorage.setItem(DISCOVER_MODE_STORAGE_KEY, mode);
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function isBootstrapSeeded(): boolean {
  try {
    return window.localStorage.getItem(BOOTSTRAP_SEEDED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markBootstrapSeeded(): void {
  try {
    window.localStorage.setItem(BOOTSTRAP_SEEDED_KEY, '1');
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export const DEFAULT_SEARCH_TEMPLATES: ExternalSearchTemplate[] = [
  {
    id: 'tpl-github-repos',
    name: 'GitHub 仓库搜 IPA',
    urlTemplate: 'https://github.com/search?q={query}+ios+ipa&type=repositories',
  },
  {
    id: 'tpl-github-releases',
    name: 'GitHub Releases 搜 IPA',
    urlTemplate: 'https://github.com/search?q={query}+ipa+release&type=repositories',
  },
  {
    id: 'tpl-alternativeto',
    name: 'AlternativeTo 找应用',
    urlTemplate: 'https://alternativeto.net/browse/search/?q={query}+ios',
  },
];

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
    (asset.format === 'ipa' || asset.format === 'tipa' || asset.format === 'apk')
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
    etag: typeof item.etag === 'string' && item.etag.trim() ? item.etag.trim() : undefined,
    releasesEtag:
      typeof item.releasesEtag === 'string' && item.releasesEtag.trim()
        ? item.releasesEtag.trim()
        : undefined,
  };
}

function isValidVersion(value: unknown): value is AltStoreVersion {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const v = value as Partial<AltStoreVersion>;
  return (
    typeof v.version === 'string' &&
    typeof v.downloadURL === 'string' &&
    v.downloadURL.trim().length > 0 &&
    typeof v.localizedDescription === 'string' &&
    typeof v.size === 'number' &&
    (typeof v.date === 'string' || v.date === null)
  );
}

function normalizeStoredAltStoreApp(raw: unknown): AltStoreApp | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const app = raw as Partial<AltStoreApp>;
  if (typeof app.name !== 'string' || !app.name.trim()) {
    return null;
  }
  const versions = Array.isArray(app.versions) ? app.versions.filter(isValidVersion) : [];
  const downloadURL =
    typeof app.downloadURL === 'string' && app.downloadURL.trim()
      ? app.downloadURL.trim()
      : versions[0]?.downloadURL || '';
  if (!downloadURL) {
    return null;
  }
  return {
    bundleIdentifier:
      typeof app.bundleIdentifier === 'string' && app.bundleIdentifier.trim()
        ? app.bundleIdentifier.trim()
        : `unknown.${app.name.trim().toLowerCase()}`,
    name: app.name.trim(),
    developerName:
      typeof app.developerName === 'string' && app.developerName.trim()
        ? app.developerName.trim()
        : '未知开发者',
    localizedDescription:
      typeof app.localizedDescription === 'string' ? app.localizedDescription : '',
    iconURL: typeof app.iconURL === 'string' ? app.iconURL : '',
    tintColor: typeof app.tintColor === 'string' ? app.tintColor : undefined,
    version:
      typeof app.version === 'string' && app.version.trim()
        ? app.version.trim()
        : versions[0]?.version || '未知版本',
    versionDate: typeof app.versionDate === 'string' ? app.versionDate : versions[0]?.date || null,
    versionDescription:
      typeof app.versionDescription === 'string'
        ? app.versionDescription
        : versions[0]?.localizedDescription || '',
    downloadURL,
    size: typeof app.size === 'number' && Number.isFinite(app.size) ? app.size : 0,
    versions,
  };
}

function normalizeStoredCustomRepo(raw: unknown): AltStoreRepoEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const repo = raw as Partial<AltStoreRepoEntry>;
  if (typeof repo.sourceUrl !== 'string' || !repo.sourceUrl.trim()) {
    return null;
  }
  const sourceUrl = repo.sourceUrl.trim();
  if (!sourceUrl.startsWith('http://') && !sourceUrl.startsWith('https://')) {
    return null;
  }
  const apps = Array.isArray(repo.apps)
    ? repo.apps
        .map((entry) => normalizeStoredAltStoreApp(entry))
        .filter((entry): entry is AltStoreApp => entry !== null)
    : [];
  const id =
    typeof repo.id === 'string' && repo.id.trim()
      ? repo.id.trim()
      : `alt-${sourceUrl.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 80)}`;
  const fetchStatus =
    repo.fetchStatus === 'ok' || repo.fetchStatus === 'cached' || repo.fetchStatus === 'error'
      ? repo.fetchStatus
      : 'ok';

  return {
    id,
    name: typeof repo.name === 'string' && repo.name.trim() ? repo.name.trim() : '未命名软件源',
    identifier:
      typeof repo.identifier === 'string' && repo.identifier.trim()
        ? repo.identifier.trim()
        : sourceUrl,
    sourceUrl,
    description: typeof repo.description === 'string' ? repo.description : '',
    iconUrl: typeof repo.iconUrl === 'string' ? repo.iconUrl : '',
    tintColor: typeof repo.tintColor === 'string' ? repo.tintColor : undefined,
    website: typeof repo.website === 'string' ? repo.website : undefined,
    isPreset: false,
    updatedAt:
      typeof repo.updatedAt === 'string' && repo.updatedAt
        ? repo.updatedAt
        : new Date().toISOString(),
    appsCount: apps.length,
    apps,
    fetchStatus,
    errorMessage: typeof repo.errorMessage === 'string' ? repo.errorMessage : undefined,
  };
}

function normalizeSearchTemplate(raw: unknown): ExternalSearchTemplate | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const tpl = raw as Partial<ExternalSearchTemplate>;
  if (typeof tpl.name !== 'string' || !tpl.name.trim()) {
    return null;
  }
  if (typeof tpl.urlTemplate !== 'string' || !tpl.urlTemplate.trim()) {
    return null;
  }
  const urlTemplate = tpl.urlTemplate.trim();
  if (!urlTemplate.startsWith('http://') && !urlTemplate.startsWith('https://')) {
    return null;
  }
  const id =
    typeof tpl.id === 'string' && tpl.id.trim()
      ? tpl.id.trim()
      : `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    name: tpl.name.trim(),
    urlTemplate,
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

export function loadCustomRepos(): AltStoreRepoEntry[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_REPOS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((item) => normalizeStoredCustomRepo(item))
      .filter((item): item is AltStoreRepoEntry => item !== null);
  } catch {
    return [];
  }
}

export function saveCustomRepos(repos: AltStoreRepoEntry[]): void {
  try {
    window.localStorage.setItem(CUSTOM_REPOS_STORAGE_KEY, JSON.stringify(repos));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

export function loadSearchTemplates(): ExternalSearchTemplate[] {
  try {
    const raw = window.localStorage.getItem(SEARCH_TEMPLATES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_SEARCH_TEMPLATES.map((item) => ({ ...item }));
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_SEARCH_TEMPLATES.map((item) => ({ ...item }));
    }
    const normalized = parsed
      .map((item) => normalizeSearchTemplate(item))
      .filter((item): item is ExternalSearchTemplate => item !== null);
    if (normalized.length === 0) {
      return DEFAULT_SEARCH_TEMPLATES.map((item) => ({ ...item }));
    }
    return normalized;
  } catch {
    return DEFAULT_SEARCH_TEMPLATES.map((item) => ({ ...item }));
  }
}

export function saveSearchTemplates(templates: ExternalSearchTemplate[]): void {
  try {
    window.localStorage.setItem(SEARCH_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // 浏览器隐私模式或空间已满时忽略写入异常
  }
}

function normalizeAppTemplate(raw: unknown): ExternalAppTemplate | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const tpl = raw as Partial<ExternalAppTemplate>;
  if (typeof tpl.name !== 'string' || !tpl.name.trim()) {
    return null;
  }
  if (typeof tpl.urlTemplate !== 'string' || !tpl.urlTemplate.trim()) {
    return null;
  }
  const urlTemplate = tpl.urlTemplate.trim();
  if (!/^https?:\/\//i.test(urlTemplate)) {
    return null;
  }
  const id =
    typeof tpl.id === 'string' && tpl.id.trim()
      ? tpl.id.trim()
      : `app-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    name: tpl.name.trim(),
    urlTemplate,
    ...(typeof tpl.isPreset === 'boolean' ? { isPreset: tpl.isPreset } : {}),
  };
}

export function migrateAppTemplates(rawList: ExternalAppTemplate[]): ExternalAppTemplate[] {
  const customOnly: ExternalAppTemplate[] = [];
  const seenCustomUrls = new Set<string>();
  const presetUrls = new Set(DEFAULT_APP_TEMPLATES.map((p) => p.urlTemplate.trim().toLowerCase()));

  for (const item of rawList) {
    if (LEGACY_PRESET_TEMPLATE_IDS.has(item.id)) {
      continue;
    }
    if (item.isPreset) {
      continue;
    }
    const urlKey = item.urlTemplate.trim().toLowerCase();
    if (urlKey.includes('decrypt.day') && LEGACY_PRESET_TEMPLATE_IDS.has(item.id)) {
      continue;
    }
    if (presetUrls.has(urlKey) || seenCustomUrls.has(urlKey)) {
      continue;
    }
    seenCustomUrls.add(urlKey);
    customOnly.push(item);
  }

  return [...DEFAULT_APP_TEMPLATES.map((preset) => ({ ...preset })), ...customOnly];
}

export function loadAppTemplates(): ExternalAppTemplate[] {
  try {
    const raw = window.localStorage.getItem(APP_TEMPLATES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_APP_TEMPLATES.map((item) => ({ ...item }));
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_APP_TEMPLATES.map((item) => ({ ...item }));
    }
    const normalized = parsed
      .map((item) => normalizeAppTemplate(item))
      .filter((item): item is ExternalAppTemplate => item !== null);
    if (normalized.length === 0) {
      return DEFAULT_APP_TEMPLATES.map((item) => ({ ...item }));
    }
    const migrated = migrateAppTemplates(normalized);
    if (JSON.stringify(migrated) !== JSON.stringify(normalized)) {
      saveAppTemplates(migrated);
    }
    return migrated;
  } catch {
    return DEFAULT_APP_TEMPLATES.map((item) => ({ ...item }));
  }
}

export function saveAppTemplates(templates: ExternalAppTemplate[]): void {
  try {
    window.localStorage.setItem(APP_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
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

export function exportBackupJson(
  tracked: TrackedRepo[],
  customRepos: AltStoreRepoEntry[],
  searchTemplates: ExternalSearchTemplate[],
  appTemplates?: ExternalAppTemplate[],
  telegramBots?: TelegramBotConfig[],
  blockedFeedIds?: string[],
  githubMirror?: GitHubMirrorConfig,
  extras?: {
    trackedAppStore?: TrackedAppStoreItem[];
    externalTemplates?: ExternalJumpTemplate[];
    preferFirefox?: boolean;
  }
): string {
  const normalizedMirror = githubMirror?.prefix
    ? normalizeMirrorPrefix(githubMirror.prefix)
    : null;
  const payload: IPAFetchBackup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    tracked,
    customRepos,
    searchTemplates,
    ...(Array.isArray(appTemplates) ? { appTemplates } : {}),
    ...(Array.isArray(telegramBots) ? { telegramBots } : {}),
    ...(Array.isArray(blockedFeedIds) && blockedFeedIds.length > 0
      ? { blockedFeedIds: normalizeStringIdList(blockedFeedIds) }
      : {}),
    ...(normalizedMirror
      ? { githubMirror: { enabled: Boolean(githubMirror?.enabled), prefix: normalizedMirror } }
      : {}),
    ...(Array.isArray(extras?.trackedAppStore) && extras!.trackedAppStore.length > 0
      ? { trackedAppStore: extras!.trackedAppStore }
      : {}),
    ...(Array.isArray(extras?.externalTemplates) && extras!.externalTemplates.length > 0
      ? { externalTemplates: extras!.externalTemplates }
      : {}),
    ...(typeof extras?.preferFirefox === 'boolean'
      ? { preferFirefox: extras.preferFirefox }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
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

export function parseAndMergeBackupJson(
  rawJson: string,
  existingTracked: TrackedRepo[],
  existingRepos: AltStoreRepoEntry[],
  existingTemplates: ExternalSearchTemplate[],
  existingAppTemplates: ExternalAppTemplate[] = [],
  existingBots: TelegramBotConfig[] = [],
  existingBlockedFeedIds: string[] = [],
  existingGithubMirror: GitHubMirrorConfig = { ...DEFAULT_GITHUB_MIRROR_CONFIG },
  existingExtras?: {
    trackedAppStore?: TrackedAppStoreItem[];
    externalTemplates?: ExternalJumpTemplate[];
    preferFirefox?: boolean;
  }
): {
  tracked: TrackedRepo[];
  trackedAppStore: TrackedAppStoreItem[];
  customRepos: AltStoreRepoEntry[];
  searchTemplates: ExternalSearchTemplate[];
  appTemplates: ExternalAppTemplate[];
  externalTemplates: ExternalJumpTemplate[];
  telegramBots: TelegramBotConfig[];
  blockedFeedIds: string[];
  githubMirror: GitHubMirrorConfig;
  preferFirefox: boolean;
  addedTracked: number;
  addedTrackedAppStore: number;
  addedRepos: number;
  addedTemplates: number;
  addedAppTemplates: number;
  addedExternalTemplates: number;
  addedBots: number;
  addedBlockedFeedIds: number;
  updatedGithubMirror: boolean;
  updatedPreferFirefox: boolean;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSON 格式无效，请检查文件内容是否完整');
  }

  const trackedMap = new Map<string, TrackedRepo>();
  for (const item of existingTracked) {
    trackedMap.set(item.repo.toLowerCase(), item);
  }

  const repoMap = new Map<string, AltStoreRepoEntry>();
  for (const item of existingRepos) {
    repoMap.set(item.sourceUrl.trim().toLowerCase(), item);
  }

  const templateMap = new Map<string, ExternalSearchTemplate>();
  for (const item of existingTemplates) {
    templateMap.set(item.urlTemplate.trim(), item);
  }

  const appTemplateMap = new Map<string, ExternalAppTemplate>();
  for (const item of existingAppTemplates) {
    appTemplateMap.set(item.urlTemplate.trim(), item);
  }

  const botMap = new Map<string, TelegramBotConfig>();
  for (const bot of existingBots) {
    botMap.set(bot.username.toLowerCase(), bot);
  }

  const blockedSet = new Set<string>(normalizeStringIdList(existingBlockedFeedIds));
  const appStoreMap = new Map<string, TrackedAppStoreItem>();
  for (const item of existingExtras?.trackedAppStore ?? []) {
    appStoreMap.set(item.id, item);
  }
  const externalTplMap = new Map<string, ExternalJumpTemplate>();
  for (const item of existingExtras?.externalTemplates ?? []) {
    externalTplMap.set(item.urlTemplate.trim().toLowerCase(), item);
  }
  let githubMirror: GitHubMirrorConfig = { ...existingGithubMirror };
  let updatedGithubMirror = false;
  let preferFirefox = Boolean(existingExtras?.preferFirefox);
  let updatedPreferFirefox = false;
  let addedTrackedAppStore = 0;
  let addedExternalTemplates = 0;

  let addedTracked = 0;
  let addedRepos = 0;
  let addedTemplates = 0;
  let addedAppTemplates = 0;
  let addedBots = 0;
  let addedBlockedFeedIds = 0;
  let recognizedAnySection = false;
  let validCount = 0;

  const mergeTrackedList = (list: unknown[]) => {
    recognizedAnySection = true;
    for (const rawItem of list) {
      const normalized = normalizeTrackedRepo(rawItem);
      if (!normalized) {
        continue;
      }
      validCount += 1;
      const key = normalized.repo.toLowerCase();
      const prev = trackedMap.get(key);
      if (prev) {
        trackedMap.set(key, {
          ...prev,
          ...normalized,
          id: key,
          addedAt: prev.addedAt || normalized.addedAt,
        });
      } else {
        trackedMap.set(key, {
          ...normalized,
          id: key,
        });
        addedTracked += 1;
      }
    }
  };

  if (Array.isArray(parsed)) {
    mergeTrackedList(parsed);
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (obj.version === 2) {
      if (Array.isArray(obj.tracked)) {
        mergeTrackedList(obj.tracked);
      }
      if (Array.isArray(obj.customRepos)) {
        recognizedAnySection = true;
        for (const rawRepo of obj.customRepos) {
          const normalized = normalizeStoredCustomRepo(rawRepo);
          if (!normalized) {
            continue;
          }
          validCount += 1;
          const key = normalized.sourceUrl.trim().toLowerCase();
          if (repoMap.has(key)) {
            const prev = repoMap.get(key)!;
            repoMap.set(key, { ...prev, ...normalized });
          } else {
            repoMap.set(key, normalized);
            addedRepos += 1;
          }
        }
      }
      if (Array.isArray(obj.searchTemplates)) {
        recognizedAnySection = true;
        for (const rawTpl of obj.searchTemplates) {
          const normalized = normalizeSearchTemplate(rawTpl);
          if (!normalized) {
            continue;
          }
          validCount += 1;
          const key = normalized.urlTemplate.trim();
          if (templateMap.has(key)) {
            const prev = templateMap.get(key)!;
            templateMap.set(key, { ...prev, name: normalized.name });
          } else {
            templateMap.set(key, normalized);
            addedTemplates += 1;
          }
        }
      }
      if (Array.isArray(obj.appTemplates)) {
        recognizedAnySection = true;
        for (const rawAppTpl of obj.appTemplates) {
          const normalized = normalizeAppTemplate(rawAppTpl);
          if (!normalized) {
            continue;
          }
          validCount += 1;
          const key = normalized.urlTemplate.trim();
          if (appTemplateMap.has(key)) {
            const prev = appTemplateMap.get(key)!;
            appTemplateMap.set(key, {
              ...prev,
              name: normalized.name,
              ...(prev.isPreset || normalized.isPreset ? { isPreset: true } : {}),
            });
          } else {
            appTemplateMap.set(key, normalized);
            addedAppTemplates += 1;
          }
        }
      }
      if (Array.isArray(obj.telegramBots)) {
        recognizedAnySection = true;
        const todayKey = getLocalDateKey();
        for (const rawBot of obj.telegramBots) {
          const normalized = normalizeTelegramBot(rawBot, todayKey);
          if (!normalized) {
            continue;
          }
          validCount += 1;
          const key = normalized.username.toLowerCase();
          if (!botMap.has(key)) {
            botMap.set(key, normalized);
            addedBots += 1;
          }
        }
      }
      if (Array.isArray(obj.blockedFeedIds)) {
        recognizedAnySection = true;
        for (const id of normalizeStringIdList(obj.blockedFeedIds)) {
          validCount += 1;
          if (!blockedSet.has(id)) {
            blockedSet.add(id);
            addedBlockedFeedIds += 1;
          }
        }
      }
      if (obj.githubMirror && typeof obj.githubMirror === 'object') {
        recognizedAnySection = true;
        const rawMirror = obj.githubMirror as Partial<GitHubMirrorConfig>;
        const normalizedPrefix =
          typeof rawMirror.prefix === 'string' ? normalizeMirrorPrefix(rawMirror.prefix) : null;
        if (normalizedPrefix) {
          githubMirror = {
            enabled: Boolean(rawMirror.enabled),
            prefix: normalizedPrefix,
          };
          updatedGithubMirror = true;
          validCount += 1;
        }
      }
      if (Array.isArray(obj.trackedAppStore)) {
        recognizedAnySection = true;
        for (const rawItem of obj.trackedAppStore) {
          const normalized = normalizeTrackedAppStoreItem(rawItem);
          if (!normalized) continue;
          validCount += 1;
          const prev = appStoreMap.get(normalized.id);
          if (prev) {
            appStoreMap.set(normalized.id, {
              ...prev,
              ...normalized,
              installedVersion: normalized.installedVersion || prev.installedVersion,
            });
          } else {
            appStoreMap.set(normalized.id, normalized);
            addedTrackedAppStore += 1;
          }
        }
      }
      if (Array.isArray(obj.externalTemplates)) {
        recognizedAnySection = true;
        for (const rawTpl of obj.externalTemplates) {
          const normalized = normalizeExternalTemplate(rawTpl);
          if (!normalized) continue;
          validCount += 1;
          const key = normalized.urlTemplate.trim().toLowerCase();
          if (!externalTplMap.has(key)) {
            externalTplMap.set(key, normalized);
            addedExternalTemplates += 1;
          }
        }
      }
      if (typeof obj.preferFirefox === 'boolean') {
        recognizedAnySection = true;
        preferFirefox = obj.preferFirefox;
        updatedPreferFirefox = true;
        validCount += 1;
      }
    } else if (Array.isArray(obj.repos)) {
      mergeTrackedList(obj.repos);
    }
  }

  if (!recognizedAnySection) {
    throw new Error('导入格式不受支持，需要旧版仓库列表或 V2 完整备份 JSON');
  }

  if (validCount === 0) {
    return {
      tracked: Array.from(trackedMap.values()),
      trackedAppStore: Array.from(appStoreMap.values()),
      customRepos: Array.from(repoMap.values()),
      searchTemplates: Array.from(templateMap.values()),
      appTemplates: Array.from(appTemplateMap.values()),
      externalTemplates: Array.from(externalTplMap.values()),
      telegramBots: Array.from(botMap.values()),
      blockedFeedIds: Array.from(blockedSet),
      githubMirror,
      preferFirefox,
      addedTracked: 0,
      addedTrackedAppStore: 0,
      addedRepos: 0,
      addedTemplates: 0,
      addedAppTemplates: 0,
      addedExternalTemplates: 0,
      addedBots: 0,
      addedBlockedFeedIds: 0,
      updatedGithubMirror: false,
      updatedPreferFirefox: false,
    };
  }

  return {
    tracked: Array.from(trackedMap.values()),
    trackedAppStore: Array.from(appStoreMap.values()),
    customRepos: Array.from(repoMap.values()),
    searchTemplates: Array.from(templateMap.values()),
    appTemplates: Array.from(appTemplateMap.values()),
    externalTemplates: Array.from(externalTplMap.values()),
    telegramBots: Array.from(botMap.values()),
    blockedFeedIds: Array.from(blockedSet),
    githubMirror,
    preferFirefox,
    addedTracked,
    addedTrackedAppStore,
    addedRepos,
    addedTemplates,
    addedAppTemplates,
    addedExternalTemplates,
    addedBots,
    addedBlockedFeedIds,
    updatedGithubMirror,
    updatedPreferFirefox,
  };
}
