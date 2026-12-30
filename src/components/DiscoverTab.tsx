import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Clock,
  Compass,
  EyeOff,
  HardDrive,
  Layers,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Star,
  Tag,
  X,
} from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AppEntry,
  AppStoreApp,
  CompatibilityStatus,
  GitHubSearchRepo,
  TrackedRepo,
} from '../types/app';
import {
  buildUnifiedFeed,
  getDailyDateSeed,
  getFeedItemBlockKey,
  shuffleWithSeed,
  sortFeedDailyActive,
} from '../lib/feed';
import type { FeedItem } from '../lib/feed';
import { formatBytes, formatRelativeTime, formatStars } from '../lib/format';
import { exploreGitHubIpaRepos, sniffGitHubRepo } from '../lib/github';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import {
  ALL_OPEN_SOURCE_CHANNEL_IDS,
  OPEN_SOURCE_CHANNELS,
  loadSeenDiscoverIds,
  saveSeenDiscoverIds,
} from '../lib/storage';
import type { OpenSourceChannelId } from '../lib/storage';
import { AppIcon } from './AppIcon';
import { CompatBadge } from './CompatBadge';
import { DrmBadge } from './DrmBadge';

const PRIMARY_CATEGORIES = ['全部', '模拟器', '实用工具', '影音阅读', '游戏移植'] as const;
type PrimaryCategory = (typeof PRIMARY_CATEGORIES)[number];

type SourceFilter = 'all' | 'github' | 'repo' | 'custom';
type SortMode = 'daily' | 'latest' | 'popular' | 'random';

const COMPAT_WEIGHT: Record<CompatibilityStatus, number> = {
  verified: 0,
  playable: 1,
  untested: 2,
  issues: 3,
};

const BATCH_SIZE = 12;
const EXPLORE_MAX_PAGE = 10;

const EMPTY_DISCOVERED_APPS: AppEntry[] = [];

function getCompatWeight(item: FeedItem): number {
  if (item.isDiscovered) {
    return 2;
  }
  if (item.compatibility) {
    return COMPAT_WEIGHT[item.compatibility] ?? 2;
  }
  return 1.5;
}

function getTimeMs(iso: string | null): number {
  if (!iso) {
    return 0;
  }
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareByWeightStarsUpdated(a: FeedItem, b: FeedItem): number {
  const wa = getCompatWeight(a);
  const wb = getCompatWeight(b);
  if (wa !== wb) {
    return wa - wb;
  }
  if (b.stars !== a.stars) {
    return b.stars - a.stars;
  }
  return getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt);
}

function compareByUpdated(a: FeedItem, b: FeedItem): number {
  const diff = getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt);
  if (diff !== 0) {
    return diff;
  }
  return compareByWeightStarsUpdated(a, b);
}

interface DiscoverTabProps {
  apps: AppEntry[];
  discoveredApps?: AppEntry[];
  presetRepos: AltStoreRepoEntry[];
  customRepos: AltStoreRepoEntry[];
  generatedAt: string | null;
  refreshNonce?: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRetry: () => void;
  onRefresh: () => Promise<number | void>;
  onSelectApp: (app: AppEntry) => void;
  onSelectRepoApp: (app: AltStoreApp, repoName: string) => void;
  onSelectAppStoreApp?: (app: AppStoreApp) => void;
  onSelectTracked: (item: TrackedRepo) => void;
  onOpenGuide: () => void;
  onOpenNetworkSettings?: () => void;
  onOpenAppStoreSearch?: () => void;
  onOpenRepos?: () => void;
  enabledChannels?: OpenSourceChannelId[];
  onResetChannels?: () => void;
  blockedFeedIds?: string[];
  onUnblockFeedId?: (id: string) => void;
  onClearBlockedFeedIds?: () => void;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onToast: (msg: string) => void;
}

function SkeletonCard() {
  return (
    <div className="flex animate-pulse items-center gap-3.5 rounded-3xl border border-slate-200/70 bg-white/95 p-4 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/90">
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

function UnifiedFeedCard({
  item,
  onClick,
}: {
  item: FeedItem;
  onClick: () => void;
}) {
  const isGithub = item.kind === 'github';

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full w-full flex-col rounded-3xl border border-slate-200/70 bg-white/95 p-4 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
    >
      <div className="flex items-start gap-3.5">
        <AppIcon src={item.iconUrl} name={item.name} size="md" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-[16px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
              {item.name}
            </h3>
            {!item.isDiscovered && item.compatibility ? (
              <CompatBadge status={item.compatibility} compact />
            ) : item.isDiscovered ? (
              <span className="inline-flex max-w-[44%] shrink-0 items-center gap-1 truncate rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25">
                <Compass className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{item.sourceLabel}</span>
              </span>
            ) : (
              <span
                className={`inline-flex max-w-[44%] shrink-0 items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                  item.isCustomRepo
                    ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25'
                    : 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/25'
                }`}
              >
                <Layers className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{item.sourceLabel}</span>
              </span>
            )}
          </div>

          <p className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-slate-500 dark:text-zinc-400">
            {item.description || '暂无应用简介'}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            <span className="inline-flex max-w-[140px] items-center gap-1 truncate rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
              <Tag className="h-3 w-3 shrink-0 opacity-70" />
              <span className="truncate">{item.version || '未知版本'}</span>
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 opacity-70" />
              {formatRelativeTime(item.updatedAt)}
            </span>

            {isGithub ? (
              <span className="inline-flex items-center gap-1">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                {formatStars(item.stars)}
              </span>
            ) : item.size > 0 ? (
              <span className="inline-flex items-center gap-1">
                <HardDrive className="h-3 w-3 opacity-70" />
                {formatBytes(item.size)}
              </span>
            ) : null}

            <DrmBadge kind={isGithub ? 'open-source' : 'third-party'} compact />
          </div>
        </div>
      </div>
    </button>
  );
}

export function DiscoverTab({
  apps,
  discoveredApps = EMPTY_DISCOVERED_APPS,
  presetRepos,
  customRepos,
  generatedAt,
  refreshNonce = 0,
  loading,
  refreshing,
  error,
  onRetry,
  onRefresh,
  onSelectApp,
  onSelectRepoApp,
  onSelectTracked,
  onOpenAppStoreSearch,
  onOpenRepos,
  onOpenNetworkSettings,
  enabledChannels = ALL_OPEN_SOURCE_CHANNEL_IDS,
  onResetChannels,
  blockedFeedIds = [],
  onUnblockFeedId,
  onClearBlockedFeedIds,
  backHandlerRef,
  onToast,
}: DiscoverTabProps) {
  const [category, setCategory] = useState<PrimaryCategory>('全部');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('daily');
  const [menuOpen, setMenuOpen] = useState(false);
  const [blockedModalOpen, setBlockedModalOpen] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => (Date.now() & 0xfffffff) || 1);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const [seenIds, setSeenIds] = useState<string[]>(() => loadSeenDiscoverIds());
  const [drawExcludeIds, setDrawExcludeIds] = useState<string[]>([]);
  const seenIdsRef = useRef<string[]>(seenIds);
  const filteredPoolRef = useRef<FeedItem[]>([]);

  useEffect(() => {
    seenIdsRef.current = seenIds;
    saveSeenDiscoverIds(seenIds);
  }, [seenIds]);

  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (blockedModalOpen) {
        setBlockedModalOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      backHandlerRef.current = null;
    };
  }, [backHandlerRef, blockedModalOpen, menuOpen]);

  // 本地懒加载与 GitHub 实时探索流状态
  const localSentinelRef = useRef<HTMLDivElement>(null);
  const exploreSentinelRef = useRef<HTMLDivElement>(null);
  const exploreLoadingRef = useRef(false);
  const [exploreItems, setExploreItems] = useState<GitHubSearchRepo[]>([]);
  const [explorePage, setExplorePage] = useState(0);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreHasMore, setExploreHasMore] = useState(true);
  const [exploreRateLimited, setExploreRateLimited] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);
  const [sniffingRepo, setSniffingRepo] = useState<string | null>(null);

  const bumpShuffleSeed = useCallback(() => {
    const pool = filteredPoolRef.current;
    const poolKeys = pool.map((item) => getFeedItemBlockKey(item));
    const currentSeen = new Set(seenIdsRef.current);
    const unseenCount = poolKeys.filter((k) => !currentSeen.has(k)).length;

    if (poolKeys.length > 0 && unseenCount === 0) {
      const poolKeySet = new Set(poolKeys);
      setSeenIds((prev) => prev.filter((id) => !poolKeySet.has(id)));
      setDrawExcludeIds([]);
      onToast('已看完本轮推荐，已为你开启新一轮');
    } else {
      setDrawExcludeIds([...seenIdsRef.current]);
    }
    setShuffleSeed((prev) => ((prev + 1) ^ Date.now()) >>> 0 || 1);
  }, [onToast]);

  const resetFilters = useCallback(() => {
    setCategory('全部');
    setSourceFilter('all');
    setVerifiedOnly(false);
    setSortMode('daily');
  }, []);

  const hasNonDefaultFilters =
    category !== '全部' || sourceFilter !== 'all' || verifiedOnly || sortMode !== 'daily';

  const performDiscoverRefresh = useCallback(async () => {
    if (sortMode === 'random') {
      bumpShuffleSeed();
    }
    await Promise.resolve(onRefresh());
  }, [sortMode, bumpShuffleSeed, onRefresh]);

  const pull = usePullToRefresh({
    onRefresh: performDiscoverRefresh,
    externalRefreshing: refreshing,
    thresholdPx: 52,
    maxPullPx: 76,
    damping: 0.52,
  });

  const handleTriggerRefresh = useCallback(() => {
    if (pull.isRefreshing) return;
    void pull.triggerRefresh();
  }, [pull]);

  const unifiedFeed = useMemo(
    () => buildUnifiedFeed(apps, presetRepos, customRepos, discoveredApps),
    [apps, presetRepos, customRepos, discoveredApps]
  );

  const isPartialChannels =
    enabledChannels.length > 0 && enabledChannels.length < OPEN_SOURCE_CHANNELS.length;

  const channelAllowedCategories = useMemo(() => {
    const allowed = new Set<string>();
    for (const channel of OPEN_SOURCE_CHANNELS) {
      if (enabledChannels.includes(channel.id)) {
        for (const cat of channel.categories) {
          allowed.add(cat);
        }
      }
    }
    return allowed;
  }, [enabledChannels]);

  const channelFilteredFeed = useMemo(() => {
    if (!isPartialChannels) {
      return unifiedFeed;
    }
    return unifiedFeed.filter((item) => {
      if (item.kind !== 'github') {
        return true;
      }
      return item.category ? channelAllowedCategories.has(item.category) : true;
    });
  }, [unifiedFeed, isPartialChannels, channelAllowedCategories]);

  const existingRepoSet = useMemo(() => {
    const set = new Set(apps.map((app) => app.repo.toLowerCase()));
    for (const app of discoveredApps) {
      if (app.repo) {
        set.add(app.repo.toLowerCase());
      }
    }
    return set;
  }, [apps, discoveredApps]);

  useEffect(() => {
    if (sourceFilter === 'custom' && customRepos.length === 0) {
      setSourceFilter('all');
    }
  }, [sourceFilter, customRepos.length]);

  const blockedSet = useMemo(
    () => new Set(blockedFeedIds.map((id) => id.trim().toLowerCase())),
    [blockedFeedIds]
  );

  const blockedItemLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of unifiedFeed) {
      const key = getFeedItemBlockKey(item);
      if (!map.has(key)) {
        map.set(key, item.name);
      }
    }
    return map;
  }, [unifiedFeed]);

  const unblockedFeed = useMemo(() => {
    if (blockedSet.size === 0) {
      return channelFilteredFeed;
    }
    return channelFilteredFeed.filter((item) => !blockedSet.has(getFeedItemBlockKey(item)));
  }, [channelFilteredFeed, blockedSet]);

  const filteredPool = useMemo(() => {
    let items = unblockedFeed;

    if (category !== '全部') {
      items = items.filter((item) => item.category === category);
    }

    if (sourceFilter === 'github') {
      items = items.filter((item) => item.kind === 'github' && !item.isDiscovered);
    } else if (sourceFilter === 'repo') {
      items = items.filter((item) => item.kind === 'repoApp');
    } else if (sourceFilter === 'custom') {
      items = items.filter((item) => item.isCustomRepo);
    }

    if (verifiedOnly) {
      items = items.filter((item) => item.compatibility === 'verified');
    }

    return items;
  }, [unblockedFeed, category, sourceFilter, verifiedOnly]);

  useEffect(() => {
    filteredPoolRef.current = filteredPool;
  }, [filteredPool]);

  const filteredItems = useMemo(() => {
    switch (sortMode) {
      case 'daily':
        return sortFeedDailyActive(filteredPool, Date.now(), getDailyDateSeed(), refreshNonce);
      case 'latest':
        return [...filteredPool].sort(compareByUpdated);
      case 'popular':
        return [...filteredPool].sort(compareByWeightStarsUpdated);
      case 'random': {
        if (drawExcludeIds.length === 0) {
          return shuffleWithSeed(filteredPool, shuffleSeed);
        }
        const excludeSet = new Set(drawExcludeIds);
        const unseen = filteredPool.filter((item) => !excludeSet.has(getFeedItemBlockKey(item)));
        const seen = filteredPool.filter((item) => excludeSet.has(getFeedItemBlockKey(item)));
        if (unseen.length === 0) {
          return shuffleWithSeed(filteredPool, shuffleSeed);
        }
        return [...shuffleWithSeed(unseen, shuffleSeed), ...shuffleWithSeed(seen, shuffleSeed + 17)];
      }
    }
  }, [filteredPool, sortMode, shuffleSeed, refreshNonce, drawExcludeIds]);

  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [category, sourceFilter, verifiedOnly, sortMode, shuffleSeed]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  // 随机探索模式下记录本轮已展示项目 ID，避免重复抽牌
  useEffect(() => {
    if (sortMode !== 'random' || loading || error || displayedItems.length === 0) {
      return;
    }
    const newKeys = displayedItems.map((item) => getFeedItemBlockKey(item));
    setSeenIds((prev) => {
      const existing = new Set(prev);
      let changed = false;
      const next = [...prev];
      for (const k of newKeys) {
        if (!existing.has(k)) {
          existing.add(k);
          next.push(k);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sortMode, loading, error, displayedItems]);

  const hasMoreLocal = visibleCount < filteredItems.length;
  const localComplete = !loading && !error && !hasMoreLocal;
  const showExploreStream =
    localComplete && category === '全部' && sourceFilter === 'all' && !verifiedOnly;

  useEffect(() => {
    if (loading || error || !hasMoreLocal) return;
    const node = localSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(prev + BATCH_SIZE, filteredItems.length));
        }
      },
      { rootMargin: '240px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, error, hasMoreLocal, filteredItems.length]);

  const loadNextExplorePage = useCallback(async () => {
    if (
      exploreLoadingRef.current ||
      exploreRateLimited ||
      !exploreHasMore ||
      explorePage >= EXPLORE_MAX_PAGE
    ) {
      return;
    }

    const nextPage = explorePage + 1;
    exploreLoadingRef.current = true;
    setExploreLoading(true);
    setExploreError(null);

    try {
      const result = await exploreGitHubIpaRepos(nextPage, 10);
      if (result.rateLimited) {
        setExploreRateLimited(true);
        setExploreHasMore(false);
        return;
      }

      setExplorePage(nextPage);
      setExploreHasMore(result.hasMore && nextPage < EXPLORE_MAX_PAGE);
      setExploreItems((prev) => {
        const seen = new Set(prev.map((repo) => repo.fullName.toLowerCase()));
        const additions: GitHubSearchRepo[] = [];
        for (const repo of result.items) {
          const key = repo.fullName.toLowerCase();
          if (existingRepoSet.has(key) || seen.has(key)) {
            continue;
          }
          seen.add(key);
          additions.push(repo);
        }
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '加载 GitHub 实时探索流失败';
      setExploreError(message);
    } finally {
      exploreLoadingRef.current = false;
      setExploreLoading(false);
    }
  }, [exploreHasMore, explorePage, exploreRateLimited, existingRepoSet]);

  useEffect(() => {
    if (
      !showExploreStream ||
      !exploreHasMore ||
      exploreRateLimited ||
      exploreLoading ||
      exploreError ||
      explorePage >= EXPLORE_MAX_PAGE
    ) {
      return;
    }
    const node = exploreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadNextExplorePage();
        }
      },
      { rootMargin: '240px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [
    showExploreStream,
    exploreHasMore,
    exploreRateLimited,
    exploreLoading,
    exploreError,
    explorePage,
    loadNextExplorePage,
  ]);

  const handleSelectExploreRepo = useCallback(
    async (repo: GitHubSearchRepo) => {
      if (sniffingRepo) return;
      setSniffingRepo(repo.fullName);
      try {
        const tracked = await sniffGitHubRepo(repo.fullName);
        onSelectTracked(tracked);
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : '';
        if (rawMessage.includes('未发现') || rawMessage.includes('安装包')) {
          onToast('该仓库最近发行版暂未提供 IPA，可前往 GitHub 查看');
        } else {
          onToast(rawMessage || '暂时无法嗅探该仓库，请稍后重试');
        }
      } finally {
        setSniffingRepo(null);
      }
    },
    [onSelectTracked, onToast, sniffingRepo]
  );

  const visibleExploreItems = useMemo(() => {
    return exploreItems.filter((repo) => !existingRepoSet.has(repo.fullName.toLowerCase()));
  }, [exploreItems, existingRepoSet]);

  const handleSelectFeedItem = useCallback(
    (item: FeedItem) => {
      if (item.kind === 'github' && item.catalogApp) {
        onSelectApp(item.catalogApp);
      } else if (item.kind === 'repoApp' && item.repoApp) {
        onSelectRepoApp(item.repoApp, item.repoName || item.sourceLabel);
      }
    },
    [onSelectApp, onSelectRepoApp]
  );

  const indicatorHeight = pull.isRefreshing ? 44 : pull.pullDistance;
  const pullStatusText = pull.isRefreshing
    ? '正在刷新...'
    : pull.hasTriggeredThreshold
      ? '松开立即刷新'
      : '下拉刷新';

  const hasExtraMenu = Boolean(
    onOpenAppStoreSearch || onOpenRepos || onOpenNetworkSettings || onUnblockFeedId
  );

  return (
    <div
      className="flex flex-col"
      data-discover-root="true"
      data-pull-state={pull.isRefreshing ? 'refreshing' : pull.isPulling ? 'pulling' : 'idle'}
      {...pull.bindTouch}
    >
      <div
        aria-live="polite"
        data-discover-pull-indicator="true"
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

      <header className="relative px-4 pt-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="whitespace-nowrap text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-zinc-50">
              发现
            </h1>
            {!loading && !error && (
              <span className="truncate text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                {generatedAt ? `同步于 ${formatRelativeTime(generatedAt)}` : '同步中'}
              </span>
            )}
          </div>

          <div data-header-actions="true" className="relative flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleTriggerRefresh}
              disabled={refreshing}
              aria-label="刷新应用列表"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-100 hover:text-slate-900 active:scale-95 disabled:opacity-70 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-blue-500 dark:text-blue-400 ${
                  refreshing ? 'animate-spin' : ''
                }`}
              />
            </button>

            {hasExtraMenu && (
              <>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="更多发现入口"
                  aria-expanded={menuOpen}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-100 hover:text-slate-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>

                {menuOpen && (
                  <>
                    <div
                      aria-hidden="true"
                      className="fixed inset-0 z-30"
                      onClick={() => setMenuOpen(false)}
                    />
                    <div
                      role="menu"
                      className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-900/95"
                    >
                      {onOpenAppStoreSearch && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenAppStoreSearch();
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <span>检索商业目录</span>
                        </button>
                      )}
                      {onOpenRepos && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenRepos();
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <span>导入外部源</span>
                        </button>
                      )}
                      {onOpenNetworkSettings && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenNetworkSettings();
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <span>网络与下载设置</span>
                        </button>
                      )}
                      {onUnblockFeedId && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            setBlockedModalOpen(true);
                          }}
                          className="flex w-full items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <span className="flex items-center gap-1.5">
                            <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                            <span>已屏蔽项目</span>
                          </span>
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                            {blockedFeedIds.length}
                          </span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      {/* 第一层：固定主分类分段控件 */}
      <div className="px-4 pt-1 pb-2">
        <div
          role="tablist"
          aria-label="应用分类"
          className="grid grid-cols-5 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-zinc-900"
        >
          {PRIMARY_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`whitespace-nowrap rounded-xl px-0.5 py-1.5 text-center text-[11px] font-semibold transition active:scale-[0.97] min-[390px]:px-1 min-[390px]:text-xs ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* 第二层：单行组合筛选与排序栏 */}
      <div className="px-4 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="来源筛选"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="h-8 max-w-[108px] shrink-0 rounded-full border-0 bg-white px-2 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 min-[390px]:max-w-[124px] min-[390px]:px-2.5"
            >
              <option value="all">全部来源</option>
              <option value="github">GitHub 精选</option>
              <option value="repo">软件源应用</option>
              {customRepos.length > 0 && <option value="custom">我的软件源</option>}
            </select>

            <button
              type="button"
              aria-pressed={verifiedOnly}
              onClick={() => setVerifiedOnly((prev) => !prev)}
              className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold transition active:scale-95 ${
                verifiedOnly
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:bg-blue-500'
                  : 'bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800'
              }`}
            >
              实测可用
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {sortMode === 'random' && (
              <button
                type="button"
                onClick={bumpShuffleSeed}
                aria-label="换一批"
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 text-[11px] font-semibold text-blue-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-blue-50 active:scale-95 dark:bg-zinc-900 dark:text-blue-400 dark:ring-zinc-800 dark:hover:bg-zinc-800"
              >
                <Shuffle className="h-3 w-3 shrink-0" />
                <span className="hidden min-[390px]:inline">换一批</span>
              </button>
            )}

            <select
              aria-label="排序方式"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="h-8 shrink-0 rounded-full border-0 bg-white px-2 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800 min-[390px]:px-2.5"
            >
              <option value="daily">每日活跃</option>
              <option value="latest">最新发布</option>
              <option value="popular">热门高星</option>
              <option value="random">随机探索</option>
            </select>
          </div>
        </div>

        {(isPartialChannels || hasNonDefaultFilters) && !loading && !error && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              {isPartialChannels && (
                <button
                  type="button"
                  onClick={onResetChannels}
                  className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                >
                  已筛选频道 · 恢复全选
                </button>
              )}
              <span>共 {filteredItems.length} 款</span>
            </div>
            {hasNonDefaultFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-semibold text-blue-600 transition hover:underline dark:text-blue-400"
              >
                重置筛选
              </button>
            )}
          </div>
        )}
      </div>

      <section className="grid grid-cols-1 gap-3.5 px-4 pt-1 pb-4 md:grid-cols-2 xl:grid-cols-3">
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : error ? (
          <div className="col-span-full rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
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
        ) : filteredItems.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-300">
              当前筛选条件下暂无匹配应用
            </p>
            {hasNonDefaultFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                清空筛选
              </button>
            )}
          </div>
        ) : (
          <>
            {displayedItems.map((item) => (
              <UnifiedFeedCard
                key={item.id}
                item={item}
                onClick={() => handleSelectFeedItem(item)}
              />
            ))}

            {hasMoreLocal && (
              <div ref={localSentinelRef} className="col-span-full pt-1 pb-2 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((prev) => Math.min(prev + BATCH_SIZE, filteredItems.length))
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-100 hover:text-slate-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800"
                >
                  <span>展开更多，剩余 {filteredItems.length - visibleCount} 款</span>
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {showExploreStream && (
        <section className="space-y-3 px-4 pt-2 pb-4">
          <div className="flex items-center gap-2 pt-1">
            <div className="h-px flex-1 bg-slate-200/80 dark:bg-zinc-800" />
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              <Compass className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
              <span>继续下滑探索更多开源 iOS / IPA 项目</span>
            </div>
            <div className="h-px flex-1 bg-slate-200/80 dark:bg-zinc-800" />
          </div>

          {visibleExploreItems.length > 0 && (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {visibleExploreItems.map((repo) => {
                const isSniffing = sniffingRepo === repo.fullName;
                return (
                  <button
                    key={`${repo.id}-${repo.fullName}`}
                    type="button"
                    disabled={Boolean(sniffingRepo)}
                    onClick={() => void handleSelectExploreRepo(repo)}
                    className="group flex h-full w-full flex-col rounded-3xl border border-slate-200/70 bg-white/95 p-4 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] disabled:cursor-wait disabled:opacity-80 dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
                  >
                    <div className="flex items-start gap-3.5">
                      <AppIcon src={repo.avatarUrl} name={repo.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-[16px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
                            {repo.name}
                          </h3>
                          {isSniffing ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              解析中
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                              实时探索
                            </span>
                          )}
                        </div>

                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                          {repo.fullName}
                        </p>

                        <p className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-slate-500 dark:text-zinc-400">
                          {repo.description || '暂无项目简介'}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                          <span className="inline-flex items-center gap-1">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {formatStars(repo.stars)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 opacity-70" />
                            {formatRelativeTime(repo.updatedAt)}
                          </span>
                          {repo.language && (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                              {repo.language}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {exploreRateLimited && (
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-3.5 text-xs leading-relaxed text-amber-800 dark:border-amber-500/25 dark:bg-amber-950/30 dark:text-amber-200">
              当前 GitHub 公共接口访问已达频率上限，稍后再试或部署自有网关配置 Token 即可放宽限额
            </div>
          )}

          {exploreError && !exploreRateLimited && (
            <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800">
              <p className="text-xs text-slate-500 dark:text-zinc-400">{exploreError}</p>
              <button
                type="button"
                onClick={() => void loadNextExplorePage()}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <RotateCcw className="h-3 w-3" />
                <span>重试加载</span>
              </button>
            </div>
          )}

          {!exploreRateLimited && exploreHasMore && (
            <div ref={exploreSentinelRef} className="pt-1 pb-2 text-center">
              {exploreLoading ? (
                <div className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 dark:text-blue-400" />
                  <span>正在探索 GitHub 开源项目...</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadNextExplorePage()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/80 transition hover:bg-slate-100 hover:text-slate-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800"
                >
                  <Compass className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                  <span>加载更多</span>
                </button>
              )}
            </div>
          )}

          {!exploreRateLimited && !exploreHasMore && visibleExploreItems.length > 0 && (
            <p className="py-2 text-center text-[11px] font-medium text-slate-400 dark:text-zinc-500">
              已展示本轮全部探索结果
            </p>
          )}
        </section>
      )}

      <footer className="px-4 pt-2 pb-6">
        <div className="flex items-start gap-2 rounded-2xl bg-slate-100/80 px-3.5 py-3 text-[11px] leading-relaxed text-slate-500 dark:bg-zinc-900/70 dark:text-zinc-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
          <p>
            仅索引开源项目元数据、公开 AltStore 源与 GitHub Releases 直链，不托管任何商业砸壳 IPA。
          </p>
        </div>
      </footer>

      {/* 已屏蔽项目管理弹窗 */}
      {blockedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setBlockedModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="blocked-modal-title"
            style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
            className="flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-2">
              <h2
                id="blocked-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                已屏蔽项目
              </h2>
              <button
                type="button"
                onClick={() => setBlockedModalOpen(false)}
                aria-label="关闭已屏蔽列表"
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1 shrink-0 text-xs text-slate-500 dark:text-zinc-400">
              屏蔽仅影响发现页推荐，搜索页仍可正常查找。
            </p>

            {blockedFeedIds.length === 0 ? (
              <div className="mt-5 rounded-2xl bg-slate-50 px-4 py-8 text-center text-xs text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400">
                当前没有已屏蔽的项目
              </div>
            ) : (
              <>
                <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-0.5">
                  {blockedFeedIds.map((blockId) => {
                    const displayName = blockedItemLabelMap.get(blockId) || blockId;
                    return (
                      <div
                        key={blockId}
                        className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70 dark:bg-zinc-800/70 dark:ring-zinc-700/70"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                            {displayName}
                          </div>
                          {displayName !== blockId && (
                            <div className="truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
                              {blockId}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onUnblockFeedId?.(blockId)}
                          className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-600 ring-1 ring-slate-200 transition hover:bg-blue-50 active:scale-95 dark:bg-zinc-900 dark:text-blue-400 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                        >
                          恢复
                        </button>
                      </div>
                    );
                  })}
                </div>

                {onClearBlockedFeedIds && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearBlockedFeedIds();
                      setBlockedModalOpen(false);
                    }}
                    className="mt-4 w-full shrink-0 rounded-xl bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.99] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    全部恢复推荐
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
