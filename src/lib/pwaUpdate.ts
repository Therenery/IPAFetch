import { registerSW } from 'virtual:pwa-register';

export type PwaCheckResult = 'updated' | 'latest' | 'unsupported';

let initialized = false;
let updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let needRefreshListener: (() => void) | null = null;

export function initPwaUpdater(onNeedRefresh: () => void): void {
  needRefreshListener = onNeedRefresh;
  if (initialized) {
    return;
  }
  initialized = true;

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  updateSwFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      needRefreshListener?.();
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        swRegistration = registration;
      }
    },
    onRegistered(registration) {
      if (registration) {
        swRegistration = registration;
      }
    },
  });
}

export async function applyPwaUpdate(): Promise<void> {
  if (updateSwFn) {
    await updateSwFn(true);
    return;
  }
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export async function checkPwaUpdate(): Promise<PwaCheckResult> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }

  let registration = swRegistration;
  if (!registration) {
    try {
      registration = (await navigator.serviceWorker.getRegistration()) ?? null;
      if (registration) {
        swRegistration = registration;
      }
    } catch {
      return 'unsupported';
    }
  }

  if (!registration) {
    return 'unsupported';
  }

  await registration.update();

  if (registration.installing || registration.waiting) {
    return 'updated';
  }
  return 'latest';
}
