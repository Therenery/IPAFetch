import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { SheetItem } from '../components/AppDetailSheet';
import type { TabId } from '../components/TabBar';
import { getExternalBrowserInfo, isAndroidCompanion, openExternalUrlNative } from '../lib/nativeBridge';
import {
  isDisclaimerAccepted,
  loadCustomRepos,
  loadTrackedRepos,
  markDisclaimerAccepted,
  markOnboardingCompleted,
  shouldShowOnboarding,
} from '../lib/storage';

export interface PendingExternalJump {
  url: string;
  label?: string;
}

export interface ImportBackBridge {
  hasPendingImport: boolean;
  confirmImporting: boolean;
  clearPendingImport: () => void;
}

export function useModalStack(options: {
  activeTab: TabId;
  setActiveTab: Dispatch<SetStateAction<TabId>>;
  sheetItem: SheetItem | null;
  setSheetItem: Dispatch<SetStateAction<SheetItem | null>>;
  preferFirefox: boolean;
  importBackBridge: ImportBackBridge;
}) {
  const { activeTab, setActiveTab, sheetItem, setSheetItem, preferFirefox, importBackBridge } =
    options;

  const [guideOpen, setGuideOpen] = useState(false);
  const [networkSettingsOpen, setNetworkSettingsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() =>
    shouldShowOnboarding(loadCustomRepos(), loadTrackedRepos())
  );

  const [disclaimerAccepted, setDisclaimerAccepted] = useState<boolean>(() =>
    isDisclaimerAccepted()
  );
  const [disclaimerOpen, setDisclaimerOpen] = useState(false);
  const pendingDisclaimerActionRef = useRef<(() => void) | null>(null);

  const [pendingExternalJump, setPendingExternalJump] = useState<PendingExternalJump | null>(null);

  const reposBackHandlerRef = useRef<(() => boolean) | null>(null);
  const trackerBackHandlerRef = useRef<(() => boolean) | null>(null);
  const discoverBackHandlerRef = useRef<(() => boolean) | null>(null);

  const requireDisclaimerThen = useCallback(
    (action: () => void) => {
      if (disclaimerAccepted || isDisclaimerAccepted()) {
        action();
        return;
      }
      pendingDisclaimerActionRef.current = action;
      setDisclaimerOpen(true);
    },
    [disclaimerAccepted]
  );

  const handleDisclaimerConfirm = useCallback(() => {
    markDisclaimerAccepted();
    setDisclaimerAccepted(true);
    setDisclaimerOpen(false);
    const fn = pendingDisclaimerActionRef.current;
    pendingDisclaimerActionRef.current = null;
    fn?.();
  }, []);

  const handleDisclaimerCancel = useCallback(() => {
    pendingDisclaimerActionRef.current = null;
    setDisclaimerOpen(false);
  }, []);

  const handleRequestExternalJump = useCallback(
    (url: string, label?: string) => {
      const trimmed = (url || '').trim();
      if (!/^https?:\/\//i.test(trimmed)) return;
      const info = getExternalBrowserInfo();
      if (preferFirefox && info.firefoxInstalled) {
        openExternalUrlNative(trimmed, true);
        return;
      }
      setPendingExternalJump({ url: trimmed, label });
    },
    [preferFirefox]
  );

  // 统一返回栈协调器（供 Android 返回键与移动端侧滑手势共用）
  const backStateRef = useRef({
    hasPendingImport: importBackBridge.hasPendingImport,
    confirmImporting: importBackBridge.confirmImporting,
    clearPendingImport: importBackBridge.clearPendingImport,
    onboardingOpen,
    guideOpen,
    networkSettingsOpen,
    disclaimerOpen,
    pendingExternalJump,
    sheetItem,
    activeTab,
    handleDisclaimerCancel,
  });
  backStateRef.current = {
    hasPendingImport: importBackBridge.hasPendingImport,
    confirmImporting: importBackBridge.confirmImporting,
    clearPendingImport: importBackBridge.clearPendingImport,
    onboardingOpen,
    guideOpen,
    networkSettingsOpen,
    disclaimerOpen,
    pendingExternalJump,
    sheetItem,
    activeTab,
    handleDisclaimerCancel,
  };

  useEffect(() => {
    const handleBack = (): boolean => {
      const s = backStateRef.current;
      if (s.disclaimerOpen) {
        s.handleDisclaimerCancel();
        return true;
      }
      if (s.pendingExternalJump) {
        setPendingExternalJump(null);
        return true;
      }
      if (s.hasPendingImport) {
        if (!s.confirmImporting) {
          s.clearPendingImport();
        }
        return true;
      }
      if (s.onboardingOpen) {
        markOnboardingCompleted();
        setOnboardingOpen(false);
        return true;
      }
      if (s.networkSettingsOpen) {
        setNetworkSettingsOpen(false);
        return true;
      }
      if (s.guideOpen) {
        setGuideOpen(false);
        return true;
      }
      if (trackerBackHandlerRef.current && trackerBackHandlerRef.current()) {
        return true;
      }
      if (discoverBackHandlerRef.current && discoverBackHandlerRef.current()) {
        return true;
      }
      if (s.sheetItem) {
        setSheetItem(null);
        return true;
      }
      if (reposBackHandlerRef.current && reposBackHandlerRef.current()) {
        return true;
      }
      if (s.activeTab !== 'tracker') {
        setActiveTab('tracker');
        return true;
      }
      return false;
    };

    window.__IPAFETCH_HANDLE_BACK__ = handleBack;
    return () => {
      if (window.__IPAFETCH_HANDLE_BACK__ === handleBack) {
        delete window.__IPAFETCH_HANDLE_BACK__;
      }
    };
  }, []);

  // 纯浏览器 / PWA 环境下使用轻量 history 哨兵兼容系统返回键
  const hasAnyLayer = Boolean(
    importBackBridge.hasPendingImport ||
      onboardingOpen ||
      guideOpen ||
      networkSettingsOpen ||
      sheetItem ||
      activeTab !== 'tracker'
  );
  const pushedHistoryRef = useRef(false);

  useEffect(() => {
    if (isAndroidCompanion()) {
      return;
    }
    if (hasAnyLayer && !pushedHistoryRef.current) {
      try {
        window.history.pushState({ ipafetchLayer: true }, '');
        pushedHistoryRef.current = true;
      } catch {
        // 忽略受限历史栈异常
      }
    }
  }, [hasAnyLayer]);

  useEffect(() => {
    if (isAndroidCompanion()) {
      return;
    }
    const onPopState = () => {
      const handler = window.__IPAFETCH_HANDLE_BACK__;
      if (handler && handler()) {
        pushedHistoryRef.current = false;
        const stillLayered = Boolean(
          backStateRef.current.hasPendingImport ||
            backStateRef.current.onboardingOpen ||
            backStateRef.current.guideOpen ||
            backStateRef.current.sheetItem ||
            backStateRef.current.activeTab !== 'tracker'
        );
        if (stillLayered) {
          try {
            window.history.pushState({ ipafetchLayer: true }, '');
            pushedHistoryRef.current = true;
          } catch {
            // ignore
          }
        }
      } else {
        pushedHistoryRef.current = false;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return {
    guideOpen,
    setGuideOpen,
    networkSettingsOpen,
    setNetworkSettingsOpen,
    onboardingOpen,
    setOnboardingOpen,
    disclaimerOpen,
    requireDisclaimerThen,
    handleDisclaimerConfirm,
    handleDisclaimerCancel,
    pendingExternalJump,
    setPendingExternalJump,
    handleRequestExternalJump,
    reposBackHandlerRef,
    trackerBackHandlerRef,
    discoverBackHandlerRef,
  };
}
