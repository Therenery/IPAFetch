import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Globe,
  Loader2,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { AppEntry, GitHubSearchRepo, TrackedRepo } from '../types/app';
import { formatStars } from '../lib/format';
import { searchGitHubIpaRepos, sniffGitHubRepo } from '../lib/github';
import { AppCard } from './AppCard';

interface SearchTabProps {
  apps: AppEntry[];
  onSelectApp: (app: AppEntry) => void;
  onTrackRepo: (repo: TrackedRepo) => void;
  trackedRepoNames: Set<string>;
  onToast: (msg: string) => void;
}

const SUGGESTIONS = ['模拟器', '影音阅读', '实用工具', '游戏移植'];

export function SearchTab({
  apps,
  onSelectApp,
  onTrackRepo,
  trackedRepoNames,
  onToast,
}: SearchTabProps) {
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<GitHubSearchRepo[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const [sniffingRepo, setSniffingRepo] = useState<string | null>(null);

  const trimmedQuery = query.trim();

  const localResults = useMemo(() => {
    if (!trimmedQuery) return [];
    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return apps.filter((app) => {
      const haystack = [
        app.name,
        app.description,
        app.repo,
        app.category,
        ...app.tags,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [apps, trimmedQuery]);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (!value.trim()) {
      setRemoteResults([]);
      setRemoteError(null);
      setSearchedQuery(null);
    }
  };

  const handleRemoteSearch = async () => {
    if (!trimmedQuery) return;
    setRemoteLoading(true);
    setRemoteError(null);
    setSearchedQuery(trimmedQuery);
    try {
      const repos = await searchGitHubIpaRepos(trimmedQuery);
      setRemoteResults(repos);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub 搜索失败，请稍后重试';
      setRemoteError(message);
      setRemoteResults([]);
    } finally {
      setRemoteLoading(false);
    }
  };

  const handleSniffAndTrack = async (fullName: string) => {
    setSniffingRepo(fullName);
    try {
      const tracked = await sniffGitHubRepo(fullName);
      onTrackRepo(tracked);
      onToast(`已追踪 ${tracked.name}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '嗅探仓库失败';
      onToast(message);
    } finally {
      setSniffingRepo(null);
    }
  };

  const isRepoTracked = (fullName: string) => {
    return trackedRepoNames.has(fullName.toLowerCase()) || trackedRepoNames.has(fullName);
  };

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-3 pb-2">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
          搜索
        </h1>
        <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
          检索本地精选索引，亦可直连 GitHub 搜寻开源 IPA
        </p>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && trimmedQuery && localResults.length === 0) {
                void handleRemoteSearch();
              }
            }}
            placeholder="搜索应用名称、仓库名、分类或标签"
            className="w-full rounded-2xl border-0 bg-white py-3 pl-10 pr-10 text-sm text-slate-900 shadow-sm ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-800 dark:placeholder:text-zinc-500 dark:focus:ring-blue-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => handleQueryChange('')}
              aria-label="清除搜索"
              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-slate-200/80 text-slate-500 transition hover:bg-slate-300 dark:bg-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      <div className="space-y-4 px-4 pt-2 pb-6">
        {!trimmedQuery ? (
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              常用分类
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => handleQueryChange(item)}
                  className="rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {item}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-400 dark:text-zinc-500">
              当前索引已收录 {apps.length} 款开源应用，输入任意关键词即时筛选。
            </p>
          </div>
        ) : (
          <>
            {localResults.length > 0 ? (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    本地精选结果 · {localResults.length} 项
                  </h2>
                </div>
                {localResults.map((app) => (
                  <AppCard key={app.id} app={app} onClick={() => onSelectApp(app)} />
                ))}

                <button
                  type="button"
                  onClick={() => void handleRemoteSearch()}
                  disabled={remoteLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {remoteLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                  )}
                  <span>在 GitHub 实时搜寻更多含 IPA 的仓库</span>
                </button>
              </section>
            ) : (
              <div className="rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                  <Globe className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  本地索引未找到「{trimmedQuery}」
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                  可以直接调用 GitHub API 实时查找包含 IPA 或侧载安装包的开源仓库。
                </p>
                <button
                  type="button"
                  onClick={() => void handleRemoteSearch()}
                  disabled={remoteLoading}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  {remoteLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>正在搜寻 GitHub...</span>
                    </>
                  ) : (
                    <>
                      <Globe className="h-4 w-4" />
                      <span>去 GitHub 实时搜寻含 IPA 的开源仓库</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {(remoteLoading || remoteError || searchedQuery !== null) && (
              <section className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    GitHub 实时结果
                    {searchedQuery ? ` · ${searchedQuery}` : ''}
                  </h2>
                </div>

                {remoteLoading ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-8 text-xs font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                    <span>正在检索 GitHub 开源仓库...</span>
                  </div>
                ) : remoteError ? (
                  <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
                    <p className="text-xs text-red-600 dark:text-red-400">{remoteError}</p>
                    <button
                      type="button"
                      onClick={() => void handleRemoteSearch()}
                      className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                    >
                      重试搜寻
                    </button>
                  </div>
                ) : remoteResults.length === 0 ? (
                  <div className="rounded-2xl bg-white p-5 text-center text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                    未在 GitHub 找到匹配仓库，可换个英文关键词再试。
                  </div>
                ) : (
                  remoteResults.map((repo) => {
                    const tracked = isRepoTracked(repo.fullName);
                    const sniffing = sniffingRepo === repo.fullName;
                    return (
                      <div
                        key={repo.id}
                        className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800"
                      >
                        <div className="flex items-start gap-3">
                          {repo.avatarUrl ? (
                            <img
                              src={repo.avatarUrl}
                              alt={repo.name}
                              loading="lazy"
                              className="h-10 w-10 shrink-0 rounded-xl bg-slate-100 object-cover ring-1 ring-slate-200/70 dark:bg-zinc-800 dark:ring-zinc-700"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-bold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                              {repo.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <a
                              href={repo.htmlUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block truncate text-sm font-semibold text-slate-900 hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400"
                            >
                              {repo.fullName}
                            </a>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                              {repo.description || '暂无项目简介'}
                            </p>

                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-3 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                                <span className="inline-flex items-center gap-1">
                                  <Star className="h-3 w-3 text-amber-500" />
                                  {formatStars(repo.stars)}
                                </span>
                                {repo.language && (
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <Code2 className="h-3 w-3 text-slate-400" />
                                    {repo.language}
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                disabled={tracked || sniffing}
                                onClick={() => void handleSniffAndTrack(repo.fullName)}
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                                  tracked
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                    : 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400'
                                }`}
                              >
                                {tracked ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>已追踪</span>
                                  </>
                                ) : sniffing ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    <span>嗅探中</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>嗅探并追踪</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
