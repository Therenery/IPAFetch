import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, RefreshCw, X } from 'lucide-react';
import type { AltStoreApp, AppStoreApp } from './types/app';
import { getSheetBlockKey } from './lib/feed';
import {
  OFFICIAL_REPO_URL,
  OFFICIAL_SITE_URL,
  checkLatestAppRelease,
} from './lib/appVersion';
import {
  hasNativeSettingsBridge,
  openExternalUrlNative,
  openNativeSettings,
} from './lib/nativeBridge';
import { applyPwaUpdate, checkPwaUpdate, initPwaUpdater } from './lib/pwaUpdate';
import { markOnboardingCompleted } from './lib/storage';
import type { DeviceProfile, OpenSourceChannelId } from './lib/storage';
import { useAppSettings } from './hooks/useAppSettings';
import { useCatalogAndRepos } from './hooks/useCatalogAndRepos';
import { useImportAndDeepLink } from './hooks/useImportAndDeepLink';
import { useModalStack } from './hooks/useModalStack';
import { useSheetRefresh } from './hooks/useSheetRefresh';
import { useTrackerState } from './hooks/useTrackerState';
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

interface ToastState {
  msg: string;
  action?: { label: string; onClick: () => void };
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('tracker');
  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null);
  const [openPackSignal, setOpenPackSignal] = useState(0);
  const [searchModeSignal, setSearchModeSignal] = useState<{
    mode: 'local' | 'appStore';
    seq: number;
  }>({ mode: 'local', seq: 0 });
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [latestRelease, setLatestRelease] = useState<{ version: string; url: string } | null>(null);
  const [releaseDismissed, setReleaseDismissed] = useState(false);
  const [checkingAppRelease, setCheckingAppRelease] = useState(false);

  const [toastState, setToastState] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const closeOnboardingOnHydrateRef = useRef<() => void>(() => {});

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

  const dismissToast = useCallback(() => {
    setToastState(null);
  }, []);

  const closeSheet = useCallback(() => {
    setSheetItem(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    initPwaUpdater(() => {
      setUpdateAvailable(true);
      setUpdateDismissed(false);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void checkLatestAppRelease({ force: false }).then((result) => {
      if (cancelled || !result?.hasUpdate) return;
      setLatestRelease({ version: result.latestVersion, url: result.releaseUrl || OFFICIAL_SITE_URL });
      setReleaseDismissed(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const settings = useAppSettings({ showToast, dismissToast, closeSheet });

  const catalog = useCatalogAndRepos({
    showToast,
    onHydratedCustomRepos: () => closeOnboardingOnHydrateRef.current(),
  });

  const tracker = useTrackerState({
    apps: catalog.apps,
    appsRef: catalog.appsRef,
    setSheetItem,
    showToast,
  });

  const importer = useImportAndDeepLink({
    customRepos: catalog.customRepos,
    setCustomRepos: catalog.setCustomRepos,
    customReposRef: catalog.customReposRef,
    handleAddCustomRepo: catalog.handleAddCustomRepo,
    handleAddCustomRepos: catalog.handleAddCustomRepos,
    tracked: tracker.tracked,
    setTracked: tracker.setTracked,
    trackedAppStore: tracker.trackedAppStore,
    setTrackedAppStore: tracker.setTrackedAppStore,
    searchTemplates: settings.searchTemplates,
    setSearchTemplates: settings.setSearchTemplates,
    appTemplates: settings.appTemplates,
    setAppTemplates: settings.setAppTemplates,
    appTemplatesRef: settings.appTemplatesRef,
    externalTemplates: settings.externalTemplates,
    setExternalTemplates: settings.setExternalTemplates,
    telegramBots: settings.telegramBots,
    setTelegramBots: settings.setTelegramBots,
    telegramBotsRef: settings.telegramBotsRef,
    blockedFeedIds: settings.blockedFeedIds,
    setBlockedFeedIds: settings.setBlockedFeedIds,
    githubMirror: settings.githubMirror,
    setGithubMirror: settings.setGithubMirror,
    preferFirefox: settings.preferFirefox,
    setPreferFirefox: settings.setPreferFirefox,
    showToast,
  });

  const modals = useModalStack({
    activeTab,
    setActiveTab,
    sheetItem,
    setSheetItem,
    preferFirefox: settings.preferFirefox,
    importBackBridge: {
      hasPendingImport: Boolean(importer.pendingImport),
      confirmImporting: importer.confirmImporting,
      clearPendingImport: importer.clearPendingImport,
    },
  });

  closeOnboardingOnHydrateRef.current = () => modals.setOnboardingOpen(false);

  const handleRefreshSheetItem = useSheetRefresh({
    tracked: tracker.tracked,
    setTracked: tracker.setTracked,
    setApps: catalog.setApps,
    setPresetRepos: catalog.setPresetRepos,
    setCustomRepos: catalog.setCustomRepos,
    presetReposRef: catalog.presetReposRef,
    customReposRef: catalog.customReposRef,
    setSheetItem,
    showToast,
  });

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

  const handleCheckAppRelease = useCallback(async () => {
    if (checkingAppRelease) return;
    setCheckingAppRelease(true);
    try {
      const result = await checkLatestAppRelease({ force: true });
      if (!result) {
        showToast('暂未获取到版本信息，请稍后再试');
        return;
      }
      if (result.hasUpdate) {
        setLatestRelease({ version: result.latestVersion, url: result.releaseUrl || OFFICIAL_SITE_URL });
        setReleaseDismissed(false);
        showToast(`发现新版本 ${result.latestVersion}，可前往官网更新`);
      } else {
        setLatestRelease(null);
        showToast('当前已是最新版本');
      }
    } catch {
      showToast('检查更新失败，请稍后重试');
    } finally {
      setCheckingAppRelease(false);
    }
  }, [checkingAppRelease, showToast]);

  const handleSelectRepoApp = useCallback((app: AltStoreApp, repoName: string) => {
    setSheetItem({ kind: 'repoApp', app, repoName });
  }, []);

  const handleSelectAppStoreApp = useCallback((app: AppStoreApp) => {
    setSheetItem({ kind: 'appStore', app });
  }, []);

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
      settings.applyOnboardingProfile(profile, channels);
      markOnboardingCompleted();
      modals.setOnboardingOpen(false);
      showToast('环境偏好已保存');
    },
    [settings.applyOnboardingProfile, modals.setOnboardingOpen, showToast]
  );

  const handleSkipOnboarding = useCallback(() => {
    markOnboardingCompleted();
    modals.setOnboardingOpen(false);
  }, [modals.setOnboardingOpen]);

  const currentSheetBlockKey = (() => {
    if (!sheetItem || sheetItem.kind === 'appStore') return null;
    if (sheetItem.kind === 'catalog') {
      return getSheetBlockKey({ kind: 'catalog', repo: sheetItem.app.repo, name: sheetItem.app.name });
    }
    if (sheetItem.kind === 'tracked') {
      return getSheetBlockKey({ kind: 'tracked', repo: sheetItem.item.repo, name: sheetItem.item.name });
    }
    return getSheetBlockKey({
      kind: 'repoApp',
      bundleIdentifier: sheetItem.app.bundleIdentifier,
      name: sheetItem.app.name,
    });
  })();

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
          style={{ paddingTop: 'var(--safe-top)', paddingRight: 'var(--safe-right)' }}
          className="mx-auto w-full max-w-6xl pb-6 md:px-2"
        >
          {importer.clipboardCandidate && (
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
                  onClick={() => importer.handleRequestClipboardImport(importer.clipboardCandidate!)}
                  className="rounded-full bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  查看并导入
                </button>
                <button
                  type="button"
                  aria-label="忽略剪贴板提示"
                  onClick={() => importer.dismissClipboardCandidate(importer.clipboardCandidate!)}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-blue-600/80 transition hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'discover' && (
            <DiscoverTab
              apps={catalog.apps}
              discoveredApps={catalog.discoveredApps}
              presetRepos={catalog.presetRepos}
              customRepos={catalog.customRepos}
              generatedAt={catalog.generatedAt}
              refreshNonce={catalog.refreshNonce}
              loading={catalog.loading}
              refreshing={catalog.refreshingDiscover}
              error={catalog.error}
              onRetry={() => void catalog.fetchCatalog()}
              onRefresh={catalog.handleRefreshDiscover}
              onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
              onSelectRepoApp={handleSelectRepoApp}
              onSelectAppStoreApp={handleSelectAppStoreApp}
              onSelectTracked={tracker.handleSelectTracked}
              onOpenGuide={() => modals.setGuideOpen(true)}
              onOpenNetworkSettings={() => modals.setNetworkSettingsOpen(true)}
              onOpenAppStoreSearch={handleOpenAppStoreSearch}
              onOpenRepos={handleOpenReposTab}
              enabledChannels={settings.enabledChannels}
              onResetChannels={settings.handleResetChannels}
              blockedFeedIds={settings.blockedFeedIds}
              onUnblockFeedId={settings.handleUnblockFeedId}
              onClearBlockedFeedIds={settings.handleClearBlockedFeedIds}
              backHandlerRef={modals.discoverBackHandlerRef}
              onToast={showToast}
            />
          )}

          {activeTab === 'search' && (
            <SearchTab
              apps={catalog.apps}
              discoveredApps={catalog.discoveredApps}
              allRepos={catalog.allRepos}
              tracked={tracker.tracked}
              onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
              onSelectRepoApp={handleSelectRepoApp}
              onSelectAppStoreApp={handleSelectAppStoreApp}
              onSelectTracked={tracker.handleSelectTracked}
              onTrackRepo={tracker.handleAddTracked}
              trackedRepoNames={tracker.trackedRepoNames}
              onTrackAppStore={tracker.handleTrackAppStore}
              trackedAppStoreIds={tracker.trackedAppStoreIds}
              searchTemplates={settings.searchTemplates}
              onAddTemplate={settings.handleAddTemplate}
              onRemoveTemplate={settings.handleRemoveTemplate}
              onToast={showToast}
              modeSignal={searchModeSignal}
            />
          )}

          {activeTab === 'repos' && (
            <ReposTab
              presetRepos={catalog.presetRepos}
              customRepos={catalog.customRepos}
              loading={catalog.reposLoading}
              error={catalog.reposError}
              onRetryPreset={() => void catalog.fetchPresetRepos()}
              onAddCustomRepo={catalog.handleAddCustomRepo}
              onAddCustomRepos={catalog.handleAddCustomRepos}
              onRefreshCustomRepo={catalog.handleRefreshCustomRepo}
              onRefreshAllCustom={catalog.handleRefreshAllCustom}
              refreshing={catalog.refreshingRepos}
              onRemoveCustomRepo={catalog.handleRemoveCustomRepo}
              onSelectRepoApp={handleSelectRepoApp}
              onToast={showToast}
              appTemplates={settings.appTemplates}
              telegramBots={settings.telegramBots}
              onImportConfigPack={importer.handleImportConfigPack}
              openPackSignal={openPackSignal}
              onRequestConfirmImport={importer.openImportConfirm}
              onTrackGithubRepo={tracker.handleTrackGithubRepoSlug}
              requireDisclaimerThen={modals.requireDisclaimerThen}
              backHandlerRef={modals.reposBackHandlerRef}
            />
          )}

          {activeTab === 'tracker' && (
            <TrackerTab
              tracked={tracker.tracked}
              trackedAppStore={tracker.trackedAppStore}
              onRemoveAppStore={tracker.handleRemoveTrackedAppStore}
              onCheckAppStoreSingle={tracker.handleCheckAppStoreSingle}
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
              externalTemplates={settings.externalTemplates}
              onRequestExternalJump={modals.handleRequestExternalJump}
              onAdd={tracker.handleAddTracked}
              onRemove={tracker.handleRemoveTracked}
              onCheckUpdates={tracker.handleCheckUpdates}
              onCheckSingle={tracker.handleCheckSingleTracked}
              checking={tracker.checking}
              checkingRepoId={tracker.checkingRepoId}
              checkProgress={tracker.checkProgress}
              onSelectTracked={tracker.handleSelectTracked}
              onExportBackup={importer.handleExportBackup}
              onImportBackup={importer.handleImportBackup}
              onOpenGuide={() => modals.setGuideOpen(true)}
              onOpenNetworkSettings={() => modals.setNetworkSettingsOpen(true)}
              hasNativeSettings={hasNativeSettingsBridge()}
              onOpenNativeSettings={() => openNativeSettings()}
              onOpenDiscover={() => setActiveTab('discover')}
              onToast={showToast}
              backHandlerRef={modals.trackerBackHandlerRef}
            />
          )}

          <footer className="px-4 pt-2 pb-6 text-center text-[11px] text-slate-400/80 dark:text-zinc-500/80">
            <span>IPAFetch</span>
            <span className="mx-1.5">·</span>
            <a
              href={OFFICIAL_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrlNative(OFFICIAL_SITE_URL, settings.preferFirefox);
              }}
              className="transition hover:text-slate-600 dark:hover:text-zinc-300"
            >
              官网
            </a>
            <span className="mx-1.5">·</span>
            <a
              href={OFFICIAL_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrlNative(OFFICIAL_REPO_URL, settings.preferFirefox);
              }}
              className="transition hover:text-slate-600 dark:hover:text-zinc-300"
            >
              GitHub
            </a>
          </footer>
        </div>
      </main>

      {!(updateAvailable && !updateDismissed) && latestRelease && !releaseDismissed && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'calc(4.5rem + var(--safe-bottom))' }}
          className="fixed inset-x-0 z-40 px-3 md:inset-x-auto md:right-5 md:bottom-5 md:max-w-sm md:px-0"
        >
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2.5 rounded-2xl bg-slate-900/95 px-3.5 py-2.5 text-white shadow-lg ring-1 ring-white/10 backdrop-blur-md dark:bg-zinc-100/95 dark:text-zinc-900 dark:ring-zinc-900/10">
            <span className="truncate text-xs font-medium">
              发现新版本 {latestRelease.version}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => openExternalUrlNative(latestRelease.url || OFFICIAL_SITE_URL, settings.preferFirefox)}
                className="rounded-full bg-blue-500 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-400 active:scale-95 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                前往官网
              </button>
              <button
                type="button"
                onClick={() => setReleaseDismissed(true)}
                aria-label="关闭版本提示"
                className="flex h-6 w-6 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white active:scale-95 dark:text-zinc-500 dark:hover:bg-zinc-900/10 dark:hover:text-zinc-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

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
        onOpenGuide={() => modals.setGuideOpen(true)}
        hasNativeSettings={hasNativeSettingsBridge()}
        onOpenNativeSettings={() => openNativeSettings()}
      />

      <AppDetailSheet
        item={sheetItem}
        onClose={closeSheet}
        onToast={showToast}
        onTrackRepo={tracker.handleTrackFromSheet}
        isTracked={
          sheetItem?.kind === 'tracked'
            ? tracker.trackedRepoNames.has(sheetItem.item.repo.toLowerCase())
            : sheetItem?.kind === 'catalog'
              ? tracker.trackedRepoNames.has(sheetItem.app.repo.toLowerCase())
              : false
        }
        onTrackAppStore={tracker.handleTrackAppStore}
        isTrackedAppStore={
          sheetItem?.kind === 'appStore'
            ? tracker.trackedAppStoreIds.has(`${sheetItem.app.country}:${sheetItem.app.id}`)
            : false
        }
        trackedAppStoreEntry={
          sheetItem?.kind === 'appStore'
            ? tracker.trackedAppStore.find(
                (entry) => entry.id === `${sheetItem.app.country}:${sheetItem.app.id}`
              ) ?? null
            : null
        }
        onUpdateInstalledVersion={tracker.handleUpdateInstalledVersion}
        externalTemplates={settings.externalTemplates}
        onAddExternalTemplate={settings.handleAddExternalTemplate}
        onRemoveExternalTemplate={settings.handleRemoveExternalTemplate}
        requireDisclaimerThen={modals.requireDisclaimerThen}
        onRequestExternalJump={modals.handleRequestExternalJump}
        isBlocked={currentSheetBlockKey ? settings.blockedFeedIds.includes(currentSheetBlockKey) : false}
        onToggleBlock={
          currentSheetBlockKey && sheetItem && sheetItem.kind !== 'appStore'
            ? () => {
                const label =
                  sheetItem.kind === 'tracked' ? sheetItem.item.name : sheetItem.app.name;
                if (settings.blockedFeedIds.includes(currentSheetBlockKey)) {
                  settings.handleUnblockFeedId(currentSheetBlockKey);
                } else {
                  settings.handleBlockFeedId(currentSheetBlockKey, label);
                }
              }
            : undefined
        }
        appTemplates={settings.appTemplates}
        onAddAppTemplate={settings.handleAddAppTemplate}
        onRemoveAppTemplate={settings.handleRemoveAppTemplate}
        telegramBots={settings.telegramBots}
        activeTgBotId={settings.activeTgBotId}
        onSelectTgBot={settings.handleSelectTgBot}
        onAddTgBot={settings.handleAddTgBot}
        onUpdateTgBot={settings.handleUpdateTgBot}
        onRemoveTgBot={settings.handleRemoveTgBot}
        onIncrementTgBotCount={settings.handleIncrementTgBotCount}
        catalogApps={catalog.apps}
        discoveredApps={catalog.discoveredApps}
        presetRepos={catalog.presetRepos}
        customRepos={catalog.customRepos}
        onOpenConfigPack={handleOpenConfigPack}
        deviceProfile={settings.deviceProfile}
        githubMirror={settings.githubMirror}
        onRefreshItem={handleRefreshSheetItem}
      />

      <NetworkSettingsModal
        open={modals.networkSettingsOpen}
        onClose={() => modals.setNetworkSettingsOpen(false)}
        mirror={settings.githubMirror}
        onSaveMirror={settings.setGithubMirror}
        preferFirefox={settings.preferFirefox}
        onTogglePreferFirefox={settings.setPreferFirefox}
        externalTemplates={settings.externalTemplates}
        onAddExternalTemplate={settings.handleAddExternalTemplate}
        onRemoveExternalTemplate={settings.handleRemoveExternalTemplate}
        requireDisclaimerThen={modals.requireDisclaimerThen}
        latestRelease={latestRelease}
        checkingAppRelease={checkingAppRelease}
        onCheckAppRelease={() => void handleCheckAppRelease()}
        onToast={showToast}
      />

      <DisclaimerQuizModal
        open={modals.disclaimerOpen}
        onConfirm={modals.handleDisclaimerConfirm}
        onCancel={modals.handleDisclaimerCancel}
      />

      <ExternalJumpModal
        open={Boolean(modals.pendingExternalJump)}
        url={modals.pendingExternalJump?.url || ''}
        label={modals.pendingExternalJump?.label}
        onClose={() => modals.setPendingExternalJump(null)}
        onJump={(useFirefox) => {
          const target = modals.pendingExternalJump?.url;
          modals.setPendingExternalJump(null);
          if (target) {
            openExternalUrlNative(target, useFirefox);
          }
        }}
      />

      <GuideModal
        open={modals.guideOpen}
        onClose={() => modals.setGuideOpen(false)}
        onCheckUpdate={handleCheckUpdate}
        checkingUpdate={checkingUpdate}
        onOpenOnboarding={() => modals.setOnboardingOpen(true)}
      />

      <OnboardingModal
        open={modals.onboardingOpen}
        initialProfile={settings.deviceProfile ?? undefined}
        initialChannels={settings.enabledChannels}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />

      <ImportConfirmModal
        pending={importer.pendingImport}
        importing={importer.confirmImporting}
        error={importer.confirmImportError}
        onConfirm={() => {
          const pending = importer.pendingImport;
          if (
            pending &&
            (pending.kind === 'add-repo' ||
              pending.kind === 'subscribe' ||
              pending.kind === 'import')
          ) {
            modals.requireDisclaimerThen(() => {
              void importer.handleConfirmPendingImport();
            });
          } else {
            void importer.handleConfirmPendingImport();
          }
        }}
        onCancel={() => {
          if (!importer.confirmImporting) {
            importer.clearPendingImport();
          }
        }}
      />
    </div>
  );
}

export default App;
