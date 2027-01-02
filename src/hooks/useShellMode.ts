import { useEffect, useState } from 'react';
import type { OsFormFactor } from '../core/coreContract';

export const SHELL_BREAKPOINTS = {
  compactMobileMax: 430,
  mobileMax: 767,
  tabletMax: 1100,
  desktopMax: 1799,
  largeDesktopMax: 2399,
} as const;

export type DisplayTier =
  | 'compact-mobile'
  | 'mobile'
  | 'tablet'
  | 'desktop'
  | 'large-desktop'
  | 'ultrawide';

export function classifyFormFactor(widthPx: number): OsFormFactor {
  if (widthPx <= SHELL_BREAKPOINTS.mobileMax) return 'mobile';
  if (widthPx <= SHELL_BREAKPOINTS.tabletMax) return 'tablet';
  return 'desktop';
}

export function classifyDisplayTier(widthPx: number): DisplayTier {
  const w = Number.isFinite(widthPx) ? widthPx : 1280;
  if (w <= SHELL_BREAKPOINTS.compactMobileMax) return 'compact-mobile';
  if (w <= SHELL_BREAKPOINTS.mobileMax) return 'mobile';
  if (w <= SHELL_BREAKPOINTS.tabletMax) return 'tablet';
  if (w <= SHELL_BREAKPOINTS.desktopMax) return 'desktop';
  if (w <= SHELL_BREAKPOINTS.largeDesktopMax) return 'large-desktop';
  return 'ultrawide';
}

export interface ResponsiveShellMetrics {
  tier: DisplayTier;
  formFactor: OsFormFactor;
  topbarHeightPx: number;
  dockHeightPx: number;
  dockIconSizePx: number;
  minTouchTargetPx: number;
  mobileColumns: 3 | 4;
  desktopTileWidthClass: string;
  windowPaddingPx: number;
}

export function getResponsiveShellMetrics(tier: DisplayTier): ResponsiveShellMetrics {
  switch (tier) {
    case 'compact-mobile':
      return {
        tier,
        formFactor: 'mobile',
        topbarHeightPx: 44,
        dockHeightPx: 66,
        dockIconSizePx: 44,
        minTouchTargetPx: 44,
        mobileColumns: 3,
        desktopTileWidthClass: 'w-20',
        windowPaddingPx: 0,
      };
    case 'mobile':
      return {
        tier,
        formFactor: 'mobile',
        topbarHeightPx: 44,
        dockHeightPx: 68,
        dockIconSizePx: 44,
        minTouchTargetPx: 44,
        mobileColumns: 4,
        desktopTileWidthClass: 'w-20',
        windowPaddingPx: 0,
      };
    case 'tablet':
      return {
        tier,
        formFactor: 'tablet',
        topbarHeightPx: 42,
        dockHeightPx: 72,
        dockIconSizePx: 42,
        minTouchTargetPx: 44,
        mobileColumns: 4,
        desktopTileWidthClass: 'w-20',
        windowPaddingPx: 8,
      };
    case 'large-desktop':
      return {
        tier,
        formFactor: 'desktop',
        topbarHeightPx: 42,
        dockHeightPx: 76,
        dockIconSizePx: 44,
        minTouchTargetPx: 36,
        mobileColumns: 4,
        desktopTileWidthClass: 'w-24',
        windowPaddingPx: 10,
      };
    case 'ultrawide':
      return {
        tier,
        formFactor: 'desktop',
        topbarHeightPx: 44,
        dockHeightPx: 80,
        dockIconSizePx: 46,
        minTouchTargetPx: 36,
        mobileColumns: 4,
        desktopTileWidthClass: 'w-24',
        windowPaddingPx: 12,
      };
    case 'desktop':
    default:
      return {
        tier: 'desktop',
        formFactor: 'desktop',
        topbarHeightPx: 40,
        dockHeightPx: 72,
        dockIconSizePx: 40,
        minTouchTargetPx: 32,
        mobileColumns: 4,
        desktopTileWidthClass: 'w-20',
        windowPaddingPx: 8,
      };
  }
}

export function getShellModeRules(mode: OsFormFactor): {
  mode: OsFormFactor;
  label: string;
  windowStyle: 'fullscreen-single' | 'split-sidecar' | 'floating-tiled';
  dialogStyle: 'bottom-sheet' | 'centered-modal';
  minTouchTargetPx: number;
} {
  if (mode === 'mobile') {
    return {
      mode,
      label: 'Mobile Shell',
      windowStyle: 'fullscreen-single',
      dialogStyle: 'bottom-sheet',
      minTouchTargetPx: 44,
    };
  }
  if (mode === 'tablet') {
    return {
      mode,
      label: 'Tablet Shell',
      windowStyle: 'split-sidecar',
      dialogStyle: 'centered-modal',
      minTouchTargetPx: 44,
    };
  }
  return {
    mode,
    label: 'Desktop Shell',
    windowStyle: 'floating-tiled',
    dialogStyle: 'centered-modal',
    minTouchTargetPx: 32,
  };
}

/**
 * Reactive form-factor hook for adapting apps, sidecars, and dialogs cleanly
 * across Mobile (`<=767px`), Tablet (`768–1100px`), and Desktop (`>1100px`).
 */
export function useShellMode(): OsFormFactor {
  const [mode, setMode] = useState<OsFormFactor>(() =>
    typeof window === 'undefined' ? 'desktop' : classifyFormFactor(window.innerWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const next = classifyFormFactor(window.innerWidth);
      setMode((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', onResize, { passive: true });
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return mode;
}

/**
 * Granular 6-tier reactive display hook spanning compact smartphones (<=430px),
 * mobile, tablet, standard desktop, 2K/4K large monitors (>=1800px), and ultrawide (>=2400px).
 */
export function useDisplayTier(): DisplayTier {
  const [tier, setTier] = useState<DisplayTier>(() =>
    typeof window === 'undefined' ? 'desktop' : classifyDisplayTier(window.innerWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const next = classifyDisplayTier(window.innerWidth);
      setTier((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', onResize, { passive: true });
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return tier;
}
