import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ExternalAppTemplate,
  ExternalSearchTemplate,
  TelegramBotConfig,
} from '../types/app';
import type { GitHubMirrorConfig } from '../lib/downloadMirror';
import type { ExternalJumpTemplate } from '../lib/externalTemplates';
import {
  ALL_OPEN_SOURCE_CHANNEL_IDS,
  getLocalDateKey,
  incrementBotDailyCount,
  loadActiveTgBotId,
  loadAppTemplates,
  loadBlockedFeedIds,
  loadDeviceProfile,
  loadEnabledChannels,
  loadExternalTemplates,
  loadGitHubMirrorConfig,
  loadPreferFirefox,
  loadSearchTemplates,
  loadTelegramBots,
  normalizeTelegramBot,
  saveActiveTgBotId,
  saveAppTemplates,
  saveBlockedFeedIds,
  saveDeviceProfile,
  saveEnabledChannels,
  saveExternalTemplates,
  saveGitHubMirrorConfig,
  savePreferFirefox,
  saveSearchTemplates,
  saveTelegramBots,
} from '../lib/storage';
import type { DeviceProfile, OpenSourceChannelId } from '../lib/storage';

export function useAppSettings(options: {
  showToast: (msg: string, action?: { label: string; onClick: () => void }) => void;
  dismissToast: () => void;
  closeSheet: () => void;
}) {
  const { showToast, dismissToast, closeSheet } = options;

  const [searchTemplates, setSearchTemplates] = useState<ExternalSearchTemplate[]>(() =>
    loadSearchTemplates()
  );
  const [appTemplates, setAppTemplates] = useState<ExternalAppTemplate[]>(() =>
    loadAppTemplates()
  );
  const appTemplatesRef = useRef<ExternalAppTemplate[]>(appTemplates);

  const [telegramBots, setTelegramBots] = useState<TelegramBotConfig[]>(() =>
    loadTelegramBots()
  );
  const telegramBotsRef = useRef<TelegramBotConfig[]>(telegramBots);
  const [activeTgBotId, setActiveTgBotId] = useState<string>(() =>
    loadActiveTgBotId(loadTelegramBots())
  );

  const [externalTemplates, setExternalTemplates] = useState<ExternalJumpTemplate[]>(() =>
    loadExternalTemplates()
  );
  const [preferFirefox, setPreferFirefox] = useState<boolean>(() => loadPreferFirefox());
  const [githubMirror, setGithubMirror] = useState<GitHubMirrorConfig>(() =>
    loadGitHubMirrorConfig()
  );
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile | null>(() =>
    loadDeviceProfile()
  );
  const [enabledChannels, setEnabledChannels] = useState<OpenSourceChannelId[]>(() =>
    loadEnabledChannels()
  );
  const [blockedFeedIds, setBlockedFeedIds] = useState<string[]>(() => loadBlockedFeedIds());

  useEffect(() => {
    saveBlockedFeedIds(blockedFeedIds);
  }, [blockedFeedIds]);

  useEffect(() => {
    saveGitHubMirrorConfig(githubMirror);
  }, [githubMirror]);

  useEffect(() => {
    saveExternalTemplates(externalTemplates);
  }, [externalTemplates]);

  useEffect(() => {
    savePreferFirefox(preferFirefox);
  }, [preferFirefox]);

  useEffect(() => {
    saveSearchTemplates(searchTemplates);
  }, [searchTemplates]);

  useEffect(() => {
    saveAppTemplates(appTemplates);
    appTemplatesRef.current = appTemplates;
  }, [appTemplates]);

  useEffect(() => {
    saveTelegramBots(telegramBots);
    telegramBotsRef.current = telegramBots;
  }, [telegramBots]);

  useEffect(() => {
    saveActiveTgBotId(activeTgBotId);
  }, [activeTgBotId]);

  const handleUnblockFeedId = useCallback(
    (blockId: string) => {
      const normalized = blockId.trim().toLowerCase();
      setBlockedFeedIds((prev) => prev.filter((item) => item !== normalized));
      showToast('已恢复推荐');
    },
    [showToast]
  );

  const handleClearBlockedFeedIds = useCallback(() => {
    setBlockedFeedIds([]);
    showToast('已恢复全部被屏蔽项目');
  }, [showToast]);

  const handleBlockFeedId = useCallback(
    (blockId: string, label: string) => {
      const normalized = blockId.trim().toLowerCase();
      setBlockedFeedIds((prev) => (prev.includes(normalized) ? prev : [...prev, normalized]));
      closeSheet();
      showToast(`已屏蔽「${label}」`, {
        label: '撤销',
        onClick: () => {
          setBlockedFeedIds((prev) => prev.filter((item) => item !== normalized));
          dismissToast();
        },
      });
    },
    [closeSheet, dismissToast, showToast]
  );

  const handleAddExternalTemplate = useCallback(
    (tpl: ExternalJumpTemplate) => {
      setExternalTemplates((prev) => {
        const key = tpl.urlTemplate.trim().toLowerCase();
        if (prev.some((item) => item.urlTemplate.trim().toLowerCase() === key)) {
          return prev;
        }
        return [...prev, tpl];
      });
      showToast(`已添加外部模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveExternalTemplate = useCallback(
    (id: string) => {
      setExternalTemplates((prev) => prev.filter((item) => item.id !== id));
      showToast('已删除外部模板');
    },
    [showToast]
  );

  const handleAddTemplate = useCallback(
    (tpl: ExternalSearchTemplate) => {
      setSearchTemplates((prev) => [tpl, ...prev]);
      showToast(`已添加模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveTemplate = useCallback(
    (id: string) => {
      setSearchTemplates((prev) => prev.filter((item) => item.id !== id));
      showToast('已删除搜索模板');
    },
    [showToast]
  );

  const handleAddAppTemplate = useCallback(
    (tpl: ExternalAppTemplate) => {
      setAppTemplates((prev) => [...prev, tpl]);
      showToast(`已添加外部模板 ${tpl.name}`);
    },
    [showToast]
  );

  const handleRemoveAppTemplate = useCallback(
    (id: string) => {
      setAppTemplates((prev) => prev.filter((item) => item.id !== id || Boolean(item.isPreset)));
      showToast('已删除外部模板');
    },
    [showToast]
  );

  const handleResetChannels = useCallback(() => {
    setEnabledChannels([...ALL_OPEN_SOURCE_CHANNEL_IDS]);
    saveEnabledChannels([...ALL_OPEN_SOURCE_CHANNEL_IDS]);
    showToast('已恢复全部开源频道');
  }, [showToast]);

  const applyOnboardingProfile = useCallback(
    (profile: DeviceProfile, channels: OpenSourceChannelId[]) => {
      setDeviceProfile(profile);
      setEnabledChannels(channels);
      saveDeviceProfile(profile);
      saveEnabledChannels(channels);
    },
    []
  );

  const handleSelectTgBot = useCallback((id: string) => {
    setActiveTgBotId(id);
  }, []);

  const handleAddTgBot = useCallback(
    (bot: Omit<TelegramBotConfig, 'dailyCount' | 'dailyCountDate'>) => {
      const normalized = normalizeTelegramBot(bot, getLocalDateKey());
      if (!normalized) {
        showToast('机器人用户名格式无效');
        return;
      }
      setTelegramBots((prev) => {
        const key = normalized.username.toLowerCase();
        const existing = prev.find((b) => b.username.toLowerCase() === key);
        if (existing) {
          return prev.map((b) =>
            b.id === existing.id
              ? {
                  ...existing,
                  name: normalized.name,
                  payloadTemplate: normalized.payloadTemplate,
                  note: normalized.note,
                }
              : b
          );
        }
        return [...prev, normalized];
      });
      setActiveTgBotId(normalized.id);
      showToast(`已保存机器人 ${normalized.name}`);
    },
    [showToast]
  );

  const handleUpdateTgBot = useCallback(
    (bot: TelegramBotConfig) => {
      const normalized = normalizeTelegramBot(bot, getLocalDateKey());
      if (!normalized) {
        showToast('机器人用户名格式无效');
        return;
      }
      setTelegramBots((prev) =>
        prev.map((item) =>
          item.id === bot.id
            ? {
                ...normalized,
                id: bot.id,
                dailyCount: item.dailyCount,
                dailyCountDate: item.dailyCountDate,
              }
            : item
        )
      );
      showToast(`已更新机器人 ${normalized.name}`);
    },
    [showToast]
  );

  const handleRemoveTgBot = useCallback(
    (id: string) => {
      setTelegramBots((prev) => {
        if (prev.length <= 1) {
          showToast('至少保留一个机器人配置');
          return prev;
        }
        const next = prev.filter((item) => item.id !== id);
        if (activeTgBotId === id && next[0]) {
          setActiveTgBotId(next[0].id);
        }
        showToast('已删除机器人');
        return next;
      });
    },
    [activeTgBotId, showToast]
  );

  const handleIncrementTgBotCount = useCallback((id: string) => {
    setTelegramBots((prev) => incrementBotDailyCount(prev, id, getLocalDateKey()));
  }, []);

  return {
    searchTemplates,
    setSearchTemplates,
    appTemplates,
    setAppTemplates,
    appTemplatesRef,
    telegramBots,
    setTelegramBots,
    telegramBotsRef,
    activeTgBotId,
    externalTemplates,
    setExternalTemplates,
    preferFirefox,
    setPreferFirefox,
    githubMirror,
    setGithubMirror,
    deviceProfile,
    enabledChannels,
    blockedFeedIds,
    setBlockedFeedIds,
    handleUnblockFeedId,
    handleClearBlockedFeedIds,
    handleBlockFeedId,
    handleAddExternalTemplate,
    handleRemoveExternalTemplate,
    handleAddTemplate,
    handleRemoveTemplate,
    handleAddAppTemplate,
    handleRemoveAppTemplate,
    handleResetChannels,
    applyOnboardingProfile,
    handleSelectTgBot,
    handleAddTgBot,
    handleUpdateTgBot,
    handleRemoveTgBot,
    handleIncrementTgBotCount,
  };
}
