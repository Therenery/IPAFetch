import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Download,
  Globe,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AltStoreApp, AltStoreRepoEntry } from '../types/app';
import { batchImportSources } from '../lib/altstore';
import type { BatchImportResult } from '../lib/altstore';
import { formatBytes, formatRelativeTime } from '../lib/format';
import { AppIcon } from './AppIcon';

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
}: ReposTabProps) {
  const [sourceInput, setSourceInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchImportResult | null>(null);
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [appQuery, setAppQuery] = useState('');
  const [refreshingUrl, setRefreshingUrl] = useState<string | null>(null);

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

  const handleAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const raw = sourceInput.trim();
    if (!raw) {
      setInputError('请输入至少一条 http:// 或 https:// 软件源链接或纯文本合集地址');
      setBatchResult(null);
      return;
    }

    setInputError(null);
    setBatchResult(null);
    setAdding(true);
    try {
      const result = await batchImportSources(raw);
      if (result.succeeded.length === 0 && result.failed.length === 0) {
        setInputError('未识别到有效的 http:// 或 https:// 链接，请检查输入内容');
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

        <section className="space-y-2.5 px-4 pt-2 pb-6">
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
            filteredRepoApps.map((app) => (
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
                    </div>
                  </div>
                </div>
              </button>
            ))
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-3 pb-2">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
          软件源
        </h1>
        <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
          兼容 AltStore、SideStore、TrollApps 与 PlayCover JSON 格式
        </p>
      </header>

      <div className="space-y-5 px-4 pt-1 pb-6">
        <form
          onSubmit={handleAddSubmit}
          className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="custom-repo-url"
              className="block text-xs font-semibold text-slate-700 dark:text-zinc-200"
            >
              添加或批量导入软件源
            </label>
            <span className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
              AltStore / SideStore / TrollApps / PlayCover
            </span>
          </div>

          <textarea
            id="custom-repo-url"
            rows={3}
            value={sourceInput}
            onChange={(e) => {
              setSourceInput(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="支持粘贴单条或多行 AltStore / PlayCover JSON 源地址，或纯文本合集链接"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="mt-2 w-full resize-y rounded-xl border-0 bg-slate-100 px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
          />

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400 dark:text-zinc-500">
              支持换行、逗号或空格分隔多条链接
            </p>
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

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                预置精选源
              </h2>
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                零跨域 · 自动更新
              </span>
            </div>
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

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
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
            <div className="rounded-2xl bg-white px-5 py-7 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
                <Globe className="h-5 w-5" />
              </div>
              <h3 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                尚未添加自定义软件源
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                在上方粘贴公开的 AltStore、SideStore、TrollApps 或 PlayCover JSON 源链接，即可即时解析并聚合应用列表。
              </p>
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
