import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  AltStoreApp,
  AltStoreVersion,
  AppEntry,
  AppStoreApp,
  AssetFormat,
  ReleaseAsset,
  TrackedRepo,
} from '../../types/app';
import { detectSandboxPrivilegeRisk } from '../../lib/sandboxWarning';

export type SheetItem =
  | { kind: 'catalog'; app: AppEntry }
  | { kind: 'tracked'; item: TrackedRepo }
  | { kind: 'repoApp'; app: AltStoreApp; repoName: string }
  | { kind: 'appStore'; app: AppStoreApp };

export interface NativeDownloadState {
  url: string;
  status: 'progress' | 'done' | 'error';
  progress: number;
  message?: string;
  channel?: 'handoff' | 'public';
  savedPath?: string;
}

export function fallbackCopyText(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function inferFormatFromUrl(url: string): AssetFormat {
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return cleanUrl.endsWith('.tipa') ? 'tipa' : 'ipa';
}

export function buildRepoAppAsset(
  app: AltStoreApp,
  activeVersion: AltStoreVersion | null
): ReleaseAsset | null {
  const downloadUrl = (activeVersion?.downloadURL || app.downloadURL || '').trim();
  if (!downloadUrl) {
    return null;
  }
  const format = inferFormatFromUrl(downloadUrl);
  const versionLabel = activeVersion?.version || app.version || 'latest';
  const size = activeVersion ? activeVersion.size : app.size;
  return {
    name: `${app.name}-${versionLabel}.${format}`,
    downloadUrl,
    size: Number.isFinite(size) && size > 0 ? size : 0,
    contentType: 'application/octet-stream',
    format,
  };
}

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return fallbackCopyText(text);
    }
  }
  return fallbackCopyText(text);
}

export function mergeAppStoreApp(base: AppStoreApp, detail: AppStoreApp): AppStoreApp {
  return {
    ...base,
    bundleId: base.bundleId || detail.bundleId,
    name: base.name || detail.name,
    developer: base.developer || detail.developer,
    iconUrl: detail.iconUrl || base.iconUrl,
    category: base.category || detail.category,
    version: base.version || detail.version,
    description: base.description || detail.description,
    fileSizeBytes: base.fileSizeBytes > 0 ? base.fileSizeBytes : detail.fileSizeBytes,
    storeUrl: base.storeUrl || detail.storeUrl,
    priceLabel: base.priceLabel || detail.priceLabel,
  };
}

export interface SharedDetailRenderers {
  renderSheetTopBar: (hideHandleOnDesktop?: boolean) => ReactNode;
  renderPullIndicator: () => ReactNode;
  renderSandboxWarningBanner: (input: {
    name?: string;
    description?: string;
    tags?: string[];
    bundleId?: string;
    repo?: string;
    assets?: Array<{ name?: string; format?: string }>;
  }) => ReactNode;
  renderNativeDownloadStatus: (
    activeUrl: string,
    filename: string,
    variant?: 'emerald' | 'blue',
    asApk?: boolean
  ) => ReactNode;
}

export function SandboxWarningBanner({
  enabled,
  input,
}: {
  enabled: boolean;
  input: {
    name?: string;
    description?: string;
    tags?: string[];
    bundleId?: string;
    repo?: string;
    assets?: Array<{ name?: string; format?: string }>;
  };
}) {
  if (!enabled) return null;
  const risk = detectSandboxPrivilegeRisk(input);
  if (!risk.risky || !risk.reason) return null;
  return (
    <div
      data-sandbox-warning="true"
      className="mb-2.5 flex items-start gap-2 rounded-xl border border-amber-300/90 bg-amber-50/90 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/12 dark:text-amber-200"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span>{risk.reason}</span>
    </div>
  );
}

export function NativeDownloadStatusBanner({
  androidCompanion,
  state,
  resolvedActiveUrl,
  rawActiveUrl,
  filename,
  variant = 'blue',
  asApk = false,
  onRetryHandoff,
  onRetryPublic,
}: {
  androidCompanion: boolean;
  state: NativeDownloadState | null;
  resolvedActiveUrl: string;
  rawActiveUrl: string;
  filename: string;
  variant?: 'emerald' | 'blue';
  asApk?: boolean;
  onRetryHandoff: (url: string, filename: string, asApk?: boolean) => void;
  onRetryPublic: (url: string, filename: string) => void;
}) {
  if (!androidCompanion || !state || state.url !== resolvedActiveUrl) {
    return null;
  }

  if (state.status === 'progress') {
    const boxClass =
      variant === 'emerald'
        ? 'border-emerald-200/80 bg-white/85 text-emerald-900 dark:border-emerald-800/60 dark:bg-zinc-900/60 dark:text-emerald-200'
        : 'border-blue-200/80 bg-blue-50/70 text-blue-900 dark:border-blue-500/25 dark:bg-blue-500/10 dark:text-blue-200';
    const trackClass =
      variant === 'emerald'
        ? 'bg-emerald-200/70 dark:bg-emerald-950/80'
        : 'bg-blue-200/70 dark:bg-blue-950/80';
    const barClass =
      variant === 'emerald'
        ? 'bg-emerald-600 dark:bg-emerald-400'
        : 'bg-blue-600 dark:bg-blue-400';
    return (
      <div className={`mt-2.5 rounded-xl border px-3 py-2.5 ${boxClass}`}>
        <div className="flex items-center justify-between gap-2 text-xs font-medium">
          <span>正在下载 {state.progress}%</span>
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin opacity-80" />
        </div>
        <div className={`mt-2 h-2 w-full overflow-hidden rounded-full ${trackClass}`}>
          <div
            className={`h-full rounded-full transition-all duration-200 ${barClass}`}
            style={{ width: `${state.progress}%` }}
          />
        </div>
      </div>
    );
  }

  if (state.status === 'done') {
    const doneText =
      state.channel === 'public'
        ? state.savedPath
          ? `已保存至 ${state.savedPath}`
          : state.message || '已保存至系统下载目录'
        : asApk
          ? '下载完成，正在拉起系统安装器'
          : '下载完成，正在交给 iDroid 安装';
    return (
      <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/90 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span className="break-all">{doneText}</span>
      </div>
    );
  }

  return (
    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-red-200/80 bg-red-50/90 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
      <div className="flex min-w-0 items-center gap-1.5">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span className="break-words">{state.message || '下载失败，请稍后重试'}</span>
      </div>
      <button
        type="button"
        onClick={() =>
          state.channel === 'public'
            ? onRetryPublic(rawActiveUrl, filename)
            : onRetryHandoff(rawActiveUrl, filename, asApk)
        }
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200 transition hover:bg-red-100/70 active:scale-95 dark:bg-zinc-900 dark:text-red-300 dark:ring-red-800/70 dark:hover:bg-zinc-800"
      >
        <RotateCcw className="h-3 w-3" />
        <span>重试下载</span>
      </button>
    </div>
  );
}

export function SheetPullIndicator({
  visible,
  isRefreshing,
  isPulling,
  pullDistance,
  hasTriggeredThreshold,
}: {
  visible: boolean;
  isRefreshing: boolean;
  isPulling: boolean;
  pullDistance: number;
  hasTriggeredThreshold: boolean;
}) {
  if (!visible) return null;
  const h = isRefreshing ? 36 : pullDistance;
  const label = isRefreshing
    ? '正在获取最新版本...'
    : hasTriggeredThreshold
      ? '释放立即检查'
      : '下拉检查新版';
  return (
    <div
      aria-live="polite"
      data-sheet-pull-indicator="true"
      data-pull-state={isRefreshing ? 'refreshing' : isPulling ? 'pulling' : 'idle'}
      style={{ height: `${h}px` }}
      className={`flex items-center justify-center overflow-hidden text-xs font-medium text-slate-500 dark:text-zinc-400 ${
        isPulling ? '' : 'transition-[height] duration-200 ease-out'
      }`}
    >
      {(isRefreshing || pullDistance > 8) && (
        <span className="inline-flex items-center gap-1.5">
          {isRefreshing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 dark:text-blue-400" />
          ) : (
            <ArrowDown
              className={`h-3.5 w-3.5 text-blue-500 transition-transform duration-150 dark:text-blue-400 ${
                hasTriggeredThreshold ? 'rotate-180' : ''
              }`}
            />
          )}
          <span>{label}</span>
        </span>
      )}
    </div>
  );
}

export function SheetTopBar({
  hideHandleOnDesktop,
  showBlockButton,
  isBlocked,
  onToggleBlock,
  canRefresh,
  isRefreshing,
  onRefresh,
  onClose,
}: {
  hideHandleOnDesktop?: boolean;
  showBlockButton: boolean;
  isBlocked: boolean;
  onToggleBlock?: () => void;
  canRefresh: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  return (
    <div className="relative flex shrink-0 items-center justify-end bg-white px-4 pt-3 pb-1.5 dark:bg-zinc-900">
      <span
        className={`pointer-events-none absolute left-1/2 top-2.5 h-1.5 w-10 -translate-x-1/2 rounded-full bg-slate-300 dark:bg-zinc-700 ${hideHandleOnDesktop ? 'md:hidden' : ''}`}
      />
      <div className="flex items-center gap-1.5">
        {showBlockButton && onToggleBlock && (
          <button
            type="button"
            onClick={onToggleBlock}
            aria-label={isBlocked ? '取消屏蔽' : '不再推荐'}
            title={isBlocked ? '取消屏蔽' : '不再在发现页推荐'}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition active:scale-95 ${
              isBlocked
                ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:bg-amber-400/20 dark:text-amber-300'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-zinc-100'
            }`}
          >
            {isBlocked ? (
              <>
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span>取消屏蔽</span>
              </>
            ) : (
              <>
                <EyeOff className="h-3 w-3 shrink-0" />
                <span>不再推荐</span>
              </>
            )}
          </button>
        )}
        {canRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="刷新新版"
            title="检查新版"
            data-sheet-refresh="true"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 active:scale-95 disabled:opacity-65 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-blue-500 dark:text-blue-400 ${
                isRefreshing ? 'animate-spin' : ''
              }`}
            />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭详情"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 active:scale-95 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
