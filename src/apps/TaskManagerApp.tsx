import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  Download,
  Focus,
  Layers,
  Maximize2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  YAxis,
} from 'recharts';
import { AppIconBadge } from '../components/AppIconBadge';
import { apiFetch, formatBytes } from '../lib/api';
import { platformHal } from '../services/hal';
import { nativeKernel } from '../services/kernel';
import { KernelInspectorPanel } from './KernelInspectorPanel';
import { BootableReadinessPanel } from './BootableReadinessPanel';
import type {
  AppRuntimeProps,
  HalCapabilitiesSnapshot,
  NativeDaemonStatus,
  NativeHalHardwareProbe,
  NativeHostProcess,
  NativeServiceDescriptor,
  ServerMetricsResponse,
  SqliteStorageStatus,
  WindowState,
} from '../types/os';

type SortKey = 'zIndex' | 'title' | 'uptime' | 'status';
type StatusFilter = 'all' | 'active' | 'minimized' | 'errors';
type TaskTab = 'processes' | 'services' | 'kernel' | 'hal' | 'bootable';

interface PerfMemory {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

interface ChartPoint {
  time: string;
  cpu: number;
  ram: number;
  heapMB: number | null;
}

function readHeapMemory(): PerfMemory | null {
  const mem = (performance as unknown as { memory?: PerfMemory }).memory;
  if (!mem || typeof mem.usedJSHeapSize !== 'number') return null;
  return mem;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return `${min}m ${rem}s`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

function formatClockTick(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

const SparkTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ value?: number; payload?: ChartPoint }>;
  unit: string;
  label: string;
}> = ({ active, payload, unit, label }) => {
  if (!active || !payload?.length || payload[0].value == null) return null;
  const pt = payload[0].payload;
  return (
    <div className="rounded-lg border border-[var(--nos-border-strong)] bg-[rgb(var(--nos-surface-strong-rgb))] px-2.5 py-1.5 text-[10px] shadow-xl">
      <div className="font-mono-tabular text-[var(--nos-muted)]">{pt?.time}</div>
      <div className="font-mono-tabular font-semibold text-[var(--nos-text)]">
        {label}: {payload[0].value.toFixed(1)}
        {unit}
      </div>
    </div>
  );
};

export const TaskManagerApp: React.FC<AppRuntimeProps> = ({
  args,
  settings,
  openApp,
  notify,
  windowManager,
}) => {
  const [tab, setTab] = useState<TaskTab>((args?.tab as TaskTab) || 'processes');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('zIndex');
  const [now, setNow] = useState(() => Date.now());
  const [heap, setHeap] = useState<PerfMemory | null>(() => readHeapMemory());
  const [serverMetrics, setServerMetrics] = useState<ServerMetricsResponse | null>(null);
  const [heapHistory, setHeapHistory] = useState<Map<number, number>>(new Map());
  const [metricsError, setMetricsError] = useState(false);

  const [services, setServices] = useState<NativeServiceDescriptor[]>(() => nativeKernel.getServices());
  const [halSnap, setHalSnap] = useState<HalCapabilitiesSnapshot | null>(null);
  const [halLoading, setHalLoading] = useState(false);
  const [procScope, setProcScope] = useState<'windows' | 'native'>('windows');
  const [daemonStatus, setDaemonStatus] = useState<NativeDaemonStatus | null>(null);
  const [hostProcs, setHostProcs] = useState<NativeHostProcess[]>([]);
  const [hostProcsError, setHostProcsError] = useState<string | null>(null);
  const [nativeHal, setNativeHal] = useState<NativeHalHardwareProbe | null>(null);
  const [sqliteStatus, setSqliteStatus] = useState<SqliteStorageStatus | null>(null);

  const probeHal = useCallback(async () => {
    setHalLoading(true);
    try {
      const [snap, daemon, hw, storage] = await Promise.all([
        platformHal.probeCapabilities(),
        platformHal.native.getDaemonStatus().catch(() => null),
        platformHal.native.probeHardware().catch(() => null),
        apiFetch<SqliteStorageStatus>('/api/storage/status').catch(() => null),
      ]);
      setHalSnap(snap);
      if (daemon) setDaemonStatus(daemon);
      setNativeHal(hw);
      setSqliteStatus(storage);
    } finally {
      setHalLoading(false);
    }
  }, []);

  const refreshHostProcs = useCallback(async () => {
    try {
      const list = await platformHal.native.listHostProcesses();
      setHostProcs(list);
      setHostProcsError(null);
    } catch (err) {
      setHostProcsError(err instanceof Error ? err.message : 'Host process list unavailable.');
    }
  }, []);

  useEffect(() => {
    setServices(nativeKernel.getServices());
    return nativeKernel.subscribe(() => setServices(nativeKernel.getServices()));
  }, []);

  useEffect(() => {
    if (tab === 'hal' && !halSnap) {
      void probeHal();
    }
  }, [tab, halSnap, probeHal]);

  useEffect(() => {
    if (tab !== 'processes' || procScope !== 'native') return;
    void refreshHostProcs();
    const timer = window.setInterval(() => void refreshHostProcs(), 2500);
    return () => window.clearInterval(timer);
  }, [tab, procScope, refreshHostProcs]);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      const mem = readHeapMemory();
      setNow(Date.now());
      setHeap(mem);
      try {
        const data = await apiFetch<ServerMetricsResponse>('/api/system/metrics');
        if (!active) return;
        setServerMetrics(data);
        setMetricsError(false);
        if (mem) {
          const mb = Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
          setHeapHistory((prev) => {
            const next = new Map(prev);
            next.set(data.current.timestamp, mb);
            if (next.size > 60) {
              const first = next.keys().next().value;
              if (first !== undefined) next.delete(first);
            }
            return next;
          });
        }
      } catch {
        if (active) setMetricsError(true);
      }
    };

    poll();
    const timer = window.setInterval(poll, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const chartData: ChartPoint[] = useMemo(() => {
    if (!serverMetrics?.history?.length) return [];
    return serverMetrics.history.map((s) => ({
      time: formatClockTick(s.timestamp),
      cpu: s.cpuPercent,
      ram: s.ramPercent,
      heapMB: heapHistory.get(s.timestamp) ?? null,
    }));
  }, [serverMetrics, heapHistory]);

  const heapData = useMemo(() => chartData.filter((d) => d.heapMB !== null), [chartData]);

  const wm = windowManager;
  const rows = useMemo(() => {
    if (!wm) return [];
    const q = query.trim().toLowerCase();
    const list = wm.windows.filter((w) => {
      if (statusFilter === 'active' && w.minimized) return false;
      if (statusFilter === 'minimized' && !w.minimized) return false;
      if (statusFilter === 'errors') {
        const h = wm.healthMap[w.id]?.status;
        if (h !== 'crashed' && h !== 'unresponsive') return false;
      }
      if (!q) return true;
      return (
        w.title.toLowerCase().includes(q) ||
        w.appId.toLowerCase().includes(q) ||
        w.id.toLowerCase().includes(q)
      );
    });

    const rankStatus = (w: WindowState) => {
      const h = wm.healthMap[w.id]?.status || 'nominal';
      if (h === 'crashed') return 0;
      if (h === 'unresponsive') return 1;
      if (wm.focusedId === w.id && !w.minimized) return 2;
      if (!w.minimized) return 3;
      return 4;
    };

    return list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'uptime') return a.openedAt - b.openedAt;
      if (sortBy === 'status') return rankStatus(a) - rankStatus(b);
      return b.zIndex - a.zIndex;
    });
  }, [wm, query, sortBy, statusFilter]);

  const handleExportSnapshot = () => {
    if (!wm) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      workspaceSize: wm.workspaceSize,
      windows: wm.windows.map((w) => ({
        id: w.id,
        appId: w.appId,
        title: w.title,
        minimized: w.minimized,
        maximized: w.maximized,
        zIndex: w.zIndex,
        health: wm.healthMap[w.id]?.status || 'nominal',
      })),
      services,
      serverMetrics: serverMetrics?.current || null,
      jsHeapBytes: heap?.usedJSHeapSize || null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nos-telemetry-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('Exported system process & telemetry snapshot.', 'success', 'taskmgr');
  };

  if (!wm) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--nos-muted)]">
        Window manager bridge unavailable.
      </div>
    );
  }

  const crashedCount = wm.windows.filter((w) => wm.healthMap[w.id]?.status === 'crashed').length;
  const minimizedCount = wm.windows.filter((w) => w.minimized).length;
  const latest = serverMetrics?.current;

  return (
    <div style={{ background: 'var(--nos-fill)' }} className="flex h-full min-h-0 flex-col text-xs text-[var(--nos-text)]">
      {/* Top Toolbar & Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] px-4 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('processes')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${tab === 'processes' ? 'nos-btn-primary' : ''}`}
          >
            <Activity className="h-3.5 w-3.5" />
            Processes ({wm.windows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('services')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${tab === 'services' ? 'nos-btn-primary' : ''}`}
          >
            <Layers className="h-3.5 w-3.5" />
            Native Services ({services.filter((s) => s.status === 'running').length}/{services.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('kernel')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${tab === 'kernel' ? 'nos-btn-primary' : ''}`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Kernel
          </button>
          <button
            type="button"
            onClick={() => setTab('hal')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${tab === 'hal' ? 'nos-btn-primary' : ''}`}
          >
            <Cpu className="h-3.5 w-3.5" />
            HAL &amp; Hardware
          </button>
          <button
            type="button"
            onClick={() => setTab('bootable')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${tab === 'bootable' ? 'nos-btn-primary' : ''}`}
          >
            <Activity className="h-3.5 w-3.5" />
            Bottlenecks &amp; Bootable
          </button>
        </div>

        {tab === 'processes' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportSnapshot}
              className="nos-btn py-1 px-2.5 text-[11px]"
              title="Download JSON snapshot of active processes, daemons, and telemetry"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => {
                wm.resetAllBounds();
                notify('All windows reset inside safe workspace bounds.', 'success');
              }}
              className="nos-btn py-1 px-2.5 text-[11px]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Reset Bounds
            </button>
            <button
              type="button"
              onClick={() => {
                wm.clearSavedSession();
                notify('Cleared saved workspace session snapshot.', 'info');
              }}
              className="nos-btn py-1 px-2.5 text-[11px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Session
            </button>
          </div>
        )}
      </div>

      {tab === 'processes' && (
        <>
          {/* Live Historical Sparklines */}
          <div className="grid grid-cols-1 gap-2 border-b border-[var(--nos-border)] px-3.5 py-2.5 sm:grid-cols-3">
            <div style={{ background: 'var(--nos-fill)' }} className="rounded-xl border border-[var(--nos-border)] px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">
                  Server CPU ({serverMetrics?.cpuCores || '—'} cores)
                </span>
                <span className="font-mono-tabular text-sm font-semibold text-[#2f6fde] dark:text-[#7db3ff]">
                  {latest ? `${latest.cpuPercent.toFixed(1)}%` : metricsError ? 'Err' : '—'}
                </span>
              </div>
              <div className="mt-1.5 h-16 w-full">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="nosCpuGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#6da8ff" stopOpacity={0.42} />
                          <stop offset="100%" stopColor="#6da8ff" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <YAxis domain={[0, 100]} hide />
                      <Tooltip content={<SparkTooltip label="CPU" unit="%" />} />
                      <Area type="monotone" dataKey="cpu" stroke="#6da8ff" strokeWidth={1.8} fill="url(#nosCpuGrad)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center text-[10px] text-[var(--nos-muted)]">
                    {metricsError ? 'Telemetry unavailable' : 'Sampling CPU ticks…'}
                  </div>
                )}
              </div>
            </div>

            <div style={{ background: 'var(--nos-fill)' }} className="rounded-xl border border-[var(--nos-border)] px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">
                  Server RAM {latest ? `(${formatBytes(latest.rssBytes)} RSS)` : ''}
                </span>
                <span className="font-mono-tabular text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  {latest ? `${latest.ramPercent.toFixed(1)}%` : metricsError ? 'Err' : '—'}
                </span>
              </div>
              <div className="mt-1.5 h-16 w-full">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="nosRamGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34d399" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="#34d399" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <YAxis domain={[0, 100]} hide />
                      <Tooltip content={<SparkTooltip label="RAM" unit="%" />} />
                      <Area type="monotone" dataKey="ram" stroke="#34d399" strokeWidth={1.8} fill="url(#nosRamGrad)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center text-[10px] text-[var(--nos-muted)]">
                    {metricsError ? 'Telemetry unavailable' : 'Sampling RAM…'}
                  </div>
                )}
              </div>
            </div>

            <div style={{ background: 'var(--nos-fill)' }} className="rounded-xl border border-[var(--nos-border)] px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">
                  Browser JS Heap
                </span>
                <span className="font-mono-tabular text-sm font-semibold text-violet-700 dark:text-violet-400">
                  {heap ? formatBytes(heap.usedJSHeapSize) : 'N/A'}
                </span>
              </div>
              <div className="mt-1.5 h-16 w-full">
                {heap && heapData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={heapData} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="nosHeapGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#a78bfa" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="#a78bfa" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <YAxis domain={['auto', 'auto']} hide />
                      <Tooltip content={<SparkTooltip label="Heap" unit=" MB" />} />
                      <Area type="monotone" dataKey="heapMB" stroke="#a78bfa" strokeWidth={1.8} fill="url(#nosHeapGrad)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center text-[10px] text-[var(--nos-muted)]">
                    {heap ? 'Collecting heap trend…' : 'Unavailable in this browser'}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ background: 'var(--nos-fill)' }} className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-[var(--nos-border)] px-4 py-1.5 text-[11px] text-[var(--nos-muted)] font-mono-tabular">
            <span>
              Windows: <strong className="text-[var(--nos-text)]">{wm.windows.length}</strong> ({minimizedCount} min{crashedCount > 0 ? `, ${crashedCount} err` : ''})
            </span>
            <span>
              Workspace: <strong className="text-[var(--nos-text)]">{wm.workspaceSize.width}×{wm.workspaceSize.height}</strong>
            </span>
            <span>
              Stalls: <strong className="text-[var(--nos-text)]">{wm.longTaskCount}</strong>
              {wm.lastLongTaskMs > 0 ? ` (${Math.round(wm.lastLongTaskMs)}ms)` : ''}
            </span>
            {latest ? (
              <span>
                Host: <strong className="text-[var(--nos-text)]">{formatBytes(latest.ramUsedBytes)} / {formatBytes(latest.ramTotalBytes)}</strong>
              </span>
            ) : null}
          </div>

          {wm.swUpdateReady && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/30 bg-amber-500/10 px-4 py-2 text-[11px]">
              <span>A newer nOS build is cached and ready to activate.</span>
              <button
                type="button"
                onClick={wm.applySwUpdate}
                className="nos-btn border-amber-300/40 bg-amber-400/20 py-1 px-2.5 text-[11px]"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh to Update
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--nos-border)] px-4 py-2">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--nos-border)] bg-black/15 p-0.5">
              <button
                type="button"
                onClick={() => setProcScope('windows')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  procScope === 'windows'
                    ? 'bg-[var(--nos-primary)]/25 text-[var(--nos-text)]'
                    : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                nOS Windows ({wm.windows.length})
              </button>
              <button
                type="button"
                onClick={() => setProcScope('native')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  procScope === 'native'
                    ? 'bg-[var(--nos-primary)]/25 text-[var(--nos-text)]'
                    : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                Host /proc (C11)
              </button>
            </div>
            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={procScope === 'native' ? 'Filter host processes by name or PID...' : 'Filter windows by title or app ID...'}
                className="nos-input py-1.5 pl-8 text-xs"
              />
            </div>
            {procScope === 'windows' ? (
              <>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  aria-label="Filter process status"
                  className="nos-input w-auto py-1.5 text-xs"
                >
                  <option value="all">Status: All</option>
                  <option value="active">Status: Active</option>
                  <option value="minimized">Status: Minimized</option>
                  <option value="errors">Status: Errors ({crashedCount})</option>
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  aria-label="Sort processes"
                  className="nos-input w-auto py-1.5 text-xs"
                >
                  <option value="zIndex">Sort: Stack Order</option>
                  <option value="title">Sort: Title</option>
                  <option value="uptime">Sort: Uptime</option>
                  <option value="status">Sort: Health Status</option>
                </select>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void refreshHostProcs()}
                className="nos-btn py-1.5 px-2.5 text-[11px]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh /proc
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {procScope === 'native' ? (
              hostProcsError ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[var(--nos-muted)]">
                  <p>{hostProcsError}</p>
                  <button type="button" onClick={() => void refreshHostProcs()} className="nos-btn text-xs">
                    Retry nos-hald
                  </button>
                </div>
              ) : (
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead style={{ background: 'var(--nos-overlay-bg)' }} className="sticky top-0 z-10 border-b border-[var(--nos-border)] backdrop-blur-md text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">
                    <tr>
                      <th className="px-4 py-2 font-semibold">PID / Command</th>
                      <th className="px-3 py-2 font-semibold">State</th>
                      <th className="px-3 py-2 text-right font-semibold">Nice</th>
                      <th className="px-3 py-2 text-right font-semibold">RSS</th>
                      <th className="px-4 py-2 text-right font-semibold">Signals</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nos-border)]">
                    {hostProcs
                      .filter((p) => {
                        const q = query.trim().toLowerCase();
                        return !q || p.name.toLowerCase().includes(q) || String(p.pid).includes(q);
                      })
                      .map((proc) => (
                        <tr key={proc.pid} className="hover:bg-white/[0.04]">
                          <td className="px-4 py-2 font-mono-tabular">
                            <div className="font-medium text-[var(--nos-text)]">{proc.name}</div>
                            <div className="text-[10px] text-[var(--nos-muted)]">
                              PID {proc.pid} · PPID {proc.ppid} · UID {proc.uid}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[11px]">{proc.state}</td>
                          <td className="px-3 py-2 text-right font-mono-tabular text-[11px]">{proc.nice}</td>
                          <td className="px-3 py-2 text-right font-mono-tabular text-[11px]">{formatBytes(proc.rss_bytes)}</td>
                          <td className="px-4 py-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void platformHal.native
                                    .signalHostProcess(proc.pid, proc.state === 'T' ? 'SIGCONT' : 'SIGSTOP')
                                    .then(() => {
                                      notify(`Sent ${proc.state === 'T' ? 'SIGCONT' : 'SIGSTOP'} to PID ${proc.pid}.`, 'info');
                                      void refreshHostProcs();
                                    })
                                    .catch((e) => notify(e instanceof Error ? e.message : 'Signal failed.', 'error'))
                                }
                                className="rounded-lg px-2 py-1 text-[10px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                                title={proc.state === 'T' ? 'Resume (SIGCONT)' : 'Pause (SIGSTOP)'}
                              >
                                {proc.state === 'T' ? 'CONT' : 'STOP'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void platformHal.native
                                    .signalHostProcess(proc.pid, 'SIGTERM')
                                    .then(() => {
                                      notify(`Sent SIGTERM to PID ${proc.pid}.`, 'warning');
                                      void refreshHostProcs();
                                    })
                                    .catch((e) => notify(e instanceof Error ? e.message : 'Signal failed.', 'error'))
                                }
                                className="rounded-lg px-2 py-1 text-[10px] text-red-400 hover:bg-red-500/20"
                                title="Terminate (SIGTERM)"
                              >
                                TERM
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )
            ) : rows.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-xs text-[var(--nos-muted)]">
                  {wm.windows.length === 0 ? 'No open windows.' : 'No windows match your filter.'}
                </p>
                <button type="button" onClick={() => openApp('files')} className="nos-btn nos-btn-primary text-xs">
                  Launch Files
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[560px] border-collapse text-left">
                <thead style={{ background: 'var(--nos-overlay-bg)' }} className="sticky top-0 z-10 border-b border-[var(--nos-border)] backdrop-blur-md text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Window</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Bounds</th>
                    <th className="px-3 py-2 text-right font-semibold">Uptime</th>
                    <th className="px-4 py-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nos-border)]">
                  {rows.map((win) => {
                    const health = wm.healthMap[win.id];
                    const isFocused = wm.focusedId === win.id && !win.minimized;
                    const statusLabel =
                      health?.status === 'crashed'
                        ? 'Crashed'
                        : health?.status === 'unresponsive'
                        ? 'Unresponsive'
                        : isFocused
                        ? 'Active'
                        : win.minimized
                        ? 'Minimized'
                        : 'Background';
                    const statusColor =
                      health?.status === 'crashed'
                        ? 'text-red-600 dark:text-red-400'
                        : health?.status === 'unresponsive'
                        ? 'text-amber-700 dark:text-amber-400'
                        : isFocused
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[var(--nos-muted)]';

                    return (
                      <tr key={win.id} className="hover:bg-white/[0.04]">
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <AppIconBadge appId={win.appId} size="xs" />
                            <div className="min-w-0">
                              <div className="truncate font-medium">{win.title}</div>
                              <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                                {win.appId} · z{win.zIndex}
                                {win.crashCount > 0 ? ` · ${win.crashCount} err` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className={`px-3 py-2 font-medium ${statusColor}`}>
                          {statusLabel}
                          {health?.lastError ? (
                            <div className="max-w-[160px] truncate font-mono-tabular text-[10px] text-red-400" title={health.lastError}>
                              {health.lastError}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                          {win.maximized
                            ? 'Maximized'
                            : win.snapped !== 'none'
                            ? `Snap ${win.snapped}`
                            : `${win.width}×${win.height} @ ${win.x},${win.y}`}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                          {formatDuration(now - win.openedAt)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => wm.focusWindow(win.id)}
                              className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                              title="Focus window"
                            >
                              <Focus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                wm.restartWindow(win.id);
                                notify(`Restarted ${win.title}.`, 'info');
                              }}
                              className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                              title="Restart window"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                wm.resetWindowBounds(win.id);
                                notify(`Reset bounds for ${win.title}.`, 'info');
                              }}
                              className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                              title="Reset size & position"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => wm.closeWindow(win.id)}
                              className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-red-500/20 hover:text-red-400"
                              title="End window"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {tab === 'services' && (
        <div className="min-h-0 flex-1 overflow-auto p-4 space-y-2.5">
          <p className="text-[11px] text-[var(--nos-muted)]">
            Native kernel daemons abstracting files, hardware, clipboard, timers, notifications, and sync so user apps stay portable toward a BIOS runtime.
          </p>
          <div className="space-y-2">
            {services.map((svc) => {
              const tone =
                svc.status === 'running'
                  ? 'bg-emerald-400'
                  : svc.status === 'degraded'
                  ? 'bg-amber-400'
                  : 'bg-red-400';
              return (
                <div
                  key={svc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${tone}`} />
                      <span className="font-semibold">{svc.name}</span>
                      <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                        {svc.status} · up {formatDuration(now - svc.startedAt)} · {svc.restarts} restarts
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--nos-muted)]">{svc.role}</div>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-[var(--nos-primary)]">{svc.detail}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {svc.status === 'stopped' ? (
                      <button
                        type="button"
                        onClick={() => nativeKernel.startService(svc.id).then(() => notify(`Started ${svc.id}.`, 'success'))}
                        className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]"
                      >
                        <Play className="h-3 w-3" /> Start
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => nativeKernel.restartService(svc.id).then(() => notify(`Restarted ${svc.id}.`, 'info'))}
                          className="nos-btn py-1 px-2.5 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" /> Restart
                        </button>
                        {!svc.critical && (
                          <button
                            type="button"
                            onClick={() => nativeKernel.stopService(svc.id).then(() => notify(`Stopped ${svc.id}.`, 'warning'))}
                            className="nos-btn nos-btn-danger py-1 px-2.5 text-[11px]"
                          >
                            <Square className="h-3 w-3" /> Stop
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'hal' && (
        <div className="min-h-0 flex-1 overflow-auto p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">Hardware Abstraction Layer (hald)</div>
              <div className="text-[11px] text-[var(--nos-muted)]">
                Current driver target: <span className="font-mono-tabular font-semibold text-[var(--nos-text)]">{halSnap?.target || platformHal.target}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {halSnap?.wakeLockSupported && (
                <button
                  type="button"
                  onClick={async () => {
                    const next = !halSnap.wakeLockActive;
                    try {
                      await platformHal.power.setWakeLock(next);
                      await probeHal();
                      notify(next ? 'Screen Wake Lock engaged.' : 'Screen Wake Lock released.', 'info');
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Unable to toggle Screen Wake Lock.', 'warning');
                    }
                  }}
                  className={`nos-btn py-1.5 text-[11px] ${halSnap.wakeLockActive ? 'nos-btn-primary' : ''}`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  {halSnap.wakeLockActive ? 'Wake Lock Active' : 'Keep Screen Awake'}
                </button>
              )}
              <button type="button" onClick={probeHal} disabled={halLoading} className="nos-btn py-1.5 text-[11px]">
                <RefreshCw className={`h-3.5 w-3.5 ${halLoading ? 'animate-spin' : ''}`} /> Re-probe
              </button>
            </div>
          </div>

          {halSnap ? (
            <div className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ['HAL Target', halSnap.target],
                  ['C11 Daemon (nos-hald)', daemonStatus?.available ? `${daemonStatus.version || 'Active'}` : 'Standby / Unavailable'],
                  ['SQLite WAL Store', sqliteStatus?.enabled ? `${sqliteStatus.journalMode.toUpperCase()} · v${sqliteStatus.schemaVersion} (${sqliteStatus.kvCount} KV)` : 'JSON Fallback'],
                  ['Logical CPU Cores', String(halSnap.cpuCores)],
                  ['Device RAM Hint', halSnap.deviceMemoryGb ? `${halSnap.deviceMemoryGb} GB` : 'Restricted'],
                  ['Display Viewport', `${halSnap.displayWidth}×${halSnap.displayHeight} @ ${halSnap.pixelRatio}x`],
                  ['Network Link', halSnap.online ? `Online${halSnap.connectionType ? ` (${halSnap.connectionType})` : ''}` : 'Offline'],
                  ['WebGPU Adapter', halSnap.webGpuAvailable ? halSnap.webGpuAdapterName || 'Ready' : 'Canvas2D Fallback'],
                  ['WebAssembly', halSnap.wasmAvailable ? 'Supported' : 'Unavailable'],
                  ['OPFS Block Store', halSnap.opfsAvailable ? 'Supported' : 'Unavailable'],
                  ['COI / SharedArrayBuffer', `${halSnap.coiActive ? 'COI Active' : 'No COI'} · ${halSnap.sharedArrayBuffer ? 'SAB Ready' : 'No SAB'}`],
                  ['Wake Lock API', halSnap.wakeLockSupported ? (halSnap.wakeLockActive ? 'Engaged' : 'Standby') : 'Unsupported'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--nos-muted)]">{k}</div>
                    <div className="mt-1 truncate font-mono-tabular text-xs font-medium" title={v}>
                      {v}
                    </div>
                  </div>
                ))}
              </div>

              {nativeHal && (
                <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.02] p-3 space-y-2">
                  <div className="text-[11px] font-semibold">Linux Kernel Hardware Telemetry (/proc &amp; /sys via nos-hald)</div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 font-mono-tabular text-[11px]">
                    <div className="rounded-lg border border-[var(--nos-border)] p-2">
                      <div className="text-[10px] text-[var(--nos-muted)]">cgroups v2</div>
                      <div>{nativeHal.cgroup.v2 ? `Active · ${formatBytes(nativeHal.cgroup.memory_current_bytes)}` : 'Not mounted'}</div>
                    </div>
                    <div className="rounded-lg border border-[var(--nos-border)] p-2">
                      <div className="text-[10px] text-[var(--nos-muted)]">Power / Battery</div>
                      <div>
                        {nativeHal.battery.present
                          ? `${nativeHal.battery.capacity_pct}% (${nativeHal.battery.status})`
                          : nativeHal.battery.ac_online
                          ? 'AC Mains Online'
                          : 'Host AC / Virtual'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--nos-border)] p-2">
                      <div className="text-[10px] text-[var(--nos-muted)]">PipeWire Audio</div>
                      <div>
                        {nativeHal.audio.available
                          ? `${nativeHal.audio.volume_pct}%${nativeHal.audio.muted ? ' [MUTED]' : ''}`
                          : 'Browser WebAudio'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--nos-border)] p-2">
                      <div className="text-[10px] text-[var(--nos-muted)]">Wayland / labwc</div>
                      <div>
                        {nativeHal.wayland.active
                          ? `${nativeHal.wayland.display}${nativeHal.wayland.labwc ? ' (labwc)' : ''}`
                          : 'Headless / Server Host'}
                      </div>
                    </div>
                  </div>
                  {nativeHal.net.length > 0 && (
                    <div className="text-[10px] font-mono-tabular text-[var(--nos-muted)]">
                      NICs:{' '}
                      {nativeHal.net
                        .map((n) => `${n.name}[${n.operstate} rx=${formatBytes(n.rx_bytes)} tx=${formatBytes(n.tx_bytes)}]`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-[var(--nos-muted)]">Probing hardware capabilities…</div>
          )}
        </div>
      )}

      {tab === 'kernel' && (
        <KernelInspectorPanel notify={(msg, tone) => notify(msg, tone, 'taskmgr')} />
      )}

      {tab === 'bootable' && (
        <BootableReadinessPanel
          settings={settings}
          notify={(msg, tone) => notify(msg, tone, 'taskmgr')}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] px-4 py-1.5 text-[10px] text-[var(--nos-muted)] font-mono-tabular">
        <span>Cache: {wm.swVersion || 'Dev mode (live)'}</span>
        <span>
          {heap ? `Heap Limit: ${formatBytes(heap.jsHeapSizeLimit)}` : 'Memory API unavailable in this browser'}
        </span>
      </div>
    </div>
  );
};

export default TaskManagerApp;
