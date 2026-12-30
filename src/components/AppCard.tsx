import { Star, Clock, Tag } from 'lucide-react';
import type { AppEntry } from '../types/app';
import { formatRelativeTime, formatStars } from '../lib/format';
import { AppIcon } from './AppIcon';
import { CompatBadge } from './CompatBadge';
import { DrmBadge } from './DrmBadge';

export function AppCard({
  app,
  onClick,
}: {
  app: AppEntry;
  onClick: () => void;
}) {
  const formats = Array.from(new Set(app.assets.map((asset) => asset.format.toUpperCase())));
  const platforms = Array.isArray(app.platforms)
    ? app.platforms.filter((item) => typeof item === 'string' && item.trim()).slice(0, 3)
    : [];

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full rounded-3xl border border-slate-200/70 bg-white/95 p-4 text-left shadow-sm transition duration-150 ease-out hover:border-slate-300/80 hover:shadow-md active:scale-[0.985] dark:border-zinc-800/80 dark:bg-zinc-900/90 dark:hover:border-zinc-700/80"
    >
      <div className="flex items-start gap-3.5">
        <AppIcon src={app.iconUrl} name={app.name} size="md" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-[16px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
              {app.name}
            </h3>
            <CompatBadge status={app.compatibility} compact />
          </div>

          <p className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-slate-500 dark:text-zinc-400">
            {app.description || '暂无应用简介'}
          </p>

          {platforms.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {platforms.map((platform) => (
                <span
                  key={platform}
                  className="rounded-md bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80 dark:bg-zinc-800/90 dark:text-zinc-300 dark:ring-zinc-700/70"
                >
                  {platform}
                </span>
              ))}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
              <Tag className="h-3 w-3 opacity-70" />
              {app.version || '未知版本'}
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 opacity-70" />
              {formatRelativeTime(app.publishedAt)}
            </span>

            <span className="inline-flex items-center gap-1">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              {formatStars(app.stars)}
            </span>

            {formats.map((format) => (
              <span
                key={format}
                className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-600 dark:bg-blue-400/15 dark:text-blue-300"
              >
                {format}
              </span>
            ))}

            <DrmBadge kind="open-source" compact />
          </div>
        </div>
      </div>
    </button>
  );
}
