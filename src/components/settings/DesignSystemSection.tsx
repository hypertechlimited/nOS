import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Contrast,
  Layers,
  Palette,
  Ruler,
  ShieldCheck,
  Sparkles,
  Type,
} from 'lucide-react';
import { buildChartTokens } from '../../lib/chartTokens';
import { auditAllThemeTokens, buildSystemColorTokens, type TonalStop } from '../../lib/colorTokens';
import {
  RADIUS_HIERARCHY,
  SPACING_SCALE,
  SYSTEM_DESIGN_GAP_PLAN,
  SYSTEM_DESIGN_RULES,
  type DesignRuleCategory,
} from '../../lib/designSystem';
import {
  MOTION_EMOTIONS,
  MOTION_EXPRESSIONS,
  SPRING_PRESETS,
  computeStaggerDelayMs,
  type MotionEmotion,
  type MotionExpression,
} from '../../lib/physics';
import type { SeedPalette } from '../../lib/colorExtract';
import type { UiDensity, UserSettings } from '../../types/os';
import { ExpressiveCard, OsSegmented, SpringButton } from '../ui/ExpressiveControls';
import {
  OsBadge,
  OsRuleCard,
  OsSectionCard,
  OsStatTile,
  OsTokenSwatch,
} from '../ui/SystemPrimitives';

const TONAL_STOPS: TonalStop[] = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

interface DesignSystemSectionProps {
  settings: UserSettings;
  extractedSeed: SeedPalette;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
}

export const DesignSystemSection: React.FC<DesignSystemSectionProps> = ({
  settings,
  extractedSeed,
  updateSettings,
}) => {
  const [cascadeKey, setCascadeKey] = useState(0);
  const [ruleFilter, setRuleFilter] = useState<'all' | DesignRuleCategory>('all');
  const [radiusOuterPx, setRadiusOuterPx] = useState(16);
  const [radiusPadPx, setRadiusPadPx] = useState(8);

  const emotion: MotionEmotion = settings.motionEmotion || 'focused';
  const expression: MotionExpression = settings.motionExpression || 'expressive';
  const preset = settings.physicsPreset || 'expressive';

  const activeSeedHex =
    settings.seedMode === 'custom' && settings.seedColor
      ? settings.seedColor
      : settings.seedMode === 'wallpaper'
        ? extractedSeed.seedHex
        : undefined;

  const tokens = useMemo(
    () =>
      buildSystemColorTokens({
        theme: settings.theme,
        seedHex: activeSeedHex,
        highContrast: Boolean(settings.accessibility?.highContrast),
        emotion,
      }),
    [settings.theme, activeSeedHex, settings.accessibility?.highContrast, emotion]
  );

  const chartTokens = useMemo(
    () =>
      buildChartTokens({
        theme: settings.theme,
        seedHex: activeSeedHex,
        highContrast: Boolean(settings.accessibility?.highContrast),
      }),
    [settings.theme, activeSeedHex, settings.accessibility?.highContrast]
  );

  const density: UiDensity = settings.density || 'default';
  const densityMeta: Record<UiDensity, { label: string; rowH: string; controlH: string; note: string }> = {
    compact: { label: 'Compact', rowH: '30px', controlH: '30px', note: 'High-density IDEs & data tables' },
    default: { label: 'Default', rowH: '36px', controlH: '36px', note: 'Balanced desktop rhythm' },
    comfortable: { label: 'Relaxed', rowH: '44px', controlH: '44px', note: 'Generous touch & reading cadence' },
  };

  const themeAudit = useMemo(
    () => auditAllThemeTokens(Boolean(settings.accessibility?.highContrast)),
    [settings.accessibility?.highContrast]
  );

  const visibleRules = useMemo(
    () =>
      ruleFilter === 'all'
        ? SYSTEM_DESIGN_RULES
        : SYSTEM_DESIGN_RULES.filter((r) => r.category === ruleFilter),
    [ruleFilter]
  );

  const computedInnerRadius = Math.max(4, radiusOuterPx - radiusPadPx);
  const emotionCfg = MOTION_EMOTIONS[emotion];
  const exprCfg = MOTION_EXPRESSIONS[expression];
  const springCfg = SPRING_PRESETS[preset];

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h2 className="nos-editorial-title text-lg font-semibold tracking-tight">
          System Design &amp; Architecture Inspector
        </h2>
        <p className="mt-1 text-xs text-[var(--nos-muted)]">
          Live color tokens, WCAG contrast checks, 4px spacing &amp; concentric radius geometry, engineering rules, and our gap remediation roadmap.
        </p>
      </div>

      {/* Live WCAG & Spatial Health Metrics */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <OsStatTile
          label="Text / Surface"
          value={`${tokens.wcag.textOnSurface}:1`}
          hint={tokens.wcag.textOnSurface >= 7 ? 'WCAG AAA Pass' : 'WCAG AA Pass'}
          tone={tokens.wcag.textOnSurface >= 4.5 ? 'success' : 'warning'}
          statusLabel={tokens.wcag.textOnSurface >= 7 ? 'AAA' : 'AA'}
        />
        <OsStatTile
          label="Primary FG / Primary"
          value={`${tokens.wcag.primaryFgOnPrimary}:1`}
          hint={`FG ${tokens.primaryFg.toUpperCase()}`}
          tone={tokens.wcag.primaryFgOnPrimary >= 4.5 ? 'success' : 'warning'}
          statusLabel={tokens.wcag.primaryFgOnPrimary >= 4.5 ? 'PASS' : 'CHECK'}
        />
        <OsStatTile
          label="Spacing Grid Base"
          value="4px · 16px min"
          hint="P_outer >= G_inner"
          tone="info"
          statusLabel="LOCKED"
        />
        <OsStatTile
          label="Spring Cadence"
          value={`${springCfg.durationMs}ms`}
          hint={`${emotionCfg.label} · ${exprCfg.label}`}
          tone="info"
          statusLabel="FLUID"
        />
      </div>

      {/* Adaptive Density Controls */}
      <OsSectionCard
        title="Adaptive Density & Control Sizing"
        subtitle="Scale row heights, control cadence, and spacing multipliers globally across desktop and tablet (mobile enforces a 44px touch floor)."
        badge={
          <OsBadge tone="info">
            <Ruler className="h-3 w-3" /> {densityMeta[density].label}
          </OsBadge>
        }
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:w-72">
            <OsSegmented<UiDensity>
              size="sm"
              value={density}
              reducedMotion={settings.reducedMotion}
              onChange={(next) => void updateSettings({ density: next })}
              options={[
                { id: 'compact', label: 'Compact' },
                { id: 'default', label: 'Default' },
                { id: 'comfortable', label: 'Relaxed' },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="font-mono-tabular text-[var(--nos-text)]">
              --nos-row-h: <span className="text-[var(--nos-primary)]">{densityMeta[density].rowH}</span>
            </span>
            <span className="font-mono-tabular text-[var(--nos-text)]">
              --nos-control-h: <span className="text-[var(--nos-primary)]">{densityMeta[density].controlH}</span>
            </span>
            <span className="text-[var(--nos-muted)]">{densityMeta[density].note}</span>
          </div>
        </div>
      </OsSectionCard>

      {/* Spacing Scale & Concentric Radius Geometry */}
      <OsSectionCard
        title="Spatial Scale, Padding Ratios & Concentric Radius Math"
        subtitle="Systemic 4px spacing tokens paired with geometric containment rules (r_inner = r_outer − padding)."
        badge={
          <OsBadge tone="info">
            <Ruler className="h-3 w-3" /> 4px Grid
          </OsBadge>
        }
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 4px Spacing Scale */}
          <div className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Tokenized Spacing Scale
            </div>
            <div className="space-y-2 pt-1">
              {SPACING_SCALE.map((sp) => (
                <div key={sp.token} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono-tabular font-semibold text-[var(--nos-text)]">
                      {sp.token}
                    </span>
                    <span className="font-mono-tabular text-[var(--nos-primary)]">
                      {sp.px}px ({sp.rem})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 shrink-0 rounded-sm bg-[var(--nos-primary)]"
                      style={{ width: `${Math.max(4, sp.px * 3)}px` }}
                    />
                    <span className="truncate text-[10.5px] text-[var(--nos-muted)]">{sp.role}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Concentric Radius & Button Proportion Verifier */}
          <div className="space-y-3 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Concentric Radius Simulator
              </span>
              <span className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-primary)]">
                r_inner = {computedInnerRadius}px
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <label className="space-y-1">
                <span className="flex justify-between text-[var(--nos-muted)]">
                  <span>Outer Radius</span>
                  <span className="font-mono-tabular text-[var(--nos-text)]">{radiusOuterPx}px</span>
                </span>
                <input
                  type="range"
                  min={10}
                  max={24}
                  step={2}
                  value={radiusOuterPx}
                  onChange={(e) => setRadiusOuterPx(Number(e.target.value))}
                  className="w-full accent-[var(--nos-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="flex justify-between text-[var(--nos-muted)]">
                  <span>Container Pad</span>
                  <span className="font-mono-tabular text-[var(--nos-text)]">{radiusPadPx}px</span>
                </span>
                <input
                  type="range"
                  min={4}
                  max={16}
                  step={2}
                  value={radiusPadPx}
                  onChange={(e) => setRadiusPadPx(Number(e.target.value))}
                  className="w-full accent-[var(--nos-primary)]"
                />
              </label>
            </div>

            {/* Live Concentric Nested Geometry Preview */}
            <div
              className="border border-[var(--nos-border-strong)] bg-[var(--nos-fill)]"
              style={{
                borderRadius: `${radiusOuterPx}px`,
                padding: `${radiusPadPx}px`,
              }}
            >
              <div
                className="flex items-center justify-between border border-[var(--nos-primary)]/45 bg-[var(--nos-primary-soft)] px-3 py-2 text-[11px]"
                style={{ borderRadius: `${computedInnerRadius}px` }}
              >
                <span className="font-semibold text-[var(--nos-text)]">Nested Child Frame</span>
                <span className="font-mono-tabular text-[var(--nos-primary)]">
                  {radiusOuterPx} − {radiusPadPx} = {computedInnerRadius}px
                </span>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-2.5">
              {RADIUS_HIERARCHY.map((tier) => (
                <div key={tier.tier} className="flex items-baseline justify-between gap-2 text-[10.5px]">
                  <span className="font-medium text-[var(--nos-text)]">{tier.tier}</span>
                  <span className="font-mono-tabular text-[var(--nos-muted)]">{tier.formula}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </OsSectionCard>

      {/* Engineering Rules & Guidelines */}
      <OsSectionCard
        title="System Design Rules & Engineering Guidelines"
        subtitle="Enforced layout, geometry, contrast, typography, and control invariants across every nOS surface."
        badge={
          <OsBadge tone="success">
            <ShieldCheck className="h-3 w-3" /> {SYSTEM_DESIGN_RULES.length} Core Rules
          </OsBadge>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All Rules'],
              ['spacing', 'Spacing'],
              ['geometry', 'Geometry'],
              ['controls', 'Controls & Motion'],
              ['contrast', 'Contrast'],
              ['typography', 'Typography'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRuleFilter(id)}
              className={`nos-btn py-1 px-3 text-[11px] ${ruleFilter === id ? 'nos-btn-primary' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {visibleRules.map((rule) => (
            <OsRuleCard
              key={rule.id}
              title={rule.title}
              category={rule.category}
              invariant={rule.invariant}
              guideline={rule.guideline}
              antiPattern={rule.antiPattern}
            />
          ))}
        </div>
      </OsSectionCard>

      {/* System Design Gap Plan & Roadmap */}
      <OsSectionCard
        title="System Design Plan — Addressing Architecture Gaps"
        subtitle="Phased engineering roadmap tracking what nOS lacked, changes applied now, and upcoming enforcement layers."
        badge={
          <OsBadge tone="accent">
            <Compass className="h-3 w-3" /> {SYSTEM_DESIGN_GAP_PLAN.length}-Phase Plan
          </OsBadge>
        }
      >
        <div className="space-y-3">
          {SYSTEM_DESIGN_GAP_PLAN.map((phase) => {
            const statusTone =
              phase.status === 'shipped'
                ? 'text-[var(--nos-text-success)]'
                : phase.status === 'in-progress'
                  ? 'text-[var(--nos-text-warning)]'
                  : 'text-[var(--nos-text-info)]';
            const dotTone =
              phase.status === 'shipped'
                ? 'bg-[var(--nos-success)]'
                : phase.status === 'in-progress'
                  ? 'bg-[var(--nos-warning)]'
                  : 'bg-[var(--nos-info)]';
            return (
              <div
                key={phase.id}
                className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-[11px] font-bold text-[var(--nos-primary)]">
                      {phase.phase}
                    </span>
                    <span className="text-xs font-semibold text-[var(--nos-text)]">{phase.title}</span>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide ${statusTone}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${dotTone}`} aria-hidden="true" />
                    {phase.status.replace('-', ' ')}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--nos-muted)]">{phase.summary}</p>
                <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                  {phase.deliverables.map((item) => (
                    <li key={item} className="flex items-start gap-1.5 text-[11px] text-[var(--nos-text)]">
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[var(--nos-primary)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </OsSectionCard>

      {/* Brand, Harmony & Semantic Color Tokens */}
      <OsSectionCard
        title="Color Token Matrix"
        subtitle="Automatically derived from active theme or seed color with guaranteed foreground legibility."
        badge={
          <OsBadge tone="primary">
            <Palette className="h-3 w-3" /> {tokens.isLight ? 'Light Polarity' : 'Dark Polarity'}
          </OsBadge>
        }
      >
        <div className="grid gap-2.5 sm:grid-cols-3">
          <OsTokenSwatch
            name="Primary"
            hex={tokens.primary}
            fgHex={tokens.primaryFg}
            note={`Hover ${tokens.primaryHover.toUpperCase()}`}
          />
          <OsTokenSwatch
            name="Accent"
            hex={tokens.accent}
            fgHex={tokens.accentFg}
            note="+36° Harmony"
          />
          <OsTokenSwatch
            name="Tertiary"
            hex={tokens.tertiary}
            fgHex={tokens.tertiaryFg}
            note="-48° Harmony"
          />
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
            Primary Tonal Ramp (50 – 950)
          </div>
          <div className="grid grid-cols-11 gap-1">
            {TONAL_STOPS.map((stop) => (
              <div key={stop} className="space-y-1 text-center">
                <div
                  className="h-7 w-full rounded-lg border border-black/15"
                  style={{ background: tokens.ramps.primary[stop] }}
                  title={`${stop}: ${tokens.ramps.primary[stop]}`}
                />
                <div className="font-mono-tabular text-[9px] text-[var(--nos-muted)]">{stop}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-2.5 pt-1 sm:grid-cols-2 lg:grid-cols-4">
          <OsTokenSwatch name="Success" hex={tokens.semantic.success} note={tokens.semantic.successText} />
          <OsTokenSwatch name="Info" hex={tokens.semantic.info} note={tokens.semantic.infoText} />
          <OsTokenSwatch name="Warning" hex={tokens.semantic.warning} note={tokens.semantic.warningText} />
          <OsTokenSwatch name="Danger" hex={tokens.semantic.danger} note={tokens.semantic.dangerText} />
        </div>

        <div className="space-y-2 border-t border-[var(--nos-border)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Semantic Color Roles
            </span>
            <span className="font-mono-tabular text-[10.5px] text-[var(--nos-muted)]">
              Muted {tokens.wcag.mutedOnSurface}:1 · Container {tokens.wcag.onPrimaryContainer}:1 · Inverse {tokens.wcag.inverseOnInverse}:1
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className="rounded-xl border border-[var(--nos-border)] p-3"
              style={{ background: tokens.roles.primaryContainer, color: tokens.roles.onPrimaryContainer }}
            >
              <div className="text-[11px] font-semibold">Primary Container</div>
              <div className="font-mono-tabular mt-0.5 text-[10px] opacity-85">
                {tokens.wcag.onPrimaryContainer}:1 contrast
              </div>
            </div>
            <div
              className="rounded-xl border border-[var(--nos-border)] p-3"
              style={{ background: tokens.roles.secondaryContainer, color: tokens.roles.onSecondaryContainer }}
            >
              <div className="text-[11px] font-semibold">Secondary Container</div>
              <div className="font-mono-tabular mt-0.5 text-[10px] opacity-85">
                {tokens.roles.onSecondaryContainer.toUpperCase()}
              </div>
            </div>
            <div
              className="rounded-xl border border-[var(--nos-border)] p-3"
              style={{ background: tokens.surfaces.s2, color: tokens.roles.onSurfaceMuted }}
            >
              <div className="text-[11px] font-semibold">Muted On-Surface</div>
              <div className="font-mono-tabular mt-0.5 text-[10px]">
                {tokens.wcag.mutedOnSurface}:1 vs S2
              </div>
            </div>
            <div
              className="rounded-xl border border-[var(--nos-border)] p-3"
              style={{ background: tokens.roles.inverseSurface, color: tokens.roles.inverseOnSurface }}
            >
              <div className="text-[11px] font-semibold">Inverse HUD Surface</div>
              <div className="font-mono-tabular mt-0.5 text-[10px] opacity-85">
                {tokens.wcag.inverseOnInverse}:1 AAA
              </div>
            </div>
          </div>

          <div className="overflow-x-auto pt-1">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-[var(--nos-border)] text-[var(--nos-muted)]">
                  <th className="py-1.5 pr-3 font-medium">Theme</th>
                  <th className="py-1.5 pr-3 font-medium">Text/S1</th>
                  <th className="py-1.5 pr-3 font-medium">Muted/S2</th>
                  <th className="py-1.5 pr-3 font-medium">Primary FG</th>
                  <th className="py-1.5 pr-3 font-medium">Container</th>
                  <th className="py-1.5 font-medium">Audit</th>
                </tr>
              </thead>
              <tbody className="font-mono-tabular">
                {themeAudit.map((row) => (
                  <tr key={row.theme} className="border-b border-[var(--nos-border)]/60">
                    <td className="py-1.5 pr-3 font-sans font-medium capitalize text-[var(--nos-text)]">
                      {row.theme}
                    </td>
                    <td className="py-1.5 pr-3 text-[var(--nos-text)]">{row.textOnSurface}:1</td>
                    <td className="py-1.5 pr-3 text-[var(--nos-text)]">{row.mutedOnSurface}:1</td>
                    <td className="py-1.5 pr-3 text-[var(--nos-text)]">{row.primaryFgOnPrimary}:1</td>
                    <td className="py-1.5 pr-3 text-[var(--nos-text)]">{row.onPrimaryContainer}:1</td>
                    <td
                      className={`py-1.5 font-sans font-semibold ${
                        row.passAllAA ? 'text-[var(--nos-text-success)]' : 'text-[var(--nos-text-warning)]'
                      }`}
                    >
                      {row.passAllAA ? 'AA Pass' : 'Review'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Unified Chart Token Contract Preview */}
        <div className="space-y-2.5 border-t border-[var(--nos-border)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Unified Chart &amp; Telemetry Token Contract
            </span>
            <span className="font-mono-tabular text-[10.5px] text-[var(--nos-muted)]">
              Grid {chartTokens.gridDasharray} · Axis {chartTokens.axisFontSizePx}px · Area {Math.round(chartTokens.areaTopOpacity * 100)}%→{Math.round(chartTokens.areaBottomOpacity * 100)}%
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {chartTokens.series.map((color, idx) => (
              <div
                key={chartTokens.seriesLabels[idx]}
                className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5"
              >
                <div
                  className="h-5 w-full rounded-md border border-black/10"
                  style={{ backgroundColor: color }}
                />
                <div className="mt-1.5 text-[10.5px] font-semibold text-[var(--nos-text)]">
                  {chartTokens.seriesLabels[idx]}
                </div>
                <div className="font-mono-tabular text-[9.5px] text-[var(--nos-muted)]">
                  {color.toUpperCase()}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2">
              <div className="flex items-center gap-2 text-[10.5px] text-[var(--nos-muted)]">
                <span className="font-medium">Hairline Grid</span>
                <svg className="h-2 flex-1" aria-hidden="true">
                  <line
                    x1="0"
                    x2="100%"
                    y1="4"
                    y2="4"
                    stroke={chartTokens.gridStroke}
                    strokeWidth="1"
                    strokeDasharray={chartTokens.gridDasharray}
                  />
                </svg>
                <span className="font-mono-tabular text-[10px]" style={{ color: chartTokens.axisTextColor }}>
                  10:00 · 14:00
                </span>
              </div>
            </div>
            <div
              className="rounded-xl border px-3 py-2 text-[11px] shadow-sm"
              style={{
                backgroundColor: chartTokens.tooltipBg,
                borderColor: chartTokens.tooltipBorder,
                color: chartTokens.tooltipText,
              }}
            >
              <span className="font-mono-tabular font-semibold">Tooltip Surface</span>{' '}
              <span className="font-mono-tabular text-[10px]" style={{ color: chartTokens.tooltipMuted }}>
                · Inverse HUD
              </span>
            </div>
          </div>
        </div>
      </OsSectionCard>

      {/* Surface Elevation Layers 0..4 */}
      <OsSectionCard
        title="Surface Elevation Hierarchy"
        subtitle="Five progressive neutral tiers separating wallpaper canvas, window panels, cards, toolbars, and active items."
        badge={
          <OsBadge tone="accent">
            <Layers className="h-3 w-3" /> Surface 0 – 4
          </OsBadge>
        }
      >
        <div className="grid gap-2.5 sm:grid-cols-5">
          {(
            [
              ['S0 · Canvas', tokens.surfaces.s0],
              ['S1 · Panel', tokens.surfaces.s1],
              ['S2 · Card', tokens.surfaces.s2],
              ['S3 · Toolbar', tokens.surfaces.s3],
              ['S4 · Active', tokens.surfaces.s4],
            ] as const
          ).map(([label, hex]) => (
            <div
              key={label}
              className="rounded-xl border border-[var(--nos-border)] p-3"
              style={{ background: hex }}
            >
              <div className="text-[10.5px] font-semibold text-[var(--nos-text)]">{label}</div>
              <div className="font-mono-tabular mt-1 text-[10px] text-[var(--nos-muted)]">
                {hex.toUpperCase()}
              </div>
            </div>
          ))}
        </div>
      </OsSectionCard>

      {/* Emotion, Expression & Magnetic Stagger Playground */}
      <OsSectionCard
        title="Emotion & Expression Choreography"
        subtitle="Test pointer magnetic tilt, hover lift, press detent, and staggered cascade timing live."
        badge={
          <OsBadge tone="info">
            <Sparkles className="h-3 w-3" /> Stagger {exprCfg.staggerMs}ms
          </OsBadge>
        }
        headerAction={
          <SpringButton
            type="button"
            reducedMotion={settings.reducedMotion}
            onClick={() => setCascadeKey((k) => k + 1)}
            className="nos-btn nos-btn-primary px-3 py-1.5 text-[11px]"
          >
            Replay Cascade
          </SpringButton>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--nos-text)]">Emotion Mood</div>
            <OsSegmented<MotionEmotion>
              size="sm"
              value={emotion}
              reducedMotion={settings.reducedMotion}
              onChange={(eid) => {
                const cfg = MOTION_EMOTIONS[eid];
                void updateSettings({
                  motionEmotion: eid,
                  physicsPreset: cfg.recommendedPreset,
                  motionExpression: cfg.recommendedExpression,
                });
              }}
              options={(Object.keys(MOTION_EMOTIONS) as MotionEmotion[]).map((id) => ({
                id,
                label: MOTION_EMOTIONS[id].label,
              }))}
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--nos-text)]">Expression Depth</div>
            <OsSegmented<MotionExpression>
              size="sm"
              value={expression}
              reducedMotion={settings.reducedMotion}
              onChange={(expr) => void updateSettings({ motionExpression: expr })}
              options={(Object.keys(MOTION_EXPRESSIONS) as MotionExpression[]).map((id) => ({
                id,
                label: MOTION_EXPRESSIONS[id].label,
              }))}
            />
          </div>
        </div>

        <div key={cascadeKey} className="grid gap-3 pt-1 sm:grid-cols-3">
          {[
            {
              title: 'Hover Lift & Scale',
              metric: `${exprCfg.hoverScale}× · -${exprCfg.hoverLiftPx}px`,
              detail: 'Move pointer across card for bounded magnetic tilt.',
            },
            {
              title: 'Spring Stiffness',
              metric: `${Math.round(springCfg.stiffness * emotionCfg.stiffnessFactor)} N/m`,
              detail: `Damping ${Math.round(springCfg.damping * emotionCfg.dampingFactor)} · Mass ${springCfg.mass}`,
            },
            {
              title: 'Aura Glow Factor',
              metric: `${emotionCfg.glowIntensity.toFixed(2)}×`,
              detail: 'Reactive fluid glass intensity on focused surfaces.',
            },
          ].map((card, idx) => (
            <ExpressiveCard
              key={card.title}
              reducedMotion={settings.reducedMotion}
              tilt={emotionCfg.tiltStrength >= 0.4}
              className="nos-panel-enter p-4"
              style={{
                animationDelay: settings.reducedMotion
                  ? '0ms'
                  : `${computeStaggerDelayMs(idx, exprCfg.staggerMs)}ms`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--nos-text)]">{card.title}</span>
                <Contrast className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
              </div>
              <div className="font-mono-tabular mt-1 text-sm font-bold text-[var(--nos-primary)]">
                {card.metric}
              </div>
              <p className="mt-1 text-[10.5px] leading-snug text-[var(--nos-muted)]">{card.detail}</p>
            </ExpressiveCard>
          ))}
        </div>
      </OsSectionCard>

      {/* Typography Scale */}
      <OsSectionCard
        title="Typography System"
        subtitle="Three specialized font families tuned for UI clarity, editorial prose, and tabular telemetry."
        badge={
          <OsBadge tone="neutral">
            <Type className="h-3 w-3" /> 3 Stacks
          </OsBadge>
        }
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              UI Sans (--nos-font)
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--nos-text)]">
              Plus Jakarta Sans
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
              Clean geometric proportions for controls, menus, and window chrome.
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Editorial (--nos-serif)
            </div>
            <div
              className="mt-1 text-sm font-semibold text-[var(--nos-text)]"
              style={{ fontFamily: 'var(--nos-serif)' }}
            >
              Source Serif 4
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
              Calm humanist rhythm for editorial themes and long-form reading.
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
              Tabular Mono (--nos-mono)
            </div>
            <div className="font-mono-tabular mt-1 text-sm font-semibold text-[var(--nos-text)]">
              01:23:45 · 98.4%
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
              Fixed-width numerals for clocks, telemetry, and code editors.
            </div>
          </div>
        </div>
      </OsSectionCard>
    </div>
  );
};
