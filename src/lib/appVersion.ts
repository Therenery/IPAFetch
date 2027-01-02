import { getGitHubApiBase } from './gateway';
import { compareAppVersions } from './itunesLookup';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';

export const OFFICIAL_SITE_URL = 'https://ipafetch.zhangxz.cn';
export const OFFICIAL_REPO_URL = 'https://github.com/Therenery/IPAFetch';
export const SHARE_ATTRIBUTION_LINE = '使用 IPAFetch 导入：https://ipafetch.zhangxz.cn';

const SHARE_ATTRIBUTION_LINE_REGEX =
  /^\s*使用\s*IPAFetch\s*导入[:：]\s*https?:\/\/ipafetch\.zhangxz\.cn\/?\s*$/i;

const RELEASE_CHECK_CACHE_KEY = 'ipafetch_release_check_v1';
const RELEASE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RELEASE_FETCH_TIMEOUT_MS = 10_000;

export interface AppReleaseCheckResult {
  hasUpdate: boolean;
  latestVersion: string;
  releaseUrl: string;
  htmlUrl: string;
  checkedAt: number;
}

export function getCurrentAppVersion(): string {
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
    return __APP_VERSION__.trim();
  }
  return '0.0.0';
}

export function isNewerAppVersion(currentVersion: string, remoteVersion: string): boolean {
  const cur = currentVersion.trim();
  const rem = remoteVersion.trim();
  if (!rem) return false;
  if (!cur) return true;
  return compareAppVersions(rem, cur) > 0;
}

export function stripShareAttributionFooter(raw: string): string {
  if (!raw) return '';
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const kept = lines.filter((line) => !SHARE_ATTRIBUTION_LINE_REGEX.test(line));
  return kept.join('\n').trim();
}

export function appendShareAttributionFooter(text: string): string {
  const cleaned = stripShareAttributionFooter(text);
  if (!cleaned) {
    return SHARE_ATTRIBUTION_LINE;
  }
  return `${cleaned}\n${SHARE_ATTRIBUTION_LINE}`;
}

function readCachedReleaseCheck(): AppReleaseCheckResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RELEASE_CHECK_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppReleaseCheckResult>;
    if (
      typeof parsed.latestVersion !== 'string' ||
      typeof parsed.checkedAt !== 'number' ||
      !Number.isFinite(parsed.checkedAt)
    ) {
      return null;
    }
    return {
      hasUpdate: Boolean(parsed.hasUpdate),
      latestVersion: parsed.latestVersion,
      releaseUrl:
        typeof parsed.releaseUrl === 'string' && parsed.releaseUrl
          ? parsed.releaseUrl
          : OFFICIAL_SITE_URL,
      htmlUrl:
        typeof parsed.htmlUrl === 'string' && parsed.htmlUrl
          ? parsed.htmlUrl
          : `${OFFICIAL_REPO_URL}/releases/latest`,
      checkedAt: parsed.checkedAt,
    };
  } catch {
    return null;
  }
}

function writeCachedReleaseCheck(entry: AppReleaseCheckResult): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RELEASE_CHECK_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // 忽略本地存储空间不足或禁用异常
  }
}

export async function checkLatestAppRelease(options?: {
  force?: boolean;
  currentVersion?: string;
}): Promise<AppReleaseCheckResult | null> {
  const force = Boolean(options?.force);
  const currentVersion = (options?.currentVersion ?? getCurrentAppVersion()).trim();

  if (!force) {
    const cached = readCachedReleaseCheck();
    if (cached && Date.now() - cached.checkedAt < RELEASE_CHECK_INTERVAL_MS) {
      return {
        ...cached,
        hasUpdate: isNewerAppVersion(currentVersion, cached.latestVersion),
      };
    }
  }

  const endpoint = `${getGitHubApiBase()}/repos/Therenery/IPAFetch/releases/latest`;
  try {
    let rawText = '';
    if (hasNativeFetchBridge()) {
      rawText = await nativeFetchText(endpoint, RELEASE_FETCH_TIMEOUT_MS);
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), RELEASE_FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(endpoint, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        rawText = await res.text();
      } finally {
        clearTimeout(timer);
      }
    }

    const parsed = JSON.parse(rawText) as { tag_name?: unknown; name?: unknown; html_url?: unknown };
    const latestVersion =
      typeof parsed.tag_name === 'string' && parsed.tag_name.trim()
        ? parsed.tag_name.trim()
        : typeof parsed.name === 'string'
          ? parsed.name.trim()
          : '';
    if (!latestVersion) {
      return null;
    }

    const htmlUrl =
      typeof parsed.html_url === 'string' && /^https:\/\//i.test(parsed.html_url)
        ? parsed.html_url
        : `${OFFICIAL_REPO_URL}/releases/latest`;

    const result: AppReleaseCheckResult = {
      hasUpdate: isNewerAppVersion(currentVersion, latestVersion),
      latestVersion,
      releaseUrl: OFFICIAL_SITE_URL,
      htmlUrl,
      checkedAt: Date.now(),
    };
    writeCachedReleaseCheck(result);
    return result;
  } catch (err) {
    if (force) {
      throw err instanceof Error ? err : new Error('检查更新失败，请稍后重试');
    }
    return null;
  }
}
