import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, MutableRefObject } from 'react';
import {
  ArrowDown,
  Download,
  KeyRound,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GitHubRateLimitInfo, TrackedRepo } from '../types/app';
import { formatRelativeTime } from '../lib/format';
import {
  getLastRateLimitInfo,
  parseGitHubRepo,
  sniffGitHubRepo,
  subscribeRateLimit,
} from '../lib/github';
import { clearGitHubPat, loadGitHubPat, saveGitHubPat } from '../lib/storage';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import { AppIcon } from './AppIcon';

interface TrackerTabProps {
  tracked: TrackedRepo[];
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
  onToast: (msg: string) => void;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
}

const EXAMPLE_REPO = 'SideStore/SideStore';
const COOLDOWN_MS = 15 * 60 * 1000;

export function TrackerTab({
  tracked,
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
  onToast,
  backHandlerRef,
}: TrackerTabProps) {
  const [repoInput, setRepoInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [rateLimit, setRateLimit] = useState<GitHubRateLimitInfo | null>(() =>
    getLastRateLimitInfo()
  );
  const [tokenPanelOpen, setTokenPanelOpen] = useState(false);
  const [hasPat, setHasPat] = useState<boolean>(() => Boolean(loadGitHubPat()));
  const [patDraft, setPatDraft] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeRateLimit((info) => setRateLimit(info));
  }, []);

  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (tokenPanelOpen) {
        setTokenPanelOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      backHandlerRef.current = null;
    };
  }, [backHandlerRef, tokenPanelOpen]);

  const hasCoolingDown = tracked.some((item) => {
    const ms = Date.parse(item.lastCheckedAt || '');
    return Number.isFinite(ms) && Date.now() - ms < COOLDOWN_MS;
  });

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
      onToast(`已添加 ${repo.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '解析仓库失败，请确认地址正确';
      setInputError(message);
      onToast(message);
    } finally {
      setAdding(false);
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

  const pull = usePullToRefresh({
    onRefresh: async () => {
      if (tracked.length === 0 || checkingRepoId) {
        return;
      }
      await onCheckUpdates(true);
    },
    externalRefreshing: checking,
    disabled: Boolean(checkingRepoId),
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

      <header className="px-4 pt-3 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
              追踪订阅
            </h1>
            <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
              直连 GitHub Releases，支持 ETag 304 零配额缓存检查
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTokenPanelOpen((prev) => !prev)}
            className={`mt-1 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold shadow-sm ring-1 transition active:scale-95 ${
              hasPat
                ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/30'
                : 'bg-white text-slate-600 ring-slate-200/80 hover:bg-slate-50 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>{hasPat ? 'Token 已配置' : 'API 与 Token'}</span>
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100/85 px-3 py-1.5 text-[11px] font-medium text-slate-500 dark:bg-zinc-900/90 dark:text-zinc-400">
          <span>
            {rateLimit
              ? `GitHub API 剩余 ${rateLimit.remaining}/${rateLimit.limit}`
              : hasPat
                ? 'GitHub API 已启用本地 Token 直连，限额 5000 次/小时'
                : 'GitHub API 剩余配额将在首次检查后显示'}
          </span>
          {rateLimit?.resetAt && rateLimit.remaining === 0 && (
            <span className="text-amber-600 dark:text-amber-400">
              约 {Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 60_000))} 分钟后重置
            </span>
          )}
        </div>
      </header>

      <div className="space-y-4 px-4 pt-1 pb-6">
        {tokenPanelOpen && (
          <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-blue-200/80 dark:bg-zinc-900 dark:ring-blue-500/30">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                API 配额与本地 GitHub Token
              </h2>
              <button
                type="button"
                onClick={() => setTokenPanelOpen(false)}
                aria-label="关闭 Token 设置"
                className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 dark:text-zinc-500 dark:hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
              填入只读 GitHub Personal Access Token 可将限额提升至 5000 次/小时。令牌仅保存在本机浏览器 localStorage，直连 GitHub 官方接口，不上传任何第三方服务器。
            </p>
            <form onSubmit={handleSavePat} className="mt-2.5 flex gap-2">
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
                className="shrink-0 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                保存
              </button>
            </form>
            {hasPat && (
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  当前已启用本地令牌直连模式
                </span>
                <button
                  type="button"
                  onClick={handleClearPat}
                  className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  清除 Token
                </button>
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
        >
          <label
            htmlFor="tracker-repo-input"
            className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
          >
            添加 GitHub 仓库
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="tracker-repo-input"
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
              className="min-w-0 flex-1 rounded-xl border-0 bg-slate-100 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
            />
            <button
              type="submit"
              disabled={adding}
              className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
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
          {inputError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{inputError}</p>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onCheckUpdates(false)}
            disabled={checking || Boolean(checkingRepoId) || tracked.length === 0}
            className="flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin text-blue-500' : ''}`} />
            <span>
              {checking && checkProgress
                ? `正在检查 ${checkProgress.current}/${checkProgress.total}`
                : checking
                  ? '检查中'
                  : '检查更新'}
            </span>
          </button>

          {hasCoolingDown && (
            <button
              type="button"
              onClick={() => void onCheckUpdates(true)}
              disabled={checking || Boolean(checkingRepoId) || tracked.length === 0}
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800"
            >
              强制全查
            </button>
          )}

          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-50 active:scale-[0.98] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
        </div>

        {tracked.length === 0 ? (
          <div className="rounded-3xl bg-white px-6 py-8 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
              <Package className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">
              暂无追踪仓库
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              输入发布 IPA 或 TIPA 的 GitHub 仓库地址，即可统一检查更新并获取下载直链。
            </p>
            <button
              type="button"
              onClick={fillExample}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 active:scale-95 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
            >
              <span>填入示例 {EXAMPLE_REPO}</span>
            </button>
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {tracked.map((item) => {
              const singleChecking = checkingRepoId === item.id;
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
                        {item.hasUpdate && item.latestVersion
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
                      <RefreshCw className={`h-3.5 w-3.5 ${singleChecking ? 'animate-spin text-blue-500' : ''}`} />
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
    </div>
  );
}
