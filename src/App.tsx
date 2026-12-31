import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, RefreshCw, X } from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AppEntry,
  AppsIndex,
  AppStoreApp,
  ExternalAppTemplate,
  ExternalSearchTemplate,
  RepoAppsIndex,
  TelegramBotConfig,
  TrackedRepo,
} from './types/app';
import { batchImportSources, fetchAltStoreSource } from './lib/altstore';
import { loadCustomReposAsync, saveCustomReposAsync } from './lib/sourceStorage';
import { loadConfigPackFromInput } from './lib/configPack';
import type { IPAFetchConfigPack } from './lib/configPack';
import {
  extractWebQueryDeepLink,
  getDeepLinkFingerprint,
  parseClipboardSourceCandidate,
  parseDeepLinkUrl,
  stripDeepLinkQueryParams,
} from './lib/deepLink';
import type { ParsedDeepLink } from './lib/deepLink';
import { decodeSourceInput } from './lib/sourceKey';
import { buildUnifiedFeed, getSheetBlockKey, normalizeAppKey } from './lib/feed';
import {
  GitHubRateLimitError,
  checkTrackedRepoUpdate,
  sniffGitHubRepo,
} from './lib/github';
import { lookupAppStoreApp } from './lib/itunes';
import {
  getExternalBrowserInfo,
  hasNativeSettingsBridge,
  isAndroidCompanion,
  openExternalUrlNative,
  openNativeSettings,
  subscribeLocalInstall,
} from './lib/nativeBridge';
import { fetchOfficialAppStoreVersion } from './lib/itunesLookup';
import type { ExternalJumpTemplate } from './lib/externalTemplates';
import type { TrackedAppStoreItem } from './types/app';
import { applyPwaUpdate, checkPwaUpdate, initPwaUpdater } from './lib/pwaUpdate';
import {
  ALL_OPEN_SOURCE_CHANNEL_IDS,
  exportBackupJson,
  getLocalDateKey,
  incrementBotDailyCount,
  isBootstrapSeeded,
  isDisclaimerAccepted,
  loadActiveTgBotId,
  loadAppTemplates,
  loadBlockedFeedIds,
  loadCustomRepos,
  loadDeviceProfile,
  loadEnabledChannels,
  loadExternalTemplates,
  loadGitHubMirrorConfig,
  loadLastSyncAt,
  loadPreferFirefox,
  loadSearchTemplates,
  loadTelegramBots,
  loadTrackedAppStore,
  loadTrackedRepos,
  markBootstrapSeeded,
  markDisclaimerAccepted,
  markOnboardingCompleted,
  normalizeTelegramBot,
  parseAndMergeBackupJson,
  saveActiveTgBotId,
  saveAppTemplates,
  saveBlockedFeedIds,
  saveDeviceProfile,
  saveEnabledChannels,
  saveExternalTemplates,
  saveGitHubMirrorConfig,
  saveLastSyncAt,
  savePreferFirefox,
  saveSearchTemplates,
  saveTelegramBots,
  saveTrackedAppStore,
  saveTrackedRepos,
  shouldShowOnboarding,
} from './lib/storage';
import type { DeviceProfile, OpenSourceChannelId } from './lib/storage';
import type { GitHubMirrorConfig } from './lib/downloadMirror';
import { DiscoverTab } from './components/DiscoverTab';
import { SearchTab } from './components/SearchTab';
import { ReposTab } from './components/ReposTab';
import { TrackerTab } from './components/TrackerTab';
import { TabBar } from './components/TabBar';
import type { TabId } from './components/TabBar';
import { AppDetailSheet } from './components/AppDetailSheet';
import type { SheetItem } from './components/AppDetailSheet';
import { DisclaimerQuizModal } from './components/DisclaimerQuizModal';
import { ExternalJumpModal } from './components/ExternalJumpModal';
import { GuideModal } from './components/GuideModal';
import { ImportConfirmModal } from './components/ImportConfirmModal';
import { NetworkSettingsModal } from './components/NetworkSettingsModal';
import { OnboardingModal } from './components/OnboardingModal';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('tracker');
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [discoveredApps, setDiscoveredApps] = useState<AppEntry[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [presetRepos, setPresetRepos] = useState<AltStoreRepoEntry[]>([]);
  const [reposLoading, setReposLoading] = useState(true);
  const [reposError, setReposError] = useState<string | null>(null);

  const [customRepos, setCustomRepos] = useState<AltStoreRepoEntry[]>(() => loadCustomRepos());
  const [refreshingRepos, setRefreshingRepos] = useState(false);
  const [refreshingDiscover, setRefreshingDiscover] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const refreshingDiscoverRef = useRef(false);
  const reposBackHandlerRef = useRef<(() => boolean) | null>(null);
  const trackerBackHandlerRef = useRef<(() => boolean) | null>(null);
  const discoverBackHandlerRef = useRef<(() => boolean) | null>(null);
  const appsRef = useRef<AppEntry[]>([]);
  const discoveredAppsRef = useRef<AppEntry[]>([]);
  const presetReposRef = useRef<AltStoreRepoEntry[]>([]);
  const customReposRef = useRef<AltStoreRepoEntry[]>(customRepos);
  const customReposHydratedRef = useRef(false);

  const [searchTemplates, setSearchTemplates] = useState<ExternalSearchTemplate[]>(() =>
    loadSearchTemplates()
  );
  const [appTemplates, setAppTemplates] = useState<ExternalAppTemplate[]>(() =>
    loadAppTemplates()
  );
  const appTemplatesRef = useRef<ExternalAppTemplate[]>(appTemplates);
  const [telegramBots, setTelegramBots] = useState<TelegramBotConfig[]>(() =>
    loadTelegramBots()
  );
  const telegramBotsRef = useRef<TelegramBotConfig[]>(telegramBots);
  const [activeTgBotId, setActiveTgBotId] = useState<string>(() =>
    loadActiveTgBotId(loadTelegramBots())
  );
  const [openPackSignal, setOpenPackSignal] = useState(0);
  const [searchModeSignal, setSearchModeSignal] = useState<{
    mode: 'local' | 'appStore';
    seq: number;
  }>({ mode: 'local', seq: 0 });

  const [tracked, setTracked] = useState<TrackedRepo[]>(() => loadTrackedRepos());
  const [trackedAppStore, setTrackedAppStore] = useState<TrackedAppStoreItem[]>(() =>
    loadTrackedAppStore()
  );
  const [externalTemplates, setExternalTemplates] = useState<ExternalJumpTemplate[]>(() =>
    loadExternalTemplates()
  );
  const [preferFirefox, setPreferFirefox] = useState<boolean>(() => loadPreferFirefox());
  const [disclaimerAccepted, setDisclaimerAccepted] = useState<boolean>(() =>
    isDisclaimerAccepted()
  );
  const pendingDisclaimerActionRef = useRef<(() => void) | null>(null);
  const [disclaimerOpen, setDisclaimerOpen] = useState(false);
  const [pendingExternalJump, setPendingExternalJump] = useState<{
    url: string;
    label?: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingRepoId, setCheckingRepoId] = useState<string | null>(null);
  const [checkProgress, setCheckProgress] = useState<{ current: number; total: number } | null>(null);
  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [networkSettingsOpen, setNetworkSettingsOpen] = useState(false);
  const [githubMirror, setGithubMirror] = useState<GitHubMirrorConfig>(() =>
    loadGitHubMirrorConfig()
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile | null>(() =>
    loadDeviceProfile()
  );
  const [enabledChannels, setEnabledChannels] = useState<OpenSourceChannelId[]>(() =>
    loadEnabledChannels()
  );
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() =>
    shouldShowOnboarding(loadCustomRepos(), loadTrackedRepos())
  );
  const [pendingImport, setPendingImport] = useState<ParsedDeepLink | null>(null);
  const [confirmImporting, setConfirmImporting] = useState(false);
  const [confirmImportError, setConfirmImportError] = useState<string | null>(null);
  const [clipboardCandidate, setClipboardCandidate] = useState<ParsedDeepLink | null>(null);
  const dismissedClipboardRef = useRef<Set<string>>(new Set());
  const [blockedFeedIds, setBlockedFeedIds] = useState<string[]>(() => loadBlockedFeedIds());
  const [toastState, setToastState] = useState<{
    msg: string;
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    saveBlockedFeedIds(blockedFeedIds);
  }, [blockedFeedIds]);

  useEffect(() => {
    saveGitHubMirrorConfig(githubMirror);
  }, [githubMirror]);

  const showToast = useCallback(
    (msg: string, action?: { label: string; onClick: () => void }) => {
      setToastState({ msg, action });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(
        () => {
          setToastState(null);
          toastTimerRef.current = null;
        },
        action ? 4200 : 2400
      );
    },
    []
  );

  const handleUnblockFeedId = useCallback(
    (blockId: string) => {
      const normalized = blockId.trim().toLowerCase();
      setBlockedFeedIds((prev) => prev.filter((item) => item !== normalized));
      showToast('已恢复推荐');
    },
    [showToast]
  );

  const handleClearBlockedFeedIds = useCallback(() => {
    setBlockedFeedIds([]);
    showToast('已恢复全部被屏蔽项目');
  }, [showToast]);

  const handleBlockFeedId = useCallback(
    (blockId: string, label: string) => {
      const normalized = blockId.trim().toLowerCase();
      setBlockedFeedIds((prev) => (prev.includes(normalized) ? prev : [...prev, normalized]));
      setSheetItem(null);
      showToast(`已屏蔽「${label}」`, {
        label: '撤销',
        onClick: () => {
          setBlockedFeedIds((prev) => prev.filter((item) => item !== normalized));
          setToastState(null);
        },
      });
    },
    [showToast]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    saveTrackedRepos(tracked);
  }, [tracked]);

  useEffect(() => {
    saveTrackedAppStore(trackedAppStore);
  }, [trackedAppStore]);

  useEffect(() => {
    saveExternalTemplates(externalTemplates);
  }, [externalTemplates]);

  useEffect(() => {
    savePreferFirefox(preferFirefox);
  }, [preferFirefox]);

  useEffect(() => {
    if (apps.length === 0) return;
    setTracked((prev) => {
      let changed = false;
      const next = prev.map((t) => {
        const hit = apps.find((a) => (a.repo || '').toLowerCase() === (t.repo || '').toLowerCase());
        if (hit && hit.stars > 0 && hit.stars !== t.stars) {
          changed = true;
          return { ...t, stars: hit.stars };
        }
        return t;
      });
      return changed ? next : prev;
    });
  }, [apps]);

  useEffect(() => {
    let cancelled = false;
    void loadCustomReposAsync().then((loaded) => {
      if (cancelled) return;
      customReposHydratedRef.current = true;
      if (loaded.length > 0) {
        setCustomRepos(loaded);
        customReposRef.current = loaded;
        setOnboardingOpen(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    customReposRef.current = customRepos;
    if (!customReposHydratedRef.current) {
      return;
    }
    void saveCustomReposAsync(customRepos);
  }, [customRepos]);

  useEffect(() => {
    appsRef.current = apps;
  }, [apps]);

  useEffect(() => {
    discoveredAppsRef.current = discoveredApps;
  }, [discoveredApps]);

  useEffect(() => {
    presetReposRef.current = presetRepos;
  }, [presetRepos]);

  useEffect(() => {
    saveSearchTemplates(searchTemplates);
  }, [searchTemplates]);

  useEffect(() => {
    saveAppTemplates(appTemplates);
    appTemplatesRef.current = appTemplates;
  }, [appTemplates]);

  useEffect(() => {
    saveTelegramBots(telegramBots);
    telegramBotsRef.current = telegramBots;
  }, [telegramBots]);

  useEffect(() => {
    saveActiveTgBotId(activeTgBotId);
  }, [activeTgBotId]);

  const fetchCatalog = useCallback(async (bustCache = false): Promise<AppEntry[]> => {
    if (!bustCache) {
      setLoading(true);
      setError(null);
    }
    try {
      const url = bustCache ? `./data/apps.json?t=${Date.now()}` : './data/apps.json';
      const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
      if (!response.ok) {
        throw new Error(`索引响应异常，状态码 ${response.status}`);
      }
      const data = (await response.json()) as AppsIndex;
      const nextApps = Array.isArray(data.apps) ? data.apps : [];
      setApps(nextApps);
      appsRef.current = nextApps;
      setGeneratedAt(data.generatedAt ?? null);
      if (bustCache) {
        setError(null);
      }
      return nextApps;
    } catch (err) {
      if (!bustCache) {
        const message = err instanceof Error ? err.message : '无法读取本地应用索引';
        setError(message);
      }
      return appsRef.current;
    } finally {
      if (!bustCache) {
        setLoading(false);
      }
    }
  }, []);

  const fetchPresetRepos = useCallback(
    async (bustCache = false): Promise<AltStoreRepoEntry[]> => {
      if (!bustCache) {
        setReposLoading(true);
        setReposError(null);
      }
      try {
        const url = bustCache
          ? `./data/repo_apps.json?t=${Date.now()}`
          : './data/repo_apps.json';
        const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
        if (!response.ok) {
          throw new Error(`软件源响应异常，状态码 ${response.status}`);
        }
        const data = (await response.json()) as RepoAppsIndex;
        const nextRepos = Array.isArray(data.repos) ? data.repos : [];
        setPresetRepos(nextRepos);
        presetReposRef.current = nextRepos;
        if (bustCache) {
          setReposError(null);
        }
        return nextRepos;
      } catch (err) {
        if (!bustCache) {
          const message = err instanceof Error ? err.message : '无法读取预置软件源索引';
          setReposError(message);
        }
        return presetReposRef.current;
      } finally {
        if (!bustCache) {
          setReposLoading(false);
        }
      }
    },
    []
  );

  const fetchDiscoveredApps = useCallback(async (bustCache = false): Promise<AppEntry[]> => {
    try {
      const url = bustCache
        ? `./data/discovered_apps.json?t=${Date.now()}`
        : './data/discovered_apps.json';
      const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
      if (!response.ok) {
        return bustCache ? discoveredAppsRef.current : [];
      }
      const data = (await response.json()) as {
        generatedAt?: string;
        totalCount?: number;
        apps?: AppEntry[];
      };
      const nextApps = Array.isArray(data.apps) ? data.apps : [];
      setDiscoveredApps(nextApps);
      discoveredAppsRef.current = nextApps;
      return nextApps;
    } catch {
      return bustCache ? discoveredAppsRef.current : [];
    }
  }, []);

  const hasTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
    new Promise<T>((resolve) => {
      const timer = window.setTimeout(() => resolve(fallback), ms);
      promise
        .then((val) => {
          window.clearTimeout(timer);
          resolve(val);
        })
        .catch(() => {
          window.clearTimeout(timer);
          resolve(fallback);
        });
    });

  const handleRefreshDiscover = useCallback(async (): Promise<number> => {
    if (refreshingDiscoverRef.current) {
      return buildUnifiedFeed(
        appsRef.current,
        presetReposRef.current,
        customReposRef.current,
        discoveredAppsRef.current
      ).length;
    }
    refreshingDiscoverRef.current = true;
    setRefreshingDiscover(true);

    try {
      const customSnapshot = [...customReposRef.current];
      const refreshCustomSilent = async (): Promise<AltStoreRepoEntry[]> => {
        if (customSnapshot.length === 0) {
          return customSnapshot;
        }
        const updatedMap = new Map<string, AltStoreRepoEntry>();
        await Promise.all(
          customSnapshot.map(async (existing) => {
            try {
              const refreshed = await fetchAltStoreSource(existing.sourceUrl);
              updatedMap.set(existing.id, {
                ...existing,
                ...refreshed,
                id: existing.id,
                isPreset: false,
                errorMessage: undefined,
              });
            } catch {
              updatedMap.set(existing.id, existing);
            }
          })
        );
        const merged = customSnapshot.map((item) => updatedMap.get(item.id) ?? item);
        setCustomRepos((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
        customReposRef.current = merged;
        return merged;
      };

      const [nextApps, nextPresetRepos, nextCustomRepos, nextDiscoveredApps] = await Promise.all([
        hasTimeout(fetchCatalog(true), 12_000, appsRef.current),
        hasTimeout(fetchPresetRepos(true), 12_000, presetReposRef.current),
        hasTimeout(refreshCustomSilent(), 12_000, customSnapshot),
        hasTimeout(fetchDiscoveredApps(true), 12_000, discoveredAppsRef.current),
      ]);

      const count = buildUnifiedFeed(
        nextApps,
        nextPresetRepos,
        nextCustomRepos,
        nextDiscoveredApps
      ).length;
      saveLastSyncAt();
      setRefreshNonce((prev) => prev + 1);
      showToast('列表已更新');
      return count;
    } finally {
      refreshingDiscoverRef.current = false;
      setRefreshingDiscover(false);
    }
  }, [fetchCatalog, fetchPresetRepos, fetchDiscoveredApps, showToast]);

  useEffect(() => {
    const SILENT_SYNC_INTERVAL_MS = 30 * 60 * 1000;
    const prevSyncAt = loadLastSyncAt();
    let cancelled = false;

    void Promise.allSettled([
      fetchCatalog(),
      fetchPresetRepos(),
      fetchDiscoveredApps(),
    ]).then(() => {
      if (cancelled) return;
      if (prevSyncAt > 0 && Date.now() - prevSyncAt > SILENT_SYNC_INTERVAL_MS) {
        // 距上次同步超过 30 分钟，后台静默拉取最新静态索引
        void Promise.allSettled([
          fetchCatalog(true),
          fetchPresetRepos(true),
          fetchDiscoveredApps(true),
        ]).then(() => {
          if (!cancelled) {
            saveLastSyncAt();
          }
        });
      } else {
        saveLastSyncAt();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [fetchCatalog, fetchPresetRepos, fetchDiscoveredApps]);

  useEffect(() => {
    if (isBootstrapSeeded() || tracked.length > 0) {
      return;
    }
    markBootstrapSeeded();
    const preferApk = isAndroidCompanion();
    let cancelled = false;

    const seedSelfBootstrap = async () => {
      try {
        const entry = await sniffGitHubRepo('Therenery/IPAFetch', { preferApk });
        if (cancelled) return;
        setTracked((prev) => {
          if (prev.some((item) => item.repo.toLowerCase() === 'therenery/ipafetch')) {
            return prev;
          }
          return [entry, ...prev];
        });
      } catch {
        // 网络受限或限流时回退使用已加载的本地静态索引
        const fallback = appsRef.current.find(
          (item) => item.repo.toLowerCase() === 'therenery/ipafetch'
        );
        if (!fallback || cancelled) return;
        const nowIso = new Date().toISOString();
        const seeded: TrackedRepo = {
          id: fallback.repo.toLowerCase(),
          repo: fallback.repo,
          name: fallback.name,
          repoUrl: fallback.repoUrl,
          description: fallback.description,
          stars: fallback.stars,
          iconUrl: fallback.iconUrl,
          version: fallback.version,
          releaseName: fallback.releaseName,
          publishedAt: fallback.publishedAt,
          releaseUrl: fallback.releaseUrl,
          releaseNotes: fallback.releaseNotes,
          assets: fallback.assets,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          hasUpdate: false,
        };
        setTracked((prev) => {
          if (prev.some((item) => item.repo.toLowerCase() === 'therenery/ipafetch')) {
            return prev;
          }
          return [seeded, ...prev];
        });
      }
    };

    void seedSelfBootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    initPwaUpdater(() => {
      setUpdateAvailable(true);
      setUpdateDismissed(false);
    });
  }, []);

  const openImportConfirm = useCallback((link: ParsedDeepLink) => {
    setConfirmImportError(null);
    setPendingImport(link);
  }, []);

  const handleRequestClipboardImport = useCallback(
    (link: ParsedDeepLink) => {
      setClipboardCandidate(null);
      openImportConfirm(link);
    },
    [openImportConfirm]
  );

  const isSourceAlreadyPresent = useCallback(
    (link: ParsedDeepLink): boolean => {
      if ((link.kind === 'add-repo' || link.kind === 'subscribe') && link.targetUrl) {
        const key = link.targetUrl.trim().toLowerCase();
        return customReposRef.current.some(
          (repo) => repo.sourceUrl.trim().toLowerCase() === key
        );
      }
      if (link.kind === 'import' && link.decodedPreview && link.decodedPreview.repos.length > 0) {
        const existingSet = new Set(
          customReposRef.current.map((repo) => repo.sourceUrl.trim().toLowerCase())
        );
        return (
          link.decodedPreview.templates.length === 0 &&
          link.decodedPreview.bots.length === 0 &&
          link.decodedPreview.repos.every((url) => existingSet.has(url.trim().toLowerCase()))
        );
      }
      return false;
    },
    []
  );

  useEffect(() => {
    const queryLink = extractWebQueryDeepLink(window.location.search);
    if (queryLink) {
      const cleaned = stripDeepLinkQueryParams(window.location.href);
      if (cleaned !== null) {
        window.history.replaceState({}, '', cleaned);
      }
      openImportConfirm(queryLink);
    }

    const pendingNative = window.__IPAFETCH_PENDING_DEEPLINK__;
    if (typeof pendingNative === 'string' && pendingNative.trim()) {
      window.__IPAFETCH_PENDING_DEEPLINK__ = null;
      const parsed = parseDeepLinkUrl(pendingNative, 'deeplink');
      if (parsed) {
        openImportConfirm(parsed);
      }
    }

    const handleNativeDeepLink = (event: Event) => {
      const custom = event as CustomEvent<string>;
      const raw = typeof custom.detail === 'string' ? custom.detail : '';
      if (!raw) return;
      window.__IPAFETCH_PENDING_DEEPLINK__ = null;
      const parsed = parseDeepLinkUrl(raw, 'deeplink');
      if (parsed) {
        openImportConfirm(parsed);
      }
    };

    const handleClipboardCandidate = (event: Event) => {
      const custom = event as CustomEvent<string>;
      const raw = typeof custom.detail === 'string' ? custom.detail : '';
      if (!raw) return;
      const parsed = parseClipboardSourceCandidate(raw);
      if (!parsed) return;
      const fp = getDeepLinkFingerprint(parsed);
      if (dismissedClipboardRef.current.has(fp) || isSourceAlreadyPresent(parsed)) {
        return;
      }
      setClipboardCandidate(parsed);
    };

    window.addEventListener('ipafetch-deeplink', handleNativeDeepLink);
    window.addEventListener('ipafetch-clipboard-candidate', handleClipboardCandidate);
    return () => {
      window.removeEventListener('ipafetch-deeplink', handleNativeDeepLink);
      window.removeEventListener('ipafetch-clipboard-candidate', handleClipboardCandidate);
    };
  }, [openImportConfirm, isSourceAlreadyPresent]);

  const handleCheckUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const result = await checkPwaUpdate();
      if (result === 'updated') {
        setUpdateAvailable(true);
        setUpdateDismissed(false);
        showToast('发现新版本，请点击底部刷新条');
      } else if (result === 'latest') {
        showToast('当前已是最新版本');
      } else {
        showToast('当前浏览模式不支持自动检查，请刷新页面获取新版');
      }
    } catch {
      showToast('当前浏览模式不支持自动检查，请刷新页面获取新版');
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, showToast]);

  const allRepos = useMemo(() => {
    return [...presetRepos, ...customRepos];
  }, [presetRepos, customRepos]);

  const requireDisclaimerThen = useCallback(
    (action: () => void) => {
      if (disclaimerAccepted || isDisclaimerAccepted()) {
        action();
        return;
      }
      pendingDisclaimerActionRef.current = action;
      setDisclaimerOpen(true);
    },
    [disclaimerAccepted]
  );

  const handleDisclaimerConfirm = useCallback(() => {
    markDisclaimerAccepted();
    setDisclaimerAccepted(true);
    setDisclaimerOpen(false);
    const fn = pendingDisclaimerActionRef.current;
    pendingDisclaimerActionRef.current = null;
    fn?.();
  }, []);

  const handleDisclaimerCancel = useCallback(() => {
    pendingDisclaimerActionRef.current = null;
    setDisclaimerOpen(false);
  }, []);

  const handleRequestExternalJump = useCallback(
    (url: string, label?: string) => {
      const trimmed = (url || '').trim();
      if (!/^https?:\/\//i.test(trimmed)) return;
      const info = getExternalBrowserInfo();
      if (preferFirefox && info.firefoxInstalled) {
        openExternalUrlNative(trimmed, true);
        return;
      }
      setPendingExternalJump({ url: trimmed, label });
    },
    [preferFirefox]
  );

  const handleAddExternalTemplate = useCallback(
    (tpl: ExternalJumpTemplate) => {
      setExternalTemplates((prev) => {
        const key = tpl.urlTemplate.trim().toLowerCase();
        if (prev.some((item) => item.urlTemplate.trim().toLowerCase() === key)) {
          return prev;
        }
        return [...prev, tpl];
      });
      showToast(`已添加外部模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveExternalTemplate = useCallback(
    (id: string) => {
      setExternalTemplates((prev) => prev.filter((item) => item.id !== id));
      showToast('已删除外部模板');
    },
    [showToast]
  );

  const handleTrackAppStore = useCallback(
    (app: AppStoreApp) => {
      const itemId = `${app.country}:${app.id}`;
      const nowIso = new Date().toISOString();
      setTrackedAppStore((prev) => {
        if (prev.some((entry) => entry.id === itemId)) {
          showToast(`${app.name} 已在官方追踪列表`);
          return prev;
        }
        showToast(`已加入官方追踪 ${app.name}`);
        return [
          {
            id: itemId,
            trackId: app.id,
            bundleId: app.bundleId || '',
            country: app.country,
            name: app.name,
            developer: app.developer || '',
            iconUrl: app.iconUrl || '',
            storeUrl: app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`,
            installedVersion: '',
            officialVersion: app.version || '',
            fileSizeBytes: app.fileSizeBytes || 0,
            addedAt: nowIso,
            lastCheckedAt: nowIso,
          },
          ...prev,
        ];
      });
    },
    [showToast]
  );

  const handleRemoveTrackedAppStore = useCallback(
    (id: string) => {
      setTrackedAppStore((prev) => prev.filter((item) => item.id !== id));
      showToast('已移除商业应用追踪');
    },
    [showToast]
  );

  const handleUpdateInstalledVersion = useCallback((id: string, version: string) => {
    setTrackedAppStore((prev) =>
      prev.map((item) => (item.id === id ? { ...item, installedVersion: version.trim() } : item))
    );
  }, []);

  const handleCheckAppStoreSingle = useCallback(
    async (id: string) => {
      const target = trackedAppStore.find((item) => item.id === id);
      if (!target) return;
      setCheckingRepoId(`appstore:${id}`);
      try {
        const snap = await fetchOfficialAppStoreVersion(target.trackId, target.country);
        if (!snap) {
          showToast(`未获取到 ${target.name} 官方版本信息`);
          return;
        }
        const nowIso = new Date().toISOString();
        setTrackedAppStore((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  bundleId: snap.bundleId || item.bundleId,
                  name: snap.name || item.name,
                  iconUrl: snap.iconUrl || item.iconUrl,
                  officialVersion: snap.version || item.officialVersion,
                  releaseNotes: snap.releaseNotes || item.releaseNotes,
                  currentVersionReleaseDate:
                    snap.currentVersionReleaseDate ?? item.currentVersionReleaseDate,
                  fileSizeBytes: snap.fileSizeBytes || item.fileSizeBytes,
                  storeUrl: snap.storeUrl || item.storeUrl,
                  lastCheckedAt: nowIso,
                  errorMessage: undefined,
                }
              : item
          )
        );
        showToast(`${target.name} 官方最新 ${snap.version || '未知'}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : '官方版本检查失败';
        showToast(message);
      } finally {
        setCheckingRepoId(null);
      }
    },
    [trackedAppStore, showToast]
  );

  useEffect(() => {
    return subscribeLocalInstall((ev) => {
      const bundleId = (ev.bundleId || '').trim().toLowerCase();
      const version = (ev.version || '').trim();
      if (!bundleId || !version) return;
      setTrackedAppStore((prev) => {
        let matchedName = '';
        const next = prev.map((item) => {
          if ((item.bundleId || '').trim().toLowerCase() === bundleId) {
            matchedName = item.name;
            return { ...item, installedVersion: version };
          }
          return item;
        });
        if (matchedName) {
          showToast(`已同步本地已装版本：${matchedName} ${version}`);
        }
        return matchedName ? next : prev;
      });
    });
  }, [showToast]);

  const trackedAppStoreIds = useMemo(
    () => new Set(trackedAppStore.map((item) => item.id)),
    [trackedAppStore]
  );

  const trackedRepoNames = useMemo(() => {
    return new Set(tracked.map((item) => item.repo.toLowerCase()));
  }, [tracked]);

  const handleSelectRepoApp = useCallback((app: AltStoreApp, repoName: string) => {
    setSheetItem({ kind: 'repoApp', app, repoName });
  }, []);

  const handleSelectAppStoreApp = useCallback((app: AppStoreApp) => {
    setSheetItem({ kind: 'appStore', app });
  }, []);

  const handleAddCustomRepo = useCallback(
    (repo: AltStoreRepoEntry) => {
      let updated = false;
      setCustomRepos((prev) => {
        const key = repo.sourceUrl.trim().toLowerCase();
        const index = prev.findIndex((item) => item.sourceUrl.trim().toLowerCase() === key);
        if (index === -1) {
          return [repo, ...prev];
        }
        updated = true;
        const next = [...prev];
        next[index] = {
          ...prev[index],
          ...repo,
          id: prev[index].id,
          isPreset: false,
          errorMessage: undefined,
        };
        return next;
      });
      showToast(updated ? `已更新软件源 ${repo.name}` : `已添加软件源 ${repo.name}`);
    },
    [showToast]
  );

  const handleAddCustomRepos = useCallback((repos: AltStoreRepoEntry[]) => {
    if (repos.length === 0) return;
    setCustomRepos((prev) => {
      const next = [...prev];
      const indexByUrl = new Map<string, number>();
      next.forEach((item, index) => {
        indexByUrl.set(item.sourceUrl.trim().toLowerCase(), index);
      });
      const additions: AltStoreRepoEntry[] = [];

      for (const repo of repos) {
        const key = repo.sourceUrl.trim().toLowerCase();
        const existingIndex = indexByUrl.get(key);
        if (existingIndex === undefined) {
          indexByUrl.set(key, -1);
          additions.push({ ...repo, isPreset: false, errorMessage: undefined });
        } else if (existingIndex >= 0) {
          const prevItem = next[existingIndex];
          next[existingIndex] = {
            ...prevItem,
            ...repo,
            id: prevItem.id,
            isPreset: false,
            errorMessage: undefined,
          };
        } else {
          const pendingIndex = additions.findIndex(
            (item) => item.sourceUrl.trim().toLowerCase() === key
          );
          if (pendingIndex >= 0) {
            additions[pendingIndex] = {
              ...additions[pendingIndex],
              ...repo,
              id: additions[pendingIndex].id,
              isPreset: false,
              errorMessage: undefined,
            };
          }
        }
      }

      return [...additions, ...next];
    });
  }, []);

  const handleRefreshCustomRepo = useCallback(
    async (url: string) => {
      const key = url.trim().toLowerCase();
      try {
        const refreshed = await fetchAltStoreSource(url);
        setCustomRepos((prev) =>
          prev.map((item) =>
            item.sourceUrl.trim().toLowerCase() === key
              ? {
                  ...item,
                  ...refreshed,
                  id: item.id,
                  isPreset: false,
                  errorMessage: undefined,
                }
              : item
          )
        );
        showToast(`已刷新 ${refreshed.name}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : '刷新失败';
        setCustomRepos((prev) =>
          prev.map((item) =>
            item.sourceUrl.trim().toLowerCase() === key
              ? { ...item, errorMessage: message }
              : item
          )
        );
        showToast(`刷新失败：${message}`);
      }
    },
    [showToast]
  );

  const handleRefreshAllCustom = useCallback(async () => {
    if (refreshingRepos || customRepos.length === 0) return;
    setRefreshingRepos(true);
    let okCount = 0;
    let failedCount = 0;
    const snapshot = [...customRepos];
    const results = new Map<string, AltStoreRepoEntry>();

    try {
      const batchSize = 3;
      for (let i = 0; i < snapshot.length; i += batchSize) {
        const batch = snapshot.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (existing) => {
            try {
              const refreshed = await fetchAltStoreSource(existing.sourceUrl);
              okCount += 1;
              results.set(existing.id, {
                ...existing,
                ...refreshed,
                id: existing.id,
                isPreset: false,
                errorMessage: undefined,
              });
            } catch (err) {
              failedCount += 1;
              const message = err instanceof Error ? err.message : '网络异常';
              results.set(existing.id, {
                ...existing,
                errorMessage: message,
              });
            }
          })
        );
      }

      setCustomRepos((prev) => prev.map((item) => results.get(item.id) ?? item));

      if (failedCount === 0) {
        showToast(`已刷新全部 ${okCount} 个自定义源`);
      } else if (okCount > 0) {
        showToast(`已刷新 ${okCount} 个源，${failedCount} 个失败`);
      } else {
        showToast(`${failedCount} 个自定义源刷新失败`);
      }
    } finally {
      setRefreshingRepos(false);
    }
  }, [refreshingRepos, customRepos, showToast]);

  const handleRemoveCustomRepo = useCallback(
    (id: string) => {
      setCustomRepos((prev) => prev.filter((item) => item.id !== id));
      showToast('已移除自定义软件源');
    },
    [showToast]
  );

  const handleAddTemplate = useCallback(
    (tpl: ExternalSearchTemplate) => {
      setSearchTemplates((prev) => [tpl, ...prev]);
      showToast(`已添加模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveTemplate = useCallback(
    (id: string) => {
      setSearchTemplates((prev) => prev.filter((item) => item.id !== id));
      showToast('已删除搜索模板');
    },
    [showToast]
  );

  const handleAddAppTemplate = useCallback(
    (tpl: ExternalAppTemplate) => {
      setAppTemplates((prev) => [...prev, tpl]);
      showToast(`已添加外部模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveAppTemplate = useCallback(
    (id: string) => {
      setAppTemplates((prev) => prev.filter((item) => item.id !== id || Boolean(item.isPreset)));
      showToast('已删除外部模板');
    },
    [showToast]
  );

  const handleOpenConfigPack = useCallback(() => {
    setSheetItem(null);
    setActiveTab('repos');
    setOpenPackSignal((n) => n + 1);
  }, []);

  const handleOpenAppStoreSearch = useCallback(() => {
    setActiveTab('search');
    setSearchModeSignal((prev) => ({ mode: 'appStore', seq: prev.seq + 1 }));
  }, []);

  const handleOpenReposTab = useCallback(() => {
    setActiveTab('repos');
  }, []);

  const handleCompleteOnboarding = useCallback(
    (profile: DeviceProfile, channels: OpenSourceChannelId[]) => {
      setDeviceProfile(profile);
      setEnabledChannels(channels);
      saveDeviceProfile(profile);
      saveEnabledChannels(channels);
      markOnboardingCompleted();
      setOnboardingOpen(false);
      showToast('环境偏好已保存');
    },
    [showToast]
  );

  const handleSkipOnboarding = useCallback(() => {
    markOnboardingCompleted();
    setOnboardingOpen(false);
  }, []);

  const handleResetChannels = useCallback(() => {
    setEnabledChannels([...ALL_OPEN_SOURCE_CHANNEL_IDS]);
    saveEnabledChannels([...ALL_OPEN_SOURCE_CHANNEL_IDS]);
    showToast('已恢复全部开源频道');
  }, [showToast]);

  const handleSelectTgBot = useCallback((id: string) => {
    setActiveTgBotId(id);
  }, []);

  const handleAddTgBot = useCallback(
    (bot: Omit<TelegramBotConfig, 'dailyCount' | 'dailyCountDate'>) => {
      const normalized = normalizeTelegramBot(bot, getLocalDateKey());
      if (!normalized) {
        showToast('机器人用户名格式无效');
        return;
      }
      setTelegramBots((prev) => {
        const key = normalized.username.toLowerCase();
        const existing = prev.find((b) => b.username.toLowerCase() === key);
        if (existing) {
          return prev.map((b) =>
            b.id === existing.id
              ? { ...existing, name: normalized.name, payloadTemplate: normalized.payloadTemplate, note: normalized.note }
              : b
          );
        }
        return [...prev, normalized];
      });
      setActiveTgBotId(normalized.id);
      showToast(`已保存机器人 ${normalized.name}`);
    },
    [showToast]
  );

  const handleUpdateTgBot = useCallback(
    (bot: TelegramBotConfig) => {
      const normalized = normalizeTelegramBot(bot, getLocalDateKey());
      if (!normalized) {
        showToast('机器人用户名格式无效');
        return;
      }
      setTelegramBots((prev) =>
        prev.map((item) =>
          item.id === bot.id
            ? {
                ...normalized,
                id: bot.id,
                dailyCount: item.dailyCount,
                dailyCountDate: item.dailyCountDate,
              }
            : item
        )
      );
      showToast(`已更新机器人 ${normalized.name}`);
    },
    [showToast]
  );

  const handleRemoveTgBot = useCallback(
    (id: string) => {
      setTelegramBots((prev) => {
        if (prev.length <= 1) {
          showToast('至少保留一个机器人配置');
          return prev;
        }
        const next = prev.filter((item) => item.id !== id);
        if (activeTgBotId === id && next[0]) {
          setActiveTgBotId(next[0].id);
        }
        showToast('已删除机器人');
        return next;
      });
    },
    [activeTgBotId, showToast]
  );

  const handleIncrementTgBotCount = useCallback((id: string) => {
    setTelegramBots((prev) => incrementBotDailyCount(prev, id, getLocalDateKey()));
  }, []);

  const handleImportConfigPack = useCallback(
    async (
      pack: IPAFetchConfigPack
    ): Promise<{
      addedRepos: number;
      failedRepos: number;
      addedTemplates: number;
      addedBots: number;
    }> => {
      let addedRepos = 0;
      let failedRepos = 0;

      if (pack.repos.length > 0) {
        const result = await batchImportSources(pack.repos.join('\n'));
        failedRepos = result.failed.length;
        if (result.succeeded.length > 0) {
          const existingUrls = new Set(
            customReposRef.current.map((item) => item.sourceUrl.trim().toLowerCase())
          );
          const batchSeen = new Set<string>();
          for (const repo of result.succeeded) {
            const key = repo.sourceUrl.trim().toLowerCase();
            if (!existingUrls.has(key) && !batchSeen.has(key)) {
              batchSeen.add(key);
              addedRepos += 1;
            }
          }
          handleAddCustomRepos(result.succeeded);
        }
      }

      let addedTemplates = 0;
      if (pack.templates.length > 0) {
        const seen = new Set(
          appTemplatesRef.current.map((item) => item.urlTemplate.trim().toLowerCase())
        );
        const newTemplates: ExternalAppTemplate[] = [];
        for (const tpl of pack.templates) {
          const key = tpl.urlTemplate.trim().toLowerCase();
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);
          newTemplates.push({
            id: `app-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: tpl.name.trim(),
            urlTemplate: tpl.urlTemplate.trim(),
            isPreset: false,
          });
        }
        addedTemplates = newTemplates.length;
        if (newTemplates.length > 0) {
          setAppTemplates((prev) => {
            const prevSeen = new Set(prev.map((item) => item.urlTemplate.trim().toLowerCase()));
            const deduped = newTemplates.filter((item) => {
              const key = item.urlTemplate.trim().toLowerCase();
              if (prevSeen.has(key)) return false;
              prevSeen.add(key);
              return true;
            });
            return deduped.length > 0 ? [...prev, ...deduped] : prev;
          });
        }
      }

      let addedBots = 0;
      if (Array.isArray(pack.bots) && pack.bots.length > 0) {
        const todayKey = getLocalDateKey();
        const existingUsers = new Set(
          telegramBotsRef.current.map((item) => item.username.toLowerCase())
        );
        const additions: TelegramBotConfig[] = [];
        for (const rawBot of pack.bots) {
          const normalized = normalizeTelegramBot(rawBot, todayKey);
          if (!normalized) continue;
          const key = normalized.username.toLowerCase();
          if (existingUsers.has(key)) continue;
          existingUsers.add(key);
          additions.push(normalized);
        }
        addedBots = additions.length;
        if (additions.length > 0) {
          setTelegramBots((prev) => {
            const seen = new Set(prev.map((item) => item.username.toLowerCase()));
            const merged = additions.filter((item) => !seen.has(item.username.toLowerCase()));
            return merged.length > 0 ? [...prev, ...merged] : prev;
          });
        }
      }

      const failSuffix = failedRepos > 0 ? `，${failedRepos} 个源导入失败` : '';
      const botSuffix = addedBots > 0 ? `、${addedBots} 个机器人` : '';
      showToast(
        `配置包导入完成：新增 ${addedRepos} 个软件源、${addedTemplates} 个查询模板${botSuffix}${failSuffix}`
      );
      return { addedRepos, failedRepos, addedTemplates, addedBots };
    },
    [handleAddCustomRepos, showToast]
  );

  const handleConfirmPendingImport = useCallback(async () => {
    if (!pendingImport || confirmImporting) return;
    setConfirmImporting(true);
    setConfirmImportError(null);
    const current = pendingImport;

    try {
      if (current.kind === 'subscribe' && current.targetUrl) {
        const pack = await loadConfigPackFromInput(current.targetUrl);
        await handleImportConfigPack(pack);
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
        return;
      }

      if (current.kind === 'add-repo' && current.targetUrl) {
        const repo = await fetchAltStoreSource(current.targetUrl);
        handleAddCustomRepo(repo);
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
        return;
      }

      if (current.kind === 'import' && current.sourceKey) {
        const decoded = decodeSourceInput(current.sourceKey);
        await handleImportConfigPack({
          format: 'ipafetch-pack',
          version: 1,
          name: decoded.name || decoded.label,
          description: decoded.description,
          repos: decoded.repos,
          templates: decoded.templates,
          bots: decoded.bots,
        });
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败，请确认链接可访问且格式有效';
      setConfirmImportError(message);
    } finally {
      setConfirmImporting(false);
    }
  }, [pendingImport, confirmImporting, handleImportConfigPack, handleAddCustomRepo]);

  const handleAddTracked = useCallback((repo: TrackedRepo) => {
    setTracked((prev) => {
      const targetKey = repo.repo.toLowerCase();
      const index = prev.findIndex((item) => item.repo.toLowerCase() === targetKey);
      if (index === -1) {
        return [repo, ...prev];
      }
      const existing = prev[index];
      const next = [...prev];
      next[index] = {
        ...existing,
        ...repo,
        id: existing.id,
        addedAt: existing.addedAt,
        hasUpdate: false,
        latestVersion: undefined,
        errorMessage: undefined,
      };
      return next;
    });
  }, []);

  const handleRemoveTracked = useCallback(
    (id: string) => {
      setTracked((prev) => prev.filter((item) => item.id !== id));
      setSheetItem((prev) =>
        prev && prev.kind === 'tracked' && prev.item.id === id ? null : prev
      );
      showToast('已移除订阅');
    },
    [showToast]
  );

  const handleCheckSingleTracked = useCallback(
    async (id: string) => {
      if (checking || checkingRepoId) return;
      const target = tracked.find((item) => item.id === id);
      if (!target) return;
      setCheckingRepoId(id);
      try {
        const preferApk =
          isAndroidCompanion() && target.repo.toLowerCase() === 'therenery/ipafetch';
        const result = await checkTrackedRepoUpdate(target, { preferApk });
        setTracked((prev) =>
          prev.map((item) => (item.id === id ? result.repo : item))
        );
        if (result.viaAtomFallback && result.status === 'updated') {
          showToast('当前通过 Atom 兜底检测到新版本，API 限流恢复后可获取直链');
        } else if (result.viaAtomFallback) {
          showToast(`${target.name} 通过 Atom 兜底检查暂无更新`);
        } else if (result.status === 'updated') {
          showToast(`${target.name} 发现新版本 ${result.repo.version}`);
        } else if (result.status === 'not-modified') {
          showToast(`${target.name} 无更新，命中缓存未消耗配额`);
        } else {
          showToast(`${target.name} 已是最新版本`);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '检查更新失败，请稍后重试';
        setTracked((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: message }
              : item
          )
        );
        showToast(message);
      } finally {
        setCheckingRepoId(null);
      }
    },
    [checking, checkingRepoId, tracked, showToast]
  );

  const handleCheckUpdates = useCallback(
    async (forceAll = false) => {
      if (checking || checkingRepoId || (tracked.length === 0 && trackedAppStore.length === 0)) return;

      const COOLDOWN_MS = 15 * 60 * 1000;
      const now = Date.now();
      const queue = forceAll
        ? [...tracked]
        : tracked.filter((item) => {
            const lastMs = Date.parse(item.lastCheckedAt || '');
            return !Number.isFinite(lastMs) || now - lastMs >= COOLDOWN_MS;
          });

      const appStoreQueue = [...trackedAppStore];
      if (queue.length === 0 && appStoreQueue.length === 0) {
        showToast('全部订阅在 15 分钟内已检查过，可点击强制全查');
        return;
      }

      setChecking(true);
      setCheckProgress({ current: 0, total: queue.length + appStoreQueue.length });

      let updatedCount = 0;
      let atomUpdatedCount = 0;
      let notModifiedCount = 0;
      let failedCount = 0;
      let rateLimitedMsg: string | null = null;
      const skippedCount = tracked.length - queue.length;

      try {
        for (let i = 0; i < appStoreQueue.length; i += 1) {
          const entry = appStoreQueue[i];
          setCheckProgress({ current: i + 1, total: queue.length + appStoreQueue.length });
          try {
            const snap = await fetchOfficialAppStoreVersion(entry.trackId, entry.country);
            if (snap) {
              const changed = Boolean(snap.version && snap.version !== entry.officialVersion);
              if (changed) updatedCount += 1;
              setTrackedAppStore((prev) =>
                prev.map((item) =>
                  item.id === entry.id
                    ? {
                        ...item,
                        bundleId: snap.bundleId || item.bundleId,
                        name: snap.name || item.name,
                        iconUrl: snap.iconUrl || item.iconUrl,
                        officialVersion: snap.version || item.officialVersion,
                        releaseNotes: snap.releaseNotes || item.releaseNotes,
                        currentVersionReleaseDate:
                          snap.currentVersionReleaseDate ?? item.currentVersionReleaseDate,
                        fileSizeBytes: snap.fileSizeBytes || item.fileSizeBytes,
                        storeUrl: snap.storeUrl || item.storeUrl,
                        lastCheckedAt: new Date().toISOString(),
                        errorMessage: undefined,
                      }
                    : item
                )
              );
            }
          } catch {
            failedCount += 1;
          }
        }

        for (let i = 0; i < queue.length; i += 1) {
          const existing = queue[i];
          setCheckProgress({
            current: appStoreQueue.length + i + 1,
            total: queue.length + appStoreQueue.length,
          });
          try {
            const preferApk =
              isAndroidCompanion() && existing.repo.toLowerCase() === 'therenery/ipafetch';
            const result = await checkTrackedRepoUpdate(existing, { preferApk });
            if (result.status === 'updated') {
              updatedCount += 1;
              if (result.viaAtomFallback) {
                atomUpdatedCount += 1;
              }
            } else if (result.status === 'not-modified') {
              notModifiedCount += 1;
            }
            setTracked((prev) =>
              prev.map((item) => (item.id === existing.id ? result.repo : item))
            );
          } catch (err) {
            if (err instanceof GitHubRateLimitError) {
              rateLimitedMsg = err.message;
              setTracked((prev) =>
                prev.map((item) =>
                  item.id === existing.id
                    ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: err.message }
                    : item
                )
              );
              break;
            }
            failedCount += 1;
            const message = err instanceof Error ? err.message : '网络异常';
            setTracked((prev) =>
              prev.map((item) =>
                item.id === existing.id
                  ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: message }
                  : item
              )
            );
          }
        }

        if (rateLimitedMsg) {
          showToast(`已中止后续检查：${rateLimitedMsg}`);
        } else if (atomUpdatedCount > 0) {
          showToast('当前通过 Atom 兜底检测到新版本，API 限流恢复后可获取直链');
        } else {
          const parts: string[] = [];
          if (updatedCount > 0) parts.push(`发现 ${updatedCount} 个新版本`);
          if (notModifiedCount > 0) parts.push(`${notModifiedCount} 项命中缓存`);
          if (skippedCount > 0) parts.push(`跳过 ${skippedCount} 项冷却中`);
          if (failedCount > 0) parts.push(`${failedCount} 项失败`);
          showToast(parts.length > 0 ? parts.join('，') : '全部订阅已是最新版本');
        }
      } finally {
        setChecking(false);
        setCheckProgress(null);
      }
    },
    [checking, checkingRepoId, tracked, trackedAppStore, showToast]
  );

  const handleExportBackup = useCallback(() => {
    const json = exportBackupJson(
      tracked,
      customRepos,
      searchTemplates,
      appTemplates,
      telegramBots,
      blockedFeedIds,
      githubMirror,
      {
        trackedAppStore,
        externalTemplates,
        preferFirefox,
      }
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ipafetch-backup.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('已导出完整备份');
  }, [
    tracked,
    trackedAppStore,
    customRepos,
    searchTemplates,
    appTemplates,
    externalTemplates,
    telegramBots,
    blockedFeedIds,
    githubMirror,
    preferFirefox,
    showToast,
  ]);

  const handleImportBackup = useCallback(
    (rawJson: string) => {
      try {
        const result = parseAndMergeBackupJson(
          rawJson,
          tracked,
          customRepos,
          searchTemplates,
          appTemplates,
          telegramBots,
          blockedFeedIds,
          githubMirror,
          {
            trackedAppStore,
            externalTemplates,
            preferFirefox,
          }
        );
        setTracked(result.tracked);
        setTrackedAppStore(result.trackedAppStore);
        setCustomRepos(result.customRepos);
        setSearchTemplates(result.searchTemplates);
        setAppTemplates(result.appTemplates);
        setExternalTemplates(result.externalTemplates);
        setTelegramBots(result.telegramBots);
        setBlockedFeedIds(result.blockedFeedIds);
        if (result.updatedGithubMirror) {
          setGithubMirror(result.githubMirror);
        }
        if (result.updatedPreferFirefox) {
          setPreferFirefox(result.preferFirefox);
        }

        const parts: string[] = [];
        if (result.addedTracked > 0) {
          parts.push(`新增 ${result.addedTracked} 条追踪`);
        }
        if (result.addedTrackedAppStore > 0) {
          parts.push(`新增 ${result.addedTrackedAppStore} 条官方追踪`);
        }
        if (result.addedRepos > 0) {
          parts.push(`新增 ${result.addedRepos} 个软件源`);
        }
        if (result.addedTemplates > 0) {
          parts.push(`新增 ${result.addedTemplates} 个模板`);
        }
        if (result.addedAppTemplates > 0) {
          parts.push(`新增 ${result.addedAppTemplates} 个外部模板`);
        }
        if (result.addedExternalTemplates > 0) {
          parts.push(`新增 ${result.addedExternalTemplates} 个自定义跳转模板`);
        }
        if (result.addedBots > 0) {
          parts.push(`新增 ${result.addedBots} 个机器人`);
        }
        if (result.addedBlockedFeedIds > 0) {
          parts.push(`新增 ${result.addedBlockedFeedIds} 条屏蔽记录`);
        }
        if (result.updatedGithubMirror) {
          parts.push('已同步下载加速配置');
        }
        if (result.updatedPreferFirefox) {
          parts.push('已同步 Firefox 外跳偏好');
        }

        if (parts.length > 0) {
          showToast(`导入成功：${parts.join('、')}`);
        } else {
          showToast('备份已合并，未发现新增条目');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '导入失败，请检查 JSON 格式';
        showToast(message);
      }
    },
    [
      tracked,
      trackedAppStore,
      customRepos,
      searchTemplates,
      appTemplates,
      externalTemplates,
      telegramBots,
      blockedFeedIds,
      githubMirror,
      preferFirefox,
      showToast,
    ]
  );

  const handleSelectTracked = useCallback((item: TrackedRepo) => {
    setSheetItem({ kind: 'tracked', item });
    if (item.hasUpdate) {
      setTracked((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, hasUpdate: false, latestVersion: undefined }
            : entry
        )
      );
    }
  }, []);

  const handleTrackFromSheet = useCallback(
    (repo: TrackedRepo) => {
      handleAddTracked(repo);
      showToast('已加入追踪列表');
    },
    [handleAddTracked, showToast]
  );

  const handleTrackGithubRepoSlug = useCallback(
    async (slug: string) => {
      try {
        const preferApk =
          isAndroidCompanion() && slug.toLowerCase() === 'therenery/ipafetch';
        const repo = await sniffGitHubRepo(slug, { preferApk });
        handleAddTracked(repo);
        showToast(`已加入追踪 ${repo.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '嗅探 GitHub 仓库失败';
        showToast(msg);
      }
    },
    [handleAddTracked, showToast]
  );

  const handleRefreshSheetItem = useCallback(
    async (target: SheetItem) => {
      if (target.kind === 'catalog' || target.kind === 'tracked') {
        const repoName = target.kind === 'catalog' ? target.app.repo : target.item.repo;
        const preferApk =
          isAndroidCompanion() && repoName.toLowerCase() === 'therenery/ipafetch';
        const existingTracked = tracked.find(
          (entry) => entry.repo.toLowerCase() === repoName.toLowerCase()
        );
        try {
          if (existingTracked) {
            const result = await checkTrackedRepoUpdate(existingTracked, { preferApk });
            setTracked((prev) =>
              prev.map((entry) => (entry.id === existingTracked.id ? result.repo : entry))
            );
            if (target.kind === 'tracked') {
              setSheetItem({ kind: 'tracked', item: result.repo });
            } else {
              const refreshedCatalog: AppEntry = {
                ...target.app,
                version: result.repo.version,
                releaseName: result.repo.releaseName,
                publishedAt: result.repo.publishedAt,
                releaseUrl: result.repo.releaseUrl,
                releaseNotes: result.repo.releaseNotes,
                stars: result.repo.stars,
                assets: result.repo.assets,
              };
              setApps((prev) =>
                prev.map((entry) => (entry.id === target.app.id ? refreshedCatalog : entry))
              );
              setSheetItem({ kind: 'catalog', app: refreshedCatalog });
            }
            if (result.status === 'not-modified') {
              showToast('当前已是最新版本');
            } else if (result.status === 'updated') {
              showToast(`发现新版本 ${result.repo.version}`);
            } else {
              showToast('已获取最新发行版');
            }
            return;
          }

          const fresh = await sniffGitHubRepo(repoName, { preferApk });
          if (target.kind === 'tracked') {
            setSheetItem({ kind: 'tracked', item: fresh });
          } else {
            const refreshedCatalog: AppEntry = {
              ...target.app,
              version: fresh.version,
              releaseName: fresh.releaseName,
              publishedAt: fresh.publishedAt,
              releaseUrl: fresh.releaseUrl,
              releaseNotes: fresh.releaseNotes,
              stars: fresh.stars,
              assets: fresh.assets,
            };
            setApps((prev) =>
              prev.map((entry) => (entry.id === target.app.id ? refreshedCatalog : entry))
            );
            setSheetItem({ kind: 'catalog', app: refreshedCatalog });
          }
          showToast(
            fresh.version !== (target.kind === 'catalog' ? target.app.version : target.item.version)
              ? `发现新版本 ${fresh.version}`
              : '当前已是最新版本'
          );
        } catch (err) {
          showToast(err instanceof Error ? err.message : '检查更新失败，请稍后重试');
        }
        return;
      }

      if (target.kind === 'repoApp') {
        const ownerRepo = [...customReposRef.current, ...presetReposRef.current].find(
          (repo) => repo.name === target.repoName
        );
        if (!ownerRepo) {
          showToast('未找到所属软件源地址');
          return;
        }
        try {
          const refreshedRepo = await fetchAltStoreSource(ownerRepo.sourceUrl);
          if (ownerRepo.isPreset) {
            setPresetRepos((prev) =>
              prev.map((entry) =>
                entry.id === ownerRepo.id
                  ? { ...entry, ...refreshedRepo, id: entry.id, isPreset: true }
                  : entry
              )
            );
          } else {
            setCustomRepos((prev) =>
              prev.map((entry) =>
                entry.id === ownerRepo.id
                  ? { ...entry, ...refreshedRepo, id: entry.id, isPreset: false }
                  : entry
              )
            );
          }
          const bid = (target.app.bundleIdentifier || '').trim().toLowerCase();
          const nameKey = normalizeAppKey(target.app.name);
          const updatedApp = refreshedRepo.apps.find(
            (a) =>
              (bid && (a.bundleIdentifier || '').trim().toLowerCase() === bid) ||
              normalizeAppKey(a.name) === nameKey
          );
          if (updatedApp) {
            setSheetItem({ kind: 'repoApp', app: updatedApp, repoName: target.repoName });
            showToast(
              updatedApp.version !== target.app.version
                ? `发现新版本 ${updatedApp.version}`
                : '当前已是最新版本'
            );
          } else {
            showToast('源已刷新，未匹配到同名条目');
          }
        } catch (err) {
          showToast(err instanceof Error ? err.message : '刷新软件源失败');
        }
        return;
      }

      if (target.kind === 'appStore') {
        try {
          const detail = await lookupAppStoreApp(target.app.id, target.app.country);
          if (detail) {
            const merged = { ...target.app, ...detail };
            setSheetItem({ kind: 'appStore', app: merged });
            showToast(
              detail.version && detail.version !== target.app.version
                ? `已更新至版本 ${detail.version}`
                : '当前已是最新版本'
            );
          } else {
            showToast('未获取到更多官方信息');
          }
        } catch (err) {
          showToast(err instanceof Error ? err.message : '刷新官方信息失败');
        }
      }
    },
    [tracked, showToast]
  );

  // 统一返回栈协调器（供 Android 返回键与移动端侧滑手势共用）
  const backStateRef = useRef({
    pendingImport,
    confirmImporting,
    onboardingOpen,
    guideOpen,
    networkSettingsOpen,
    disclaimerOpen,
    pendingExternalJump,
    sheetItem,
    activeTab,
  });
  backStateRef.current = {
    pendingImport,
    confirmImporting,
    onboardingOpen,
    guideOpen,
    networkSettingsOpen,
    disclaimerOpen,
    pendingExternalJump,
    sheetItem,
    activeTab,
  };

  useEffect(() => {
    const handleBack = (): boolean => {
      const s = backStateRef.current;
      if (s.disclaimerOpen) {
        handleDisclaimerCancel();
        return true;
      }
      if (s.pendingExternalJump) {
        setPendingExternalJump(null);
        return true;
      }
      if (s.pendingImport) {
        if (!s.confirmImporting) {
          setPendingImport(null);
          setConfirmImportError(null);
        }
        return true;
      }
      if (s.onboardingOpen) {
        markOnboardingCompleted();
        setOnboardingOpen(false);
        return true;
      }
      if (s.networkSettingsOpen) {
        setNetworkSettingsOpen(false);
        return true;
      }
      if (s.guideOpen) {
        setGuideOpen(false);
        return true;
      }
      if (trackerBackHandlerRef.current && trackerBackHandlerRef.current()) {
        return true;
      }
      if (discoverBackHandlerRef.current && discoverBackHandlerRef.current()) {
        return true;
      }
      if (s.sheetItem) {
        setSheetItem(null);
        return true;
      }
      if (reposBackHandlerRef.current && reposBackHandlerRef.current()) {
        return true;
      }
      if (s.activeTab !== 'tracker') {
        setActiveTab('tracker');
        return true;
      }
      return false;
    };

    window.__IPAFETCH_HANDLE_BACK__ = handleBack;
    return () => {
      if (window.__IPAFETCH_HANDLE_BACK__ === handleBack) {
        delete window.__IPAFETCH_HANDLE_BACK__;
      }
    };
  }, []);

  // 纯浏览器 / PWA 环境下使用轻量 history 哨兵兼容系统返回键
  const hasAnyLayer = Boolean(
    pendingImport ||
      onboardingOpen ||
      guideOpen ||
      networkSettingsOpen ||
      sheetItem ||
      activeTab !== 'tracker'
  );
  const pushedHistoryRef = useRef(false);

  useEffect(() => {
    if (isAndroidCompanion()) {
      return;
    }
    if (hasAnyLayer && !pushedHistoryRef.current) {
      try {
        window.history.pushState({ ipafetchLayer: true }, '');
        pushedHistoryRef.current = true;
      } catch {
        // 忽略受限历史栈异常
      }
    }
  }, [hasAnyLayer]);

  useEffect(() => {
    if (isAndroidCompanion()) {
      return;
    }
    const onPopState = () => {
      const handler = window.__IPAFETCH_HANDLE_BACK__;
      if (handler && handler()) {
        pushedHistoryRef.current = false;
        const stillLayered = Boolean(
          backStateRef.current.pendingImport ||
            backStateRef.current.onboardingOpen ||
            backStateRef.current.guideOpen ||
            backStateRef.current.sheetItem ||
            backStateRef.current.activeTab !== 'tracker'
        );
        if (stillLayered) {
          try {
            window.history.pushState({ ipafetchLayer: true }, '');
            pushedHistoryRef.current = true;
          } catch {
            // ignore
          }
        }
      } else {
        pushedHistoryRef.current = false;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#09090B] dark:text-zinc-50 md:flex-row">
      <div
        aria-hidden="true"
        data-status-bar-mask="true"
        style={{ height: 'var(--safe-top)' }}
        className="pointer-events-none fixed inset-x-0 top-0 z-40 bg-slate-50 dark:bg-[#09090B]"
      />
      {toastState && (
        <div
          style={{ top: 'calc(0.75rem + var(--safe-top))' }}
          className={`${toastState.action ? 'pointer-events-auto' : 'pointer-events-none'} fixed left-1/2 z-[60] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2`}
        >
          <div className="flex items-center gap-2.5 rounded-full bg-slate-900/95 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur-md dark:bg-zinc-100/95 dark:text-zinc-900">
            <span>{toastState.msg}</span>
            {toastState.action && (
              <button
                type="button"
                onClick={toastState.action.onClick}
                className="shrink-0 rounded-full bg-blue-500 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-blue-400 active:scale-95 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                {toastState.action.label}
              </button>
            )}
          </div>
        </div>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div
          style={{
            paddingTop: 'var(--safe-top)',
            paddingRight: 'var(--safe-right)',
          }}
          className="mx-auto w-full max-w-6xl pb-6 md:px-2"
        >
        {clipboardCandidate && (
          <div
            role="status"
            data-clipboard-banner="true"
            className="mx-4 mt-3 mb-1 flex items-center justify-between gap-2.5 rounded-2xl border border-blue-200/90 bg-blue-50/95 px-3.5 py-2.5 text-xs text-blue-900 shadow-sm dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-100"
          >
            <div className="flex min-w-0 items-center gap-2">
              <ClipboardPaste className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span className="truncate font-medium">检测到剪贴板中的软件源口令</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleRequestClipboardImport(clipboardCandidate)}
                className="rounded-full bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                查看并导入
              </button>
              <button
                type="button"
                aria-label="忽略剪贴板提示"
                onClick={() => {
                  dismissedClipboardRef.current.add(getDeepLinkFingerprint(clipboardCandidate));
                  setClipboardCandidate(null);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-full text-blue-600/80 transition hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {activeTab === 'discover' && (
          <DiscoverTab
            apps={apps}
            discoveredApps={discoveredApps}
            presetRepos={presetRepos}
            customRepos={customRepos}
            generatedAt={generatedAt}
            refreshNonce={refreshNonce}
            loading={loading}
            refreshing={refreshingDiscover}
            error={error}
            onRetry={() => void fetchCatalog()}
            onRefresh={handleRefreshDiscover}
            onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
            onSelectRepoApp={handleSelectRepoApp}
            onSelectAppStoreApp={handleSelectAppStoreApp}
            onSelectTracked={handleSelectTracked}
            onOpenGuide={() => setGuideOpen(true)}
            onOpenNetworkSettings={() => setNetworkSettingsOpen(true)}
            onOpenAppStoreSearch={handleOpenAppStoreSearch}
            onOpenRepos={handleOpenReposTab}
            enabledChannels={enabledChannels}
            onResetChannels={handleResetChannels}
            blockedFeedIds={blockedFeedIds}
            onUnblockFeedId={handleUnblockFeedId}
            onClearBlockedFeedIds={handleClearBlockedFeedIds}
            backHandlerRef={discoverBackHandlerRef}
            onToast={showToast}
          />
        )}

        {activeTab === 'search' && (
          <SearchTab
            apps={apps}
            discoveredApps={discoveredApps}
            allRepos={allRepos}
            tracked={tracked}
            onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
            onSelectRepoApp={handleSelectRepoApp}
            onSelectAppStoreApp={handleSelectAppStoreApp}
            onSelectTracked={handleSelectTracked}
            onTrackRepo={handleAddTracked}
            trackedRepoNames={trackedRepoNames}
            onTrackAppStore={handleTrackAppStore}
            trackedAppStoreIds={trackedAppStoreIds}
            searchTemplates={searchTemplates}
            onAddTemplate={handleAddTemplate}
            onRemoveTemplate={handleRemoveTemplate}
            onToast={showToast}
            modeSignal={searchModeSignal}
          />
        )}

        {activeTab === 'repos' && (
          <ReposTab
            presetRepos={presetRepos}
            customRepos={customRepos}
            loading={reposLoading}
            error={reposError}
            onRetryPreset={() => void fetchPresetRepos()}
            onAddCustomRepo={handleAddCustomRepo}
            onAddCustomRepos={handleAddCustomRepos}
            onRefreshCustomRepo={handleRefreshCustomRepo}
            onRefreshAllCustom={handleRefreshAllCustom}
            refreshing={refreshingRepos}
            onRemoveCustomRepo={handleRemoveCustomRepo}
            onSelectRepoApp={handleSelectRepoApp}
            onToast={showToast}
            appTemplates={appTemplates}
            telegramBots={telegramBots}
            onImportConfigPack={handleImportConfigPack}
            openPackSignal={openPackSignal}
            onRequestConfirmImport={openImportConfirm}
            onTrackGithubRepo={handleTrackGithubRepoSlug}
            requireDisclaimerThen={requireDisclaimerThen}
            backHandlerRef={reposBackHandlerRef}
          />
        )}

        {activeTab === 'tracker' && (
          <TrackerTab
            tracked={tracked}
            trackedAppStore={trackedAppStore}
            onRemoveAppStore={handleRemoveTrackedAppStore}
            onCheckAppStoreSingle={handleCheckAppStoreSingle}
            onSelectTrackedAppStore={(entry) =>
              setSheetItem({
                kind: 'appStore',
                app: {
                  id: entry.trackId,
                  bundleId: entry.bundleId,
                  name: entry.name,
                  developer: entry.developer,
                  iconUrl: entry.iconUrl,
                  category: '官方目录',
                  country: entry.country,
                  version: entry.officialVersion,
                  description: entry.releaseNotes || '',
                  fileSizeBytes: entry.fileSizeBytes || 0,
                  storeUrl: entry.storeUrl,
                  priceLabel: '',
                },
              })
            }
            externalTemplates={externalTemplates}
            onRequestExternalJump={handleRequestExternalJump}
            onAdd={handleAddTracked}
            onRemove={handleRemoveTracked}
            onCheckUpdates={handleCheckUpdates}
            onCheckSingle={handleCheckSingleTracked}
            checking={checking}
            checkingRepoId={checkingRepoId}
            checkProgress={checkProgress}
            onSelectTracked={handleSelectTracked}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onOpenGuide={() => setGuideOpen(true)}
            onOpenNetworkSettings={() => setNetworkSettingsOpen(true)}
            hasNativeSettings={hasNativeSettingsBridge()}
            onOpenNativeSettings={() => openNativeSettings()}
            onOpenDiscover={() => setActiveTab('discover')}
            onToast={showToast}
            backHandlerRef={trackerBackHandlerRef}
          />
        )}
        </div>
      </main>

      {updateAvailable && !updateDismissed && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'calc(4.5rem + var(--safe-bottom))' }}
          className="fixed inset-x-0 z-40 px-3 md:inset-x-auto md:right-5 md:bottom-5 md:max-w-sm md:px-0"
        >
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2.5 rounded-2xl bg-slate-900/95 px-3.5 py-2.5 text-white shadow-lg ring-1 ring-white/10 backdrop-blur-md dark:bg-zinc-100/95 dark:text-zinc-900 dark:ring-zinc-900/10">
            <div className="flex min-w-0 items-center gap-2 text-xs font-medium">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 text-blue-400 dark:text-blue-600" />
              <span className="truncate">发现 IPAFetch 新版本，点击立即刷新</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void applyPwaUpdate()}
                className="rounded-full bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-400 active:scale-95 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                立即刷新
              </button>
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                aria-label="关闭更新提示"
                className="flex h-6 w-6 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white active:scale-95 dark:text-zinc-500 dark:hover:bg-zinc-900/10 dark:hover:text-zinc-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      <TabBar
        activeTab={activeTab}
        onChange={setActiveTab}
        onOpenGuide={() => setGuideOpen(true)}
        hasNativeSettings={hasNativeSettingsBridge()}
        onOpenNativeSettings={() => openNativeSettings()}
      />

      <AppDetailSheet
        item={sheetItem}
        onClose={() => setSheetItem(null)}
        onToast={showToast}
        onTrackRepo={handleTrackFromSheet}
        isTracked={
          sheetItem?.kind === 'tracked'
            ? trackedRepoNames.has(sheetItem.item.repo.toLowerCase())
            : sheetItem?.kind === 'catalog'
              ? trackedRepoNames.has(sheetItem.app.repo.toLowerCase())
              : false
        }
        onTrackAppStore={handleTrackAppStore}
        isTrackedAppStore={
          sheetItem?.kind === 'appStore'
            ? trackedAppStoreIds.has(`${sheetItem.app.country}:${sheetItem.app.id}`)
            : false
        }
        trackedAppStoreEntry={
          sheetItem?.kind === 'appStore'
            ? trackedAppStore.find(
                (entry) => entry.id === `${sheetItem.app.country}:${sheetItem.app.id}`
              ) ?? null
            : null
        }
        onUpdateInstalledVersion={handleUpdateInstalledVersion}
        externalTemplates={externalTemplates}
        onAddExternalTemplate={handleAddExternalTemplate}
        onRemoveExternalTemplate={handleRemoveExternalTemplate}
        requireDisclaimerThen={requireDisclaimerThen}
        onRequestExternalJump={handleRequestExternalJump}
        isBlocked={(() => {
          if (!sheetItem || sheetItem.kind === 'appStore') return false;
          const key =
            sheetItem.kind === 'catalog'
              ? getSheetBlockKey({ kind: 'catalog', repo: sheetItem.app.repo, name: sheetItem.app.name })
              : sheetItem.kind === 'tracked'
                ? getSheetBlockKey({ kind: 'tracked', repo: sheetItem.item.repo, name: sheetItem.item.name })
                : getSheetBlockKey({
                    kind: 'repoApp',
                    bundleIdentifier: sheetItem.app.bundleIdentifier,
                    name: sheetItem.app.name,
                  });
          return blockedFeedIds.includes(key);
        })()}
        onToggleBlock={
          sheetItem && sheetItem.kind !== 'appStore'
            ? () => {
                const key =
                  sheetItem.kind === 'catalog'
                    ? getSheetBlockKey({ kind: 'catalog', repo: sheetItem.app.repo, name: sheetItem.app.name })
                    : sheetItem.kind === 'tracked'
                      ? getSheetBlockKey({ kind: 'tracked', repo: sheetItem.item.repo, name: sheetItem.item.name })
                      : getSheetBlockKey({
                          kind: 'repoApp',
                          bundleIdentifier: sheetItem.app.bundleIdentifier,
                          name: sheetItem.app.name,
                        });
                const label =
                  sheetItem.kind === 'tracked' ? sheetItem.item.name : sheetItem.app.name;
                if (blockedFeedIds.includes(key)) {
                  handleUnblockFeedId(key);
                } else {
                  handleBlockFeedId(key, label);
                }
              }
            : undefined
        }
        appTemplates={appTemplates}
        onAddAppTemplate={handleAddAppTemplate}
        onRemoveAppTemplate={handleRemoveAppTemplate}
        telegramBots={telegramBots}
        activeTgBotId={activeTgBotId}
        onSelectTgBot={handleSelectTgBot}
        onAddTgBot={handleAddTgBot}
        onUpdateTgBot={handleUpdateTgBot}
        onRemoveTgBot={handleRemoveTgBot}
        onIncrementTgBotCount={handleIncrementTgBotCount}
        catalogApps={apps}
        discoveredApps={discoveredApps}
        presetRepos={presetRepos}
        customRepos={customRepos}
        onOpenConfigPack={handleOpenConfigPack}
        deviceProfile={deviceProfile}
        githubMirror={githubMirror}
        onRefreshItem={handleRefreshSheetItem}
      />

      <NetworkSettingsModal
        open={networkSettingsOpen}
        onClose={() => setNetworkSettingsOpen(false)}
        mirror={githubMirror}
        onSaveMirror={setGithubMirror}
        preferFirefox={preferFirefox}
        onTogglePreferFirefox={setPreferFirefox}
        externalTemplates={externalTemplates}
        onAddExternalTemplate={handleAddExternalTemplate}
        onRemoveExternalTemplate={handleRemoveExternalTemplate}
        requireDisclaimerThen={requireDisclaimerThen}
        onToast={showToast}
      />

      <DisclaimerQuizModal
        open={disclaimerOpen}
        onConfirm={handleDisclaimerConfirm}
        onCancel={handleDisclaimerCancel}
      />

      <ExternalJumpModal
        open={Boolean(pendingExternalJump)}
        url={pendingExternalJump?.url || ''}
        label={pendingExternalJump?.label}
        onClose={() => setPendingExternalJump(null)}
        onJump={(useFirefox) => {
          const target = pendingExternalJump?.url;
          setPendingExternalJump(null);
          if (target) {
            openExternalUrlNative(target, useFirefox);
          }
        }}
      />

      <GuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onCheckUpdate={handleCheckUpdate}
        checkingUpdate={checkingUpdate}
        onOpenOnboarding={() => setOnboardingOpen(true)}
      />

      <OnboardingModal
        open={onboardingOpen}
        initialProfile={deviceProfile ?? undefined}
        initialChannels={enabledChannels}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />

      <ImportConfirmModal
        pending={pendingImport}
        importing={confirmImporting}
        error={confirmImportError}
        onConfirm={() => {
          if (pendingImport && (pendingImport.kind === 'add-repo' || pendingImport.kind === 'subscribe' || pendingImport.kind === 'import')) {
            requireDisclaimerThen(() => {
              void handleConfirmPendingImport();
            });
          } else {
            void handleConfirmPendingImport();
          }
        }}
        onCancel={() => {
          if (!confirmImporting) {
            setPendingImport(null);
            setConfirmImportError(null);
          }
        }}
      />
    </div>
  );
}

export default App;
