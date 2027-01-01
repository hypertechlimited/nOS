import React, { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  Moon,
  Pause,
  Play,
  Send,
  Shield,
  Skull,
  Terminal,
  Zap,
} from 'lucide-react';
import type {
  KernelEfficiencySummary,
  KernelIpcMessage,
  KernelMemoryStats,
  KernelPowerProfile,
  KernelProcess,
  KernelSyscallRecord,
} from '../types/os';
import { nativeKernel } from '../services/kernel';

interface KernelInspectorPanelProps {
  notify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

type KernelSubTab = 'scheduler' | 'memory' | 'power' | 'ipc' | 'syscalls' | 'caps';

export const KernelInspectorPanel: React.FC<KernelInspectorPanelProps> = ({ notify }) => {
  const [sub, setSub] = useState<KernelSubTab>('scheduler');
  const [procs, setProcs] = useState<KernelProcess[]>(() => nativeKernel.getProcesses());
  const [mem, setMem] = useState<KernelMemoryStats>(() => nativeKernel.getMemoryStats());
  const [ipc, setIpc] = useState<KernelIpcMessage[]>(() => nativeKernel.getIpcHistory(40));
  const [syscalls, setSyscalls] = useState<KernelSyscallRecord[]>(() => nativeKernel.getSyscallLog(50));
  const [ticks, setTicks] = useState(() => nativeKernel.getSchedulerTicks());
  const [efficiency, setEfficiency] = useState<KernelEfficiencySummary>(() =>
    nativeKernel.getEfficiencySummary()
  );
  const [ipcChannel, setIpcChannel] = useState('kernel.demo');
  const [ipcPayload, setIpcPayload] = useState('{"hello":"nOS"}');
  const [processQuery, setProcessQuery] = useState('');

  useEffect(() => {
    const sync = () => {
      setProcs(nativeKernel.getProcesses());
      setMem(nativeKernel.getMemoryStats());
      setIpc(nativeKernel.getIpcHistory(40));
      setSyscalls(nativeKernel.getSyscallLog(50));
      setTicks(nativeKernel.getSchedulerTicks());
      setEfficiency(nativeKernel.getEfficiencySummary());
    };
    const unsub = nativeKernel.subscribe(sync);
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    const { tickIntervalMs, quantumMs } = nativeKernel.getTickConfig();
    const t = window.setInterval(() => nativeKernel.tickScheduler(quantumMs), tickIntervalMs);
    return () => {
      window.clearInterval(t);
    };
  }, [efficiency.profile, efficiency.tickIntervalMs, efficiency.quantumMs]);

  const capsList = nativeKernel.listAllCapabilityGrants();

  const sendTestIpc = () => {
    let parsed: unknown = ipcPayload;
    try { parsed = JSON.parse(ipcPayload); } catch { /* send raw string */ }
    nativeKernel.sendIpc(ipcChannel.trim() || 'kernel.demo', 'taskmgr', parsed);
    notify(`Sent IPC message to "${ipcChannel}"`, 'success');
  };

  return (
    <div className="flex-1 space-y-3 overflow-auto p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Kernel inspector views">
          {(
            [
              ['scheduler', `Processes (${procs.length})`, Cpu],
              ['memory', 'Memory Pages', HardDrive],
              ['power', 'Efficiency & Power', Zap],
              ['ipc', `IPC Bus (${ipc.length})`, Send],
              ['syscalls', `Syscalls (${syscalls.length})`, Terminal],
              ['caps', 'Capabilities', Shield],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = sub === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSub(id)}
                style={{
                  background: active ? 'color-mix(in srgb, var(--nos-primary) 16%, transparent)' : 'var(--nos-fill)',
                  color: active ? 'var(--nos-primary)' : 'var(--nos-muted)',
                  borderColor: active ? 'color-mix(in srgb, var(--nos-primary) 40%, transparent)' : 'var(--nos-border)',
                }}
                className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition"
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            );
          })}
        </div>
        <div className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
          {efficiency.profile.toUpperCase()} · {efficiency.tickIntervalMs}ms · Ticks: {ticks} · Uptime: {Math.round(nativeKernel.getUptimeMs() / 1000)}s
        </div>
      </div>

      {sub === 'scheduler' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={processQuery}
              onChange={(e) => setProcessQuery(e.target.value)}
              placeholder="Filter processes by name, PID, or state…"
              aria-label="Filter kernel processes"
              className="nos-input max-w-xs py-1 text-[11px]"
            />
            <button
              type="button"
              onClick={() => {
                const res = nativeKernel.tickScheduler(efficiency.quantumMs);
                notify(`Advanced scheduler to tick #${res.ticks} (${res.activeCount} active).`, 'info');
              }}
              className="nos-btn px-2.5 py-1 text-[11px]"
            >
              <Play className="h-3 w-3" />
              Run Tick
            </button>
          </div>

          <div
            style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
            className="overflow-x-auto rounded-2xl border"
          >
            <table className="w-full text-left text-[11px]">
              <thead style={{ borderColor: 'var(--nos-border)' }} className="border-b text-[var(--nos-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">PID</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Kind</th>
                  <th className="px-3 py-2 font-medium">State</th>
                  <th className="px-3 py-2 font-medium">Prio</th>
                  <th className="px-3 py-2 font-medium">Pages</th>
                  <th className="px-3 py-2 font-medium">CPU ms</th>
                  <th className="px-3 py-2 text-right font-medium">Signals</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nos-border)]">
                {procs
                  .filter((p) => {
                    const q = processQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.name.toLowerCase().includes(q) ||
                      String(p.pid).includes(q) ||
                      p.state.toLowerCase().includes(q) ||
                      p.kind.toLowerCase().includes(q)
                    );
                  })
                  .map((p) => (
                    <tr key={p.pid} className="hover:bg-[var(--nos-fill-hover)]">
                      <td className="px-3 py-2 font-mono-tabular text-[var(--nos-muted)]">{p.pid}</td>
                      <td className="px-3 py-2 font-medium text-[var(--nos-text)]">{p.name}</td>
                      <td className="px-3 py-2 text-[var(--nos-muted)]">{p.kind}</td>
                      <td className="px-3 py-2">
                        <span
                          className={
                            p.state === 'running'
                              ? 'text-[var(--nos-text-success)]'
                              : p.state === 'blocked' || p.state === 'zombie'
                                ? 'text-[var(--nos-text-warning)]'
                                : 'text-[var(--nos-muted)]'
                          }
                        >
                          {p.state}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono-tabular">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const res = nativeKernel.reniceProcess(p.pid, p.priority - 1);
                              if (res.ok) notify(`PID ${p.pid} priority → ${res.priority}`, 'info');
                            }}
                            disabled={p.priority <= 0}
                            className="rounded px-1 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-active)] hover:text-[var(--nos-text)] disabled:opacity-30"
                            title="Higher priority (lower value)"
                          >
                            −
                          </button>
                          <span className="w-4 text-center">{p.priority}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const res = nativeKernel.reniceProcess(p.pid, p.priority + 1);
                              if (res.ok) notify(`PID ${p.pid} priority → ${res.priority}`, 'info');
                            }}
                            disabled={p.priority >= 20}
                            className="rounded px-1 text-[var(--nos-muted)] hover:bg-[var(--nos-fill-active)] hover:text-[var(--nos-text)] disabled:opacity-30"
                            title="Lower priority (higher value)"
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono-tabular">{p.pages}p</td>
                      <td className="px-3 py-2 font-mono-tabular">{p.cpuTimeMs.toFixed(1)}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const sig = p.state === 'blocked' ? 'SIGCONT' : 'SIGSTOP';
                              const res = nativeKernel.sendSignal(p.pid, sig);
                              notify(
                                res.ok ? `${sig} -> PID ${p.pid}` : res.reason || 'Signal denied',
                                res.ok ? 'info' : 'warning'
                              );
                            }}
                            className="nos-btn p-1"
                            title={p.state === 'blocked' ? 'SIGCONT (Resume)' : 'SIGSTOP (Pause)'}
                          >
                            {p.state === 'blocked' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = nativeKernel.sendSignal(p.pid, 'SIGKILL');
                              notify(
                                res.ok ? `SIGKILL -> PID ${p.pid}` : res.reason || 'Signal denied',
                                res.ok ? 'warning' : 'error'
                              );
                            }}
                            className="nos-btn p-1 text-[var(--nos-text-danger)]"
                            title="SIGKILL"
                          >
                            <Skull className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sub === 'memory' && (
        <div className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-4">
            {[
              ['Total Slab', `${((mem.totalPages * mem.pageSizeKb) / 1024).toFixed(0)} MB`],
              ['Used Pages', `${mem.usedPages} / ${mem.totalPages}`],
              ['Kernel / User', `${mem.kernelPages}p / ${mem.userPages}p`],
              ['Page Faults', String(mem.pageFaults)],
            ].map(([lbl, val]) => (
              <div key={lbl} style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }} className="rounded-xl border p-3">
                <div className="text-[11px] text-[var(--nos-muted)]">{lbl}</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-[var(--nos-text)]">{val}</div>
              </div>
            ))}
          </div>
          <div style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }} className="rounded-2xl border p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[var(--nos-text)]">Virtual Page Allocation ({mem.pageSizeKb} KB pages)</span>
              <span className="font-mono-tabular text-[var(--nos-muted)]">{mem.utilizationPct}% used</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full" style={{ background: 'var(--nos-fill-active)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, mem.utilizationPct))}%`, background: 'var(--nos-primary)' }}
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const res = nativeKernel.allocPages(1, 64);
                  notify(res.ok ? 'Allocated 64 pages (256 KB) to nos-init.' : 'Out of pages!', res.ok ? 'success' : 'error');
                }}
                className="nos-btn px-2.5 py-1 text-[11px]"
              >
                + Allocate 64 Pages
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = nativeKernel.freePages(1, 64);
                  notify(`Released pages. nos-init now holds ${res.pages}p.`, 'info');
                }}
                className="nos-btn px-2.5 py-1 text-[11px]"
              >
                - Free 64 Pages
              </button>
            </div>
          </div>
        </div>
      )}

      {sub === 'power' && (
        <div className="space-y-3">
          <div
            style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[var(--nos-text)]">Scheduler Power Governor</div>
              <div className="text-[11px] text-[var(--nos-muted)]">
                Tune timer wakeups and CPU quantum for battery life or workstation throughput.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['eco', 'Eco'],
                  ['balanced', 'Balanced'],
                  ['performance', 'Performance'],
                ] as ReadonlyArray<[KernelPowerProfile, string]>
              ).map(([profile, label]) => {
                const active = efficiency.profile === profile;
                return (
                  <button
                    key={profile}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      nativeKernel.setPowerProfile(profile);
                      notify(`Power governor switched to ${label}.`, 'info');
                    }}
                    style={{
                      background: active
                        ? 'color-mix(in srgb, var(--nos-primary) 18%, transparent)'
                        : 'var(--nos-input-bg)',
                      color: active ? 'var(--nos-primary)' : 'var(--nos-text)',
                      borderColor: active
                        ? 'color-mix(in srgb, var(--nos-primary) 45%, transparent)'
                        : 'var(--nos-border)',
                    }}
                    className="whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition"
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  const res = nativeKernel.hibernateIdleProcesses();
                  if (res.reclaimedPages > 0) {
                    notify(
                      `Hibernated ${res.hibernatedCount} idle app${res.hibernatedCount === 1 ? '' : 's'} · reclaimed ${res.reclaimedPages * 4} KB (${res.reclaimedPages}p).`,
                      'success'
                    );
                  } else {
                    notify('All idle apps are already at low-power baseline.', 'info');
                  }
                }}
                className="nos-btn whitespace-nowrap shrink-0 px-2.5 py-1 text-[11px]"
              >
                <Moon className="h-3 w-3" />
                Hibernate Idle Apps
              </button>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-4">
            {[
              ['Active / Sleeping / Blocked', `${efficiency.activeProcesses} / ${efficiency.sleepingProcesses} / ${efficiency.blockedProcesses}`],
              ['Reclaimed Pages', `${efficiency.reclaimedPagesTotal}p (${efficiency.reclaimedPagesTotal * 4} KB)`],
              ['Avg Syscall Latency', `${efficiency.avgSyscallLatencyMs.toFixed(2)} ms`],
              ['Tick / Quantum', `${efficiency.tickIntervalMs}ms · ${efficiency.quantumMs}ms`],
            ].map(([lbl, val]) => (
              <div
                key={lbl}
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="rounded-xl border p-3"
              >
                <div className="text-[11px] text-[var(--nos-muted)]">{lbl}</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-[var(--nos-text)]">
                  {val}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nos-muted)]">
              <Activity className="h-3.5 w-3.5" />
              Live Bottleneck Diagnostics
            </div>
            <div className="grid gap-2">
              {efficiency.bottlenecks.map((item) => {
                const severityLabel =
                  item.severity === 'high' ? 'High' : item.severity === 'warn' ? 'Watch' : 'Nominal';
                const severityColor =
                  item.severity === 'high'
                    ? 'var(--nos-text-danger)'
                    : item.severity === 'warn'
                    ? 'var(--nos-text-warning)'
                    : 'var(--nos-text-success)';
                return (
                  <div
                    key={item.id}
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="rounded-xl border p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--nos-text)]">{item.area}</span>
                      <span
                        style={{ color: severityColor }}
                        className="font-mono-tabular text-[11px] font-semibold"
                      >
                        {severityLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--nos-text)]">{item.detail}</p>
                    <p className="mt-0.5 text-[11px] text-[var(--nos-muted)]">{item.recommendation}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {sub === 'ipc' && (
        <div className="space-y-3">
          <div style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }} className="flex flex-wrap items-center gap-2 rounded-2xl border p-3">
            <input
              value={ipcChannel}
              onChange={(e) => setIpcChannel(e.target.value)}
              placeholder="channel"
              style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
              className="w-36 rounded-lg border px-2.5 py-1 font-mono-tabular text-[11px] outline-none"
            />
            <input
              value={ipcPayload}
              onChange={(e) => setIpcPayload(e.target.value)}
              placeholder="JSON payload"
              style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
              className="min-w-[160px] flex-1 rounded-lg border px-2.5 py-1 font-mono-tabular text-[11px] outline-none"
            />
            <button type="button" onClick={sendTestIpc} className="nos-btn nos-btn-primary px-3 py-1 text-[11px]">
              <Send className="h-3 w-3" />
              Emit
            </button>
          </div>
          <div style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)' }} className="rounded-2xl border p-3 space-y-1.5 font-mono-tabular text-[11px]">
            {ipc.length === 0 ? (
              <div className="text-[var(--nos-muted)]">No IPC messages yet. Emit one above or from Dev Studio.</div>
            ) : (
              ipc.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--nos-border)] pb-1.5 last:border-b-0 last:pb-0">
                  <span className="text-[var(--nos-primary)]">{m.channel}</span>
                  <span className="text-[var(--nos-muted)]">from {m.sender}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--nos-text)]">{JSON.stringify(m.payload)}</span>
                  <span className="text-[10px] text-[var(--nos-muted)]">{new Date(m.ts).toLocaleTimeString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sub === 'syscalls' && (
        <div style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)' }} className="rounded-2xl border p-3 space-y-1 font-mono-tabular text-[11px]">
          {syscalls.map((sc) => (
            <div key={sc.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--nos-border)] py-1 last:border-b-0">
              <span className="w-8 text-[var(--nos-muted)]">#{sc.id}</span>
              <span className="font-semibold text-[var(--nos-primary)]">{sc.name}</span>
              <span className="text-[var(--nos-muted)]">({sc.caller})</span>
              <span className={sc.status === 'ok' ? 'text-[var(--nos-text-success)]' : sc.status === 'denied' ? 'text-[var(--nos-text-warning)]' : 'text-[var(--nos-text-danger)]'}>
                {sc.status}
              </span>
              <span className="min-w-0 flex-1 truncate text-[var(--nos-muted)]">{JSON.stringify(sc.args)}</span>
              <span className="text-[10px] text-[var(--nos-muted)]">{sc.latencyMs}ms</span>
            </div>
          ))}
        </div>
      )}

      {sub === 'caps' && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {capsList.map((entry) => (
            <div key={entry.subject} style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }} className="rounded-xl border p-3">
              <div className="font-semibold text-[var(--nos-text)]">{entry.subject}</div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {entry.capabilities.map((c) => (
                  <span key={c} style={{ background: 'var(--nos-fill-active)' }} className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
