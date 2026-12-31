import { useEffect } from 'react';
import { ExternalLink, Globe, X } from 'lucide-react';
import { getExternalBrowserInfo } from '../lib/nativeBridge';

interface ExternalJumpModalProps {
  open: boolean;
  url: string;
  label?: string;
  onClose: () => void;
  onJump: (preferFirefox: boolean) => void;
}

export function ExternalJumpModal({
  open,
  url,
  label,
  onClose,
  onJump,
}: ExternalJumpModalProps) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || !url) return null;

  const { firefoxInstalled } = getExternalBrowserInfo();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="打开外部链接"
        data-external-jump-modal="true"
        style={{ paddingBottom: 'max(1.25rem, var(--safe-bottom))' }}
        className="w-full max-w-sm rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:ring-zinc-800 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ExternalLink className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-zinc-50">
              {label ? `前往 ${label}` : '打开外部链接'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="取消外跳"
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 break-all rounded-xl bg-slate-100/90 px-3 py-2 font-mono text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
          {url}
        </p>

        {firefoxInstalled ? (
          <div className="mt-4 space-y-2">
            <button
              type="button"
              data-jump-firefox="true"
              onClick={() => onJump(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-orange-500/25 transition hover:bg-orange-600 active:scale-[0.98]"
            >
              <Globe className="h-4 w-4" />
              <span>使用 Firefox 打开</span>
            </button>
            <button
              type="button"
              data-jump-other="true"
              onClick={() => onJump(false)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-200 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              <span>其他浏览器</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              data-jump-system="true"
              onClick={() => onJump(false)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              <Globe className="h-4 w-4" />
              <span>系统浏览器打开</span>
            </button>
            <p
              data-firefox-neutral-hint="true"
              className="text-[11px] leading-relaxed text-slate-400 dark:text-zinc-500"
            >
              部分外部网页对内置内核风控较严，若遇验证循环，建议使用独立内核浏览器（如 Firefox）。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
