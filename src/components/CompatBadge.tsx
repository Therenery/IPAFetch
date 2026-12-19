import type { CompatibilityStatus } from '../types/app';
import { COMPAT_META } from '../lib/format';

export function CompatBadge({
  status,
  compact = false,
}: {
  status: CompatibilityStatus;
  compact?: boolean;
}) {
  const meta = COMPAT_META[status];

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium whitespace-nowrap ${meta.badgeClass} ${
        compact ? 'px-2 py-0.5 text-[11px] leading-tight' : 'px-2.5 py-1 text-xs leading-tight'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
        aria-hidden="true"
      />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
