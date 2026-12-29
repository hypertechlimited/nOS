import React, { useEffect, useState } from 'react';
import { Battery, BatteryCharging, BatteryLow, BatteryWarning, Plug, Sun } from 'lucide-react';
import { platformHal } from '../services/hal';

interface BatteryManagerLike extends EventTarget {
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  level: number;
}

interface BatteryTelemetry {
  supported: boolean;
  charging: boolean;
  levelPercent: number | null;
  chargingTime: number;
  dischargingTime: number;
}

function fmtDuration(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.round((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export const BatteryWidget: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [wakeActive, setWakeActive] = useState(() => platformHal.power.isWakeLockActive());
  const wakeSupported = platformHal.power.isWakeLockSupported();
  const [info, setInfo] = useState<BatteryTelemetry>({
    supported: false,
    charging: false,
    levelPercent: null,
    chargingTime: Infinity,
    dischargingTime: Infinity,
  });

  useEffect(() => {
    return platformHal.subscribe(() => {
      setWakeActive(platformHal.power.isWakeLockActive());
    });
  }, []);

  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;

    let manager: BatteryManagerLike | null = null;
    let mounted = true;

    const sync = () => {
      if (!mounted || !manager) return;
      setInfo({
        supported: true,
        charging: Boolean(manager.charging),
        levelPercent: Math.round(Math.max(0, Math.min(1, manager.level)) * 100),
        chargingTime: manager.chargingTime,
        dischargingTime: manager.dischargingTime,
      });
    };

    nav
      .getBattery()
      .then((bat) => {
        if (!mounted) return;
        manager = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
        bat.addEventListener('chargingtimechange', sync);
        bat.addEventListener('dischargingtimechange', sync);
      })
      .catch(() => {
        // Browser policy blocks Battery API inside this origin/frame
      });

    return () => {
      mounted = false;
      if (manager) {
        manager.removeEventListener('levelchange', sync);
        manager.removeEventListener('chargingchange', sync);
        manager.removeEventListener('chargingtimechange', sync);
        manager.removeEventListener('dischargingtimechange', sync);
      }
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

  const etaCharge = fmtDuration(info.chargingTime);
  const etaDischarge = fmtDuration(info.dischargingTime);

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
        title={
          info.supported && pct !== null
            ? `Battery: ${pct}% (${info.charging ? 'Charging' : 'On Battery'})`
            : 'Power & Screen Wake Lock'
        }
        aria-label="Battery and Power status"
      >
        {renderIcon()}
        {info.supported && pct !== null && (
          <span
            className={`font-mono-tabular font-medium ${
              isCritical ? 'text-red-300' : isLow ? 'text-amber-200' : 'text-[var(--nos-text)]'
            }`}
          >
            {pct}%
          </span>
        )}
      </button>

      {open && (
        <div className="nos-glass-strong absolute right-0 top-9 z-[75] w-64 rounded-2xl p-3 text-xs shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--nos-border)] pb-2">
            <span className="font-semibold text-[var(--nos-text)]">Power & HAL</span>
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
                <span>Power Source</span>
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
                  <span>Remaining</span>
                  <span className="font-mono-tabular text-[var(--nos-text)]">{etaDischarge}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--nos-muted)]">
              Battery telemetry appears when exposed by the host browser; host power stays active.
            </p>
          )}

          <div className="mt-3 border-t border-[var(--nos-border)] pt-2.5">
            <button
              type="button"
              disabled={!wakeSupported}
              onClick={() => void platformHal.power.setWakeLock(!wakeActive).catch(() => {})}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[11px] transition-colors ${
                wakeActive
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                  : 'bg-white/[0.04] hover:bg-white/10 text-[var(--nos-text)]'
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
