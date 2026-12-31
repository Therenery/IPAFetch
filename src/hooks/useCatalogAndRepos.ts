import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AltStoreRepoEntry, AppEntry, AppsIndex, RepoAppsIndex } from '../types/app';
import { fetchAltStoreSource } from '../lib/altstore';
import { buildUnifiedFeed } from '../lib/feed';
import { loadCustomReposAsync, saveCustomReposAsync } from '../lib/sourceStorage';
import { loadCustomRepos, loadLastSyncAt, saveLastSyncAt } from '../lib/storage';

function withTimeoutFallback<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), ms);
    promise
      .then((val) => {
        window.clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve(fallback);
      });
  });
}

export function useCatalogAndRepos(options: {
  showToast: (msg: string) => void;
  onHydratedCustomRepos?: () => void;
}) {
  const { showToast, onHydratedCustomRepos } = options;

  const [apps, setApps] = useState<AppEntry[]>([]);
  const [discoveredApps, setDiscoveredApps] = useState<AppEntry[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [presetRepos, setPresetRepos] = useState<AltStoreRepoEntry[]>([]);
  const [reposLoading, setReposLoading] = useState(true);
  const [reposError, setReposError] = useState<string | null>(null);

  const [customRepos, setCustomRepos] = useState<AltStoreRepoEntry[]>(() => loadCustomRepos());
  const [refreshingRepos, setRefreshingRepos] = useState(false);
  const [refreshingDiscover, setRefreshingDiscover] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const refreshingDiscoverRef = useRef(false);
  const appsRef = useRef<AppEntry[]>([]);
  const discoveredAppsRef = useRef<AppEntry[]>([]);
  const presetReposRef = useRef<AltStoreRepoEntry[]>([]);
  const customReposRef = useRef<AltStoreRepoEntry[]>(customRepos);
  const customReposHydratedRef = useRef(false);
  const onHydratedRef = useRef(onHydratedCustomRepos);
  onHydratedRef.current = onHydratedCustomRepos;

  useEffect(() => {
    let cancelled = false;
    void loadCustomReposAsync().then((loaded) => {
      if (cancelled) return;
      customReposHydratedRef.current = true;
      if (loaded.length > 0) {
        setCustomRepos(loaded);
        customReposRef.current = loaded;
        onHydratedRef.current?.();
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    customReposRef.current = customRepos;
    if (!customReposHydratedRef.current) {
      return;
    }
    void saveCustomReposAsync(customRepos);
  }, [customRepos]);

  useEffect(() => {
    appsRef.current = apps;
  }, [apps]);

  useEffect(() => {
    discoveredAppsRef.current = discoveredApps;
  }, [discoveredApps]);

  useEffect(() => {
    presetReposRef.current = presetRepos;
  }, [presetRepos]);

  const fetchCatalog = useCallback(async (bustCache = false): Promise<AppEntry[]> => {
    if (!bustCache) {
      setLoading(true);
      setError(null);
    }
    try {
      const url = bustCache ? `./data/apps.json?t=${Date.now()}` : './data/apps.json';
      const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
      if (!response.ok) {
        throw new Error(`索引响应异常，状态码 ${response.status}`);
      }
      const data = (await response.json()) as AppsIndex;
      const nextApps = Array.isArray(data.apps) ? data.apps : [];
      setApps(nextApps);
      appsRef.current = nextApps;
      setGeneratedAt(data.generatedAt ?? null);
      if (bustCache) {
        setError(null);
      }
      return nextApps;
    } catch (err) {
      if (!bustCache) {
        const message = err instanceof Error ? err.message : '无法读取本地应用索引';
        setError(message);
      }
      return appsRef.current;
    } finally {
      if (!bustCache) {
        setLoading(false);
      }
    }
  }, []);

  const fetchPresetRepos = useCallback(
    async (bustCache = false): Promise<AltStoreRepoEntry[]> => {
      if (!bustCache) {
        setReposLoading(true);
        setReposError(null);
      }
      try {
        const url = bustCache
          ? `./data/repo_apps.json?t=${Date.now()}`
          : './data/repo_apps.json';
        const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
        if (!response.ok) {
          throw new Error(`软件源响应异常，状态码 ${response.status}`);
        }
        const data = (await response.json()) as RepoAppsIndex;
        const nextRepos = Array.isArray(data.repos) ? data.repos : [];
        setPresetRepos(nextRepos);
        presetReposRef.current = nextRepos;
        if (bustCache) {
          setReposError(null);
        }
        return nextRepos;
      } catch (err) {
        if (!bustCache) {
          const message = err instanceof Error ? err.message : '无法读取预置软件源索引';
          setReposError(message);
        }
        return presetReposRef.current;
      } finally {
        if (!bustCache) {
          setReposLoading(false);
        }
      }
    },
    []
  );

  const fetchDiscoveredApps = useCallback(async (bustCache = false): Promise<AppEntry[]> => {
    try {
      const url = bustCache
        ? `./data/discovered_apps.json?t=${Date.now()}`
        : './data/discovered_apps.json';
      const response = await fetch(url, { cache: bustCache ? 'no-store' : 'no-cache' });
      if (!response.ok) {
        return bustCache ? discoveredAppsRef.current : [];
      }
      const data = (await response.json()) as {
        generatedAt?: string;
        totalCount?: number;
        apps?: AppEntry[];
      };
      const nextApps = Array.isArray(data.apps) ? data.apps : [];
      setDiscoveredApps(nextApps);
      discoveredAppsRef.current = nextApps;
      return nextApps;
    } catch {
      return bustCache ? discoveredAppsRef.current : [];
    }
  }, []);

  const handleRefreshDiscover = useCallback(async (): Promise<number> => {
    if (refreshingDiscoverRef.current) {
      return buildUnifiedFeed(
        appsRef.current,
        presetReposRef.current,
        customReposRef.current,
        discoveredAppsRef.current
      ).length;
    }
    refreshingDiscoverRef.current = true;
    setRefreshingDiscover(true);

    try {
      const customSnapshot = [...customReposRef.current];
      const refreshCustomSilent = async (): Promise<AltStoreRepoEntry[]> => {
        if (customSnapshot.length === 0) {
          return customSnapshot;
        }
        const updatedMap = new Map<string, AltStoreRepoEntry>();
        await Promise.all(
          customSnapshot.map(async (existing) => {
            try {
              const refreshed = await fetchAltStoreSource(existing.sourceUrl);
              updatedMap.set(existing.id, {
                ...existing,
                ...refreshed,
                id: existing.id,
                isPreset: false,
                errorMessage: undefined,
              });
            } catch {
              updatedMap.set(existing.id, existing);
            }
          })
        );
        const merged = customSnapshot.map((item) => updatedMap.get(item.id) ?? item);
        setCustomRepos((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
        customReposRef.current = merged;
        return merged;
      };

      const [nextApps, nextPresetRepos, nextCustomRepos, nextDiscoveredApps] = await Promise.all([
        withTimeoutFallback(fetchCatalog(true), 12_000, appsRef.current),
        withTimeoutFallback(fetchPresetRepos(true), 12_000, presetReposRef.current),
        withTimeoutFallback(refreshCustomSilent(), 12_000, customSnapshot),
        withTimeoutFallback(fetchDiscoveredApps(true), 12_000, discoveredAppsRef.current),
      ]);

      const count = buildUnifiedFeed(
        nextApps,
        nextPresetRepos,
        nextCustomRepos,
        nextDiscoveredApps
      ).length;
      saveLastSyncAt();
      setRefreshNonce((prev) => prev + 1);
      showToast('列表已更新');
      return count;
    } finally {
      refreshingDiscoverRef.current = false;
      setRefreshingDiscover(false);
    }
  }, [fetchCatalog, fetchPresetRepos, fetchDiscoveredApps, showToast]);

  useEffect(() => {
    const SILENT_SYNC_INTERVAL_MS = 30 * 60 * 1000;
    const prevSyncAt = loadLastSyncAt();
    let cancelled = false;

    void Promise.allSettled([
      fetchCatalog(),
      fetchPresetRepos(),
      fetchDiscoveredApps(),
    ]).then(() => {
      if (cancelled) return;
      if (prevSyncAt > 0 && Date.now() - prevSyncAt > SILENT_SYNC_INTERVAL_MS) {
        // 距上次同步超过 30 分钟，后台静默拉取最新静态索引
        void Promise.allSettled([
          fetchCatalog(true),
          fetchPresetRepos(true),
          fetchDiscoveredApps(true),
        ]).then(() => {
          if (!cancelled) {
            saveLastSyncAt();
          }
        });
      } else {
        saveLastSyncAt();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [fetchCatalog, fetchPresetRepos, fetchDiscoveredApps]);

  const allRepos = useMemo(() => {
    return [...presetRepos, ...customRepos];
  }, [presetRepos, customRepos]);

  const handleAddCustomRepo = useCallback(
    (repo: AltStoreRepoEntry) => {
      let updated = false;
      setCustomRepos((prev) => {
        const key = repo.sourceUrl.trim().toLowerCase();
        const index = prev.findIndex((item) => item.sourceUrl.trim().toLowerCase() === key);
        if (index === -1) {
          return [repo, ...prev];
        }
        updated = true;
        const next = [...prev];
        next[index] = {
          ...prev[index],
          ...repo,
          id: prev[index].id,
          isPreset: false,
          errorMessage: undefined,
        };
        return next;
      });
      showToast(updated ? `已更新软件源 ${repo.name}` : `已添加软件源 ${repo.name}`);
    },
    [showToast]
  );

  const handleAddCustomRepos = useCallback((repos: AltStoreRepoEntry[]) => {
    if (repos.length === 0) return;
    setCustomRepos((prev) => {
      const next = [...prev];
      const indexByUrl = new Map<string, number>();
      next.forEach((item, index) => {
        indexByUrl.set(item.sourceUrl.trim().toLowerCase(), index);
      });
      const additions: AltStoreRepoEntry[] = [];

      for (const repo of repos) {
        const key = repo.sourceUrl.trim().toLowerCase();
        const existingIndex = indexByUrl.get(key);
        if (existingIndex === undefined) {
          indexByUrl.set(key, -1);
          additions.push({ ...repo, isPreset: false, errorMessage: undefined });
        } else if (existingIndex >= 0) {
          const prevItem = next[existingIndex];
          next[existingIndex] = {
            ...prevItem,
            ...repo,
            id: prevItem.id,
            isPreset: false,
            errorMessage: undefined,
          };
        } else {
          const pendingIndex = additions.findIndex(
            (item) => item.sourceUrl.trim().toLowerCase() === key
          );
          if (pendingIndex >= 0) {
            additions[pendingIndex] = {
              ...additions[pendingIndex],
              ...repo,
              id: additions[pendingIndex].id,
              isPreset: false,
              errorMessage: undefined,
            };
          }
        }
      }

      return [...additions, ...next];
    });
  }, []);

  const handleRefreshCustomRepo = useCallback(
    async (url: string) => {
      const key = url.trim().toLowerCase();
      try {
        const refreshed = await fetchAltStoreSource(url);
        setCustomRepos((prev) =>
          prev.map((item) =>
            item.sourceUrl.trim().toLowerCase() === key
              ? {
                  ...item,
                  ...refreshed,
                  id: item.id,
                  isPreset: false,
                  errorMessage: undefined,
                }
              : item
          )
        );
        showToast(`已刷新 ${refreshed.name}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : '刷新失败';
        setCustomRepos((prev) =>
          prev.map((item) =>
            item.sourceUrl.trim().toLowerCase() === key
              ? { ...item, errorMessage: message }
              : item
          )
        );
        showToast(`刷新失败：${message}`);
      }
    },
    [showToast]
  );

  const handleRefreshAllCustom = useCallback(async () => {
    if (refreshingRepos || customRepos.length === 0) return;
    setRefreshingRepos(true);
    let okCount = 0;
    let failedCount = 0;
    const snapshot = [...customRepos];
    const results = new Map<string, AltStoreRepoEntry>();

    try {
      const batchSize = 3;
      for (let i = 0; i < snapshot.length; i += batchSize) {
        const batch = snapshot.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (existing) => {
            try {
              const refreshed = await fetchAltStoreSource(existing.sourceUrl);
              okCount += 1;
              results.set(existing.id, {
                ...existing,
                ...refreshed,
                id: existing.id,
                isPreset: false,
                errorMessage: undefined,
              });
            } catch (err) {
              failedCount += 1;
              const message = err instanceof Error ? err.message : '网络异常';
              results.set(existing.id, {
                ...existing,
                errorMessage: message,
              });
            }
          })
        );
      }

      setCustomRepos((prev) => prev.map((item) => results.get(item.id) ?? item));

      if (failedCount === 0) {
        showToast(`已刷新全部 ${okCount} 个自定义源`);
      } else if (okCount > 0) {
        showToast(`已刷新 ${okCount} 个源，${failedCount} 个失败`);
      } else {
        showToast(`${failedCount} 个自定义源刷新失败`);
      }
    } finally {
      setRefreshingRepos(false);
    }
  }, [refreshingRepos, customRepos, showToast]);

  const handleRemoveCustomRepo = useCallback(
    (id: string) => {
      setCustomRepos((prev) => prev.filter((item) => item.id !== id));
      showToast('已移除自定义软件源');
    },
    [showToast]
  );

  return {
    apps,
    setApps,
    discoveredApps,
    generatedAt,
    loading,
    error,
    presetRepos,
    setPresetRepos,
    reposLoading,
    reposError,
    customRepos,
    setCustomRepos,
    allRepos,
    refreshingRepos,
    refreshingDiscover,
    refreshNonce,
    appsRef,
    presetReposRef,
    customReposRef,
    fetchCatalog,
    fetchPresetRepos,
    handleRefreshDiscover,
    handleAddCustomRepo,
    handleAddCustomRepos,
    handleRefreshCustomRepo,
    handleRefreshAllCustom,
    handleRemoveCustomRepo,
  };
}
