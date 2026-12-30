export interface GitHubMirrorConfig {
  enabled: boolean;
  prefix: string;
}

export const DEFAULT_GITHUB_MIRROR_CONFIG: GitHubMirrorConfig = {
  enabled: false,
  prefix: '',
};

const GITHUB_RELEASE_DOWNLOAD_RE =
  /^https:\/\/github\.com\/[^/\s?#]+\/[^/\s?#]+\/releases\/download\/.+/i;
const GITHUB_RAW_RE = /^https:\/\/raw\.githubusercontent\.com\/.+/i;

/**
 * 校验并规范化自定义 GitHub 下载加速前缀：
 * 仅允许 https:// 协议与合法主机名，自动规范化末尾单斜杠。
 */
export function normalizeMirrorPrefix(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return null;
  }
  if (!trimmed.toLowerCase().startsWith('https://')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    if (parsed.search || parsed.hash) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}/`;
  } catch {
    return null;
  }
}

export function isAcceleratableGitHubUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return false;
  }
  return GITHUB_RELEASE_DOWNLOAD_RE.test(trimmed) || GITHUB_RAW_RE.test(trimmed);
}

/**
 * 按用户可选配置重写 GitHub Releases 与 Raw 下载链接；
 * 默认关闭、前缀非法或非 GitHub 链接时一律原样透传。
 */
export function applyGitHubDownloadMirror(
  url: string,
  config?: GitHubMirrorConfig | null
): string {
  const trimmed = (url || '').trim();
  if (!trimmed || !config || !config.enabled) {
    return trimmed;
  }
  const normalizedPrefix = normalizeMirrorPrefix(config.prefix);
  if (!normalizedPrefix) {
    return trimmed;
  }
  if (!isAcceleratableGitHubUrl(trimmed)) {
    return trimmed;
  }
  if (trimmed.toLowerCase().startsWith(normalizedPrefix.toLowerCase())) {
    return trimmed;
  }
  return `${normalizedPrefix}${trimmed}`;
}
