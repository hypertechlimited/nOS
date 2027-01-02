import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BellPlus,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  BS_CALENDAR_DATA,
  BS_MONTHS,
  adPartsToBs,
  adToBs,
  bsToAd,
  formatBsDate,
  toIsoAdKey,
  utcDateToIsoAdKey,
} from '../lib/bsDate';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import { timerService } from '../services/timerService';
import { OsConfirmDialog, type OsConfirmConfig } from '../components/OsDialog';
import { DEFAULT_LOCALE, type AppRuntimeProps } from '../types/os';

type EventCategory = 'work' | 'personal' | 'reminder';

interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD (AD ISO key)
  time?: string; // HH:MM
  title: string;
  notes?: string;
  category?: EventCategory;
}

const CATEGORY_DOT: Record<EventCategory, string> = {
  work: '#6ea4f7',
  personal: '#4fd1c5',
  reminder: '#e5b869',
};

interface DayCell {
  isoKey: string;
  adYear: number;
  adMonth: number;
  adDay: number;
  bsYear: number;
  bsMonth: number;
  bsDay: number;
  bsMonthShort: string;
  inPrimaryMonth: boolean;
  isToday: boolean;
  isSaturday: boolean;
}

const CALENDAR_VFS_PATH = 'home:/.nos/calendar.json';
const AD_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAY_HDR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CalendarApp: React.FC<AppRuntimeProps> = ({ settings, notify, playSound }) => {
  const locale = settings.locale || DEFAULT_LOCALE;
  const tz = locale.region === 'local' ? undefined : locale.region;

  const todayIso = toIsoAdKey(new Date(), tz);
  const todayBs = adToBs(new Date(), tz);

  const [mode, setMode] = useState<'ad' | 'bs'>('ad');
  const [adCursor, setAdCursor] = useState(() => {
    const [y, m] = todayIso.split('-').map(Number);
    return { year: y, month: m };
  });
  const [bsCursor, setBsCursor] = useState(() => ({
    year: todayBs?.year || 2083,
    month: todayBs?.month || 9,
  }));

  const [selectedIso, setSelectedIso] = useState(todayIso);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newTime, setNewTime] = useState('09:30');
  const [newNotes, setNewNotes] = useState('');
  const [newCategory, setNewCategory] = useState<EventCategory>('work');
  const [agendaSearch, setAgendaSearch] = useState('');
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);

  // Converter pane toggle
  const [converterOpen, setConverterOpen] = useState(false);
  const [convAdInput, setConvAdInput] = useState(todayIso);
  const [convBsYear, setConvBsYear] = useState(todayBs?.year || 2083);
  const [convBsMonth, setConvBsMonth] = useState(todayBs?.month || 9);
  const [convBsDay, setConvBsDay] = useState(todayBs?.day || 1);

  const loadEvents = useCallback(async () => {
    const res = await vfsReadJson<CalendarEvent[]>(
      CALENDAR_VFS_PATH,
      [],
      (v): v is CalendarEvent[] => Array.isArray(v)
    );
    if (res.error) {
      setLoadError(res.error);
      return;
    }
    setLoadError(null);
    setEvents(res.data);
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const persistEvents = useCallback(
    async (next: CalendarEvent[]) => {
      setEvents(next);
      try {
        await vfsWriteText(CALENDAR_VFS_PATH, JSON.stringify(next, null, 2));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save calendar events.', 'error', 'calendar');
      }
    },
    [notify]
  );

  const cells = useMemo<DayCell[]>(() => {
    const result: DayCell[] = [];
    if (mode === 'ad') {
      const firstUtc = new Date(Date.UTC(adCursor.year, adCursor.month - 1, 1));
      const startDow = firstUtc.getUTCDay();
      const gridStartMs = firstUtc.getTime() - startDow * 86_400_000;
      for (let i = 0; i < 42; i += 1) {
        const d = new Date(gridStartMs + i * 86_400_000);
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        const day = d.getUTCDate();
        const isoKey = utcDateToIsoAdKey(d);
        const bs = adPartsToBs(y, m, day);
        result.push({
          isoKey,
          adYear: y,
          adMonth: m,
          adDay: day,
          bsYear: bs?.year ?? 0,
          bsMonth: bs?.month ?? 0,
          bsDay: bs?.day ?? 0,
          bsMonthShort: bs?.monthShort ?? '',
          inPrimaryMonth: y === adCursor.year && m === adCursor.month,
          isToday: isoKey === todayIso,
          isSaturday: d.getUTCDay() === 6,
        });
      }
    } else {
      const firstBsAd = bsToAd(bsCursor.year, bsCursor.month, 1);
      if (!firstBsAd) return [];
      const startDow = firstBsAd.getUTCDay();
      const gridStartMs = firstBsAd.getTime() - startDow * 86_400_000;
      for (let i = 0; i < 42; i += 1) {
        const d = new Date(gridStartMs + i * 86_400_000);
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        const day = d.getUTCDate();
        const isoKey = utcDateToIsoAdKey(d);
        const bs = adPartsToBs(y, m, day);
        result.push({
          isoKey,
          adYear: y,
          adMonth: m,
          adDay: day,
          bsYear: bs?.year ?? 0,
          bsMonth: bs?.month ?? 0,
          bsDay: bs?.day ?? 0,
          bsMonthShort: bs?.monthShort ?? '',
          inPrimaryMonth: bs?.year === bsCursor.year && bs?.month === bsCursor.month,
          isToday: isoKey === todayIso,
          isSaturday: d.getUTCDay() === 6,
        });
      }
    }
    return result;
  }, [mode, adCursor, bsCursor, todayIso]);

  const eventCountByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of events) {
      map.set(ev.date, (map.get(ev.date) || 0) + 1);
    }
    return map;
  }, [events]);

  const selectedBs = useMemo(() => {
    const [y, m, d] = selectedIso.split('-').map(Number);
    return adPartsToBs(y, m, d);
  }, [selectedIso]);

  const selectedEvents = useMemo(
    () =>
      events
        .filter((e) => e.date === selectedIso)
        .sort((a, b) => (a.time || '').localeCompare(b.time || '')),
    [events, selectedIso]
  );

  const searchResults = useMemo(() => {
    const q = agendaSearch.trim().toLowerCase();
    if (!q) return [];
    return events
      .filter(
        (ev) =>
          ev.title.toLowerCase().includes(q) ||
          (ev.notes || '').toLowerCase().includes(q) ||
          ev.date.includes(q)
      )
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  }, [agendaSearch, events]);

  const stepMonth = (dir: -1 | 1) => {
    if (mode === 'ad') {
      let m = adCursor.month + dir;
      let y = adCursor.year;
      if (m < 1) {
        m = 12;
        y -= 1;
      } else if (m > 12) {
        m = 1;
        y += 1;
      }
      setAdCursor({ year: y, month: m });
    } else {
      let m = bsCursor.month + dir;
      let y = bsCursor.year;
      if (m < 1) {
        m = 12;
        y -= 1;
      } else if (m > 12) {
        m = 1;
        y += 1;
      }
      if (BS_CALENDAR_DATA[y]) {
        setBsCursor({ year: y, month: m });
      }
    }
  };

  const jumpToToday = () => {
    const [y, m] = todayIso.split('-').map(Number);
    setAdCursor({ year: y, month: m });
    if (todayBs) setBsCursor({ year: todayBs.year, month: todayBs.month });
    setSelectedIso(todayIso);
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const item: CalendarEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: selectedIso,
      time: newTime || undefined,
      title: title.slice(0, 80),
      notes: newNotes.trim().slice(0, 240) || undefined,
      category: newCategory,
    };
    await persistEvents([...events, item]);
    setNewTitle('');
    setNewNotes('');
    playSound('notify');
    notify(`Scheduled "${item.title}" for ${selectedIso}.`, 'success', 'calendar');
  };

  const handleExportIcs = () => {
    if (events.length === 0) {
      notify('No scheduled events to export.', 'warning', 'calendar');
      return;
    }
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//nOS//Calendar//EN',
      ...events.flatMap((ev) => {
        const ymd = ev.date.replace(/-/g, '');
        const hm = (ev.time || '09:00').replace(':', '');
        return [
          'BEGIN:VEVENT',
          `UID:${ev.id}@nos.local`,
          `DTSTART:${ymd}T${hm}00`,
          `SUMMARY:${ev.title.replace(/[\r\n,;]/g, ' ')}`,
          ...(ev.notes ? [`DESCRIPTION:${ev.notes.replace(/[\r\n,;]/g, ' ')}`] : []),
          'END:VEVENT',
        ];
      }),
      'END:VCALENDAR',
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nos-calendar-${todayIso}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Exported ${events.length} event(s) to .ics file.`, 'success', 'calendar');
  };

  const handleRemoveEvent = (id: string) => {
    const target = events.find((ev) => ev.id === id);
    setConfirmConfig({
      title: `Delete "${target?.title || 'event'}"?`,
      description: 'This calendar event will be permanently removed. This cannot be undone.',
      confirmLabel: 'Delete Event',
      danger: true,
      onConfirm: async () => {
        await persistEvents(events.filter((ev) => ev.id !== id));
        notify(`Deleted "${target?.title || 'event'}".`, 'info', 'calendar');
      },
    });
  };

  const convAdResult = useMemo(() => {
    const match = convAdInput.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return adPartsToBs(Number(match[1]), Number(match[2]), Number(match[3]));
  }, [convAdInput]);

  const convBsResult = useMemo(() => {
    return bsToAd(convBsYear, convBsMonth, convBsDay);
  }, [convBsYear, convBsMonth, convBsDay]);

  const bsHeaderAdSpan = useMemo(() => {
    if (mode !== 'bs') return '';
    const first = bsToAd(bsCursor.year, bsCursor.month, 1);
    const dim = BS_CALENDAR_DATA[bsCursor.year]?.[bsCursor.month - 1] || 30;
    const last = bsToAd(bsCursor.year, bsCursor.month, dim);
    if (!first || !last) return '';
    const fName = `${AD_MONTHS[first.getUTCMonth()].slice(0, 3)} ${first.getUTCFullYear()}`;
    const lName = `${AD_MONTHS[last.getUTCMonth()].slice(0, 3)} ${last.getUTCFullYear()}`;
    return fName === lName ? fName : `${fName} / ${lName}`;
  }, [mode, bsCursor]);

  const adHeaderBsSpan = useMemo(() => {
    if (mode !== 'ad') return '';
    const first = adPartsToBs(adCursor.year, adCursor.month, 1);
    const dim = new Date(Date.UTC(adCursor.year, adCursor.month, 0)).getUTCDate();
    const last = adPartsToBs(adCursor.year, adCursor.month, dim);
    if (!first || !last) return '';
    return first.month === last.month
      ? `${first.monthName} ${first.year}`
      : `${first.monthShort}/${last.monthShort} ${last.year}`;
  }, [mode, adCursor]);

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto md:overflow-hidden text-xs md:flex-row">
      {/* Main Calendar Grid */}
      <div className="flex min-w-0 shrink-0 md:shrink md:flex-1 flex-col md:overflow-hidden">
        {loadError && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate">{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadEvents()}
              className="nos-btn shrink-0 py-0.5 px-2 text-[10px]"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-3 py-2">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => stepMonth(-1)} className="nos-btn p-1.5" aria-label="Previous month">
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <div className="min-w-[120px] sm:min-w-[160px] text-center">
              <div className="text-sm font-semibold">
                {mode === 'ad'
                  ? `${AD_MONTHS[adCursor.month - 1]} ${adCursor.year}`
                  : `${BS_MONTHS[bsCursor.month - 1]} ${bsCursor.year} BS`}
              </div>
              <div className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                {mode === 'ad' ? adHeaderBsSpan : bsHeaderAdSpan}
              </div>
            </div>
            <button type="button" onClick={() => stepMonth(1)} className="nos-btn p-1.5" aria-label="Next month">
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={jumpToToday} className="nos-btn py-1 px-2.5 text-[11px]">
              Today
            </button>
            <div className="flex rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-0.5">
              <button
                type="button"
                onClick={() => setMode('ad')}
                className={`rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors ${
                  mode === 'ad' ? 'bg-[var(--nos-primary)] text-white' : 'text-[var(--nos-muted)]'
                }`}
              >
                AD Primary
              </button>
              <button
                type="button"
                onClick={() => setMode('bs')}
                className={`rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors ${
                  mode === 'bs' ? 'bg-[var(--nos-primary)] text-white' : 'text-[var(--nos-muted)]'
                }`}
              >
                BS Primary
              </button>
            </div>
            <button
              type="button"
              onClick={() => setConverterOpen((v) => !v)}
              className={`nos-btn py-1 px-2 text-[11px] ${converterOpen ? 'nos-btn-primary' : ''}`}
              title="AD / BS Date Converter"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleExportIcs}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Export events as .ics"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {converterOpen && (
          <div className="grid gap-3 border-b border-[var(--nos-border)] bg-[var(--nos-fill)] p-3 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                AD → Bikram Sambat
              </div>
              <input
                type="date"
                value={convAdInput}
                onChange={(e) => setConvAdInput(e.target.value)}
                className="nos-input py-1 text-xs"
              />
              <div className="font-mono-tabular text-[11px] font-medium text-[var(--nos-primary)]">
                {convAdResult ? `${formatBsDate(convAdResult)} · ${convAdResult.weekday}` : 'Supported 1943–2039 AD'}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                Bikram Sambat → AD
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="number"
                  min={2000}
                  max={2095}
                  value={convBsYear}
                  onChange={(e) => setConvBsYear(Number(e.target.value))}
                  className="nos-input py-1 text-xs"
                />
                <select
                  value={convBsMonth}
                  onChange={(e) => setConvBsMonth(Number(e.target.value))}
                  className="nos-input py-1 text-xs"
                >
                  {BS_MONTHS.map((name, i) => (
                    <option key={name} value={i + 1}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={32}
                  value={convBsDay}
                  onChange={(e) => setConvBsDay(Number(e.target.value))}
                  className="nos-input py-1 text-xs"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-[11px] font-medium text-[var(--nos-primary)]">
                  {convBsResult ? `${utcDateToIsoAdKey(convBsResult)} AD` : 'Invalid BS date'}
                </span>
                {convBsResult && (
                  <button
                    type="button"
                    onClick={() => setSelectedIso(utcDateToIsoAdKey(convBsResult))}
                    className="text-[10px] underline hover:text-[var(--nos-text)]"
                  >
                    Select day
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 border-b border-[var(--nos-border)] bg-white/[0.02]">
          {WEEKDAY_HDR.map((d, idx) => (
            <div
              key={d}
              className={`py-1.5 text-center text-[10px] font-semibold uppercase tracking-wider ${
                idx === 6 ? 'text-rose-400' : 'text-[var(--nos-muted)]'
              }`}
            >
              {d}
            </div>
          ))}
        </div>

        {/* Month Grid */}
        <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 overflow-hidden">
          {cells.map((cell) => {
            const selected = cell.isoKey === selectedIso;
            const count = eventCountByDay.get(cell.isoKey) || 0;
            const mainNum = mode === 'ad' ? cell.adDay : cell.bsDay;
            const subLabel =
              mode === 'ad'
                ? cell.bsDay === 1
                  ? `${cell.bsMonthShort} 1`
                  : String(cell.bsDay)
                : cell.adDay === 1
                ? `${AD_MONTHS[cell.adMonth - 1].slice(0, 3)} 1`
                : `${cell.adMonth}/${cell.adDay}`;

            return (
              <button
                key={cell.isoKey}
                type="button"
                onClick={() => setSelectedIso(cell.isoKey)}
                className={`relative flex flex-col justify-between border-b border-r border-[var(--nos-border)] p-1.5 text-left transition-colors ${
                  selected
                    ? 'bg-[var(--nos-primary)]/20 ring-1 ring-inset ring-[var(--nos-primary)]'
                    : cell.isToday
                    ? 'bg-[var(--nos-primary)]/10'
                    : 'hover:bg-white/[0.05]'
                } ${!cell.inPrimaryMonth ? 'opacity-40' : ''}`}
              >
                <div className="flex items-start justify-between">
                  <span
                    className={`font-mono-tabular text-xs font-semibold leading-none ${
                      cell.isToday
                        ? 'rounded-md bg-[var(--nos-primary)] px-1.5 py-0.5 text-white'
                        : cell.isSaturday
                        ? 'text-rose-400'
                        : ''
                    }`}
                  >
                    {mainNum}
                  </span>
                  {count > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--nos-primary)]" title={`${count} event(s)`} />
                  )}
                </div>
                <div className="font-mono-tabular truncate text-[9.5px] text-[var(--nos-muted)]">{subLabel}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Day Agenda Drawer */}
      <aside className="flex w-full shrink-0 flex-col border-t border-[var(--nos-border)] bg-[var(--nos-fill)] p-3.5 md:w-68 md:border-t-0 md:border-l">
        <div className="flex items-start justify-between gap-2 border-b border-[var(--nos-border)] pb-2.5">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              <CalendarIcon className="h-3 w-3 text-[var(--nos-primary)]" /> Day Agenda
            </div>
            <div className="mt-0.5 font-mono-tabular text-sm font-semibold">{selectedIso} AD</div>
            <div className="text-[11px] text-[var(--nos-muted)]">
              {selectedBs ? `${formatBsDate(selectedBs)} BS · ${selectedBs.weekday}` : 'BS out of range'}
            </div>
          </div>
        </div>

        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--nos-muted)]" />
          <input
            type="text"
            value={agendaSearch}
            onChange={(e) => setAgendaSearch(e.target.value)}
            placeholder="Search all events…"
            aria-label="Search scheduled events"
            className="nos-input py-1.5 pl-7 text-[11px]"
          />
        </div>

        {!agendaSearch.trim() && (
          <form onSubmit={handleAddEvent} className="mt-2.5 space-y-1.5">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Event title…"
                className="nos-input flex-1 py-1.5 text-xs"
              />
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="nos-input w-24 py-1.5 font-mono-tabular text-[11px]"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Notes (optional)"
                className="nos-input flex-1 py-1.5 text-xs"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as EventCategory)}
                aria-label="Event category"
                className="nos-input w-24 py-1.5 text-[11px]"
              >
                <option value="work">Work</option>
                <option value="personal">Personal</option>
                <option value="reminder">Reminder</option>
              </select>
            </div>
            <button type="submit" className="nos-btn nos-btn-primary w-full py-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Event
            </button>
          </form>
        )}

        <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {agendaSearch.trim() ? (
            searchResults.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-[var(--nos-muted)]">
                No events matching &ldquo;{agendaSearch.trim()}&rdquo;.
              </p>
            ) : (
              searchResults.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    const [y, m] = ev.date.split('-').map(Number);
                    setAdCursor({ year: y, month: m });
                    setSelectedIso(ev.date);
                    setAgendaSearch('');
                  }}
                  className="block w-full rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5 text-left transition hover:border-[var(--nos-border-strong)]"
                >
                  <div className="font-mono-tabular flex items-center gap-1.5 text-[10px] text-[var(--nos-primary)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: CATEGORY_DOT[ev.category || 'work'] }}
                    />
                    <span>
                      {ev.date}
                      {ev.time ? ` · ${ev.time}` : ''}
                    </span>
                  </div>
                  <div className="mt-0.5 font-semibold leading-snug text-[var(--nos-text)]">{ev.title}</div>
                </button>
              ))
            )
          ) : selectedEvents.length === 0 ? (
            <p className="py-6 text-center text-[11px] text-[var(--nos-muted)]">
              No events scheduled for this date.
            </p>
          ) : (
            selectedEvents.map((ev) => (
              <div
                key={ev.id}
                className="space-y-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono-tabular flex items-center gap-1.5 text-[10px] font-semibold text-[var(--nos-primary)]">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: CATEGORY_DOT[ev.category || 'work'] }}
                      />
                      <span>
                        {ev.time || 'All day'}
                        {ev.category ? ` · ${ev.category}` : ''}
                      </span>
                    </div>
                    <div className="font-semibold leading-snug">{ev.title}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {ev.time && (
                      <button
                        type="button"
                        onClick={() => {
                          timerService.addAlarm(ev.time!, ev.title);
                          notify(`Set alarm at ${ev.time} for "${ev.title}".`, 'success', 'calendar');
                        }}
                        className="rounded p-1 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                        title="Add daily alarm in timerd"
                      >
                        <BellPlus className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveEvent(ev.id)}
                      className="rounded p-2 sm:p-1 text-[var(--nos-muted)] hover:bg-red-500/15 hover:text-[var(--nos-text-danger)]"
                      aria-label="Delete event"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {ev.notes && <p className="text-[11px] text-[var(--nos-muted)]">{ev.notes}</p>}
              </div>
            ))
          )}
        </div>
      </aside>
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};

export default CalendarApp;
