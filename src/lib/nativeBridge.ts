export interface NativeDownloadEvent {
  status: 'progress' | 'done' | 'error';
  progress?: number;
  message?: string;
  url?: string;
  filename?: string;
  channel?: 'handoff' | 'public';
  savedPath?: string;
}

interface IPAFetchAndroidBridge {
  downloadAndOpen: (url: string, filename: string) => void;
  downloadAndInstallApk?: (url: string, filename: string) => void;
  downloadToPublicDownloads?: (url: string, filename: string) => void;
  readClipboardText?: () => string;
  fetchText?: (requestId: string, url: string) => void;
  getAppVersion?: () => string;
  openSettings?: () => void;
}

interface IPAFetchIOSMessageHandler {
  postMessage: (message: unknown) => void;
}

declare global {
  interface Window {
    IPAFetchAndroid?: IPAFetchAndroidBridge;
    webkit?: {
      messageHandlers?: {
        ipafetch?: IPAFetchIOSMessageHandler;
      };
    };
    __ipafetchNativeDownloadCallback?: (event: NativeDownloadEvent | string) => void;
    __IPAFETCH_PENDING_DEEPLINK__?: string | null;
    __IPAFETCH_NATIVE_FETCH_CB__?: (requestId: string, ok: boolean, textOrError: string) => void;
    __IPAFETCH_HANDLE_BACK__?: () => boolean;
  }
}

export function isApkAsset(
  asset: { name?: string; downloadUrl?: string; format?: string } | null | undefined
): boolean {
  if (!asset) {
    return false;
  }
  if (asset.format === 'apk') {
    return true;
  }
  const cleanName = (asset.name || '').trim().toLowerCase();
  if (cleanName.endsWith('.apk')) {
    return true;
  }
  const cleanUrl = (asset.downloadUrl || '')
    .trim()
    .split('?')[0]
    .split('#')[0]
    .toLowerCase();
  return cleanUrl.endsWith('.apk');
}

export function isAndroidCompanion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.IPAFetchAndroid?.downloadAndOpen === 'function'
  );
}

export function isIOSNativeShell(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
  );
}

export function hasNativeSettingsBridge(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return (
    typeof window.IPAFetchAndroid?.openSettings === 'function' ||
    typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
  );
}

export function openNativeSettings(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (typeof window.IPAFetchAndroid?.openSettings === 'function') {
    window.IPAFetchAndroid.openSettings();
    return true;
  }
  if (typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function') {
    window.webkit.messageHandlers.ipafetch.postMessage({ action: 'openSettings' });
    return true;
  }
  return false;
}

export function getNativeShellVersion(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    if (typeof window.IPAFetchAndroid?.getAppVersion === 'function') {
      return window.IPAFetchAndroid.getAppVersion() || null;
    }
  } catch {
    return null;
  }
  return null;
}

const listeners = new Set<(event: NativeDownloadEvent) => void>();

function ensureGlobalCallback(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.__ipafetchNativeDownloadCallback = (raw) => {
    let parsed: NativeDownloadEvent | null = null;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw) as NativeDownloadEvent;
      } catch {
        parsed = null;
      }
    } else if (raw && typeof raw === 'object') {
      parsed = raw;
    }
    if (!parsed || !parsed.status) {
      return;
    }
    for (const listener of listeners) {
      listener(parsed);
    }
  };
}

export function subscribeNativeDownload(
  listener: (event: NativeDownloadEvent) => void
): () => void {
  ensureGlobalCallback();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function triggerAndroidDownload(url: string, filename: string): boolean {
  if (!isAndroidCompanion()) {
    return false;
  }
  ensureGlobalCallback();
  const safeName = filename.trim() || 'app.ipa';
  window.IPAFetchAndroid!.downloadAndOpen(url, safeName);
  return true;
}

export function triggerAndroidApkInstall(url: string, filename: string): boolean {
  if (!isAndroidCompanion()) {
    return false;
  }
  ensureGlobalCallback();
  const rawName = filename.trim() || 'app.apk';
  const safeName = rawName.toLowerCase().endsWith('.apk') ? rawName : `${rawName}.apk`;
  if (typeof window.IPAFetchAndroid?.downloadAndInstallApk === 'function') {
    window.IPAFetchAndroid.downloadAndInstallApk(url, safeName);
    return true;
  }
  window.IPAFetchAndroid!.downloadAndOpen(url, safeName);
  return true;
}

export function triggerAndroidPublicDownload(url: string, filename: string): boolean {
  if (!isAndroidCompanion()) {
    return false;
  }
  if (typeof window.IPAFetchAndroid?.downloadToPublicDownloads !== 'function') {
    return false;
  }
  ensureGlobalCallback();
  const safeName = filename.trim() || 'app.ipa';
  window.IPAFetchAndroid.downloadToPublicDownloads(url, safeName);
  return true;
}

export function hasNativeFetchBridge(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return (
    typeof window.IPAFetchAndroid?.fetchText === 'function' ||
    typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
  );
}

const pendingNativeFetches = new Map<
  string,
  {
    resolve: (text: string) => void;
    reject: (err: Error) => void;
    timer: number;
  }
>();

let nativeFetchCounter = 0;

function ensureNativeFetchCallback(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (typeof window.__IPAFETCH_NATIVE_FETCH_CB__ === 'function') {
    return;
  }
  window.__IPAFETCH_NATIVE_FETCH_CB__ = (requestId, ok, textOrError) => {
    const entry = pendingNativeFetches.get(requestId);
    if (!entry) {
      return;
    }
    pendingNativeFetches.delete(requestId);
    window.clearTimeout(entry.timer);
    if (ok) {
      entry.resolve(typeof textOrError === 'string' ? textOrError : String(textOrError ?? ''));
    } else {
      entry.reject(new Error(typeof textOrError === 'string' && textOrError ? textOrError : '原生网络请求失败'));
    }
  };
}

export function nativeFetchText(url: string, timeoutMs = 15_000): Promise<string> {
  if (!hasNativeFetchBridge()) {
    return Promise.reject(new Error('当前环境不支持原生免跨域拉取'));
  }
  ensureNativeFetchCallback();
  nativeFetchCounter += 1;
  const requestId = `nf_${Date.now()}_${nativeFetchCounter}`;

  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingNativeFetches.delete(requestId);
      reject(new Error('原生网络请求超时'));
    }, timeoutMs);

    pendingNativeFetches.set(requestId, { resolve, reject, timer });

    try {
      if (typeof window.IPAFetchAndroid?.fetchText === 'function') {
        window.IPAFetchAndroid.fetchText(requestId, url);
        return;
      }
      if (typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function') {
        window.webkit.messageHandlers.ipafetch.postMessage({
          action: 'fetchText',
          requestId,
          url,
        });
        return;
      }
      window.clearTimeout(timer);
      pendingNativeFetches.delete(requestId);
      reject(new Error('原生网络请求通道不可用'));
    } catch (err) {
      window.clearTimeout(timer);
      pendingNativeFetches.delete(requestId);
      reject(err instanceof Error ? err : new Error('原生网络请求启动失败'));
    }
  });
}

export async function readClipboardTextSafe(): Promise<string> {
  if (typeof window === 'undefined') {
    return '';
  }
  if (typeof window.IPAFetchAndroid?.readClipboardText === 'function') {
    try {
      return (window.IPAFetchAndroid.readClipboardText() || '').trim();
    } catch {
      // 回退到浏览器剪贴板接口
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      return (await navigator.clipboard.readText()).trim();
    } catch {
      return '';
    }
  }
  return '';
}
