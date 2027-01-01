import type { ThemeId } from '../types/os.ts';

export type ThemeGroup = 'editorial' | 'atmospheric' | 'daylight';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  shortName: string;
  description: string;
  group: ThemeGroup;
  isLight: boolean;
  /** Counterpart theme used by quick Light/Dark toggles so editorial pairs stay harmonious. */
  pairId: ThemeId;
  bgHex: string;
  surfaceHex: string;
  primaryHex: string;
  accentHex: string;
  textHex: string;
  glowRgb: string;
  borderHex: string;
  /** Optional editorial display font stack for titles & prose warmth. */
  displayFont?: string;
}

export const THEME_REGISTRY: ThemeMeta[] = [
  {
    id: 'liquid',
    name: 'Liquid AI',
    shortName: 'Liquid',
    description: 'Translucent cobalt slate glass with fluid ambient refraction',
    group: 'atmospheric',
    isLight: false,
    pairId: 'paper',
    bgHex: '#0f1522',
    surfaceHex: '#161e2e',
    primaryHex: '#6ea4f7',
    accentHex: '#8896f2',
    textHex: '#e6ecf5',
    glowRgb: '118, 174, 255',
    borderHex: 'rgba(214, 226, 245, 0.09)',
  },
  {
    id: 'atelier',
    name: 'Claude Atelier',
    shortName: 'Atelier',
    description: 'Warm obsidian charcoal, linen ink, and calm terracotta accents',
    group: 'editorial',
    isLight: false,
    pairId: 'parchment',
    bgHex: '#171512',
    surfaceHex: '#22201c',
    primaryHex: '#d97757',
    accentHex: '#c8a97e',
    textHex: '#f4efe6',
    glowRgb: '217, 119, 87',
    borderHex: 'rgba(244, 239, 230, 0.13)',
  },
  {
    id: 'parchment',
    name: 'Claude Parchment',
    shortName: 'Parchment',
    description: 'Warm ivory paper surface with deep charcoal ink and sienna warmth',
    group: 'editorial',
    isLight: true,
    pairId: 'atelier',
    bgHex: '#f3efe7',
    surfaceHex: '#fbf9f5',
    primaryHex: '#bc6445',
    accentHex: '#8b7052',
    textHex: '#282420',
    glowRgb: '188, 100, 69',
    borderHex: 'rgba(40, 36, 32, 0.09)',
  },
  {
    id: 'aurora',
    name: 'Aurora Glass',
    shortName: 'Aurora',
    description: 'Deep marine obsidian with luminous teal and periwinkle prism sheen',
    group: 'atmospheric',
    isLight: false,
    pairId: 'paper',
    bgHex: '#050f14',
    surfaceHex: '#0c2029',
    primaryHex: '#2dd4bf',
    accentHex: '#818cf8',
    textHex: '#ecfeff',
    glowRgb: '45, 212, 191',
    borderHex: 'rgba(204, 251, 241, 0.14)',
  },
  {
    id: 'graphite',
    name: 'Studio Graphite',
    shortName: 'Graphite',
    description: 'Neutral anodized titanium canvas built for distraction-free focus',
    group: 'atmospheric',
    isLight: false,
    pairId: 'paper',
    bgHex: '#111214',
    surfaceHex: '#1b1d21',
    primaryHex: '#c4cdd8',
    accentHex: '#8b99ac',
    textHex: '#f1f3f5',
    glowRgb: '196, 205, 216',
    borderHex: 'rgba(255, 255, 255, 0.13)',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    shortName: 'Midnight',
    description: 'Deep indigo-obsidian surfaces tuned for late-night sessions',
    group: 'atmospheric',
    isLight: false,
    pairId: 'paper',
    bgHex: '#05070e',
    surfaceHex: '#0e121e',
    primaryHex: '#818cf8',
    accentHex: '#a78bfa',
    textHex: '#edf2ff',
    glowRgb: '129, 140, 248',
    borderHex: 'rgba(255, 255, 255, 0.12)',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    shortName: 'Ocean',
    description: 'Crisp pelagic teal glass with balanced emerald highlights',
    group: 'atmospheric',
    isLight: false,
    pairId: 'paper',
    bgHex: '#041016',
    surfaceHex: '#081c26',
    primaryHex: '#22d3ee',
    accentHex: '#34d399',
    textHex: '#e6f9fc',
    glowRgb: '34, 211, 238',
    borderHex: 'rgba(255, 255, 255, 0.12)',
  },
  {
    id: 'sunset',
    name: 'Sunset',
    shortName: 'Sunset',
    description: 'Warm dusk plum canvas layered with amber and rose reflections',
    group: 'atmospheric',
    isLight: false,
    pairId: 'parchment',
    bgHex: '#140a10',
    surfaceHex: '#22111a',
    primaryHex: '#fb923c',
    accentHex: '#f472b6',
    textHex: '#fdf2f5',
    glowRgb: '251, 146, 60',
    borderHex: 'rgba(255, 255, 255, 0.12)',
  },
  {
    id: 'paper',
    name: 'Paper',
    shortName: 'Paper',
    description: 'Clean daylight workspace with cool slate ink and airy elevation',
    group: 'daylight',
    isLight: true,
    pairId: 'liquid',
    bgHex: '#e9eef5',
    surfaceHex: '#f8fafc',
    primaryHex: '#2563eb',
    accentHex: '#4f46e5',
    textHex: '#0f172a',
    glowRgb: '37, 99, 235',
    borderHex: 'rgba(15, 23, 42, 0.12)',
  },
];

export const THEME_MAP: Record<ThemeId, ThemeMeta> = THEME_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeId, ThemeMeta>
);

export const THEME_IDS: ThemeId[] = THEME_REGISTRY.map((t) => t.id);

export const THEME_DEFAULT_SEEDS: Record<ThemeId, string> = THEME_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item.primaryHex;
    return acc;
  },
  {} as Record<ThemeId, string>
);

export const THEME_META_COLORS: Record<ThemeId, string> = THEME_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item.bgHex;
    return acc;
  },
  {} as Record<ThemeId, string>
);

export const THEME_GROUPS: Array<{ id: ThemeGroup; label: string; subtitle: string }> = [
  {
    id: 'editorial',
    label: 'Editorial & Calm',
    subtitle: 'Warm tactile surfaces inspired by studio notebooks and calm AI workspaces',
  },
  {
    id: 'atmospheric',
    label: 'Atmospheric Glass',
    subtitle: 'Deep translucent palettes crafted for ambient focus and fluid depth',
  },
  {
    id: 'daylight',
    label: 'Daylight',
    subtitle: 'Crisp high-legibility light canvas for bright environments',
  },
];

export function isLightTheme(theme: ThemeId | string | undefined): boolean {
  if (!theme) return false;
  return Boolean(THEME_MAP[theme as ThemeId]?.isLight);
}

export function getThemeToggleTarget(theme: ThemeId | string | undefined): ThemeId {
  const meta = theme ? THEME_MAP[theme as ThemeId] : undefined;
  return meta?.pairId || (isLightTheme(theme) ? 'liquid' : 'paper');
}

export function getThemeMeta(theme: ThemeId | string | undefined): ThemeMeta {
  return (theme && THEME_MAP[theme as ThemeId]) || THEME_MAP.liquid;
}
