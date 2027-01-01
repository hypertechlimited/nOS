import React, { useEffect, useState } from 'react';
import { SNAP_ZONE_LABELS } from '../../lib/windowManager';
import { computeGhostTransform } from '../../lib/windowMotion';
import type { SnapPreviewZone, WindowBounds } from '../../types/os';

interface SnapPreviewGhostProps {
  zone: SnapPreviewZone;
  bounds: WindowBounds | null;
  workspaceWidth: number;
  workspaceHeight: number;
  reducedMotion?: boolean;
  source?: 'drag' | 'hover';
}

const SNAP_SHORTCUT_HINTS: Record<Exclude<SnapPreviewZone, null>, string> = {
  maximize: 'Alt+Up',
  left: 'Alt+Left',
  right: 'Alt+Right',
  'top-left': 'Alt+1',
  'top-right': 'Alt+2',
  'bottom-left': 'Alt+3',
  'bottom-right': 'Alt+4',
};

const ZoneGlyph: React.FC<{ zone: Exclude<SnapPreviewZone, null> }> = ({ zone }) => {
  const cell = (active: boolean) =>
    `rounded-[2px] transition-colors duration-150 ${
      active ? 'bg-[var(--nos-primary)]' : 'bg-[var(--nos-text)]/15'
    }`;

  if (zone === 'maximize') {
    return (
      <span className="flex h-4 w-6 rounded-[4px] border border-[var(--nos-primary)]/45 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className="h-full w-full rounded-[2px] bg-[var(--nos-primary)]" />
      </span>
    );
  }
  if (zone === 'left' || zone === 'right') {
    return (
      <span className="grid h-4 w-6 grid-cols-2 gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/45 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className={cell(zone === 'left')} />
        <span className={cell(zone === 'right')} />
      </span>
    );
  }
  return (
    <span className="grid h-4 w-6 grid-cols-2 grid-rows-2 gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/45 bg-[var(--nos-text)]/[0.06] p-0.5">
      <span className={cell(zone === 'top-left')} />
      <span className={cell(zone === 'top-right')} />
      <span className={cell(zone === 'bottom-left')} />
      <span className={cell(zone === 'bottom-right')} />
    </span>
  );
};

/**
 * Animated workspace overlay showing the exact target rectangle before a window
 * snaps to a screen half, corner quarter, or full maximize. Smoothly morphs
 * between zones and fades out gracefully without jarring snaps.
 */
export const SnapPreviewGhost: React.FC<SnapPreviewGhostProps> = ({
  zone,
  bounds,
  workspaceWidth,
  workspaceHeight,
  reducedMotion = false,
  source = 'drag',
}) => {
  const [cached, setCached] = useState<{
    zone: Exclude<SnapPreviewZone, null>;
    bounds: WindowBounds;
  } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (zone && bounds) {
      setCached({ zone, bounds });
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const delay = reducedMotion ? 0 : 140;
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [zone, bounds, mounted, reducedMotion]);

  if (!mounted || !cached) return null;

  const isVisible = Boolean(zone && bounds);
  const activeBounds = isVisible && bounds ? bounds : cached.bounds;
  const activeZone = isVisible && zone ? zone : cached.zone;
  const geom = computeGhostTransform(activeBounds, workspaceWidth, workspaceHeight);

  const transitionStyle = reducedMotion
    ? 'none'
    : source === 'hover'
      ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), width 220ms cubic-bezier(0.22, 1, 0.36, 1), height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease'
      : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), width 200ms cubic-bezier(0.16, 1, 0.3, 1), height 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease';

  return (
    <div
      aria-hidden="true"
      data-snap-ghost="true"
      data-snap-zone={activeZone}
      data-snap-visible={isVisible ? 'true' : 'false'}
      style={{
        left: 0,
        top: 0,
        width: geom.width,
        height: geom.height,
        transform: geom.transform,
        opacity: isVisible ? 1 : 0,
        transition: transitionStyle,
        willChange: 'transform, width, height, opacity',
      }}
      className="nos-snap-ghost pointer-events-none absolute z-[45] flex items-center justify-center overflow-hidden rounded-[18px]"
    >
      <div
        className={`flex items-center gap-2.5 rounded-2xl border border-[var(--nos-border-strong)] bg-[rgba(var(--nos-surface-strong-rgb),0.86)] px-3.5 py-2 text-[var(--nos-text)] shadow-xl backdrop-blur-md transition-transform duration-150 ${
          isVisible ? 'scale-100' : 'scale-95'
        }`}
      >
        <ZoneGlyph zone={activeZone} />
        <div className="flex items-baseline gap-2 whitespace-nowrap">
          <span className="text-xs font-semibold tracking-tight">
            {SNAP_ZONE_LABELS[activeZone]}
          </span>
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
            {SNAP_SHORTCUT_HINTS[activeZone]}
          </span>
        </div>
      </div>
    </div>
  );
};
