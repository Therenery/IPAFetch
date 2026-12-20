export interface NativeDownloadEvent {
  status: 'progress' | 'done' | 'error';
  progress?: number;
  message?: string;
  url?: string;
  filename?: string;
}

interface IPAFetchAndroidBridge {
  downloadAndOpen: (url: string, filename: string) => void;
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
  }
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
