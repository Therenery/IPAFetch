import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AltStoreVersion,
  ExternalAppTemplate,
  ExternalSearchTemplate,
  IPAFetchBackup,
  ReleaseAsset,
  TrackedRepo,
} from '../types/app';
import { DEFAULT_APP_TEMPLATES, LEGACY_PRESET_TEMPLATE_IDS } from './templates';

export const TRACKED_STORAGE_KEY = 'idroidhub_tracked_v1';
export const CUSTOM_REPOS_STORAGE_KEY = 'ipafetch_custom_repos_v1';
export const SEARCH_TEMPLATES_STORAGE_KEY = 'ipafetch_search_templates_v1';
export const APP_TEMPLATES_STORAGE_KEY = 'ipafetch_app_templates_v1';
export const BOOTSTRAP_SEEDED_KEY = 'ipafetch_bootstrap_seeded_v1';
export const TG_BOT_STORAGE_KEY = 'ipafetch_tg_bot_v1';
export const DEFAULT_TG_BOT = 'eeveedecrypterbot';
export const LAST_SYNC_AT_KEY = 'ipafetch_last_sync_at_v1';
export const DISCOVER_MODE_STORAGE_KEY = 'ipafetch_discover_mode_v1';
export const GITHUB_PAT_STORAGE_KEY = 'ipafetch_github_pat_v1';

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
  appTemplates?: ExternalAppTemplate[]
): string {
  const payload: IPAFetchBackup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    tracked,
    customRepos,
    searchTemplates,
    ...(Array.isArray(appTemplates) ? { appTemplates } : {}),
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
  existingAppTemplates: ExternalAppTemplate[] = []
): {
  tracked: TrackedRepo[];
  customRepos: AltStoreRepoEntry[];
  searchTemplates: ExternalSearchTemplate[];
  appTemplates: ExternalAppTemplate[];
  addedTracked: number;
  addedRepos: number;
  addedTemplates: number;
  addedAppTemplates: number;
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

  let addedTracked = 0;
  let addedRepos = 0;
  let addedTemplates = 0;
  let addedAppTemplates = 0;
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
      customRepos: Array.from(repoMap.values()),
      searchTemplates: Array.from(templateMap.values()),
      appTemplates: Array.from(appTemplateMap.values()),
      addedTracked: 0,
      addedRepos: 0,
      addedTemplates: 0,
      addedAppTemplates: 0,
    };
  }

  return {
    tracked: Array.from(trackedMap.values()),
    customRepos: Array.from(repoMap.values()),
    searchTemplates: Array.from(templateMap.values()),
    appTemplates: Array.from(appTemplateMap.values()),
    addedTracked,
    addedRepos,
    addedTemplates,
    addedAppTemplates,
  };
}
