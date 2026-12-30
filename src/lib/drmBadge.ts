export type DrmBadgeKind = 'open-source' | 'third-party' | 'official-encrypted';

export type DrmBadgeTone = 'emerald' | 'amber' | 'rose';

export interface DrmBadgeInfo {
  kind: DrmBadgeKind;
  label: string;
  detail: string;
  tone: DrmBadgeTone;
  badgeClassName: string;
  bannerClassName: string;
}

const DRM_BADGE_MAP: Record<DrmBadgeKind, DrmBadgeInfo> = {
  'open-source': {
    kind: 'open-source',
    label: '开源明文',
    detail: '源码直编明文包，无 FairPlay 加密，可直接安装',
    tone: 'emerald',
    badgeClassName:
      'bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25',
    bannerClassName:
      'border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-950/30 dark:text-emerald-200',
  },
  'third-party': {
    kind: 'third-party',
    label: '第三方源',
    detail: '外部源分发（通常已脱壳），安卓伴侣壳将在移交前自动校验加密与架构',
    tone: 'amber',
    badgeClassName:
      'bg-amber-500/10 text-amber-700 ring-1 ring-inset ring-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30',
    bannerClassName:
      'border-amber-200/80 bg-amber-50/75 text-amber-900 dark:border-amber-500/25 dark:bg-amber-950/30 dark:text-amber-200',
  },
  'official-encrypted': {
    kind: 'official-encrypted',
    label: '官方加密',
    detail: '官方商店含 FairPlay DRM 加密壳，无法直接安装，请通过外部源或脱壳参考获取明文包',
    tone: 'rose',
    badgeClassName:
      'bg-rose-500/10 text-rose-700 ring-1 ring-inset ring-rose-500/20 dark:bg-rose-400/15 dark:text-rose-300 dark:ring-rose-400/25',
    bannerClassName:
      'border-rose-200/80 bg-rose-50/80 text-rose-900 dark:border-rose-500/25 dark:bg-rose-950/30 dark:text-rose-200',
  },
};

export function getDrmBadgeInfo(kind: DrmBadgeKind): DrmBadgeInfo {
  return DRM_BADGE_MAP[kind];
}

export function resolveSheetDrmKind(
  itemKind: 'catalog' | 'tracked' | 'repoApp' | 'appStore'
): DrmBadgeKind {
  if (itemKind === 'appStore') {
    return 'official-encrypted';
  }
  if (itemKind === 'repoApp') {
    return 'third-party';
  }
  return 'open-source';
}
