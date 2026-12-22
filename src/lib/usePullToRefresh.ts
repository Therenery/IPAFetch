import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent } from 'react';

export interface UsePullToRefreshOptions {
  onRefresh: () => Promise<unknown> | unknown;
  externalRefreshing?: boolean;
  disabled?: boolean;
  thresholdPx?: number;
  maxPullPx?: number;
  damping?: number;
  getScrollTop?: (target: HTMLElement) => number;
}

export interface PullToRefreshBinding {
  pullDistance: number;
  isPulling: boolean;
  isRefreshing: boolean;
  hasTriggeredThreshold: boolean;
  triggerRefresh: () => Promise<void>;
  reset: () => void;
  bindTouch: {
    onTouchStart: (event: TouchEvent<HTMLElement>) => void;
    onTouchMove: (event: TouchEvent<HTMLElement>) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

function defaultGetScrollTop(target: HTMLElement): number {
  const scrollParent = target.closest('main');
  if (scrollParent) {
    return scrollParent.scrollTop;
  }
  return target.scrollTop || window.scrollY || 0;
}

export function usePullToRefresh({
  onRefresh,
  externalRefreshing = false,
  disabled = false,
  thresholdPx = 52,
  maxPullPx = 76,
  damping = 0.52,
  getScrollTop = defaultGetScrollTop,
}: UsePullToRefreshOptions): PullToRefreshBinding {
  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [internalRefreshing, setInternalRefreshing] = useState(false);

  const startYRef = useRef(0);
  const startXRef = useRef(0);
  const activeRef = useRef(false);
  const pullDistRef = useRef(0);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const isRefreshing = internalRefreshing || externalRefreshing;
  refreshingRef.current = isRefreshing;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      pullDistRef.current = 0;
      refreshingRef.current = false;
    };
  }, []);

  const resetGesture = useCallback(() => {
    startYRef.current = 0;
    startXRef.current = 0;
    activeRef.current = false;
    pullDistRef.current = 0;
    if (mountedRef.current) {
      setIsPulling(false);
      setPullDistance(0);
    }
  }, []);

  const triggerRefresh = useCallback(async () => {
    if (disabled || refreshingRef.current) {
      resetGesture();
      return;
    }
    refreshingRef.current = true;
    resetGesture();
    if (mountedRef.current) {
      setInternalRefreshing(true);
    }
    try {
      await Promise.resolve(onRefreshRef.current());
    } finally {
      refreshingRef.current = false;
      startYRef.current = 0;
      startXRef.current = 0;
      activeRef.current = false;
      pullDistRef.current = 0;
      if (mountedRef.current) {
        setInternalRefreshing(false);
        setIsPulling(false);
        setPullDistance(0);
      }
    }
  }, [disabled, resetGesture]);

  const onTouchStart = useCallback(
    (event: TouchEvent<HTMLElement>) => {
      if (disabled || refreshingRef.current || event.touches.length !== 1) {
        activeRef.current = false;
        return;
      }
      if (getScrollTop(event.currentTarget) > 1) {
        activeRef.current = false;
        return;
      }
      startYRef.current = event.touches[0].clientY;
      startXRef.current = event.touches[0].clientX;
      activeRef.current = true;
      pullDistRef.current = 0;
    },
    [disabled, getScrollTop]
  );

  const onTouchMove = useCallback(
    (event: TouchEvent<HTMLElement>) => {
      if (!activeRef.current || disabled || refreshingRef.current || event.touches.length !== 1) {
        return;
      }
      if (getScrollTop(event.currentTarget) > 1) {
        resetGesture();
        return;
      }
      const dy = event.touches[0].clientY - startYRef.current;
      const dx = Math.abs(event.touches[0].clientX - startXRef.current);
      if (dy <= 0) {
        if (pullDistRef.current !== 0) {
          pullDistRef.current = 0;
          setPullDistance(0);
          setIsPulling(false);
        }
        return;
      }
      // 横向滑动明显大于纵向时忽略下拉介入，保护水平胶囊或轮播手势
      if (dx > 0 && dy <= dx * 1.2) {
        return;
      }
      const damped = Math.min(maxPullPx, dy * damping);
      pullDistRef.current = damped;
      setPullDistance(damped);
      setIsPulling(true);
    },
    [disabled, getScrollTop, resetGesture, maxPullPx, damping]
  );

  const finishGesture = useCallback(() => {
    if (!activeRef.current) {
      if (pullDistRef.current !== 0 || isPulling) {
        resetGesture();
      }
      return;
    }
    const finalDist = pullDistRef.current;
    resetGesture();
    if (finalDist >= thresholdPx && !disabled && !refreshingRef.current) {
      void triggerRefresh();
    }
  }, [disabled, isPulling, resetGesture, thresholdPx, triggerRefresh]);

  return {
    pullDistance,
    isPulling,
    isRefreshing,
    hasTriggeredThreshold: pullDistance >= thresholdPx,
    triggerRefresh,
    reset: resetGesture,
    bindTouch: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: finishGesture,
      onTouchCancel: finishGesture,
    },
  };
}
