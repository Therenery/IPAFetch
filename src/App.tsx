import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppEntry, AppsIndex, TrackedRepo } from './types/app';
import { sniffGitHubRepo } from './lib/github';
import {
  loadTrackedRepos,
  parseAndMergeImportedJson,
  saveTrackedRepos,
} from './lib/storage';
import { DiscoverTab } from './components/DiscoverTab';
import { SearchTab } from './components/SearchTab';
import { TrackerTab } from './components/TrackerTab';
import { TabBar } from './components/TabBar';
import type { TabId } from './components/TabBar';
import { AppDetailSheet } from './components/AppDetailSheet';
import type { SheetItem } from './components/AppDetailSheet';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('discover');
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tracked, setTracked] = useState<TrackedRepo[]>(() => loadTrackedRepos());
  const [checking, setChecking] = useState(false);
  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    saveTrackedRepos(tracked);
  }, [tracked]);

  const fetchIndex = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('./data/apps.json', { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(`索引响应异常，状态码 ${response.status}`);
      }
      const data = (await response.json()) as AppsIndex;
      setApps(Array.isArray(data.apps) ? data.apps : []);
      setGeneratedAt(data.generatedAt ?? null);
    } catch (err) {
      const message = err instanceof Error ? err.message : '无法读取本地应用索引';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchIndex();
  }, [fetchIndex]);

  const trackedRepoNames = useMemo(() => {
    return new Set(tracked.map((item) => item.repo.toLowerCase()));
  }, [tracked]);

  const hasUpdates = useMemo(() => {
    return tracked.some((item) => Boolean(item.hasUpdate));
  }, [tracked]);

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
    [showToast]
  );

  const handleCheckUpdates = useCallback(async () => {
    if (checking || tracked.length === 0) return;
    setChecking(true);

    let updatedCount = 0;
    let failedCount = 0;
    const snapshot = [...tracked];

    try {
      const batchSize = 4;
      const results = new Map<string, TrackedRepo>();

      for (let i = 0; i < snapshot.length; i += batchSize) {
        const batch = snapshot.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (existing) => {
            try {
              const latest = await sniffGitHubRepo(existing.repo);
              const changed =
                Boolean(latest.version) && latest.version !== existing.version;
              if (changed) {
                updatedCount += 1;
              }
              results.set(existing.id, {
                ...existing,
                ...latest,
                id: existing.id,
                addedAt: existing.addedAt,
                lastCheckedAt: new Date().toISOString(),
                hasUpdate: changed ? true : existing.hasUpdate,
                latestVersion: changed ? latest.version : existing.latestVersion,
                errorMessage: undefined,
              });
            } catch (err) {
              failedCount += 1;
              const message = err instanceof Error ? err.message : '网络异常';
              results.set(existing.id, {
                ...existing,
                lastCheckedAt: new Date().toISOString(),
                errorMessage: message,
              });
            }
          })
        );
      }

      setTracked((prev) => prev.map((item) => results.get(item.id) ?? item));

      if (updatedCount > 0) {
        showToast(
          failedCount > 0
            ? `发现 ${updatedCount} 个新版本，${failedCount} 项检查失败`
            : `发现 ${updatedCount} 个新版本`
        );
      } else if (failedCount > 0) {
        showToast(`检查完成，${failedCount} 项检查失败`);
      } else {
        showToast('全部订阅已是最新版本');
      }
    } finally {
      setChecking(false);
    }
  }, [checking, tracked, showToast]);

  const handleImport = useCallback(
    (rawJson: string) => {
      try {
        const { merged, addedCount, updatedCount } = parseAndMergeImportedJson(rawJson, tracked);
        setTracked(merged);
        if (addedCount > 0 && updatedCount > 0) {
          showToast(`已新增 ${addedCount} 条，更新 ${updatedCount} 条订阅`);
        } else if (addedCount > 0) {
          showToast(`已导入 ${addedCount} 条订阅`);
        } else if (updatedCount > 0) {
          showToast(`已更新 ${updatedCount} 条现有订阅`);
        } else {
          showToast('订阅文件为空，未发生变更');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '导入失败，请检查 JSON 格式';
        showToast(message);
      }
    },
    [tracked, showToast]
  );

  const handleSelectTracked = useCallback((item: TrackedRepo) => {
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
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-50">
      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-[calc(0.75rem+env(safe-area-inset-top))] z-[60] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2">
          <div className="rounded-full bg-slate-900/90 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur-md dark:bg-zinc-100/95 dark:text-zinc-900">
            {toast}
          </div>
        </div>
      )}

      <main className="mx-auto min-h-screen w-full max-w-lg pt-[env(safe-area-inset-top)] pb-[calc(5.75rem+env(safe-area-inset-bottom))]">
        {activeTab === 'discover' && (
          <DiscoverTab
            apps={apps}
            generatedAt={generatedAt}
            loading={loading}
            error={error}
            onRetry={() => void fetchIndex()}
            onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
          />
        )}

        {activeTab === 'search' && (
          <SearchTab
            apps={apps}
            onSelectApp={(app) => setSheetItem({ kind: 'catalog', app })}
            onTrackRepo={handleAddTracked}
            trackedRepoNames={trackedRepoNames}
            onToast={showToast}
          />
        )}

        {activeTab === 'tracker' && (
          <TrackerTab
            tracked={tracked}
            onAdd={handleAddTracked}
            onRemove={handleRemoveTracked}
            onCheckUpdates={handleCheckUpdates}
            checking={checking}
            onSelectTracked={handleSelectTracked}
            onImport={handleImport}
            onToast={showToast}
          />
        )}
      </main>

      <TabBar activeTab={activeTab} onChange={setActiveTab} hasUpdates={hasUpdates} />

      <AppDetailSheet
        item={sheetItem}
        onClose={() => setSheetItem(null)}
        onToast={showToast}
      />
    </div>
  );
}

export default App;
