export function normalizeVersionTag(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) {
    return '';
  }
  return cleaned.replace(/^v(?=\d)/i, '').trim();
}

function parseVersionParts(raw: string): { nums: number[]; pre: string } {
  const normalized = normalizeVersionTag(raw);
  if (!normalized) {
    return { nums: [], pre: '' };
  }
  const [core, ...preRest] = normalized.split('-');
  const nums = core.split('.').map((part) => {
    const m = /^(\d+)/.exec(part.trim());
    return m ? Number.parseInt(m[1], 10) : 0;
  });
  return { nums, pre: preRest.join('-').trim().toLowerCase() };
}

/**
 * 比较两个版本号：返回 > 0 表示 a > b，< 0 表示 a < b，0 表示相等。
 */
export function compareAppVersions(a: string | null | undefined, b: string | null | undefined): number {
  const na = normalizeVersionTag(a);
  const nb = normalizeVersionTag(b);
  if (!na && !nb) return 0;
  if (!na) return -1;
  if (!nb) return 1;
  if (na.toLowerCase() === nb.toLowerCase()) return 0;

  const pa = parseVersionParts(na);
  const pb = parseVersionParts(nb);
  const maxLen = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = pa.nums[i] ?? 0;
    const vb = pb.nums[i] ?? 0;
    if (va !== vb) {
      return va > vb ? 1 : -1;
    }
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

export function hasNewerOfficialVersion(
  installedVersion: string | null | undefined,
  officialVersion: string | null | undefined
): boolean {
  const installed = normalizeVersionTag(installedVersion);
  const official = normalizeVersionTag(officialVersion);
  if (!official || !installed) {
    return false;
  }
  return compareAppVersions(official, installed) > 0;
}
