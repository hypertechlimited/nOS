import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  Globe,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Timer,
  Trash2,
  Watch,
} from 'lucide-react';
import { adToBs, formatBsDate } from '../lib/bsDate';
import { stepSpring, type SpringPresetId } from '../lib/physics';
import {
  TIMEZONE_GROUPS,
  filterTimezones,
  formatRelativeTimezoneDiff,
  formatZoneCity,
  getAllTimezones,
  getTimezoneOffsetInfo,
  type TimezoneGroupId,
} from '../lib/timezones';
import { formatDurationClock, timerService } from '../services/timerService';
import { OsSlider, OsSwitch } from '../components/ui/ExpressiveControls';
import { DEFAULT_LOCALE, type AppRuntimeProps } from '../types/os';

type ClockTab = 'world' | 'alarms' | 'timer' | 'stopwatch';

function formatMs(ms: number): string {
  const totalTenths = Math.floor(Math.max(0, ms) / 100);
  const tenths = totalTenths % 10;
  const secs = Math.floor(totalTenths / 10) % 60;
  const mins = Math.floor(totalTenths / 600);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const ClockApp: React.FC<AppRuntimeProps> = ({
  args,
  settings,
  layoutMode,
  updateSettings,
  openApp,
  notify,
  playSound,
}) => {
  const initialTab: ClockTab =
    args?.tab === 'alarms' || args?.tab === 'timer' || args?.tab === 'stopwatch' || args?.tab === 'world'
      ? args.tab
      : 'world';
  const [tab, setTab] = useState<ClockTab>(initialTab);
  const [now, setNow] = useState(() => new Date());
  const [springSecAngle, setSpringSecAngle] = useState(() => new Date().getSeconds() * 6);
  const [timerState, setTimerState] = useState(() => timerService.getState());
  const [alarmTime, setAlarmTime] = useState('07:30');
  const [alarmLabel, setAlarmLabel] = useState('');
  const [customMinutes, setCustomMinutes] = useState('10');
  const [regionGroup, setRegionGroup] = useState<TimezoneGroupId>('all');
  const [regionQuery, setRegionQuery] = useState('');
  const [plannerOffsetHours, setPlannerOffsetHours] = useState(0);

  const springRef = useRef({ value: new Date().getSeconds() * 6, velocity: 0 });
  const secTurnOffsetRef = useRef(0);
  const prevSecRef = useRef(new Date().getSeconds());

  const locale = settings.locale || DEFAULT_LOCALE;
  const tzOpt = locale.region === 'local' ? undefined : locale.region;
  const preset: SpringPresetId = settings.physicsPreset || 'expressive';
  const isMobile = layoutMode === 'mobile';

  useEffect(() => {
    if (args?.tab === 'world' || args?.tab === 'alarms' || args?.tab === 'timer' || args?.tab === 'stopwatch') {
      setTab(args.tab);
    }
  }, [args?.tab]);

  useEffect(() => {
    return timerService.subscribe(() => setTimerState(timerService.getState()));
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Expressive spring-driven second hand when motion is enabled
  useEffect(() => {
    if (settings.reducedMotion) {
      setSpringSecAngle(now.getSeconds() * 6);
      return;
    }
    let raf = 0;
    let lastTs = performance.now();
    const syncToCurrentSecond = () => {
      const d = new Date();
      const s = d.getSeconds();
      const angle = secTurnOffsetRef.current + s * 6 + (d.getMilliseconds() / 1000) * 6;
      prevSecRef.current = s;
      springRef.current = { value: angle, velocity: 0 };
      setSpringSecAngle(angle);
      lastTs = performance.now();
    };
    const handleVisibility = () => {
      if (!document.hidden) syncToCurrentSecond();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const tick = (ts: number) => {
      if (document.hidden) {
        lastTs = ts;
        raf = requestAnimationFrame(tick);
        return;
      }
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      const d = new Date();
      const s = d.getSeconds();
      if (s < prevSecRef.current) {
        secTurnOffsetRef.current += 360;
      }
      prevSecRef.current = s;
      const targetAngle = secTurnOffsetRef.current + s * 6 + (d.getMilliseconds() / 1000) * 6;
      const next = stepSpring(springRef.current, targetAngle, preset, dt);
      springRef.current = next;
      setSpringSecAngle(next.value);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [settings.reducedMotion, preset]); // eslint-disable-line react-hooks/exhaustive-deps

  const zonedTimeParts = useMemo(() => {
    try {
      const fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone: tzOpt,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
      return {
        hours: Number(parts.hour || now.getHours()) % 12,
        minutes: Number(parts.minute || now.getMinutes()),
        seconds: Number(parts.second || now.getSeconds()),
      };
    } catch {
      return { hours: now.getHours() % 12, minutes: now.getMinutes(), seconds: now.getSeconds() };
    }
  }, [now, tzOpt]);

  const hourAngle = zonedTimeParts.hours * 30 + zonedTimeParts.minutes * 0.5;
  const minuteAngle = zonedTimeParts.minutes * 6 + zonedTimeParts.seconds * 0.1;

  const digitalTime = useMemo(() => {
    try {
      return now.toLocaleTimeString([], {
        timeZone: tzOpt,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: locale.hour12,
      });
    } catch {
      return now.toLocaleTimeString();
    }
  }, [now, tzOpt, locale.hour12]);

  const bsToday = useMemo(() => adToBs(now, tzOpt), [now, tzOpt]);
  const allTimezones = useMemo(() => getAllTimezones(now), [now.getMinutes()]);
  const filteredTimezones = useMemo(
    () => filterTimezones(allTimezones, regionGroup, regionQuery),
    [allTimezones, regionGroup, regionQuery]
  );
  const plannerDate = useMemo(
    () => new Date(now.getTime() + plannerOffsetHours * 3_600_000),
    [now, plannerOffsetHours]
  );

  const toggleWorldClock = (tz: string) => {
    const exists = locale.worldClocks.includes(tz);
    const next = exists ? locale.worldClocks.filter((z) => z !== tz) : [...locale.worldClocks, tz];
    void updateSettings({ locale: { ...locale, worldClocks: next } });
    playSound('click');
  };

  const countdownProgress =
    timerState.countdownTotalSec > 0
      ? Math.max(0, Math.min(1, timerState.countdownRemainingSec / timerState.countdownTotalSec))
      : 0;
  const ringR = 54;
  const ringC = 2 * Math.PI * ringR;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs md:flex-row">
      {/* Left Horological Dial Column */}
      <aside className="flex shrink-0 flex-col items-center justify-between border-b border-[var(--nos-border)] bg-[var(--nos-fill)] p-4 md:w-60 md:border-b-0 md:border-r">
        <div className="flex flex-col items-center text-center">
          <div className="relative h-44 w-44 transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] hover:scale-[1.03]">
            <svg viewBox="0 0 220 220" className="h-full w-full drop-shadow-lg">
              <defs>
                <radialGradient id="dialBg" cx="50%" cy="42%" r="60%">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.09)" />
                  <stop offset="100%" stopColor="rgba(4,9,18,0.55)" />
                </radialGradient>
              </defs>
              <circle
                cx="110"
                cy="110"
                r="102"
                fill="url(#dialBg)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="2"
              />
              {Array.from({ length: 60 }, (_, idx) => {
                const isMajor = idx % 5 === 0;
                const a = (idx * 6 * Math.PI) / 180;
                const rOuter = 94;
                const rInner = isMajor ? 83 : 89;
                return (
                  <line
                    key={idx}
                    x1={110 + Math.sin(a) * rInner}
                    y1={110 - Math.cos(a) * rInner}
                    x2={110 + Math.sin(a) * rOuter}
                    y2={110 - Math.cos(a) * rOuter}
                    stroke={isMajor ? 'rgba(238,243,251,0.8)' : 'rgba(238,243,251,0.22)'}
                    strokeWidth={isMajor ? 2.2 : 1}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Hour Hand */}
              <g transform={`rotate(${hourAngle} 110 110)`}>
                <line
                  x1="110"
                  y1="122"
                  x2="110"
                  y2="60"
                  stroke="#eef3fb"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
              </g>
              {/* Minute Hand */}
              <g transform={`rotate(${minuteAngle} 110 110)`}>
                <line
                  x1="110"
                  y1="124"
                  x2="110"
                  y2="36"
                  stroke="#cbd5e1"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </g>
              {/* Spring-Animated Second Hand */}
              <g transform={`rotate(${springSecAngle} 110 110)`}>
                <line
                  x1="110"
                  y1="130"
                  x2="110"
                  y2="28"
                  stroke="var(--nos-primary)"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
                <circle cx="110" cy="110" r="4.5" fill="var(--nos-primary)" />
              </g>
              <circle cx="110" cy="110" r="2" fill="#06101f" />
            </svg>
          </div>

          <div className="font-mono-tabular mt-2 text-2xl font-semibold tracking-tight text-[var(--nos-text)]">
            {digitalTime}
          </div>
          <div className="mt-1 text-[11px] text-[var(--nos-muted)]">
            {now.toLocaleDateString([], {
              timeZone: tzOpt,
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
          {locale.showBsDate && bsToday && (
            <div className="mt-0.5 text-[11px] font-medium text-[var(--nos-primary)]">
              {formatBsDate(bsToday)} BS · {bsToday.weekday}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => openApp('settings', { tab: 'region' })}
          className="nos-btn mt-3 w-full py-1.5 text-[11px] whitespace-nowrap"
        >
          <Settings className="h-3.5 w-3.5 shrink-0" />
          Date &amp; Time Settings
        </button>
      </aside>

      {/* Right Multi-Mode Pane */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2 overflow-x-auto">
          {(
            [
              ['world', 'World Clocks', Globe],
              ['alarms', 'Alarms', AlarmClock],
              ['timer', 'Timer', Timer],
              ['stopwatch', 'Stopwatch', Watch],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                playSound('click');
              }}
              className={`nos-btn shrink-0 whitespace-nowrap py-1 px-2.5 text-[11px] ${
                tab === id ? 'nos-btn-primary' : ''
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {tab === 'world' && (
            <div className="space-y-4">
              {/* Timezone Meeting Offset Slider */}
              <div className="rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--nos-text)]">
                    Global Meeting Time Offset ({plannerOffsetHours === 0 ? 'Live Now' : `${plannerOffsetHours > 0 ? '+' : ''}${plannerOffsetHours}h`})
                  </span>
                  {plannerOffsetHours !== 0 && (
                    <button
                      type="button"
                      onClick={() => setPlannerOffsetHours(0)}
                      className="text-[10.5px] font-medium text-[var(--nos-primary)] hover:underline"
                    >
                      Reset to Now
                    </button>
                  )}
                </div>
                <OsSlider
                  min={-12}
                  max={12}
                  step={0.5}
                  value={plannerOffsetHours}
                  onChange={setPlannerOffsetHours}
                  ariaLabel="Compare world clock hours"
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {locale.worldClocks.length === 0 ? (
                  <p className="col-span-full py-6 text-center text-[var(--nos-muted)]">
                    No world clocks selected yet. Search any region below to pin it.
                  </p>
                ) : (
                  locale.worldClocks.map((tz) => {
                    const offsetInfo = getTimezoneOffsetInfo(tz, plannerDate);
                    let timeStr = '--:--';
                    let dateStr = '';
                    try {
                      timeStr = plannerDate.toLocaleTimeString([], {
                        timeZone: tz,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: plannerOffsetHours === 0 && locale.showSeconds ? '2-digit' : undefined,
                        hour12: locale.hour12,
                      });
                      dateStr = plannerDate.toLocaleDateString([], {
                        timeZone: tz,
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      });
                    } catch {
                      // ignore invalid tz
                    }
                    const bsZone = adToBs(plannerDate, tz);
                    return (
                      <div
                        key={tz}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3.5 py-3"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--nos-text)]">
                            {formatZoneCity(tz)}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[var(--nos-muted)]">
                            {dateStr} · {offsetInfo.offsetLabel} · {formatRelativeTimezoneDiff(tz, locale.region, plannerDate)}
                            {bsZone ? ` · ${formatBsDate(bsZone, true)}` : ''}
                          </div>
                        </div>
                        <div className="font-mono-tabular shrink-0 text-base font-semibold text-[var(--nos-text)]">
                          {timeStr}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t border-[var(--nos-border)] pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                    All Global Regions ({filteredTimezones.length} / {allTimezones.length})
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={regionGroup}
                    onChange={(e) => setRegionGroup(e.target.value as TimezoneGroupId)}
                    aria-label="Filter continent region"
                    className="nos-input py-1.5 text-xs"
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
                    placeholder="Search any city, region, or UTC offset…"
                    aria-label="Search all world timezones"
                    className="nos-input py-1.5 text-xs"
                  />
                </div>
                <div className={`grid max-h-64 gap-1.5 overflow-y-auto overscroll-contain pr-1 ${isMobile ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {filteredTimezones.slice(0, 90).map((z) => {
                    const pinned = locale.worldClocks.includes(z.id);
                    return (
                      <div
                        key={z.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--nos-text)]">{z.city}</div>
                          <div className="font-mono-tabular truncate text-[10px] text-[var(--nos-muted)]">
                            {z.regionPath} · {z.offsetLabel}
                          </div>
                        </div>
                        <OsSwitch
                          size="sm"
                          checked={pinned}
                          reducedMotion={settings.reducedMotion}
                          ariaLabel={`Pin ${z.city}`}
                          onChange={() => toggleWorldClock(z.id)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'alarms' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  timerService.addAlarm(alarmTime, alarmLabel.trim() || 'Alarm');
                  setAlarmLabel('');
                  playSound('open');
                  notify(`Scheduled alarm for ${alarmTime}.`, 'success', 'clock');
                }}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-3"
              >
                <input
                  type="time"
                  value={alarmTime}
                  onChange={(e) => setAlarmTime(e.target.value)}
                  className="nos-input w-28 py-1.5 text-xs font-mono-tabular"
                />
                <input
                  type="text"
                  value={alarmLabel}
                  onChange={(e) => setAlarmLabel(e.target.value)}
                  placeholder="Alarm label (e.g. Standup)"
                  className="nos-input min-w-[140px] flex-1 py-1.5 text-xs"
                />
                <button type="submit" className="nos-btn nos-btn-primary shrink-0 whitespace-nowrap py-1.5 px-3 text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add Alarm
                </button>
              </form>

              <div className="space-y-2">
                {timerState.alarms.length === 0 ? (
                  <p className="py-8 text-center text-[11px] text-[var(--nos-muted)]">
                    No alarms set. Add a time above and toggle alarms live at any time.
                  </p>
                ) : (
                  timerState.alarms.map((alarm) => (
                    <div
                      key={alarm.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-tabular text-base font-semibold text-[var(--nos-text)]">
                          {alarm.time}
                        </div>
                        <div className="truncate text-[11px] text-[var(--nos-muted)]">{alarm.label}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <OsSwitch
                          size="sm"
                          checked={alarm.enabled}
                          reducedMotion={settings.reducedMotion}
                          ariaLabel={`Toggle alarm ${alarm.time}`}
                          onChange={() => {
                            timerService.toggleAlarm(alarm.id);
                            playSound('click');
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            timerService.removeAlarm(alarm.id);
                            playSound('trash');
                          }}
                          className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-red-400"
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

          {tab === 'timer' && (
            <div className="flex flex-col items-center space-y-4">
              <div className="relative flex h-36 w-36 items-center justify-center">
                <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                  <circle cx="64" cy="64" r={ringR} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="7" />
                  <circle
                    cx="64"
                    cy="64"
                    r={ringR}
                    fill="none"
                    stroke="var(--nos-primary)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={ringC}
                    strokeDashoffset={ringC * (1 - countdownProgress)}
                    className="transition-[stroke-dashoffset] duration-300"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <div className="font-mono-tabular text-2xl font-semibold text-[var(--nos-text)]">
                    {formatDurationClock(timerState.countdownRemainingSec)}
                  </div>
                  <div className="max-w-[96px] truncate text-[10px] text-[var(--nos-muted)]">
                    {timerState.countdownLabel}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-1.5">
                {[
                  [5, '5m Break'],
                  [15, '15m Sprint'],
                  [25, '25m Focus'],
                  [45, '45m Deep'],
                ].map(([mins, lbl]) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      timerService.setCountdownPreset(Number(mins), String(lbl));
                      playSound('click');
                    }}
                    className="nos-btn font-mono-tabular py-1 px-2.5 text-[11px]"
                  >
                    {mins}m
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const mins = Math.max(1, Math.min(240, Number(customMinutes) || 10));
                  timerService.setCountdownPreset(mins, `${mins}m Custom`);
                  playSound('click');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  className="nos-input w-20 py-1 text-center font-mono-tabular text-xs"
                />
                <button type="submit" className="nos-btn py-1 px-2.5 text-[11px] whitespace-nowrap">
                  Set Minutes
                </button>
              </form>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (timerState.countdownRunning) timerService.pauseCountdown();
                    else timerService.startCountdown();
                    playSound('click');
                  }}
                  className="nos-btn nos-btn-primary px-5 py-1.5 text-xs whitespace-nowrap"
                >
                  {timerState.countdownRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {timerState.countdownRunning ? 'Pause' : 'Start Timer'}
                </button>
                <button
                  type="button"
                  onClick={() => timerService.resetCountdown()}
                  className="nos-btn px-3 py-1.5 text-xs"
                  title="Reset"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {tab === 'stopwatch' && (
            <div className="flex flex-col items-center space-y-4">
              <div className="w-full rounded-2xl border border-[var(--nos-border)] bg-black/25 py-5 text-center">
                <div className="font-mono-tabular text-4xl font-semibold tracking-tight text-[var(--nos-text)]">
                  {formatMs(timerState.stopwatchElapsedMs)}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    timerState.stopwatchRunning ? timerService.pauseStopwatch() : timerService.startStopwatch()
                  }
                  className="nos-btn nos-btn-primary px-5 py-1.5 text-xs whitespace-nowrap"
                >
                  {timerState.stopwatchRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {timerState.stopwatchRunning ? 'Pause' : 'Start'}
                </button>
                <button
                  type="button"
                  disabled={!timerState.stopwatchRunning}
                  onClick={() => timerService.lapStopwatch()}
                  className="nos-btn px-3.5 py-1.5 text-xs"
                >
                  Lap
                </button>
                <button
                  type="button"
                  onClick={() => timerService.resetStopwatch()}
                  className="nos-btn px-3 py-1.5 text-xs"
                  title="Reset"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              {timerState.stopwatchLaps.length > 0 && (
                <div className="w-full max-h-44 space-y-1 overflow-y-auto rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-3">
                  {timerState.stopwatchLaps.map((lap, idx) => {
                    const prevLap = timerState.stopwatchLaps[idx + 1] ?? 0;
                    const splitDelta = Math.max(0, lap - prevLap);
                    return (
                      <div
                        key={idx}
                        className="font-mono-tabular flex items-center justify-between gap-2 border-b border-[var(--nos-border)]/50 py-1.5 text-xs last:border-b-0"
                      >
                        <span className="text-[var(--nos-muted)]">Lap {timerState.stopwatchLaps.length - idx}</span>
                        <span className="text-[11px] text-[var(--nos-primary)]">+{formatMs(splitDelta)}</span>
                        <span className="font-semibold">{formatMs(lap)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClockApp;
