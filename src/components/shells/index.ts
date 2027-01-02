import type { OsFormFactor } from '../../core/coreContract.ts';

export { MobileShell } from './MobileShell';
export { TabletShell } from './TabletShell';
export { DesktopShellLayout } from './DesktopShellLayout';

export interface ShellFormCapabilities {
  formFactor: OsFormFactor;
  label: string;
  navigationPattern: 'bottom-task-strip' | 'split-sidecar-dock' | 'floating-multi-window';
  supportsSplitSidecar: boolean;
  supportsStageManager: boolean;
  supportsFreeformResize: boolean;
  maxChromePercent: number;
  minTouchTargetPx: number;
}

export function getShellFormCapabilities(formFactor: OsFormFactor): ShellFormCapabilities {
  switch (formFactor) {
    case 'mobile':
      return {
        formFactor: 'mobile',
        label: 'Mobile Shell',
        navigationPattern: 'bottom-task-strip',
        supportsSplitSidecar: false,
        supportsStageManager: false,
        supportsFreeformResize: false,
        maxChromePercent: 15,
        minTouchTargetPx: 44,
      };
    case 'tablet':
      return {
        formFactor: 'tablet',
        label: 'Tablet Shell',
        navigationPattern: 'split-sidecar-dock',
        supportsSplitSidecar: true,
        supportsStageManager: false,
        supportsFreeformResize: false,
        maxChromePercent: 16,
        minTouchTargetPx: 44,
      };
    case 'desktop':
    default:
      return {
        formFactor: 'desktop',
        label: 'Desktop Shell',
        navigationPattern: 'floating-multi-window',
        supportsSplitSidecar: true,
        supportsStageManager: true,
        supportsFreeformResize: true,
        maxChromePercent: 12,
        minTouchTargetPx: 32,
      };
  }
}
