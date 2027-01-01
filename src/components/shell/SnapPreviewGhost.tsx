import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computeSnapBounds, SNAP_ZONE_LABELS } from '../../lib/windowManager';
import { computeFlipDelta, computeGhostTransform } from '../../lib/windowMotion';
import type { SnapPreviewZone, WindowBounds } from '../../types/os';

interface SnapPreviewGhostProps {
  zone: SnapPreviewZone;
  bounds: WindowBounds | null;
  workspaceWidth: number;
  workspaceHeight: number;
  reducedMotion?: boolean;
  source?: 'drag' | 'hover';
}

type ActiveSnapZone = Exclude<SnapPreviewZone, null>;

const SNAP_SHORTCUT_HINTS: Record<ActiveSnapZone, string> = {
  maximize: 'Alt+Up',
  left: 'Alt+Left',
  right: 'Alt+Right',
  'top-left': 'Alt+1',
  'top-right': 'Alt+2',
  'bottom-left': 'Alt+3',
  'bottom-right': 'Alt+4',
  'left-60': '60% Split',
  'right-40': '40% Split',
  'left-third': 'Col 1/3',
  'center-third': 'Col 2/3',
  'right-third': 'Col 3/3',
};

const COMPLEMENTARY_ZONES: Record<ActiveSnapZone, ActiveSnapZone[]> = {
  maximize: [],
  left: ['right'],
  right: ['left'],
  'top-left': ['top-right', 'bottom-left', 'bottom-right'],
  'top-right': ['top-left', 'bottom-left', 'bottom-right'],
  'bottom-left': ['top-left', 'top-right', 'bottom-right'],
  'bottom-right': ['top-left', 'top-right', 'bottom-left'],
  'left-60': ['right-40'],
  'right-40': ['left-60'],
  'left-third': ['center-third', 'right-third'],
  'center-third': ['left-third', 'right-third'],
  'right-third': ['left-third', 'center-third'],
};

const ZoneGlyph: React.FC<{ zone: ActiveSnapZone }> = ({ zone }) => {
  const cell = (active: boolean) =>
    `rounded-[2px] transition-colors duration-150 ${
      active ? 'bg-[var(--nos-primary)]' : 'bg-[var(--nos-text)]/16'
    }`;

  if (zone === 'maximize') {
    return (
      <span className="flex h-4 w-6 rounded-[4px] border border-[var(--nos-primary)]/50 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className="h-full w-full rounded-[2px] bg-[var(--nos-primary)]" />
      </span>
    );
  }
  if (zone === 'left' || zone === 'right') {
    return (
      <span className="grid h-4 w-6 grid-cols-2 gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/50 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className={cell(zone === 'left')} />
        <span className={cell(zone === 'right')} />
      </span>
    );
  }
  if (zone === 'left-60' || zone === 'right-40') {
    return (
      <span className="grid h-4 w-6 grid-cols-[3fr_2fr] gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/50 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className={cell(zone === 'left-60')} />
        <span className={cell(zone === 'right-40')} />
      </span>
    );
  }
  if (zone === 'left-third' || zone === 'center-third' || zone === 'right-third') {
    return (
      <span className="grid h-4 w-6 grid-cols-3 gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/50 bg-[var(--nos-text)]/[0.06] p-0.5">
        <span className={cell(zone === 'left-third')} />
        <span className={cell(zone === 'center-third')} />
        <span className={cell(zone === 'right-third')} />
      </span>
    );
  }
  return (
    <span className="grid h-4 w-6 grid-cols-2 grid-rows-2 gap-0.5 rounded-[4px] border border-[var(--nos-primary)]/50 bg-[var(--nos-text)]/[0.06] p-0.5">
      <span className={cell(zone === 'top-left')} />
      <span className={cell(zone === 'top-right')} />
      <span className={cell(zone === 'bottom-left')} />
      <span className={cell(zone === 'bottom-right')} />
    </span>
  );
};

/**
 * Edge anchor beam indicating which screen border / corner triggered the snap.
 */
const EdgeAnchorBeams: React.FC<{ zone: ActiveSnapZone }> = ({ zone }) => {
  const showLeft = zone === 'left' || zone === 'top-left' || zone === 'bottom-left' || zone === 'left-60' || zone === 'left-third';
  const showRight = zone === 'right' || zone === 'top-right' || zone === 'bottom-right' || zone === 'right-40' || zone === 'right-third';
  const showTop = zone === 'maximize' || zone === 'top-left' || zone === 'top-right';
  const showBottom = zone === 'bottom-left' || zone === 'bottom-right';

  return (
    <>
      {showTop && (
        <span
          aria-hidden="true"
          className="nos-ghost-edge-beam absolute inset-x-4 top-0 h-[3px] rounded-b-full"
        />
      )}
      {showBottom && (
        <span
          aria-hidden="true"
          className="nos-ghost-edge-beam absolute inset-x-4 bottom-0 h-[3px] rounded-t-full"
        />
      )}
      {showLeft && (
        <span
          aria-hidden="true"
          className="nos-ghost-edge-beam absolute inset-y-4 left-0 w-[3px] rounded-r-full"
        />
      )}
      {showRight && (
        <span
          aria-hidden="true"
          className="nos-ghost-edge-beam absolute inset-y-4 right-0 w-[3px] rounded-l-full"
        />
      )}
    </>
  );
};

/**
 * Animated workspace overlay showing the exact target rectangle before a window
 * snaps to a screen half, corner quarter, or full maximize. Uses GPU FLIP
 * transitions to morph seamlessly between zones and renders subtle companion
 * outlines for split-screen and quarter-screen tiling layouts.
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
    zone: ActiveSnapZone;
    bounds: WindowBounds;
  } | null>(null);
  const [mounted, setMounted] = useState(false);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const prevBoundsRef = useRef<WindowBounds | null>(null);
  const animRef = useRef<Animation | null>(null);

  useEffect(() => {
    if (zone && bounds) {
      setCached({ zone, bounds });
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const delay = reducedMotion ? 0 : 180;
    const timer = window.setTimeout(() => {
      setMounted(false);
      prevBoundsRef.current = null;
    }, delay);
    return () => window.clearTimeout(timer);
  }, [zone, bounds, mounted, reducedMotion]);

  const isVisible = Boolean(zone && bounds);
  const activeBounds = isVisible && bounds ? bounds : cached?.bounds ?? null;
  const activeZone = isVisible && zone ? zone : cached?.zone ?? null;

  // Compositor-only FLIP morph between zones and spring pop-in on first entry
  useLayoutEffect(() => {
    const el = ghostRef.current;
    if (!el || !activeBounds || !mounted) return;

    const prev = prevBoundsRef.current;
    prevBoundsRef.current = activeBounds;

    if (reducedMotion || !isVisible) return;

    try {
      animRef.current?.cancel();
      if (!prev) {
        const anim = el.animate(
          [
            {
              opacity: 0,
              transform: `translate3d(${Math.round(activeBounds.x)}px, ${Math.round(activeBounds.y)}px, 0) scale(0.95)`,
              transformOrigin: 'center center',
            },
            {
              opacity: 1,
              transform: `translate3d(${Math.round(activeBounds.x)}px, ${Math.round(activeBounds.y)}px, 0) scale(1.008)`,
              offset: 0.72,
              transformOrigin: 'center center',
            },
            {
              opacity: 1,
              transform: `translate3d(${Math.round(activeBounds.x)}px, ${Math.round(activeBounds.y)}px, 0) scale(1)`,
              transformOrigin: 'center center',
            },
          ],
          {
            duration: source === 'hover' ? 210 : 230,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'none',
          }
        );
        animRef.current = anim;
        return;
      }

      const delta = computeFlipDelta(prev, activeBounds);
      if (!delta) return;

      const anim = el.animate(
        [
          {
            transform: `translate3d(${Math.round(activeBounds.x + delta.dx)}px, ${Math.round(
              activeBounds.y + delta.dy
            )}px, 0) scale(${delta.sx}, ${delta.sy})`,
            transformOrigin: 'top left',
          },
          {
            transform: `translate3d(${Math.round(activeBounds.x)}px, ${Math.round(activeBounds.y)}px, 0) scale(1, 1)`,
            transformOrigin: 'top left',
          },
        ],
        {
          duration: source === 'hover' ? 220 : 190,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'none',
        }
      );
      animRef.current = anim;
    } catch {
      // Ignore if WAAPI is unavailable
    }
  }, [activeZone, activeBounds, isVisible, mounted, reducedMotion, source]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
    };
  }, []);

  const companions = useMemo(() => {
    if (!activeZone) return [];
    return COMPLEMENTARY_ZONES[activeZone].map((z) => ({
      zone: z,
      bounds: computeSnapBounds(z, workspaceWidth, workspaceHeight),
    }));
  }, [activeZone, workspaceWidth, workspaceHeight]);

  if (!mounted || !activeBounds || !activeZone) return null;

  const geom = computeGhostTransform(activeBounds, workspaceWidth, workspaceHeight);
  const layoutTitle =
    activeZone === 'left' || activeZone === 'right'
      ? 'Split Screen'
      : activeZone === 'left-60' || activeZone === 'right-40'
        ? '60 / 40 Priority Split'
        : activeZone === 'left-third' || activeZone === 'center-third' || activeZone === 'right-third'
          ? '3-Column Grid'
          : activeZone === 'maximize'
            ? 'Full Workspace'
            : 'Quarter Grid';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[45] overflow-hidden"
    >
      {/* Subtle complementary tiling guides for split-screen & quarter-screen layouts */}
      {companions.map((slot, idx) => {
        const slotGeom = computeGhostTransform(slot.bounds, workspaceWidth, workspaceHeight);
        return (
          <div
            key={slot.zone}
            style={{
              left: 0,
              top: 0,
              width: slotGeom.width,
              height: slotGeom.height,
              transform: slotGeom.transform,
              opacity: isVisible ? 1 : 0,
              transitionDelay: reducedMotion ? '0ms' : `${idx * 25}ms`,
            }}
            className="nos-ghost-companion absolute flex items-center justify-center rounded-[18px] transition-opacity duration-200"
          >
            <span className="text-[11px] font-medium tracking-tight text-[var(--nos-muted)]/75">
              {SNAP_ZONE_LABELS[slot.zone]}
            </span>
          </div>
        );
      })}

      {/* Primary Animated Ghost Drop Preview */}
      <div
        ref={ghostRef}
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
          transition: reducedMotion ? 'none' : 'opacity 160ms cubic-bezier(0.16, 1, 0.3, 1)',
          willChange: 'transform, opacity',
        }}
        className="nos-snap-ghost absolute flex items-center justify-center overflow-hidden rounded-[18px]"
      >
        {/* Soft diagonal sheen */}
        {!reducedMotion && isVisible && (
          <span aria-hidden="true" className="nos-ghost-sheen pointer-events-none absolute inset-0" />
        )}

        {/* Luminous edge anchor beam */}
        <EdgeAnchorBeams zone={activeZone} />

        {/* Corner framing brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 rounded-tl-[5px] border-l-2 border-t-2 border-[var(--nos-primary)]/75"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 rounded-tr-[5px] border-r-2 border-t-2 border-[var(--nos-primary)]/75"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 left-2.5 h-3.5 w-3.5 rounded-bl-[5px] border-b-2 border-l-2 border-[var(--nos-primary)]/75"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 right-2.5 h-3.5 w-3.5 rounded-br-[5px] border-b-2 border-r-2 border-[var(--nos-primary)]/75"
        />

        {/* Center Target Readout */}
        <div
          className={`relative z-10 flex items-center gap-3 rounded-2xl border border-[var(--nos-border-strong)] bg-[rgba(var(--nos-surface-strong-rgb),0.9)] px-4 py-2.5 text-[var(--nos-text)] shadow-2xl backdrop-blur-xl transition-transform duration-180 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isVisible ? 'scale-100' : 'scale-95'
          }`}
        >
          <ZoneGlyph zone={activeZone} />
          <div className="flex flex-col gap-0.5 whitespace-nowrap">
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-semibold tracking-tight">
                {SNAP_ZONE_LABELS[activeZone]}
              </span>
              <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                {SNAP_SHORTCUT_HINTS[activeZone]}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
              <span>{layoutTitle}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {geom.width} × {geom.height} px
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
