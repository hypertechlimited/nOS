export type SpringPresetId =
  | 'snappy'
  | 'expressive'
  | 'gentle'
  | 'elastic'
  | 'fluid'
  | 'tactile'
  | 'velvet'
  | 'springy'
  | 'magnetic'
  | 'detent'
  | 'zen';

export type MotionExpression = 'subtle' | 'balanced' | 'expressive' | 'playful' | 'dramatic';

export type MotionEmotion = 'calm' | 'focused' | 'warm' | 'kinetic' | 'playful' | 'zen';

export interface ExpressionConfig {
  id: MotionExpression;
  label: string;
  description: string;
  hoverScale: number;
  pressScale: number;
  hoverLiftPx: number;
  speedScale: number;
  staggerMs: number;
}

export interface EmotionConfig {
  id: MotionEmotion;
  label: string;
  tagline: string;
  description: string;
  recommendedPreset: SpringPresetId;
  recommendedExpression: MotionExpression;
  stiffnessFactor: number;
  dampingFactor: number;
  glowIntensity: number;
  staggerBaseMs: number;
  tiltStrength: number;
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
    staggerMs: 18,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Natural tactile glide across surfaces',
    hoverScale: 1.015,
    pressScale: 0.975,
    hoverLiftPx: 1.5,
    speedScale: 1,
    staggerMs: 32,
  },
  expressive: {
    id: 'expressive',
    label: 'Expressive',
    description: 'Rich spring hover, press depth, and pop',
    hoverScale: 1.028,
    pressScale: 0.955,
    hoverLiftPx: 2.5,
    speedScale: 1.12,
    staggerMs: 44,
  },
  playful: {
    id: 'playful',
    label: 'Playful',
    description: 'Energetic bounce and vivid lift response',
    hoverScale: 1.04,
    pressScale: 0.94,
    hoverLiftPx: 3.5,
    speedScale: 1.25,
    staggerMs: 56,
  },
  dramatic: {
    id: 'dramatic',
    label: 'Dramatic',
    description: 'Cinematic spatial depth, crisp recoil, and pronounced cascade',
    hoverScale: 1.052,
    pressScale: 0.925,
    hoverLiftPx: 4.5,
    speedScale: 1.35,
    staggerMs: 68,
  },
};

export const MOTION_EMOTIONS: Record<MotionEmotion, EmotionConfig> = {
  focused: {
    id: 'focused',
    label: 'Focused',
    tagline: 'Clean & decisive',
    description: 'Low-distraction precision with crisp edges and steady rhythm',
    recommendedPreset: 'snappy',
    recommendedExpression: 'balanced',
    stiffnessFactor: 1.08,
    dampingFactor: 1.12,
    glowIntensity: 0.72,
    staggerBaseMs: 24,
    tiltStrength: 0.55,
  },
  calm: {
    id: 'calm',
    label: 'Calm',
    tagline: 'Breathable & serene',
    description: 'Soft deceleration and gentle ambient presence for long sessions',
    recommendedPreset: 'velvet',
    recommendedExpression: 'subtle',
    stiffnessFactor: 0.82,
    dampingFactor: 1.18,
    glowIntensity: 0.6,
    staggerBaseMs: 42,
    tiltStrength: 0.4,
  },
  warm: {
    id: 'warm',
    label: 'Warm',
    tagline: 'Human & organic',
    description: 'Supple editorial motion with inviting glow and smooth follow-through',
    recommendedPreset: 'fluid',
    recommendedExpression: 'expressive',
    stiffnessFactor: 0.94,
    dampingFactor: 0.98,
    glowIntensity: 1.05,
    staggerBaseMs: 38,
    tiltStrength: 0.85,
  },
  kinetic: {
    id: 'kinetic',
    label: 'Kinetic',
    tagline: 'Immediate & athletic',
    description: 'High-response torque, tight detents, and snappy cascade timing',
    recommendedPreset: 'detent',
    recommendedExpression: 'expressive',
    stiffnessFactor: 1.24,
    dampingFactor: 0.92,
    glowIntensity: 1.15,
    staggerBaseMs: 22,
    tiltStrength: 1.1,
  },
  playful: {
    id: 'playful',
    label: 'Playful',
    tagline: 'Lively & buoyant',
    description: 'Buoyant overshoot, vivid magnetic pull, and expressive bounce',
    recommendedPreset: 'elastic',
    recommendedExpression: 'playful',
    stiffnessFactor: 1.04,
    dampingFactor: 0.78,
    glowIntensity: 1.28,
    staggerBaseMs: 48,
    tiltStrength: 1.25,
  },
  zen: {
    id: 'zen',
    label: 'Zen',
    tagline: 'Weightless stillness',
    description: 'Zero-overshoot floating settle tuned for deep reading and code',
    recommendedPreset: 'zen',
    recommendedExpression: 'subtle',
    stiffnessFactor: 0.76,
    dampingFactor: 1.32,
    glowIntensity: 0.45,
    staggerBaseMs: 36,
    tiltStrength: 0.25,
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
  magnetic: {
    id: 'magnetic',
    label: 'Magnetic Pull',
    description: 'Pointer-attractive glide with poised settle',
    stiffness: 310,
    damping: 21,
    mass: 0.95,
    cssCurve: 'cubic-bezier(0.22, 1.32, 0.36, 1)',
    durationMs: 210,
  },
  detent: {
    id: 'detent',
    label: 'Precision Detent',
    description: 'High-torque lock-in for productivity toolbars',
    stiffness: 580,
    damping: 36,
    mass: 0.8,
    cssCurve: 'cubic-bezier(0.1, 0.98, 0.22, 1)',
    durationMs: 120,
  },
  zen: {
    id: 'zen',
    label: 'Zen Float',
    description: 'Critically damped weightless ease with zero bounce',
    stiffness: 185,
    damping: 30,
    mass: 1.15,
    cssCurve: 'cubic-bezier(0.28, 0.88, 0.32, 1)',
    durationMs: 290,
  },
};

export interface SpringState {
  value: number;
  velocity: number;
}

export interface Spring2DState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Pure semi-implicit Euler spring integrator for 60–120fps physics motion.
 * Hardened against NaN/Infinity inputs and extreme background-tab dt spikes.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  preset: SpringPresetId = 'expressive',
  dtSec = 1 / 60,
  emotion: MotionEmotion = 'focused'
): SpringState {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safeVal = Number.isFinite(state.value) ? state.value : safeTarget;
  const safeVel = Number.isFinite(state.velocity) ? state.velocity : 0;
  const rawDt = Number.isFinite(dtSec) ? dtSec : 1 / 60;
  const clampedDt = Math.min(0.05, Math.max(0.001, rawDt));

  const cfg = SPRING_PRESETS[preset] || SPRING_PRESETS.expressive;
  const emo = MOTION_EMOTIONS[emotion] || MOTION_EMOTIONS.focused;
  const effStiffness = cfg.stiffness * emo.stiffnessFactor;
  const effDamping = cfg.damping * emo.dampingFactor;

  const maxSubStep = 0.008;
  const steps = Math.max(1, Math.ceil(clampedDt / maxSubStep));
  const subDt = clampedDt / steps;

  let value = safeVal;
  let velocity = safeVel;
  for (let i = 0; i < steps; i += 1) {
    const displacement = value - safeTarget;
    const springForce = -effStiffness * displacement;
    const dampingForce = -effDamping * velocity;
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
 * Steps a coupled 2D spring state (useful for pointer orbits, ripples, and draggable surfaces).
 */
export function stepSpring2D(
  state: Spring2DState,
  targetX: number,
  targetY: number,
  preset: SpringPresetId = 'expressive',
  dtSec = 1 / 60,
  emotion: MotionEmotion = 'focused'
): Spring2DState {
  const sx = stepSpring({ value: state.x, velocity: state.vx }, targetX, preset, dtSec, emotion);
  const sy = stepSpring({ value: state.y, velocity: state.vy }, targetY, preset, dtSec, emotion);
  return { x: sx.value, y: sy.value, vx: sx.velocity, vy: sy.velocity };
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
  const t = Math.cos((dist / radiusPx) * (Math.PI / 2));
  const influence = t * t;
  return {
    scale: Number((1 + (maxScale - 1) * influence).toFixed(3)),
    liftY: Number((-maxLiftPx * influence).toFixed(2)),
  };
}

/**
 * Computes bounded stagger delay for list/grid entrance choreography.
 */
export function computeStaggerDelayMs(index: number, baseMs = 36, maxDelayMs = 360): number {
  if (!Number.isFinite(index) || index <= 0 || baseMs <= 0) return 0;
  return Math.min(maxDelayMs, Math.round(index * baseMs));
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

export interface MotionSystemOptions {
  presetId?: SpringPresetId;
  expression?: MotionExpression;
  emotion?: MotionEmotion;
  speed?: number;
  reducedMotion?: boolean;
}

/**
 * Full motion, emotion & expression CSS token resolver.
 */
export function computeMotionSystemVars(options: MotionSystemOptions = {}): Record<string, string> {
  const presetId = options.presetId || 'expressive';
  const expression = options.expression || 'expressive';
  const emotion = options.emotion || 'focused';
  const speed = options.speed ?? 1;
  const reduced = Boolean(options.reducedMotion);

  const cfg = SPRING_PRESETS[presetId] || SPRING_PRESETS.expressive;
  const expr = MOTION_EXPRESSIONS[expression] || MOTION_EXPRESSIONS.expressive;
  const emo = MOTION_EMOTIONS[emotion] || MOTION_EMOTIONS.focused;

  if (reduced) {
    return {
      '--nos-ease': 'linear',
      '--nos-spring-ms': '1ms',
      '--nos-stagger-ms': '0ms',
      '--nos-expr-hover-scale': '1',
      '--nos-expr-press-scale': '1',
      '--nos-expr-lift': '0px',
      '--nos-emotion-glow': '0',
      '--nos-emotion-tilt': '0',
    };
  }

  const clampedSpeed = Math.max(0.6, Math.min(1.6, Number.isFinite(speed) ? speed : 1));
  const combinedSpeed = clampedSpeed * (expr.speedScale * 0.25 + 0.75) * (0.85 + emo.stiffnessFactor * 0.15);
  const scaledMs = Math.round(cfg.durationMs / combinedSpeed);
  const staggerMs = Math.round(((expr.staggerMs + emo.staggerBaseMs) / 2) / clampedSpeed);

  return {
    '--nos-ease': cfg.cssCurve,
    '--nos-spring-ms': `${Math.max(80, Math.min(480, scaledMs))}ms`,
    '--nos-stagger-ms': `${Math.max(10, Math.min(90, staggerMs))}ms`,
    '--nos-expr-hover-scale': String(expr.hoverScale),
    '--nos-expr-press-scale': String(expr.pressScale),
    '--nos-expr-lift': `-${expr.hoverLiftPx}px`,
    '--nos-emotion-glow': emo.glowIntensity.toFixed(2),
    '--nos-emotion-tilt': emo.tiltStrength.toFixed(2),
  };
}

/**
 * Backward-compatible wrapper mapping preset + expression + speed + optional emotion.
 */
export function getExpressionCssVars(
  presetId: SpringPresetId = 'expressive',
  expression: MotionExpression = 'expressive',
  speed = 1,
  emotion: MotionEmotion = 'focused',
  reducedMotion = false
): Record<string, string> {
  return computeMotionSystemVars({ presetId, expression, emotion, speed, reducedMotion });
}
