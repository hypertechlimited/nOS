import React from 'react';

interface DesktopShellLayoutProps {
  stageManagerEnabled: boolean;
  children: React.ReactNode;
}

/**
 * Native Desktop Shell (`>1100px`, `desktop`, `large-desktop`, & `ultrawide` tiers).
 *
 * Hosts floating/snapped multi-window workspaces, Stage Manager rail, desktop widgets,
 * and 8-edge resize ergonomics inside an isolated non-scrolling container.
 */
export const DesktopShellLayout: React.FC<DesktopShellLayoutProps> = ({
  stageManagerEnabled,
  children,
}) => {
  return (
    <div
      data-shell-form="desktop"
      data-stage-manager={stageManagerEnabled ? 'on' : 'off'}
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {children}
    </div>
  );
};
