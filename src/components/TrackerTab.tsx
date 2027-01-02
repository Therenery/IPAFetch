import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, MutableRefObject } from 'react';
import {
  ArrowDown,
  Check,
  CloudUpload,
  Compass,
  Copy,
  Download,
  FileJson,
  HelpCircle,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GitHubRateLimitInfo, TrackedAppStoreItem, TrackedRepo } from '../types/app';
import {
  generateAltStoreSourceFromTracked,
  syncTrackedSourceToGist,
} from '../lib/altstoreExport';
import { formatRelativeTime } from '../lib/format';
import {
  getLastRateLimitInfo,
  parseGitHubRepo,
  sniffGitHubRepo,
  subscribeRateLimit,
} from '../lib/github';
import { hasNewerOfficialVersion } from '../lib/itunesLookup';
import { isAndroidCompanion, triggerPickLocalIpa } from '../lib/nativeBridge';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import { renderExternalTemplateUrl } from '../lib/externalTemplates';
import {
  clearGitHubPat,
  loadAltStoreGistSync,
  loadGitHubPat,
  saveAltStoreGistSync,
  saveGitHubPat,
} from '../lib/storage';
import type { AltStoreGistSyncState } from '../lib/storage';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import { AppIcon } from './AppIcon';
import { HelpTipButton } from './HelpTipButton';

interface TrackerTabProps {
  tracked: TrackedRepo[];
  trackedAppStore?: TrackedAppStoreItem[];
  onRemoveAppStore?: (id: string) => void;
  onCheckAppStoreSingle?: (id: string) => Promise<void>;
  onSelectTrackedAppStore?: (item: TrackedAppStoreItem) => void;
  externalTemplates?: ExternalJumpTemplate[];
  onRequestExternalJump?: (url: string, label?: string) => void;
  onAdd: (repo: TrackedRepo) => void;
  onRemove: (id: string) => void;
  onCheckUpdates: (forceAll?: boolean) => Promise<void>;
  onCheckSingle: (id: string) => Promise<void>;
  checking: boolean;
  checkingRepoId: string | null;
  checkProgress: { current: number; total: number } | null;
  onSelectTracked: (item: TrackedRepo) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => void;
  onOpenGuide?: () => void;
  onOpenNetworkSettings?: () => void;
  hasNativeSettings?: boolean;
  onOpenNativeSettings?: () => void;
  onOpenDiscover?: () => void;
  onToast: (msg: string) => void;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
}

const EXAMPLE_REPO = 'SideStore/SideStore';
const COOLDOWN_MS = 15 * 60 * 1000;

const QUICK_TRACK_REPOS = [
  { repo: 'SideStore/SideStore', label: 'SideStore', note: '免电脑无线侧载' },
  { repo: 'utmapp/UTM', label: 'UTM', note: '开源虚拟机工具' },
  { repo: 'Predidit/Kazumi', label: 'Kazumi', note: '开源追番与弹幕' },
] as const;

export function TrackerTab({
  tracked,
  trackedAppStore = [],
  onRemoveAppStore,
  onCheckAppStoreSingle,
  onSelectTrackedAppStore,
  externalTemplates = [],
  onRequestExternalJump,
  onAdd,
  onRemove,
  onCheckUpdates,
  onCheckSingle,
  checking,
  checkingRepoId,
  checkProgress,
  onSelectTracked,
  onExportBackup,
  onImportBackup,
  onOpenGuide,
  onOpenNetworkSettings,
  hasNativeSettings = false,
  onOpenNativeSettings,
  onOpenDiscover,
  onToast,
  backHandlerRef,
}: TrackerTabProps) {
  const [repoInput, setRepoInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [quickAddingRepo, setQuickAddingRepo] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [rateLimit, setRateLimit] = useState<GitHubRateLimitInfo | null>(() =>
    getLastRateLimitInfo()
  );
  const [tokenPanelOpen, setTokenPanelOpen] = useState(false);
  const [altstoreModalOpen, setAltstoreModalOpen] = useState(false);
  const [gistState, setGistState] = useState<AltStoreGistSyncState | null>(() =>
    loadAltStoreGistSync()
  );
  const [syncingGist, setSyncingGist] = useState(false);
  const [gistError, setGistError] = useState<string | null>(null);
  const [copiedGistUrl, setCopiedGistUrl] = useState(false);
  const [hasPat, setHasPat] = useState<boolean>(() => Boolean(loadGitHubPat()));
  const [patDraft, setPatDraft] = useState('');

  const altstorePreview = useMemo(
    () => generateAltStoreSourceFromTracked(tracked),
    [tracked]
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeRateLimit((info) => setRateLimit(info));
  }, []);

  useEffect(() => {
    if (!addModalOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [addModalOpen]);

  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (addModalOpen) {
        setAddModalOpen(false);
        return true;
      }
      if (altstoreModalOpen) {
        setAltstoreModalOpen(false);
        return true;
      }
      if (tokenPanelOpen) {
        setTokenPanelOpen(false);
        return true;
      }
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      backHandlerRef.current = null;
    };
  }, [backHandlerRef, addModalOpen, altstoreModalOpen, tokenPanelOpen, moreMenuOpen]);

  const hasCoolingDown = tracked.some((item) => {
    const ms = Date.parse(item.lastCheckedAt || '');
    return Number.isFinite(ms) && Date.now() - ms < COOLDOWN_MS;
  });

  const handleOpenAddModal = () => {
    setMoreMenuOpen(false);
    setInputError(null);
    setAddModalOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const raw = repoInput.trim();
    if (!raw) {
      setInputError('请输入 GitHub 仓库链接或 owner/repo');
      return;
    }

    const parsed = parseGitHubRepo(raw);
    if (!parsed) {
      setInputError('仓库格式无效，示例：SideStore/SideStore');
      return;
    }

    setInputError(null);
    setAdding(true);
    try {
      const repo = await sniffGitHubRepo(raw);
      onAdd(repo);
      setRepoInput('');
      setAddModalOpen(false);
      onToast(`已添加 ${repo.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '解析仓库失败，请确认地址正确';
      setInputError(message);
      onToast(message);
    } finally {
      setAdding(false);
    }
  };

  const handleQuickTrack = async (repoSlug: string) => {
    if (quickAddingRepo || adding) return;
    setQuickAddingRepo(repoSlug);
    try {
      const repo = await sniffGitHubRepo(repoSlug);
      onAdd(repo);
      onToast(`已添加 ${repo.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '添加失败，请稍后重试';
      onToast(message);
    } finally {
      setQuickAddingRepo(null);
    }
  };

  const handleSavePat = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = patDraft.trim();
    if (!trimmed) {
      onToast('请输入有效的 GitHub Token');
      return;
    }
    saveGitHubPat(trimmed);
    setHasPat(true);
    setPatDraft('');
    setTokenPanelOpen(false);
    onToast('已保存本地 GitHub Token，后续直连将提升至 5000 次/小时');
  };

  const handleClearPat = () => {
    clearGitHubPat();
    setHasPat(false);
    setPatDraft('');
    onToast('已清除本地 GitHub Token');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      onImportBackup(text);
    } catch {
      onToast('读取导入文件失败');
    }
  };

  const fillExample = () => {
    setRepoInput(EXAMPLE_REPO);
    setInputError(null);
    inputRef.current?.focus();
  };

  const handleDownloadAltStoreJson = () => {
    if (altstorePreview.exportedCount === 0) {
      onToast('当前没有含有效 IPA 或 TIPA 直链的追踪项目');
      return;
    }
    const blob = new Blob([altstorePreview.json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ipafetch-tracked-source.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    const skipHint =
      altstorePreview.skippedCount > 0 ? `，跳过 ${altstorePreview.skippedCount} 项无直链仓库` : '';
    onToast(`已导出 ${altstorePreview.exportedCount} 款应用${skipHint}`);
  };

  const handleSyncAltStoreGist = async () => {
    if (syncingGist) return;
    if (altstorePreview.exportedCount === 0) {
      setGistError('当前没有含有效 IPA 或 TIPA 直链的追踪项目可同步。');
      return;
    }
    if (!loadGitHubPat()) {
      setGistError('请先配置带 gist 权限的 GitHub Token 后再同步在线订阅源。');
      return;
    }
    setGistError(null);
    setSyncingGist(true);
    try {
      const next = await syncTrackedSourceToGist(altstorePreview.json, {
        existingGistId: gistState?.gistId,
        exportedCount: altstorePreview.exportedCount,
      });
      setGistState(next);
      saveAltStoreGistSync(next);
      onToast(`已同步 Secret Gist，含 ${altstorePreview.exportedCount} 款应用`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '同步 GitHub Gist 失败';
      setGistError(message);
    } finally {
      setSyncingGist(false);
    }
  };

  const handleCopyGistRawUrl = async () => {
    if (!gistState?.rawUrl) return;
    try {
      await navigator.clipboard.writeText(gistState.rawUrl);
      setCopiedGistUrl(true);
      onToast('已复制固定订阅链接');
      window.setTimeout(() => setCopiedGistUrl(false), 1800);
    } catch {
      onToast('复制失败，请长按链接手动复制');
    }
  };

  const pull = usePullToRefresh({
    onRefresh: async () => {
      if ((tracked.length === 0 && trackedAppStore.length === 0) || checkingRepoId) {
        return;
      }
      await onCheckUpdates(true);
    },
    externalRefreshing: checking,
    disabled: Boolean(checkingRepoId) || addModalOpen || tokenPanelOpen || altstoreModalOpen,
    thresholdPx: 52,
    maxPullPx: 76,
    damping: 0.52,
  });

  const indicatorHeight = pull.isRefreshing ? 44 : pull.pullDistance;
  const pullStatusText = pull.isRefreshing
    ? checkProgress
      ? `正在检查 ${checkProgress.current}/${checkProgress.total}...`
      : '正在检查更新...'
    : pull.hasTriggeredThreshold
      ? '释放立即检查'
      : '下拉检查全部订阅';

  const resetMinutes =
    rateLimit?.resetAt && rateLimit.resetAt > Date.now()
      ? Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 60_000))
      : null;

  const quotaSummary = rateLimit
    ? `剩余 ${rateLimit.remaining}/${rateLimit.limit}`
    : hasPat
      ? '已启用令牌'
      : '未检查配额';

  return (
    <div
      className="flex flex-col"
      data-tracker-root="true"
      data-pull-state={pull.isRefreshing ? 'refreshing' : pull.isPulling ? 'pulling' : 'idle'}
      {...pull.bindTouch}
    >
      <div
        aria-live="polite"
        data-tracker-pull-indicator="true"
        style={{ height: `${indicatorHeight}px` }}
        className={`flex items-center justify-center overflow-hidden ${
          pull.isPulling ? '' : 'transition-[height] duration-200 ease-out'
        }`}
      >
        {(pull.isRefreshing || pull.pullDistance > 6) && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
            {pull.isRefreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 dark:text-blue-400" />
            ) : (
              <ArrowDown
                className={`h-3.5 w-3.5 text-blue-500 transition-transform duration-150 dark:text-blue-400 ${
                  pull.hasTriggeredThreshold ? 'rotate-180' : ''
                }`}
              />
            )}
            <span>{pullStatusText}</span>
          </div>
        )}
      </div>

      <header className="relative px-4 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h1
              data-header-brand="true"
              className="flex shrink-0 items-center gap-2 text-[22px] font-bold leading-none tracking-tight text-slate-900 dark:text-zinc-50"
            >
              <img
                src="./logo.svg"
                alt="IPAFetch"
                className="h-7 w-7 shrink-0 rounded-lg shadow-sm ring-1 ring-black/5 dark:ring-white/10 md:hidden"
              />
              <span className="whitespace-nowrap md:hidden">IPAFetch</span>
              <span className="hidden whitespace-nowrap text-[24px] md:inline">追踪订阅</span>
            </h1>
            {(tracked.length + trackedAppStore.length) > 0 && (
              <span className="hidden rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300 sm:inline-flex">
                {tracked.length + trackedAppStore.length} 项
              </span>
            )}
          </div>

          <div data-header-actions="true" className="relative flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void onCheckUpdates(false)}
              disabled={checking || Boolean(checkingRepoId) || (tracked.length === 0 && trackedAppStore.length === 0)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${checking ? 'animate-spin text-blue-500' : ''}`}
              />
              <span>
                {checking && checkProgress
                  ? `${checkProgress.current}/${checkProgress.total}`
                  : checking
                    ? '检查中'
                    : '检查更新'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>添加</span>
            </button>

            <button
              type="button"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-label="更多操作"
              aria-expanded={moreMenuOpen}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 hover:text-slate-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {moreMenuOpen && (
              <>
                <div
                  aria-hidden="true"
                  className="fixed inset-0 z-30"
                  onClick={() => setMoreMenuOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 top-10 z-40 w-56 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/95"
                >
                  {hasCoolingDown && tracked.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={checking || Boolean(checkingRepoId)}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void onCheckUpdates(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                      <span>强制全查</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      if (onOpenNetworkSettings) {
                        onOpenNetworkSettings();
                      } else {
                        setTokenPanelOpen(true);
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <span className="flex items-center gap-2.5">
                      <KeyRound
                        className={`h-3.5 w-3.5 shrink-0 ${
                          hasPat
                            ? 'text-emerald-500 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      />
                      <span>网络与下载设置</span>
                    </span>
                    <span className="shrink-0 text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                      {quotaSummary}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-tracker-import-local-ipa="true"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      if (!triggerPickLocalIpa()) {
                        onToast(
                          isAndroidCompanion()
                            ? '当前伴侣壳暂不支持本地选包'
                            : '请在安卓伴侣壳内使用本地 IPA 验壳与移交'
                        );
                      }
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Package className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                    <span>导入本地 IPA</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setGistError(null);
                      setAltstoreModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <FileJson className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                    <span>导出为 AltStore 源</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onExportBackup();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                    <span>导出备份</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                    <span>导入备份</span>
                  </button>

                  {(onOpenGuide || (hasNativeSettings && onOpenNativeSettings)) && (
                    <div className="my-1 border-t border-slate-100 dark:border-zinc-800 md:hidden" />
                  )}

                  {onOpenGuide && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenGuide();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800 md:hidden"
                    >
                      <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                      <span>使用指南</span>
                    </button>
                  )}

                  {hasNativeSettings && onOpenNativeSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenNativeSettings();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800 md:hidden"
                    >
                      <Settings className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                      <span>外壳设置</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleImportFile(e)}
        />
      </header>

      <div className="space-y-4 px-4 pt-1 pb-6">
        {trackedAppStore.length > 0 && (
          <section className="space-y-2.5" data-tracked-appstore-section="true">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                商业应用官方追踪 · {trackedAppStore.length} 项
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {trackedAppStore.map((item) => {
                const hasNewer = hasNewerOfficialVersion(item.installedVersion, item.officialVersion);
                const firstTpl = externalTemplates[0];
                const jumpUrl = firstTpl
                  ? renderExternalTemplateUrl(firstTpl.urlTemplate, {
                      trackId: item.trackId,
                      bundleId: item.bundleId,
                      name: item.name,
                      country: item.country,
                    })
                  : null;
                const singleChecking = checkingRepoId === `appstore:${item.id}`;
                return (
                  <div
                    key={item.id}
                    data-tracked-appstore-card={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTrackedAppStore?.(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTrackedAppStore?.(item);
                      }
                    }}
                    className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-sky-200 active:scale-[0.99] dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-sky-500/40"
                  >
                    <AppIcon src={item.iconUrl} name={item.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
                          {item.name}
                        </h3>
                        <span className="shrink-0 rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                          官方目录
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
                        {item.bundleId || `ID ${item.trackId}`}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        <span
                          data-appstore-version-compare={item.id}
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            hasNewer
                              ? 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200'
                              : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {item.installedVersion
                            ? hasNewer
                              ? `已装 ${item.installedVersion} → 官方 ${item.officialVersion}`
                              : `已装 ${item.installedVersion}（官方最新）`
                            : item.officialVersion
                              ? `官方 ${item.officialVersion}`
                              : '待检查'}
                        </span>
                        {hasNewer && (
                          <button
                            type="button"
                            data-appstore-update-jump={item.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (jumpUrl && onRequestExternalJump) {
                                onRequestExternalJump(jumpUrl, firstTpl.name);
                              } else {
                                onToast('请先在「网络与下载设置」中添加自定义外部跳转模板');
                              }
                            }}
                            className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500"
                          >
                            获取更新
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {onCheckAppStoreSingle && (
                        <button
                          type="button"
                          disabled={checking || Boolean(checkingRepoId)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void onCheckAppStoreSingle(item.id);
                          }}
                          aria-label={`检查 ${item.name} 官方版本`}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-sky-50 hover:text-sky-600 active:scale-95 disabled:opacity-50 dark:text-zinc-500 dark:hover:bg-sky-500/15 dark:hover:text-sky-400"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${singleChecking ? 'animate-spin text-sky-500' : ''}`}
                          />
                        </button>
                      )}
                      {onRemoveAppStore && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveAppStore(item.id);
                          }}
                          aria-label={`移除 ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 active:scale-95 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tracked.length === 0 && trackedAppStore.length === 0 ? (
          <div className="rounded-3xl bg-white px-5 py-8 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
              <Package className="h-6 w-6" />
            </div>
            <div className="mt-3 flex items-center justify-center gap-1.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                开始追踪开源 IPA 仓库
              </h2>
              <HelpTipButton
                label="查看追踪说明"
                align="right"
                content="添加 GitHub 仓库后，下拉或点「检查更新」就能查最新 IPA 链接；右上角菜单可导入本地 IPA 或导出为 AltStore 源。"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>手动添加仓库</span>
              </button>

              {onOpenDiscover && (
                <button
                  type="button"
                  onClick={onOpenDiscover}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  <Compass className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                  <span>去发现页逛逛</span>
                </button>
              )}
            </div>

            <div className="mx-auto mt-6 max-w-md border-t border-slate-100 pt-5 text-left dark:border-zinc-800">
              <p className="mb-2.5 text-center text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                一键追踪热门开源项目
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {QUICK_TRACK_REPOS.map((preset) => {
                  const isBusy = quickAddingRepo === preset.repo;
                  return (
                    <button
                      key={preset.repo}
                      type="button"
                      disabled={Boolean(quickAddingRepo) || adding}
                      onClick={() => void handleQuickTrack(preset.repo)}
                      className="flex flex-col items-start rounded-2xl bg-slate-50 px-3 py-2.5 text-left ring-1 ring-slate-200/70 transition hover:bg-blue-50/70 hover:ring-blue-200 active:scale-[0.98] disabled:opacity-60 dark:bg-zinc-800/70 dark:ring-zinc-700/70 dark:hover:bg-blue-500/10 dark:hover:ring-blue-500/30"
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {preset.label}
                        </span>
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-blue-500" />
                        ) : (
                          <Plus className="h-3 w-3 shrink-0 text-blue-500 dark:text-blue-400" />
                        )}
                      </div>
                      <span className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-zinc-400">
                        {preset.note}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : tracked.length === 0 ? null : (
          <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tracked.map((item) => {
              const singleChecking = checkingRepoId === item.id;
              const isSameVersion =
                Boolean(item.version && item.latestVersion) &&
                item.version.replace(/^v(?=\d)/i, '').toLowerCase() ===
                  item.latestVersion!.replace(/^v(?=\d)/i, '').toLowerCase();
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectTracked(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectTracked(item);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-blue-200 active:scale-[0.99] dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-blue-500/40"
                >
                  <AppIcon
                    src={
                      item.repo.toLowerCase() === 'therenery/ipafetch'
                        ? './logo.svg'
                        : item.iconUrl
                    }
                    name={item.name}
                    size="md"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
                        {item.name}
                      </h3>
                    </div>

                    <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      {item.repo}
                    </p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 dark:text-zinc-500">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {item.hasUpdate && item.latestVersion && !isSameVersion
                          ? `${item.version || '未知版本'} → ${item.latestVersion}`
                          : item.version || '未知版本'}
                      </span>
                      <span>上次检查 {formatRelativeTime(item.lastCheckedAt)}</span>
                      <span>
                        {item.assets.length > 0 ? `${item.assets.length} 个安装包` : '暂无安装包'}
                      </span>
                    </div>

                    {item.errorMessage && (
                      <p className="mt-1 truncate text-[11px] text-red-500 dark:text-red-400">
                        检查失败：{item.errorMessage}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={checking || Boolean(checkingRepoId)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onCheckSingle(item.id);
                      }}
                      aria-label={`检查 ${item.name} 更新`}
                      title="单独检查更新"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-50 dark:text-zinc-500 dark:hover:bg-blue-500/15 dark:hover:text-blue-400"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${singleChecking ? 'animate-spin text-blue-500' : ''}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(item.id);
                      }}
                      aria-label={`移除 ${item.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 active:scale-95 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>

      {/* 添加 GitHub 仓库弹窗 / 底部抽屉 */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => {
            if (!adding) setAddModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-repo-modal-title"
            style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
            className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="add-repo-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                添加 GitHub 仓库
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="关闭添加窗口"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              输入 owner/repo 或完整 GitHub 仓库链接，自动嗅探最新 IPA 或 TIPA 发行版。
            </p>

            <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
              <input
                ref={inputRef}
                type="text"
                value={repoInput}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  if (inputError) setInputError(null);
                }}
                placeholder="owner/repo 或 GitHub 链接"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-xl border-0 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
              />

              {inputError && (
                <p className="text-xs text-red-600 dark:text-red-400">{inputError}</p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={fillExample}
                  className="rounded-full bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100 active:scale-95 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
                >
                  填入示例 {EXAMPLE_REPO}
                </button>

                <button
                  type="submit"
                  disabled={adding}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  {adding ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>解析中</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      <span>解析添加</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 导出为标准 AltStore 订阅源弹窗 */}
      {altstoreModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => {
            if (!syncingGist) setAltstoreModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="altstore-export-modal-title"
            style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
            className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="altstore-export-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                导出为 AltStore 源
              </h2>
              <button
                type="button"
                onClick={() => setAltstoreModalOpen(false)}
                aria-label="关闭导出窗口"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              将已追踪仓库的官方直链导出为兼容 AltStore、SideStore、Feather 与 TrollApps 的标准源 JSON。
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-100/90 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
              <span>可导出 {altstorePreview.exportedCount} 款应用</span>
              {altstorePreview.skippedCount > 0 && (
                <span className="text-amber-600 dark:text-amber-400">
                  跳过 {altstorePreview.skippedCount} 项无有效直链
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleDownloadAltStoreJson}
              disabled={altstorePreview.exportedCount === 0}
              className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出本地 JSON</span>
            </button>

            <div className="mt-4 border-t border-slate-100 pt-4 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  同步为 GitHub Gist 在线订阅源
                </h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                  Secret Gist
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                复用本地 GitHub Token 创建或更新 Secret Gist，并生成固定 raw 订阅链接。同步记录仅保存在本机。
              </p>

              {!hasPat && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/30 dark:text-amber-200 dark:ring-amber-500/25">
                  <span>未配置带 gist 权限的 Token</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAltstoreModalOpen(false);
                      setTokenPanelOpen(true);
                    }}
                    className="shrink-0 font-semibold text-amber-900 underline dark:text-amber-100"
                  >
                    去配置
                  </button>
                </div>
              )}

              {gistError && (
                <p className="mt-2 text-[11px] leading-relaxed text-red-600 dark:text-red-400">
                  {gistError}
                </p>
              )}

              <button
                type="button"
                disabled={syncingGist || altstorePreview.exportedCount === 0}
                onClick={() => void handleSyncAltStoreGist()}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.99] disabled:opacity-55 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                {syncingGist ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>正在同步 Gist...</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>{gistState ? '更新在线订阅源' : '创建并同步在线订阅源'}</span>
                  </>
                )}
              </button>

              {gistState?.rawUrl && (
                <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70 dark:bg-zinc-800/70 dark:ring-zinc-700/70">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                    <span>固定订阅链接</span>
                    <span>上次同步 {formatRelativeTime(gistState.lastSyncedAt)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={gistState.rawUrl}
                      className="min-w-0 flex-1 rounded-lg border-0 bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-700 ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyGistRawUrl()}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 text-[11px] font-semibold text-blue-600 ring-1 ring-slate-200 transition hover:bg-blue-50 active:scale-95 dark:bg-zinc-900 dark:text-blue-400 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {copiedGistUrl ? (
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
              )}
            </div>
          </div>
        </div>
      )}

      {/* API 配额与本地 GitHub Token 弹窗 */}
      {tokenPanelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setTokenPanelOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="token-modal-title"
            style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
            className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="token-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                API 与 Token 设置
              </h2>
              <button
                type="button"
                onClick={() => setTokenPanelOpen(false)}
                aria-label="关闭 Token 设置"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100/90 px-3.5 py-2.5 text-xs font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
              <span>
                {rateLimit
                  ? `GitHub API 剩余 ${rateLimit.remaining}/${rateLimit.limit}`
                  : hasPat
                    ? '已启用本地 Token 直连，限额 5000 次/小时'
                    : '剩余配额将在首次检查后显示'}
              </span>
              {resetMinutes !== null && rateLimit?.remaining === 0 && (
                <span className="text-amber-600 dark:text-amber-400">
                  约 {resetMinutes} 分钟后重置
                </span>
              )}
              {resetMinutes !== null && rateLimit && rateLimit.remaining > 0 && (
                <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                  {resetMinutes} 分钟后重置
                </span>
              )}
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              填入只读 GitHub Personal Access Token 可将限额提升至 5000 次/小时。令牌仅保存在本机浏览器 localStorage，直连 GitHub 官方接口，不上传任何第三方服务器。
            </p>

            <form onSubmit={handleSavePat} className="mt-3 flex gap-2">
              <input
                type="password"
                value={patDraft}
                onChange={(e) => setPatDraft(e.target.value)}
                placeholder={hasPat ? '输入新 Token 可覆盖当前配置' : '粘贴 github_pat_ 或 ghp_ 开头令牌'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-xl border-0 bg-slate-100 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                保存
              </button>
            </form>

            {hasPat && (
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  当前已启用本地令牌直连模式
                </span>
                <button
                  type="button"
                  onClick={handleClearPat}
                  className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  清除 Token
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
