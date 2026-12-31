import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FolderInput,
  History,
  Info,
  Layers,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AltStoreVersion,
  AppEntry,
  AppStoreApp,
  AssetFormat,
  ExternalAppTemplate,
  ReleaseAsset,
  TelegramBotConfig,
  TrackedAppStoreItem,
  TrackedRepo,
} from '../types/app';
import { findCollisionMatches } from '../lib/collision';
import type { CollisionMatch } from '../lib/collision';
import { formatBytes, formatRelativeTime, formatStars } from '../lib/format';
import { getQuickInstallLinks, resolveDownloadAction } from '../lib/idroidScheme';
import { lookupAppStoreApp } from '../lib/itunes';
import {
  getNativeShellVersion,
  isAndroidCompanion,
  isApkAsset,
  isIOSNativeShell,
  subscribeNativeDownload,
  triggerAndroidApkInstall,
  triggerAndroidDownload,
  triggerAndroidPublicDownload,
} from '../lib/nativeBridge';
import { getLocalDateKey, sanitizeTgBotUsername } from '../lib/storage';
import type { DeviceProfile } from '../lib/storage';
import { detectSandboxPrivilegeRisk } from '../lib/sandboxWarning';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import {
  DEFAULT_TELEGRAM_BOTS,
  renderAppTemplateUrl,
  renderBotPayload,
  validateTemplateInput,
} from '../lib/templates';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import { renderExternalTemplateUrl, validateExternalTemplate } from '../lib/externalTemplates';
import { resolveVersionActionUi } from '../lib/versionUi';
import { AppIcon } from './AppIcon';
import { CompatBadge } from './CompatBadge';
import { DrmBadge } from './DrmBadge';
import { MarkdownLite } from './MarkdownLite';
import { getDrmBadgeInfo } from '../lib/drmBadge';
import { applyGitHubDownloadMirror } from '../lib/downloadMirror';
import type { GitHubMirrorConfig } from '../lib/downloadMirror';

export type SheetItem =
  | { kind: 'catalog'; app: AppEntry }
  | { kind: 'tracked'; item: TrackedRepo }
  | { kind: 'repoApp'; app: AltStoreApp; repoName: string }
  | { kind: 'appStore'; app: AppStoreApp };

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

function fallbackCopyText(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function inferFormatFromUrl(url: string): AssetFormat {
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return cleanUrl.endsWith('.tipa') ? 'tipa' : 'ipa';
}

function buildRepoAppAsset(app: AltStoreApp, activeVersion: AltStoreVersion | null): ReleaseAsset | null {
  const downloadUrl = (activeVersion?.downloadURL || app.downloadURL || '').trim();
  if (!downloadUrl) {
    return null;
  }
  const format = inferFormatFromUrl(downloadUrl);
  const versionLabel = activeVersion?.version || app.version || 'latest';
  const size = activeVersion ? activeVersion.size : app.size;
  return {
    name: `${app.name}-${versionLabel}.${format}`,
    downloadUrl,
    size: Number.isFinite(size) && size > 0 ? size : 0,
    contentType: 'application/octet-stream',
    format,
  };
}

async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return fallbackCopyText(text);
    }
  }
  return fallbackCopyText(text);
}

function mergeAppStoreApp(base: AppStoreApp, detail: AppStoreApp): AppStoreApp {
  return {
    ...base,
    bundleId: base.bundleId || detail.bundleId,
    name: base.name || detail.name,
    developer: base.developer || detail.developer,
    iconUrl: detail.iconUrl || base.iconUrl,
    category: base.category || detail.category,
    version: base.version || detail.version,
    description: base.description || detail.description,
    fileSizeBytes: base.fileSizeBytes > 0 ? base.fileSizeBytes : detail.fileSizeBytes,
    storeUrl: base.storeUrl || detail.storeUrl,
    priceLabel: base.priceLabel || detail.priceLabel,
  };
}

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
  const [nativeDownloadState, setNativeDownloadState] = useState<{
    url: string;
    status: 'progress' | 'done' | 'error';
    progress: number;
    message?: string;
    channel?: 'handoff' | 'public';
    savedPath?: string;
  } | null>(null);

  const androidCompanion = isAndroidCompanion();
  const isIDroidMode = deviceProfile === 'idroid' || androidCompanion;
  const resolveDownloadUrl = (rawUrl: string): string =>
    applyGitHubDownloadMirror(rawUrl, githubMirror);

  const renderSandboxWarningBanner = (input: {
    name?: string;
    description?: string;
    tags?: string[];
    bundleId?: string;
    repo?: string;
    assets?: Array<{ name?: string; format?: string }>;
  }) => {
    if (!isIDroidMode) {
      return null;
    }
    const risk = detectSandboxPrivilegeRisk(input);
    if (!risk.risky || !risk.reason) {
      return null;
    }
    return (
      <div
        data-sandbox-warning="true"
        className="mb-2.5 flex items-start gap-2 rounded-xl border border-amber-300/90 bg-amber-50/90 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/12 dark:text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>{risk.reason}</span>
      </div>
    );
  };

  useEffect(() => {
    return subscribeNativeDownload((event) => {
      setNativeDownloadState((prev) => {
        const targetUrl = event.url || prev?.url || '';
        if (!targetUrl) {
          return prev;
        }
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
      if (!item || !onRefreshItem) {
        return;
      }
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
    if (!item || item.kind !== 'appStore') {
      return [];
    }
    const targetApp = appStoreDetail ?? item.app;
    return findCollisionMatches(
      targetApp,
      catalogApps,
      presetRepos,
      customRepos,
      discoveredApps
    );
  }, [item, appStoreDetail, catalogApps, presetRepos, customRepos, discoveredApps]);

  useEffect(() => {
    if (!item || item.kind !== 'appStore') {
      return;
    }
    const targetApp = item.app;
    const needsLookup =
      !targetApp.version ||
      !targetApp.description ||
      targetApp.fileSizeBytes <= 0 ||
      !targetApp.bundleId ||
      !targetApp.iconUrl;

    if (!needsLookup) {
      return;
    }

    let cancelled = false;
    setEnrichingAppStore(true);

    lookupAppStoreApp(targetApp.id, targetApp.country)
      .then((detail) => {
        if (cancelled || !detail) return;
        setAppStoreDetail(mergeAppStoreApp(targetApp, detail));
      })
      .catch(() => {
        // 查询失败时保留现有基础元数据
      })
      .finally(() => {
        if (!cancelled) {
          setEnrichingAppStore(false);
        }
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
      if (event.key === 'Escape') {
        onClose();
      }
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

  const renderPullIndicator = () => {
    if (!onRefreshItem) return null;
    const h = pull.isRefreshing ? 36 : pull.pullDistance;
    const label = pull.isRefreshing
      ? '正在获取最新版本...'
      : pull.hasTriggeredThreshold
        ? '释放立即检查'
        : '下拉检查新版';
    return (
      <div
        aria-live="polite"
        data-sheet-pull-indicator="true"
        data-pull-state={pull.isRefreshing ? 'refreshing' : pull.isPulling ? 'pulling' : 'idle'}
        style={{ height: `${h}px` }}
        className={`flex items-center justify-center overflow-hidden text-xs font-medium text-slate-500 dark:text-zinc-400 ${
          pull.isPulling ? '' : 'transition-[height] duration-200 ease-out'
        }`}
      >
        {(pull.isRefreshing || pull.pullDistance > 8) && (
          <span className="inline-flex items-center gap-1.5">
            {pull.isRefreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 dark:text-blue-400" />
            ) : (
              <ArrowDown
                className={`h-3.5 w-3.5 text-blue-500 transition-transform duration-150 dark:text-blue-400 ${
                  pull.hasTriggeredThreshold ? 'rotate-180' : ''
                }`}
              />
            )}
            <span>{label}</span>
          </span>
        )}
      </div>
    );
  };

  const renderSheetTopBar = (hideHandleOnDesktop = false) => (
    <div className="relative flex shrink-0 items-center justify-end bg-white px-4 pt-3 pb-1.5 dark:bg-zinc-900">
      <span
        className={`pointer-events-none absolute left-1/2 top-2.5 h-1.5 w-10 -translate-x-1/2 rounded-full bg-slate-300 dark:bg-zinc-700 ${hideHandleOnDesktop ? 'md:hidden' : ''}`}
      />
      <div className="flex items-center gap-1.5">
      {onToggleBlock && item && item.kind !== 'appStore' && !isTracked && (
        <button
          type="button"
          onClick={onToggleBlock}
          aria-label={isBlocked ? '取消屏蔽' : '不再推荐'}
          title={isBlocked ? '取消屏蔽' : '不再在发现页推荐'}
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition active:scale-95 ${
            isBlocked
              ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:bg-amber-400/20 dark:text-amber-300'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-zinc-100'
          }`}
        >
          {isBlocked ? (
            <>
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span>取消屏蔽</span>
            </>
          ) : (
            <>
              <EyeOff className="h-3 w-3 shrink-0" />
              <span>不再推荐</span>
            </>
          )}
        </button>
      )}
      {onRefreshItem && (
        <button
          type="button"
          onClick={triggerRefreshItem}
          disabled={pull.isRefreshing}
          aria-label="刷新新版"
          title="检查新版"
          data-sheet-refresh="true"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 active:scale-95 disabled:opacity-65 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-blue-500 dark:text-blue-400 ${
              pull.isRefreshing ? 'animate-spin' : ''
            }`}
          />
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭详情"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 active:scale-95 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
      >
        <X className="h-4 w-4" />
      </button>
      </div>
    </div>
  );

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
    setNativeDownloadState({
      url: finalUrl,
      status: 'progress',
      progress: 0,
      channel: 'handoff',
    });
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
    setNativeDownloadState({
      url: finalUrl,
      status: 'progress',
      progress: 0,
      channel: 'public',
    });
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

  const renderNativeDownloadStatus = (
    activeUrl: string,
    filename: string,
    variant: 'emerald' | 'blue' = 'blue',
    asApk = false
  ) => {
    const resolvedActiveUrl = resolveDownloadUrl(activeUrl);
    if (!androidCompanion || !nativeDownloadState || nativeDownloadState.url !== resolvedActiveUrl) {
      return null;
    }

    if (nativeDownloadState.status === 'progress') {
      const boxClass =
        variant === 'emerald'
          ? 'border-emerald-200/80 bg-white/85 text-emerald-900 dark:border-emerald-800/60 dark:bg-zinc-900/60 dark:text-emerald-200'
          : 'border-blue-200/80 bg-blue-50/70 text-blue-900 dark:border-blue-500/25 dark:bg-blue-500/10 dark:text-blue-200';
      const trackClass =
        variant === 'emerald'
          ? 'bg-emerald-200/70 dark:bg-emerald-950/80'
          : 'bg-blue-200/70 dark:bg-blue-950/80';
      const barClass =
        variant === 'emerald'
          ? 'bg-emerald-600 dark:bg-emerald-400'
          : 'bg-blue-600 dark:bg-blue-400';

      return (
        <div className={`mt-2.5 rounded-xl border px-3 py-2.5 ${boxClass}`}>
          <div className="flex items-center justify-between gap-2 text-xs font-medium">
            <span>正在下载 {nativeDownloadState.progress}%</span>
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin opacity-80" />
          </div>
          <div className={`mt-2 h-2 w-full overflow-hidden rounded-full ${trackClass}`}>
            <div
              className={`h-full rounded-full transition-all duration-200 ${barClass}`}
              style={{ width: `${nativeDownloadState.progress}%` }}
            />
          </div>
        </div>
      );
    }

    if (nativeDownloadState.status === 'done') {
      const doneText =
        nativeDownloadState.channel === 'public'
          ? nativeDownloadState.savedPath
            ? `已保存至 ${nativeDownloadState.savedPath}`
            : nativeDownloadState.message || '已保存至系统下载目录'
          : asApk
            ? '下载完成，正在拉起系统安装器'
            : '下载完成，正在交给 iDroid 安装';
      return (
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/90 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="break-all">{doneText}</span>
        </div>
      );
    }

    return (
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-red-200/80 bg-red-50/90 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
        <div className="flex min-w-0 items-center gap-1.5">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="break-words">{nativeDownloadState.message || '下载失败，请稍后重试'}</span>
        </div>
        <button
          type="button"
          onClick={() =>
            nativeDownloadState.channel === 'public'
              ? handleAndroidPublicDownload(activeUrl, filename)
              : handleAndroidDownload(activeUrl, filename, asApk)
          }
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200 transition hover:bg-red-100/70 active:scale-95 dark:bg-zinc-900 dark:text-red-300 dark:ring-red-800/70 dark:hover:bg-zinc-800"
        >
          <RotateCcw className="h-3 w-3" />
          <span>重试下载</span>
        </button>
      </div>
    );
  };

  if (item.kind === 'appStore') {
    const app = appStoreDetail ?? item.app;
    const countryLabel = app.country.toUpperCase();
    const templateCtx = {
      id: app.id,
      bundleId: app.bundleId,
      name: app.name,
      country: app.country,
    };

    const safeCollisionIdx =
      selectedCollisionIdx < collisionMatches.length ? selectedCollisionIdx : 0;
    const activeMatch =
      collisionMatches.length > 0 ? collisionMatches[safeCollisionIdx] : null;
    const activeMatchAsset: ReleaseAsset | null = activeMatch
      ? {
          name: activeMatch.assetName,
          downloadUrl: resolveDownloadUrl(activeMatch.downloadUrl),
          size: activeMatch.size,
          contentType: 'application/octet-stream',
          format: activeMatch.format,
        }
      : null;
    const activeMatchAction = activeMatchAsset
      ? resolveDownloadAction(activeMatchAsset)
      : null;

    const renderedTemplates = appTemplates
      .map((tpl) => {
        const href = renderAppTemplateUrl(tpl.urlTemplate, templateCtx);
        return href ? { tpl, href } : null;
      })
      .filter((entry): entry is { tpl: ExternalAppTemplate; href: string } => entry !== null);
    const primaryTemplate = renderedTemplates.length > 0 ? renderedTemplates[0] : null;
    const secondaryTemplates = renderedTemplates.slice(1);

    const handleCopyCollisionUrl = async (url: string) => {
      const finalUrl = resolveDownloadUrl(url);
      if (!finalUrl) return;
      const success = await copyText(finalUrl);
      if (success) {
        setCopiedCollisionUrl(true);
        onToast('已复制下载直链');
        window.setTimeout(() => setCopiedCollisionUrl(false), 1800);
      } else {
        onToast('复制失败，请长按链接手动复制');
      }
    };

    const todayKey = getLocalDateKey();
    const safeBots = telegramBots.length > 0 ? telegramBots : DEFAULT_TELEGRAM_BOTS;
    const activeBot =
      safeBots.find((b) => b.id === activeTgBotId) ?? safeBots[0];

    const getBotTodayCount = (bot: TelegramBotConfig) =>
      bot.dailyCountDate === todayKey ? bot.dailyCount : 0;

    const handleLaunchTgBot = async (bot: TelegramBotConfig) => {
      const storeUrl =
        app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`;
      const payload = renderBotPayload(bot.payloadTemplate, {
        url: storeUrl,
        id: app.id,
        bundleId: app.bundleId,
        name: app.name,
      });
      await copyText(payload);
      onIncrementTgBotCount?.(bot.id);
      onToast(`已复制查询指令，正在打开 @${bot.username}`);
      const tgUrl = `https://t.me/${bot.username}`;
      if (
        iosNativeShell &&
        typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
      ) {
        window.webkit.messageHandlers.ipafetch.postMessage({
          action: 'openURL',
          url: tgUrl,
        });
      } else {
        window.open(tgUrl, '_blank', 'noopener,noreferrer');
      }
    };

    const startEditBot = (bot: TelegramBotConfig) => {
      setEditingBotId(bot.id);
      setBotNameDraft(bot.name);
      setBotUserDraft(bot.username);
      setBotTplDraft(bot.payloadTemplate || '{url}');
      setBotNoteDraft(bot.note || '');
      setShowBotManager(true);
    };

    const resetBotForm = () => {
      setEditingBotId(null);
      setBotNameDraft('');
      setBotUserDraft('');
      setBotTplDraft('{url}');
      setBotNoteDraft('');
    };

    const handleSaveBotForm = (event: React.FormEvent) => {
      event.preventDefault();
      const rawUser = botUserDraft
        .trim()
        .replace(/^@+/, '')
        .replace(/^https?:\/\/t\.me\//i, '')
        .split(/[/?#]/)[0]
        .trim();
      if (!/^[a-zA-Z0-9_]{3,64}$/.test(rawUser)) {
        onToast('请输入有效的机器人用户名');
        return;
      }
      const cleanName = botNameDraft.trim() || rawUser;
      const cleanTpl = botTplDraft.trim() || '{url}';
      const cleanNote = botNoteDraft.trim() || undefined;
      if (editingBotId) {
        const target = safeBots.find((b) => b.id === editingBotId);
        if (target) {
          onUpdateTgBot?.({
            ...target,
            name: cleanName,
            username: sanitizeTgBotUsername(rawUser),
            payloadTemplate: cleanTpl,
            note: cleanNote,
          });
        }
      } else {
        onAddTgBot?.({
          id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          username: sanitizeTgBotUsername(rawUser),
          payloadTemplate: cleanTpl,
          note: cleanNote,
        });
      }
      resetBotForm();
    };

    const handleSubmitAppTemplate = (event: React.FormEvent) => {
      event.preventDefault();
      if (onAddExternalTemplate) {
        const validation = validateExternalTemplate(appTplName, appTplUrl);
        if (!validation.valid) {
          setAppTplError(validation.error || '模板格式无效');
          return;
        }
        setAppTplError(null);
        const doAdd = () => {
          onAddExternalTemplate({
            id: `ext-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: appTplName.trim(),
            urlTemplate: appTplUrl.trim(),
          });
          setAppTplName('');
          setAppTplUrl('');
          setShowAddAppTemplate(false);
        };
        if (requireDisclaimerThen) {
          requireDisclaimerThen(doAdd);
        } else {
          doAdd();
        }
        return;
      }

      const validation = validateTemplateInput(appTplName, appTplUrl);
      if (!validation.valid) {
        setAppTplError(validation.error || '模板格式无效');
        return;
      }
      setAppTplError(null);
      if (onAddAppTemplate) {
        const doAdd = () => {
          onAddAppTemplate({
            id: `app-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: appTplName.trim(),
            urlTemplate: appTplUrl.trim(),
            isPreset: false,
          });
          setAppTplName('');
          setAppTplUrl('');
          setShowAddAppTemplate(false);
        };
        if (requireDisclaimerThen) {
          requireDisclaimerThen(doAdd);
        } else {
          doAdd();
        }
      }
    };

    const renderedExternalTemplates = externalTemplates
      .map((tpl) => {
        const href = renderExternalTemplateUrl(tpl.urlTemplate, {
          trackId: app.id,
          bundleId: app.bundleId,
          name: app.name,
          country: app.country,
        });
        return href ? { tpl, href } : null;
      })
      .filter((entry): entry is { tpl: ExternalJumpTemplate; href: string } => entry !== null);

    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`${app.name} 详情`}
      >
        <div
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div
          data-detail-modal="true"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-zinc-900 dark:ring-white/10 md:max-h-[85dvh] md:w-[92%] md:max-w-2xl md:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {renderSheetTopBar(true)}

          <div
            data-sheet-scroll="true"
            className="flex-1 overflow-y-auto px-5 pb-6 pt-2"
            {...pull.bindTouch}
          >
            {renderPullIndicator()}
            <div className="mb-3 flex flex-wrap items-center gap-2 pr-20">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25">
                App Store 官方目录 · 仅元数据
              </span>
              <DrmBadge kind="official-encrypted" />
              {enrichingAppStore && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>正在补全详情</span>
                </span>
              )}
            </div>

            <div className="flex items-start gap-4 pr-6">
              <AppIcon src={app.iconUrl} name={app.name} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                  {app.name}
                </h2>
                <p className="mt-0.5 break-words text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {app.developer || '未知开发者'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {countryLabel}
                  </span>
                  {app.category && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {app.category}
                    </span>
                  )}
                  {app.priceLabel && (
                    <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                      {app.priceLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {activeMatch && activeMatchAction && (
              <div className="mt-4 rounded-2xl border-2 border-emerald-500/80 bg-emerald-50/75 p-3.5 shadow-sm dark:border-emerald-400/70 dark:bg-emerald-950/35">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-emerald-900 dark:text-emerald-100">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate">已匹配到可用 IPA 安装包</span>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200">
                    {activeMatch.matchType === 'bundleId' ? 'Bundle ID 匹配' : '名称匹配'}
                  </span>
                </div>

                {collisionMatches.length > 1 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {collisionMatches.map((match, idx) => {
                      const isActive = idx === safeCollisionIdx;
                      return (
                        <button
                          key={match.id}
                          type="button"
                          onClick={() => {
                            setSelectedCollisionIdx(idx);
                            setCopiedCollisionUrl(false);
                          }}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                            isActive
                              ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-zinc-950'
                              : 'bg-white/90 text-emerald-900 ring-1 ring-emerald-300/80 hover:bg-emerald-100/80 dark:bg-zinc-900/80 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <span className="truncate">
                            {match.sourceName} · {match.version}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                              isActive
                                ? 'bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950'
                                : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                            }`}
                          >
                            {match.matchType === 'bundleId' ? 'Bundle ID 匹配' : '名称匹配'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-emerald-900/85 dark:text-emerald-100/85">
                  <span className="font-semibold">{activeMatch.sourceName}</span>
                  <span>版本 {activeMatch.version}</span>
                  <span>大小 {formatBytes(activeMatch.size)}</span>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  {androidCompanion ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleAndroidDownload(activeMatch.downloadUrl, activeMatch.assetName)
                      }
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-4 w-4" />
                      <span>下载并交给 iDroid 安装</span>
                    </button>
                  ) : (
                    <a
                      href={activeMatchAction.url}
                      target={activeMatchAction.mode === 'direct' ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-4 w-4" />
                      <span>直接下载 IPA</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyCollisionUrl(activeMatch.downloadUrl)}
                    className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300/80 transition hover:bg-emerald-100/70 active:scale-95 dark:bg-zinc-900 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800"
                  >
                    {copiedCollisionUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>复制直链</span>
                      </>
                    )}
                  </button>
                </div>

                {renderNativeDownloadStatus(
                  activeMatch.downloadUrl,
                  activeMatch.assetName,
                  'emerald'
                )}
                {androidCompanion && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidPublicDownload(activeMatch.downloadUrl, activeMatch.assetName)
                    }
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/90 px-3 py-2 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300/80 transition hover:bg-emerald-100/70 active:scale-[0.98] dark:bg-zinc-900/70 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>保存至下载目录</span>
                  </button>
                )}

                <div className="mt-2.5 rounded-xl border border-emerald-200/80 bg-white/75 dark:border-emerald-800/60 dark:bg-zinc-900/50">
                  <button
                    type="button"
                    onClick={() => setCollisionQuickInstallOpen((prev) => !prev)}
                    aria-expanded={collisionQuickInstallOpen}
                    className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:text-emerald-950 dark:text-emerald-200 dark:hover:text-emerald-100"
                  >
                    <span>快捷唤起安装</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-emerald-600/80 transition-transform dark:text-emerald-400 ${
                        collisionQuickInstallOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {collisionQuickInstallOpen && (
                    <div className="border-t border-emerald-200/70 px-3 pb-2.5 pt-2 dark:border-emerald-800/50">
                      <div className="grid grid-cols-3 gap-2">
                        {getQuickInstallLinks(activeMatch.downloadUrl).map((link) => (
                          <a
                            key={link.id}
                            href={link.url}
                            className="flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-center ring-1 ring-emerald-200/90 transition hover:bg-emerald-50 active:scale-[0.98] dark:bg-zinc-900 dark:ring-emerald-800/70 dark:hover:bg-zinc-800"
                          >
                            <span className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100">
                              {link.label}
                            </span>
                            <span className="mt-0.5 text-[10px] text-slate-400 dark:text-zinc-500">
                              {link.hint}
                            </span>
                          </a>
                        ))}
                      </div>
                      {iosNativeShell && (
                        <p className="mt-2 text-[11px] leading-relaxed text-emerald-800/85 dark:text-emerald-200/85">
                          iDroid 容器内下载后将自动唤起 iOS 分享面板，配合官方 iDroid Assistant 可直接分享安装（若未显示可先「保存到“文件”」再从文件分享至 iDroid）；安卓桌面端支持伴侣 APK 一键直传。
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Tag className="h-3 w-3" />
                  版本
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {app.version || (enrichingAppStore ? '读取中' : '未知')}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
                <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  地区
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {countryLabel}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Package className="h-3 w-3" />
                  体积
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {app.fileSizeBytes > 0
                    ? formatBytes(app.fileSizeBytes)
                    : enrichingAppStore
                      ? '读取中'
                      : '未知'}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                    App ID
                  </div>
                  <div className="truncate font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    {app.id}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyMeta('id', app.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-100 active:scale-95 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copiedField === 'id' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制</span>
                    </>
                  )}
                </button>
              </div>

              <div className="h-px bg-slate-200/80 dark:bg-zinc-700/70" />

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                    Bundle ID
                  </div>
                  <div className="break-all font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    {app.bundleId || (enrichingAppStore ? '读取中' : '暂无信息')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!app.bundleId}
                  onClick={() => void handleCopyMeta('bundleId', app.bundleId)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copiedField === 'bundleId' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制</span>
                    </>
                  )}
                </button>
              </div>
            </div>

              {onTrackAppStore && (
                <button
                  type="button"
                  data-detail-track-appstore="true"
                  onClick={() => onTrackAppStore(app)}
                  className={`mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
                    isTrackedAppStore
                      ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-400/20 dark:text-emerald-300'
                      : 'bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500'
                  }`}
                >
                  {isTrackedAppStore ? (
                    <>
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      <span>已加入官方追踪</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>加入追踪</span>
                    </>
                  )}
                </button>
              )}

              {isTrackedAppStore && trackedAppStoreEntry && onUpdateInstalledVersion && (
                <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2 ring-1 ring-slate-200/80 dark:bg-zinc-800/60 dark:ring-zinc-700">
                  <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    本地已装版本
                  </span>
                  <input
                    type="text"
                    value={installedVerDraft}
                    onChange={(e) => setInstalledVerDraft(e.target.value)}
                    placeholder="如 1.2.3"
                    data-installed-version-input="true"
                    className="min-w-0 flex-1 rounded-lg border-0 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-700"
                  />
                  <button
                    type="button"
                    data-installed-version-save="true"
                    onClick={() => {
                      onUpdateInstalledVersion(trackedAppStoreEntry.id, installedVerDraft.trim());
                      onToast('已更新本地已装版本');
                    }}
                    className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-900 active:scale-95 dark:bg-zinc-200 dark:text-zinc-900"
                  >
                    保存
                  </button>
                </div>
              )}

            <div
              data-drm-banner="official-encrypted"
              className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-xs leading-relaxed ${getDrmBadgeInfo('official-encrypted').bannerClassName}`}
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <p>{getDrmBadgeInfo('official-encrypted').detail}</p>
            </div>

            {app.description && (
              <div className="mt-4">
                <h3 className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  应用简介
                </h3>
                <div className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-600 dark:bg-zinc-800/60 dark:text-zinc-300">
                  {app.description}
                </div>
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/35">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                  第三方外部获取参考 · 非内置源
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    if (showBotManager) {
                      resetBotForm();
                    }
                    setShowBotManager((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  <Pencil className="h-3 w-3" />
                  <span>{showBotManager ? '收起管理' : '管理机器人池'}</span>
                </button>
              </div>

              <div className="mb-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => void handleLaunchTgBot(activeBot)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Send className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                    <span className="truncate">
                      {activeBot.name} · @{activeBot.username}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                    今日已用 {getBotTodayCount(activeBot)} 次
                  </span>
                </button>
                {activeBot.note && (
                  <p className="text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                    {activeBot.note}。点击自动复制指令并跳转 Telegram。
                  </p>
                )}

                {showBotManager && (
                  <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white/80 p-2.5 dark:border-zinc-700/70 dark:bg-zinc-900/60">
                    <div className="space-y-1.5">
                      {safeBots.map((bot) => {
                        const isActive = bot.id === activeBot.id;
                        return (
                          <div
                            key={bot.id}
                            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] ${
                              isActive
                                ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-200 dark:ring-blue-500/30'
                                : 'bg-slate-50 text-slate-700 dark:bg-zinc-800/80 dark:text-zinc-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectTgBot?.(bot.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold">{bot.name}</span>
                                <span className="truncate font-mono text-[10px] opacity-70">
                                  @{bot.username}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] opacity-75">
                                今日已用 {getBotTodayCount(bot)} 次
                                {bot.note ? ` · ${bot.note}` : ''}
                              </div>
                            </button>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleLaunchTgBot(bot)}
                                aria-label={`使用 ${bot.name}`}
                                className="rounded-md bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700"
                              >
                                调用
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditBot(bot)}
                                aria-label={`编辑 ${bot.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              {safeBots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveTgBot?.(bot.id)}
                                  aria-label={`删除 ${bot.name}`}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <form onSubmit={handleSaveBotForm} className="space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-zinc-700/70">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                        {editingBotId ? '编辑机器人' : '添加备用机器人'}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={botNameDraft}
                          onChange={(e) => setBotNameDraft(e.target.value)}
                          placeholder="显示名称"
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                        <input
                          type="text"
                          value={botUserDraft}
                          onChange={(e) => setBotUserDraft(e.target.value)}
                          placeholder="用户名，不含 @"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={botTplDraft}
                          onChange={(e) => setBotTplDraft(e.target.value)}
                          placeholder="指令模板，默认 {url}"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                        <input
                          type="text"
                          value={botNoteDraft}
                          onChange={(e) => setBotNoteDraft(e.target.value)}
                          placeholder="备注，如限额说明"
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        {editingBotId && (
                          <button
                            type="button"
                            onClick={resetBotForm}
                            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                          >
                            取消
                          </button>
                        )}
                        <button
                          type="submit"
                          className="rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-900 active:scale-95 dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-white"
                        >
                          {editingBotId ? '保存修改' : '添加机器人'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>

              {collisionMatches.length === 0 && (
                <button
                  type="button"
                  onClick={() => onOpenConfigPack?.()}
                  className="mb-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-white active:scale-[0.99] dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <FolderInput className="h-3.5 w-3.5 shrink-0" />
                  <span>导入社区配置包以解锁更多直下源</span>
                </button>
              )}

              {renderedExternalTemplates.length > 0 && (
                <div className="mb-2.5 space-y-2">
                  {renderedExternalTemplates.map(({ tpl, href }) => (
                    <div key={tpl.id} className="flex items-stretch gap-1.5">
                      <button
                        type="button"
                        data-external-template-jump={tpl.id}
                        onClick={() => {
                          if (onRequestExternalJump) {
                            onRequestExternalJump(href, tpl.name);
                          } else {
                            window.open(href, '_blank', 'noopener,noreferrer');
                          }
                        }}
                        className="flex w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate">{tpl.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      </button>
                      {onRemoveExternalTemplate && (
                        <button
                          type="button"
                          onClick={() => onRemoveExternalTemplate(tpl.id)}
                          aria-label={`删除模板 ${tpl.name}`}
                          className="flex w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 transition hover:bg-red-50 hover:text-red-500 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {renderedTemplates.length === 0 && renderedExternalTemplates.length === 0 ? (
                <p className="rounded-xl bg-slate-100/70 px-3.5 py-2.5 text-xs text-slate-400 dark:bg-zinc-900/60 dark:text-zinc-500">
                  暂无自定义外部跳转模板，可在下方新增 https:// 占位符模板。
                </p>
              ) : (
                <div className="space-y-2">
                  {primaryTemplate && (
                    <div className="flex items-stretch gap-1.5">
                      <a
                        href={primaryTemplate.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate">{primaryTemplate.tpl.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      </a>
                      {!primaryTemplate.tpl.isPreset && Boolean(onRemoveAppTemplate) && (
                        <button
                          type="button"
                          onClick={() => onRemoveAppTemplate?.(primaryTemplate.tpl.id)}
                          aria-label={`删除模板 ${primaryTemplate.tpl.name}`}
                          className="flex w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 transition hover:bg-red-50 hover:text-red-500 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}

                  {secondaryTemplates.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {secondaryTemplates.map(({ tpl, href }) => {
                        const canDelete = !tpl.isPreset && Boolean(onRemoveAppTemplate);
                        return (
                          <div
                            key={tpl.id}
                            className="inline-flex max-w-full items-center overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80 dark:bg-zinc-800 dark:ring-zinc-700/80"
                          >
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex min-w-0 items-center gap-1.5 py-1.5 pl-3 text-xs font-medium text-slate-700 transition hover:text-blue-600 dark:text-zinc-200 dark:hover:text-blue-400 ${
                                canDelete ? 'pr-2' : 'pr-3'
                              }`}
                            >
                              <span className="truncate">{tpl.name}</span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                            </a>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => onRemoveAppTemplate?.(tpl.id)}
                                aria-label={`删除模板 ${tpl.name}`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-slate-200/80 text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:border-zinc-700 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                以上为第三方公开站点快捷跳转，IPAFetch 不托管任何商业安装包；在目标站获取未加密 .ipa 后即可导入 iDroid、PlayCover 或巨魔安装。
              </p>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddAppTemplate((prev) => !prev);
                    setAppTplError(null);
                  }}
                  aria-expanded={showAddAppTemplate}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {showAddAppTemplate ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      <span>收起模板表单</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      <span>添加自定义外部模板</span>
                    </>
                  )}
                </button>

                {showAddAppTemplate && (
                  <form
                    onSubmit={handleSubmitAppTemplate}
                    className="mt-2.5 space-y-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/70"
                  >
                    <input
                      type="text"
                      value={appTplName}
                      onChange={(e) => {
                        setAppTplName(e.target.value);
                        if (appTplError) setAppTplError(null);
                      }}
                      placeholder="自定义查询站"
                      className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
                    />
                    <input
                      type="url"
                      value={appTplUrl}
                      onChange={(e) => {
                        setAppTplUrl(e.target.value);
                        if (appTplError) setAppTplError(null);
                      }}
                      placeholder="https://example.com/app/{id}?b={bundleId}&c={country}"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
                    />
                    <p className="text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                      支持占位符：
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{id}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{bundleId}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{name}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{country}'}
                      </code>
                    </p>
                    {appTplError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{appTplError}</p>
                    )}
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>保存模板</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>

          <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-2.5 text-center dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(0.9rem+var(--safe-bottom))] md:pb-3.5">
            <a
              href={app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center text-xs font-medium text-slate-400 transition hover:text-slate-600 hover:underline dark:text-zinc-500 dark:hover:text-zinc-300"
            >
              查看苹果官方元数据页 ↗
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (item.kind === 'repoApp') {
    const { app, repoName } = item;
    const versions = Array.isArray(app.versions) ? app.versions : [];
    const safeVersionIndex = selectedIndex < versions.length ? selectedIndex : 0;
    const activeVersion = versions.length > 0 ? versions[safeVersionIndex] : null;
    const displayVersion = activeVersion?.version || app.version || '未知';
    const displayDate = activeVersion?.date ?? app.versionDate ?? null;
    const displaySize = activeVersion ? activeVersion.size : app.size;
    const displayNotes = activeVersion?.localizedDescription || app.versionDescription || '';
    const selectedAsset = buildRepoAppAsset(app, activeVersion);
    const effectiveSelectedAsset = selectedAsset
      ? { ...selectedAsset, downloadUrl: resolveDownloadUrl(selectedAsset.downloadUrl) }
      : null;
    const downloadAction = effectiveSelectedAsset ? resolveDownloadAction(effectiveSelectedAsset) : null;

    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} 详情`}
      >
        <div
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div
          data-detail-modal="true"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-zinc-900 dark:ring-white/10 md:max-h-[85dvh] md:w-[92%] md:max-w-2xl md:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {renderSheetTopBar(true)}

          <div
            data-sheet-scroll="true"
            className="flex-1 overflow-y-auto px-5 pb-4 pt-2"
            {...pull.bindTouch}
          >
            {renderPullIndicator()}
            <div className="flex items-start gap-4 pr-20">
              <AppIcon src={app.iconURL} name={app.name} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                  {app.name}
                </h2>
                <p className="mt-0.5 break-words text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {app.developerName || '未知开发者'}
                </p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                  {app.bundleIdentifier}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/25">
                    <Layers className="h-3 w-3" />
                    {repoName}
                  </span>
                  <DrmBadge kind="third-party" />
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Tag className="h-3 w-3" />
                  当前版本
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {displayVersion}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Clock className="h-3 w-3" />
                  发布时间
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {formatRelativeTime(displayDate)}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Package className="h-3 w-3" />
                  体积
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {formatBytes(displaySize)}
                </span>
              </div>
            </div>

            <div
              data-drm-banner="third-party"
              className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${getDrmBadgeInfo('third-party').bannerClassName}`}
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p>{getDrmBadgeInfo('third-party').detail}</p>
            </div>

            {app.localizedDescription && (
              <p className="mt-4 break-words text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
                {app.localizedDescription}
              </p>
            )}

            {versions.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                    <History className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500" />
                    版本历史
                  </h3>
                  {versions.length > 1 && (
                    <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                      共 {versions.length} 个版本，点击切换
                    </span>
                  )}
                </div>

                <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
                  {versions.map((ver, index) => {
                    const active = index === safeVersionIndex;
                    return (
                      <button
                        key={`${ver.version}-${ver.downloadURL}-${index}`}
                        type="button"
                        onClick={() => setSelectedIndex(index)}
                        className={`flex w-full items-start justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                          active
                            ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/15 dark:ring-blue-400/20'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                              v{ver.version}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {formatRelativeTime(ver.date)}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {formatBytes(ver.size)}
                            </span>
                          </div>
                          {ver.localizedDescription && (
                            <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                              {ver.localizedDescription}
                            </p>
                          )}
                        </div>
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            active
                              ? 'border-blue-500 bg-blue-500 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-zinc-950'
                              : 'border-slate-300 dark:border-zinc-600'
                          }`}
                        >
                          {active && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                更新说明
              </h3>
              <div className="max-h-48 overflow-y-auto rounded-2xl bg-slate-50 px-3.5 py-3 dark:bg-zinc-800/60">
                <MarkdownLite text={displayNotes} />
              </div>
            </div>
          </div>

          <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-3 dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(1rem+var(--safe-bottom))] md:pb-4">
            {renderSandboxWarningBanner({
              name: app.name,
              description: app.localizedDescription,
              bundleId: app.bundleIdentifier,
              assets: selectedAsset ? [selectedAsset] : undefined,
            })}
            {downloadAction && selectedAsset ? (
              androidCompanion ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidDownload(selectedAsset.downloadUrl, selectedAsset.name)
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                  >
                    <Download className="h-4 w-4" />
                    <span>下载并交给 iDroid 安装</span>
                    <span className="text-xs font-normal text-blue-100">
                      {formatBytes(selectedAsset.size)}
                    </span>
                  </button>
                  {renderNativeDownloadStatus(
                    selectedAsset.downloadUrl,
                    selectedAsset.name,
                    'blue'
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidPublicDownload(selectedAsset.downloadUrl, selectedAsset.name)
                    }
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>保存至下载目录</span>
                  </button>
                </>
              ) : (
                <a
                  href={downloadAction.url}
                  target={downloadAction.mode === 'direct' ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  <Download className="h-4 w-4" />
                  <span>{downloadAction.label}</span>
                  <span className="text-xs font-normal text-blue-100">
                    {formatBytes(selectedAsset.size)}
                  </span>
                </a>
              )
            ) : (
              <div className="flex w-full items-center justify-center rounded-2xl bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                当前版本暂无可用下载链接
              </div>
            )}

            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => selectedAsset && handleCopyUrl(selectedAsset.downloadUrl)}
                disabled={!selectedAsset}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span>已复制直链</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制直链</span>
                  </>
                )}
              </button>
            </div>

            {selectedAsset && (
              <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-zinc-800 dark:bg-zinc-800/45">
                <button
                  type="button"
                  onClick={() => setQuickInstallOpen((prev) => !prev)}
                  aria-expanded={quickInstallOpen}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-700 transition hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100"
                >
                  <span>快捷唤起安装</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform dark:text-zinc-500 ${
                      quickInstallOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {quickInstallOpen && (
                  <div className="border-t border-slate-200/70 px-3 pb-2.5 pt-2 dark:border-zinc-700/70">
                    <div className="grid grid-cols-3 gap-2">
                      {getQuickInstallLinks(selectedAsset.downloadUrl).map((link) => (
                        <a
                          key={link.id}
                          href={link.url}
                          className="flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-center ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-900 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                        >
                          <span className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100">
                            {link.label}
                          </span>
                          <span className="mt-0.5 text-[10px] text-slate-400 dark:text-zinc-500">
                            {link.hint}
                          </span>
                        </a>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                      {iosNativeShell
                        ? 'iDroid 容器内下载后将自动唤起系统分享面板，配合官方 iDroid Assistant 可直接分享安装（若未显示可先「保存到“文件”」再从文件分享）；安卓桌面端支持伴侣 APK 一键直传。'
                        : '仅在已安装对应侧载工具的 iOS 设备上可用；iDroid、Mac 或常规用户请直接使用上方主下载按钮。未来 iDroid 原生唤起接口已预留。'}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const data = item.kind === 'catalog' ? item.app : item.item;
  const matchedCatalog = catalogApps.find(
    (entry) => (entry.repo || '').toLowerCase() === (data.repo || '').toLowerCase()
  );
  const displayStars =
    matchedCatalog && matchedCatalog.stars > data.stars ? matchedCatalog.stars : data.stars;
  const assets: ReleaseAsset[] = data.assets ?? [];
  const safeIndex = selectedIndex < assets.length ? selectedIndex : 0;
  const selectedAsset: ReleaseAsset | null = assets.length > 0 ? assets[safeIndex] : null;
  const effectiveSelectedAsset: ReleaseAsset | null = selectedAsset
    ? { ...selectedAsset, downloadUrl: resolveDownloadUrl(selectedAsset.downloadUrl) }
    : null;
  const selectedIsApk = isApkAsset(selectedAsset);
  const downloadAction = effectiveSelectedAsset ? resolveDownloadAction(effectiveSelectedAsset) : null;
  const releaseHref = data.releaseUrl || data.repoUrl;
  const nativeVersion =
    data.repo.toLowerCase() === 'therenery/ipafetch' ? getNativeShellVersion() : null;
  const versionUi = resolveVersionActionUi({
    currentVersion:
      item.kind === 'tracked'
        ? nativeVersion && selectedIsApk
          ? nativeVersion
          : item.item.version
        : nativeVersion && selectedIsApk
          ? nativeVersion
          : undefined,
    remoteVersion:
      item.kind === 'tracked' && item.item.latestVersion
        ? item.item.latestVersion
        : data.version,
    hasUpdateFlag:
      item.kind === 'tracked'
        ? Boolean(item.item.hasUpdate && item.item.latestVersion)
        : Boolean(nativeVersion && selectedIsApk && nativeVersion !== data.version.replace(/^v(?=\d)/i, '')),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${data.name} 详情`}
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        data-detail-modal="true"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-zinc-900 dark:ring-white/10 md:max-h-[85dvh] md:w-[92%] md:max-w-2xl md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {renderSheetTopBar(false)}

        <div
          data-sheet-scroll="true"
          className="flex-1 overflow-y-auto px-5 pb-4 pt-2"
          {...pull.bindTouch}
        >
          {renderPullIndicator()}
          <div className="flex items-start gap-4 pr-20">
            <AppIcon
              src={
                data.repo.toLowerCase() === 'therenery/ipafetch'
                  ? './logo.svg'
                  : data.iconUrl
              }
              name={data.name}
              size="lg"
            />
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                {data.name}
              </h2>
              <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-zinc-400">
                {data.repo}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {item.kind === 'catalog' && <CompatBadge status={item.app.compatibility} />}
                <DrmBadge kind="open-source" />
                {item.kind === 'tracked' && item.item.hasUpdate && item.item.latestVersion && (
                  <span
                    data-version-status-badge="true"
                    className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {versionUi.statusBadgeText}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
            <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Tag className="h-3 w-3" />
                版本
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {data.version || '未知'}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Clock className="h-3 w-3" />
                发布时间
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {formatRelativeTime(data.publishedAt)}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Star className="h-3 w-3" />
                Star
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {formatStars(displayStars)}
              </span>
            </div>
          </div>

          <div
            data-drm-banner="open-source"
            className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${getDrmBadgeInfo('open-source').bannerClassName}`}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <p>{getDrmBadgeInfo('open-source').detail}</p>
          </div>

          {item.kind === 'catalog' && item.app.compatNotes && (
            <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 dark:border-blue-500/20 dark:bg-blue-500/10">
              <div className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                适配备注
              </div>
              <p className="mt-1 break-words text-xs leading-relaxed text-blue-900/80 dark:text-blue-100/85">
                {item.app.compatNotes}
              </p>
            </div>
          )}

          {data.description && (
            <p className="mt-4 break-words text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
              {data.description}
            </p>
          )}

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                <Package className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500" />
                安装包资产
              </h3>
              {assets.length > 1 && (
                <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                  共 {assets.length} 个文件，点击切换
                </span>
              )}
            </div>

            {assets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center text-xs text-slate-500 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-400">
                当前 Release 暂未附带 IPA 或 TIPA 安装包，可前往 GitHub Release 查看。
              </div>
            ) : (
              <div className="space-y-2">
                {assets.map((asset, index) => {
                  const active = index === safeIndex;
                  return (
                    <button
                      key={`${asset.downloadUrl}-${index}`}
                      type="button"
                      onClick={() => setSelectedIndex(index)}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/15 dark:ring-blue-400/20'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {asset.name}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                          <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                            {asset.format}
                          </span>
                          <span>{formatBytes(asset.size)}</span>
                        </div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          active
                            ? 'border-blue-500 bg-blue-500 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-zinc-950'
                            : 'border-slate-300 dark:border-zinc-600'
                        }`}
                      >
                        {active && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5">
            <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-200">
              Release 更新日志摘要
            </h3>
            <div className="max-h-48 overflow-y-auto rounded-2xl bg-slate-50 px-3.5 py-3 dark:bg-zinc-800/60">
              <MarkdownLite text={data.releaseNotes} />
            </div>
          </div>
        </div>

        <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-3 dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(1rem+var(--safe-bottom))] md:pb-4">
          {!selectedIsApk &&
            renderSandboxWarningBanner({
              name: data.name,
              description: data.description,
              tags: item.kind === 'catalog' ? item.app.tags : undefined,
              repo: data.repo,
              assets,
            })}
          {downloadAction && selectedAsset ? (
            selectedIsApk ? (
              androidCompanion ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidDownload(
                        selectedAsset.downloadUrl,
                        selectedAsset.name,
                        true
                      )
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:hover:bg-emerald-400"
                  >
                    <Download className="h-4 w-4" />
                    <span data-apk-action-label="true">{versionUi.apkActionLabel}</span>
                    <span className="text-xs font-normal text-emerald-100">
                      {formatBytes(selectedAsset.size)}
                    </span>
                  </button>
                  {renderNativeDownloadStatus(
                    selectedAsset.downloadUrl,
                    selectedAsset.name,
                    'emerald',
                    true
                  )}
                </>
              ) : iosNativeShell ? (
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-2xl bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400"
                >
                  <Info className="h-4 w-4" />
                  <span>此文件仅限安卓设备</span>
                </button>
              ) : (
                <a
                  href={downloadAction.url}
                  target={downloadAction.mode === 'direct' ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  <span>下载安卓安装包 APK</span>
                  <span className="text-xs font-normal text-emerald-100">
                    {formatBytes(selectedAsset.size)}
                  </span>
                </a>
              )
            ) : androidCompanion ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleAndroidDownload(selectedAsset.downloadUrl, selectedAsset.name, false)
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  <Download className="h-4 w-4" />
                  <span>下载并交给 iDroid 安装</span>
                  <span className="text-xs font-normal text-blue-100">
                    {formatBytes(selectedAsset.size)}
                  </span>
                </button>
                {renderNativeDownloadStatus(
                  selectedAsset.downloadUrl,
                  selectedAsset.name,
                  'blue',
                  false
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleAndroidPublicDownload(selectedAsset.downloadUrl, selectedAsset.name)
                  }
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>保存至下载目录</span>
                </button>
              </>
            ) : (
              <a
                href={downloadAction.url}
                target={downloadAction.mode === 'direct' ? '_blank' : undefined}
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                <Download className="h-4 w-4" />
                <span>{downloadAction.label}</span>
                <span className="text-xs font-normal text-blue-100">
                  {formatBytes(selectedAsset.size)}
                </span>
              </a>
            )
          ) : (
            <a
              href={releaseHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.99] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
            >
              <ExternalLink className="h-4 w-4" />
              <span>前往 GitHub Release 查看</span>
            </a>
          )}

          {item.kind === 'tracked' && onTrackRepo && (
            <button
              type="button"
              disabled={isTracked}
              onClick={() => onTrackRepo(item.item)}
              className={`mt-2.5 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-semibold transition ${
                isTracked
                  ? 'cursor-not-allowed bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25'
                  : 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 active:scale-[0.99] dark:bg-indigo-500 dark:hover:bg-indigo-400'
              }`}
            >
              {isTracked ? (
                <>
                  <BookmarkCheck className="h-4 w-4" />
                  <span>已在追踪列表</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-4 w-4" />
                  <span>一键加入追踪</span>
                </>
              )}
            </button>
          )}

          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => selectedAsset && handleCopyUrl(selectedAsset.downloadUrl)}
              disabled={!selectedAsset}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>已复制直链</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>复制直链</span>
                </>
              )}
            </button>

            <a
              href={releaseHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>GitHub Release</span>
            </a>
          </div>

          {selectedAsset && !selectedIsApk && (
            <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-zinc-800 dark:bg-zinc-800/45">
              <button
                type="button"
                onClick={() => setQuickInstallOpen((prev) => !prev)}
                aria-expanded={quickInstallOpen}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-700 transition hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100"
              >
                <span>快捷唤起安装</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform dark:text-zinc-500 ${
                    quickInstallOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {quickInstallOpen && (
                <div className="border-t border-slate-200/70 px-3 pb-2.5 pt-2 dark:border-zinc-700/70">
                  <div className="grid grid-cols-3 gap-2">
                    {getQuickInstallLinks(selectedAsset.downloadUrl).map((link) => (
                      <a
                        key={link.id}
                        href={link.url}
                        className="flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-center ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-900 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                      >
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100">
                          {link.label}
                        </span>
                        <span className="mt-0.5 text-[10px] text-slate-400 dark:text-zinc-500">
                          {link.hint}
                        </span>
                      </a>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                    {iosNativeShell
                      ? 'iDroid 容器内下载后将自动唤起系统分享面板，配合官方 iDroid Assistant 可直接分享安装（若未显示可先「保存到“文件”」再从文件分享）；安卓桌面端支持伴侣 APK 一键直传。'
                      : '仅在已安装对应侧载工具的 iOS 设备上可用；iDroid、Mac 或常规用户请直接使用上方主下载按钮。未来 iDroid 原生唤起接口已预留。'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
