import { useMemo, useState } from 'react';
import { AlertCircle, Clock, RotateCcw, ShieldCheck } from 'lucide-react';
import type { AppEntry } from '../types/app';
import { formatRelativeTime } from '../lib/format';
import { AppCard } from './AppCard';

const FILTER_OPTIONS = [
  '全部',
  '实测可用',
  '近期更新',
  '热门高星',
  '模拟器',
  '实用工具',
  '影音阅读',
  '游戏移植',
] as const;

type FilterOption = (typeof FILTER_OPTIONS)[number];

interface DiscoverTabProps {
  apps: AppEntry[];
  generatedAt: string | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectApp: (app: AppEntry) => void;
}

function SkeletonCard() {
  return (
    <div className="flex animate-pulse items-center gap-3.5 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
      <div className="h-14 w-14 shrink-0 rounded-2xl bg-slate-200 dark:bg-zinc-800" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="h-4 w-28 rounded-md bg-slate-200 dark:bg-zinc-800" />
          <div className="h-4 w-14 rounded-full bg-slate-200 dark:bg-zinc-800" />
        </div>
        <div className="h-3 w-4/5 rounded-md bg-slate-100 dark:bg-zinc-800/70" />
        <div className="h-3 w-1/2 rounded-md bg-slate-100 dark:bg-zinc-800/70" />
      </div>
    </div>
  );
}

export function DiscoverTab({
  apps,
  generatedAt,
  loading,
  error,
  onRetry,
  onSelectApp,
}: DiscoverTabProps) {
  const [activeFilter, setActiveFilter] = useState<FilterOption>('全部');

  const filteredApps = useMemo(() => {
    const list = [...apps];
    switch (activeFilter) {
      case '全部':
        return list;
      case '实测可用':
        return list.filter((app) => app.compatibility === 'verified');
      case '近期更新':
        return list
          .filter((app) => Boolean(app.publishedAt))
          .sort((a, b) => {
            const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
            const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
            return tb - ta;
          });
      case '热门高星':
        return list.sort((a, b) => b.stars - a.stars);
      default:
        return list.filter((app) => app.category === activeFilter);
    }
  }, [apps, activeFilter]);

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-3 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
              IPAFetch
            </h1>
            <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
              去中心化 IPA 追踪与软件源聚合
            </p>
          </div>

          <div className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
            <Clock className="h-3 w-3 text-blue-500 dark:text-blue-400" />
            <span>{generatedAt ? formatRelativeTime(generatedAt) : '同步中'}</span>
          </div>
        </div>
      </header>

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-2.5">
        {FILTER_OPTIONS.map((option) => {
          const active = option === activeFilter;
          return (
            <button
              key={option}
              type="button"
              onClick={() => setActiveFilter(option)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                active
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:bg-blue-500 dark:text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800'
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>

      <section className="space-y-2.5 px-4 pt-1 pb-4">
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-zinc-100">
              索引加载失败
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              {error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-95 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-300">
              当前分类暂无收录应用
            </p>
            {activeFilter !== '全部' && (
              <button
                type="button"
                onClick={() => setActiveFilter('全部')}
                className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                查看全部应用
              </button>
            )}
          </div>
        ) : (
          filteredApps.map((app) => (
            <AppCard key={app.id} app={app} onClick={() => onSelectApp(app)} />
          ))
        )}
      </section>

      <footer className="px-5 pt-2 pb-6">
        <div className="flex items-start gap-2 rounded-2xl bg-slate-100/80 px-3.5 py-3 text-[11px] leading-relaxed text-slate-500 dark:bg-zinc-900/70 dark:text-zinc-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
          <p>仅索引开源项目 GitHub Releases 元数据，不托管商业砸壳 IPA。</p>
        </div>
      </footer>
    </div>
  );
}
