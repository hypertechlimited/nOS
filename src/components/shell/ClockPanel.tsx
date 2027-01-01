import React, { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  CalendarDays,
  Clock3,
  Globe,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Watch,
} from 'lucide-react';
import { adToBs, formatBsDate } from '../../lib/bsDate';
import {
  TIMEZONE_GROUPS,
  filterTimezones,
  formatRelativeTimezoneDiff,
  formatZoneCity,
  getAllTimezones,
  getTimezoneOffsetInfo,
  type TimezoneGroupId,
} from '../../lib/timezones';
import { formatDurationClock, timerService } from '../../services/timerService';
import { OsSwitch } from '../ui/ExpressiveControls';
import { DEFAULT_LOCALE, type AppId, type UserSettings, type WindowLaunchArgs } from '../../types/os';

interface ClockPanelProps {
  now: Date;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs) => void;
}

function formatMs(ms: number): string {
  const totalTenths = Math.floor(Math.max(0, ms) / 100);
  const tenths = totalTenths % 10;
  const secs = Math.floor(totalTenths / 10) % 60;
  const mins = Math.floor(totalTenths / 600);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const ClockPanel: React.FC<ClockPanelProps> = ({
  now,
  settings,
  onUpdateSettings,
  onOpenApp,
}) => {
  const [tab, setTab] = useState<'timer' | 'stopwatch' | 'alarms' | 'regions'>('timer');
  const [state, setState] = useState(() => timerService.getState());
  const [alarmTime, setAlarmTime] = useState('09:00');
  const [alarmLabel, setAlarmLabel] = useState('');
  const [regionGroup, setRegionGroup] = useState<TimezoneGroupId>('all');
  const [regionQuery, setRegionQuery] = useState('');

  const locale = settings.locale || DEFAULT_LOCALE;
  const tzOpt = locale.region === 'local' ? undefined : locale.region;

  useEffect(() => {
    return timerService.subscribe(() => setState(timerService.getState()));
  }, []);

  const allTimezones = useMemo(() => getAllTimezones(now), [now.getMinutes()]);
  const filteredTimezones = useMemo(
    () => filterTimezones(allTimezones, regionGroup, regionQuery),
    [allTimezones, regionGroup, regionQuery]
  );

  const bsToday = useMemo(() => adToBs(now, tzOpt), [now, tzOpt]);

  const weekDays = useMemo(() => {
    const start = new Date(now);
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const bs = adToBs(d, tzOpt);
      return {
        label: d.toLocaleDateString([], { weekday: 'narrow' }),
        date: d.getDate(),
        bsDay: bs?.day,
        isToday: d.toDateString() === now.toDateString(),
      };
    });
  }, [now, tzOpt]);

  const updateLocale = (patch: Partial<typeof DEFAULT_LOCALE>) => {
    void onUpdateSettings({
      locale: { ...locale, ...patch },
    });
  };

  const progress =
    state.countdownTotalSec > 0
      ? Math.round(((state.countdownTotalSec - state.countdownRemainingSec) / state.countdownTotalSec) * 100)
      : 0;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[75] mx-auto max-h-[calc(100vh-76px)] w-auto max-w-[348px] overflow-y-auto overscroll-contain rounded-2xl p-3.5 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-84 sm:max-w-[94vw]"
    >
      {/* Dual AD + BS Date & Week Strip */}
      <div className="border-b border-[var(--nos-border)] pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-[var(--nos-text)]">
              {now.toLocaleDateString([], {
                timeZone: tzOpt,
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </div>
            {bsToday && (
              <div className="mt-0.5 text-[11px] font-medium text-[var(--nos-primary)]">
                {formatBsDate(bsToday)} BS · {bsToday.weekday}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenApp('clock')}
              className="nos-btn px-2 py-1 text-[10px]"
              title="Open Clock App"
            >
              <Clock3 className="h-3 w-3 text-[var(--nos-primary)]" />
              Clock
            </button>
            <button
              type="button"
              onClick={() => onOpenApp('calendar')}
              className="nos-btn px-2 py-1 text-[10px]"
              title="Open Full Calendar (AD + BS)"
            >
              <CalendarDays className="h-3 w-3 text-[var(--nos-primary)]" />
              Cal
            </button>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-7 gap-1 text-center">
          {weekDays.map((d, idx) => (
            <div
              key={idx}
              className={`rounded-lg py-1 ${
                d.isToday
                  ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] font-semibold'
                  : 'text-[var(--nos-muted)]'
              }`}
            >
              <div className="text-[10px] opacity-80">{d.label}</div>
              <div className="font-mono-tabular text-[11px]">{d.date}</div>
              {locale.showBsDate && d.bsDay && (
                <div className="font-mono-tabular text-[9px] opacity-75">{d.bsDay}</div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-1">
        {(
          [
            ['timer', 'Timer', Timer],
            ['stopwatch', 'Watch', Watch],
            ['alarms', 'Alarms', AlarmClock],
            ['regions', 'Regions', Globe],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[10px] font-medium transition-colors ${
              tab === id
                ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] font-semibold'
                : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
            }`}
          >
            <Icon className="h-3 w-3" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'timer' && (
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-3 text-center">
            <div className="text-[11px] text-[var(--nos-muted)]">{state.countdownLabel}</div>
            <div className="font-mono-tabular mt-1 text-3xl font-semibold tracking-tight text-[var(--nos-text)]">
              {formatDurationClock(state.countdownRemainingSec)}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--nos-border)]">
              <div className="h-full bg-[var(--nos-primary)] transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {[
              [5, '5m Break'],
              [15, '15m Sprint'],
              [25, '25m Focus'],
              [45, '45m Deep'],
            ].map(([mins, lbl]) => (
              <button
                key={mins}
                type="button"
                onClick={() => timerService.setCountdownPreset(Number(mins), String(lbl))}
                className="nos-btn py-1.5 text-[11px] font-mono-tabular"
              >
                {mins}m
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                state.countdownRunning ? timerService.pauseCountdown() : timerService.startCountdown()
              }
              className="nos-btn nos-btn-primary flex-1 text-xs"
            >
              {state.countdownRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {state.countdownRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => timerService.resetCountdown()}
              className="nos-btn px-3 text-xs"
              title="Reset timer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {tab === 'stopwatch' && (
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-3 text-center">
            <div className="font-mono-tabular text-3xl font-semibold tracking-tight text-[var(--nos-text)]">
              {formatMs(state.stopwatchElapsedMs)}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                state.stopwatchRunning ? timerService.pauseStopwatch() : timerService.startStopwatch()
              }
              className="nos-btn nos-btn-primary flex-1 text-xs"
            >
              {state.stopwatchRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {state.stopwatchRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              disabled={!state.stopwatchRunning}
              onClick={() => timerService.lapStopwatch()}
              className="nos-btn px-3 text-xs"
            >
              Lap
            </button>
            <button
              type="button"
              onClick={() => timerService.resetStopwatch()}
              className="nos-btn px-3 text-xs"
              title="Reset stopwatch"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {state.stopwatchLaps.length > 0 && (
            <div className="max-h-28 space-y-1 overflow-y-auto border-t border-[var(--nos-border)] pt-2">
              {state.stopwatchLaps.map((lap, idx) => (
                <div key={idx} className="flex items-center justify-between text-[11px] font-mono-tabular">
                  <span className="text-[var(--nos-muted)]">Lap {state.stopwatchLaps.length - idx}</span>
                  <span>{formatMs(lap)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'alarms' && (
        <div className="mt-3 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              timerService.addAlarm(alarmTime, alarmLabel || 'Reminder');
              setAlarmLabel('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="time"
              value={alarmTime}
              onChange={(e) => setAlarmTime(e.target.value)}
              className="nos-input w-24 py-1.5 text-xs font-mono-tabular"
            />
            <input
              type="text"
              value={alarmLabel}
              onChange={(e) => setAlarmLabel(e.target.value)}
              placeholder="Label…"
              className="nos-input flex-1 py-1.5 text-xs"
            />
            <button type="submit" className="nos-btn nos-btn-primary py-1.5 px-2.5" title="Add Alarm">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>

          <div className="max-h-36 space-y-1.5 overflow-y-auto">
            {state.alarms.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-[var(--nos-muted)]">No alarms scheduled.</p>
            ) : (
              state.alarms.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2.5 py-2"
                >
                  <div>
                    <div className="font-mono-tabular text-xs font-semibold text-[var(--nos-text)]">{a.time}</div>
                    <div className="text-[11px] text-[var(--nos-muted)]">{a.label}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <OsSwitch
                      size="sm"
                      checked={a.enabled}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel={`Toggle alarm ${a.time}`}
                      onChange={() => timerService.toggleAlarm(a.id)}
                    />
                    <button
                      type="button"
                      onClick={() => timerService.removeAlarm(a.id)}
                      className="rounded-lg p-1 text-[var(--nos-muted)] hover:text-red-400"
                      title="Delete alarm"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'regions' && (
        <div className="mt-3 space-y-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Active Region ({allTimezones.length + 1} Zones)
              </label>
              <span className="font-mono-tabular text-[10px] text-[var(--nos-primary)]">
                {getTimezoneOffsetInfo(locale.region, now).offsetLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={regionGroup}
                onChange={(e) => setRegionGroup(e.target.value as TimezoneGroupId)}
                aria-label="Filter timezone continent"
                className="nos-input py-1.5 text-[11px]"
              >
                {TIMEZONE_GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={regionQuery}
                onChange={(e) => setRegionQuery(e.target.value)}
                placeholder="Filter city/zone…"
                aria-label="Filter timezones"
                className="nos-input py-1.5 text-[11px]"
              />
            </div>
            <select
              value={locale.region}
              onChange={(e) => updateLocale({ region: e.target.value })}
              aria-label="Select primary timezone"
              className="nos-input py-1.5 text-xs"
            >
              <option value="local">
                System Local ({getTimezoneOffsetInfo('local', now).offsetLabel})
              </option>
              {!filteredTimezones.some((z) => z.id === locale.region) && locale.region !== 'local' && (
                <option value={locale.region}>{locale.region}</option>
              )}
              {filteredTimezones.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => updateLocale({ hour12: !locale.hour12 })}
              className={`nos-btn py-1.5 text-[10px] ${locale.hour12 ? 'nos-btn-primary' : ''}`}
            >
              {locale.hour12 ? '12h AM/PM' : '24h Clock'}
            </button>
            <button
              type="button"
              onClick={() => updateLocale({ showSeconds: !locale.showSeconds })}
              className={`nos-btn py-1.5 text-[10px] ${locale.showSeconds ? 'nos-btn-primary' : ''}`}
            >
              Seconds
            </button>
            <button
              type="button"
              onClick={() => updateLocale({ showBsDate: !locale.showBsDate })}
              className={`nos-btn py-1.5 text-[10px] ${locale.showBsDate ? 'nos-btn-primary' : ''}`}
            >
              BS Date
            </button>
          </div>

          <div className="border-t border-[var(--nos-border)] pt-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                World Clocks
              </span>
              <button
                type="button"
                onClick={() => onOpenApp('settings', { tab: 'region' })}
                className="text-[10px] font-medium text-[var(--nos-primary)] hover:underline"
              >
                All Regions
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {locale.worldClocks.slice(0, 4).map((tz) => {
                let timeStr = '--:--';
                let dateStr = '';
                try {
                  timeStr = now.toLocaleTimeString([], {
                    timeZone: tz,
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: locale.hour12,
                  });
                  dateStr = now.toLocaleDateString([], { timeZone: tz, weekday: 'short' });
                } catch {
                  // ignore invalid tz
                }
                return (
                  <div
                    key={tz}
                    className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2.5 py-1.5"
                  >
                    <div className="truncate text-[10px] text-[var(--nos-muted)]">
                      {formatZoneCity(tz)} · {dateStr}
                    </div>
                    <div className="font-mono-tabular mt-0.5 flex items-baseline justify-between gap-1">
                      <span className="text-xs font-semibold text-[var(--nos-text)]">{timeStr}</span>
                      <span className="text-[9.5px] text-[var(--nos-muted)]">
                        {formatRelativeTimezoneDiff(tz, locale.region, now)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
