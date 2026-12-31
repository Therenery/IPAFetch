import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import {
  Check,
  ChevronUp,
  Code2,
  Compass,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreRepoEntry,
  AppEntry,
  AppStoreApp,
  AppStoreCountry,
  ExternalSearchTemplate,
  GitHubSearchRepo,
  TrackedRepo,
} from '../types/app';
import { compareVersionsDesc } from '../lib/collision';
import { normalizeAppKey } from '../lib/feed';
import { formatBytes, formatStars } from '../lib/format';
import {
  filterReposWithIpaPrecheck,
  hasSufficientGitHubQuotaForPrecheck,
  searchGitHubIpaRepos,
  sniffGitHubRepo,
} from '../lib/github';
import { APP_STORE_COUNTRIES, APP_STORE_GENRES, fetchAppStoreTop, searchAppStore } from '../lib/itunes';
import type { AppStoreGenre } from '../lib/itunes';
import { AppIcon } from './AppIcon';
import { CompatBadge } from './CompatBadge';
import { DrmBadge } from './DrmBadge';

type SearchMode = 'local' | 'appStore';

interface SearchTabProps {
  apps: AppEntry[];
  discoveredApps?: AppEntry[];
  allRepos: AltStoreRepoEntry[];
  tracked: TrackedRepo[];
  onSelectApp: (app: AppEntry) => void;
  onSelectRepoApp: (app: AltStoreApp, repoName: string) => void;
  onSelectAppStoreApp: (app: AppStoreApp) => void;
  onSelectTracked: (item: TrackedRepo) => void;
  onTrackRepo: (repo: TrackedRepo) => void;
  trackedRepoNames: Set<string>;
  onTrackAppStore?: (app: AppStoreApp) => void;
  trackedAppStoreIds?: Set<string>;
  searchTemplates: ExternalSearchTemplate[];
  onAddTemplate: (tpl: ExternalSearchTemplate) => void;
  onRemoveTemplate: (id: string) => void;
  onToast: (msg: string) => void;
  modeSignal?: { mode: SearchMode; seq: number };
}

const SUGGESTIONS = ['模拟器', '影音阅读', '实用工具', '游戏移植'];

const EMPTY_DISCOVERED_APPS: AppEntry[] = [];

interface RepoAppMatch {
  key: string;
  repoName: string;
  app: AltStoreApp;
}

interface UnifiedSearchItem {
  key: string;
  name: string;
  description: string;
  iconUrl?: string;
  version: string;
  primaryKind: 'catalog' | 'tracked' | 'discovered' | 'repoApp';
  catalogApp?: AppEntry;
  discoveredApp?: AppEntry;
  trackedItem?: TrackedRepo;
  repoItems: RepoAppMatch[];
}

export function SearchTab({
  apps,
  discoveredApps = EMPTY_DISCOVERED_APPS,
  allRepos,
  tracked,
  onSelectApp,
  onSelectRepoApp,
  onSelectAppStoreApp,
  onSelectTracked,
  onTrackRepo,
  trackedRepoNames,
  onTrackAppStore,
  trackedAppStoreIds,
  searchTemplates,
  onAddTemplate,
  onRemoveTemplate,
  onToast,
  modeSignal,
}: SearchTabProps) {
  const [searchMode, setSearchMode] = useState<SearchMode>('local');

  useEffect(() => {
    if (modeSignal && modeSignal.seq > 0) {
      setSearchMode(modeSignal.mode);
    }
  }, [modeSignal]);
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<GitHubSearchRepo[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const [sniffingRepo, setSniffingRepo] = useState<string | null>(null);
  const [ipaOnly, setIpaOnly] = useState(false);
  const [ipaQuotaReason, setIpaQuotaReason] = useState('');
  const [ipaQuotaRecommended, setIpaQuotaRecommended] = useState(false);
  const [precheckLoading, setPrecheckLoading] = useState(false);
  const [precheckProgress, setPrecheckProgress] = useState<{ checked: number; total: number } | null>(null);
  const [precheckItems, setPrecheckItems] = useState<GitHubSearchRepo[] | null>(null);
  const [precheckMeta, setPrecheckMeta] = useState<{
    filteredOutCount: number;
    rateLimited: boolean;
    uncheckedCount: number;
  } | null>(null);
  const precheckSeqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void hasSufficientGitHubQuotaForPrecheck().then(({ recommended, reason }) => {
      if (cancelled) return;
      setIpaQuotaRecommended(recommended);
      setIpaQuotaReason(reason);
      setIpaOnly(recommended);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const runIpaPrecheck = useCallback(async (repos: GitHubSearchRepo[]) => {
    const seq = ++precheckSeqRef.current;
    if (repos.length === 0) {
      setPrecheckItems([]);
      setPrecheckMeta(null);
      setPrecheckLoading(false);
      setPrecheckProgress(null);
      return;
    }
    setPrecheckLoading(true);
    setPrecheckProgress({ checked: 0, total: repos.length });
    setPrecheckMeta(null);
    try {
      const res = await filterReposWithIpaPrecheck(repos, {
        concurrency: 4,
        onProgress: (checked, total) => {
          if (seq === precheckSeqRef.current) {
            setPrecheckProgress({ checked, total });
          }
        },
        isCancelled: () => seq !== precheckSeqRef.current,
      });
      if (seq !== precheckSeqRef.current) return;
      setPrecheckItems(res.items);
      setPrecheckMeta({
        filteredOutCount: res.filteredOutCount,
        rateLimited: res.rateLimited,
        uncheckedCount: res.uncheckedCount,
      });
    } finally {
      if (seq === precheckSeqRef.current) {
        setPrecheckLoading(false);
        setPrecheckProgress(null);
      }
    }
  }, []);

  // App Store 全量检索与榜单状态
  const [storeCountry, setStoreCountry] = useState<AppStoreCountry>('cn');
  const [storeGenre, setStoreGenre] = useState<AppStoreGenre>('all');
  const [chartItems, setChartItems] = useState<AppStoreApp[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const chartReqIdRef = useRef(0);
  const [storeQuery, setStoreQuery] = useState('');
  const [storeResults, setStoreResults] = useState<AppStoreApp[]>([]);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [storeSearchedTerm, setStoreSearchedTerm] = useState<string | null>(null);
  const storeReqIdRef = useRef(0);
  const storeDebounceRef = useRef<number | null>(null);

  const [showAddTemplate, setShowAddTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplUrl, setTplUrl] = useState('');
  const [tplError, setTplError] = useState<string | null>(null);

  const trimmedQuery = query.trim();
  const trimmedStoreQuery = storeQuery.trim();

  const executeStoreSearch = useCallback(async (term: string, country: AppStoreCountry) => {
    const cleaned = term.trim();
    if (!cleaned) {
      storeReqIdRef.current += 1;
      setStoreResults([]);
      setStoreError(null);
      setStoreSearchedTerm(null);
      setStoreLoading(false);
      return;
    }

    const reqId = ++storeReqIdRef.current;
    setStoreLoading(true);
    setStoreError(null);
    setStoreSearchedTerm(cleaned);

    try {
      const results = await searchAppStore(cleaned, country, 25);
      if (reqId !== storeReqIdRef.current) return;
      setStoreResults(results);
    } catch (err) {
      if (reqId !== storeReqIdRef.current) return;
      const message =
        err instanceof Error ? err.message : 'App Store 检索失败，请稍后重试';
      setStoreError(message);
      setStoreResults([]);
    } finally {
      if (reqId === storeReqIdRef.current) {
        setStoreLoading(false);
      }
    }
  }, []);

  const loadChart = useCallback(async (country: AppStoreCountry, genre: AppStoreGenre) => {
    const reqId = ++chartReqIdRef.current;
    setChartLoading(true);
    setChartError(null);
    try {
      const list = await fetchAppStoreTop(country, 100, false, genre);
      if (reqId !== chartReqIdRef.current) return;
      setChartItems(list);
    } catch (err) {
      if (reqId !== chartReqIdRef.current) return;
      setChartError(err instanceof Error ? err.message : '无法加载商业目录榜单');
      setChartItems([]);
    } finally {
      if (reqId === chartReqIdRef.current) {
        setChartLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (searchMode !== 'appStore' || trimmedStoreQuery) return;
    void loadChart(storeCountry, storeGenre);
  }, [searchMode, storeCountry, storeGenre, trimmedStoreQuery, loadChart]);

  useEffect(() => {
    if (searchMode !== 'appStore') return;

    if (storeDebounceRef.current !== null) {
      window.clearTimeout(storeDebounceRef.current);
      storeDebounceRef.current = null;
    }

    if (!trimmedStoreQuery) {
      storeReqIdRef.current += 1;
      setStoreResults([]);
      setStoreError(null);
      setStoreSearchedTerm(null);
      setStoreLoading(false);
      return;
    }

    storeDebounceRef.current = window.setTimeout(() => {
      storeDebounceRef.current = null;
      void executeStoreSearch(trimmedStoreQuery, storeCountry);
    }, 450);

    return () => {
      if (storeDebounceRef.current !== null) {
        window.clearTimeout(storeDebounceRef.current);
        storeDebounceRef.current = null;
      }
    };
  }, [searchMode, trimmedStoreQuery, storeCountry, executeStoreSearch]);

  const handleManualStoreSearch = () => {
    if (storeDebounceRef.current !== null) {
      window.clearTimeout(storeDebounceRef.current);
      storeDebounceRef.current = null;
    }
    if (!trimmedStoreQuery) {
      onToast('请输入要检索的应用关键词');
      return;
    }
    void executeStoreSearch(trimmedStoreQuery, storeCountry);
  };

  const totalRepoAppsCount = useMemo(
    () => allRepos.reduce((sum, repo) => sum + repo.apps.length, 0),
    [allRepos]
  );

  const { catalogMatches, discoveredMatches, repoMatches, trackedMatches } = useMemo(() => {
    if (!trimmedQuery) {
      return {
        catalogMatches: [] as AppEntry[],
        discoveredMatches: [] as AppEntry[],
        repoMatches: [] as RepoAppMatch[],
        trackedMatches: [] as TrackedRepo[],
      };
    }

    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);

    const matchedCatalog = apps.filter((app) => {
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

    const catalogRepos = new Set(
      apps.map((app) => (app.repo || '').trim().toLowerCase()).filter(Boolean)
    );
    const catalogNames = new Set(
      apps.map((app) => normalizeAppKey(app.name)).filter(Boolean)
    );

    const matchedDiscovered = discoveredApps.filter((app) => {
      const repoKey = (app.repo || '').trim().toLowerCase();
      const nameKey = normalizeAppKey(app.name);
      if ((repoKey && catalogRepos.has(repoKey)) || (nameKey && catalogNames.has(nameKey))) {
        return false;
      }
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

    const matchedRepoApps: RepoAppMatch[] = [];
    for (const repo of allRepos) {
      for (const app of repo.apps) {
        const haystack = [
          app.name,
          app.developerName,
          app.localizedDescription,
          app.bundleIdentifier,
          repo.name,
        ]
          .join(' ')
          .toLowerCase();
        if (tokens.every((token) => haystack.includes(token))) {
          matchedRepoApps.push({
            key: `${repo.id}:${app.bundleIdentifier}:${app.name}`,
            repoName: repo.name,
            app,
          });
        }
      }
    }

    const matchedTracked = tracked.filter((item) => {
      const haystack = [item.name, item.repo, item.description].join(' ').toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });

    return {
      catalogMatches: matchedCatalog,
      discoveredMatches: matchedDiscovered,
      repoMatches: matchedRepoApps,
      trackedMatches: matchedTracked,
    };
  }, [apps, discoveredApps, allRepos, tracked, trimmedQuery]);

  const unifiedMatches = useMemo(() => {
    const groups: UnifiedSearchItem[] = [];
    const byBundleId = new Map<string, UnifiedSearchItem>();
    const byNameKey = new Map<string, UnifiedSearchItem>();

    const findExisting = (name: string, bundleId?: string): UnifiedSearchItem | undefined => {
      const bKey = (bundleId || '').trim().toLowerCase();
      if (bKey && byBundleId.has(bKey)) return byBundleId.get(bKey);
      const nKey = normalizeAppKey(name);
      if (nKey && byNameKey.has(nKey)) return byNameKey.get(nKey);
      return undefined;
    };

    const register = (group: UnifiedSearchItem, name: string, bundleId?: string) => {
      const bKey = (bundleId || '').trim().toLowerCase();
      if (bKey && !byBundleId.has(bKey)) byBundleId.set(bKey, group);
      const nKey = normalizeAppKey(name);
      if (nKey && !byNameKey.has(nKey)) byNameKey.set(nKey, group);
    };

    for (const app of catalogMatches) {
      const existing = findExisting(app.name);
      if (existing) {
        if (!existing.catalogApp) existing.catalogApp = app;
        register(existing, app.name);
      } else {
        const group: UnifiedSearchItem = {
          key: `unified:catalog:${app.id}`,
          name: app.name,
          description: app.description || '',
          iconUrl: app.iconUrl,
          version: app.version || '',
          primaryKind: 'catalog',
          catalogApp: app,
          repoItems: [],
        };
        groups.push(group);
        register(group, app.name);
      }
    }

    for (const item of trackedMatches) {
      const existing = findExisting(item.name);
      if (existing) {
        if (!existing.trackedItem) existing.trackedItem = item;
        if (!existing.iconUrl && item.iconUrl) existing.iconUrl = item.iconUrl;
        register(existing, item.name);
      } else {
        const group: UnifiedSearchItem = {
          key: `unified:tracked:${item.id}`,
          name: item.name,
          description: item.description || '',
          iconUrl: item.iconUrl,
          version: item.version || '',
          primaryKind: 'tracked',
          trackedItem: item,
          repoItems: [],
        };
        groups.push(group);
        register(group, item.name);
      }
    }

    for (const app of discoveredMatches) {
      const existing = findExisting(app.name);
      if (existing) {
        if (!existing.discoveredApp) existing.discoveredApp = app;
        if (!existing.iconUrl && app.iconUrl) existing.iconUrl = app.iconUrl;
        register(existing, app.name);
      } else {
        const group: UnifiedSearchItem = {
          key: `unified:discovered:${app.id}`,
          name: app.name,
          description: app.description || '',
          iconUrl: app.iconUrl,
          version: app.version || '',
          primaryKind: 'discovered',
          discoveredApp: app,
          repoItems: [],
        };
        groups.push(group);
        register(group, app.name);
      }
    }

    for (const match of repoMatches) {
      const existing = findExisting(match.app.name, match.app.bundleIdentifier);
      if (existing) {
        const dupRepo = existing.repoItems.some(
          (r) =>
            r.repoName === match.repoName &&
            (r.app.version || '') === (match.app.version || '')
        );
        if (!dupRepo) {
          existing.repoItems.push(match);
        }
        if (!existing.iconUrl && match.app.iconURL) existing.iconUrl = match.app.iconURL;
        if (!existing.description && match.app.localizedDescription) {
          existing.description = match.app.localizedDescription;
        }
        register(existing, match.app.name, match.app.bundleIdentifier);
      } else {
        const group: UnifiedSearchItem = {
          key: `unified:repo:${match.key}`,
          name: match.app.name,
          description: match.app.localizedDescription || '',
          iconUrl: match.app.iconURL,
          version: match.app.version || '',
          primaryKind: 'repoApp',
          repoItems: [match],
        };
        groups.push(group);
        register(group, match.app.name, match.app.bundleIdentifier);
      }
    }

    for (const group of groups) {
      if (group.repoItems.length > 1) {
        group.repoItems.sort((a, b) =>
          compareVersionsDesc(a.app.version || '', b.app.version || '')
        );
        if (group.primaryKind === 'repoApp') {
          const top = group.repoItems[0];
          group.version = top.app.version || group.version;
          if (!group.iconUrl && top.app.iconURL) group.iconUrl = top.app.iconURL;
        }
      }
    }

    return groups;
  }, [catalogMatches, discoveredMatches, trackedMatches, repoMatches]);

  const UNIFIED_MATCH_BATCH = 48;
  const [visibleUnifiedCount, setVisibleUnifiedCount] = useState(UNIFIED_MATCH_BATCH);

  useEffect(() => {
    setVisibleUnifiedCount(UNIFIED_MATCH_BATCH);
  }, [trimmedQuery]);

  const visibleUnifiedMatches = useMemo(
    () => unifiedMatches.slice(0, visibleUnifiedCount),
    [unifiedMatches, visibleUnifiedCount]
  );

  const totalLocalCount = unifiedMatches.length;

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (!value.trim()) {
      precheckSeqRef.current += 1;
      setRemoteResults([]);
      setRemoteError(null);
      setSearchedQuery(null);
      setPrecheckItems(null);
      setPrecheckMeta(null);
      setPrecheckLoading(false);
    }
  };

  const handleToggleIpaOnly = () => {
    const next = !ipaOnly;
    setIpaOnly(next);
    if (!next) {
      precheckSeqRef.current += 1;
      setPrecheckLoading(false);
      setPrecheckProgress(null);
      return;
    }
    if (remoteResults.length > 0 && precheckItems === null && !precheckLoading) {
      void runIpaPrecheck(remoteResults);
    }
  };

  const handleRemoteSearch = async () => {
    if (!trimmedQuery) return;
    precheckSeqRef.current += 1;
    setRemoteLoading(true);
    setRemoteError(null);
    setSearchedQuery(trimmedQuery);
    setPrecheckItems(null);
    setPrecheckMeta(null);
    try {
      const repos = await searchGitHubIpaRepos(trimmedQuery);
      setRemoteResults(repos);
      if (ipaOnly && repos.length > 0) {
        void runIpaPrecheck(repos);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub 搜索失败，请稍后重试';
      setRemoteError(message);
      setRemoteResults([]);
    } finally {
      setRemoteLoading(false);
    }
  };

  const displayedRemoteResults = useMemo(() => {
    if (ipaOnly && precheckItems !== null) {
      return precheckItems;
    }
    return remoteResults;
  }, [ipaOnly, precheckItems, remoteResults]);

  const handleSniffAndTrack = async (fullName: string) => {
    setSniffingRepo(fullName);
    try {
      const nextTracked = await sniffGitHubRepo(fullName);
      onTrackRepo(nextTracked);
      onToast(`已追踪 ${nextTracked.name}`);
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

  const buildTemplateHref = (urlTemplate: string): string => {
    if (!urlTemplate.includes('{query}')) {
      return urlTemplate;
    }
    return urlTemplate.replace(/\{query\}/g, encodeURIComponent(trimmedQuery));
  };

  const handleTemplateClick = (
    event: MouseEvent<HTMLAnchorElement>,
    tpl: ExternalSearchTemplate
  ) => {
    if (tpl.urlTemplate.includes('{query}') && !trimmedQuery) {
      event.preventDefault();
      onToast('请先在上方输入搜索关键词');
    }
  };

  const handleSubmitTemplate = (event: FormEvent) => {
    event.preventDefault();
    const name = tplName.trim();
    const urlTemplate = tplUrl.trim();
    if (!name) {
      setTplError('请输入模板名称');
      return;
    }
    if (!/^https?:\/\//i.test(urlTemplate)) {
      setTplError('URL 模板需以 http:// 或 https:// 开头');
      return;
    }
    setTplError(null);
    onAddTemplate({
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      urlTemplate,
    });
    setTplName('');
    setTplUrl('');
    setShowAddTemplate(false);
  };

  return (
    <div className="flex flex-col">
      <header className="px-4 pt-3 pb-2">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900 dark:text-zinc-50">
          搜索
        </h1>
        <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
          {searchMode === 'local'
            ? '同时检索精选索引、软件源聚合与我的追踪，亦可直连 GitHub'
            : '直连苹果官方公开接口检索全球应用元数据'}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-zinc-900 dark:ring-1 dark:ring-zinc-800">
          <button
            type="button"
            onClick={() => setSearchMode('local')}
            className={`rounded-xl py-2 text-xs font-semibold transition active:scale-[0.98] ${
              searchMode === 'local'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50'
                : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            本地与开源源
          </button>
          <button
            type="button"
            onClick={() => setSearchMode('appStore')}
            className={`rounded-xl py-2 text-xs font-semibold transition active:scale-[0.98] ${
              searchMode === 'appStore'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50'
                : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            商业目录 · App Store
          </button>
        </div>

        {searchMode === 'local' ? (
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && trimmedQuery && totalLocalCount === 0) {
                  void handleRemoteSearch();
                }
              }}
              placeholder="搜索应用名称、开发者、仓库名、分类或标签"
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
        ) : (
          <div className="mt-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {APP_STORE_COUNTRIES.map((country) => {
                const active = country.code === storeCountry;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => setStoreCountry(country.code)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                      active
                        ? 'bg-sky-600 text-white shadow-sm shadow-sky-600/20 dark:bg-sky-500 dark:text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {country.label}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                <input
                  type="search"
                  value={storeQuery}
                  onChange={(e) => setStoreQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleManualStoreSearch();
                    }
                  }}
                  placeholder="输入中英文应用名称检索 App Store"
                  className="w-full rounded-2xl border-0 bg-white py-3 pl-10 pr-10 text-sm text-slate-900 shadow-sm ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-800 dark:placeholder:text-zinc-500 dark:focus:ring-sky-400"
                />
                {storeQuery && (
                  <button
                    type="button"
                    onClick={() => setStoreQuery('')}
                    aria-label="清除 App Store 搜索"
                    className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-slate-200/80 text-slate-500 transition hover:bg-slate-300 dark:bg-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleManualStoreSearch}
                disabled={storeLoading}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-2xl bg-sky-600 px-4 py-3 text-xs font-semibold text-white shadow-sm shadow-sky-600/20 transition hover:bg-sky-700 active:scale-95 disabled:opacity-60 dark:bg-sky-500 dark:hover:bg-sky-400"
              >
                {storeLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                <span>搜索</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {searchMode === 'appStore' ? (
        <div className="space-y-3 px-4 pt-2 pb-6">
          {!trimmedStoreQuery ? (
            <div className="space-y-3">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {APP_STORE_GENRES.map((genre) => {
                  const active = genre.id === storeGenre;
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      onClick={() => setStoreGenre(genre.id)}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
                        active
                          ? 'bg-sky-500/15 text-sky-700 ring-1 ring-inset ring-sky-500/35 dark:bg-sky-400/20 dark:text-sky-200 dark:ring-sky-400/35'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {genre.label}
                    </button>
                  );
                })}
              </div>

              {chartLoading ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-10 text-xs font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                  <span>正在加载商业目录榜单...</span>
                </div>
              ) : chartError ? (
                <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
                  <p className="text-xs text-red-600 dark:text-red-400">{chartError}</p>
                  <button
                    type="button"
                    onClick={() => void loadChart(storeCountry, storeGenre)}
                    className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    重试加载
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="px-0.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    热门榜单 · {chartItems.length} 款
                  </div>
                  <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                    {chartItems.map((app, index) => (
                      <button
                        key={`${app.country}:${storeGenre}:${app.id}`}
                        type="button"
                        onClick={() => onSelectAppStoreApp(app)}
                        className="group w-full rounded-3xl border border-slate-200/70 bg-white/95 p-3.5 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-3 flex h-6 min-w-[2rem] shrink-0 items-center justify-center rounded-lg bg-slate-100 px-1 font-mono text-[11px] font-bold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                            #{app.rank ?? index + 1}
                          </div>
                          <AppIcon src={app.iconUrl} name={app.name} size="md" />
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-[15px] font-semibold text-slate-900 dark:text-zinc-50">
                              {app.name}
                            </h3>
                            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                              {app.developer || '未知开发者'}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
                              {app.category && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                                  {app.category}
                                </span>
                              )}
                              <span className="rounded-md bg-slate-100/80 px-1.5 py-0.5 font-mono text-slate-500 dark:bg-zinc-800/80 dark:text-zinc-400">
                                {app.country.toUpperCase()}
                              </span>
                              <DrmBadge kind="official-encrypted" compact />
                              {onTrackAppStore && (
                                <button
                                  type="button"
                                  data-track-appstore-btn={`${app.country}:${app.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onTrackAppStore(app);
                                  }}
                                  className={`ml-auto inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold transition active:scale-95 ${
                                    trackedAppStoreIds?.has(`${app.country}:${app.id}`)
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                                      : 'bg-blue-500/10 text-blue-700 hover:bg-blue-500/20 dark:bg-blue-400/15 dark:text-blue-300'
                                  }`}
                                >
                                  {trackedAppStoreIds?.has(`${app.country}:${app.id}`) ? '已追踪' : '加入追踪'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </section>
                </div>
              )}
            </div>
          ) : storeLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-10 text-xs font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
              <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
              <span>正在检索 App Store...</span>
            </div>
          ) : storeError ? (
            <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
              <p className="text-xs text-red-600 dark:text-red-400">{storeError}</p>
              <button
                type="button"
                onClick={handleManualStoreSearch}
                className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                重试检索
              </button>
            </div>
          ) : storeSearchedTerm && storeResults.length === 0 ? (
            <div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
              当前地区未找到「{storeSearchedTerm}」相关应用，可切换地区或更换关键词重试。
            </div>
          ) : (
            <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {storeResults.length > 0 && (
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    官方检索结果 · {storeResults.length} 款
                  </h2>
                </div>
              )}

              {storeResults.map((app) => (
                <button
                  key={`${app.country}:${app.id}`}
                  type="button"
                  onClick={() => onSelectAppStoreApp(app)}
                  className="group w-full rounded-3xl border border-slate-200/70 bg-white/95 p-3.5 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
                >
                  <div className="flex items-start gap-3">
                    <AppIcon src={app.iconUrl} name={app.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-[15px] font-semibold text-slate-900 dark:text-zinc-50">
                          {app.name}
                        </h3>
                        <span className="shrink-0 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                          {app.priceLabel || '免费'}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                        {app.developer || '未知开发者'}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                        {app.version && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                            v{app.version}
                          </span>
                        )}
                        {app.category && (
                          <span className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                            {app.category}
                          </span>
                        )}
                        <span className="rounded-md bg-slate-100/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-zinc-800/80 dark:text-zinc-400">
                          ID {app.id}
                        </span>
                        <DrmBadge kind="official-encrypted" compact />
                        {onTrackAppStore && (
                          <button
                            type="button"
                            data-track-appstore-btn={`${app.country}:${app.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onTrackAppStore(app);
                            }}
                            className={`ml-auto inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold transition active:scale-95 ${
                              trackedAppStoreIds?.has(`${app.country}:${app.id}`)
                                ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                                : 'bg-blue-500/10 text-blue-700 hover:bg-blue-500/20 dark:bg-blue-400/15 dark:text-blue-300'
                            }`}
                          >
                            {trackedAppStoreIds?.has(`${app.country}:${app.id}`) ? '已追踪' : '加入追踪'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </section>
          )}
        </div>
      ) : (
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
              当前覆盖 {apps.length} 款 GitHub 精选
              {discoveredApps.length > 0 ? `、${discoveredApps.length} 款自动收录` : ''}
              、{totalRepoAppsCount} 款软件源应用与 {tracked.length} 个追踪仓库，输入关键词即时筛选。
            </p>
          </div>
        ) : (
          <>
            {totalLocalCount > 0 ? (
              <section className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                <div className="col-span-full flex items-center justify-between px-0.5">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    跨源聚合结果 · {totalLocalCount} 款应用
                  </h2>
                </div>

                {visibleUnifiedMatches.map((group) => {
                  const openPrimary = () => {
                    if (group.primaryKind === 'catalog' && group.catalogApp) {
                      onSelectApp(group.catalogApp);
                    } else if (group.primaryKind === 'tracked' && group.trackedItem) {
                      onSelectTracked(group.trackedItem);
                    } else if (group.primaryKind === 'discovered' && group.discoveredApp) {
                      onSelectApp(group.discoveredApp);
                    } else if (group.repoItems[0]) {
                      onSelectRepoApp(group.repoItems[0].app, group.repoItems[0].repoName);
                    }
                  };

                  const sourceCount =
                    (group.catalogApp ? 1 : 0) +
                    (group.trackedItem ? 1 : 0) +
                    (group.discoveredApp ? 1 : 0) +
                    group.repoItems.length;

                  return (
                    <div
                      key={group.key}
                      role="button"
                      tabIndex={0}
                      onClick={openPrimary}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openPrimary();
                        }
                      }}
                      className="group w-full cursor-pointer rounded-3xl border border-slate-200/70 bg-white/95 p-3.5 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
                    >
                      <div className="flex items-start gap-3">
                        <AppIcon src={group.iconUrl} name={group.name} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="truncate text-[15px] font-semibold text-slate-900 dark:text-zinc-50">
                              {group.name}
                            </h3>
                            {group.catalogApp ? (
                              <CompatBadge status={group.catalogApp.compatibility} compact />
                            ) : (
                              <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                                {group.version || '未知版本'}
                              </span>
                            )}
                          </div>

                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                            {group.description || '暂无应用简介'}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                            {group.catalogApp && (
                              <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-400/15 dark:text-blue-300">
                                GitHub 精选
                              </span>
                            )}
                            {group.trackedItem && (
                              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                                我的追踪
                              </span>
                            )}
                            {group.discoveredApp && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                                <Compass className="h-2.5 w-2.5 shrink-0" />
                                <span>自动收录</span>
                              </span>
                            )}
                            {group.repoItems.length === 1 && (
                              <span className="max-w-[160px] truncate rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300">
                                {group.repoItems[0].repoName}
                              </span>
                            )}
                            {group.repoItems.length > 1 && (
                              <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300">
                                {group.repoItems.length} 个软件源
                              </span>
                            )}
                            {group.catalogApp && group.version && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                                {group.version}
                              </span>
                            )}
                            {(group.catalogApp || group.discoveredApp) && (
                              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-zinc-400">
                                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                {formatStars((group.catalogApp || group.discoveredApp)!.stars)}
                              </span>
                            )}
                            {group.primaryKind === 'repoApp' && group.repoItems[0] && (
                              <span className="text-slate-400 dark:text-zinc-500">
                                {formatBytes(group.repoItems[0].app.size)}
                              </span>
                            )}
                            <DrmBadge
                              kind={group.primaryKind === 'repoApp' ? 'third-party' : 'open-source'}
                              compact
                            />
                          </div>

                          {sourceCount > 1 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-zinc-800/80">
                              <span className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                                切换来源:
                              </span>
                              {group.catalogApp && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectApp(group.catalogApp!);
                                  }}
                                  className="rounded-lg bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
                                >
                                  开源版 {group.catalogApp.version || ''}
                                </button>
                              )}
                              {group.trackedItem && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectTracked(group.trackedItem!);
                                  }}
                                  className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                                >
                                  追踪 {group.trackedItem.version || ''}
                                </button>
                              )}
                              {group.discoveredApp && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectApp(group.discoveredApp!);
                                  }}
                                  className="rounded-lg bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 transition hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                                >
                                  自动收录 {group.discoveredApp.version || ''}
                                </button>
                              )}
                              {group.repoItems.slice(0, 4).map((rm) => (
                                <button
                                  key={rm.key}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectRepoApp(rm.app, rm.repoName);
                                  }}
                                  className="max-w-[150px] truncate rounded-lg bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
                                >
                                  {rm.repoName} {rm.app.version || ''}
                                </button>
                              ))}
                              {group.repoItems.length > 4 && (
                                <span className="text-[10px] text-slate-400 dark:text-zinc-500">
                                  +{group.repoItems.length - 4}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {visibleUnifiedCount < unifiedMatches.length && (
                  <div className="col-span-full flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleUnifiedCount((prev) =>
                          Math.min(prev + UNIFIED_MATCH_BATCH, unifiedMatches.length)
                        )
                      }
                      className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      显示更多结果（剩余 {unifiedMatches.length - visibleUnifiedCount} 款）
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleRemoteSearch()}
                  disabled={remoteLoading}
                  className="col-span-full flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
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
                  本地索引与软件源未找到「{trimmedQuery}」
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
              <section className="grid grid-cols-1 gap-3.5 pt-1 md:grid-cols-2 xl:grid-cols-3">
                <div className="col-span-full space-y-1.5 px-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                      GitHub 实时结果
                      {searchedQuery ? ` · ${searchedQuery}` : ''}
                      {!remoteLoading && !remoteError && displayedRemoteResults.length > 0
                        ? ` · ${displayedRemoteResults.length} 项`
                        : ''}
                    </h2>
                    <button
                      type="button"
                      aria-pressed={ipaOnly}
                      onClick={handleToggleIpaOnly}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                        ipaOnly
                          ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20 dark:bg-blue-500'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span>仅看含 IPA 安装包</span>
                    </button>
                  </div>

                  {precheckLoading && precheckProgress && (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        正在预检安装包 {precheckProgress.checked}/{precheckProgress.total}
                      </span>
                    </div>
                  )}

                  {!precheckLoading && ipaOnly && precheckMeta && (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {precheckMeta.rateLimited
                        ? `预检遇限流，已保留 ${precheckMeta.uncheckedCount} 项未校验结果${
                            precheckMeta.filteredOutCount > 0
                              ? `，已过滤 ${precheckMeta.filteredOutCount} 项无 IPA 仓库`
                              : ''
                          }`
                        : precheckMeta.filteredOutCount > 0
                          ? `已过滤 ${precheckMeta.filteredOutCount} 个确认无 IPA 的仓库`
                          : '当前结果均已复用缓存或完成校验'}
                    </p>
                  )}

                  {!ipaOnly && !ipaQuotaRecommended && ipaQuotaReason && (
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                      {ipaQuotaReason}
                    </p>
                  )}
                </div>

                {remoteLoading ? (
                  <div className="col-span-full flex items-center justify-center gap-2 rounded-2xl bg-white py-8 text-xs font-medium text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                    <span>正在检索 GitHub 开源仓库...</span>
                  </div>
                ) : remoteError ? (
                  <div className="col-span-full rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-red-100 dark:bg-zinc-900 dark:ring-red-500/20">
                    <p className="text-xs text-red-600 dark:text-red-400">{remoteError}</p>
                    <button
                      type="button"
                      onClick={() => void handleRemoteSearch()}
                      className="mt-3 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                    >
                      重试搜寻
                    </button>
                  </div>
                ) : displayedRemoteResults.length === 0 ? (
                  <div className="col-span-full rounded-2xl bg-white p-5 text-center text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
                    {ipaOnly && remoteResults.length > 0
                      ? '预检未发现含 IPA 或 TIPA 的仓库，可关闭过滤查看全部结果。'
                      : '未在 GitHub 找到匹配仓库，可换个英文关键词再试。'}
                  </div>
                ) : (
                  displayedRemoteResults.map((repo) => {
                    const isTracked = isRepoTracked(repo.fullName);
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
                                disabled={isTracked || sniffing}
                                onClick={() => void handleSniffAndTrack(repo.fullName)}
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                                  isTracked
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                    : 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400'
                                }`}
                              >
                                {isTracked ? (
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

        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:ring-zinc-800">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                外部扩展搜索模板
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400 dark:text-zinc-500">
                仅做纯前端跳转，不托管任何外部内容
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddTemplate((prev) => !prev);
                setTplError(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {showAddTemplate ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>收起</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>新增模板</span>
                </>
              )}
            </button>
          </div>

          {showAddTemplate && (
            <form
              onSubmit={handleSubmitTemplate}
              className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-zinc-800/60"
            >
              <input
                type="text"
                value={tplName}
                onChange={(e) => {
                  setTplName(e.target.value);
                  if (tplError) setTplError(null);
                }}
                placeholder="模板名称，例如 GitHub Code"
                className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
              />
              <input
                type="url"
                value={tplUrl}
                onChange={(e) => {
                  setTplUrl(e.target.value);
                  if (tplError) setTplError(null);
                }}
                placeholder="URL 模板，用 {query} 代表关键词"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
              />
              {tplError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{tplError}</p>
              )}
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>保存搜索模板</span>
              </button>
            </form>
          )}

          {searchTemplates.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400 dark:text-zinc-500">
              暂无自定义模板，可点击右上角新增外部检索入口。
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {searchTemplates.map((tpl) => {
                const href = buildTemplateHref(tpl.urlTemplate);
                return (
                  <div
                    key={tpl.id}
                    className="inline-flex max-w-full items-center overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/70 dark:bg-zinc-800 dark:ring-zinc-700/70"
                  >
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => handleTemplateClick(e, tpl)}
                      className="inline-flex min-w-0 items-center gap-1.5 py-1.5 pl-3 pr-2 text-xs font-medium text-slate-700 transition hover:text-blue-600 dark:text-zinc-200 dark:hover:text-blue-400"
                    >
                      <span className="truncate">{tpl.name}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onRemoveTemplate(tpl.id)}
                      aria-label={`删除模板 ${tpl.name}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-slate-200/80 text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:border-zinc-700 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
