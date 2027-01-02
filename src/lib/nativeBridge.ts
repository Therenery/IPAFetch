export interface NativeDownloadEvent {
  status: 'progress' | 'done' | 'error';
  progress?: number;
  message?: string;
  url?: string;
  filename?: string;
  channel?: 'handoff' | 'public';
  savedPath?: string;
}

export interface LocalInstallEvent {
  bundleId?: string;
  version?: string;
  name?: string;
  drmStatus?: string;
  filename?: string;
}

export interface ExternalBrowserInfo {
  firefoxInstalled: boolean;
}

interface IPAFetchAndroidBridge {
  downloadAndOpen: (url: string, filename: string) => void;
  downloadAndInstallApk?: (url: string, filename: string) => void;
  downloadToPublicDownloads?: (url: string, filename: string) => void;
  readClipboardText?: () => string;
  fetchText?: (requestId: string, url: string) => void;
  getAppVersion?: () => string;
  openSettings?: () => void;
  pickLocalIpa?: () => void;
  getExternalBrowserInfo?: () => string;
  openExternalUrl?: (url: string, preferFirefox: boolean) => void;
}

interface IPAFetchAndroidMessagePort {
  postMessage: (message: string) => void;
  onmessage?: ((event: { data: unknown }) => void) | null;
}

interface IPAFetchAndroidRuntimeInfo {
  version?: string;
  firefoxInstalled?: boolean;
}

interface IPAFetchIOSMessageHandler {
  postMessage: (message: unknown) => void;
}

declare global {
  interface Window {
    IPAFetchAndroid?: IPAFetchAndroidBridge;
    IPAFetchAndroidMsg?: IPAFetchAndroidMessagePort;
    __IPAFETCH_ANDROID_INFO__?: IPAFetchAndroidRuntimeInfo;
    webkit?: {
      messageHandlers?: {
        ipafetch?: IPAFetchIOSMessageHandler;
      };
    };
    __ipafetchNativeDownloadCallback?: (event: NativeDownloadEvent | string) => void;
    __ipafetchLocalInstallCallback?: (event: LocalInstallEvent | string) => void;
    __IPAFETCH_PENDING_DEEPLINK__?: string | null;
    __IPAFETCH_NATIVE_FETCH_CB__?: (requestId: string, ok: boolean, textOrError: string) => void;
    __IPAFETCH_HANDLE_BACK__?: () => boolean;
  }
}

const pendingClipboardRequests = new Map<
  string,
  {
    resolve: (text: string) => void;
    timer: number;
  }
>();

let clipboardListenerAttached = false;
let clipboardCounter = 0;

function hasAndroidMessageBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.IPAFetchAndroidMsg?.postMessage === 'function'
  );
}

function ensureAndroidMessageListener(): void {
  if (clipboardListenerAttached || !hasAndroidMessageBridge()) {
    return;
  }
  clipboardListenerAttached = true;
  window.IPAFetchAndroidMsg!.onmessage = (event) => {
    let parsed: { type?: string; requestId?: string; text?: string } | null = null;
    if (typeof event?.data === 'string') {
      try {
        parsed = JSON.parse(event.data) as { type?: string; requestId?: string; text?: string };
      } catch {
        parsed = null;
      }
    } else if (event?.data && typeof event.data === 'object') {
      parsed = event.data as { type?: string; requestId?: string; text?: string };
    }
    if (!parsed || parsed.type !== 'clipboard' || !parsed.requestId) {
      return;
    }
    const entry = pendingClipboardRequests.get(parsed.requestId);
    if (!entry) {
      return;
    }
    pendingClipboardRequests.delete(parsed.requestId);
    window.clearTimeout(entry.timer);
    entry.resolve(typeof parsed.text === 'string' ? parsed.text.trim() : '');
  };
}

function postAndroidMessage(payload: Record<string, unknown>): boolean {
  if (!hasAndroidMessageBridge()) {
    return false;
  }
  try {
    ensureAndroidMessageListener();
    window.IPAFetchAndroidMsg!.postMessage(JSON.stringify(payload));
    return true;
  } catch {
    return false;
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
    (hasAndroidMessageBridge() ||
      typeof window.IPAFetchAndroid?.downloadAndOpen === 'function')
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
    hasAndroidMessageBridge() ||
    typeof window.IPAFetchAndroid?.openSettings === 'function' ||
    typeof window.webkit?.messageHandlers?.ipafetch?.postMessage === 'function'
  );
}

export function openNativeSettings(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (postAndroidMessage({ action: 'openSettings' })) {
    return true;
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
  const injected = window.__IPAFETCH_ANDROID_INFO__?.version;
  if (typeof injected === 'string' && injected.trim().length > 0) {
    return injected.trim();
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
  if (postAndroidMessage({ action: 'downloadAndOpen', url, filename: safeName })) {
    return true;
  }
  if (typeof window.IPAFetchAndroid?.downloadAndOpen === 'function') {
    window.IPAFetchAndroid.downloadAndOpen(url, safeName);
    return true;
  }
  return false;
}

export function triggerAndroidApkInstall(url: string, filename: string): boolean {
  if (!isAndroidCompanion()) {
    return false;
  }
  ensureGlobalCallback();
  const rawName = filename.trim() || 'app.apk';
  const safeName = rawName.toLowerCase().endsWith('.apk') ? rawName : `${rawName}.apk`;
  if (postAndroidMessage({ action: 'downloadAndInstallApk', url, filename: safeName })) {
    return true;
  }
  if (typeof window.IPAFetchAndroid?.downloadAndInstallApk === 'function') {
    window.IPAFetchAndroid.downloadAndInstallApk(url, safeName);
    return true;
  }
  if (typeof window.IPAFetchAndroid?.downloadAndOpen === 'function') {
    window.IPAFetchAndroid.downloadAndOpen(url, safeName);
    return true;
  }
  return false;
}

export function triggerAndroidPublicDownload(url: string, filename: string): boolean {
  if (!isAndroidCompanion()) {
    return false;
  }
  ensureGlobalCallback();
  const safeName = filename.trim() || 'app.ipa';
  if (postAndroidMessage({ action: 'downloadToPublicDownloads', url, filename: safeName })) {
    return true;
  }
  if (typeof window.IPAFetchAndroid?.downloadToPublicDownloads === 'function') {
    window.IPAFetchAndroid.downloadToPublicDownloads(url, safeName);
    return true;
  }
  return false;
}

export function hasNativeFetchBridge(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return (
    hasAndroidMessageBridge() ||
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
      if (postAndroidMessage({ action: 'fetchText', requestId, url })) {
        return;
      }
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

export function triggerPickLocalIpa(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (postAndroidMessage({ action: 'pickLocalIpa' })) {
    return true;
  }
  if (typeof window.IPAFetchAndroid?.pickLocalIpa === 'function') {
    window.IPAFetchAndroid.pickLocalIpa();
    return true;
  }
  return false;
}

export function getExternalBrowserInfo(): ExternalBrowserInfo {
  if (typeof window === 'undefined') {
    return { firefoxInstalled: false };
  }
  if (typeof window.__IPAFETCH_ANDROID_INFO__?.firefoxInstalled === 'boolean') {
    return { firefoxInstalled: window.__IPAFETCH_ANDROID_INFO__.firefoxInstalled };
  }
  try {
    if (typeof window.IPAFetchAndroid?.getExternalBrowserInfo === 'function') {
      const raw = window.IPAFetchAndroid.getExternalBrowserInfo();
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { firefoxInstalled: Boolean(parsed?.firefoxInstalled) };
    }
  } catch {
    // 忽略异常回退为未检测
  }
  return { firefoxInstalled: false };
}

export function openExternalUrlNative(url: string, preferFirefox: boolean): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const trimmed = (url || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  if (postAndroidMessage({ action: 'openExternalUrl', url: trimmed, preferFirefox: Boolean(preferFirefox) })) {
    return true;
  }
  if (typeof window.IPAFetchAndroid?.openExternalUrl === 'function') {
    window.IPAFetchAndroid.openExternalUrl(trimmed, Boolean(preferFirefox));
    return true;
  }
  if (isIOSNativeShell()) {
    window.webkit!.messageHandlers!.ipafetch!.postMessage({
      action: 'openURL',
      url: trimmed,
    });
    return true;
  }
  window.open(trimmed, '_blank', 'noopener,noreferrer');
  return true;
}

const localInstallListeners = new Set<(event: LocalInstallEvent) => void>();

function ensureLocalInstallCallback(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.__ipafetchLocalInstallCallback = (raw) => {
    let parsed: LocalInstallEvent | null = null;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw) as LocalInstallEvent;
      } catch {
        parsed = null;
      }
    } else if (raw && typeof raw === 'object') {
      parsed = raw;
    }
    if (!parsed) {
      return;
    }
    for (const listener of localInstallListeners) {
      listener(parsed);
    }
  };
}

export function subscribeLocalInstall(
  listener: (event: LocalInstallEvent) => void
): () => void {
  ensureLocalInstallCallback();
  localInstallListeners.add(listener);
  return () => {
    localInstallListeners.delete(listener);
  };
}

export async function readClipboardTextSafe(): Promise<string> {
  if (typeof window === 'undefined') {
    return '';
  }
  if (hasAndroidMessageBridge()) {
    ensureAndroidMessageListener();
    clipboardCounter += 1;
    const requestId = `cb_${Date.now()}_${clipboardCounter}`;
    const nativeText = await new Promise<string>((resolve) => {
      const timer = window.setTimeout(() => {
        pendingClipboardRequests.delete(requestId);
        resolve('');
      }, 1500);
      pendingClipboardRequests.set(requestId, { resolve, timer });
      try {
        window.IPAFetchAndroidMsg!.postMessage(
          JSON.stringify({ action: 'readClipboardText', requestId })
        );
      } catch {
        window.clearTimeout(timer);
        pendingClipboardRequests.delete(requestId);
        resolve('');
      }
    });
    if (nativeText) {
      return nativeText;
    }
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
