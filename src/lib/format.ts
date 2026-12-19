import type { CompatibilityStatus } from '../types/app';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '未知大小';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) {
    return '未知时间';
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return '未知时间';
  }

  const diffSeconds = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSeconds < 60) {
    return '刚刚';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} 小时前`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays} 天前`;
  }

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) {
    return `${diffMonths} 个月前`;
  }

  const diffYears = Math.floor(diffDays / 365);
  return `${Math.max(1, diffYears)} 年前`;
}

export function formatStars(stars: number): string {
  if (!Number.isFinite(stars) || stars < 0) {
    return '0';
  }
  if (stars < 1000) {
    return String(Math.floor(stars));
  }
  const formatted = (stars / 1000).toFixed(1);
  return formatted.endsWith('.0') ? `${formatted.slice(0, -2)}k` : `${formatted}k`;
}

export const COMPAT_META: Record<
  CompatibilityStatus,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
    panelClass: string;
  }
> = {
  verified: {
    label: '实测可用',
    shortLabel: '可用',
    badgeClass:
      'bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    panelClass:
      'bg-emerald-50/90 border-emerald-200/80 text-emerald-900 dark:bg-emerald-950/35 dark:border-emerald-800/60 dark:text-emerald-100',
  },
  playable: {
    label: '基本可用',
    shortLabel: '基本',
    badgeClass:
      'bg-sky-500/10 text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25',
    dotClass: 'bg-sky-500 dark:bg-sky-400',
    panelClass:
      'bg-sky-50/90 border-sky-200/80 text-sky-900 dark:bg-sky-950/35 dark:border-sky-800/60 dark:text-sky-100',
  },
  issues: {
    label: '存在异常',
    shortLabel: '异常',
    badgeClass:
      'bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/25',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    panelClass:
      'bg-amber-50/90 border-amber-200/80 text-amber-900 dark:bg-amber-950/35 dark:border-amber-800/60 dark:text-amber-100',
  },
  untested: {
    label: '待测',
    shortLabel: '待测',
    badgeClass:
      'bg-slate-500/10 text-slate-600 ring-1 ring-inset ring-slate-500/15 dark:bg-zinc-500/20 dark:text-zinc-300 dark:ring-zinc-400/20',
    dotClass: 'bg-slate-400 dark:bg-zinc-400',
    panelClass:
      'bg-slate-100/90 border-slate-200/80 text-slate-800 dark:bg-zinc-900/70 dark:border-zinc-700/70 dark:text-zinc-200',
  },
};
