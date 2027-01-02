import { useEffect, useState } from 'react';
import type { OsFormFactor } from '../core/coreContract';

export const SHELL_BREAKPOINTS = {
  mobileMax: 767,
  tabletMax: 1100,
} as const;

export function classifyFormFactor(widthPx: number): OsFormFactor {
  if (widthPx <= SHELL_BREAKPOINTS.mobileMax) return 'mobile';
  if (widthPx <= SHELL_BREAKPOINTS.tabletMax) return 'tablet';
  return 'desktop';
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
      minTouchTargetPx: 40,
    };
  }
  if (mode === 'tablet') {
    return {
      mode,
      label: 'Tablet Shell',
      windowStyle: 'split-sidecar',
      dialogStyle: 'centered-modal',
      minTouchTargetPx: 36,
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
