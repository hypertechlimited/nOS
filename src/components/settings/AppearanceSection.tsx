import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import {
  CURATED_SEED_SWATCHES,
  buildSeedPalette,
  type SeedPalette,
} from '../../lib/colorExtract';
import {
  MOTION_EMOTIONS,
  MOTION_EXPRESSIONS,
  SPRING_PRESETS,
  stepSpring,
  type MotionEmotion,
  type MotionExpression,
  type SpringPresetId,
} from '../../lib/physics';
import { THEME_GROUPS, THEME_REGISTRY, isLightTheme } from '../../lib/themes';
import { GLASS_OPACITY_BY_MODE, SHELL_PROFILES } from '../../lib/windowManager';
import type { ContinuityTarget, GlassMode, SeedMode, ShellProfile, UserSettings } from '../../types/os';
import { VectorWallpaper } from '../VectorWallpaper';
import { OsSegmented, OsSlider, OsSwitch } from '../ui/ExpressiveControls';
import { OsBadge, OsSectionCard } from '../ui/SystemPrimitives';

const BLUR_PRESETS: Array<{ id: string; label: string; px: number }> = [
  { id: 'crisp', label: 'Crisp', px: 6 },
  { id: 'balanced', label: 'Smooth', px: 22 },
  { id: 'frosted', label: 'Frosted', px: 28 },
  { id: 'ultra', label: 'Ultra', px: 36 },
];

const DEFAULT_BLUR_BY_GLASS: Record<GlassMode, number> = {
  clear: 16,
  balanced: 22,
  solid: 12,
};

interface AppearanceSectionProps {
  settings: UserSettings;
  extractedSeed: SeedPalette;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
}

export const AppearanceSection: React.FC<AppearanceSectionProps> = ({
  settings,
  extractedSeed,
  updateSettings,
}) => {
  const activeEmotion: MotionEmotion = settings.motionEmotion || 'focused';
  const activePreset: SpringPresetId = settings.physicsPreset || 'expressive';
  const activeExpr: MotionExpression = settings.motionExpression || 'expressive';

  return (
    <div className="space-y-6">
      <div className="max-w-4xl space-y-4">
        <div>
          <h2 className="nos-editorial-title text-lg font-semibold tracking-tight">Theme &amp; Atmosphere</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Switch between warm editorial canvases, translucent glass palettes, and daylight paper.
          </p>
        </div>
        <div className="space-y-5">
          {THEME_GROUPS.map((group) => {
            const items = THEME_REGISTRY.filter((t) => t.group === group.id);
            if (!items.length) return null;
            return (
              <div key={group.id} className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold tracking-tight text-[var(--nos-text)]">
                    {group.label}
                  </h3>
                  <span className="text-[10.5px] text-[var(--nos-muted)]">{group.subtitle}</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(225px,1fr))] gap-2.5">
                  {items.map((t) => {
                    const active = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-theme-card={t.id}
                        aria-pressed={active}
                        onClick={() => updateSettings({ theme: t.id })}
                        className={`nos-card-spring group flex flex-col overflow-hidden rounded-2xl border p-2 text-left transition-colors ${
                          active
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)] shadow-[0_8px_24px_rgba(var(--nos-glow-rgb),0.16)]'
                            : 'border-[var(--nos-border)] bg-[var(--nos-card-elevated)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)]'
                        }`}
                      >
                        {/* Miniature desktop canvas preview */}
                        <div
                          className="relative h-16 w-full overflow-hidden rounded-xl border"
                          style={{
                            borderColor: t.borderHex,
                            background: `radial-gradient(circle at 18% 18%, rgba(${t.glowRgb}, 0.28), transparent 58%), radial-gradient(circle at 86% 84%, ${t.accentHex}33, transparent 55%), ${t.bgHex}`,
                          }}
                        >
                          <div
                            className="absolute inset-x-0 top-0 flex h-2.5 items-center justify-between px-1.5"
                            style={{ background: `${t.surfaceHex}b8`, borderBottom: `1px solid ${t.borderHex}` }}
                          >
                            <span className="h-1 w-4 rounded-full" style={{ background: t.textHex, opacity: 0.45 }} />
                            <span className="h-1 w-1.5 rounded-full" style={{ background: t.primaryHex }} />
                          </div>
                          <div
                            className="absolute left-2.5 right-4 top-4.5 bottom-2 overflow-hidden rounded-md border shadow-sm"
                            style={{
                              background: `${t.surfaceHex}e6`,
                              borderColor: t.borderHex,
                            }}
                          >
                            <div
                              className="flex items-center gap-1 border-b px-1.5 py-1"
                              style={{ borderColor: t.borderHex }}
                            >
                              <span className="h-1 w-1 rounded-full" style={{ background: t.primaryHex }} />
                              <span className="h-1 w-1 rounded-full" style={{ background: t.accentHex, opacity: 0.7 }} />
                              <span className="ml-0.5 h-1 w-8 rounded-full" style={{ background: t.textHex, opacity: 0.4 }} />
                            </div>
                            <div className="flex items-end justify-between px-1.5 pt-2">
                              <div className="space-y-1">
                                <span className="block h-1 w-10 rounded-full" style={{ background: t.textHex, opacity: 0.35 }} />
                                <span className="block h-1 w-6 rounded-full" style={{ background: t.textHex, opacity: 0.2 }} />
                              </div>
                              <span
                                className="h-2.5 w-6 rounded-[3px]"
                                style={{ background: t.primaryHex }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 px-1">
                          <span className="truncate text-xs font-semibold text-[var(--nos-text)]">{t.name}</span>
                          <span className="flex shrink-0 items-center gap-1">
                            <span
                              className="h-2.5 w-2.5 rounded-full ring-1 ring-black/15"
                              style={{ background: t.primaryHex }}
                            />
                            <span
                              className="h-2.5 w-2.5 rounded-full ring-1 ring-black/15"
                              style={{ background: t.accentHex }}
                            />
                          </span>
                        </div>
                        <div className="mt-0.5 line-clamp-2 px-1 pb-0.5 text-[10.5px] leading-snug text-[var(--nos-muted)]">
                          {t.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cross-OS Shell Profiles & Ergonomics */}
      <OsSectionCard
        title="OS Shell Profile & Cross-OS Ergonomics"
        subtitle="Switch shell ergonomics inspired by macOS Quartz, iPadOS Stage Manager, Windows 11 Snap, HarmonyOS Continuity, and Linux Hyprland tiling."
        headerAction={
          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-primary)]">
            {SHELL_PROFILES[settings.shellProfile || 'hybrid'].label}
          </span>
        }
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(SHELL_PROFILES) as ShellProfile[]).map((pid) => {
            const prof = SHELL_PROFILES[pid];
            const active = (settings.shellProfile || 'hybrid') === pid;
            return (
              <button
                key={pid}
                type="button"
                aria-pressed={active}
                onClick={() => void updateSettings(prof.patch)}
                className={`nos-card-spring rounded-2xl border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)]'
                    : 'border-[var(--nos-border)] bg-[var(--nos-input-bg)] hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-fill-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[var(--nos-text)]">{prof.label}</span>
                  <span className="text-[10px] font-medium text-[var(--nos-muted)]">{prof.inspiration}</span>
                </div>
                <p className="mt-1 text-[10.5px] leading-snug text-[var(--nos-muted)]">{prof.summary}</p>
              </button>
            );
          })}
        </div>

        <div className="grid gap-2.5 border-t border-[var(--nos-border)] pt-3 sm:grid-cols-2">
          <OsSwitch
            checked={Boolean(settings.stageManagerEnabled)}
            reducedMotion={settings.reducedMotion}
            label="Stage Manager Shelf (iPadOS)"
            description="Show quick window shelf rail along the left desktop edge"
            onChange={(next) => void updateSettings({ stageManagerEnabled: next })}
          />
          <OsSwitch
            checked={Boolean(settings.autoTilingEnabled)}
            reducedMotion={settings.reducedMotion}
            label="Auto-Tile Windows (Hyprland WM)"
            description="Automatically arrange workspace windows in a clean master-stack split"
            onChange={(next) => void updateSettings({ autoTilingEnabled: next })}
          />
        </div>

        <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--nos-text)]">Continuity Handoff Target (HarmonyOS)</span>
            <span className="font-mono-tabular text-[var(--nos-muted)] capitalize">
              {settings.continuityTarget || 'desktop'}
            </span>
          </div>
          <OsSegmented<ContinuityTarget>
            size="sm"
            value={settings.continuityTarget || 'desktop'}
            reducedMotion={settings.reducedMotion}
            onChange={(target) => void updateSettings({ continuityTarget: target })}
            options={[
              { id: 'desktop', label: 'Workstation' },
              { id: 'tablet', label: 'Tablet Stage' },
              { id: 'mobile', label: 'Phone Handoff' },
            ]}
          />
        </div>
      </OsSectionCard>

      {/* Material You Dynamic Seed Color Extraction */}
      <OsSectionCard
        title="Dynamic Seed Color"
        subtitle="Extract harmonious accent & semantic tokens from your wallpaper or pick a custom seed."
        headerAction={
          <div className="flex items-center gap-1.5">
            <span
              className="h-5 w-5 rounded-full border border-[var(--nos-border-strong)] shadow-sm"
              style={{
                background:
                  settings.seedMode === 'custom' && settings.seedColor
                    ? settings.seedColor
                    : extractedSeed.primary,
              }}
              title="Active seed primary"
            />
            <span
              className="h-5 w-5 rounded-full border border-[var(--nos-border-strong)] shadow-sm"
              style={{
                background:
                  settings.seedMode === 'custom' && settings.seedColor
                    ? buildSeedPalette(settings.seedColor, isLightTheme(settings.theme)).accent
                    : extractedSeed.accent,
              }}
              title="Harmonized accent"
            />
          </div>
        }
      >
        <OsSegmented<SeedMode>
          value={settings.seedMode || 'theme'}
          reducedMotion={settings.reducedMotion}
          onChange={(mode) => {
            if (mode === 'wallpaper') {
              void updateSettings({ seedMode: 'wallpaper', seedColor: extractedSeed.seedHex });
            } else if (mode === 'custom') {
              void updateSettings({
                seedMode: 'custom',
                seedColor: settings.seedColor || extractedSeed.seedHex,
              });
            } else {
              void updateSettings({ seedMode: 'theme' });
            }
          }}
          options={[
            { id: 'theme', label: 'Theme Default' },
            { id: 'wallpaper', label: 'From Wallpaper' },
            { id: 'custom', label: 'Custom Seed' },
          ]}
        />

        {(settings.seedMode === 'wallpaper' || settings.seedMode === 'custom') && (
          <div className="space-y-2.5 pt-1">
            {settings.seedMode === 'wallpaper' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2 text-[11px]">
                <span className="text-[var(--nos-muted)]">Extracted from active wallpaper:</span>
                <span className="font-mono-tabular font-semibold text-[var(--nos-text)]">
                  {extractedSeed.seedHex.toUpperCase()} · {extractedSeed.primary.toUpperCase()}
                </span>
              </div>
            )}

            {settings.seedMode === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={settings.seedColor || extractedSeed.seedHex}
                  onChange={(e) => void updateSettings({ seedMode: 'custom', seedColor: e.target.value })}
                  aria-label="Custom seed color"
                  className="h-8 w-10 cursor-pointer rounded-lg border border-[var(--nos-border)] bg-transparent p-0.5"
                />
                <div className="flex flex-wrap gap-1.5">
                  {CURATED_SEED_SWATCHES.map((sw) => {
                    const active = (settings.seedColor || '').toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => void updateSettings({ seedMode: 'custom', seedColor: sw.hex })}
                        className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-transform active:scale-95 ${
                          active
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)] text-[var(--nos-text)]'
                            : 'border-[var(--nos-border)] bg-[var(--nos-input-bg)] text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                        }`}
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: sw.hex }} />
                        {sw.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </OsSectionCard>

      {/* Glass Transparency Presets & Continuous Slider */}
      <OsSectionCard
        title="Glass Transparency & Blur"
        subtitle="Clear (72%), Smooth (88%), Solid (97%), or dial exact opacity and blur with sliders."
        headerAction={
          <span className="font-mono-tabular text-xs font-medium text-[var(--nos-text)]">
            {settings.glassOpacity ?? GLASS_OPACITY_BY_MODE[settings.glassMode]}% opaque
          </span>
        }
      >
        <OsSegmented<GlassMode>
          value={settings.glassMode}
          reducedMotion={settings.reducedMotion}
          onChange={(mode) =>
            void updateSettings({
              glassMode: mode,
              glassOpacity: GLASS_OPACITY_BY_MODE[mode],
              backdropBlurPx: undefined,
            })
          }
          options={[
            { id: 'clear', label: 'Clear · 72%' },
            { id: 'balanced', label: 'Smooth · 88%' },
            { id: 'solid', label: 'Solid · 97%' },
          ]}
        />

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--nos-muted)]">Surface Opacity</span>
            <span className="font-mono-tabular font-semibold">
              {settings.glassOpacity ?? GLASS_OPACITY_BY_MODE[settings.glassMode]}%
            </span>
          </div>
          <OsSlider
            min={35}
            max={100}
            step={1}
            value={settings.glassOpacity ?? GLASS_OPACITY_BY_MODE[settings.glassMode]}
            onChange={(val) => {
              const mode: GlassMode = val >= 92 ? 'solid' : val <= 78 ? 'clear' : 'balanced';
              void updateSettings({ glassOpacity: val, glassMode: mode });
            }}
            ariaLabel="Surface Opacity"
          />
        </div>

        <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--nos-muted)]">Backdrop Blur Radius</span>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular font-semibold">
                {typeof settings.backdropBlurPx === 'number'
                  ? `${settings.backdropBlurPx} px`
                  : `${DEFAULT_BLUR_BY_GLASS[settings.glassMode]} px · Default`}
              </span>
              {typeof settings.backdropBlurPx === 'number' && (
                <button
                  type="button"
                  onClick={() => void updateSettings({ backdropBlurPx: undefined })}
                  className="nos-btn px-2 py-0.5 text-[10px]"
                  title="Reset blur to preset default"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              )}
            </div>
          </div>
          <OsSlider
            min={0}
            max={40}
            step={1}
            value={
              typeof settings.backdropBlurPx === 'number'
                ? settings.backdropBlurPx
                : DEFAULT_BLUR_BY_GLASS[settings.glassMode]
            }
            onChange={(val) => void updateSettings({ backdropBlurPx: val })}
            ariaLabel="Blur radius"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {BLUR_PRESETS.map((preset) => {
            const effective =
              typeof settings.backdropBlurPx === 'number'
                ? settings.backdropBlurPx
                : DEFAULT_BLUR_BY_GLASS[settings.glassMode];
            const active = effective === preset.px;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void updateSettings({ backdropBlurPx: preset.px })}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)] text-[var(--nos-text)]'
                    : 'border-[var(--nos-border)] bg-[var(--nos-input-bg)] text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
                }`}
              >
                {preset.label} <span className="font-mono-tabular opacity-75">{preset.px}px</span>
              </button>
            );
          })}
        </div>

        <div className="relative h-24 w-full overflow-hidden rounded-xl border border-[var(--nos-border)]">
          <VectorWallpaper wallpaper={settings.wallpaper} theme={settings.theme} />
          <div className="absolute inset-0 flex items-center justify-center p-3">
            <div
              className="flex w-full max-w-sm items-center justify-between gap-3 rounded-xl border border-[var(--nos-border-strong)] px-3.5 py-2.5 shadow-sm"
              style={{
                background: `rgba(var(--nos-surface-strong-rgb), ${(settings.glassOpacity ?? GLASS_OPACITY_BY_MODE[settings.glassMode]) / 100})`,
                backdropFilter: `blur(${
                  typeof settings.backdropBlurPx === 'number'
                    ? settings.backdropBlurPx
                    : DEFAULT_BLUR_BY_GLASS[settings.glassMode]
                }px) saturate(140%)`,
                WebkitBackdropFilter: `blur(${
                  typeof settings.backdropBlurPx === 'number'
                    ? settings.backdropBlurPx
                    : DEFAULT_BLUR_BY_GLASS[settings.glassMode]
                }px) saturate(140%)`,
              }}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--nos-text)]">Live Glass Preview</div>
                <div className="truncate text-[10px] text-[var(--nos-muted)]">
                  {settings.glassOpacity ?? GLASS_OPACITY_BY_MODE[settings.glassMode]}% opacity ·{' '}
                  <span className="font-mono-tabular">
                    {typeof settings.backdropBlurPx === 'number'
                      ? settings.backdropBlurPx
                      : DEFAULT_BLUR_BY_GLASS[settings.glassMode]}
                    px
                  </span>{' '}
                  blur
                </div>
              </div>
              <span
                className="font-mono-tabular rounded-md px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  background: 'var(--nos-primary)',
                  color: 'var(--nos-primary-fg)',
                }}
              >
                Aa 12:40
              </span>
            </div>
          </div>
        </div>
      </OsSectionCard>

      {/* Motion, Physics, Emotion & Expression */}
      <OsSectionCard
        title="Physics, Emotion & Expression"
        subtitle="Shape spring mechanics, emotional temperament, hover/press energy, and system cadence."
        badge={<OsBadge tone="primary">{MOTION_EMOTIONS[activeEmotion].label}</OsBadge>}
      >
        {/* Emotion Temperaments */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--nos-text)]">Emotional Temperament</span>
            <span className="text-[var(--nos-muted)]">{MOTION_EMOTIONS[activeEmotion].tagline}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(MOTION_EMOTIONS) as MotionEmotion[]).map((eid) => {
              const e = MOTION_EMOTIONS[eid];
              const active = activeEmotion === eid;
              return (
                <button
                  key={eid}
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      motionEmotion: eid,
                      physicsPreset: e.recommendedPreset,
                      motionExpression: e.recommendedExpression,
                    })
                  }
                  className={`nos-card-spring rounded-2xl border p-2.5 text-left ${
                    active
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)]'
                      : 'border-[var(--nos-border)] bg-[var(--nos-input-bg)] hover:bg-[var(--nos-fill-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-[var(--nos-text)]">{e.label}</span>
                    <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {SPRING_PRESETS[e.recommendedPreset].label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--nos-muted)]">
                    {e.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Spring Presets */}
        <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-3">
          <div className="text-[11px] font-semibold text-[var(--nos-text)]">Spring Physics Curve</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(SPRING_PRESETS) as SpringPresetId[]).map((pid) => {
              const p = SPRING_PRESETS[pid];
              const active = activePreset === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => updateSettings({ physicsPreset: pid })}
                  className={`nos-card-spring rounded-2xl border p-2.5 text-left ${
                    active
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary-soft)]'
                      : 'border-[var(--nos-border)] bg-[var(--nos-input-bg)] hover:bg-[var(--nos-fill-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold">{p.label}</span>
                    <span className="font-mono-tabular text-[9.5px] text-[var(--nos-muted)]">{p.durationMs}ms</span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--nos-muted)]">{p.description}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Expression Level & Speed */}
        <div className="grid gap-3 border-t border-[var(--nos-border)] pt-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold">Expression Energy</span>
              <span className="text-[var(--nos-muted)]">{MOTION_EXPRESSIONS[activeExpr].label}</span>
            </div>
            <OsSegmented<MotionExpression>
              size="sm"
              value={activeExpr}
              reducedMotion={settings.reducedMotion}
              onChange={(expr) => void updateSettings({ motionExpression: expr })}
              options={(Object.keys(MOTION_EXPRESSIONS) as MotionExpression[]).map((id) => ({
                id,
                label: MOTION_EXPRESSIONS[id].label,
              }))}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold">Motion Speed</span>
              <span className="font-mono-tabular text-[var(--nos-muted)]">
                {(settings.motionSpeed ?? 1).toFixed(2)}×
              </span>
            </div>
            <OsSlider
              min={0.6}
              max={1.6}
              step={0.05}
              value={settings.motionSpeed ?? 1}
              onChange={(val) => void updateSettings({ motionSpeed: val })}
              ariaLabel="Motion speed multiplier"
            />
          </div>
        </div>

        <SpringPhysicsPreview
          preset={activePreset}
          emotion={activeEmotion}
          reducedMotion={settings.reducedMotion}
        />
      </OsSectionCard>

      <div className="space-y-2.5">
        <OsSwitch
          checked={settings.fluidLighting}
          reducedMotion={settings.reducedMotion}
          label="Reactive Fluid Lighting"
          description="Subtle cursor-tracking radial glass sheen on desktop windows"
          onChange={(next) => updateSettings({ fluidLighting: next })}
        />
        <OsSwitch
          checked={settings.reducedMotion}
          reducedMotion={settings.reducedMotion}
          label="Reduced Motion"
          description="Disable ambient animations, spring overshoot, and fluid sheen"
          onChange={(next) => updateSettings({ reducedMotion: next })}
        />
      </div>
    </div>
  );
};

export const SpringPhysicsPreview: React.FC<{
  preset: SpringPresetId;
  emotion?: MotionEmotion;
  reducedMotion: boolean;
}> = ({ preset, emotion = 'focused', reducedMotion }) => {
  const [target, setTarget] = useState<number>(0);
  const [pos, setPos] = useState<number>(0);
  const springRef = useRef({ value: 0, velocity: 0 });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (reducedMotion) {
      setPos(target);
      springRef.current = { value: target, velocity: 0 };
      return;
    }
    let lastTs = performance.now();
    const tick = (ts: number) => {
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      const next = stepSpring(springRef.current, target, preset, dt, emotion);
      springRef.current = next;
      setPos(next.value);
      if (Math.abs(next.velocity) > 0.01 || Math.abs(target - next.value) > 0.05) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setPos(target);
        springRef.current = { value: target, velocity: 0 };
        rafRef.current = null;
      }
    };
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [target, preset, emotion, reducedMotion]);

  const flick = () => {
    setTarget((prev) => (prev < 50 ? 100 : 0));
  };

  return (
    <div className="mt-2.5 flex items-center gap-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5">
      <div className="relative h-7 flex-1 overflow-hidden rounded-full border border-[var(--nos-border)] bg-[var(--nos-fill)]">
        <div
          style={{
            transform: `translate3d(calc(${pos}% * 0.84), 0, 0)`,
          }}
          className="absolute left-1 top-1 h-5 w-10 rounded-full bg-[var(--nos-primary)] shadow-[0_0_12px_rgba(var(--nos-glow-rgb),0.4)]"
        />
      </div>
      <button
        type="button"
        onClick={flick}
        className="nos-btn shrink-0 whitespace-nowrap px-3 py-1 text-[11px]"
      >
        <Sparkles className="h-3 w-3 text-[var(--nos-primary)]" />
        Test {SPRING_PRESETS[preset].label}
      </button>
    </div>
  );
};
