import type { FormEvent, HTMLAttributes } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FolderInput,
  Info,
  Loader2,
  Package,
  Pencil,
  Plus,
  Send,
  Tag,
  Trash2,
} from 'lucide-react';
import type {
  AppStoreApp,
  ExternalAppTemplate,
  ReleaseAsset,
  TelegramBotConfig,
  TrackedAppStoreItem,
} from '../../types/app';
import type { CollisionMatch } from '../../lib/collision';
import type { ExternalJumpTemplate } from '../../lib/externalTemplates';
import { renderExternalTemplateUrl, validateExternalTemplate } from '../../lib/externalTemplates';
import { getDrmBadgeInfo } from '../../lib/drmBadge';
import { formatBytes } from '../../lib/format';
import { getQuickInstallLinks, resolveDownloadAction } from '../../lib/idroidScheme';
import { getLocalDateKey, sanitizeTgBotUsername } from '../../lib/storage';
import {
  DEFAULT_TELEGRAM_BOTS,
  renderAppTemplateUrl,
  renderBotPayload,
  validateTemplateInput,
} from '../../lib/templates';
import { AppIcon } from '../AppIcon';
import { DrmBadge } from '../DrmBadge';
import { copyText } from './detailUtils';
import type { SharedDetailRenderers } from './detailUtils';

interface AppStoreDetailContentProps extends SharedDetailRenderers {
  item: { kind: 'appStore'; app: AppStoreApp };
  appStoreDetail: AppStoreApp | null;
  enrichingAppStore: boolean;
  collisionMatches: CollisionMatch[];
  selectedCollisionIdx: number;
  setSelectedCollisionIdx: (idx: number) => void;
  copiedCollisionUrl: boolean;
  setCopiedCollisionUrl: (v: boolean) => void;
  collisionQuickInstallOpen: boolean;
  setCollisionQuickInstallOpen: (fn: (prev: boolean) => boolean) => void;
  copiedField: 'id' | 'bundleId' | null;
  handleCopyMeta: (field: 'id' | 'bundleId', value: string) => Promise<void>;
  appTemplates: ExternalAppTemplate[];
  onAddAppTemplate?: (tpl: ExternalAppTemplate) => void;
  onRemoveAppTemplate?: (id: string) => void;
  externalTemplates: ExternalJumpTemplate[];
  onAddExternalTemplate?: (tpl: ExternalJumpTemplate) => void;
  onRemoveExternalTemplate?: (id: string) => void;
  requireDisclaimerThen?: (action: () => void) => void;
  onRequestExternalJump?: (url: string, label?: string) => void;
  telegramBots: TelegramBotConfig[];
  activeTgBotId?: string;
  onSelectTgBot?: (id: string) => void;
  onAddTgBot?: (bot: Omit<TelegramBotConfig, 'dailyCount' | 'dailyCountDate'>) => void;
  onUpdateTgBot?: (bot: TelegramBotConfig) => void;
  onRemoveTgBot?: (id: string) => void;
  onIncrementTgBotCount?: (id: string) => void;
  showBotManager: boolean;
  setShowBotManager: (v: boolean | ((p: boolean) => boolean)) => void;
  editingBotId: string | null;
  setEditingBotId: (v: string | null) => void;
  botNameDraft: string;
  setBotNameDraft: (v: string) => void;
  botUserDraft: string;
  setBotUserDraft: (v: string) => void;
  botTplDraft: string;
  setBotTplDraft: (v: string) => void;
  botNoteDraft: string;
  setBotNoteDraft: (v: string) => void;
  showAddAppTemplate: boolean;
  setShowAddAppTemplate: (v: boolean | ((p: boolean) => boolean)) => void;
  appTplName: string;
  setAppTplName: (v: string) => void;
  appTplUrl: string;
  setAppTplUrl: (v: string) => void;
  appTplError: string | null;
  setAppTplError: (v: string | null) => void;
  onOpenConfigPack?: () => void;
  onTrackAppStore?: (app: AppStoreApp) => void;
  isTrackedAppStore: boolean;
  trackedAppStoreEntry: TrackedAppStoreItem | null;
  onUpdateInstalledVersion?: (id: string, version: string) => void;
  installedVerDraft: string;
  setInstalledVerDraft: (v: string) => void;
  iosNativeShell: boolean;
  androidCompanion: boolean;
  resolveDownloadUrl: (raw: string) => string;
  handleAndroidDownload: (url: string, filename: string, asApk?: boolean) => void;
  handleAndroidPublicDownload: (url: string, filename: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
  bindTouch: HTMLAttributes<HTMLDivElement>;
}

export function AppStoreDetailContent(props: AppStoreDetailContentProps) {
  const {
    item,
    appStoreDetail,
    enrichingAppStore,
    collisionMatches,
    selectedCollisionIdx,
    setSelectedCollisionIdx,
    copiedCollisionUrl,
    setCopiedCollisionUrl,
    collisionQuickInstallOpen,
    setCollisionQuickInstallOpen,
    copiedField,
    handleCopyMeta,
    appTemplates,
    onAddAppTemplate,
    onRemoveAppTemplate,
    externalTemplates,
    onAddExternalTemplate,
    onRemoveExternalTemplate,
    requireDisclaimerThen,
    onRequestExternalJump,
    telegramBots,
    activeTgBotId,
    onSelectTgBot,
    onAddTgBot,
    onUpdateTgBot,
    onRemoveTgBot,
    onIncrementTgBotCount,
    showBotManager,
    setShowBotManager,
    editingBotId,
    setEditingBotId,
    botNameDraft,
    setBotNameDraft,
    botUserDraft,
    setBotUserDraft,
    botTplDraft,
    setBotTplDraft,
    botNoteDraft,
    setBotNoteDraft,
    showAddAppTemplate,
    setShowAddAppTemplate,
    appTplName,
    setAppTplName,
    appTplUrl,
    setAppTplUrl,
    appTplError,
    setAppTplError,
    onOpenConfigPack,
    onTrackAppStore,
    isTrackedAppStore,
    trackedAppStoreEntry,
    onUpdateInstalledVersion,
    installedVerDraft,
    setInstalledVerDraft,
    iosNativeShell,
    androidCompanion,
    resolveDownloadUrl,
    handleAndroidDownload,
    handleAndroidPublicDownload,
    onToast,
    onClose,
    bindTouch,
    renderSheetTopBar,
    renderPullIndicator,
    renderNativeDownloadStatus,
  } = props;
  const pull = { bindTouch };
    const app = appStoreDetail ?? item.app;
    const countryLabel = app.country.toUpperCase();
    const templateCtx = {
      id: app.id,
      bundleId: app.bundleId,
      name: app.name,
      country: app.country,
    };

    const safeCollisionIdx =
      selectedCollisionIdx < collisionMatches.length ? selectedCollisionIdx : 0;
    const activeMatch =
      collisionMatches.length > 0 ? collisionMatches[safeCollisionIdx] : null;
    const activeMatchAsset: ReleaseAsset | null = activeMatch
      ? {
          name: activeMatch.assetName,
          downloadUrl: resolveDownloadUrl(activeMatch.downloadUrl),
          size: activeMatch.size,
          contentType: 'application/octet-stream',
          format: activeMatch.format,
        }
      : null;
    const activeMatchAction = activeMatchAsset
      ? resolveDownloadAction(activeMatchAsset)
      : null;

    const renderedTemplates = appTemplates
      .map((tpl) => {
        const href = renderAppTemplateUrl(tpl.urlTemplate, templateCtx);
        return href ? { tpl, href } : null;
      })
      .filter((entry): entry is { tpl: ExternalAppTemplate; href: string } => entry !== null);
    const primaryTemplate = renderedTemplates.length > 0 ? renderedTemplates[0] : null;
    const secondaryTemplates = renderedTemplates.slice(1);

    const handleCopyCollisionUrl = async (url: string) => {
      const finalUrl = resolveDownloadUrl(url);
      if (!finalUrl) return;
      const success = await copyText(finalUrl);
      if (success) {
        setCopiedCollisionUrl(true);
        onToast('已复制下载直链');
        window.setTimeout(() => setCopiedCollisionUrl(false), 1800);
      } else {
        onToast('复制失败，请长按链接手动复制');
      }
    };

    const todayKey = getLocalDateKey();
    const safeBots = telegramBots.length > 0 ? telegramBots : DEFAULT_TELEGRAM_BOTS;
    const activeBot =
      safeBots.find((b) => b.id === activeTgBotId) ?? safeBots[0];

    const getBotTodayCount = (bot: TelegramBotConfig) =>
      bot.dailyCountDate === todayKey ? bot.dailyCount : 0;

    const handleLaunchTgBot = async (bot: TelegramBotConfig) => {
      const storeUrl =
        app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`;
      const payload = renderBotPayload(bot.payloadTemplate, {
        url: storeUrl,
        id: app.id,
        bundleId: app.bundleId,
        name: app.name,
      });
      await copyText(payload);
      onIncrementTgBotCount?.(bot.id);
      onToast(`已复制查询指令，正在打开 @${bot.username}`);
      const tgUrl = `https://t.me/${bot.username}`;
      if (
        iosNativeShell &&
        typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
      ) {
        window.webkit.messageHandlers.ipafetch.postMessage({
          action: 'openURL',
          url: tgUrl,
        });
      } else {
        window.open(tgUrl, '_blank', 'noopener,noreferrer');
      }
    };

    const startEditBot = (bot: TelegramBotConfig) => {
      setEditingBotId(bot.id);
      setBotNameDraft(bot.name);
      setBotUserDraft(bot.username);
      setBotTplDraft(bot.payloadTemplate || '{url}');
      setBotNoteDraft(bot.note || '');
      setShowBotManager(true);
    };

    const resetBotForm = () => {
      setEditingBotId(null);
      setBotNameDraft('');
      setBotUserDraft('');
      setBotTplDraft('{url}');
      setBotNoteDraft('');
    };

    const handleSaveBotForm = (event: FormEvent) => {
      event.preventDefault();
      const rawUser = botUserDraft
        .trim()
        .replace(/^@+/, '')
        .replace(/^https?:\/\/t\.me\//i, '')
        .split(/[/?#]/)[0]
        .trim();
      if (!/^[a-zA-Z0-9_]{3,64}$/.test(rawUser)) {
        onToast('请输入有效的机器人用户名');
        return;
      }
      const cleanName = botNameDraft.trim() || rawUser;
      const cleanTpl = botTplDraft.trim() || '{url}';
      const cleanNote = botNoteDraft.trim() || undefined;
      if (editingBotId) {
        const target = safeBots.find((b) => b.id === editingBotId);
        if (target) {
          onUpdateTgBot?.({
            ...target,
            name: cleanName,
            username: sanitizeTgBotUsername(rawUser),
            payloadTemplate: cleanTpl,
            note: cleanNote,
          });
        }
      } else {
        onAddTgBot?.({
          id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          username: sanitizeTgBotUsername(rawUser),
          payloadTemplate: cleanTpl,
          note: cleanNote,
        });
      }
      resetBotForm();
    };

    const handleSubmitAppTemplate = (event: FormEvent) => {
      event.preventDefault();
      if (onAddExternalTemplate) {
        const validation = validateExternalTemplate(appTplName, appTplUrl);
        if (!validation.valid) {
          setAppTplError(validation.error || '模板格式无效');
          return;
        }
        setAppTplError(null);
        const doAdd = () => {
          onAddExternalTemplate({
            id: `ext-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: appTplName.trim(),
            urlTemplate: appTplUrl.trim(),
          });
          setAppTplName('');
          setAppTplUrl('');
          setShowAddAppTemplate(false);
        };
        if (requireDisclaimerThen) {
          requireDisclaimerThen(doAdd);
        } else {
          doAdd();
        }
        return;
      }

      const validation = validateTemplateInput(appTplName, appTplUrl);
      if (!validation.valid) {
        setAppTplError(validation.error || '模板格式无效');
        return;
      }
      setAppTplError(null);
      if (onAddAppTemplate) {
        const doAdd = () => {
          onAddAppTemplate({
            id: `app-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: appTplName.trim(),
            urlTemplate: appTplUrl.trim(),
            isPreset: false,
          });
          setAppTplName('');
          setAppTplUrl('');
          setShowAddAppTemplate(false);
        };
        if (requireDisclaimerThen) {
          requireDisclaimerThen(doAdd);
        } else {
          doAdd();
        }
      }
    };

    const renderedExternalTemplates = externalTemplates
      .map((tpl) => {
        const href = renderExternalTemplateUrl(tpl.urlTemplate, {
          trackId: app.id,
          bundleId: app.bundleId,
          name: app.name,
          country: app.country,
        });
        return href ? { tpl, href } : null;
      })
      .filter((entry): entry is { tpl: ExternalJumpTemplate; href: string } => entry !== null);

    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`${app.name} 详情`}
      >
        <div
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div
          data-detail-modal="true"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-zinc-900 dark:ring-white/10 md:max-h-[85dvh] md:w-[92%] md:max-w-2xl md:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {renderSheetTopBar(true)}

          <div
            data-sheet-scroll="true"
            className="flex-1 overflow-y-auto px-5 pb-6 pt-2"
            {...pull.bindTouch}
          >
            {renderPullIndicator()}
            <div className="mb-3 flex flex-wrap items-center gap-2 pr-20">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25">
                App Store 官方目录 · 仅元数据
              </span>
              <DrmBadge kind="official-encrypted" />
              {enrichingAppStore && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>正在补全详情</span>
                </span>
              )}
            </div>

            <div className="flex items-start gap-4 pr-6">
              <AppIcon src={app.iconUrl} name={app.name} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                  {app.name}
                </h2>
                <p className="mt-0.5 break-words text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {app.developer || '未知开发者'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {countryLabel}
                  </span>
                  {app.category && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                      {app.category}
                    </span>
                  )}
                  {app.priceLabel && (
                    <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                      {app.priceLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {activeMatch && activeMatchAction && (
              <div className="mt-4 rounded-2xl border-2 border-emerald-500/80 bg-emerald-50/75 p-3.5 shadow-sm dark:border-emerald-400/70 dark:bg-emerald-950/35">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-emerald-900 dark:text-emerald-100">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate">已匹配到可用 IPA 安装包</span>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200">
                    {activeMatch.matchType === 'bundleId' ? 'Bundle ID 匹配' : '名称匹配'}
                  </span>
                </div>

                {collisionMatches.length > 1 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {collisionMatches.map((match, idx) => {
                      const isActive = idx === safeCollisionIdx;
                      return (
                        <button
                          key={match.id}
                          type="button"
                          onClick={() => {
                            setSelectedCollisionIdx(idx);
                            setCopiedCollisionUrl(false);
                          }}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                            isActive
                              ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-zinc-950'
                              : 'bg-white/90 text-emerald-900 ring-1 ring-emerald-300/80 hover:bg-emerald-100/80 dark:bg-zinc-900/80 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <span className="truncate">
                            {match.sourceName} · {match.version}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                              isActive
                                ? 'bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950'
                                : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300'
                            }`}
                          >
                            {match.matchType === 'bundleId' ? 'Bundle ID 匹配' : '名称匹配'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-emerald-900/85 dark:text-emerald-100/85">
                  <span className="font-semibold">{activeMatch.sourceName}</span>
                  <span>版本 {activeMatch.version}</span>
                  <span>大小 {formatBytes(activeMatch.size)}</span>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  {androidCompanion ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleAndroidDownload(activeMatch.downloadUrl, activeMatch.assetName)
                      }
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-4 w-4" />
                      <span>下载并交给 iDroid 安装</span>
                    </button>
                  ) : (
                    <a
                      href={activeMatchAction.url}
                      target={activeMatchAction.mode === 'direct' ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-4 w-4" />
                      <span>直接下载 IPA</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyCollisionUrl(activeMatch.downloadUrl)}
                    className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300/80 transition hover:bg-emerald-100/70 active:scale-95 dark:bg-zinc-900 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800"
                  >
                    {copiedCollisionUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>复制直链</span>
                      </>
                    )}
                  </button>
                </div>

                {renderNativeDownloadStatus(
                  activeMatch.downloadUrl,
                  activeMatch.assetName,
                  'emerald'
                )}
                {androidCompanion && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidPublicDownload(activeMatch.downloadUrl, activeMatch.assetName)
                    }
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/90 px-3 py-2 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300/80 transition hover:bg-emerald-100/70 active:scale-[0.98] dark:bg-zinc-900/70 dark:text-emerald-200 dark:ring-emerald-700/70 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>保存至下载目录</span>
                  </button>
                )}

                <div className="mt-2.5 rounded-xl border border-emerald-200/80 bg-white/75 dark:border-emerald-800/60 dark:bg-zinc-900/50">
                  <button
                    type="button"
                    onClick={() => setCollisionQuickInstallOpen((prev) => !prev)}
                    aria-expanded={collisionQuickInstallOpen}
                    className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:text-emerald-950 dark:text-emerald-200 dark:hover:text-emerald-100"
                  >
                    <span>快捷唤起安装</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-emerald-600/80 transition-transform dark:text-emerald-400 ${
                        collisionQuickInstallOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {collisionQuickInstallOpen && (
                    <div className="border-t border-emerald-200/70 px-3 pb-2.5 pt-2 dark:border-emerald-800/50">
                      <div className="grid grid-cols-3 gap-2">
                        {getQuickInstallLinks(activeMatch.downloadUrl).map((link) => (
                          <a
                            key={link.id}
                            href={link.url}
                            className="flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-center ring-1 ring-emerald-200/90 transition hover:bg-emerald-50 active:scale-[0.98] dark:bg-zinc-900 dark:ring-emerald-800/70 dark:hover:bg-zinc-800"
                          >
                            <span className="text-[11px] font-semibold text-slate-800 dark:text-zinc-100">
                              {link.label}
                            </span>
                            <span className="mt-0.5 text-[10px] text-slate-400 dark:text-zinc-500">
                              {link.hint}
                            </span>
                          </a>
                        ))}
                      </div>
                      {iosNativeShell && (
                        <p className="mt-2 text-[11px] leading-relaxed text-emerald-800/85 dark:text-emerald-200/85">
                          iDroid 容器内下载后将自动唤起 iOS 分享面板，配合官方 iDroid Assistant 可直接分享安装（若未显示可先「保存到“文件”」再从文件分享至 iDroid）；安卓桌面端支持伴侣 APK 一键直传。
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Tag className="h-3 w-3" />
                  版本
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {app.version || (enrichingAppStore ? '读取中' : '未知')}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
                <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  地区
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {countryLabel}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Package className="h-3 w-3" />
                  体积
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {app.fileSizeBytes > 0
                    ? formatBytes(app.fileSizeBytes)
                    : enrichingAppStore
                      ? '读取中'
                      : '未知'}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                    App ID
                  </div>
                  <div className="truncate font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    {app.id}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyMeta('id', app.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-100 active:scale-95 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copiedField === 'id' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制</span>
                    </>
                  )}
                </button>
              </div>

              <div className="h-px bg-slate-200/80 dark:bg-zinc-700/70" />

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                    Bundle ID
                  </div>
                  <div className="break-all font-mono text-xs font-semibold text-slate-800 dark:text-zinc-100">
                    {app.bundleId || (enrichingAppStore ? '读取中' : '暂无信息')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!app.bundleId}
                  onClick={() => void handleCopyMeta('bundleId', app.bundleId)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copiedField === 'bundleId' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制</span>
                    </>
                  )}
                </button>
              </div>
            </div>

              {onTrackAppStore && (
                <button
                  type="button"
                  data-detail-track-appstore="true"
                  onClick={() => onTrackAppStore(app)}
                  className={`mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition active:scale-95 ${
                    isTrackedAppStore
                      ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-400/20 dark:text-emerald-300'
                      : 'bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500'
                  }`}
                >
                  {isTrackedAppStore ? (
                    <>
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      <span>已加入官方追踪</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>加入追踪</span>
                    </>
                  )}
                </button>
              )}

              {isTrackedAppStore && trackedAppStoreEntry && onUpdateInstalledVersion && (
                <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2 ring-1 ring-slate-200/80 dark:bg-zinc-800/60 dark:ring-zinc-700">
                  <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    本地已装版本
                  </span>
                  <input
                    type="text"
                    value={installedVerDraft}
                    onChange={(e) => setInstalledVerDraft(e.target.value)}
                    placeholder="如 1.2.3"
                    data-installed-version-input="true"
                    className="min-w-0 flex-1 rounded-lg border-0 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-700"
                  />
                  <button
                    type="button"
                    data-installed-version-save="true"
                    onClick={() => {
                      onUpdateInstalledVersion(trackedAppStoreEntry.id, installedVerDraft.trim());
                      onToast('已更新本地已装版本');
                    }}
                    className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-900 active:scale-95 dark:bg-zinc-200 dark:text-zinc-900"
                  >
                    保存
                  </button>
                </div>
              )}

            <div
              data-drm-banner="official-encrypted"
              className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-xs leading-relaxed ${getDrmBadgeInfo('official-encrypted').bannerClassName}`}
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <p>{getDrmBadgeInfo('official-encrypted').detail}</p>
            </div>

            {app.description && (
              <div className="mt-4">
                <h3 className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  应用简介
                </h3>
                <div className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-600 dark:bg-zinc-800/60 dark:text-zinc-300">
                  {app.description}
                </div>
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/35">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                  第三方外部获取参考 · 非内置源
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    if (showBotManager) {
                      resetBotForm();
                    }
                    setShowBotManager((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  <Pencil className="h-3 w-3" />
                  <span>{showBotManager ? '收起管理' : '管理机器人池'}</span>
                </button>
              </div>

              <div className="mb-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => void handleLaunchTgBot(activeBot)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Send className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                    <span className="truncate">
                      {activeBot.name} · @{activeBot.username}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                    今日已用 {getBotTodayCount(activeBot)} 次
                  </span>
                </button>
                {activeBot.note && (
                  <p className="text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                    {activeBot.note}。点击自动复制指令并跳转 Telegram。
                  </p>
                )}

                {showBotManager && (
                  <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white/80 p-2.5 dark:border-zinc-700/70 dark:bg-zinc-900/60">
                    <div className="space-y-1.5">
                      {safeBots.map((bot) => {
                        const isActive = bot.id === activeBot.id;
                        return (
                          <div
                            key={bot.id}
                            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] ${
                              isActive
                                ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-200 dark:ring-blue-500/30'
                                : 'bg-slate-50 text-slate-700 dark:bg-zinc-800/80 dark:text-zinc-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectTgBot?.(bot.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold">{bot.name}</span>
                                <span className="truncate font-mono text-[10px] opacity-70">
                                  @{bot.username}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] opacity-75">
                                今日已用 {getBotTodayCount(bot)} 次
                                {bot.note ? ` · ${bot.note}` : ''}
                              </div>
                            </button>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleLaunchTgBot(bot)}
                                aria-label={`使用 ${bot.name}`}
                                className="rounded-md bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700"
                              >
                                调用
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditBot(bot)}
                                aria-label={`编辑 ${bot.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              {safeBots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveTgBot?.(bot.id)}
                                  aria-label={`删除 ${bot.name}`}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <form onSubmit={handleSaveBotForm} className="space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-zinc-700/70">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                        {editingBotId ? '编辑机器人' : '添加备用机器人'}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={botNameDraft}
                          onChange={(e) => setBotNameDraft(e.target.value)}
                          placeholder="显示名称"
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                        <input
                          type="text"
                          value={botUserDraft}
                          onChange={(e) => setBotUserDraft(e.target.value)}
                          placeholder="用户名，不含 @"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={botTplDraft}
                          onChange={(e) => setBotTplDraft(e.target.value)}
                          placeholder="指令模板，默认 {url}"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                        <input
                          type="text"
                          value={botNoteDraft}
                          onChange={(e) => setBotNoteDraft(e.target.value)}
                          placeholder="备注，如限额说明"
                          className="rounded-lg border-0 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        {editingBotId && (
                          <button
                            type="button"
                            onClick={resetBotForm}
                            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                          >
                            取消
                          </button>
                        )}
                        <button
                          type="submit"
                          className="rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-900 active:scale-95 dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-white"
                        >
                          {editingBotId ? '保存修改' : '添加机器人'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>

              {collisionMatches.length === 0 && (
                <button
                  type="button"
                  onClick={() => onOpenConfigPack?.()}
                  className="mb-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-white active:scale-[0.99] dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <FolderInput className="h-3.5 w-3.5 shrink-0" />
                  <span>导入社区配置包以解锁更多直下源</span>
                </button>
              )}

              {renderedExternalTemplates.length > 0 && (
                <div className="mb-2.5 space-y-2">
                  {renderedExternalTemplates.map(({ tpl, href }) => (
                    <div key={tpl.id} className="flex items-stretch gap-1.5">
                      <button
                        type="button"
                        data-external-template-jump={tpl.id}
                        onClick={() => {
                          if (onRequestExternalJump) {
                            onRequestExternalJump(href, tpl.name);
                          } else {
                            window.open(href, '_blank', 'noopener,noreferrer');
                          }
                        }}
                        className="flex w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate">{tpl.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      </button>
                      {onRemoveExternalTemplate && (
                        <button
                          type="button"
                          onClick={() => onRemoveExternalTemplate(tpl.id)}
                          aria-label={`删除模板 ${tpl.name}`}
                          className="flex w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 transition hover:bg-red-50 hover:text-red-500 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {renderedTemplates.length === 0 && renderedExternalTemplates.length === 0 ? (
                <p className="rounded-xl bg-slate-100/70 px-3.5 py-2.5 text-xs text-slate-400 dark:bg-zinc-900/60 dark:text-zinc-500">
                  暂无自定义外部跳转模板，可在下方新增 https:// 占位符模板。
                </p>
              ) : (
                <div className="space-y-2">
                  {primaryTemplate && (
                    <div className="flex items-stretch gap-1.5">
                      <a
                        href={primaryTemplate.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700/80 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate">{primaryTemplate.tpl.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      </a>
                      {!primaryTemplate.tpl.isPreset && Boolean(onRemoveAppTemplate) && (
                        <button
                          type="button"
                          onClick={() => onRemoveAppTemplate?.(primaryTemplate.tpl.id)}
                          aria-label={`删除模板 ${primaryTemplate.tpl.name}`}
                          className="flex w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 transition hover:bg-red-50 hover:text-red-500 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}

                  {secondaryTemplates.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {secondaryTemplates.map(({ tpl, href }) => {
                        const canDelete = !tpl.isPreset && Boolean(onRemoveAppTemplate);
                        return (
                          <div
                            key={tpl.id}
                            className="inline-flex max-w-full items-center overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/80 dark:bg-zinc-800 dark:ring-zinc-700/80"
                          >
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex min-w-0 items-center gap-1.5 py-1.5 pl-3 text-xs font-medium text-slate-700 transition hover:text-blue-600 dark:text-zinc-200 dark:hover:text-blue-400 ${
                                canDelete ? 'pr-2' : 'pr-3'
                              }`}
                            >
                              <span className="truncate">{tpl.name}</span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                            </a>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => onRemoveAppTemplate?.(tpl.id)}
                                aria-label={`删除模板 ${tpl.name}`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center border-l border-slate-200/80 text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:border-zinc-700 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                以上为第三方公开站点快捷跳转，IPAFetch 不托管任何商业安装包；在目标站获取未加密 .ipa 后即可导入 iDroid、PlayCover 或巨魔安装。
              </p>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddAppTemplate((prev) => !prev);
                    setAppTplError(null);
                  }}
                  aria-expanded={showAddAppTemplate}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {showAddAppTemplate ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      <span>收起模板表单</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      <span>添加自定义外部模板</span>
                    </>
                  )}
                </button>

                {showAddAppTemplate && (
                  <form
                    onSubmit={handleSubmitAppTemplate}
                    className="mt-2.5 space-y-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/70"
                  >
                    <input
                      type="text"
                      value={appTplName}
                      onChange={(e) => {
                        setAppTplName(e.target.value);
                        if (appTplError) setAppTplError(null);
                      }}
                      placeholder="自定义查询站"
                      className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
                    />
                    <input
                      type="url"
                      value={appTplUrl}
                      onChange={(e) => {
                        setAppTplUrl(e.target.value);
                        if (appTplError) setAppTplError(null);
                      }}
                      placeholder="https://example.com/app/{id}?b={bundleId}&c={country}"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full rounded-xl border-0 bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-zinc-900 dark:text-zinc-50 dark:ring-zinc-700 dark:placeholder:text-zinc-500"
                    />
                    <p className="text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500">
                      支持占位符：
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{id}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{bundleId}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{name}'}
                      </code>
                      <code className="mx-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                        {'{country}'}
                      </code>
                    </p>
                    {appTplError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{appTplError}</p>
                    )}
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>保存模板</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>

          <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-2.5 text-center dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(0.9rem+var(--safe-bottom))] md:pb-3.5">
            <a
              href={app.storeUrl || `https://apps.apple.com/${app.country}/app/id${app.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center text-xs font-medium text-slate-400 transition hover:text-slate-600 hover:underline dark:text-zinc-500 dark:hover:text-zinc-300"
            >
              查看苹果官方元数据页 ↗
            </a>
          </div>
        </div>
      </div>
    );
}
