import type { ReleaseAsset } from '../types/app';

/**
 * 未来接入 iDroid 原生唤起安装时，将此开关改为 true 即可切换为 URL Scheme 模式。
 */
export const IDROID_SCHEME_ENABLED = false;

export const IDROID_SCHEME_PREFIX = 'idroid://install?url=';

export interface DownloadAction {
  url: string;
  mode: 'direct' | 'scheme';
  label: string;
}

export function getIDroidSchemeUrl(assetUrl: string): string {
  return `${IDROID_SCHEME_PREFIX}${encodeURIComponent(assetUrl)}`;
}

export function resolveDownloadAction(asset: ReleaseAsset): DownloadAction {
  const formatLabel = asset.format.toUpperCase();
  if (IDROID_SCHEME_ENABLED) {
    return {
      url: getIDroidSchemeUrl(asset.downloadUrl),
      mode: 'scheme',
      label: `唤起 iDroid 安装 ${formatLabel}`,
    };
  }
  return {
    url: asset.downloadUrl,
    mode: 'direct',
    label: `下载 ${formatLabel}`,
  };
}
