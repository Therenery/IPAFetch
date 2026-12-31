import { useEffect, useMemo, useState } from 'react';
import type {
  AltStoreRepoEntry,
  AppEntry,
  AppStoreApp,
  ExternalAppTemplate,
  TelegramBotConfig,
  TrackedAppStoreItem,
  TrackedRepo,
} from '../types/app';
import { findCollisionMatches } from '../lib/collision';
import type { CollisionMatch } from '../lib/collision';
import { applyGitHubDownloadMirror } from '../lib/downloadMirror';
import type { GitHubMirrorConfig } from '../lib/downloadMirror';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import { lookupAppStoreApp } from '../lib/itunes';
import {
  isAndroidCompanion,
  isIOSNativeShell,
  subscribeNativeDownload,
  triggerAndroidApkInstall,
  triggerAndroidDownload,
  triggerAndroidPublicDownload,
} from '../lib/nativeBridge';
import type { DeviceProfile } from '../lib/storage';
import { DEFAULT_TELEGRAM_BOTS } from '../lib/templates';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import { AppStoreDetailContent } from './detail/AppStoreDetailContent';
import { GitHubDetailContent } from './detail/GitHubDetailContent';
import { RepoAppDetailContent } from './detail/RepoAppDetailContent';
import {
  NativeDownloadStatusBanner,
  SandboxWarningBanner,
  SheetPullIndicator,
  SheetTopBar,
  copyText,
  mergeAppStoreApp,
} from './detail/detailUtils';
import type { NativeDownloadState, SheetItem } from './detail/detailUtils';

export type { SheetItem };

interface AppDetailSheetProps {
  item: SheetItem | null;
  onClose: () => void;
  onToast: (msg: string) => void;
  onTrackRepo?: (repo: TrackedRepo) => void;
  isTracked?: boolean;
  isBlocked?: boolean;
  onToggleBlock?: () => void;
  appTemplates?: ExternalAppTemplate[];
  onAddAppTemplate?: (tpl: ExternalAppTemplate) => void;
  onRemoveAppTemplate?: (id: string) => void;
  telegramBots?: TelegramBotConfig[];
  activeTgBotId?: string;
  onSelectTgBot?: (id: string) => void;
  onAddTgBot?: (bot: Omit<TelegramBotConfig, 'dailyCount' | 'dailyCountDate'>) => void;
  onUpdateTgBot?: (bot: TelegramBotConfig) => void;
  onRemoveTgBot?: (id: string) => void;
  onIncrementTgBotCount?: (id: string) => void;
  catalogApps?: AppEntry[];
  discoveredApps?: AppEntry[];
  presetRepos?: AltStoreRepoEntry[];
  customRepos?: AltStoreRepoEntry[];
  onOpenConfigPack?: () => void;
  deviceProfile?: DeviceProfile | null;
  githubMirror?: GitHubMirrorConfig | null;
  onRefreshItem?: (item: SheetItem) => Promise<void>;
  onTrackAppStore?: (app: AppStoreApp) => void;
  isTrackedAppStore?: boolean;
  trackedAppStoreEntry?: TrackedAppStoreItem | null;
  onUpdateInstalledVersion?: (id: string, version: string) => void;
  externalTemplates?: ExternalJumpTemplate[];
  onAddExternalTemplate?: (tpl: ExternalJumpTemplate) => void;
  onRemoveExternalTemplate?: (id: string) => void;
  requireDisclaimerThen?: (action: () => void) => void;
  onRequestExternalJump?: (url: string, label?: string) => void;
}

const EMPTY_CATALOG_APPS: AppEntry[] = [];
const EMPTY_REPOS: AltStoreRepoEntry[] = [];

export function AppDetailSheet({
  item,
  onClose,
  onToast,
  onTrackRepo,
  isTracked = false,
  isBlocked = false,
  onToggleBlock,
  appTemplates = [],
  onAddAppTemplate,
  onRemoveAppTemplate,
  telegramBots = DEFAULT_TELEGRAM_BOTS,
  activeTgBotId,
  onSelectTgBot,
  onAddTgBot,
  onUpdateTgBot,
  onRemoveTgBot,
  onIncrementTgBotCount,
  catalogApps = EMPTY_CATALOG_APPS,
  discoveredApps = EMPTY_CATALOG_APPS,
  presetRepos = EMPTY_REPOS,
  customRepos = EMPTY_REPOS,
  onOpenConfigPack,
  deviceProfile = null,
  githubMirror = null,
  onRefreshItem,
  onTrackAppStore,
  isTrackedAppStore = false,
  trackedAppStoreEntry = null,
  onUpdateInstalledVersion,
  externalTemplates = [],
  onAddExternalTemplate,
  onRemoveExternalTemplate,
  requireDisclaimerThen,
  onRequestExternalJump,
}: AppDetailSheetProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedCollisionIdx, setSelectedCollisionIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copiedCollisionUrl, setCopiedCollisionUrl] = useState(false);
  const iosNativeShell = isIOSNativeShell();
  const [collisionQuickInstallOpen, setCollisionQuickInstallOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<'id' | 'bundleId' | null>(null);
  const [quickInstallOpen, setQuickInstallOpen] = useState(false);
  const [showBotManager, setShowBotManager] = useState(false);
  const [editingBotId, setEditingBotId] = useState<string | null>(null);
  const [botNameDraft, setBotNameDraft] = useState('');
  const [botUserDraft, setBotUserDraft] = useState('');
  const [botTplDraft, setBotTplDraft] = useState('{url}');
  const [botNoteDraft, setBotNoteDraft] = useState('');

  const [appStoreDetail, setAppStoreDetail] = useState<AppStoreApp | null>(null);
  const [enrichingAppStore, setEnrichingAppStore] = useState(false);
  const [showAddAppTemplate, setShowAddAppTemplate] = useState(false);
  const [appTplName, setAppTplName] = useState('');
  const [appTplUrl, setAppTplUrl] = useState('');
  const [appTplError, setAppTplError] = useState<string | null>(null);
  const [installedVerDraft, setInstalledVerDraft] = useState('');
  const [nativeDownloadState, setNativeDownloadState] = useState<NativeDownloadState | null>(null);

  const androidCompanion = isAndroidCompanion();
  const isIDroidMode = deviceProfile === 'idroid' || androidCompanion;
  const resolveDownloadUrl = (rawUrl: string): string =>
    applyGitHubDownloadMirror(rawUrl, githubMirror);

  useEffect(() => {
    return subscribeNativeDownload((event) => {
      setNativeDownloadState((prev) => {
        const targetUrl = event.url || prev?.url || '';
        if (!targetUrl) return prev;
        const sameUrl = prev?.url === targetUrl;
        const nextProgress =
          event.status === 'done'
            ? 100
            : typeof event.progress === 'number' && Number.isFinite(event.progress)
              ? Math.max(0, Math.min(100, Math.round(event.progress)))
              : sameUrl
                ? prev.progress
                : 0;
        return {
          url: targetUrl,
          status: event.status,
          progress: nextProgress,
          message: event.message,
          channel: event.channel || prev?.channel || 'handoff',
          savedPath: event.savedPath || prev?.savedPath,
        };
      });
    });
  }, []);

  const itemKey = item
    ? item.kind === 'catalog'
      ? `catalog:${item.app.id}`
      : item.kind === 'tracked'
        ? `tracked:${item.item.id}`
        : item.kind === 'repoApp'
          ? `repoApp:${item.repoName}:${item.app.bundleIdentifier}:${item.app.name}`
          : `appStore:${item.app.country}:${item.app.id}`
    : '';

  const pull = usePullToRefresh({
    onRefresh: async () => {
      if (!item || !onRefreshItem) return;
      await onRefreshItem(item);
    },
    disabled: !item || !onRefreshItem,
    thresholdPx: 52,
    maxPullPx: 76,
    damping: 0.52,
    getScrollTop: (target) => target.scrollTop,
  });

  useEffect(() => {
    setSelectedIndex(0);
    setSelectedCollisionIdx(0);
    setCopied(false);
    setCopiedCollisionUrl(false);
    setCollisionQuickInstallOpen(false);
    setCopiedField(null);
    setQuickInstallOpen(false);
    setShowBotManager(false);
    setEditingBotId(null);
    setBotNameDraft('');
    setBotUserDraft('');
    setBotTplDraft('{url}');
    setBotNoteDraft('');
    setAppStoreDetail(null);
    setEnrichingAppStore(false);
    setShowAddAppTemplate(false);
    setAppTplName('');
    setAppTplUrl('');
    setAppTplError(null);
    setInstalledVerDraft(trackedAppStoreEntry?.installedVersion || '');
    pull.reset();
    setNativeDownloadState(null);
  }, [itemKey, iosNativeShell]);

  useEffect(() => {
    setInstalledVerDraft(trackedAppStoreEntry?.installedVersion || '');
  }, [trackedAppStoreEntry?.installedVersion]);

  const collisionMatches: CollisionMatch[] = useMemo(() => {
    if (!item || item.kind !== 'appStore') return [];
    return findCollisionMatches(
      appStoreDetail ?? item.app,
      catalogApps,
      presetRepos,
      customRepos,
      discoveredApps
    );
  }, [item, appStoreDetail, catalogApps, presetRepos, customRepos, discoveredApps]);

  useEffect(() => {
    if (!item || item.kind !== 'appStore') return;
    const targetApp = item.app;
    const needsLookup =
      !targetApp.version ||
      !targetApp.description ||
      targetApp.fileSizeBytes <= 0 ||
      !targetApp.bundleId ||
      !targetApp.iconUrl;
    if (!needsLookup) return;

    let cancelled = false;
    setEnrichingAppStore(true);
    lookupAppStoreApp(targetApp.id, targetApp.country)
      .then((detail) => {
        if (cancelled || !detail) return;
        setAppStoreDetail(mergeAppStoreApp(targetApp, detail));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setEnrichingAppStore(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item, itemKey]);

  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [item, onClose]);

  if (!item) return null;

  const title =
    item.kind === 'repoApp'
      ? item.app.name
      : item.kind === 'catalog'
        ? item.app.name
        : item.kind === 'appStore'
          ? item.app.name
          : item.item.name;

  const triggerRefreshItem = () => {
    if (!item || !onRefreshItem || pull.isRefreshing) return;
    void pull.triggerRefresh();
  };

  const handleCopyUrl = async (url: string) => {
    const finalUrl = resolveDownloadUrl(url);
    if (!finalUrl) return;
    const success = await copyText(finalUrl);
    if (success) {
      setCopied(true);
      onToast('已复制下载直链');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      onToast('复制失败，请长按链接手动复制');
    }
  };

  const handleCopyMeta = async (field: 'id' | 'bundleId', value: string) => {
    if (!value) return;
    const success = await copyText(value);
    if (success) {
      setCopiedField(field);
      onToast(field === 'id' ? '已复制 App ID' : '已复制 Bundle ID');
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } else {
      onToast('复制失败，请手动复制');
    }
  };

  const handleAndroidDownload = (url: string, filename: string, asApk = false) => {
    const finalUrl = resolveDownloadUrl(url);
    if (!finalUrl) return;
    const safeFilename = filename.trim() || (asApk ? 'app.apk' : 'app.ipa');
    setNativeDownloadState({ url: finalUrl, status: 'progress', progress: 0, channel: 'handoff' });
    const started = asApk
      ? triggerAndroidApkInstall(finalUrl, safeFilename)
      : triggerAndroidDownload(finalUrl, safeFilename);
    if (!started) {
      setNativeDownloadState({
        url: finalUrl,
        status: 'error',
        progress: 0,
        message: '未检测到安卓伴侣壳下载接口',
        channel: 'handoff',
      });
    }
  };

  const handleAndroidPublicDownload = (url: string, filename: string) => {
    const finalUrl = resolveDownloadUrl(url);
    if (!finalUrl) return;
    const safeFilename = filename.trim() || 'app.ipa';
    setNativeDownloadState({ url: finalUrl, status: 'progress', progress: 0, channel: 'public' });
    const started = triggerAndroidPublicDownload(finalUrl, safeFilename);
    if (!started) {
      setNativeDownloadState({
        url: finalUrl,
        status: 'error',
        progress: 0,
        message: '当前安卓壳版本暂不支持保存至下载目录',
        channel: 'public',
      });
    }
  };

  const sharedRenderers = {
    renderSheetTopBar: (hideHandleOnDesktop = false) => (
      <SheetTopBar
        hideHandleOnDesktop={hideHandleOnDesktop}
        showBlockButton={Boolean(onToggleBlock && item.kind !== 'appStore' && !isTracked)}
        isBlocked={isBlocked}
        onToggleBlock={onToggleBlock}
        canRefresh={Boolean(onRefreshItem)}
        isRefreshing={pull.isRefreshing}
        onRefresh={triggerRefreshItem}
        onClose={onClose}
      />
    ),
    renderPullIndicator: () => (
      <SheetPullIndicator
        visible={Boolean(onRefreshItem)}
        isRefreshing={pull.isRefreshing}
        isPulling={pull.isPulling}
        pullDistance={pull.pullDistance}
        hasTriggeredThreshold={pull.hasTriggeredThreshold}
      />
    ),
    renderSandboxWarningBanner: (input: {
      name?: string;
      description?: string;
      tags?: string[];
      bundleId?: string;
      repo?: string;
      assets?: Array<{ name?: string; format?: string }>;
    }) => <SandboxWarningBanner enabled={isIDroidMode} input={input} />,
    renderNativeDownloadStatus: (
      activeUrl: string,
      filename: string,
      variant: 'emerald' | 'blue' = 'blue',
      asApk = false
    ) => (
      <NativeDownloadStatusBanner
        androidCompanion={androidCompanion}
        state={nativeDownloadState}
        resolvedActiveUrl={resolveDownloadUrl(activeUrl)}
        rawActiveUrl={activeUrl}
        filename={filename}
        variant={variant}
        asApk={asApk}
        onRetryHandoff={handleAndroidDownload}
        onRetryPublic={handleAndroidPublicDownload}
      />
    ),
  };

  if (item.kind === 'appStore') {
    return (
      <AppStoreDetailContent
        item={item}
        appStoreDetail={appStoreDetail}
        enrichingAppStore={enrichingAppStore}
        collisionMatches={collisionMatches}
        selectedCollisionIdx={selectedCollisionIdx}
        setSelectedCollisionIdx={setSelectedCollisionIdx}
        copiedCollisionUrl={copiedCollisionUrl}
        setCopiedCollisionUrl={setCopiedCollisionUrl}
        collisionQuickInstallOpen={collisionQuickInstallOpen}
        setCollisionQuickInstallOpen={setCollisionQuickInstallOpen}
        copiedField={copiedField}
        handleCopyMeta={handleCopyMeta}
        appTemplates={appTemplates}
        onAddAppTemplate={onAddAppTemplate}
        onRemoveAppTemplate={onRemoveAppTemplate}
        externalTemplates={externalTemplates}
        onAddExternalTemplate={onAddExternalTemplate}
        onRemoveExternalTemplate={onRemoveExternalTemplate}
        requireDisclaimerThen={requireDisclaimerThen}
        onRequestExternalJump={onRequestExternalJump}
        telegramBots={telegramBots}
        activeTgBotId={activeTgBotId}
        onSelectTgBot={onSelectTgBot}
        onAddTgBot={onAddTgBot}
        onUpdateTgBot={onUpdateTgBot}
        onRemoveTgBot={onRemoveTgBot}
        onIncrementTgBotCount={onIncrementTgBotCount}
        showBotManager={showBotManager}
        setShowBotManager={setShowBotManager}
        editingBotId={editingBotId}
        setEditingBotId={setEditingBotId}
        botNameDraft={botNameDraft}
        setBotNameDraft={setBotNameDraft}
        botUserDraft={botUserDraft}
        setBotUserDraft={setBotUserDraft}
        botTplDraft={botTplDraft}
        setBotTplDraft={setBotTplDraft}
        botNoteDraft={botNoteDraft}
        setBotNoteDraft={setBotNoteDraft}
        showAddAppTemplate={showAddAppTemplate}
        setShowAddAppTemplate={setShowAddAppTemplate}
        appTplName={appTplName}
        setAppTplName={setAppTplName}
        appTplUrl={appTplUrl}
        setAppTplUrl={setAppTplUrl}
        appTplError={appTplError}
        setAppTplError={setAppTplError}
        onOpenConfigPack={onOpenConfigPack}
        onTrackAppStore={onTrackAppStore}
        isTrackedAppStore={isTrackedAppStore}
        trackedAppStoreEntry={trackedAppStoreEntry}
        onUpdateInstalledVersion={onUpdateInstalledVersion}
        installedVerDraft={installedVerDraft}
        setInstalledVerDraft={setInstalledVerDraft}
        iosNativeShell={iosNativeShell}
        androidCompanion={androidCompanion}
        resolveDownloadUrl={resolveDownloadUrl}
        handleAndroidDownload={handleAndroidDownload}
        handleAndroidPublicDownload={handleAndroidPublicDownload}
        onToast={onToast}
        onClose={onClose}
        bindTouch={pull.bindTouch}
        {...sharedRenderers}
      />
    );
  }

  if (item.kind === 'repoApp') {
    return (
      <RepoAppDetailContent
        item={item}
        title={title}
        selectedIndex={selectedIndex}
        setSelectedIndex={setSelectedIndex}
        copied={copied}
        quickInstallOpen={quickInstallOpen}
        setQuickInstallOpen={setQuickInstallOpen}
        iosNativeShell={iosNativeShell}
        androidCompanion={androidCompanion}
        resolveDownloadUrl={resolveDownloadUrl}
        handleAndroidDownload={handleAndroidDownload}
        handleAndroidPublicDownload={handleAndroidPublicDownload}
        handleCopyUrl={handleCopyUrl}
        onClose={onClose}
        bindTouch={pull.bindTouch}
        {...sharedRenderers}
      />
    );
  }

  return (
    <GitHubDetailContent
      item={item}
      catalogApps={catalogApps}
      selectedIndex={selectedIndex}
      setSelectedIndex={setSelectedIndex}
      copied={copied}
      quickInstallOpen={quickInstallOpen}
      setQuickInstallOpen={setQuickInstallOpen}
      isTracked={isTracked}
      onTrackRepo={onTrackRepo}
      iosNativeShell={iosNativeShell}
      androidCompanion={androidCompanion}
      resolveDownloadUrl={resolveDownloadUrl}
      handleAndroidDownload={handleAndroidDownload}
      handleAndroidPublicDownload={handleAndroidPublicDownload}
      handleCopyUrl={handleCopyUrl}
      onClose={onClose}
      bindTouch={pull.bindTouch}
      {...sharedRenderers}
    />
  );
}
