import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  AltStoreRepoEntry,
  ExternalAppTemplate,
  ExternalSearchTemplate,
  TelegramBotConfig,
  TrackedAppStoreItem,
  TrackedRepo,
} from '../types/app';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import type { GitHubMirrorConfig } from '../lib/downloadMirror';
import { batchImportSources, fetchAltStoreSource } from '../lib/altstore';
import { loadConfigPackFromInput } from '../lib/configPack';
import type { IPAFetchConfigPack } from '../lib/configPack';
import {
  extractWebQueryDeepLink,
  getDeepLinkFingerprint,
  parseClipboardSourceCandidate,
  parseDeepLinkUrl,
  stripDeepLinkQueryParams,
} from '../lib/deepLink';
import type { ParsedDeepLink } from '../lib/deepLink';
import { decodeSourceInput } from '../lib/sourceKey';
import {
  exportBackupJson,
  getLocalDateKey,
  normalizeTelegramBot,
  parseAndMergeBackupJson,
} from '../lib/storage';

export function useImportAndDeepLink(options: {
  customRepos: AltStoreRepoEntry[];
  setCustomRepos: Dispatch<SetStateAction<AltStoreRepoEntry[]>>;
  customReposRef: MutableRefObject<AltStoreRepoEntry[]>;
  handleAddCustomRepo: (repo: AltStoreRepoEntry) => void;
  handleAddCustomRepos: (repos: AltStoreRepoEntry[]) => void;
  tracked: TrackedRepo[];
  setTracked: Dispatch<SetStateAction<TrackedRepo[]>>;
  trackedAppStore: TrackedAppStoreItem[];
  setTrackedAppStore: Dispatch<SetStateAction<TrackedAppStoreItem[]>>;
  searchTemplates: ExternalSearchTemplate[];
  setSearchTemplates: Dispatch<SetStateAction<ExternalSearchTemplate[]>>;
  appTemplates: ExternalAppTemplate[];
  setAppTemplates: Dispatch<SetStateAction<ExternalAppTemplate[]>>;
  appTemplatesRef: MutableRefObject<ExternalAppTemplate[]>;
  externalTemplates: ExternalJumpTemplate[];
  setExternalTemplates: Dispatch<SetStateAction<ExternalJumpTemplate[]>>;
  telegramBots: TelegramBotConfig[];
  setTelegramBots: Dispatch<SetStateAction<TelegramBotConfig[]>>;
  telegramBotsRef: MutableRefObject<TelegramBotConfig[]>;
  blockedFeedIds: string[];
  setBlockedFeedIds: Dispatch<SetStateAction<string[]>>;
  githubMirror: GitHubMirrorConfig;
  setGithubMirror: Dispatch<SetStateAction<GitHubMirrorConfig>>;
  preferFirefox: boolean;
  setPreferFirefox: Dispatch<SetStateAction<boolean>>;
  showToast: (msg: string) => void;
}) {
  const {
    customRepos,
    setCustomRepos,
    customReposRef,
    handleAddCustomRepo,
    handleAddCustomRepos,
    tracked,
    setTracked,
    trackedAppStore,
    setTrackedAppStore,
    searchTemplates,
    setSearchTemplates,
    appTemplates,
    setAppTemplates,
    appTemplatesRef,
    externalTemplates,
    setExternalTemplates,
    telegramBots,
    setTelegramBots,
    telegramBotsRef,
    blockedFeedIds,
    setBlockedFeedIds,
    githubMirror,
    setGithubMirror,
    preferFirefox,
    setPreferFirefox,
    showToast,
  } = options;

  const [pendingImport, setPendingImport] = useState<ParsedDeepLink | null>(null);
  const [confirmImporting, setConfirmImporting] = useState(false);
  const [confirmImportError, setConfirmImportError] = useState<string | null>(null);
  const [clipboardCandidate, setClipboardCandidate] = useState<ParsedDeepLink | null>(null);
  const dismissedClipboardRef = useRef<Set<string>>(new Set());

  const openImportConfirm = useCallback((link: ParsedDeepLink) => {
    setConfirmImportError(null);
    setPendingImport(link);
  }, []);

  const clearPendingImport = useCallback(() => {
    setPendingImport(null);
    setConfirmImportError(null);
  }, []);

  const handleRequestClipboardImport = useCallback(
    (link: ParsedDeepLink) => {
      setClipboardCandidate(null);
      openImportConfirm(link);
    },
    [openImportConfirm]
  );

  const dismissClipboardCandidate = useCallback((candidate: ParsedDeepLink) => {
    dismissedClipboardRef.current.add(getDeepLinkFingerprint(candidate));
    setClipboardCandidate(null);
  }, []);

  const isSourceAlreadyPresent = useCallback(
    (link: ParsedDeepLink): boolean => {
      if ((link.kind === 'add-repo' || link.kind === 'subscribe') && link.targetUrl) {
        const key = link.targetUrl.trim().toLowerCase();
        return customReposRef.current.some(
          (repo) => repo.sourceUrl.trim().toLowerCase() === key
        );
      }
      if (link.kind === 'import' && link.decodedPreview && link.decodedPreview.repos.length > 0) {
        const existingSet = new Set(
          customReposRef.current.map((repo) => repo.sourceUrl.trim().toLowerCase())
        );
        return (
          link.decodedPreview.templates.length === 0 &&
          link.decodedPreview.bots.length === 0 &&
          link.decodedPreview.repos.every((url) => existingSet.has(url.trim().toLowerCase()))
        );
      }
      return false;
    },
    [customReposRef]
  );

  useEffect(() => {
    const queryLink = extractWebQueryDeepLink(window.location.search);
    if (queryLink) {
      const cleaned = stripDeepLinkQueryParams(window.location.href);
      if (cleaned !== null) {
        window.history.replaceState({}, '', cleaned);
      }
      openImportConfirm(queryLink);
    }

    const pendingNative = window.__IPAFETCH_PENDING_DEEPLINK__;
    if (typeof pendingNative === 'string' && pendingNative.trim()) {
      window.__IPAFETCH_PENDING_DEEPLINK__ = null;
      const parsed = parseDeepLinkUrl(pendingNative, 'deeplink');
      if (parsed) {
        openImportConfirm(parsed);
      }
    }

    const handleNativeDeepLink = (event: Event) => {
      const custom = event as CustomEvent<string>;
      const raw = typeof custom.detail === 'string' ? custom.detail : '';
      if (!raw) return;
      window.__IPAFETCH_PENDING_DEEPLINK__ = null;
      const parsed = parseDeepLinkUrl(raw, 'deeplink');
      if (parsed) {
        openImportConfirm(parsed);
      }
    };

    const handleClipboardCandidate = (event: Event) => {
      const custom = event as CustomEvent<string>;
      const raw = typeof custom.detail === 'string' ? custom.detail : '';
      if (!raw) return;
      const parsed = parseClipboardSourceCandidate(raw);
      if (!parsed) return;
      const fp = getDeepLinkFingerprint(parsed);
      if (dismissedClipboardRef.current.has(fp) || isSourceAlreadyPresent(parsed)) {
        return;
      }
      setClipboardCandidate(parsed);
    };

    window.addEventListener('ipafetch-deeplink', handleNativeDeepLink);
    window.addEventListener('ipafetch-clipboard-candidate', handleClipboardCandidate);
    return () => {
      window.removeEventListener('ipafetch-deeplink', handleNativeDeepLink);
      window.removeEventListener('ipafetch-clipboard-candidate', handleClipboardCandidate);
    };
  }, [openImportConfirm, isSourceAlreadyPresent]);

  const handleImportConfigPack = useCallback(
    async (
      pack: IPAFetchConfigPack
    ): Promise<{
      addedRepos: number;
      failedRepos: number;
      addedTemplates: number;
      addedBots: number;
    }> => {
      let addedRepos = 0;
      let failedRepos = 0;

      if (pack.repos.length > 0) {
        const result = await batchImportSources(pack.repos.join('\n'));
        failedRepos = result.failed.length;
        if (result.succeeded.length > 0) {
          const existingUrls = new Set(
            customReposRef.current.map((item) => item.sourceUrl.trim().toLowerCase())
          );
          const batchSeen = new Set<string>();
          for (const repo of result.succeeded) {
            const key = repo.sourceUrl.trim().toLowerCase();
            if (!existingUrls.has(key) && !batchSeen.has(key)) {
              batchSeen.add(key);
              addedRepos += 1;
            }
          }
          handleAddCustomRepos(result.succeeded);
        }
      }

      let addedTemplates = 0;
      if (pack.templates.length > 0) {
        const seen = new Set(
          appTemplatesRef.current.map((item) => item.urlTemplate.trim().toLowerCase())
        );
        const newTemplates: ExternalAppTemplate[] = [];
        for (const tpl of pack.templates) {
          const key = tpl.urlTemplate.trim().toLowerCase();
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);
          newTemplates.push({
            id: `app-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: tpl.name.trim(),
            urlTemplate: tpl.urlTemplate.trim(),
            isPreset: false,
          });
        }
        addedTemplates = newTemplates.length;
        if (newTemplates.length > 0) {
          setAppTemplates((prev) => {
            const prevSeen = new Set(prev.map((item) => item.urlTemplate.trim().toLowerCase()));
            const deduped = newTemplates.filter((item) => {
              const key = item.urlTemplate.trim().toLowerCase();
              if (prevSeen.has(key)) return false;
              prevSeen.add(key);
              return true;
            });
            return deduped.length > 0 ? [...prev, ...deduped] : prev;
          });
        }
      }

      let addedBots = 0;
      if (Array.isArray(pack.bots) && pack.bots.length > 0) {
        const todayKey = getLocalDateKey();
        const existingUsers = new Set(
          telegramBotsRef.current.map((item) => item.username.toLowerCase())
        );
        const additions: TelegramBotConfig[] = [];
        for (const rawBot of pack.bots) {
          const normalized = normalizeTelegramBot(rawBot, todayKey);
          if (!normalized) continue;
          const key = normalized.username.toLowerCase();
          if (existingUsers.has(key)) continue;
          existingUsers.add(key);
          additions.push(normalized);
        }
        addedBots = additions.length;
        if (additions.length > 0) {
          setTelegramBots((prev) => {
            const seen = new Set(prev.map((item) => item.username.toLowerCase()));
            const merged = additions.filter((item) => !seen.has(item.username.toLowerCase()));
            return merged.length > 0 ? [...prev, ...merged] : prev;
          });
        }
      }

      const failSuffix = failedRepos > 0 ? `，${failedRepos} 个源导入失败` : '';
      const botSuffix = addedBots > 0 ? `、${addedBots} 个机器人` : '';
      showToast(
        `配置包导入完成：新增 ${addedRepos} 个软件源、${addedTemplates} 个查询模板${botSuffix}${failSuffix}`
      );
      return { addedRepos, failedRepos, addedTemplates, addedBots };
    },
    [
      customReposRef,
      appTemplatesRef,
      telegramBotsRef,
      handleAddCustomRepos,
      setAppTemplates,
      setTelegramBots,
      showToast,
    ]
  );

  const handleConfirmPendingImport = useCallback(async () => {
    if (!pendingImport || confirmImporting) return;
    setConfirmImporting(true);
    setConfirmImportError(null);
    const current = pendingImport;

    try {
      if (current.kind === 'subscribe' && current.targetUrl) {
        const pack = await loadConfigPackFromInput(current.targetUrl);
        await handleImportConfigPack(pack);
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
        return;
      }

      if (current.kind === 'add-repo' && current.targetUrl) {
        const repo = await fetchAltStoreSource(current.targetUrl);
        handleAddCustomRepo(repo);
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
        return;
      }

      if (current.kind === 'import' && current.sourceKey) {
        const decoded = decodeSourceInput(current.sourceKey);
        await handleImportConfigPack({
          format: 'ipafetch-pack',
          version: 1,
          name: decoded.name || decoded.label,
          description: decoded.description,
          repos: decoded.repos,
          templates: decoded.templates,
          bots: decoded.bots,
        });
        dismissedClipboardRef.current.add(getDeepLinkFingerprint(current));
        setPendingImport(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败，请确认链接可访问且格式有效';
      setConfirmImportError(message);
    } finally {
      setConfirmImporting(false);
    }
  }, [pendingImport, confirmImporting, handleImportConfigPack, handleAddCustomRepo]);

  const handleExportBackup = useCallback(() => {
    const json = exportBackupJson(
      tracked,
      customRepos,
      searchTemplates,
      appTemplates,
      telegramBots,
      blockedFeedIds,
      githubMirror,
      {
        trackedAppStore,
        externalTemplates,
        preferFirefox,
      }
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ipafetch-backup.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('已导出完整备份');
  }, [
    tracked,
    trackedAppStore,
    customRepos,
    searchTemplates,
    appTemplates,
    externalTemplates,
    telegramBots,
    blockedFeedIds,
    githubMirror,
    preferFirefox,
    showToast,
  ]);

  const handleImportBackup = useCallback(
    (rawJson: string) => {
      try {
        const result = parseAndMergeBackupJson(
          rawJson,
          tracked,
          customRepos,
          searchTemplates,
          appTemplates,
          telegramBots,
          blockedFeedIds,
          githubMirror,
          {
            trackedAppStore,
            externalTemplates,
            preferFirefox,
          }
        );
        setTracked(result.tracked);
        setTrackedAppStore(result.trackedAppStore);
        setCustomRepos(result.customRepos);
        setSearchTemplates(result.searchTemplates);
        setAppTemplates(result.appTemplates);
        setExternalTemplates(result.externalTemplates);
        setTelegramBots(result.telegramBots);
        setBlockedFeedIds(result.blockedFeedIds);
        if (result.updatedGithubMirror) {
          setGithubMirror(result.githubMirror);
        }
        if (result.updatedPreferFirefox) {
          setPreferFirefox(result.preferFirefox);
        }

        const parts: string[] = [];
        if (result.addedTracked > 0) parts.push(`新增 ${result.addedTracked} 条追踪`);
        if (result.addedTrackedAppStore > 0) parts.push(`新增 ${result.addedTrackedAppStore} 条官方追踪`);
        if (result.addedRepos > 0) parts.push(`新增 ${result.addedRepos} 个软件源`);
        if (result.addedTemplates > 0) parts.push(`新增 ${result.addedTemplates} 个模板`);
        if (result.addedAppTemplates > 0) parts.push(`新增 ${result.addedAppTemplates} 个外部模板`);
        if (result.addedExternalTemplates > 0) parts.push(`新增 ${result.addedExternalTemplates} 个自定义跳转模板`);
        if (result.addedBots > 0) parts.push(`新增 ${result.addedBots} 个机器人`);
        if (result.addedBlockedFeedIds > 0) parts.push(`新增 ${result.addedBlockedFeedIds} 条屏蔽记录`);
        if (result.updatedGithubMirror) parts.push('已同步下载加速配置');
        if (result.updatedPreferFirefox) parts.push('已同步 Firefox 外跳偏好');

        if (parts.length > 0) {
          showToast(`导入成功：${parts.join('、')}`);
        } else {
          showToast('备份已合并，未发现新增条目');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '导入失败，请检查 JSON 格式';
        showToast(message);
      }
    },
    [
      tracked,
      trackedAppStore,
      customRepos,
      searchTemplates,
      appTemplates,
      externalTemplates,
      telegramBots,
      blockedFeedIds,
      githubMirror,
      preferFirefox,
      setTracked,
      setTrackedAppStore,
      setCustomRepos,
      setSearchTemplates,
      setAppTemplates,
      setExternalTemplates,
      setTelegramBots,
      setBlockedFeedIds,
      setGithubMirror,
      setPreferFirefox,
      showToast,
    ]
  );

  return {
    pendingImport,
    confirmImporting,
    confirmImportError,
    clipboardCandidate,
    openImportConfirm,
    clearPendingImport,
    handleRequestClipboardImport,
    dismissClipboardCandidate,
    handleImportConfigPack,
    handleConfirmPendingImport,
    handleExportBackup,
    handleImportBackup,
  };
}
