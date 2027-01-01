export type SpringPresetId =
  | 'snappy'
  | 'expressive'
  | 'gentle'
  | 'elastic'
  | 'fluid'
  | 'tactile'
  | 'velvet'
  | 'springy';

export type MotionExpression = 'subtle' | 'balanced' | 'expressive' | 'playful';

export interface ExpressionConfig {
  id: MotionExpression;
  label: string;
  description: string;
  hoverScale: number;
  pressScale: number;
  hoverLiftPx: number;
  speedScale: number;
}

export const MOTION_EXPRESSIONS: Record<MotionExpression, ExpressionConfig> = {
  subtle: {
    id: 'subtle',
    label: 'Subtle',
    description: 'Minimal lift and restrained feedback',
    hoverScale: 1.005,
    pressScale: 0.99,
    hoverLiftPx: 0.5,
    speedScale: 0.85,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Natural tactile glide across surfaces',
    hoverScale: 1.015,
    pressScale: 0.975,
    hoverLiftPx: 1.5,
    speedScale: 1,
  },
  expressive: {
    id: 'expressive',
    label: 'Expressive',
    description: 'Rich spring hover, press depth, and pop',
    hoverScale: 1.028,
    pressScale: 0.955,
    hoverLiftPx: 2.5,
    speedScale: 1.12,
  },
  playful: {
    id: 'playful',
    label: 'Playful',
    description: 'Energetic bounce and vivid lift response',
    hoverScale: 1.04,
    pressScale: 0.94,
    hoverLiftPx: 3.5,
    speedScale: 1.25,
  },
};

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
    durationMs: 220,
  },
  gentle: {
    id: 'gentle',
    label: 'Calm',
    description: 'Soft, low-energy deceleration for steady focus',
    stiffness: 210,
    damping: 28,
    mass: 1.1,
    cssCurve: 'cubic-bezier(0.22, 1, 0.36, 1)',
    durationMs: 240,
  },
  elastic: {
    id: 'elastic',
    label: 'Bouncy',
    description: 'Playful overshoot on drag & release physics',
    stiffness: 380,
    damping: 16,
    mass: 0.9,
    cssCurve: 'cubic-bezier(0.34, 1.65, 0.64, 1)',
    durationMs: 260,
  },
  fluid: {
    id: 'fluid',
    label: 'Liquid Fluid',
    description: 'Silky momentum glide inspired by glass ripples',
    stiffness: 260,
    damping: 24,
    mass: 1.05,
    cssCurve: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
    durationMs: 260,
  },
  tactile: {
    id: 'tactile',
    label: 'Tactile Click',
    description: 'Firm mechanical detent with zero wobble',
    stiffness: 520,
    damping: 38,
    mass: 0.85,
    cssCurve: 'cubic-bezier(0.12, 0.95, 0.24, 1)',
    durationMs: 135,
  },
  velvet: {
    id: 'velvet',
    label: 'Velvet Smooth',
    description: 'Unhurried, cinematic window & panel settle',
    stiffness: 170,
    damping: 26,
    mass: 1.2,
    cssCurve: 'cubic-bezier(0.25, 0.85, 0.25, 1)',
    durationMs: 320,
  },
  springy: {
    id: 'springy',
    label: 'Hyper Spring',
    description: 'Energetic recoil with expressive snap-back',
    stiffness: 460,
    damping: 15,
    mass: 0.88,
    cssCurve: 'cubic-bezier(0.32, 1.78, 0.58, 1)',
    durationMs: 280,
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

/**
 * Maps physics preset + expression level + speed multiplier to runtime CSS variables.
 */
export function getExpressionCssVars(
  presetId: SpringPresetId = 'expressive',
  expression: MotionExpression = 'expressive',
  speed = 1
): Record<string, string> {
  const cfg = SPRING_PRESETS[presetId] || SPRING_PRESETS.expressive;
  const expr = MOTION_EXPRESSIONS[expression] || MOTION_EXPRESSIONS.expressive;
  const clampedSpeed = Math.max(0.6, Math.min(1.6, Number.isFinite(speed) ? speed : 1));
  const scaledMs = Math.round(cfg.durationMs / (clampedSpeed * (expr.speedScale * 0.25 + 0.75)));
  return {
    '--nos-ease': cfg.cssCurve,
    '--nos-spring-ms': `${Math.max(85, Math.min(480, scaledMs))}ms`,
    '--nos-expr-hover-scale': String(expr.hoverScale),
    '--nos-expr-press-scale': String(expr.pressScale),
    '--nos-expr-lift': `-${expr.hoverLiftPx}px`,
  };
}

