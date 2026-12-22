import { AlertTriangle, Check, Globe, Link2, Loader2, ShieldAlert, X } from 'lucide-react';
import type { ParsedDeepLink } from '../lib/deepLink';
import { formatDecodedSummary } from '../lib/sourceKey';

interface ImportConfirmModalProps {
  pending: ParsedDeepLink | null;
  importing: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ImportConfirmModal({
  pending,
  importing,
  error,
  onConfirm,
  onCancel,
}: ImportConfirmModalProps) {
  if (!pending) {
    return null;
  }

  const sourceLabel =
    pending.source === 'deeplink'
      ? '外部深链唤起'
      : pending.source === 'query'
        ? '网页链接参数'
        : '剪贴板识别';

  const kindLabel =
    pending.kind === 'subscribe'
      ? '订阅远程配置包'
      : pending.kind === 'add-repo'
        ? '添加外部软件源'
        : pending.decodedPreview?.label || '导入源口令';

  const decoded = pending.decodedPreview;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="确认导入外部内容"
      data-import-confirm-modal="true"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
        onClick={importing ? undefined : onCancel}
        aria-hidden="true"
      />

      <div
        className="relative z-10 w-full max-w-md overflow-hidden rounded-t-[26px] bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-zinc-900 dark:ring-white/10 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-400/15 dark:text-blue-300">
                <Link2 className="h-3 w-3" />
                <span>{sourceLabel}</span>
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                {kindLabel}
              </span>
            </div>
            <h2 className="mt-2 text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              确认导入外部配置
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={importing}
            aria-label="关闭确认弹窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          {pending.host && (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/70">
              <Globe className="h-4 w-4 shrink-0 text-slate-400 dark:text-zinc-500" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                  来源域名
                </div>
                <div className="truncate font-mono font-semibold text-slate-800 dark:text-zinc-100">
                  {pending.host}
                </div>
              </div>
            </div>
          )}

          {pending.targetUrl && (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/70">
              <div className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">
                目标地址
              </div>
              <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-slate-700 dark:text-zinc-300">
                {pending.targetUrl}
              </p>
            </div>
          )}

          {decoded && (
            <div className="rounded-xl bg-emerald-50/70 px-3 py-2.5 ring-1 ring-emerald-200/80 dark:bg-emerald-500/10 dark:ring-emerald-500/25">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{formatDecodedSummary(decoded)}</span>
              </div>
              {decoded.name && (
                <p className="mt-1 text-[11px] text-emerald-700/90 dark:text-emerald-300/90">
                  配置名称：{decoded.name}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                {decoded.repos.length > 0 && (
                  <span className="rounded-md bg-white/80 px-2 py-0.5 dark:bg-zinc-900/50">
                    软件源 {decoded.repos.length} 个
                  </span>
                )}
                {decoded.templates.length > 0 && (
                  <span className="rounded-md bg-white/80 px-2 py-0.5 dark:bg-zinc-900/50">
                    查询模板 {decoded.templates.length} 个
                  </span>
                )}
                {decoded.bots.length > 0 && (
                  <span className="rounded-md bg-white/80 px-2 py-0.5 dark:bg-zinc-900/50">
                    机器人 {decoded.bots.length} 个
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              请仅导入你信任的外部软件源与配置。确认前不会写入本地数据；IPAFetch 不托管任何商业安装包。
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/85 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 pb-[calc(0.875rem+var(--safe-bottom))] dark:border-zinc-800 dark:bg-zinc-900/90 sm:pb-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={importing}
            className="rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-700"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={importing}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.98] disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
          >
            {importing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>导入中</span>
              </>
            ) : (
              <span>确认导入</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
