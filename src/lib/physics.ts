export type SpringPresetId = 'snappy' | 'expressive' | 'gentle' | 'elastic';

export interface SpringConfig {
  id: SpringPresetId;
  label: string;
  description: string;
  stiffness: number;
  damping: number;
  mass: number;
  cssCurve: string;
  durationMs: number;
}

export const SPRING_PRESETS: Record<SpringPresetId, SpringConfig> = {
  snappy: {
    id: 'snappy',
    label: 'Snappy',
    description: 'Crisp micro-interactions with minimal overshoot',
    stiffness: 420,
    damping: 32,
    mass: 1,
    cssCurve: 'cubic-bezier(0.16, 1, 0.3, 1)',
    durationMs: 150,
  },
  expressive: {
    id: 'expressive',
    label: 'Expressive',
    description: 'Tactile spring settle for switches, dials & panels',
    stiffness: 340,
    damping: 22,
    mass: 1,
    cssCurve: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    durationMs: 200,
  },
  gentle: {
    id: 'gentle',
    label: 'Calm',
    description: 'Soft, low-energy deceleration for steady focus',
    stiffness: 210,
    damping: 28,
    mass: 1.1,
    cssCurve: 'cubic-bezier(0.22, 1, 0.36, 1)',
    durationMs: 200,
  },
  elastic: {
    id: 'elastic',
    label: 'Bouncy',
    description: 'Playful overshoot on drag & release physics',
    stiffness: 380,
    damping: 16,
    mass: 0.9,
    cssCurve: 'cubic-bezier(0.34, 1.65, 0.64, 1)',
    durationMs: 200,
  },
};

export interface SpringState {
  value: number;
  velocity: number;
}

/**
 * Pure semi-implicit Euler spring integrator for 60–120fps physics motion.
 * Hardened against NaN/Infinity inputs and extreme background-tab dt spikes.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  preset: SpringPresetId = 'expressive',
  dtSec = 1 / 60
): SpringState {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safeVal = Number.isFinite(state.value) ? state.value : safeTarget;
  const safeVel = Number.isFinite(state.velocity) ? state.velocity : 0;
  const rawDt = Number.isFinite(dtSec) ? dtSec : 1 / 60;
  const clampedDt = Math.min(0.05, Math.max(0.001, rawDt));

  const cfg = SPRING_PRESETS[preset] || SPRING_PRESETS.expressive;
  const maxSubStep = 0.008;
  const steps = Math.max(1, Math.ceil(clampedDt / maxSubStep));
  const subDt = clampedDt / steps;

  let value = safeVal;
  let velocity = safeVel;
  for (let i = 0; i < steps; i += 1) {
    const displacement = value - safeTarget;
    const springForce = -cfg.stiffness * displacement;
    const dampingForce = -cfg.damping * velocity;
    const accel = (springForce + dampingForce) / cfg.mass;
    velocity += accel * subDt;
    value += velocity * subDt;
  }

  if (!Number.isFinite(value) || !Number.isFinite(velocity)) {
    return { value: safeTarget, velocity: 0 };
  }
  if (Math.abs(velocity) < 0.001 && Math.abs(safeTarget - value) < 0.001) {
    return { value: safeTarget, velocity: 0 };
  }
  return { value, velocity };
}

/**
 * Computes bounded pointer-reactive offset for expressive surfaces.
 */
export function computeMagneticOffset(
  pointerX: number,
  pointerY: number,
  rect: { left: number; top: number; width: number; height: number },
  maxShiftPx = 4
): { x: number; y: number } {
  if (
    !Number.isFinite(pointerX) ||
    !Number.isFinite(pointerY) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return { x: 0, y: 0 };
  }
  const nx = ((pointerX - rect.left) / rect.width) * 2 - 1;
  const ny = ((pointerY - rect.top) / rect.height) * 2 - 1;
  const bound = Math.max(0, maxShiftPx);
  const clamp = (v: number) => Math.max(-bound, Math.min(bound, v));
  return {
    x: Number(clamp(nx * bound).toFixed(2)),
    y: Number(clamp(ny * bound).toFixed(2)),
  };
}

/**
 * Parabolic wave magnification helper for the bottom Dock.
 * Computes compositor-only scale and vertical lift from cursor proximity.
 */
export function computeDockWaveTransform(
  itemCenterX: number,
  pointerX: number | null,
  options: { maxScale?: number; maxLiftPx?: number; radiusPx?: number } = {}
): { scale: number; liftY: number } {
  if (pointerX === null || !Number.isFinite(pointerX) || !Number.isFinite(itemCenterX)) {
    return { scale: 1, liftY: 0 };
  }
  const maxScale = options.maxScale ?? 1.24;
  const maxLiftPx = options.maxLiftPx ?? 7;
  const radiusPx = Math.max(1, options.radiusPx ?? 112);

  const dist = Math.abs(itemCenterX - pointerX);
  if (dist >= radiusPx) {
    return { scale: 1, liftY: 0 };
  }
  // Smooth cosine falloff yields natural harmonic bell curve
  const t = Math.cos((dist / radiusPx) * (Math.PI / 2));
  const influence = t * t;
  return {
    scale: Number((1 + (maxScale - 1) * influence).toFixed(3)),
    liftY: Number((-maxLiftPx * influence).toFixed(2)),
  };
}

/**
 * Maps a spring preset ID to runtime CSS custom properties.
 */
export function getPhysicsCssVars(presetId: SpringPresetId = 'expressive'): Record<string, string> {
  const cfg = SPRING_PRESETS[presetId] || SPRING_PRESETS.expressive;
  return {
    '--nos-ease': cfg.cssCurve,
    '--nos-spring-ms': `${cfg.durationMs}ms`,
  };
}
