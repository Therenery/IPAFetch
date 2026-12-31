import type { HTMLAttributes } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Info,
  Package,
  Star,
  Tag,
} from 'lucide-react';
import type { AppEntry, ReleaseAsset, TrackedRepo } from '../../types/app';
import { getDrmBadgeInfo } from '../../lib/drmBadge';
import { formatBytes, formatRelativeTime, formatStars } from '../../lib/format';
import { getQuickInstallLinks, resolveDownloadAction } from '../../lib/idroidScheme';
import { getNativeShellVersion, isApkAsset } from '../../lib/nativeBridge';
import { resolveVersionActionUi } from '../../lib/versionUi';
import { AppIcon } from '../AppIcon';
import { CompatBadge } from '../CompatBadge';
import { DrmBadge } from '../DrmBadge';
import { MarkdownLite } from '../MarkdownLite';
import type { SharedDetailRenderers } from './detailUtils';

interface GitHubDetailContentProps extends SharedDetailRenderers {
  item: { kind: 'catalog'; app: AppEntry } | { kind: 'tracked'; item: TrackedRepo };
  catalogApps: AppEntry[];
  selectedIndex: number;
  setSelectedIndex: (idx: number) => void;
  copied: boolean;
  quickInstallOpen: boolean;
  setQuickInstallOpen: (fn: (prev: boolean) => boolean) => void;
  isTracked: boolean;
  onTrackRepo?: (repo: TrackedRepo) => void;
  iosNativeShell: boolean;
  androidCompanion: boolean;
  resolveDownloadUrl: (raw: string) => string;
  handleAndroidDownload: (url: string, filename: string, asApk?: boolean) => void;
  handleAndroidPublicDownload: (url: string, filename: string) => void;
  handleCopyUrl: (url: string) => Promise<void>;
  onClose: () => void;
  bindTouch: HTMLAttributes<HTMLDivElement>;
}

export function GitHubDetailContent(props: GitHubDetailContentProps) {
  const {
    item,
    catalogApps,
    selectedIndex,
    setSelectedIndex,
    copied,
    quickInstallOpen,
    setQuickInstallOpen,
    isTracked,
    onTrackRepo,
    iosNativeShell,
    androidCompanion,
    resolveDownloadUrl,
    handleAndroidDownload,
    handleAndroidPublicDownload,
    handleCopyUrl,
    onClose,
    bindTouch,
    renderSheetTopBar,
    renderPullIndicator,
    renderSandboxWarningBanner,
    renderNativeDownloadStatus,
  } = props;
  const pull = { bindTouch };
  const data = item.kind === 'catalog' ? item.app : item.item;
  const matchedCatalog = catalogApps.find(
    (entry) => (entry.repo || '').toLowerCase() === (data.repo || '').toLowerCase()
  );
  const displayStars =
    matchedCatalog && matchedCatalog.stars > data.stars ? matchedCatalog.stars : data.stars;
  const assets: ReleaseAsset[] = data.assets ?? [];
  const safeIndex = selectedIndex < assets.length ? selectedIndex : 0;
  const selectedAsset: ReleaseAsset | null = assets.length > 0 ? assets[safeIndex] : null;
  const effectiveSelectedAsset: ReleaseAsset | null = selectedAsset
    ? { ...selectedAsset, downloadUrl: resolveDownloadUrl(selectedAsset.downloadUrl) }
    : null;
  const selectedIsApk = isApkAsset(selectedAsset);
  const downloadAction = effectiveSelectedAsset ? resolveDownloadAction(effectiveSelectedAsset) : null;
  const releaseHref = data.releaseUrl || data.repoUrl;
  const nativeVersion =
    data.repo.toLowerCase() === 'therenery/ipafetch' ? getNativeShellVersion() : null;
  const versionUi = resolveVersionActionUi({
    currentVersion:
      item.kind === 'tracked'
        ? nativeVersion && selectedIsApk
          ? nativeVersion
          : item.item.version
        : nativeVersion && selectedIsApk
          ? nativeVersion
          : undefined,
    remoteVersion:
      item.kind === 'tracked' && item.item.latestVersion
        ? item.item.latestVersion
        : data.version,
    hasUpdateFlag:
      item.kind === 'tracked'
        ? Boolean(item.item.hasUpdate && item.item.latestVersion)
        : Boolean(nativeVersion && selectedIsApk && nativeVersion !== data.version.replace(/^v(?=\d)/i, '')),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${data.name} 详情`}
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
        {renderSheetTopBar(false)}

        <div
          data-sheet-scroll="true"
          className="flex-1 overflow-y-auto px-5 pb-4 pt-2"
          {...pull.bindTouch}
        >
          {renderPullIndicator()}
          <div className="flex items-start gap-4 pr-20">
            <AppIcon
              src={
                data.repo.toLowerCase() === 'therenery/ipafetch'
                  ? './logo.svg'
                  : data.iconUrl
              }
              name={data.name}
              size="lg"
            />
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                {data.name}
              </h2>
              <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-zinc-400">
                {data.repo}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {item.kind === 'catalog' && <CompatBadge status={item.app.compatibility} />}
                <DrmBadge kind="open-source" />
                {item.kind === 'tracked' && item.item.hasUpdate && item.item.latestVersion && (
                  <span
                    data-version-status-badge="true"
                    className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {versionUi.statusBadgeText}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
            <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Tag className="h-3 w-3" />
                版本
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {data.version || '未知'}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Clock className="h-3 w-3" />
                发布时间
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {formatRelativeTime(data.publishedAt)}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                <Star className="h-3 w-3" />
                Star
              </span>
              <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {formatStars(displayStars)}
              </span>
            </div>
          </div>

          <div
            data-drm-banner="open-source"
            className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${getDrmBadgeInfo('open-source').bannerClassName}`}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <p>{getDrmBadgeInfo('open-source').detail}</p>
          </div>

          {item.kind === 'catalog' && item.app.compatNotes && (
            <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 dark:border-blue-500/20 dark:bg-blue-500/10">
              <div className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                适配备注
              </div>
              <p className="mt-1 break-words text-xs leading-relaxed text-blue-900/80 dark:text-blue-100/85">
                {item.app.compatNotes}
              </p>
            </div>
          )}

          {data.description && (
            <p className="mt-4 break-words text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
              {data.description}
            </p>
          )}

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                <Package className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500" />
                安装包资产
              </h3>
              {assets.length > 1 && (
                <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                  共 {assets.length} 个文件，点击切换
                </span>
              )}
            </div>

            {assets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center text-xs text-slate-500 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-400">
                当前 Release 暂未附带 IPA 或 TIPA 安装包，可前往 GitHub Release 查看。
              </div>
            ) : (
              <div className="space-y-2">
                {assets.map((asset, index) => {
                  const active = index === safeIndex;
                  return (
                    <button
                      key={`${asset.downloadUrl}-${index}`}
                      type="button"
                      onClick={() => setSelectedIndex(index)}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/15 dark:ring-blue-400/20'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {asset.name}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                          <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700 dark:bg-zinc-700 dark:text-zinc-200">
                            {asset.format}
                          </span>
                          <span>{formatBytes(asset.size)}</span>
                        </div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          active
                            ? 'border-blue-500 bg-blue-500 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-zinc-950'
                            : 'border-slate-300 dark:border-zinc-600'
                        }`}
                      >
                        {active && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5">
            <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-200">
              Release 更新日志摘要
            </h3>
            <div className="max-h-48 overflow-y-auto rounded-2xl bg-slate-50 px-3.5 py-3 dark:bg-zinc-800/60">
              <MarkdownLite text={data.releaseNotes} />
            </div>
          </div>
        </div>

        <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-3 dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(1rem+var(--safe-bottom))] md:pb-4">
          {!selectedIsApk &&
            renderSandboxWarningBanner({
              name: data.name,
              description: data.description,
              tags: item.kind === 'catalog' ? item.app.tags : undefined,
              repo: data.repo,
              assets,
            })}
          {downloadAction && selectedAsset ? (
            selectedIsApk ? (
              androidCompanion ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidDownload(
                        selectedAsset.downloadUrl,
                        selectedAsset.name,
                        true
                      )
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:hover:bg-emerald-400"
                  >
                    <Download className="h-4 w-4" />
                    <span data-apk-action-label="true">{versionUi.apkActionLabel}</span>
                    <span className="text-xs font-normal text-emerald-100">
                      {formatBytes(selectedAsset.size)}
                    </span>
                  </button>
                  {renderNativeDownloadStatus(
                    selectedAsset.downloadUrl,
                    selectedAsset.name,
                    'emerald',
                    true
                  )}
                </>
              ) : iosNativeShell ? (
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-2xl bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400"
                >
                  <Info className="h-4 w-4" />
                  <span>此文件仅限安卓设备</span>
                </button>
              ) : (
                <a
                  href={downloadAction.url}
                  target={downloadAction.mode === 'direct' ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  <span>下载安卓安装包 APK</span>
                  <span className="text-xs font-normal text-emerald-100">
                    {formatBytes(selectedAsset.size)}
                  </span>
                </a>
              )
            ) : androidCompanion ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleAndroidDownload(selectedAsset.downloadUrl, selectedAsset.name, false)
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  <Download className="h-4 w-4" />
                  <span>下载并交给 iDroid 安装</span>
                  <span className="text-xs font-normal text-blue-100">
                    {formatBytes(selectedAsset.size)}
                  </span>
                </button>
                {renderNativeDownloadStatus(
                  selectedAsset.downloadUrl,
                  selectedAsset.name,
                  'blue',
                  false
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleAndroidPublicDownload(selectedAsset.downloadUrl, selectedAsset.name)
                  }
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>保存至下载目录</span>
                </button>
              </>
            ) : (
              <a
                href={downloadAction.url}
                target={downloadAction.mode === 'direct' ? '_blank' : undefined}
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.99] dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                <Download className="h-4 w-4" />
                <span>{downloadAction.label}</span>
                <span className="text-xs font-normal text-blue-100">
                  {formatBytes(selectedAsset.size)}
                </span>
              </a>
            )
          ) : (
            <a
              href={releaseHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.99] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
            >
              <ExternalLink className="h-4 w-4" />
              <span>前往 GitHub Release 查看</span>
            </a>
          )}

          {item.kind === 'tracked' && onTrackRepo && (
            <button
              type="button"
              disabled={isTracked}
              onClick={() => onTrackRepo(item.item)}
              className={`mt-2.5 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-semibold transition ${
                isTracked
                  ? 'cursor-not-allowed bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25'
                  : 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 active:scale-[0.99] dark:bg-indigo-500 dark:hover:bg-indigo-400'
              }`}
            >
              {isTracked ? (
                <>
                  <BookmarkCheck className="h-4 w-4" />
                  <span>已在追踪列表</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="h-4 w-4" />
                  <span>一键加入追踪</span>
                </>
              )}
            </button>
          )}

          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => selectedAsset && handleCopyUrl(selectedAsset.downloadUrl)}
              disabled={!selectedAsset}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>已复制直链</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>复制直链</span>
                </>
              )}
            </button>

            <a
              href={releaseHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>GitHub Release</span>
            </a>
          </div>

          {selectedAsset && !selectedIsApk && (
            <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-zinc-800 dark:bg-zinc-800/45">
              <button
                type="button"
                onClick={() => setQuickInstallOpen((prev) => !prev)}
                aria-expanded={quickInstallOpen}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-700 transition hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100"
              >
                <span>快捷唤起安装</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform dark:text-zinc-500 ${
                    quickInstallOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {quickInstallOpen && (
                <div className="border-t border-slate-200/70 px-3 pb-2.5 pt-2 dark:border-zinc-700/70">
                  <div className="grid grid-cols-3 gap-2">
                    {getQuickInstallLinks(selectedAsset.downloadUrl).map((link) => (
                      <a
                        key={link.id}
                        href={link.url}
                        className="flex flex-col items-center justify-center rounded-lg bg-white px-2 py-2 text-center ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] dark:bg-zinc-900 dark:ring-zinc-700 dark:hover:bg-zinc-800"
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
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                    {iosNativeShell
                      ? 'iDroid 容器内下载后将自动唤起系统分享面板，配合官方 iDroid Assistant 可直接分享安装（若未显示可先「保存到“文件”」再从文件分享）；安卓桌面端支持伴侣 APK 一键直传。'
                      : '仅在已安装对应侧载工具的 iOS 设备上可用；iDroid、Mac 或常规用户请直接使用上方主下载按钮。未来 iDroid 原生唤起接口已预留。'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
