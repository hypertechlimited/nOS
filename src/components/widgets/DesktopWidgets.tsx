import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  CalendarDays,
  Check,
  CheckSquare,
  Clock,
  CloudSun,
  GripHorizontal,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  StickyNote,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppId,
  DesktopWidgetConfig,
  DesktopWidgetKind,
  UserSettings,
  WeatherSettings,
} from '../../types/os';
import { DEFAULT_WEATHER } from '../../types/os';
import { nativeKernel } from '../../services/kernel';
import { describeWeatherCode, formatTemp, loadWeatherForecast, type WeatherForecast } from '../../lib/weather';
import { timerService, type TimerServiceState } from '../../services/timerService';
import { nowPlayingService, type NowPlayingSnapshot } from '../../services/nowPlayingService';
import { adToBs } from '../../lib/bsDate';

export interface WidgetMeta {
  kind: DesktopWidgetKind;
  name: string;
  description: string;
  defaultX: number;
  defaultY: number;
  icon: React.ComponentType<{ className?: string }>;
}

export const WIDGET_CATALOG: WidgetMeta[] = [
  { kind: 'notes', name: 'Quick Notes', description: 'Soft sticky notes synced locally', defaultX: 980, defaultY: 24, icon: StickyNote },
  { kind: 'clock', name: 'Clock & World', description: 'Live time & dual zone readout', defaultX: 980, defaultY: 230, icon: Clock },
  { kind: 'tasks', name: 'Quick Tasks', description: 'Interactive daily checklist', defaultX: 720, defaultY: 24, icon: CheckSquare },
  { kind: 'weather', name: 'Weather', description: 'Live forecast for your city', defaultX: 720, defaultY: 240, icon: CloudSun },
  { kind: 'sysmon', name: 'Kernel Monitor', description: 'Live scheduler, memory & IPC', defaultX: 980, defaultY: 374, icon: Activity },
  { kind: 'calendar', name: 'Today & BS Date', description: 'Gregorian & Bikram Sambat card', defaultX: 720, defaultY: 318, icon: CalendarDays },
  { kind: 'timer', name: 'Focus Timer', description: 'Start/pause Pomodoro right on desktop', defaultX: 460, defaultY: 24, icon: Timer },
  { kind: 'battery', name: 'Battery & Power', description: 'Host power status & charge bar', defaultX: 460, defaultY: 170, icon: BatteryCharging },
  { kind: 'music', name: 'Now Playing', description: 'Quick controls for audio playback', defaultX: 460, defaultY: 295, icon: Music2 },
];

export const DEFAULT_WIDGETS: DesktopWidgetConfig[] = [
  { id: 'w-notes', kind: 'notes', enabled: true, x: 980, y: 24 },
  { id: 'w-clock', kind: 'clock', enabled: true, x: 980, y: 236 },
  { id: 'w-sysmon', kind: 'sysmon', enabled: true, x: 980, y: 374 },
  { id: 'w-tasks', kind: 'tasks', enabled: false, x: 720, y: 24 },
  { id: 'w-weather', kind: 'weather', enabled: false, x: 720, y: 240 },
  { id: 'w-calendar', kind: 'calendar', enabled: false, x: 720, y: 374 },
  { id: 'w-timer', kind: 'timer', enabled: false, x: 460, y: 24 },
  { id: 'w-battery', kind: 'battery', enabled: false, x: 460, y: 170 },
  { id: 'w-music', kind: 'music', enabled: false, x: 460, y: 295 },
];

export function resolveWidgetConfigs(saved?: DesktopWidgetConfig[]): DesktopWidgetConfig[] {
  if (!saved || saved.length === 0) return DEFAULT_WIDGETS.map((w) => ({ ...w }));
  const map = new Map(saved.map((w) => [w.kind, w]));
  return DEFAULT_WIDGETS.map((def) => {
    const existing = map.get(def.kind);
    return existing ? { ...def, ...existing } : { ...def };
  });
}

const NOTES_KEY = 'nos.widget.notes.v1';
const TASKS_KEY = 'nos.widget.tasks.v1';

interface TaskItem {
  id: string;
  text: string;
  done: boolean;
}

const NotesCard: React.FC = () => {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(NOTES_KEY) ?? 'Welcome to nOS 2.0\n\n• Try Ctrl+F inside Quick Look previews\n• Toggle Light & Dark themes anytime\n• Build & wrap PWAs in Dev Studio';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try { localStorage.setItem(NOTES_KEY, text); } catch { /* ignore */ }
  }, [text]);

  return (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
      placeholder="Jot a quick note…"
      aria-label="Quick Notes widget"
      style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
      className="h-32 w-full resize-none rounded-xl border p-2.5 text-[12px] leading-relaxed outline-none placeholder:text-[var(--nos-muted)] focus:border-[var(--nos-primary)]"
    />
  );
};

const ClockCard: React.FC<{ settings: UserSettings }> = ({ settings }) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const hour12 = settings.locale?.hour12 ?? false;
  const primary = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12 });
  const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const utc = now.toLocaleTimeString([], { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <div className="space-y-1">
      <div className="font-mono-tabular text-2xl font-semibold tracking-tight text-[var(--nos-text)]">{primary}</div>
      <div className="flex items-center justify-between text-[11px] text-[var(--nos-muted)]">
        <span>{dateStr}</span>
        <span className="font-mono-tabular">UTC {utc}</span>
      </div>
    </div>
  );
};

const WeatherCard: React.FC<{ weather?: WeatherSettings }> = ({ weather }) => {
  const cfg = weather || DEFAULT_WEATHER;
  const [snap, setSnap] = useState<WeatherForecast | null>(null);
  useEffect(() => {
    let active = true;
    loadWeatherForecast({ lat: cfg.lat, lon: cfg.lon, unit: cfg.unit })
      .then((d) => { if (active) setSnap(d); })
      .catch(() => {});
    return () => { active = false; };
  }, [cfg.lat, cfg.lon, cfg.unit]);

  if (!snap) {
    return <div className="text-[11px] text-[var(--nos-muted)]">Loading {cfg.label} forecast…</div>;
  }
  const info = describeWeatherCode(snap.current.weatherCode, snap.current.isDay);
  return (
    <div className="flex items-center justify-between gap-2">
      <div>
        <div className="font-mono-tabular text-xl font-semibold text-[var(--nos-text)]">
          {formatTemp(snap.current.temperature, true, snap.unit)}
        </div>
        <div className="text-[11px] text-[var(--nos-muted)]">{cfg.label} · {info.label}</div>
      </div>
      <div className="text-right font-mono-tabular text-[11px] text-[var(--nos-muted)]">
        <div>Wind {Math.round(snap.current.windSpeed)} {snap.windUnit}</div>
        <div>Feels {formatTemp(snap.current.feelsLike, true, snap.unit)}</div>
      </div>
    </div>
  );
};

const KernelMonCard: React.FC<{ openApp: (id: AppId, args?: { tab?: string }) => void }> = ({ openApp }) => {
  const [stats, setStats] = useState(() => ({
    procs: nativeKernel.getProcesses().length,
    mem: nativeKernel.getMemoryStats(),
    ipc: nativeKernel.getIpcHistory().length,
    ticks: nativeKernel.getSchedulerTicks(),
  }));

  useEffect(() => {
    const sync = () => {
      setStats({
        procs: nativeKernel.getProcesses().length,
        mem: nativeKernel.getMemoryStats(),
        ipc: nativeKernel.getIpcHistory().length,
        ticks: nativeKernel.getSchedulerTicks(),
      });
    };
    const unsub = nativeKernel.subscribe(sync);
    const timer = window.setInterval(() => {
      nativeKernel.tickScheduler(16);
    }, 2500);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div style={{ background: 'var(--nos-fill)' }} className="rounded-lg px-2 py-1.5">
          <div className="font-mono-tabular text-sm font-semibold text-[var(--nos-text)]">{stats.procs}</div>
          <div className="text-[10px] text-[var(--nos-muted)]">Procs</div>
        </div>
        <div style={{ background: 'var(--nos-fill)' }} className="rounded-lg px-2 py-1.5">
          <div className="font-mono-tabular text-sm font-semibold text-[var(--nos-text)]">{stats.mem.utilizationPct}%</div>
          <div className="text-[10px] text-[var(--nos-muted)]">Pages</div>
        </div>
        <div style={{ background: 'var(--nos-fill)' }} className="rounded-lg px-2 py-1.5">
          <div className="font-mono-tabular text-sm font-semibold text-[var(--nos-text)]">{stats.ipc}</div>
          <div className="text-[10px] text-[var(--nos-muted)]">IPC</div>
        </div>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--nos-fill-active)' }}>
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(4, stats.mem.utilizationPct))}%`, background: 'var(--nos-primary)' }}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
        <span className="font-mono-tabular">{stats.mem.usedPages}/{stats.mem.totalPages}p · {stats.ticks} ticks</span>
        <button
          type="button"
          onClick={() => openApp('taskmgr', { tab: 'kernel' })}
          className="font-medium text-[var(--nos-primary)] hover:underline"
        >
          Inspect
        </button>
      </div>
    </div>
  );
};

const CalendarCard: React.FC = () => {
  const now = new Date();
  const bs = adToBs(now);
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--nos-primary)]">
          {now.toLocaleDateString([], { weekday: 'long' })}
        </div>
        <div className="font-mono-tabular text-2xl font-semibold text-[var(--nos-text)]">{now.getDate()}</div>
        <div className="text-[11px] text-[var(--nos-muted)]">
          {now.toLocaleDateString([], { month: 'long', year: 'numeric' })}
        </div>
      </div>
      <div style={{ background: 'var(--nos-fill)' }} className="rounded-xl px-3 py-2 text-right">
        <div className="text-[10px] text-[var(--nos-muted)]">Bikram Sambat</div>
        <div className="font-mono-tabular text-xs font-semibold text-[var(--nos-text)]">
          {bs ? `${bs.monthName} ${bs.day}` : '—'}
        </div>
        <div className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">{bs?.year ?? ''} BS</div>
      </div>
    </div>
  );
};

const TasksCard: React.FC = () => {
  const [items, setItems] = useState<TaskItem[]>(() => {
    try {
      const raw = localStorage.getItem(TASKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { /* ignore */ }
    return [
      { id: 't1', text: 'Test Quick Look text search', done: false },
      { id: 't2', text: 'Explore nOS Dev Studio SDK', done: false },
    ];
  });
  const [draft, setDraft] = useState('');

  useEffect(() => {
    try { localStorage.setItem(TASKS_KEY, JSON.stringify(items)); } catch { /* ignore */ }
  }, [items]);

  const add = () => {
    const clean = draft.trim();
    if (!clean) return;
    setItems((prev) => [...prev, { id: `t-${Date.now()}`, text: clean, done: false }]);
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
        {items.map((item) => (
          <div key={item.id} className="group flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)))}
              style={{
                borderColor: item.done ? 'var(--nos-primary)' : 'var(--nos-border-strong)',
                background: item.done ? 'var(--nos-primary)' : 'transparent',
              }}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[var(--nos-primary-fg)] transition"
              aria-label={`Toggle ${item.text}`}
            >
              {item.done && <Check className="h-2.5 w-2.5" />}
            </button>
            <span className={`min-w-0 flex-1 truncate ${item.done ? 'text-[var(--nos-muted)] line-through' : 'text-[var(--nos-text)]'}`}>
              {item.text}
            </span>
            <button
              type="button"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
              className="opacity-0 transition group-hover:opacity-100 text-[var(--nos-muted)] hover:text-[var(--nos-text-danger)]"
              aria-label="Remove task"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
          placeholder="Add task…"
          style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
          className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[11px] outline-none focus:border-[var(--nos-primary)]"
        />
        <button type="button" onClick={add} className="nos-btn p-1" aria-label="Add task">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

const TimerCard: React.FC = () => {
  const [snap, setSnap] = useState<TimerServiceState>(() => timerService.getState());
  useEffect(() => timerService.subscribe(() => setSnap(timerService.getState())), []);
  const mins = String(Math.floor(snap.countdownRemainingSec / 60)).padStart(2, '0');
  const secs = String(snap.countdownRemainingSec % 60).padStart(2, '0');
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="font-mono-tabular text-2xl font-semibold text-[var(--nos-text)]">{mins}:{secs}</div>
        <div className="text-[11px] text-[var(--nos-muted)]">{snap.countdownLabel || 'Focus Timer'}</div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => (snap.countdownRunning ? timerService.pauseCountdown() : timerService.startCountdown())}
          className="nos-btn nos-btn-primary p-2"
          aria-label={snap.countdownRunning ? 'Pause timer' : 'Start timer'}
        >
          {snap.countdownRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={() => timerService.resetCountdown()} className="nos-btn p-2" aria-label="Reset timer">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

const BatteryCard: React.FC = () => {
  const [info, setInfo] = useState<{ level: number; charging: boolean } | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
    if (typeof nav.getBattery === 'function') {
      nav.getBattery().then((b) => setInfo({ level: Math.round(b.level * 100), charging: b.charging })).catch(() => {});
    }
  }, []);
  const pct = info?.level ?? 100;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-mono-tabular text-xl font-semibold text-[var(--nos-text)]">{pct}%</span>
        <span className="text-[11px] text-[var(--nos-muted)]">
          {info ? (info.charging ? 'Charging' : 'On battery') : 'AC / Host power'}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--nos-fill-active)' }}>
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: pct < 20 ? 'var(--nos-danger)' : 'var(--nos-success)',
          }}
        />
      </div>
    </div>
  );
};

const MusicCard: React.FC<{ openApp: (id: AppId) => void }> = ({ openApp }) => {
  const [np, setNp] = useState<NowPlayingSnapshot | null>(() => nowPlayingService.getSnapshot());
  useEffect(() => nowPlayingService.subscribe(() => setNp(nowPlayingService.getSnapshot())), []);
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold text-[var(--nos-text)]">{np?.active ? np.title : 'Nothing playing'}</div>
        <div className="truncate text-[11px] text-[var(--nos-muted)]">
          {np?.active ? (np.source === 'video' ? 'Video Player' : 'Music Player') : 'Open Music to play tracks'}
        </div>
      </div>
      <button
        type="button"
        onClick={() => openApp(np?.active && np.source === 'video' ? 'video' : 'music')}
        className="nos-btn shrink-0 px-2.5 py-1 text-[11px]"
      >
        {np?.playing ? 'Playing' : 'Open'}
      </button>
    </div>
  );
};

interface DesktopWidgetsLayerProps {
  settings: UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  openApp: (id: AppId, args?: { tab?: string }) => void;
  onOpenGallery: () => void;
}

export const DesktopWidgetsLayer: React.FC<DesktopWidgetsLayerProps> = ({
  settings,
  updateSettings,
  openApp,
  onOpenGallery,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [livePos, setLivePos] = useState<Record<string, { x: number; y: number }>>({});
  const [containerW, setContainerW] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1440));

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setContainerW(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const widgets = resolveWidgetConfigs(settings.widgets);
  const activeWidgets = widgets.filter((w) => w.enabled);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const bounds = containerRef.current?.getBoundingClientRect();
      const maxX = Math.max(8, (bounds?.width || 1200) - 256);
      const maxY = Math.max(8, (bounds?.height || 680) - 120);
      const nx = Math.max(8, Math.min(maxX, dragging.origX + (e.clientX - dragging.startX)));
      const ny = Math.max(8, Math.min(maxY, dragging.origY + (e.clientY - dragging.startY)));
      setLivePos((prev) => ({ ...prev, [dragging.id]: { x: Math.round(nx), y: Math.round(ny) } }));
    };
    const onUp = () => {
      const final = livePos[dragging.id];
      if (final) {
        const next = widgets.map((w) => (w.id === dragging.id ? { ...w, x: final.x, y: final.y } : w));
        updateSettings({ widgets: next });
      }
      setDragging(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, livePos, widgets, updateSettings]);

  if (settings.showWidgets === false || activeWidgets.length === 0) return null;

  const hideWidget = (id: string) => {
    const next = widgets.map((w) => (w.id === id ? { ...w, enabled: false } : w));
    updateSettings({ widgets: next });
  };

  return (
    <div
      ref={containerRef}
      aria-label="Desktop Widgets"
      className="pointer-events-none absolute inset-0 z-[2] hidden md:block overflow-hidden"
    >
      {activeWidgets.map((w) => {
        const meta = WIDGET_CATALOG.find((m) => m.kind === w.kind)!;
        const Icon = meta.icon;
        const def = DEFAULT_WIDGETS.find((d) => d.kind === w.kind);
        const refX = def?.x ?? meta.defaultX;
        const colRightOffset =
          refX >= 980 ? 264 : refX >= 720 ? 528 : 792;
        const baseX = def && w.x === def.x ? containerW - colRightOffset : w.x;
        const clampedX = Math.max(12, Math.min(containerW - 264, livePos[w.id]?.x ?? baseX));
        const posY = Math.max(12, livePos[w.id]?.y ?? w.y);

        return (
          <section
            key={w.id}
            style={{ left: clampedX, top: posY, width: 248 }}
            className="nos-widget-card pointer-events-auto absolute rounded-2xl p-3"
          >
            <header
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                setDragging({ id: w.id, startX: e.clientX, startY: e.clientY, origX: clampedX, origY: posY });
              }}
              className="mb-2 flex cursor-grab items-center justify-between gap-2 active:cursor-grabbing"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--nos-text)]">
                <Icon className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                <span>{meta.name}</span>
              </div>
              <div className="flex items-center gap-0.5 text-[var(--nos-muted)]">
                <GripHorizontal className="h-3.5 w-3.5 opacity-60" />
                <button
                  type="button"
                  onClick={() => hideWidget(w.id)}
                  className="rounded-md p-0.5 transition hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                  aria-label={`Hide ${meta.name} widget`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </header>

            {w.kind === 'notes' && <NotesCard />}
            {w.kind === 'clock' && <ClockCard settings={settings} />}
            {w.kind === 'weather' && <WeatherCard weather={settings.weather} />}
            {w.kind === 'sysmon' && <KernelMonCard openApp={openApp} />}
            {w.kind === 'calendar' && <CalendarCard />}
            {w.kind === 'tasks' && <TasksCard />}
            {w.kind === 'timer' && <TimerCard />}
            {w.kind === 'battery' && <BatteryCard />}
            {w.kind === 'music' && <MusicCard openApp={openApp} />}
          </section>
        );
      })}

      <button
        type="button"
        onClick={onOpenGallery}
        style={{ background: 'var(--nos-surface-soft)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
        className="pointer-events-auto absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur-md transition hover:bg-[var(--nos-fill-hover)]"
      >
        <Plus className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
        Widgets
      </button>
    </div>
  );
};
