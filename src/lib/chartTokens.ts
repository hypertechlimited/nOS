import type { ThemeId } from '../types/os.ts';
import { buildSystemColorTokens } from './colorTokens.ts';

export interface ChartTokenSet {
  theme: ThemeId;
  isLight: boolean;
  series: [string, string, string, string, string, string];
  seriesLabels: ['Primary', 'Accent', 'Tertiary', 'Success', 'Warning', 'Danger'];
  gridStroke: string;
  gridDasharray: string;
  axisTextColor: string;
  axisFontFamily: string;
  axisFontSizePx: number;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipMuted: string;
  areaTopOpacity: number;
  areaBottomOpacity: number;
}

/**
 * Unified Chart & Telemetry Token Contract derived from active theme polarity.
 * Supplies harmonious series palettes, hairline grids, tabular axis typography,
 * and WCAG-safe tooltip surfaces for D3 and Recharts views across all 9 themes.
 */
export function buildChartTokens(opts: {
  theme: ThemeId;
  seedHex?: string;
  highContrast?: boolean;
}): ChartTokenSet {
  const tokens = buildSystemColorTokens({
    theme: opts.theme,
    seedHex: opts.seedHex,
    highContrast: opts.highContrast,
  });

  return {
    theme: opts.theme,
    isLight: tokens.isLight,
    series: [
      tokens.primary,
      tokens.accent,
      tokens.tertiary,
      tokens.semantic.success,
      tokens.semantic.warning,
      tokens.semantic.danger,
    ],
    seriesLabels: ['Primary', 'Accent', 'Tertiary', 'Success', 'Warning', 'Danger'],
    gridStroke: tokens.roles.outlineVariant,
    gridDasharray: '3 3',
    axisTextColor: tokens.roles.onSurfaceMuted,
    axisFontFamily: "var(--nos-mono, 'JetBrains Mono', ui-monospace, monospace)",
    axisFontSizePx: 11,
    tooltipBg: tokens.roles.inverseSurface,
    tooltipBorder: tokens.roles.outline,
    tooltipText: tokens.roles.inverseOnSurface,
    tooltipMuted: tokens.isLight ? 'rgba(248, 250, 252, 0.72)' : 'rgba(15, 23, 42, 0.72)',
    areaTopOpacity: tokens.isLight ? 0.22 : 0.28,
    areaBottomOpacity: 0.02,
  };
}
