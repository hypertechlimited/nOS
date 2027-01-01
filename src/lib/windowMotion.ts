import type { WindowBounds } from '../types/os.ts';

export interface FlipTransformDelta {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  transform: string;
}

/**
 * Pure FLIP (First-Last-Invert-Play) delta calculator mapping a window's previous
 * bounds onto its next bounds using compositor-only `translate3d` and `scale`.
 * Returns null if the change is negligible or input dimensions are invalid.
 */
export function computeFlipDelta(
  prev: WindowBounds | null | undefined,
  next: WindowBounds | null | undefined,
  options: { minDeltaPx?: number; minScaleDelta?: number } = {}
): FlipTransformDelta | null {
  if (!prev || !next) return null;
  if (
    !Number.isFinite(prev.x) ||
    !Number.isFinite(prev.y) ||
    !Number.isFinite(prev.width) ||
    !Number.isFinite(prev.height) ||
    !Number.isFinite(next.x) ||
    !Number.isFinite(next.y) ||
    !Number.isFinite(next.width) ||
    !Number.isFinite(next.height) ||
    prev.width <= 0 ||
    prev.height <= 0 ||
    next.width <= 0 ||
    next.height <= 0
  ) {
    return null;
  }

  const minDeltaPx = options.minDeltaPx ?? 1;
  const minScaleDelta = options.minScaleDelta ?? 0.005;

  const dx = Number((prev.x - next.x).toFixed(2));
  const dy = Number((prev.y - next.y).toFixed(2));
  const sx = Number((prev.width / next.width).toFixed(4));
  const sy = Number((prev.height / next.height).toFixed(4));

  const negligiblePos = Math.abs(dx) < minDeltaPx && Math.abs(dy) < minDeltaPx;
  const negligibleScale = Math.abs(sx - 1) < minScaleDelta && Math.abs(sy - 1) < minScaleDelta;
  if (negligiblePos && negligibleScale) {
    return null;
  }

  return {
    dx,
    dy,
    sx,
    sy,
    transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
  };
}

/**
 * Computes the compositor-only CSS transform placing a snap ghost overlay inside
 * the workspace relative to its natural 100%x100% origin using `scale` + `translate3d`.
 */
export function computeGhostTransform(
  bounds: WindowBounds,
  workspaceW: number,
  workspaceH: number
): { transform: string; width: number; height: number } {
  const safeW = Math.max(1, workspaceW);
  const safeH = Math.max(1, workspaceH);
  const x = Number.isFinite(bounds.x) ? bounds.x : 0;
  const y = Number.isFinite(bounds.y) ? bounds.y : 0;
  const w = Math.max(1, Number.isFinite(bounds.width) ? bounds.width : safeW);
  const h = Math.max(1, Number.isFinite(bounds.height) ? bounds.height : safeH);
  return {
    transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`,
    width: Math.round(w),
    height: Math.round(h),
  };
}

/**
 * Resolves a human-friendly animation duration in milliseconds matching the active
 * motion preset while capping layout morphs so snapping always feels crisp.
 */
export function resolveLayoutMorphMs(baseSpringMs: number, reducedMotion = false): number {
  if (reducedMotion || !Number.isFinite(baseSpringMs)) return 0;
  return Math.max(180, Math.min(340, Math.round(baseSpringMs * 1.15)));
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Computes the compositor-only CSS transform that morphs a window toward/from a
 * target Dock button (genie-like minimize/restore target vector).
 */
export function computeDockMinimizeTransform(
  windowRect: RectLike | null | undefined,
  dockRect: RectLike | null | undefined,
  options: { targetScale?: number } = {}
): { dx: number; dy: number; sx: number; sy: number; transform: string } {
  const fallbackScale = Math.max(0.04, Math.min(0.4, options.targetScale ?? 0.08));
  if (
    !windowRect ||
    !dockRect ||
    windowRect.width <= 0 ||
    windowRect.height <= 0 ||
    !Number.isFinite(windowRect.left) ||
    !Number.isFinite(windowRect.top) ||
    !Number.isFinite(dockRect.left) ||
    !Number.isFinite(dockRect.top)
  ) {
    return {
      dx: 0,
      dy: 220,
      sx: 0.72,
      sy: 0.56,
      transform: 'translate3d(0px, 220px, 0) scale(0.72, 0.56)',
    };
  }

  const winCx = windowRect.left + windowRect.width / 2;
  const winCy = windowRect.top + windowRect.height / 2;
  const dockCx = dockRect.left + dockRect.width / 2;
  const dockCy = dockRect.top + dockRect.height / 2;

  const dx = Number((dockCx - winCx).toFixed(2));
  const dy = Number((dockCy - winCy).toFixed(2));
  const sx = Number(
    Math.max(0.05, Math.min(0.28, (Math.max(36, dockRect.width) / windowRect.width) * 1.15 || fallbackScale)).toFixed(4)
  );
  const sy = Number(
    Math.max(0.05, Math.min(0.24, (Math.max(36, dockRect.height) / windowRect.height) * 1.05 || fallbackScale)).toFixed(4)
  );

  return {
    dx,
    dy,
    sx,
    sy,
    transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
  };
}

