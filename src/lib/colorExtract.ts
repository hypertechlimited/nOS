import type { ThemeId } from '../types/os';
import { THEME_DEFAULT_SEEDS, isLightTheme } from './themes.ts';

export { THEME_DEFAULT_SEEDS };

export interface SeedPalette {
  seedHex: string;
  primary: string;
  accent: string;
  glowRgb: string;
  primaryFg: string;
  label?: string;
}

export const CURATED_SEED_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Cobalt', hex: '#6da8ff' },
  { label: 'Iris', hex: '#818cf8' },
  { label: 'Cyan', hex: '#22d3ee' },
  { label: 'Emerald', hex: '#34d399' },
  { label: 'Amber', hex: '#fbbf24' },
  { label: 'Coral', hex: '#fb7185' },
  { label: 'Tangerine', hex: '#fb923c' },
  { label: 'Orchid', hex: '#c084fc' },
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function normalizeHex(input: string | undefined, fallback = '#6da8ff'): string {
  if (!input || typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        break;
      case gn:
        h = ((bn - rn) / d + 2) / 6;
        break;
      default:
        h = ((rn - gn) / d + 4) / 6;
        break;
    }
  }
  return { h: h * 360, s, l };
}

export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 1);
  const ln = clamp(l, 0, 1);
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return { r: v, g: v, b: v };
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hueToRgb = (t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return {
    r: Math.round(hueToRgb(hn + 1 / 3) * 255),
    g: Math.round(hueToRgb(hn) * 255),
    b: Math.round(hueToRgb(hn - 1 / 3) * 255),
  };
}

function relativeLuminance(r: number, g: number, b: number): number {
  const srgb = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

/**
 * Generates an Android Material You-style harmonized palette from a single seed color.
 * Automatically balances lightness and foreground contrast for dark or light themes.
 */
export function buildSeedPalette(rawHex: string, isLightTheme = false, label?: string): SeedPalette {
  const seedHex = normalizeHex(rawHex);
  const { r, g, b } = hexToRgb(seedHex);
  const { h, s } = rgbToHsl(r, g, b);

  // Harmonized primary tuned for strong legibility in the active surface mode
  const primarySat = clamp(s < 0.22 ? 0.55 : s * 1.05, 0.42, 0.9);
  const primaryLight = isLightTheme ? 0.44 : 0.68;
  const pRgb = hslToRgb(h, primarySat, primaryLight);
  const primary = rgbToHex(pRgb.r, pRgb.g, pRgb.b);

  // Analogous accent (+36 degrees hue shift)
  const aRgb = hslToRgb(h + 36, clamp(primarySat * 0.92, 0.4, 0.88), isLightTheme ? 0.48 : 0.72);
  const accent = rgbToHex(aRgb.r, aRgb.g, aRgb.b);

  const lum = relativeLuminance(pRgb.r, pRgb.g, pRgb.b);
  const primaryFg = lum > 0.42 ? '#06101f' : '#f8fafc';

  return {
    seedHex,
    primary,
    accent,
    glowRgb: `${pRgb.r}, ${pRgb.g}, ${pRgb.b}`,
    primaryFg,
    label,
  };
}

/**
 * Pure pixel-bucket dominant vibrant color extractor from raw RGBA image data.
 * Safe to run in both browser and Node unit tests.
 */
export function extractDominantHexFromPixels(
  data: Uint8ClampedArray | number[],
  fallbackHex = '#6da8ff'
): string {
  const BUCKETS = 24; // 15-degree hue buckets
  const weights = new Float64Array(BUCKETS);
  const sumR = new Float64Array(BUCKETS);
  const sumG = new Float64Array(BUCKETS);
  const sumB = new Float64Array(BUCKETS);

  let fallbackWeight = 0;
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;

  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 180) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const { h, s, l } = rgbToHsl(r, g, b);

    // Track mid-tone average in case image is monochrome
    if (l > 0.14 && l < 0.88) {
      fallbackWeight += 1;
      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
    }

    // Ignore near-black, near-white, and desaturated noise pixels
    if (l < 0.12 || l > 0.9 || s < 0.16) continue;

    const bucket = Math.floor((h / 360) * BUCKETS) % BUCKETS;
    // Favor saturated, well-balanced mid-tones
    const lScore = 1 - Math.abs(l - 0.52) * 1.4;
    const w = Math.max(0.05, s * s * Math.max(0.2, lScore));
    weights[bucket] += w;
    sumR[bucket] += r * w;
    sumG[bucket] += g * w;
    sumB[bucket] += b * w;
  }

  let bestBucket = -1;
  let bestWeight = 0;
  for (let i = 0; i < BUCKETS; i += 1) {
    if (weights[i] > bestWeight) {
      bestWeight = weights[i];
      bestBucket = i;
    }
  }

  if (bestBucket >= 0 && bestWeight > 0) {
    return rgbToHex(
      sumR[bestBucket] / bestWeight,
      sumG[bestBucket] / bestWeight,
      sumB[bestBucket] / bestWeight
    );
  }
  if (fallbackWeight > 0) {
    return rgbToHex(fallbackR / fallbackWeight, fallbackG / fallbackWeight, fallbackB / fallbackWeight);
  }
  return normalizeHex(fallbackHex);
}

const seedCache = new Map<string, string>();

/**
 * Extracts a Material You-style seed hex directly from the active wallpaper URL.
 * Uses an offscreen 48x48 Canvas; falls back gracefully on CORS or vector wallpapers.
 */
export async function extractSeedFromWallpaper(
  wallpaper: string,
  theme: ThemeId = 'liquid'
): Promise<SeedPalette> {
  const isLight = isLightTheme(theme);
  const themeFallback = THEME_DEFAULT_SEEDS[theme] || '#6da8ff';

  if (!wallpaper || wallpaper === 'vector:orbital' || typeof document === 'undefined') {
    return buildSeedPalette(themeFallback, isLight, 'Orbital');
  }

  const cached = seedCache.get(wallpaper);
  if (cached) {
    return buildSeedPalette(cached, isLight, 'Wallpaper');
  }

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Wallpaper load failed'));
      img.src = wallpaper;
    });

    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return buildSeedPalette(themeFallback, isLight, 'Fallback');

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const seedHex = extractDominantHexFromPixels(data, themeFallback);
    seedCache.set(wallpaper, seedHex);
    return buildSeedPalette(seedHex, isLight, 'Wallpaper');
  } catch {
    return buildSeedPalette(themeFallback, isLight, 'Theme');
  }
}
