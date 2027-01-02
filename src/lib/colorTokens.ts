import type { ThemeId } from '../types/os.ts';
import type { MotionEmotion } from './physics.ts';
import {
  buildSeedPalette,
  hexToRgb,
  normalizeHex,
  rgbToHex,
  rgbToHsl,
  hslToRgb,
} from './colorExtract.ts';
import { getThemeMeta, THEME_IDS } from './themes.ts';

export type TonalStop = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;
export type TonalRamp = Record<TonalStop, string>;

export interface SystemColorTokens {
  isLight: boolean;
  seedHex: string;
  primary: string;
  primaryHover: string;
  primarySoft: string;
  primaryFg: string;
  accent: string;
  accentSoft: string;
  accentFg: string;
  tertiary: string;
  tertiaryFg: string;
  glowRgb: string;
  focusRing: string;
  surfaces: {
    s0: string;
    s1: string;
    s2: string;
    s3: string;
    s4: string;
  };
  semantic: {
    success: string;
    successText: string;
    successSoft: string;
    warning: string;
    warningText: string;
    warningSoft: string;
    danger: string;
    dangerText: string;
    dangerSoft: string;
    info: string;
    infoText: string;
    infoSoft: string;
  };
  roles: {
    onSurface: string;
    onSurfaceMuted: string;
    primaryContainer: string;
    onPrimaryContainer: string;
    secondaryContainer: string;
    onSecondaryContainer: string;
    outline: string;
    outlineVariant: string;
    inverseSurface: string;
    inverseOnSurface: string;
  };
  ramps: {
    primary: TonalRamp;
    accent: TonalRamp;
  };
  wcag: {
    primaryFgOnPrimary: number;
    accentFgOnAccent: number;
    primaryOnSurface: number;
    textOnSurface: number;
    mutedOnSurface: number;
    onPrimaryContainer: number;
    inverseOnInverse: number;
  };
  cssVars: Record<string, string>;
}

export interface ThemeContrastAuditEntry {
  theme: ThemeId;
  isLight: boolean;
  textOnSurface: number;
  mutedOnSurface: number;
  primaryFgOnPrimary: number;
  onPrimaryContainer: number;
  inverseOnInverse: number;
  passAllAA: boolean;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

/**
 * WCAG 2.1 contrast ratio between two hex colors (1.0 .. 21.0).
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Picks the highest-contrast accessible foreground from candidates against bgHex.
 */
export function pickAccessibleForeground(
  bgHex: string,
  candidates: string[] = ['#06101f', '#f8fafc', '#020617', '#ffffff']
): { hex: string; ratio: number } {
  let best = candidates[0] || '#f8fafc';
  let bestRatio = contrastRatio(bgHex, best);
  for (let i = 1; i < candidates.length; i += 1) {
    const r = contrastRatio(bgHex, candidates[i]);
    if (r > bestRatio) {
      bestRatio = r;
      best = candidates[i];
    }
  }
  return { hex: best, ratio: bestRatio };
}

/**
 * Linear RGB mix between hexA (weight=0) and hexB (weight=1).
 */
export function mixHex(hexA: string, hexB: string, weight = 0.5): string {
  const w = clamp(weight, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r + (b.r - a.r) * w,
    a.g + (b.g - a.g) * w,
    a.b + (b.b - a.b) * w
  );
}

/**
 * Generates an 11-stop Material/Tailwind-compatible tonal scale (50..950) preserving hue.
 */
export function generateTonalScale(baseHex: string): TonalRamp {
  const clean = normalizeHex(baseHex);
  const { r, g, b } = hexToRgb(clean);
  const { h, s } = rgbToHsl(r, g, b);
  const stops: Array<[TonalStop, number, number]> = [
    [50, 0.96, 0.72],
    [100, 0.91, 0.82],
    [200, 0.83, 0.88],
    [300, 0.73, 0.94],
    [400, 0.62, 0.98],
    [500, 0.51, 1.0],
    [600, 0.42, 0.96],
    [700, 0.34, 0.9],
    [800, 0.26, 0.84],
    [900, 0.18, 0.76],
    [950, 0.11, 0.68],
  ];
  const ramp = {} as TonalRamp;
  for (const [stop, lightness, satScale] of stops) {
    const rgb = hslToRgb(h, clamp(s * satScale, 0.08, 0.96), lightness);
    ramp[stop] = rgbToHex(rgb.r, rgb.g, rgb.b);
  }
  return ramp;
}

/**
 * Nudges color lightness toward accessible contrast (>= targetRatio) against a surface if needed.
 */
function ensureAccessibleColor(colorHex: string, againstHex: string, isLightSurface: boolean, minRatio = 4.5): string {
  let current = normalizeHex(colorHex);
  if (contrastRatio(current, againstHex) >= minRatio) return current;
  const { r, g, b } = hexToRgb(current);
  const { h, s, l } = rgbToHsl(r, g, b);
  let nextL = l;
  for (let step = 0; step < 18; step += 1) {
    nextL = isLightSurface ? clamp(nextL - 0.035, 0.16, 0.85) : clamp(nextL + 0.035, 0.22, 0.88);
    const rgb = hslToRgb(h, s, nextL);
    current = rgbToHex(rgb.r, rgb.g, rgb.b);
    if (contrastRatio(current, againstHex) >= minRatio) break;
  }
  return current;
}

const EMOTION_GLOW_ALPHA_BIAS: Record<MotionEmotion, number> = {
  focused: 0.9,
  calm: 0.75,
  warm: 1.05,
  kinetic: 1.15,
  playful: 1.25,
  zen: 0.6,
};

export interface BuildTokensOptions {
  theme: ThemeId;
  seedHex?: string;
  highContrast?: boolean;
  emotion?: MotionEmotion;
}

/**
 * Unified Design System Token Engine.
 * Produces tonal ramps, surface elevations (0..4), semantic states, and WCAG-verified foregrounds.
 */
export function buildSystemColorTokens(options: BuildTokensOptions): SystemColorTokens {
  const meta = getThemeMeta(options.theme);
  const isLight = meta.isLight;
  const highContrast = Boolean(options.highContrast);
  const emotion = options.emotion || 'focused';

  const baseSeed = normalizeHex(options.seedHex || meta.primaryHex);
  const seedPalette = options.seedHex
    ? buildSeedPalette(baseSeed, isLight)
    : {
        seedHex: meta.primaryHex,
        primary: meta.primaryHex,
        accent: meta.accentHex,
        glowRgb: meta.glowRgb,
        primaryFg: pickAccessibleForeground(meta.primaryHex).hex,
      };

  const s0 = normalizeHex(meta.bgHex);
  const s1 = normalizeHex(meta.surfaceHex);
  const s2 = isLight ? mixHex(s1, '#ffffff', 0.55) : mixHex(s1, '#ffffff', 0.045);
  const s3 = isLight ? mixHex(s1, s0, 0.35) : mixHex(s1, '#ffffff', 0.08);
  const s4 = isLight ? mixHex(s0, '#cbd5e1', 0.32) : mixHex(s1, '#ffffff', 0.13);

  const primary = highContrast
    ? ensureAccessibleColor(seedPalette.primary, s1, isLight, 5.2)
    : ensureAccessibleColor(seedPalette.primary, s1, isLight, 3.4);

  const primaryFgPick = pickAccessibleForeground(primary);
  const primaryHover = isLight ? mixHex(primary, '#000000', 0.12) : mixHex(primary, '#ffffff', 0.14);
  const pRgb = hexToRgb(primary);
  const primarySoft = `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, ${isLight ? 0.12 : 0.16})`;

  const accent = highContrast
    ? ensureAccessibleColor(seedPalette.accent, s1, isLight, 4.8)
    : normalizeHex(seedPalette.accent);
  const accentFgPick = pickAccessibleForeground(accent);
  const aRgb = hexToRgb(accent);
  const accentSoft = `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, ${isLight ? 0.12 : 0.16})`;

  // Analogous-complementary tertiary shifted -48 degrees from primary hue
  const pHsl = rgbToHsl(pRgb.r, pRgb.g, pRgb.b);
  const tRgb = hslToRgb(pHsl.h - 48, clamp(pHsl.s * 0.88, 0.38, 0.86), isLight ? 0.42 : 0.68);
  const tertiary = rgbToHex(tRgb.r, tRgb.g, tRgb.b);
  const tertiaryFg = pickAccessibleForeground(tertiary).hex;

  const semantic = isLight
    ? {
        success: highContrast ? '#046c4e' : '#0e8a62',
        successText: highContrast ? '#03543f' : '#0b6e4e',
        successSoft: 'rgba(14, 138, 98, 0.12)',
        warning: highContrast ? '#92400e' : '#b66c0a',
        warningText: highContrast ? '#78350f' : '#925506',
        warningSoft: 'rgba(182, 108, 10, 0.13)',
        danger: highContrast ? '#b91c1c' : '#c43f3f',
        dangerText: highContrast ? '#991b1b' : '#a93232',
        dangerSoft: 'rgba(196, 63, 63, 0.12)',
        info: highContrast ? '#1d4ed8' : '#2563eb',
        infoText: highContrast ? '#1e40af' : '#1d4ed8',
        infoSoft: 'rgba(37, 99, 235, 0.12)',
      }
    : {
        success: highContrast ? '#34d399' : '#4ec79d',
        successText: highContrast ? '#a7f3d0' : '#6ad3ae',
        successSoft: 'rgba(78, 199, 157, 0.15)',
        warning: highContrast ? '#fbbf24' : '#e5b869',
        warningText: highContrast ? '#fde68a' : '#ecc97f',
        warningSoft: 'rgba(229, 184, 105, 0.15)',
        danger: highContrast ? '#f87171' : '#eb8484',
        dangerText: highContrast ? '#fecaca' : '#f09c9c',
        dangerSoft: 'rgba(235, 132, 132, 0.15)',
        info: highContrast ? '#60a5fa' : '#6da8ff',
        infoText: highContrast ? '#bfdbfe' : '#93c5fd',
        infoSoft: 'rgba(109, 168, 255, 0.16)',
      };

  const glowRgb = `${pRgb.r}, ${pRgb.g}, ${pRgb.b}`;
  const focusAlpha = highContrast ? 0.65 : 0.42;
  const focusRing = `rgba(${glowRgb}, ${focusAlpha})`;
  const glowBias = EMOTION_GLOW_ALPHA_BIAS[emotion] ?? 1;

  const primaryRamp = generateTonalScale(primary);
  const accentRamp = generateTonalScale(accent);

  // Full semantic color roles enforcing WCAG AA contrast across container, muted, and inverse pairs
  const onSurface = ensureAccessibleColor(meta.textHex, s1, isLight, highContrast ? 9.0 : 7.0);
  const rawMuted = isLight ? mixHex(onSurface, s1, 0.34) : mixHex(onSurface, s1, 0.30);
  const onSurfaceMuted = ensureAccessibleColor(rawMuted, s2, isLight, highContrast ? 5.5 : 4.5);

  const primaryContainer = isLight
    ? mixHex(primary, '#ffffff', 0.84)
    : mixHex(primary, s0, 0.72);
  const onPrimaryContainer = ensureAccessibleColor(
    isLight ? primaryRamp[800] : primaryRamp[100],
    primaryContainer,
    isLight,
    highContrast ? 6.5 : 4.8
  );

  const secondaryContainer = isLight
    ? mixHex(accent, '#ffffff', 0.85)
    : mixHex(accent, s0, 0.74);
  const onSecondaryContainer = ensureAccessibleColor(
    isLight ? accentRamp[800] : accentRamp[100],
    secondaryContainer,
    isLight,
    highContrast ? 6.5 : 4.8
  );

  const outline = isLight ? mixHex(s1, '#0f172a', 0.32) : mixHex(s1, '#f8fafc', 0.28);
  const outlineVariant = isLight ? mixHex(s1, '#0f172a', 0.14) : mixHex(s1, '#f8fafc', 0.14);

  const inverseSurface = isLight ? '#141a26' : '#f1f5f9';
  const inverseOnSurface = pickAccessibleForeground(inverseSurface, ['#0b1220', '#f8fafc']).hex;

  const roles = {
    onSurface,
    onSurfaceMuted,
    primaryContainer,
    onPrimaryContainer,
    secondaryContainer,
    onSecondaryContainer,
    outline,
    outlineVariant,
    inverseSurface,
    inverseOnSurface,
  };

  const cssVars: Record<string, string> = {
    '--nos-primary': primary,
    '--nos-primary-hover': primaryHover,
    '--nos-primary-soft': primarySoft,
    '--nos-primary-fg': primaryFgPick.hex,
    '--nos-accent': accent,
    '--nos-accent-soft': accentSoft,
    '--nos-accent-fg': accentFgPick.hex,
    '--nos-tertiary': tertiary,
    '--nos-tertiary-fg': tertiaryFg,
    '--nos-glow-rgb': glowRgb,
    '--nos-focus-ring': focusRing,
    '--nos-surface-0': s0,
    '--nos-surface-1': s1,
    '--nos-surface-2': s2,
    '--nos-surface-3': s3,
    '--nos-surface-4': s4,
    '--nos-on-surface': roles.onSurface,
    '--nos-on-surface-muted': roles.onSurfaceMuted,
    '--nos-primary-container': roles.primaryContainer,
    '--nos-on-primary-container': roles.onPrimaryContainer,
    '--nos-secondary-container': roles.secondaryContainer,
    '--nos-on-secondary-container': roles.onSecondaryContainer,
    '--nos-outline': roles.outline,
    '--nos-outline-variant': roles.outlineVariant,
    '--nos-inverse-surface': roles.inverseSurface,
    '--nos-inverse-on-surface': roles.inverseOnSurface,
    '--nos-success': semantic.success,
    '--nos-text-success': semantic.successText,
    '--nos-success-soft': semantic.successSoft,
    '--nos-warning': semantic.warning,
    '--nos-text-warning': semantic.warningText,
    '--nos-warning-soft': semantic.warningSoft,
    '--nos-danger': semantic.danger,
    '--nos-text-danger': semantic.dangerText,
    '--nos-danger-soft': semantic.dangerSoft,
    '--nos-info': semantic.info,
    '--nos-text-info': semantic.infoText,
    '--nos-info-soft': semantic.infoSoft,
    '--nos-emotion-glow-scale': glowBias.toFixed(2),
  };

  if (!isLight) {
    cssVars['--nos-fill'] = highContrast ? 'rgba(255, 255, 255, 0.15)' : 'rgba(226, 235, 248, 0.095)';
    cssVars['--nos-fill-hover'] = highContrast ? 'rgba(255, 255, 255, 0.23)' : 'rgba(226, 235, 248, 0.145)';
    cssVars['--nos-fill-active'] = highContrast ? 'rgba(255, 255, 255, 0.30)' : 'rgba(226, 235, 248, 0.195)';
    cssVars['--nos-input-bg'] = highContrast ? 'rgba(255, 255, 255, 0.14)' : 'rgba(226, 235, 248, 0.105)';
    cssVars['--nos-card-bg'] = highContrast
      ? `color-mix(in srgb, ${s2} 97%, transparent)`
      : `color-mix(in srgb, ${s2} 92%, transparent)`;
    cssVars['--nos-card-elevated'] = highContrast
      ? `color-mix(in srgb, ${s3} 98%, transparent)`
      : `color-mix(in srgb, ${s3} 94%, transparent)`;
    cssVars['--nos-card-hover-bg'] = `color-mix(in srgb, ${s3} 97%, rgba(${glowRgb}, 0.12))`;
    cssVars['--nos-surface-soft'] = `color-mix(in srgb, ${s1} 90%, transparent)`;
  } else {
    cssVars['--nos-fill'] = highContrast ? 'rgba(15, 23, 42, 0.12)' : 'rgba(31, 42, 60, 0.075)';
    cssVars['--nos-fill-hover'] = highContrast ? 'rgba(15, 23, 42, 0.18)' : 'rgba(31, 42, 60, 0.12)';
    cssVars['--nos-fill-active'] = highContrast ? 'rgba(15, 23, 42, 0.24)' : 'rgba(31, 42, 60, 0.165)';
    cssVars['--nos-input-bg'] = highContrast ? 'rgba(15, 23, 42, 0.11)' : 'rgba(31, 42, 60, 0.065)';
    cssVars['--nos-card-bg'] = `color-mix(in srgb, ${s2} 94%, #ffffff)`;
    cssVars['--nos-card-elevated'] = `color-mix(in srgb, ${s2} 97%, #ffffff)`;
    cssVars['--nos-card-hover-bg'] = '#ffffff';
    cssVars['--nos-surface-soft'] = `color-mix(in srgb, ${s1} 92%, #ffffff)`;
  }

  return {
    isLight,
    seedHex: baseSeed,
    primary,
    primaryHover,
    primarySoft,
    primaryFg: primaryFgPick.hex,
    accent,
    accentSoft,
    accentFg: accentFgPick.hex,
    tertiary,
    tertiaryFg,
    glowRgb,
    focusRing,
    surfaces: { s0, s1, s2, s3, s4 },
    semantic,
    roles,
    ramps: {
      primary: primaryRamp,
      accent: accentRamp,
    },
    wcag: {
      primaryFgOnPrimary: primaryFgPick.ratio,
      accentFgOnAccent: accentFgPick.ratio,
      primaryOnSurface: contrastRatio(primary, s1),
      textOnSurface: contrastRatio(onSurface, s1),
      mutedOnSurface: contrastRatio(onSurfaceMuted, s2),
      onPrimaryContainer: contrastRatio(onPrimaryContainer, primaryContainer),
      inverseOnInverse: contrastRatio(inverseOnSurface, inverseSurface),
    },
    cssVars,
  };
}

/**
 * Runs a programmatic WCAG 2.1 contrast sweep across all registered nOS themes.
 */
export function auditAllThemeTokens(highContrast = false): ThemeContrastAuditEntry[] {
  return THEME_IDS.map((theme) => {
    const t = buildSystemColorTokens({ theme, highContrast });
    const passAllAA =
      t.wcag.textOnSurface >= 4.5 &&
      t.wcag.mutedOnSurface >= 4.5 &&
      t.wcag.primaryFgOnPrimary >= 4.5 &&
      t.wcag.onPrimaryContainer >= 4.5 &&
      t.wcag.inverseOnInverse >= 7.0;
    return {
      theme,
      isLight: t.isLight,
      textOnSurface: t.wcag.textOnSurface,
      mutedOnSurface: t.wcag.mutedOnSurface,
      primaryFgOnPrimary: t.wcag.primaryFgOnPrimary,
      onPrimaryContainer: t.wcag.onPrimaryContainer,
      inverseOnInverse: t.wcag.inverseOnInverse,
      passAllAA,
    };
  });
}
