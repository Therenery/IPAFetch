import type { HTMLAttributes } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  History,
  Info,
  Layers,
  Package,
  Tag,
} from 'lucide-react';
import type { AltStoreApp } from '../../types/app';
import { getDrmBadgeInfo } from '../../lib/drmBadge';
import { formatBytes, formatRelativeTime } from '../../lib/format';
import { getQuickInstallLinks, resolveDownloadAction } from '../../lib/idroidScheme';
import { AppIcon } from '../AppIcon';
import { DrmBadge } from '../DrmBadge';
import { MarkdownLite } from '../MarkdownLite';
import { buildRepoAppAsset } from './detailUtils';
import type { SharedDetailRenderers } from './detailUtils';

interface RepoAppDetailContentProps extends SharedDetailRenderers {
  item: { kind: 'repoApp'; app: AltStoreApp; repoName: string };
  title: string;
  selectedIndex: number;
  setSelectedIndex: (idx: number) => void;
  copied: boolean;
  quickInstallOpen: boolean;
  setQuickInstallOpen: (fn: (prev: boolean) => boolean) => void;
  iosNativeShell: boolean;
  androidCompanion: boolean;
  resolveDownloadUrl: (raw: string) => string;
  handleAndroidDownload: (url: string, filename: string, asApk?: boolean) => void;
  handleAndroidPublicDownload: (url: string, filename: string) => void;
  handleCopyUrl: (url: string) => Promise<void>;
  onClose: () => void;
  bindTouch: HTMLAttributes<HTMLDivElement>;
}

export function RepoAppDetailContent(props: RepoAppDetailContentProps) {
  const {
    item,
    title,
    selectedIndex,
    setSelectedIndex,
    copied,
    quickInstallOpen,
    setQuickInstallOpen,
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
    const { app, repoName } = item;
    const versions = Array.isArray(app.versions) ? app.versions : [];
    const safeVersionIndex = selectedIndex < versions.length ? selectedIndex : 0;
    const activeVersion = versions.length > 0 ? versions[safeVersionIndex] : null;
    const displayVersion = activeVersion?.version || app.version || '未知';
    const displayDate = activeVersion?.date ?? app.versionDate ?? null;
    const displaySize = activeVersion ? activeVersion.size : app.size;
    const displayNotes = activeVersion?.localizedDescription || app.versionDescription || '';
    const selectedAsset = buildRepoAppAsset(app, activeVersion);
    const effectiveSelectedAsset = selectedAsset
      ? { ...selectedAsset, downloadUrl: resolveDownloadUrl(selectedAsset.downloadUrl) }
      : null;
    const downloadAction = effectiveSelectedAsset ? resolveDownloadAction(effectiveSelectedAsset) : null;

    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} 详情`}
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
            className="flex-1 overflow-y-auto px-5 pb-4 pt-2"
            {...pull.bindTouch}
          >
            {renderPullIndicator()}
            <div className="flex items-start gap-4 pr-20">
              <AppIcon src={app.iconURL} name={app.name} size="lg" />
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className="break-words text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                  {app.name}
                </h2>
                <p className="mt-0.5 break-words text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {app.developerName || '未知开发者'}
                </p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                  {app.bundleIdentifier}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/25">
                    <Layers className="h-3 w-3" />
                    {repoName}
                  </span>
                  <DrmBadge kind="third-party" />
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-zinc-800/60">
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Tag className="h-3 w-3" />
                  当前版本
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {displayVersion}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center border-x border-slate-200/80 px-1 py-1 text-center dark:border-zinc-700/80">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Clock className="h-3 w-3" />
                  发布时间
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {formatRelativeTime(displayDate)}
                </span>
              </div>
              <div className="flex flex-col items-center justify-center rounded-xl px-1 py-1 text-center">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  <Package className="h-3 w-3" />
                  体积
                </span>
                <span className="mt-1 w-full truncate text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {formatBytes(displaySize)}
                </span>
              </div>
            </div>

            <div
              data-drm-banner="third-party"
              className={`mt-4 flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${getDrmBadgeInfo('third-party').bannerClassName}`}
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p>{getDrmBadgeInfo('third-party').detail}</p>
            </div>

            {app.localizedDescription && (
              <p className="mt-4 break-words text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
                {app.localizedDescription}
              </p>
            )}

            {versions.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                    <History className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500" />
                    版本历史
                  </h3>
                  {versions.length > 1 && (
                    <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                      共 {versions.length} 个版本，点击切换
                    </span>
                  )}
                </div>

                <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
                  {versions.map((ver, index) => {
                    const active = index === safeVersionIndex;
                    return (
                      <button
                        key={`${ver.version}-${ver.downloadURL}-${index}`}
                        type="button"
                        onClick={() => setSelectedIndex(index)}
                        className={`flex w-full items-start justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                          active
                            ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-500/15 dark:ring-blue-400/20'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-800/50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                              v{ver.version}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {formatRelativeTime(ver.date)}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {formatBytes(ver.size)}
                            </span>
                          </div>
                          {ver.localizedDescription && (
                            <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                              {ver.localizedDescription}
                            </p>
                          )}
                        </div>
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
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
              </div>
            )}

            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                更新说明
              </h3>
              <div className="max-h-48 overflow-y-auto rounded-2xl bg-slate-50 px-3.5 py-3 dark:bg-zinc-800/60">
                <MarkdownLite text={displayNotes} />
              </div>
            </div>
          </div>

          <div className="w-full max-w-full shrink-0 overflow-x-hidden border-t border-slate-100 bg-white px-5 pt-3 dark:border-zinc-800 dark:bg-zinc-900 pb-[calc(1rem+var(--safe-bottom))] md:pb-4">
            {renderSandboxWarningBanner({
              name: app.name,
              description: app.localizedDescription,
              bundleId: app.bundleIdentifier,
              assets: selectedAsset ? [selectedAsset] : undefined,
            })}
            {downloadAction && selectedAsset ? (
              androidCompanion ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleAndroidDownload(selectedAsset.downloadUrl, selectedAsset.name)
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
                    'blue'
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
              <div className="flex w-full items-center justify-center rounded-2xl bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                当前版本暂无可用下载链接
              </div>
            )}

            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => selectedAsset && handleCopyUrl(selectedAsset.downloadUrl)}
                disabled={!selectedAsset}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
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
            </div>

            {selectedAsset && (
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
