import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, HardDrive, Layers, Moon, ShieldCheck } from 'lucide-react';
import { nativeKernel } from '../services/kernel';
import { platformHal } from '../services/hal';
import { batteryService } from '../services/batteryService';
import type { HalCapabilitiesSnapshot, KernelEfficiencySummary, UserSettings } from '../types/os';

interface BootableReadinessPanelProps {
  settings: UserSettings;
  notify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const BOOT_STAGES = [
  {
    stage: 'Stage 1 · Web / PWA Shell',
    detail: 'Installable offline workspace, OPFS sync, hardened Express auth, zero-trust agent broker.',
    status: 'ready' as const,
  },
  {
    stage: 'Stage 2 · Tauri v2 Desktop Wrapper',
    detail: 'Rust + WebKitGTK native shell scaffold ready in packaging/tauri for native windowing.',
    status: 'scaffolded' as const,
  },
  {
    stage: 'Stage 3 · Wayland (labwc) + nos-hald',
    detail: '0600 Unix-socket D-Bus bridge (logind, UPower, PipeWire, NetworkManager, UDisks2, Flatpak).',
    status: 'planned' as const,
  },
  {
    stage: 'Stage 4 · Bootable Debian ISO (live-build)',
    detail: 'Reproducible signed ISO blueprint with Calamares AD/BS locale preset & QEMU smoke check.',
    status: 'blueprint' as const,
  },
];

export const BootableReadinessPanel: React.FC<BootableReadinessPanelProps> = ({
  settings,
  notify,
}) => {
  const [efficiency, setEfficiency] = useState<KernelEfficiencySummary>(() =>
    nativeKernel.getEfficiencySummary()
  );
  const [halSnap, setHalSnap] = useState<HalCapabilitiesSnapshot | null>(null);
  const [bat, setBat] = useState(() => batteryService.getSnapshot());

  useEffect(() => {
    const u1 = nativeKernel.subscribe(() => setEfficiency(nativeKernel.getEfficiencySummary()));
    const u2 = batteryService.subscribe(() => setBat(batteryService.getSnapshot()));
    void platformHal.probeCapabilities().then(setHalSnap).catch(() => {});
    return () => {
      u1();
      u2();
    };
  }, []);

  const blurPx = settings.backdropBlurPx ?? 22;
  const blurSeverity = blurPx > 24 && efficiency.activeProcesses > 6 ? 'warn' : 'ok';

  const handleHibernate = () => {
    const res = nativeKernel.hibernateIdleProcesses();
    notify(
      res.hibernatedCount > 0
        ? `Hibernated ${res.hibernatedCount} idle app process${res.hibernatedCount === 1 ? '' : 'es'} · Reclaimed ${res.reclaimedPages} pages`
        : 'All sleeping processes are already at minimal working set.',
      'success'
    );
  };

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
      {/* Live Bottleneck Profiler */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Cpu className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Live Bottleneck Profiler</span>
          </div>
          <div className="flex items-center gap-1.5">
            {(['eco', 'balanced', 'performance'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => nativeKernel.setPowerProfile(p)}
                className={`rounded-lg border px-2.5 py-1 text-[10.5px] font-medium capitalize transition ${
                  efficiency.profile === p
                    ? 'border-[var(--nos-primary)]/60 bg-[var(--nos-primary)]/20 text-[var(--nos-text)]'
                    : 'border-[var(--nos-border)] bg-transparent text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              onClick={handleHibernate}
              className="nos-btn px-2.5 py-1 text-[10.5px]"
            >
              <Moon className="h-3 w-3 text-[var(--nos-primary)]" />
              Hibernate Idle
            </button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-2.5">
            <div className="text-[10px] text-[var(--nos-muted)]">Scheduler Tick</div>
            <div className="font-mono-tabular mt-0.5 text-sm font-semibold">
              {efficiency.tickIntervalMs} ms
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-2.5">
            <div className="text-[10px] text-[var(--nos-muted)]">Avg Syscall Latency</div>
            <div className="font-mono-tabular mt-0.5 text-sm font-semibold">
              {efficiency.avgSyscallLatencyMs.toFixed(2)} ms
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-2.5">
            <div className="text-[10px] text-[var(--nos-muted)]">Compositor Blur</div>
            <div
              className={`font-mono-tabular mt-0.5 text-sm font-semibold ${
                blurSeverity === 'warn' ? 'text-[var(--nos-text-warning)]' : 'text-[var(--nos-text-success)]'
              }`}
            >
              {blurPx} px ({blurSeverity === 'warn' ? 'Heavy' : 'Lean'})
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-2.5">
            <div className="text-[10px] text-[var(--nos-muted)]">Reclaimed Pages</div>
            <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-[var(--nos-primary)]">
              {efficiency.reclaimedPagesTotal} p
            </div>
          </div>
        </div>

        <div className="divide-y divide-[var(--nos-border)] border-t border-[var(--nos-border)] pt-2">
          {efficiency.bottlenecks.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      b.severity === 'high'
                        ? 'bg-[var(--nos-danger)]'
                        : b.severity === 'warn'
                        ? 'bg-[var(--nos-warning)]'
                        : 'bg-[var(--nos-success)]'
                    }`}
                  />
                  <span>{b.area}</span>
                  <span className="text-[10.5px] font-normal text-[var(--nos-muted)]">· {b.detail}</span>
                </div>
                <div className="mt-0.5 pl-4 text-[10.5px] text-[var(--nos-muted)]">{b.recommendation}</div>
              </div>
              <span className="font-mono-tabular text-[10px] uppercase text-[var(--nos-muted)]">
                {b.severity}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Bootable OS Readiness Roadmap */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <HardDrive className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Bootable OS Readiness</span>
          </div>
          <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
            Active target: {halSnap?.target || platformHal.target} · Battery:{' '}
            {bat.supported && bat.levelPercent !== null ? `${bat.levelPercent}%` : 'AC Host'}
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {BOOT_STAGES.map((s) => (
            <div
              key={s.stage}
              className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--nos-text)]">{s.stage}</span>
                <span
                  className={`font-mono-tabular text-[10px] uppercase ${
                    s.status === 'ready'
                      ? 'text-[var(--nos-text-success)]'
                      : 'text-[var(--nos-primary)]'
                  }`}
                >
                  {s.status}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--nos-muted)]">{s.detail}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-[var(--nos-border)] pt-3 text-[11px] text-[var(--nos-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--nos-text-success)]" />
            Target idle RAM &lt; 1 GB (labwc Wayland)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
            0600 Unix-socket HAL (zero unauth TCP)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-[var(--nos-accent)]" />
            {typeof navigator !== 'undefined' && 'serviceWorker' in navigator
              ? 'Offline SW Ready'
              : 'Standard Web Host'}
          </span>
        </div>
      </div>
    </div>
  );
};
