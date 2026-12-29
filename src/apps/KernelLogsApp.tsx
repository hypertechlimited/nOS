import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { isStaticMode } from '../lib/staticMode';
import { eventBus, eventsToJsonl, filterKernelEvents } from '../services/eventBus';
import { OsSegmented } from '../components/ui/ExpressiveControls';
import type {
  AppRuntimeProps,
  AuditLogItem,
  KernelEventEntry,
  KernelEventLevel,
  KernelEventSource,
} from '../types/os';

type SourceTab = KernelEventSource | 'all';

function formatEventTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export const KernelLogsApp: React.FC<AppRuntimeProps> = ({ user, settings, notify }) => {
  const [liveEvents, setLiveEvents] = useState<KernelEventEntry[]>(() => eventBus.getEvents());
  const [auditEvents, setAuditEvents] = useState<KernelEventEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<SourceTab>('all');
  const [levelFilter, setLevelFilter] = useState<KernelEventLevel | 'all'>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      if (paused) {
        setPendingCount((c) => c + 1);
        return;
      }
      setLiveEvents(eventBus.getEvents());
    };
    return eventBus.subscribe(sync);
  }, [paused]);

  const loadPersistedAudit = useCallback(async () => {
    if (user.role !== 'admin' || isStaticMode()) return;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await apiFetch<{ events: AuditLogItem[] }>('/api/audit?limit=150');
      const mapped: KernelEventEntry[] = res.events.map((item) => ({
        id: `audit-${item.id}`,
        ts: item.ts,
        source: 'audit',
        level: item.level,
        action: item.action,
        summary: `${item.actorUsername}: ${item.detail}`,
        meta: {
          category: item.category,
          actorUserId: item.actorUserId,
          actorUsername: item.actorUsername,
          ipHint: item.ipHint,
        },
      }));
      setAuditEvents(mapped);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to load audit log.');
    } finally {
      setAuditLoading(false);
    }
  }, [user.role]);

  useEffect(() => {
    if (sourceFilter === 'audit' && user.role === 'admin' && !isStaticMode()) {
      void loadPersistedAudit();
    }
  }, [sourceFilter, user.role, loadPersistedAudit]);

  const combinedEvents = useMemo(() => {
    const seen = new Set<string>();
    const out: KernelEventEntry[] = [];
    const pushUnique = (item: KernelEventEntry) => {
      if (seen.has(item.id)) return;
      seen.add(item.id);
      out.push(item);
    };
    if (sourceFilter === 'audit') {
      for (const e of auditEvents) pushUnique(e);
    }
    for (const e of liveEvents) pushUnique(e);
    out.sort((a, b) => b.ts - a.ts);
    return out;
  }, [liveEvents, auditEvents, sourceFilter]);

  const filteredEvents = useMemo(
    () =>
      filterKernelEvents(combinedEvents, {
        source: sourceFilter,
        level: levelFilter,
        query,
      }),
    [combinedEvents, sourceFilter, levelFilter, query]
  );

  const togglePause = () => {
    setPaused((prev) => {
      if (prev) {
        setLiveEvents(eventBus.getEvents());
        setPendingCount(0);
      }
      return !prev;
    });
  };

  const handleExportJsonl = () => {
    if (filteredEvents.length === 0) {
      notify('No events to export.', 'info', 'kernellogs');
      return;
    }
    const blob = new Blob([eventsToJsonl(filteredEvents)], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nos-kernel-logs-${Date.now()}.jsonl`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    notify(`Exported ${filteredEvents.length} event(s).`, 'success', 'kernellogs');
  };

  const levelColor = (level: KernelEventLevel) => {
    if (level === 'error') return 'text-red-400';
    if (level === 'warn') return 'text-amber-400';
    return 'text-emerald-400';
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden text-xs">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] px-3 py-2.5">
        <OsSegmented<SourceTab>
          size="sm"
          value={sourceFilter}
          reducedMotion={settings.reducedMotion}
          onChange={setSourceFilter}
          options={[
            { id: 'all', label: 'All' },
            { id: 'kernel', label: 'Kernel' },
            { id: 'vfs', label: 'VFS' },
            { id: 'ws', label: 'WebSocket' },
            { id: 'audit', label: 'Audit' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-1.5">
          {sourceFilter === 'audit' && user.role === 'admin' && !isStaticMode() && (
            <button
              type="button"
              onClick={() => void loadPersistedAudit()}
              disabled={auditLoading}
              className="nos-btn px-2 py-1 text-[11px]"
            >
              <RefreshCw className={`h-3 w-3 ${auditLoading ? 'animate-spin' : ''}`} />
              Load
            </button>
          )}
          <button
            type="button"
            onClick={togglePause}
            className="nos-btn px-2 py-1 text-[11px]"
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {paused ? `Resume${pendingCount > 0 ? ` (${pendingCount})` : ''}` : 'Pause'}
          </button>
          <button
            type="button"
            onClick={() => {
              eventBus.clear();
              setLiveEvents([]);
              setPendingCount(0);
              setExpandedId(null);
            }}
            className="nos-btn px-2 py-1 text-[11px]"
            title="Clear live event buffer"
          >
            <Trash2 className="h-3 w-3" /> Clear
          </button>
          <button
            type="button"
            onClick={handleExportJsonl}
            className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]"
          >
            <Download className="h-3 w-3" /> Export JSONL
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--nos-border)] bg-black/10 px-3 py-2">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by action, path, or payload…"
            className="nos-input pl-8 py-1.5 text-xs"
          />
        </div>
        <select
          aria-label="Filter severity"
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value as KernelEventLevel | 'all')}
          className="nos-input w-32 py-1.5 text-xs"
        >
          <option value="all">All Levels</option>
          <option value="info">Info</option>
          <option value="warn">Warn</option>
          <option value="error">Error</option>
        </select>
        <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
          {filteredEvents.length} / {combinedEvents.length}
        </span>
      </div>

      {sourceFilter === 'audit' && user.role !== 'admin' && (
        <div className="shrink-0 border-b border-[var(--nos-border)] bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          Persisted server audit history is visible to administrator accounts only.
        </div>
      )}

      {sourceFilter === 'audit' && isStaticMode() && (
        <div className="shrink-0 border-b border-[var(--nos-border)] bg-white/5 px-3 py-2 text-[11px] text-[var(--nos-muted)]">
          Server audit logs require the live nOS server.
        </div>
      )}

      {auditError && sourceFilter === 'audit' && (
        <div className="shrink-0 border-b border-red-400/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          {auditError}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {filteredEvents.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-[var(--nos-muted)]">
            <p className="text-xs font-medium text-[var(--nos-text)]">No matching events yet</p>
            <p className="mt-1 max-w-xs text-[11px]">
              Perform file operations, restart a service in Task Manager, or send a message to see live kernel, VFS, and WebSocket events here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--nos-border)]">
            {filteredEvents.map((ev) => {
              const isOpen = expandedId === ev.id;
              return (
                <div key={ev.id} className="hover:bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : ev.id)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left"
                  >
                    <span className="shrink-0 text-[var(--nos-muted)]">
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    </span>
                    <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                      {formatEventTime(ev.ts)}
                    </span>
                    <span className="w-16 shrink-0 font-mono-tabular text-[10px] uppercase tracking-wide text-[var(--nos-muted)]">
                      {ev.source}
                    </span>
                    <span className={`w-10 shrink-0 font-mono-tabular text-[10px] font-semibold uppercase ${levelColor(ev.level)}`}>
                      {ev.level}
                    </span>
                    <span className="shrink-0 font-mono-tabular text-[11px] font-medium text-[var(--nos-text)]">
                      {ev.action}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--nos-muted)]">
                      {ev.summary}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-[var(--nos-border)] bg-black/25 px-9 py-2.5">
                      <pre className="overflow-x-auto font-mono-tabular text-[10px] leading-relaxed text-[var(--nos-text)]">
                        {JSON.stringify(
                          {
                            id: ev.id,
                            time: new Date(ev.ts).toISOString(),
                            source: ev.source,
                            level: ev.level,
                            action: ev.action,
                            summary: ev.summary,
                            meta: ev.meta || {},
                          },
                          null,
                          2
                        )}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default KernelLogsApp;
