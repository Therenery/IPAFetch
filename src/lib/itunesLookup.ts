import type { AppStoreCountry } from '../types/app';
import { lookupAppStoreApp, upgradeIconUrl } from './itunes';
import { hasNativeFetchBridge, nativeFetchText } from './nativeBridge';
export { compareAppVersions, hasNewerOfficialVersion, normalizeVersionTag } from './versionCompare';

export interface OfficialAppStoreSnapshot {
  trackId: string;
  bundleId: string;
  name: string;
  developer: string;
  country: AppStoreCountry;
  version: string;
  releaseNotes: string;
  currentVersionReleaseDate: string | null;
  fileSizeBytes: number;
  iconUrl: string;
  storeUrl: string;
}

const APP_ID_PATTERN = /^\d{4,15}$/;

function parseRawLookupPayload(
  rawJson: string,
  country: AppStoreCountry
): OfficialAppStoreSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const results = (parsed as Record<string, unknown>).results;
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }
  const item = results[0] as Record<string, unknown>;
  const trackId = String(item.trackId ?? '').trim();
  const name = String(item.trackName ?? '').trim();
  if (!trackId || !name) {
    return null;
  }
  const sizeNum = Number.parseInt(String(item.fileSizeBytes ?? '0'), 10);
  const releaseDateRaw = String(item.currentVersionReleaseDate ?? item.releaseDate ?? '').trim();
  return {
    trackId,
    bundleId: String(item.bundleId ?? '').trim(),
    name,
    developer: String(item.artistName ?? '未知开发者').trim() || '未知开发者',
    country,
    version: String(item.version ?? '').trim(),
    releaseNotes: String(item.releaseNotes ?? '').trim(),
    currentVersionReleaseDate: releaseDateRaw || null,
    fileSizeBytes: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : 0,
    iconUrl: upgradeIconUrl(String(item.artworkUrl512 ?? item.artworkUrl100 ?? item.artworkUrl60 ?? '')),
    storeUrl: String(item.trackViewUrl ?? `https://apps.apple.com/${country}/app/id${trackId}`).trim(),
  };
}

/**
 * 通过免跨域原生通道或现有 iTunes Lookup 适配层获取苹果官方最新版本号与更新日志。
 */
export async function fetchOfficialAppStoreVersion(
  trackId: string,
  country: AppStoreCountry = 'cn'
): Promise<OfficialAppStoreSnapshot | null> {
  const cleanId = (trackId || '').trim();
  if (!APP_ID_PATTERN.test(cleanId)) {
    return null;
  }
  const lookupUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(cleanId)}&country=${encodeURIComponent(country)}`;

  if (hasNativeFetchBridge()) {
    try {
      const text = await nativeFetchText(lookupUrl, 12_000);
      const snapshot = parseRawLookupPayload(text, country);
      if (snapshot) {
        return snapshot;
      }
    } catch {
      // 回退至网页端 lookup 适配器
    }
  }

  const fallback = await lookupAppStoreApp(cleanId, country);
  if (!fallback) {
    return null;
  }
  return {
    trackId: fallback.id,
    bundleId: fallback.bundleId,
    name: fallback.name,
    developer: fallback.developer,
    country: fallback.country,
    version: fallback.version,
    releaseNotes: '',
    currentVersionReleaseDate: null,
    fileSizeBytes: fallback.fileSizeBytes,
    iconUrl: fallback.iconUrl,
    storeUrl: fallback.storeUrl,
  };
}
