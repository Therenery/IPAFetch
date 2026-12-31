import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { SheetItem } from '../components/AppDetailSheet';
import type { AppEntry, AppStoreApp, TrackedAppStoreItem, TrackedRepo } from '../types/app';
import {
  GitHubRateLimitError,
  checkTrackedRepoUpdate,
  sniffGitHubRepo,
} from '../lib/github';
import { fetchOfficialAppStoreVersion } from '../lib/itunesLookup';
import { isAndroidCompanion, subscribeLocalInstall } from '../lib/nativeBridge';
import {
  isBootstrapSeeded,
  loadTrackedAppStore,
  loadTrackedRepos,
  markBootstrapSeeded,
  saveTrackedAppStore,
  saveTrackedRepos,
} from '../lib/storage';

export function useTrackerState(options: {
  apps: AppEntry[];
  appsRef: MutableRefObject<AppEntry[]>;
  setSheetItem: Dispatch<SetStateAction<SheetItem | null>>;
  showToast: (msg: string) => void;
}) {
  const { apps, appsRef, setSheetItem, showToast } = options;

  const [tracked, setTracked] = useState<TrackedRepo[]>(() => loadTrackedRepos());
  const [trackedAppStore, setTrackedAppStore] = useState<TrackedAppStoreItem[]>(() =>
    loadTrackedAppStore()
  );
  const [checking, setChecking] = useState(false);
  const [checkingRepoId, setCheckingRepoId] = useState<string | null>(null);
  const [checkProgress, setCheckProgress] = useState<{ current: number; total: number } | null>(null);

  useEffect(() => {
    saveTrackedRepos(tracked);
  }, [tracked]);

  useEffect(() => {
    saveTrackedAppStore(trackedAppStore);
  }, [trackedAppStore]);

  useEffect(() => {
    if (apps.length === 0) return;
    setTracked((prev) => {
      let changed = false;
      const next = prev.map((t) => {
        const hit = apps.find((a) => (a.repo || '').toLowerCase() === (t.repo || '').toLowerCase());
        if (hit && hit.stars > 0 && hit.stars !== t.stars) {
          changed = true;
          return { ...t, stars: hit.stars };
        }
        return t;
      });
      return changed ? next : prev;
    });
  }, [apps]);

  useEffect(() => {
    if (isBootstrapSeeded() || tracked.length > 0) {
      return;
    }
    markBootstrapSeeded();
    const preferApk = isAndroidCompanion();
    let cancelled = false;

    const seedSelfBootstrap = async () => {
      try {
        const entry = await sniffGitHubRepo('Therenery/IPAFetch', { preferApk });
        if (cancelled) return;
        setTracked((prev) => {
          if (prev.some((item) => item.repo.toLowerCase() === 'therenery/ipafetch')) {
            return prev;
          }
          return [entry, ...prev];
        });
      } catch {
        // 网络受限或限流时回退使用已加载的本地静态索引
        const fallback = appsRef.current.find(
          (item) => item.repo.toLowerCase() === 'therenery/ipafetch'
        );
        if (!fallback || cancelled) return;
        const nowIso = new Date().toISOString();
        const seeded: TrackedRepo = {
          id: fallback.repo.toLowerCase(),
          repo: fallback.repo,
          name: fallback.name,
          repoUrl: fallback.repoUrl,
          description: fallback.description,
          stars: fallback.stars,
          iconUrl: fallback.iconUrl,
          version: fallback.version,
          releaseName: fallback.releaseName,
          publishedAt: fallback.publishedAt,
          releaseUrl: fallback.releaseUrl,
          releaseNotes: fallback.releaseNotes,
          assets: fallback.assets,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          hasUpdate: false,
        };
        setTracked((prev) => {
          if (prev.some((item) => item.repo.toLowerCase() === 'therenery/ipafetch')) {
            return prev;
          }
          return [seeded, ...prev];
        });
      }
    };

    void seedSelfBootstrap();
    return () => {
      cancelled = true;
    };
  }, [appsRef]);

  useEffect(() => {
    return subscribeLocalInstall((ev) => {
      const bundleId = (ev.bundleId || '').trim().toLowerCase();
      const version = (ev.version || '').trim();
      if (!bundleId || !version) return;
      setTrackedAppStore((prev) => {
        let matchedName = '';
        const next = prev.map((item) => {
          if ((item.bundleId || '').trim().toLowerCase() === bundleId) {
            matchedName = item.name;
            return { ...item, installedVersion: version };
          }
          return item;
        });
        if (matchedName) {
          showToast(`已同步本地已装版本：${matchedName} ${version}`);
        }
        return matchedName ? next : prev;
      });
    });
  }, [showToast]);

  const trackedAppStoreIds = useMemo(
    () => new Set(trackedAppStore.map((item) => item.id)),
    [trackedAppStore]
  );

  const trackedRepoNames = useMemo(() => {
    return new Set(tracked.map((item) => item.repo.toLowerCase()));
  }, [tracked]);

  const handleTrackAppStore = useCallback(
    (app: AppStoreApp) => {
      const itemId = `${app.country}:${app.id}`;
      const nowIso = new Date().toISOString();
      setTrackedAppStore((prev) => {
        if (prev.some((entry) => entry.id === itemId)) {
          showToast(`${app.name} 已在官方追踪列表`);
          return prev;
        }
        showToast(`已加入官方追踪 ${app.name}`);
        return [
          {
            id: itemId,
            trackId: app.id,
            bundleId: app.bundleId || '',
            country: app.country,
            name: app.name,
            developer: app.developer || '',
            iconUrl: app.iconUrl || '',
            storeUrl: app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`,
            installedVersion: '',
            officialVersion: app.version || '',
            fileSizeBytes: app.fileSizeBytes || 0,
            addedAt: nowIso,
            lastCheckedAt: nowIso,
          },
          ...prev,
        ];
      });
    },
    [showToast]
  );

  const handleRemoveTrackedAppStore = useCallback(
    (id: string) => {
      setTrackedAppStore((prev) => prev.filter((item) => item.id !== id));
      showToast('已移除商业应用追踪');
    },
    [showToast]
  );

  const handleUpdateInstalledVersion = useCallback((id: string, version: string) => {
    setTrackedAppStore((prev) =>
      prev.map((item) => (item.id === id ? { ...item, installedVersion: version.trim() } : item))
    );
  }, []);

  const handleCheckAppStoreSingle = useCallback(
    async (id: string) => {
      const target = trackedAppStore.find((item) => item.id === id);
      if (!target) return;
      setCheckingRepoId(`appstore:${id}`);
      try {
        const snap = await fetchOfficialAppStoreVersion(target.trackId, target.country);
        if (!snap) {
          showToast(`未获取到 ${target.name} 官方版本信息`);
          return;
        }
        const nowIso = new Date().toISOString();
        setTrackedAppStore((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  bundleId: snap.bundleId || item.bundleId,
                  name: snap.name || item.name,
                  iconUrl: snap.iconUrl || item.iconUrl,
                  officialVersion: snap.version || item.officialVersion,
                  releaseNotes: snap.releaseNotes || item.releaseNotes,
                  currentVersionReleaseDate:
                    snap.currentVersionReleaseDate ?? item.currentVersionReleaseDate,
                  fileSizeBytes: snap.fileSizeBytes || item.fileSizeBytes,
                  storeUrl: snap.storeUrl || item.storeUrl,
                  lastCheckedAt: nowIso,
                  errorMessage: undefined,
                }
              : item
          )
        );
        showToast(`${target.name} 官方最新 ${snap.version || '未知'}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : '官方版本检查失败';
        showToast(message);
      } finally {
        setCheckingRepoId(null);
      }
    },
    [trackedAppStore, showToast]
  );

  const handleAddTracked = useCallback((repo: TrackedRepo) => {
    setTracked((prev) => {
      const targetKey = repo.repo.toLowerCase();
      const index = prev.findIndex((item) => item.repo.toLowerCase() === targetKey);
      if (index === -1) {
        return [repo, ...prev];
      }
      const existing = prev[index];
      const next = [...prev];
      next[index] = {
        ...existing,
        ...repo,
        id: existing.id,
        addedAt: existing.addedAt,
        hasUpdate: false,
        latestVersion: undefined,
        errorMessage: undefined,
      };
      return next;
    });
  }, []);

  const handleRemoveTracked = useCallback(
    (id: string) => {
      setTracked((prev) => prev.filter((item) => item.id !== id));
      setSheetItem((prev) =>
        prev && prev.kind === 'tracked' && prev.item.id === id ? null : prev
      );
      showToast('已移除订阅');
    },
    [setSheetItem, showToast]
  );

  const handleCheckSingleTracked = useCallback(
    async (id: string) => {
      if (checking || checkingRepoId) return;
      const target = tracked.find((item) => item.id === id);
      if (!target) return;
      setCheckingRepoId(id);
      try {
        const preferApk =
          isAndroidCompanion() && target.repo.toLowerCase() === 'therenery/ipafetch';
        const result = await checkTrackedRepoUpdate(target, { preferApk });
        setTracked((prev) => prev.map((item) => (item.id === id ? result.repo : item)));
        if (result.viaAtomFallback && result.status === 'updated') {
          showToast('当前通过 Atom 兜底检测到新版本，API 限流恢复后可获取直链');
        } else if (result.viaAtomFallback) {
          showToast(`${target.name} 通过 Atom 兜底检查暂无更新`);
        } else if (result.status === 'updated') {
          showToast(`${target.name} 发现新版本 ${result.repo.version}`);
        } else if (result.status === 'not-modified') {
          showToast(`${target.name} 无更新，命中缓存未消耗配额`);
        } else {
          showToast(`${target.name} 已是最新版本`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '检查更新失败，请稍后重试';
        setTracked((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: message }
              : item
          )
        );
        showToast(message);
      } finally {
        setCheckingRepoId(null);
      }
    },
    [checking, checkingRepoId, tracked, showToast]
  );

  const handleCheckUpdates = useCallback(
    async (forceAll = false) => {
      if (checking || checkingRepoId || (tracked.length === 0 && trackedAppStore.length === 0)) {
        return;
      }

      const COOLDOWN_MS = 15 * 60 * 1000;
      const now = Date.now();
      const queue = forceAll
        ? [...tracked]
        : tracked.filter((item) => {
            const lastMs = Date.parse(item.lastCheckedAt || '');
            return !Number.isFinite(lastMs) || now - lastMs >= COOLDOWN_MS;
          });

      const appStoreQueue = [...trackedAppStore];
      if (queue.length === 0 && appStoreQueue.length === 0) {
        showToast('全部订阅在 15 分钟内已检查过，可点击强制全查');
        return;
      }

      setChecking(true);
      setCheckProgress({ current: 0, total: queue.length + appStoreQueue.length });

      let updatedCount = 0;
      let atomUpdatedCount = 0;
      let notModifiedCount = 0;
      let failedCount = 0;
      let rateLimitedMsg: string | null = null;
      const skippedCount = tracked.length - queue.length;

      try {
        for (let i = 0; i < appStoreQueue.length; i += 1) {
          const entry = appStoreQueue[i];
          setCheckProgress({ current: i + 1, total: queue.length + appStoreQueue.length });
          try {
            const snap = await fetchOfficialAppStoreVersion(entry.trackId, entry.country);
            if (snap) {
              const changed = Boolean(snap.version && snap.version !== entry.officialVersion);
              if (changed) updatedCount += 1;
              setTrackedAppStore((prev) =>
                prev.map((item) =>
                  item.id === entry.id
                    ? {
                        ...item,
                        bundleId: snap.bundleId || item.bundleId,
                        name: snap.name || item.name,
                        iconUrl: snap.iconUrl || item.iconUrl,
                        officialVersion: snap.version || item.officialVersion,
                        releaseNotes: snap.releaseNotes || item.releaseNotes,
                        currentVersionReleaseDate:
                          snap.currentVersionReleaseDate ?? item.currentVersionReleaseDate,
                        fileSizeBytes: snap.fileSizeBytes || item.fileSizeBytes,
                        storeUrl: snap.storeUrl || item.storeUrl,
                        lastCheckedAt: new Date().toISOString(),
                        errorMessage: undefined,
                      }
                    : item
                )
              );
            }
          } catch {
            failedCount += 1;
          }
        }

        for (let i = 0; i < queue.length; i += 1) {
          const existing = queue[i];
          setCheckProgress({
            current: appStoreQueue.length + i + 1,
            total: queue.length + appStoreQueue.length,
          });
          try {
            const preferApk =
              isAndroidCompanion() && existing.repo.toLowerCase() === 'therenery/ipafetch';
            const result = await checkTrackedRepoUpdate(existing, { preferApk });
            if (result.status === 'updated') {
              updatedCount += 1;
              if (result.viaAtomFallback) {
                atomUpdatedCount += 1;
              }
            } else if (result.status === 'not-modified') {
              notModifiedCount += 1;
            }
            setTracked((prev) =>
              prev.map((item) => (item.id === existing.id ? result.repo : item))
            );
          } catch (err) {
            if (err instanceof GitHubRateLimitError) {
              rateLimitedMsg = err.message;
              setTracked((prev) =>
                prev.map((item) =>
                  item.id === existing.id
                    ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: err.message }
                    : item
                )
              );
              break;
            }
            failedCount += 1;
            const message = err instanceof Error ? err.message : '网络异常';
            setTracked((prev) =>
              prev.map((item) =>
                item.id === existing.id
                  ? { ...item, lastCheckedAt: new Date().toISOString(), errorMessage: message }
                  : item
              )
            );
          }
        }

        if (rateLimitedMsg) {
          showToast(`已中止后续检查：${rateLimitedMsg}`);
        } else if (atomUpdatedCount > 0) {
          showToast('当前通过 Atom 兜底检测到新版本，API 限流恢复后可获取直链');
        } else {
          const parts: string[] = [];
          if (updatedCount > 0) parts.push(`发现 ${updatedCount} 个新版本`);
          if (notModifiedCount > 0) parts.push(`${notModifiedCount} 项命中缓存`);
          if (skippedCount > 0) parts.push(`跳过 ${skippedCount} 项冷却中`);
          if (failedCount > 0) parts.push(`${failedCount} 项失败`);
          showToast(parts.length > 0 ? parts.join('，') : '全部订阅已是最新版本');
        }
      } finally {
        setChecking(false);
        setCheckProgress(null);
      }
    },
    [checking, checkingRepoId, tracked, trackedAppStore, showToast]
  );

  const handleSelectTracked = useCallback(
    (item: TrackedRepo) => {
      setSheetItem({ kind: 'tracked', item });
      if (item.hasUpdate) {
        setTracked((prev) =>
          prev.map((entry) =>
            entry.id === item.id
              ? { ...entry, hasUpdate: false, latestVersion: undefined }
              : entry
          )
        );
      }
    },
    [setSheetItem]
  );

  const handleTrackFromSheet = useCallback(
    (repo: TrackedRepo) => {
      handleAddTracked(repo);
      showToast('已加入追踪列表');
    },
    [handleAddTracked, showToast]
  );

  const handleTrackGithubRepoSlug = useCallback(
    async (slug: string) => {
      try {
        const preferApk =
          isAndroidCompanion() && slug.toLowerCase() === 'therenery/ipafetch';
        const repo = await sniffGitHubRepo(slug, { preferApk });
        handleAddTracked(repo);
        showToast(`已加入追踪 ${repo.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '嗅探 GitHub 仓库失败';
        showToast(msg);
      }
    },
    [handleAddTracked, showToast]
  );

  return {
    tracked,
    setTracked,
    trackedAppStore,
    setTrackedAppStore,
    checking,
    checkingRepoId,
    checkProgress,
    trackedAppStoreIds,
    trackedRepoNames,
    handleTrackAppStore,
    handleRemoveTrackedAppStore,
    handleUpdateInstalledVersion,
    handleCheckAppStoreSingle,
    handleAddTracked,
    handleRemoveTracked,
    handleCheckSingleTracked,
    handleCheckUpdates,
    handleSelectTracked,
    handleTrackFromSheet,
    handleTrackGithubRepoSlug,
  };
}
