import React, { useEffect, useState } from 'react';
import {
  Battery,
  BatteryCharging,
  BatteryLow,
  BatteryWarning,
  Cpu,
  Leaf,
  Plug,
  Sun,
  Zap,
} from 'lucide-react';
import { batteryService, formatBatteryDuration } from '../services/batteryService';
import { platformHal } from '../services/hal';
import { nativeKernel } from '../services/kernel';
import type { KernelPowerProfile } from '../types/os';

const POWER_MODES: Array<{ id: KernelPowerProfile; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'eco', label: 'Eco', icon: Leaf },
  { id: 'balanced', label: 'Bal', icon: Cpu },
  { id: 'performance', label: 'Perf', icon: Zap },
];

interface BatteryWidgetProps {
  onSelectProfile?: (profile: KernelPowerProfile) => void;
}

export const BatteryWidget: React.FC<BatteryWidgetProps> = ({ onSelectProfile }) => {
  const [open, setOpen] = useState(false);
  const [wakeActive, setWakeActive] = useState(() => platformHal.power.isWakeLockActive());
  const [info, setInfo] = useState(() => batteryService.getSnapshot());
  const [powerProfile, setPowerProfile] = useState<KernelPowerProfile>(() => nativeKernel.getPowerProfile());
  const wakeSupported = platformHal.power.isWakeLockSupported();

  useEffect(() => {
    const u1 = platformHal.subscribe(() => setWakeActive(platformHal.power.isWakeLockActive()));
    const u2 = batteryService.subscribe(() => setInfo(batteryService.getSnapshot()));
    const u3 = nativeKernel.subscribe(() => setPowerProfile(nativeKernel.getPowerProfile()));
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const pct = info.levelPercent;
  const isCritical = pct !== null && pct <= 15 && !info.charging;
  const isLow = pct !== null && pct <= 30 && !info.charging;

  const renderIcon = () => {
    if (!info.supported || pct === null) {
      return <Plug className={`h-3.5 w-3.5 ${wakeActive ? 'text-amber-400' : 'opacity-75'}`} />;
    }
    if (info.charging) return <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />;
    if (isCritical) return <BatteryWarning className="h-3.5 w-3.5 text-red-400" />;
    if (isLow) return <BatteryLow className="h-3.5 w-3.5 text-amber-400" />;
    return <Battery className="h-3.5 w-3.5 text-[var(--nos-text)]" />;
  };

  const etaCharge = formatBatteryDuration(info.chargingTime);
  const etaDischarge = formatBatteryDuration(info.dischargingTime);

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1 rounded-lg px-1.5 sm:px-2 text-[11px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
        title={
          info.supported && pct !== null
            ? `Battery: ${pct}% (${info.charging ? 'Charging' : 'On Battery'}) · ${powerProfile.toUpperCase()}`
            : `Power & Screen Wake Lock · ${powerProfile.toUpperCase()}`
        }
        aria-label="Battery and Power status"
      >
        {renderIcon()}
        {info.supported && pct !== null ? (
          <span
            className={`font-mono-tabular text-[10.5px] font-medium ${
              isCritical ? 'text-red-300' : isLow ? 'text-amber-200' : 'text-[var(--nos-text)]'
            }`}
          >
            {pct}%
          </span>
        ) : (
          <span className="hidden sm:inline font-mono-tabular text-[10px] uppercase opacity-75">
            {powerProfile === 'performance' ? 'Perf' : powerProfile === 'eco' ? 'Eco' : 'AC'}
          </span>
        )}
      </button>

      {open && (
        <div className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[75] mx-auto w-auto max-w-[292px] rounded-2xl p-3 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-68">
          <div className="flex items-center justify-between border-b border-[var(--nos-border)] pb-2">
            <span className="font-semibold text-[var(--nos-text)]">Power &amp; Battery</span>
            <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
              {info.supported && pct !== null ? `${pct}%` : 'AC / Host'}
            </span>
          </div>

          {info.supported && pct !== null ? (
            <div className="mt-2.5 space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all ${
                    info.charging
                      ? 'bg-emerald-400'
                      : isCritical
                      ? 'bg-red-400'
                      : isLow
                      ? 'bg-amber-400'
                      : 'bg-[var(--nos-primary)]'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--nos-muted)]">
                <span>Source</span>
                <span className="font-medium text-[var(--nos-text)]">
                  {info.charging ? 'AC Adapter' : 'Battery'}
                </span>
              </div>
              {info.charging && etaCharge && (
                <div className="flex items-center justify-between text-[11px] text-[var(--nos-muted)]">
                  <span>Time to full</span>
                  <span className="font-mono-tabular text-emerald-300">{etaCharge}</span>
                </div>
              )}
              {!info.charging && etaDischarge && (
                <div className="flex items-center justify-between text-[11px] text-[var(--nos-muted)]">
                  <span>Est. remaining</span>
                  <span className="font-mono-tabular text-[var(--nos-text)]">{etaDischarge}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--nos-muted)]">
              Live battery telemetry appears when exposed by the host browser; AC power mode stays active.
            </p>
          )}

          {/* Power Mode Selector */}
          <div className="mt-3 border-t border-[var(--nos-border)] pt-2.5">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
              Power Mode
            </div>
            <div className="grid grid-cols-3 gap-1">
              {POWER_MODES.map((m) => {
                const Icon = m.icon;
                const active = powerProfile === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      nativeKernel.setPowerProfile(m.id);
                      onSelectProfile?.(m.id);
                    }}
                    className={`flex flex-col items-center gap-0.5 rounded-xl border py-1.5 text-[10px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--nos-primary)]/60 bg-[var(--nos-primary)]/20 text-[var(--nos-text)]'
                        : 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-2.5 border-t border-[var(--nos-border)] pt-2.5">
            <button
              type="button"
              disabled={!wakeSupported}
              onClick={() => void platformHal.power.setWakeLock(!wakeActive).catch(() => {})}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[11px] transition-colors ${
                wakeActive
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                  : 'bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)] text-[var(--nos-text)]'
              } disabled:opacity-45`}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Sun className="h-3.5 w-3.5" />
                Keep Screen Awake
              </span>
              <span className="font-mono-tabular text-[10px]">
                {!wakeSupported ? 'N/A' : wakeActive ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
