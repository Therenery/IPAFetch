import { getDrmBadgeInfo } from '../lib/drmBadge';
import type { DrmBadgeKind } from '../lib/drmBadge';

interface DrmBadgeProps {
  kind: DrmBadgeKind;
  compact?: boolean;
}

export function DrmBadge({ kind, compact = false }: DrmBadgeProps) {
  const info = getDrmBadgeInfo(kind);
  return (
    <span
      data-drm-badge={info.kind}
      title={info.detail}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px] rounded-full'
      } ${info.badgeClassName}`}
    >
      {info.label}
    </span>
  );
}
