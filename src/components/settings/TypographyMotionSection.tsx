import React from 'react';
import { BatteryCharging, Cpu, Leaf, PanelBottomClose, Sparkles, Type, Zap } from 'lucide-react';
import { FONT_SIZE_PRESETS } from '../../lib/securityPolicy';
import { nativeKernel } from '../../services/kernel';
import { platformHal } from '../../services/hal';
import {
  DEFAULT_APP_FONT_SIZES,
  type AppFontSizes,
  type FontSizePreset,
  type KernelPowerProfile,
  type UserSettings,
  type WindowAnimationPreset,
  type WindowCloseAnimation,
} from '../../types/os';
import { OsSegmented, OsSlider, OsSwitch } from '../ui/ExpressiveControls';

interface TypographyMotionSectionProps {
  settings: UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
}

const ANIM_OPTIONS: Array<{ id: WindowAnimationPreset; label: string }> = [
  { id: 'spring', label: 'Spring' },
  { id: 'glass', label: 'Glass Blur' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'instant', label: 'Instant' },
];

const CLOSE_ANIM_OPTIONS: Array<{ id: WindowCloseAnimation; label: string }> = [
  { id: 'genie', label: 'Genie to Dock' },
  { id: 'scale', label: 'Scale Down' },
];

const POWER_PROFILE_CARDS: Array<{
  id: KernelPowerProfile;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'eco', label: 'Eco', desc: '5000ms tick · Cool & quiet', icon: Leaf },
  { id: 'balanced', label: 'Balanced', desc: '1500ms tick · Daily default', icon: Cpu },
  { id: 'performance', label: 'Performance', desc: '500ms tick · Max responsiveness', icon: Zap },
];

export const TypographyMotionSection: React.FC<TypographyMotionSectionProps> = ({
  settings,
  updateSettings,
}) => {
  const fontPreset: FontSizePreset = settings.fontSizePreset || 'md';
  const presetIndex = Math.max(0, FONT_SIZE_PRESETS.findIndex((p) => p.id === fontPreset));
  const appFonts: AppFontSizes = { ...DEFAULT_APP_FONT_SIZES, ...(settings.appFontSizes || {}) };
  const windowAnim: WindowAnimationPreset = settings.windowAnimation || 'spring';
  const closeAnim: WindowCloseAnimation = settings.windowCloseAnimation || 'genie';
  const powerProfile: KernelPowerProfile = settings.powerProfile || nativeKernel.getPowerProfile();
  const autoEco = settings.autoEcoEnabled !== false;
  const threshold = settings.autoEcoThresholdPercent ?? 20;
  const wakeSupported = platformHal.power.isWakeLockSupported();
  const [wakeActive, setWakeActive] = React.useState(() => platformHal.power.isWakeLockActive());

  React.useEffect(() => {
    return platformHal.subscribe(() => setWakeActive(platformHal.power.isWakeLockActive()));
  }, []);

  return (
    <div className="space-y-4 text-xs">
      {/* Global Font Size Slider (XS–XXL) */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <Type className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Global Font Size (XS – XXL)</span>
          </div>
          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-primary)]">
            {FONT_SIZE_PRESETS[presetIndex].label} · {FONT_SIZE_PRESETS[presetIndex].percent}%
          </span>
        </div>

        <OsSlider
          min={0}
          max={FONT_SIZE_PRESETS.length - 1}
          step={1}
          value={presetIndex}
          onChange={(idx) => {
            const p = FONT_SIZE_PRESETS[Math.round(idx)] || FONT_SIZE_PRESETS[2];
            void updateSettings({ fontSizePreset: p.id });
          }}
          ariaLabel="Global Font Size Preset"
        />

        <div className="flex justify-between px-0.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
          {FONT_SIZE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => void updateSettings({ fontSizePreset: p.id })}
              className={`rounded px-1.5 py-0.5 transition ${
                fontPreset === p.id
                  ? 'bg-[var(--nos-primary)]/20 font-semibold text-[var(--nos-primary)]'
                  : 'hover:text-[var(--nos-text)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Per-App Font Presets */}
        <div className="grid gap-3 border-t border-[var(--nos-border)] pt-3 sm:grid-cols-3">
          {(
            [
              ['terminal', 'Terminal', 10, 20],
              ['editor', 'Textpad', 10, 22],
              ['reader', 'Reader', 11, 22],
            ] as const
          ).map(([key, label, min, max]) => (
            <div key={key} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium">{label}</span>
                <span className="font-mono-tabular text-[var(--nos-muted)]">{appFonts[key]}px</span>
              </div>
              <OsSlider
                min={min}
                max={max}
                step={1}
                value={appFonts[key]}
                onChange={(val) =>
                  void updateSettings({
                    appFontSizes: { ...appFonts, [key]: Math.round(val) },
                  })
                }
                ariaLabel={`${label} font size`}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Window Opening & Motion Presets */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4 text-[var(--nos-primary)]" />
          <span>Window Opening Animations</span>
        </div>
        <OsSegmented
          options={ANIM_OPTIONS}
          value={windowAnim}
          onChange={(next) => void updateSettings({ windowAnimation: next })}
        />
        <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-3">
          <div className="text-[11px] font-medium text-[var(--nos-muted)]">Window Closing Animation</div>
          <OsSegmented
            options={CLOSE_ANIM_OPTIONS}
            value={closeAnim}
            onChange={(next) => void updateSettings({ windowCloseAnimation: next })}
          />
        </div>
        <OsSwitch
          checked={settings.ecoAutoMinimalMotion !== false}
          reducedMotion={settings.reducedMotion}
          label="Auto-switch to Minimal motion in Eco mode"
          description="Saves GPU frames automatically when power profile drops to Eco."
          onChange={(next) => void updateSettings({ ecoAutoMinimalMotion: next })}
        />
      </div>

      {/* Collapsible Shell & Focus Ergonomics */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 font-semibold">
          <PanelBottomClose className="h-4 w-4 text-[var(--nos-primary)]" />
          <span>Shell Collapse &amp; Focus Mode</span>
        </div>
        <OsSwitch
          checked={Boolean(settings.dockAutoCollapse)}
          reducedMotion={settings.reducedMotion}
          label="Auto-Collapse Dock"
          description="Hides the dock to a slim bottom strip until hovered or focused."
          onChange={(next) => void updateSettings({ dockAutoCollapse: next })}
        />
        <OsSwitch
          checked={Boolean(settings.focusTopBar)}
          reducedMotion={settings.reducedMotion}
          label="Compact Top Bar Focus Mode"
          description="Shrinks top bar height for maximum workspace canvas."
          onChange={(next) => void updateSettings({ focusTopBar: next })}
        />
      </div>

      {/* Power Mode & Battery Configuration */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <BatteryCharging className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Power Mode &amp; Battery Automation</span>
          </div>
          <span className="font-mono-tabular text-[10.5px] uppercase text-[var(--nos-primary)]">
            {powerProfile}
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {POWER_PROFILE_CARDS.map((card) => {
            const Icon = card.icon;
            const active = powerProfile === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  nativeKernel.setPowerProfile(card.id);
                  void updateSettings({ powerProfile: card.id });
                }}
                className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition ${
                  active
                    ? 'border-[var(--nos-primary)]/60 bg-[var(--nos-primary)]/18 text-[var(--nos-text)]'
                    : 'border-[var(--nos-border)] bg-white/[0.02] text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-[var(--nos-text)]">
                  <Icon className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                  <span>{card.label}</span>
                </div>
                <span className="text-[10px] leading-snug">{card.desc}</span>
              </button>
            );
          })}
        </div>

        <OsSwitch
          checked={settings.ecoReduceBlur !== false}
          reducedMotion={settings.reducedMotion}
          label="Reduce glass blur in Eco mode"
          description="Caps backdrop blur to 8px in Eco mode to keep GPU load and heat low."
          onChange={(next) => void updateSettings({ ecoReduceBlur: next })}
        />
        <OsSwitch
          checked={autoEco}
          reducedMotion={settings.reducedMotion}
          label="Switch to Eco automatically on low battery"
          description="Applies 5000ms scheduler cadence when discharging below threshold."
          onChange={(next) => void updateSettings({ autoEcoEnabled: next })}
        />
        {autoEco && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--nos-muted)]">
              <span>Eco trigger threshold</span>
              <span className="font-mono-tabular text-[var(--nos-text)]">≤ {threshold}%</span>
            </div>
            <OsSlider
              min={5}
              max={50}
              step={5}
              value={threshold}
              onChange={(val) => void updateSettings({ autoEcoThresholdPercent: Math.round(val) })}
              ariaLabel="Low battery auto-Eco threshold"
            />
          </div>
        )}
        <OsSwitch
          checked={settings.ecoAutoHibernateIdle !== false}
          reducedMotion={settings.reducedMotion}
          label="Auto-hibernate idle apps on low battery"
          description="Reclaims memory pages from sleeping windows when Auto-Eco triggers."
          onChange={(next) => void updateSettings({ ecoAutoHibernateIdle: next })}
        />
        <OsSwitch
          checked={settings.autoRestoreBalancedOnAC !== false}
          reducedMotion={settings.reducedMotion}
          label="Restore previous mode when plugged in"
          description="Leaves Eco automatically once charging resumes or battery recovers."
          onChange={(next) => void updateSettings({ autoRestoreBalancedOnAC: next })}
        />
        <OsSwitch
          checked={wakeActive}
          disabled={!wakeSupported}
          reducedMotion={settings.reducedMotion}
          label="Keep Screen Awake (Wake Lock)"
          description={
            wakeSupported
              ? 'Prevents the display from sleeping during long builds or presentations.'
              : 'Screen Wake Lock API is not exposed by this browser host.'
          }
          onChange={(next) => {
            void platformHal.power.setWakeLock(next).catch(() => {});
          }}
        />
      </div>
    </div>
  );
};
