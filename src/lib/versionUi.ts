export interface VersionActionUi {
  isUpToDate: boolean;
  statusBadgeText: string;
  apkActionLabel: string;
  ipaActionLabel: string;
}

function stripLeadingV(raw: string | null | undefined): string {
  return String(raw || '').trim().replace(/^v(?=\d)/i, '').trim();
}

function formatDisplayTag(raw: string | null | undefined): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '未知版本';
  return /^v\d/i.test(trimmed) ? trimmed : `v${trimmed}`;
}

/**
 * 统一判定详情页版本对比徽章与主按钮文案，避免出现 `v0.6.5 → v0.6.5` 与同版本「下载并更新」。
 */
export function resolveVersionActionUi(input: {
  currentVersion?: string | null;
  remoteVersion?: string | null;
  hasUpdateFlag?: boolean;
}): VersionActionUi {
  const curClean = stripLeadingV(input.currentVersion);
  const remClean = stripLeadingV(input.remoteVersion);
  const displayRemote = formatDisplayTag(input.remoteVersion || input.currentVersion);
  const displayCurrent = formatDisplayTag(input.currentVersion);

  const sameVersion = Boolean(curClean && remClean && curClean.toLowerCase() === remClean.toLowerCase());

  if (sameVersion) {
    return {
      isUpToDate: true,
      statusBadgeText: `已是最新 ${displayRemote}`,
      apkActionLabel: '重新下载安装包 APK',
      ipaActionLabel: '重新下载安装包',
    };
  }

  if (input.hasUpdateFlag && curClean && remClean) {
    return {
      isUpToDate: false,
      statusBadgeText: `${displayCurrent} → ${displayRemote}`,
      apkActionLabel: '下载并更新安卓版 APK',
      ipaActionLabel: '下载并交给 iDroid 安装',
    };
  }

  return {
    isUpToDate: true,
    statusBadgeText: remClean ? `当前 ${displayRemote}` : '',
    apkActionLabel: '下载安卓安装包 APK',
    ipaActionLabel: '下载并交给 iDroid 安装',
  };
}
