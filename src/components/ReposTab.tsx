import { useEffect, useMemo, useState, useRef } from 'react';
import type { FormEvent, MutableRefObject } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  FileDown,
  FolderInput,
  Globe,
  Loader2,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreRepoEntry,
  ExternalAppTemplate,
  TelegramBotConfig,
} from '../types/app';
import { batchImportSources } from '../lib/altstore';
import type { BatchImportResult } from '../lib/altstore';
import { appendShareAttributionFooter } from '../lib/appVersion';
import { buildShareableConfigPack, loadConfigPackFromInput } from '../lib/configPack';
import type { IPAFetchConfigPack } from '../lib/configPack';
import { parseClipboardSourceCandidate } from '../lib/deepLink';
import type { ParsedDeepLink } from '../lib/deepLink';
import { formatBytes, formatRelativeTime } from '../lib/format';
import { isAndroidCompanion, readClipboardTextSafe, triggerPickLocalIpa } from '../lib/nativeBridge';
import {
  decodeSourceInput,
  detectAndDecodeSourceInput,
  encodeIPAFetchKey,
  formatDecodedSummary,
} from '../lib/sourceKey';
import { AppIcon } from './AppIcon';
import { DrmBadge } from './DrmBadge';
import { HelpTipButton } from './HelpTipButton';

interface ReposTabProps {
  presetRepos: AltStoreRepoEntry[];
  customRepos: AltStoreRepoEntry[];
  loading: boolean;
  error: string | null;
  onRetryPreset: () => void;
  onAddCustomRepo: (repo: AltStoreRepoEntry) => void;
  onAddCustomRepos?: (repos: AltStoreRepoEntry[]) => void;
  onRefreshCustomRepo: (url: string) => Promise<void>;
  onRefreshAllCustom: () => Promise<void>;
  refreshing: boolean;
  onRemoveCustomRepo: (id: string) => void;
  onSelectRepoApp: (app: AltStoreApp, repoName: string) => void;
  onToast: (msg: string) => void;
  appTemplates?: ExternalAppTemplate[];
  telegramBots?: TelegramBotConfig[];
  onImportConfigPack?: (
    pack: IPAFetchConfigPack
  ) => Promise<{
    addedRepos: number;
    failedRepos: number;
    addedTemplates: number;
    addedBots?: number;
  }>;
  openPackSignal?: number;
  onRequestConfirmImport?: (link: ParsedDeepLink) => void;
  onTrackGithubRepo?: (repoSlug: string) => Promise<void>;
  requireDisclaimerThen?: (action: () => void) => void;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
}

const EMPTY_APP_TEMPLATES: ExternalAppTemplate[] = [];
const EMPTY_TELEGRAM_BOTS: TelegramBotConfig[] = [];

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

function RepoSkeletonCard() {
  return (
    <div className="flex animate-pulse items-center gap-3.5 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
      <div className="h-12 w-12 shrink-0 rounded-2xl bg-slate-200 dark:bg-zinc-800" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="h-4 w-32 rounded-md bg-slate-200 dark:bg-zinc-800" />
        <div className="h-3 w-4/5 rounded-md bg-slate-100 dark:bg-zinc-800/70" />
        <div className="h-3 w-1/3 rounded-md bg-slate-100 dark:bg-zinc-800/70" />
      </div>
    </div>
  );
}

export function ReposTab({
  presetRepos,
  customRepos,
  loading,
  error,
  onRetryPreset,
  onAddCustomRepo,
  onAddCustomRepos,
  onRefreshCustomRepo,
  onRefreshAllCustom,
  refreshing,
  onRemoveCustomRepo,
  onSelectRepoApp,
  onToast,
  appTemplates = EMPTY_APP_TEMPLATES,
  telegramBots = EMPTY_TELEGRAM_BOTS,
  onImportConfigPack,
  openPackSignal = 0,
  onRequestConfirmImport,
  onTrackGithubRepo,
  requireDisclaimerThen,
  backHandlerRef,
}: ReposTabProps) {
  const [sourceInput, setSourceInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchImportResult | null>(null);
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [appQuery, setAppQuery] = useState('');
  const REPO_APPS_BATCH_SIZE = 48;
  const [visibleAppCount, setVisibleAppCount] = useState(REPO_APPS_BATCH_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [refreshingUrl, setRefreshingUrl] = useState<string | null>(null);

  const [packPanel, setPackPanel] = useState<'import' | 'export' | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [packInput, setPackInput] = useState('');
  const [importingPack, setImportingPack] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [packFeedback, setPackFeedback] = useState<string | null>(null);
  const [copiedPackJson, setCopiedPackJson] = useState(false);
  const [copiedCompactKey, setCopiedCompactKey] = useState(false);

  const detectedSource = useMemo(
    () => detectAndDecodeSourceInput(sourceInput),
    [sourceInput]
  );

  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (selectedRepoId) {
        setSelectedRepoId(null);
        setAppQuery('');
        return true;
      }
      if (packPanel !== null) {
        setPackPanel(null);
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
  }, [backHandlerRef, selectedRepoId, packPanel, moreMenuOpen]);

  useEffect(() => {
    if (openPackSignal > 0) {
      setSelectedRepoId(null);
      setAppQuery('');
      setPackPanel(null);
      setInputError(null);
    }
  }, [openPackSignal]);

  const shareablePack = useMemo(
    () =>
      buildShareableConfigPack(
        customRepos,
        appTemplates,
        undefined,
        undefined,
        telegramBots
      ),
    [customRepos, appTemplates, telegramBots]
  );

  const shareableCompactKey = useMemo(
    () =>
      encodeIPAFetchKey({
        name: shareablePack.name,
        repos: shareablePack.repos,
        templates: shareablePack.templates,
        bots: shareablePack.bots,
      }),
    [shareablePack]
  );

  const shareablePackJson = useMemo(
    () => JSON.stringify(shareablePack, null, 2),
    [shareablePack]
  );

  const selectedRepo = useMemo(() => {
    if (!selectedRepoId) return null;
    return (
      presetRepos.find((r) => r.id === selectedRepoId) ??
      customRepos.find((r) => r.id === selectedRepoId) ??
      null
    );
  }, [presetRepos, customRepos, selectedRepoId]);

  const filteredRepoApps = useMemo(() => {
    if (!selectedRepo) return [];
    const trimmed = appQuery.trim().toLowerCase();
    if (!trimmed) return selectedRepo.apps;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return selectedRepo.apps.filter((app) => {
      const haystack = [
        app.name,
        app.developerName,
        app.localizedDescription,
        app.bundleIdentifier,
        app.version,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [selectedRepo, appQuery]);

  useEffect(() => {
    setVisibleAppCount(REPO_APPS_BATCH_SIZE);
  }, [selectedRepoId, appQuery]);

  const visibleRepoApps = useMemo(
    () => filteredRepoApps.slice(0, visibleAppCount),
    [filteredRepoApps, visibleAppCount]
  );
  const hasMoreRepoApps = visibleAppCount < filteredRepoApps.length;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMoreRepoApps || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleAppCount((prev) => Math.min(prev + REPO_APPS_BATCH_SIZE, filteredRepoApps.length));
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreRepoApps, filteredRepoApps.length]);

  const handleCopyCompactKey = async () => {
    const ok = await copyText(appendShareAttributionFooter(shareableCompactKey));
    if (ok) {
      setCopiedCompactKey(true);
      onToast('已复制紧凑分享口令');
      window.setTimeout(() => setCopiedCompactKey(false), 1800);
    } else {
      onToast('复制失败，请手动选中复制');
    }
  };

  const handleReadClipboardImport = async () => {
    const text = await readClipboardTextSafe();
    if (!text) {
      onToast('剪贴板为空或当前浏览器禁止自动读取，请直接粘贴');
      return;
    }
    const candidate = parseClipboardSourceCandidate(text);
    if (candidate && onRequestConfirmImport) {
      onRequestConfirmImport(candidate);
      return;
    }
    setSourceInput(text);
    const decoded = detectAndDecodeSourceInput(text);
    if (decoded) {
      onToast(formatDecodedSummary(decoded));
    } else {
      onToast('已粘贴剪贴板内容，未识别到标准源格式');
    }
  };

  const executeAddSubmit = async () => {
    const raw = sourceInput.trim();
    if (!raw) {
      setInputError('请输入软件源链接、source[...]、IPAFETCH: 口令或配置包 JSON');
      setBatchResult(null);
      return;
    }

    setInputError(null);
    setBatchResult(null);
    setAdding(true);
    try {
      const decoded = decodeSourceInput(raw);

      if (
        (decoded.format === 'ipafetch-key' || decoded.format === 'ipafetch-pack') &&
        onImportConfigPack
      ) {
        const res = await onImportConfigPack({
          format: 'ipafetch-pack',
          version: 1,
          name: decoded.name || decoded.label,
          description: decoded.description,
          repos: decoded.repos,
          templates: decoded.templates,
          bots: decoded.bots,
        });
        if (decoded.githubRepos && decoded.githubRepos.length > 0 && onTrackGithubRepo) {
          for (const slug of decoded.githubRepos) {
            await onTrackGithubRepo(slug);
          }
        }
        if (res.failedRepos === 0) {
          setSourceInput('');
        }
        return;
      }

      if (decoded.repos.length === 0 && decoded.githubRepos && decoded.githubRepos.length > 0) {
        if (onTrackGithubRepo) {
          for (const slug of decoded.githubRepos) {
            await onTrackGithubRepo(slug);
          }
          setSourceInput('');
        } else {
          setInputError('检测到 GitHub 仓库链接，请前往追踪页粘贴订阅');
        }
        return;
      }

      if (decoded.repos.length === 0) {
        setInputError('未解析到有效的软件源链接');
        return;
      }

      // 统一按提取出的全部源链接执行批量导入（含协议提取与内嵌口令）
      const inputForBatch = decoded.repos.join('\n');
      const result = await batchImportSources(inputForBatch);
      if (result.succeeded.length === 0 && result.failed.length === 0) {
        setInputError('未识别到可用的软件源地址，请检查内容');
        return;
      }

      if (result.succeeded.length > 0) {
        if (onAddCustomRepos) {
          onAddCustomRepos(result.succeeded);
        } else {
          for (const repo of result.succeeded) {
            onAddCustomRepo(repo);
          }
        }
      }

      setBatchResult(result);

      if (result.failed.length === 0 && result.succeeded.length > 0) {
        setSourceInput('');
        onToast(
          result.succeeded.length === 1
            ? `已导入软件源 ${result.succeeded[0].name}`
            : `已批量导入 ${result.succeeded.length} 个软件源`
        );
      } else if (result.succeeded.length > 0) {
        onToast(`成功 ${result.succeeded.length} 个，失败 ${result.failed.length} 个`);
      } else {
        onToast(`导入失败 ${result.failed.length} 个，请查看下方原因`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '批量解析软件源失败，请确认地址可公开访问且支持跨域';
      setInputError(message);
      onToast(message);
    } finally {
      setAdding(false);
    }
  };

  const handleAddSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!sourceInput.trim()) {
      setInputError('请输入软件源链接、source[...]、IPAFETCH: 口令或配置包 JSON');
      setBatchResult(null);
      return;
    }
    if (requireDisclaimerThen) {
      requireDisclaimerThen(() => {
        void executeAddSubmit();
      });
    } else {
      void executeAddSubmit();
    }
  };

  const handleSingleRefresh = async (url: string) => {
    setRefreshingUrl(url);
    try {
      await onRefreshCustomRepo(url);
    } finally {
      setRefreshingUrl(null);
    }
  };

  const handleOpenRepo = (repo: AltStoreRepoEntry) => {
    setSelectedRepoId(repo.id);
    setAppQuery('');
  };

  const handleBackToList = () => {
    setSelectedRepoId(null);
    setAppQuery('');
  };

  const executeImportPackSubmit = async () => {
    if (!packInput.trim()) {
      setPackError('请输入配置包 JSON 链接或粘贴 JSON 内容');
      setPackFeedback(null);
      return;
    }

    setPackError(null);
    setPackFeedback(null);
    setImportingPack(true);
    try {
      const pack = await loadConfigPackFromInput(packInput);
      if (!onImportConfigPack) {
        setPackError('当前环境暂不支持导入配置包');
        return;
      }
      const res = await onImportConfigPack(pack);
      const failSuffix = res.failedRepos > 0 ? `，${res.failedRepos} 个源导入失败` : '';
      const message = `配置包导入完成：新增 ${res.addedRepos} 个软件源、${res.addedTemplates} 个查询模板${failSuffix}`;
      setPackFeedback(message);
      if (res.failedRepos === 0) {
        setPackInput('');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入配置包失败，请检查内容格式';
      setPackError(message);
      onToast(message);
    } finally {
      setImportingPack(false);
    }
  };

  const handleImportPackSubmit = () => {
    if (!packInput.trim()) {
      setPackError('请输入配置包 JSON 链接或粘贴 JSON 内容');
      setPackFeedback(null);
      return;
    }
    if (requireDisclaimerThen) {
      requireDisclaimerThen(() => {
        void executeImportPackSubmit();
      });
    } else {
      void executeImportPackSubmit();
    }
  };

  const handleCopyPackJson = async () => {
    const ok = await copyText(appendShareAttributionFooter(shareablePackJson));
    if (ok) {
      setCopiedPackJson(true);
      onToast('已复制配置包 JSON');
      window.setTimeout(() => setCopiedPackJson(false), 1800);
    } else {
      onToast('复制失败，请手动全选复制');
    }
  };

  const handleDownloadPackJson = () => {
    const blob = new Blob([shareablePackJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ipafetch-pack.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast('已下载 ipafetch-pack.json');
  };

  if (selectedRepo) {
    return (
      <div className="flex flex-col">
        <header className="px-4 pt-3 pb-2">
          <button
            type="button"
            onClick={handleBackToList}
            className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-95 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回软件源</span>
          </button>

          <div className="mt-3 flex items-start gap-3">
            <AppIcon src={selectedRepo.iconUrl} name={selectedRepo.name} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                  {selectedRepo.name}
                </h1>
                <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                  {selectedRepo.isPreset ? '预置精选' : '自定义源'}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                {selectedRepo.description || selectedRepo.sourceUrl}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <span>{selectedRepo.apps.length} 款应用</span>
                <span>更新于 {formatRelativeTime(selectedRepo.updatedAt)}</span>
                {selectedRepo.website && (
                  <a
                    href={selectedRepo.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <Globe className="h-3 w-3" />
                    <span>官网</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
            <input
              type="search"
              value={appQuery}
              onChange={(e) => setAppQuery(e.target.value)}
              placeholder={`在 ${selectedRepo.name} 内搜索应用`}
              className="w-full rounded-2xl border-0 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 shadow-sm ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-800 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
            />
            {appQuery && (
              <button
                type="button"
                onClick={() => setAppQuery('')}
                aria-label="清除源内搜索"
                className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-slate-200/80 text-slate-500 transition hover:bg-slate-300 dark:bg-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>

        <section className="grid grid-cols-1 gap-3.5 px-4 pt-2 pb-6 md:grid-cols-2 xl:grid-cols-3">
          {filteredRepoApps.length === 0 ? (
            <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
                <Package className="h-5 w-5" />
              </div>
              <p className="mt-2.5 text-sm font-medium text-slate-600 dark:text-zinc-300">
                {appQuery.trim() ? '未找到匹配的应用' : '当前软件源暂无应用记录'}
              </p>
            </div>
          ) : (
            visibleRepoApps.map((app) => (
              <button
                key={`${app.bundleIdentifier}-${app.name}`}
                type="button"
                onClick={() => onSelectRepoApp(app, selectedRepo.name)}
                className="group w-full rounded-3xl border border-slate-200/70 bg-white/95 p-3.5 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
              >
                <div className="flex items-start gap-3.5">
                  <AppIcon src={app.iconURL} name={app.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
                        {app.name}
                      </h3>
                      <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {app.version || '未知版本'}
                      </span>
                    </div>

                    {app.developerName && (
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                        {app.developerName}
                      </p>
                    )}

                    <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-slate-500 dark:text-zinc-400">
                      {app.localizedDescription || '暂无应用简介'}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Download className="h-3 w-3 opacity-70" />
                        {formatBytes(app.size)}
                      </span>
                      {app.versionDate && <span>{formatRelativeTime(app.versionDate)}</span>}
                      <span className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                        IPA
                      </span>
                      <DrmBadge kind="third-party" compact />
                    </div>
                  </div>
                </div>
              </button>
            ))
          )}
          {hasMoreRepoApps && (
            <div ref={loadMoreRef} className="col-span-full flex justify-center pt-2">
              <button
                type="button"
                onClick={() =>
                  setVisibleAppCount((prev) =>
                    Math.min(prev + REPO_APPS_BATCH_SIZE, filteredRepoApps.length)
                  )
                }
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                加载更多（剩余 {filteredRepoApps.length - visibleAppCount} 款）
              </button>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <header className="relative px-4 pt-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
            软件源
          </h1>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-label="更多操作"
              aria-expanded={moreMenuOpen}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 hover:text-slate-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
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
                  className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/95"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setPackPanel((prev) => (prev === 'import' ? null : 'import'));
                      setPackError(null);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <FolderInput className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                    <span>导入配置包</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setPackPanel((prev) => (prev === 'export' ? null : 'export'));
                      setCopiedPackJson(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                    <span>导出分享包</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-import-local-ipa="true"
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
                    <FileDown className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
                    <span>导入本地 IPA</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-5 px-4 pt-1 pb-6">
        {packPanel !== null && (
        <div className="space-y-2.5">

          {packPanel === 'import' && (
            <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-blue-200/80 dark:bg-zinc-900 dark:ring-blue-500/30">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="config-pack-input"
                  className="text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  导入社区配置包
                </label>
                <button
                  type="button"
                  onClick={() => setPackPanel(null)}
                  aria-label="收起导入面板"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <textarea
                id="config-pack-input"
                rows={4}
                value={packInput}
                onChange={(e) => {
                  setPackInput(e.target.value);
                  if (packError) setPackError(null);
                  if (packFeedback) setPackFeedback(null);
                }}
                placeholder='支持粘贴配置包 JSON URL 或原始 JSON 文本，例如：{"format":"ipafetch-pack","version":1,"name":"示例配置包","repos":[...],"templates":[...]}'
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="mt-2 w-full resize-y rounded-xl border-0 bg-slate-100 px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
              />
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                  自动合并软件源并去重添加外部查询模板
                </p>
                <button
                  type="button"
                  onClick={() => void handleImportPackSubmit()}
                  disabled={importingPack}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  {importingPack ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>导入中</span>
                    </>
                  ) : (
                    <>
                      <FolderInput className="h-3.5 w-3.5" />
                      <span>一键导入</span>
                    </>
                  )}
                </button>
              </div>
              {packError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">{packError}</p>
              )}
              {packFeedback && (
                <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                  {packFeedback}
                </p>
              )}
            </div>
          )}

          {packPanel === 'export' && (
            <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  导出分享配置包
                </h2>
                <button
                  type="button"
                  onClick={() => setPackPanel(null)}
                  aria-label="收起导出面板"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                当前包含 {shareablePack.repos.length} 个自定义软件源、{shareablePack.templates.length} 个自定义模板、{shareablePack.bots?.length ?? 0} 个机器人配置。
              </p>
              <textarea
                readOnly
                rows={4}
                value={shareablePackJson}
                aria-label="配置包 JSON 内容"
                className="mt-2 w-full resize-y rounded-xl border-0 bg-slate-100 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-200"
              />
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => void handleCopyCompactKey()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 active:scale-95 dark:bg-emerald-500 dark:hover:bg-emerald-400"
                >
                  {copiedCompactKey ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>已复制口令</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>复制紧凑口令</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyPackJson()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {copiedPackJson ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>已复制 JSON</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>复制 JSON</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPackJson}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>下载文件</span>
                </button>
              </div>
            </div>
          )}
        </div>
        )}

        <form
          onSubmit={handleAddSubmit}
          className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
        >
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="custom-repo-url"
              className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
            >
              添加或批量导入软件源
            </label>
            <HelpTipButton
              label="查看软件源导入说明"
              align="left"
              content="支持粘贴软件源网址、多行链接、source[...] 口令、IPAFETCH: 分享码、Base64 列表或配置包 JSON，兼容 AltStore、SideStore、TrollApps、Feather 与 PlayCover 格式。"
            />
          </div>

          <textarea
            id="custom-repo-url"
            rows={3}
            value={sourceInput}
            onChange={(e) => {
              setSourceInput(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="粘贴 URL、多行源、source[...]、IPAFETCH:... 紧凑口令、Base64 列表或 JSON"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="mt-2 w-full resize-y rounded-xl border-0 bg-slate-100 px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
          />

          {detectedSource && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <div
                data-source-detect="true"
                className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25"
              >
                <Check className="h-3 w-3 shrink-0" />
                <span className="truncate">{formatDecodedSummary(detectedSource)}</span>
              </div>
              {detectedSource.githubRepos &&
                detectedSource.githubRepos.length > 0 &&
                onTrackGithubRepo && (
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        for (const slug of detectedSource.githubRepos || []) {
                          await onTrackGithubRepo(slug);
                        }
                      })();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-500/25 transition hover:bg-indigo-500/20 active:scale-95 dark:bg-indigo-400/15 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    <span>加入追踪订阅</span>
                  </button>
                )}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleReadClipboardImport()}
              className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>从剪贴板导入</span>
            </button>
            <button
              type="submit"
              disabled={adding}
              className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              {adding ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>导入中</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>批量导入</span>
                </>
              )}
            </button>
          </div>

          {inputError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{inputError}</p>
          )}

          {batchResult && (
            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/70">
              <div className="font-semibold text-slate-700 dark:text-zinc-200">
                导入完成：成功 {batchResult.succeeded.length} 个，失败 {batchResult.failed.length} 个
              </div>
              {batchResult.failed.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {batchResult.failed.map((item) => (
                    <li
                      key={item.url}
                      className="rounded-lg bg-red-50/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-red-700 dark:bg-red-500/10 dark:text-red-300"
                    >
                      <div className="break-all font-mono font-semibold">{item.url}</div>
                      <div className="mt-0.5">{item.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>

        <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          <div className="col-span-full flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
              预置精选源
            </h2>
          </div>

          {loading ? (
            <>
              <RepoSkeletonCard />
              <RepoSkeletonCard />
            </>
          ) : error ? (
            <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h3 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                预置源加载失败
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                {error}
              </p>
              <button
                type="button"
                onClick={onRetryPreset}
                className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重新加载</span>
              </button>
            </div>
          ) : presetRepos.length === 0 ? (
            <div className="rounded-2xl bg-white p-5 text-center text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
              当前暂无预置软件源数据
            </div>
          ) : (
            presetRepos.map((repo) => (
              <div
                key={repo.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenRepo(repo)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenRepo(repo);
                  }
                }}
                className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-blue-200 active:scale-[0.99] dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-blue-500/40"
              >
                <AppIcon src={repo.iconUrl} name={repo.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
                      {repo.name}
                    </h3>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-zinc-400">
                    {repo.description || repo.sourceUrl}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 dark:text-zinc-500">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {repo.apps.length || repo.appsCount} 款应用
                    </span>
                    <span>更新于 {formatRelativeTime(repo.updatedAt)}</span>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-zinc-600" />
              </div>
            ))
          )}
        </section>

        <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          <div className="col-span-full flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
              自定义软件源
            </h2>
            <button
              type="button"
              onClick={() => void onRefreshAllCustom()}
              disabled={refreshing || customRepos.length === 0}
              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-3 w-3 ${refreshing ? 'animate-spin text-blue-500' : ''}`}
              />
              <span>{refreshing ? '刷新中' : '刷新全部'}</span>
            </button>
          </div>

          {customRepos.length === 0 ? (
            <div className="col-span-full rounded-2xl bg-white px-5 py-7 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
                <Globe className="h-5 w-5" />
              </div>
              <h3 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                尚未添加自定义软件源
              </h3>
            </div>
          ) : (
            customRepos.map((repo) => {
              const isItemRefreshing = refreshing || refreshingUrl === repo.sourceUrl;
              return (
                <div
                  key={repo.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenRepo(repo)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenRepo(repo);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-blue-200 active:scale-[0.99] dark:bg-zinc-900 dark:ring-zinc-800 dark:hover:ring-blue-500/40"
                >
                  <AppIcon src={repo.iconUrl} name={repo.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-50">
                      {repo.name}
                    </h3>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400 dark:text-zinc-500">
                      {repo.sourceUrl}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 dark:text-zinc-500">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {repo.apps.length || repo.appsCount} 款应用
                      </span>
                      <span>更新于 {formatRelativeTime(repo.updatedAt)}</span>
                    </div>
                    {repo.errorMessage && (
                      <p className="mt-1 truncate text-[11px] text-red-500 dark:text-red-400">
                        刷新失败：{repo.errorMessage}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isItemRefreshing}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleSingleRefresh(repo.sourceUrl);
                      }}
                      aria-label={`刷新 ${repo.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 active:scale-95 disabled:opacity-50 dark:text-zinc-500 dark:hover:bg-blue-500/15 dark:hover:text-blue-400"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${isItemRefreshing ? 'animate-spin text-blue-500' : ''}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveCustomRepo(repo.id);
                      }}
                      aria-label={`删除 ${repo.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 active:scale-95 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
}
