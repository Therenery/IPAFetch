import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { SheetItem } from '../components/AppDetailSheet';
import type { AltStoreRepoEntry, AppEntry, TrackedRepo } from '../types/app';
import { fetchAltStoreSource } from '../lib/altstore';
import { normalizeAppKey } from '../lib/feed';
import { checkTrackedRepoUpdate, sniffGitHubRepo } from '../lib/github';
import { lookupAppStoreApp } from '../lib/itunes';
import { isAndroidCompanion } from '../lib/nativeBridge';

export function useSheetRefresh(options: {
  tracked: TrackedRepo[];
  setTracked: Dispatch<SetStateAction<TrackedRepo[]>>;
  setApps: Dispatch<SetStateAction<AppEntry[]>>;
  setPresetRepos: Dispatch<SetStateAction<AltStoreRepoEntry[]>>;
  setCustomRepos: Dispatch<SetStateAction<AltStoreRepoEntry[]>>;
  presetReposRef: MutableRefObject<AltStoreRepoEntry[]>;
  customReposRef: MutableRefObject<AltStoreRepoEntry[]>;
  setSheetItem: Dispatch<SetStateAction<SheetItem | null>>;
  showToast: (msg: string) => void;
}) {
  const {
    tracked,
    setTracked,
    setApps,
    setPresetRepos,
    setCustomRepos,
    presetReposRef,
    customReposRef,
    setSheetItem,
    showToast,
  } = options;

  return useCallback(
    async (target: SheetItem) => {
      if (target.kind === 'catalog' || target.kind === 'tracked') {
        const repoName = target.kind === 'catalog' ? target.app.repo : target.item.repo;
        const preferApk =
          isAndroidCompanion() && repoName.toLowerCase() === 'therenery/ipafetch';
        const existingTracked = tracked.find(
          (entry) => entry.repo.toLowerCase() === repoName.toLowerCase()
        );
        try {
          if (existingTracked) {
            const result = await checkTrackedRepoUpdate(existingTracked, { preferApk });
            setTracked((prev) =>
              prev.map((entry) => (entry.id === existingTracked.id ? result.repo : entry))
            );
            if (target.kind === 'tracked') {
              setSheetItem({ kind: 'tracked', item: result.repo });
            } else {
              const refreshedCatalog: AppEntry = {
                ...target.app,
                version: result.repo.version,
                releaseName: result.repo.releaseName,
                publishedAt: result.repo.publishedAt,
                releaseUrl: result.repo.releaseUrl,
                releaseNotes: result.repo.releaseNotes,
                stars: result.repo.stars,
                assets: result.repo.assets,
              };
              setApps((prev) =>
                prev.map((entry) => (entry.id === target.app.id ? refreshedCatalog : entry))
              );
              setSheetItem({ kind: 'catalog', app: refreshedCatalog });
            }
            if (result.status === 'not-modified') {
              showToast('当前已是最新版本');
            } else if (result.status === 'updated') {
              showToast(`发现新版本 ${result.repo.version}`);
            } else {
              showToast('已获取最新发行版');
            }
            return;
          }

          const fresh = await sniffGitHubRepo(repoName, { preferApk });
          if (target.kind === 'tracked') {
            setSheetItem({ kind: 'tracked', item: fresh });
          } else {
            const refreshedCatalog: AppEntry = {
              ...target.app,
              version: fresh.version,
              releaseName: fresh.releaseName,
              publishedAt: fresh.publishedAt,
              releaseUrl: fresh.releaseUrl,
              releaseNotes: fresh.releaseNotes,
              stars: fresh.stars,
              assets: fresh.assets,
            };
            setApps((prev) =>
              prev.map((entry) => (entry.id === target.app.id ? refreshedCatalog : entry))
            );
            setSheetItem({ kind: 'catalog', app: refreshedCatalog });
          }
          showToast(
            fresh.version !== (target.kind === 'catalog' ? target.app.version : target.item.version)
              ? `发现新版本 ${fresh.version}`
              : '当前已是最新版本'
          );
        } catch (err) {
          showToast(err instanceof Error ? err.message : '检查更新失败，请稍后重试');
        }
        return;
      }

      if (target.kind === 'repoApp') {
        const ownerRepo = [...customReposRef.current, ...presetReposRef.current].find(
          (repo) => repo.name === target.repoName
        );
        if (!ownerRepo) {
          showToast('未找到所属软件源地址');
          return;
        }
        try {
          const refreshedRepo = await fetchAltStoreSource(ownerRepo.sourceUrl);
          if (ownerRepo.isPreset) {
            setPresetRepos((prev) =>
              prev.map((entry) =>
                entry.id === ownerRepo.id
                  ? { ...entry, ...refreshedRepo, id: entry.id, isPreset: true }
                  : entry
              )
            );
          } else {
            setCustomRepos((prev) =>
              prev.map((entry) =>
                entry.id === ownerRepo.id
                  ? { ...entry, ...refreshedRepo, id: entry.id, isPreset: false }
                  : entry
              )
            );
          }
          const bid = (target.app.bundleIdentifier || '').trim().toLowerCase();
          const nameKey = normalizeAppKey(target.app.name);
          const updatedApp = refreshedRepo.apps.find(
            (a) =>
              (bid && (a.bundleIdentifier || '').trim().toLowerCase() === bid) ||
              normalizeAppKey(a.name) === nameKey
          );
          if (updatedApp) {
            setSheetItem({ kind: 'repoApp', app: updatedApp, repoName: target.repoName });
            showToast(
              updatedApp.version !== target.app.version
                ? `发现新版本 ${updatedApp.version}`
                : '当前已是最新版本'
            );
          } else {
            showToast('源已刷新，未匹配到同名条目');
          }
        } catch (err) {
          showToast(err instanceof Error ? err.message : '刷新软件源失败');
        }
        return;
      }

      if (target.kind === 'appStore') {
        try {
          const detail = await lookupAppStoreApp(target.app.id, target.app.country);
          if (detail) {
            const merged = { ...target.app, ...detail };
            setSheetItem({ kind: 'appStore', app: merged });
            showToast(
              detail.version && detail.version !== target.app.version
                ? `已更新至版本 ${detail.version}`
                : '当前已是最新版本'
            );
          } else {
            showToast('未获取到更多官方信息');
          }
        } catch (err) {
          showToast(err instanceof Error ? err.message : '刷新官方信息失败');
        }
      }
    },
    [
      tracked,
      setTracked,
      setApps,
      setPresetRepos,
      setCustomRepos,
      presetReposRef,
      customReposRef,
      setSheetItem,
      showToast,
    ]
  );
}
