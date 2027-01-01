import type {
  KernelCapability,
  KernelEfficiencySummary,
  KernelIpcMessage,
  KernelMemoryStats,
  KernelPowerProfile,
  KernelProcess,
  KernelProcessState,
  KernelSignal,
  KernelSyscallName,
  KernelSyscallRecord,
  NativeServiceDescriptor,
  NativeServiceId,
  NativeServiceState,
} from '../types/os';
import { eventBus } from './eventBus';

interface ServiceControlHooks {
  onStart?: () => Promise<void> | void;
  onStop?: () => Promise<void> | void;
  onRestart?: () => Promise<void> | void;
}

const PAGE_SIZE_KB = 4;
const TOTAL_MEMORY_PAGES = 16384; // 64 MB virtual slab
const MAX_SYSCALL_LOG = 240;
const MAX_IPC_HISTORY = 160;

const POWER_PROFILE_CONFIG: Record<
  KernelPowerProfile,
  { tickIntervalMs: number; quantumMs: number; label: string }
> = {
  eco: { tickIntervalMs: 5000, quantumMs: 8, label: 'Eco' },
  balanced: { tickIntervalMs: 2000, quantumMs: 16, label: 'Balanced' },
  performance: { tickIntervalMs: 1000, quantumMs: 24, label: 'Performance' },
};

class NativeServiceKernel {
  private services = new Map<NativeServiceId, NativeServiceDescriptor>();
  private hooks = new Map<NativeServiceId, ServiceControlHooks>();
  private listeners = new Set<() => void>();

  private bootTime = Date.now();
  private nextPid = 100;
  private nextSyscallSeq = 1;
  private nextIpcSeq = 1;
  private schedulerTicks = 0;

  private processes = new Map<number, KernelProcess>();
  private syscallLog: KernelSyscallRecord[] = [];
  private ipcHistory: KernelIpcMessage[] = [];
  private ipcSubscribers = new Map<string, Set<(msg: KernelIpcMessage) => void>>();
  private capabilityGrants = new Map<string, Set<KernelCapability>>();
  private pageFaults = 0;
  private powerProfile: KernelPowerProfile = 'balanced';
  private reclaimedPagesTotal = 0;

  constructor() {
    const now = Date.now();
    this.bootTime = now;

    const defaults: NativeServiceDescriptor[] = [
      {
        id: 'hald',
        name: 'Hardware Abstraction (hald)',
        role: 'Probes display, battery, wake lock, storage & compute devices',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Target: browser-host (BIOS-ready interface)',
        critical: true,
      },
      {
        id: 'vfsd',
        name: 'Virtual Filesystem (vfsd)',
        role: 'Unified home:/, opfs:/, local:/ & Trash router',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Canonical path confinement active',
        critical: true,
      },
      {
        id: 'authd',
        name: 'Identity & Session (authd)',
        role: 'Authenticated user context & CSRF session guard',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'HttpOnly session verified',
        critical: true,
      },
      {
        id: 'windowd',
        name: 'Window Compositor (windowd)',
        role: 'Z-order, workspace clamping, snap & session recovery',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Local workspace compositor online',
        critical: true,
      },
      {
        id: 'clipboardd',
        name: 'Clipboard Daemon (clipboardd)',
        role: 'System clipboard history & host paste bridge',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'History ready',
      },
      {
        id: 'timerd',
        name: 'Clock & Focus Timer (timerd)',
        role: 'Pomodoro countdown, stopwatch & chime alarms',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Idle',
      },
      {
        id: 'notifyd',
        name: 'Notification Bus (notifyd)',
        role: 'In-OS toast & unread notification queue',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Event queue active',
      },
      {
        id: 'audiod',
        name: 'Audio Mixer (audiod)',
        role: 'WebAudio UI cues & low-latency synth engine',
        status: typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window) ? 'running' : 'degraded',
        startedAt: now,
        restarts: 0,
        detail: 'WebAudio ready',
      },
      {
        id: 'syncd',
        name: 'OPFS Sync Worker (syncd)',
        role: 'Background 3-way hash diff & snapshot sync',
        status: typeof Worker !== 'undefined' ? 'running' : 'degraded',
        startedAt: now,
        restarts: 0,
        detail: typeof Worker !== 'undefined' ? 'Web Worker capable' : 'Worker unavailable',
      },
      {
        id: 'workflowd',
        name: 'Workflow Daemon (workflowd)',
        role: 'Deterministic rule triggers, VFS watchers & write approval gate',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Read auto-run · Write confirm policy active',
      },
      {
        id: 'agentd',
        name: 'Agent Consent Broker (agentd)',
        role: 'Cutefish-style MCP & remote control permission gate, auto-pause & kill-switch',
        status: 'running',
        startedAt: now,
        restarts: 0,
        detail: 'Idle · Zero active agent sessions',
        critical: true,
      },
    ];

    for (const svc of defaults) {
      this.services.set(svc.id, svc);
    }

    // Bootstrap core kernel PCB entries (PID 1 init + system daemons)
    this.seedProcess(1, 0, 'nos-init', 'kernel', 'running', 0, 256, [
      'vfs:read', 'vfs:write', 'ipc:send', 'kernel:read', 'notify', 'clipboard', 'storage', 'pwa:wrap', 'network', 'audio', 'system:power',
    ]);
    let daemonPid = 2;
    for (const svc of defaults) {
      this.seedProcess(daemonPid++, 1, svc.id, 'daemon', svc.status === 'stopped' ? 'sleeping' : 'running', svc.critical ? 1 : 5, svc.critical ? 192 : 96, [
        'vfs:read', 'ipc:send', 'kernel:read', 'notify',
      ]);
    }
    this.recordSyscall('sys_spawn', 'nos-init', { bootServices: defaults.length }, 'ok', 0.4);
  }

  private seedProcess(
    pid: number,
    ppid: number,
    name: string,
    kind: KernelProcess['kind'],
    state: KernelProcessState,
    priority: number,
    pages: number,
    capabilities: KernelCapability[]
  ): KernelProcess {
    const proc: KernelProcess = {
      pid,
      ppid,
      name,
      kind,
      state,
      priority,
      cpuTicks: 0,
      cpuTimeMs: 0,
      pages,
      capabilities: [...capabilities],
      startedAt: Date.now(),
      lastSignal: undefined,
    };
    this.processes.set(pid, proc);
    this.grantCapabilities(name, capabilities);
    return proc;
  }

  getUptimeMs(): number {
    return Math.max(0, Date.now() - this.bootTime);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  getServices(): NativeServiceDescriptor[] {
    return Array.from(this.services.values());
  }

  getService(id: NativeServiceId): NativeServiceDescriptor | undefined {
    return this.services.get(id);
  }

  registerHooks(id: NativeServiceId, hooks: ServiceControlHooks): void {
    this.hooks.set(id, hooks);
  }

  updateStatus(id: NativeServiceId, status: NativeServiceState, detail?: string): void {
    const cur = this.services.get(id);
    if (!cur) return;
    if (cur.status === status && (detail === undefined || cur.detail === detail)) return;
    this.services.set(id, {
      ...cur,
      status,
      detail: detail ?? cur.detail,
    });
    const proc = Array.from(this.processes.values()).find((p) => p.name === id && p.kind === 'daemon');
    if (proc) {
      proc.state = status === 'stopped' ? 'sleeping' : 'running';
    }
    eventBus.emit({
      source: 'kernel',
      level: status === 'degraded' ? 'warn' : status === 'stopped' ? 'warn' : 'info',
      action: 'service.status',
      summary: `${id} -> ${status}${detail ? ` (${detail})` : ''}`,
      meta: { serviceId: id, status, detail },
    });
    this.emit();
  }

  async restartService(id: NativeServiceId): Promise<NativeServiceDescriptor | undefined> {
    const cur = this.services.get(id);
    if (!cur) return undefined;
    const hook = this.hooks.get(id);
    if (hook?.onRestart) {
      await hook.onRestart();
    } else {
      await hook?.onStop?.();
      await hook?.onStart?.();
    }
    const next: NativeServiceDescriptor = {
      ...cur,
      status: 'running',
      startedAt: Date.now(),
      restarts: cur.restarts + 1,
    };
    this.services.set(id, next);
    const proc = Array.from(this.processes.values()).find((p) => p.name === id && p.kind === 'daemon');
    if (proc) {
      proc.state = 'running';
      proc.startedAt = next.startedAt;
    }
    this.recordSyscall('sys_spawn', 'nos-init', { restart: id, count: next.restarts }, 'ok', 1.2);
    eventBus.emit({
      source: 'kernel',
      level: 'info',
      action: 'service.restart',
      summary: `Restarted ${id} (#${next.restarts})`,
      meta: { serviceId: id, restarts: next.restarts },
    });
    this.emit();
    return next;
  }

  async stopService(id: NativeServiceId): Promise<NativeServiceDescriptor | undefined> {
    const cur = this.services.get(id);
    if (!cur || cur.critical) return cur;
    await this.hooks.get(id)?.onStop?.();
    const next: NativeServiceDescriptor = { ...cur, status: 'stopped', detail: 'Stopped by user' };
    this.services.set(id, next);
    const proc = Array.from(this.processes.values()).find((p) => p.name === id && p.kind === 'daemon');
    if (proc) proc.state = 'sleeping';
    this.recordSyscall('sys_kill', 'nos-init', { service: id, signal: 'SIGTERM' }, 'ok', 0.5);
    eventBus.emit({
      source: 'kernel',
      level: 'warn',
      action: 'service.stop',
      summary: `Stopped ${id}`,
      meta: { serviceId: id },
    });
    this.emit();
    return next;
  }

  async startService(id: NativeServiceId): Promise<NativeServiceDescriptor | undefined> {
    const cur = this.services.get(id);
    if (!cur) return undefined;
    await this.hooks.get(id)?.onStart?.();
    const next: NativeServiceDescriptor = {
      ...cur,
      status: 'running',
      startedAt: Date.now(),
      detail: 'Active',
    };
    this.services.set(id, next);
    const proc = Array.from(this.processes.values()).find((p) => p.name === id && p.kind === 'daemon');
    if (proc) proc.state = 'running';
    this.recordSyscall('sys_spawn', 'nos-init', { service: id }, 'ok', 0.8);
    eventBus.emit({
      source: 'kernel',
      level: 'info',
      action: 'service.start',
      summary: `Started ${id}`,
      meta: { serviceId: id },
    });
    this.emit();
    return next;
  }

  // ---- Advanced Process Scheduler & PCB ----

  getProcesses(): KernelProcess[] {
    return Array.from(this.processes.values())
      .map((p) => ({ ...p, capabilities: [...p.capabilities] }))
      .sort((a, b) => a.pid - b.pid);
  }

  getProcess(pid: number): KernelProcess | undefined {
    const p = this.processes.get(pid);
    return p ? { ...p, capabilities: [...p.capabilities] } : undefined;
  }

  spawnProcess(params: {
    name: string;
    appId?: string;
    windowId?: string;
    kind?: KernelProcess['kind'];
    ppid?: number;
    priority?: number;
    pages?: number;
    capabilities?: KernelCapability[];
  }): KernelProcess {
    const pid = this.nextPid++;
    const pages = Math.max(4, Math.min(2048, Math.round(params.pages ?? 64)));
    const mem = this.getMemoryStats();
    if (mem.usedPages + pages > TOTAL_MEMORY_PAGES) {
      this.pageFaults += 1;
    }
    const caps: KernelCapability[] = params.capabilities ?? ['vfs:read', 'storage', 'notify', 'ipc:send', 'kernel:read'];
    const proc: KernelProcess = {
      pid,
      ppid: params.ppid ?? 1,
      name: params.name,
      appId: params.appId,
      windowId: params.windowId,
      kind: params.kind ?? 'app',
      state: 'running',
      priority: Math.max(0, Math.min(20, params.priority ?? 10)),
      cpuTicks: 1,
      cpuTimeMs: 4,
      pages,
      capabilities: [...caps],
      startedAt: Date.now(),
    };
    this.processes.set(pid, proc);
    if (params.appId) this.grantCapabilities(params.appId, caps);
    this.grantCapabilities(params.name, caps);
    this.recordSyscall('sys_spawn', params.appId || 'nos-init', { pid, name: params.name, pages }, 'ok', 0.9);
    this.emit();
    return { ...proc };
  }

  syncWindowProcesses(windows: Array<{ id: string; appId: string; title: string; minimized: boolean }>): void {
    const activeIds = new Set(windows.map((w) => w.id));
    let changed = false;

    for (const [pid, proc] of this.processes.entries()) {
      if (proc.kind === 'app' && proc.windowId && !activeIds.has(proc.windowId)) {
        this.processes.delete(pid);
        changed = true;
      }
    }

    for (const win of windows) {
      const existing = Array.from(this.processes.values()).find((p) => p.windowId === win.id);
      if (existing) {
        const targetState: KernelProcessState =
          existing.lastSignal === 'SIGSTOP'
            ? 'blocked'
            : win.minimized
            ? 'sleeping'
            : 'running';
        if (existing.state !== targetState || existing.name !== win.title) {
          existing.state = targetState;
          existing.name = win.title;
          changed = true;
        }
      } else {
        this.spawnProcess({
          name: win.title,
          appId: win.appId,
          windowId: win.id,
          kind: 'app',
          ppid: 1,
          priority: 10,
          pages: 128 + Math.floor(win.appId.length * 16),
          capabilities: ['vfs:read', 'vfs:write', 'storage', 'notify', 'clipboard', 'ipc:send', 'kernel:read'],
        });
        changed = true;
      }
    }

    if (changed) this.emit();
  }

  tickScheduler(quantumMs = 16): { ticks: number; activeCount: number } {
    this.schedulerTicks += 1;
    let activeCount = 0;
    for (const proc of this.processes.values()) {
      if (proc.state === 'running' || proc.state === 'ready') {
        activeCount += 1;
        const weight = Math.max(1, 21 - proc.priority);
        const slice = (quantumMs * weight) / 20;
        proc.cpuTicks += 1;
        proc.cpuTimeMs = Number((proc.cpuTimeMs + slice).toFixed(1));
      }
    }
    this.emit();
    return { ticks: this.schedulerTicks, activeCount };
  }

  reniceProcess(pid: number, priority: number): { ok: boolean; priority?: number; reason?: string } {
    const proc = this.processes.get(pid);
    if (!proc) return { ok: false, reason: `Process PID ${pid} not found.` };
    const clamped = Math.max(0, Math.min(20, Math.round(priority)));
    proc.priority = clamped;
    this.recordSyscall('sys_renice', proc.appId || proc.name, { pid, priority: clamped }, 'ok', 0.3);
    this.emit();
    return { ok: true, priority: clamped };
  }

  getSchedulerTicks(): number {
    return this.schedulerTicks;
  }

  getPowerProfile(): KernelPowerProfile {
    return this.powerProfile;
  }

  getTickConfig(): { tickIntervalMs: number; quantumMs: number } {
    const cfg = POWER_PROFILE_CONFIG[this.powerProfile];
    return { tickIntervalMs: cfg.tickIntervalMs, quantumMs: cfg.quantumMs };
  }

  setPowerProfile(profile: KernelPowerProfile): KernelPowerProfile {
    if (this.powerProfile === profile) return this.powerProfile;
    this.powerProfile = profile;
    const cfg = POWER_PROFILE_CONFIG[profile];
    this.recordSyscall(
      'sys_ipc_send',
      'nos-init',
      { subsystem: 'power', profile, tickIntervalMs: cfg.tickIntervalMs, quantumMs: cfg.quantumMs },
      'ok',
      0.12
    );
    eventBus.emit({
      source: 'kernel',
      level: 'info',
      action: 'power.profile',
      summary: `Power profile set to ${cfg.label} (${cfg.tickIntervalMs}ms tick · ${cfg.quantumMs}ms quantum)`,
      meta: { profile, ...cfg },
    });
    this.emit();
    return this.powerProfile;
  }

  hibernateIdleProcesses(): { hibernatedCount: number; reclaimedPages: number } {
    let hibernatedCount = 0;
    let reclaimedPages = 0;
    const baselinePages = 32;

    for (const proc of this.processes.values()) {
      if (proc.kind !== 'app') continue;
      if (proc.state === 'sleeping' || proc.state === 'ready') {
        proc.state = 'sleeping';
        if (proc.pages > baselinePages) {
          const targetPages = Math.max(baselinePages, Math.floor(proc.pages * 0.5));
          const freed = proc.pages - targetPages;
          if (freed > 0) {
            proc.pages = targetPages;
            reclaimedPages += freed;
            hibernatedCount += 1;
          }
        }
      }
    }

    if (reclaimedPages > 0) {
      this.reclaimedPagesTotal += reclaimedPages;
      this.recordSyscall(
        'sys_mem_free',
        'nos-init',
        { reason: 'hibernate_idle', hibernatedCount, reclaimedPages },
        'ok',
        0.25
      );
      eventBus.emit({
        source: 'kernel',
        level: 'info',
        action: 'power.hibernate',
        summary: `Hibernated ${hibernatedCount} idle app${hibernatedCount === 1 ? '' : 's'}, reclaimed ${reclaimedPages} pages (${reclaimedPages * PAGE_SIZE_KB} KB)`,
        meta: { hibernatedCount, reclaimedPages },
      });
      this.emit();
    }

    return { hibernatedCount, reclaimedPages };
  }

  getEfficiencySummary(): KernelEfficiencySummary {
    let activeProcesses = 0;
    let sleepingProcesses = 0;
    let blockedProcesses = 0;
    let reclaimableApps = 0;
    let reclaimablePages = 0;

    for (const proc of this.processes.values()) {
      if (proc.state === 'running' || proc.state === 'ready') {
        activeProcesses += 1;
      } else if (proc.state === 'sleeping') {
        sleepingProcesses += 1;
      } else if (proc.state === 'blocked' || proc.state === 'zombie') {
        blockedProcesses += 1;
      }
      if (proc.kind === 'app' && (proc.state === 'sleeping' || proc.state === 'ready') && proc.pages > 32) {
        reclaimableApps += 1;
        reclaimablePages += proc.pages - Math.max(32, Math.floor(proc.pages * 0.5));
      }
    }

    const avgSyscallLatencyMs =
      this.syscallLog.length === 0
        ? 0
        : Number(
            (
              this.syscallLog.reduce((sum, entry) => sum + entry.latencyMs, 0) /
              this.syscallLog.length
            ).toFixed(2)
          );

    const mem = this.getMemoryStats();
    const cfg = this.getTickConfig();

    const bottlenecks: KernelEfficiencySummary['bottlenecks'] = [];

    if (mem.utilizationPct >= 80 || mem.pageFaults > 0) {
      bottlenecks.push({
        id: 'memory',
        severity: mem.utilizationPct >= 90 || mem.pageFaults > 2 ? 'high' : 'warn',
        area: 'Memory slab',
        detail: `${mem.utilizationPct}% allocated (${mem.usedPages}/${mem.totalPages} pages · ${mem.pageFaults} faults).`,
        recommendation: 'Hibernate idle apps or close unused windows to return pages to the slab.',
      });
    } else if (reclaimableApps > 0) {
      bottlenecks.push({
        id: 'memory',
        severity: 'warn',
        area: 'Memory slab',
        detail: `${reclaimableApps} idle app${reclaimableApps === 1 ? '' : 's'} hold ${reclaimablePages} reclaimable pages (${reclaimablePages * PAGE_SIZE_KB} KB).`,
        recommendation: 'Run Hibernate Idle Apps to trim background working sets.',
      });
    } else {
      bottlenecks.push({
        id: 'memory',
        severity: 'ok',
        area: 'Memory slab',
        detail: `${mem.utilizationPct}% allocated with ${mem.freePages} free pages and 0 idle bloat.`,
        recommendation: 'No memory action needed.',
      });
    }

    if (activeProcesses > 18 && this.powerProfile === 'performance') {
      bottlenecks.push({
        id: 'scheduler',
        severity: 'high',
        area: 'Scheduler ticks',
        detail: `${activeProcesses} active processes polling at ${cfg.tickIntervalMs}ms (${cfg.quantumMs}ms quantum).`,
        recommendation: 'Switch to Balanced or Eco to cut wakeups and background CPU churn.',
      });
    } else if (activeProcesses > 14 && this.powerProfile !== 'eco') {
      bottlenecks.push({
        id: 'scheduler',
        severity: 'warn',
        area: 'Scheduler ticks',
        detail: `${activeProcesses} runnable processes share a ${cfg.tickIntervalMs}ms timer cadence.`,
        recommendation: 'Use Eco profile on battery or minimize inactive windows.',
      });
    } else {
      bottlenecks.push({
        id: 'scheduler',
        severity: 'ok',
        area: 'Scheduler ticks',
        detail: `${activeProcesses} active · ${sleepingProcesses} sleeping on ${cfg.tickIntervalMs}ms cadence.`,
        recommendation: 'Timer wakeups are within the target budget.',
      });
    }

    if (avgSyscallLatencyMs > 1.5) {
      bottlenecks.push({
        id: 'latency',
        severity: 'warn',
        area: 'Syscall latency',
        detail: `Average dispatch latency is ${avgSyscallLatencyMs}ms across the last ${this.syscallLog.length} calls.`,
        recommendation: 'Batch IPC broadcasts and trim frequent background service restarts.',
      });
    } else {
      bottlenecks.push({
        id: 'latency',
        severity: 'ok',
        area: 'Syscall latency',
        detail: `Average dispatch latency is ${avgSyscallLatencyMs}ms across ${this.syscallLog.length} logged calls.`,
        recommendation: 'Kernel dispatch overhead is nominal.',
      });
    }

    return {
      profile: this.powerProfile,
      tickIntervalMs: cfg.tickIntervalMs,
      quantumMs: cfg.quantumMs,
      activeProcesses,
      sleepingProcesses,
      blockedProcesses,
      reclaimedPagesTotal: this.reclaimedPagesTotal,
      avgSyscallLatencyMs,
      bottlenecks,
    };
  }

  sendSignal(pid: number, signal: KernelSignal): { ok: boolean; process?: KernelProcess; reason?: string } {
    const proc = this.processes.get(pid);
    if (!proc) return { ok: false, reason: `No process with PID ${pid}` };
    if (pid === 1 && (signal === 'SIGKILL' || signal === 'SIGTERM' || signal === 'SIGSTOP')) {
      this.recordSyscall('sys_kill', 'user', { pid, signal }, 'denied', 0.1);
      return { ok: false, reason: 'PID 1 (nos-init) is protected' };
    }

    proc.lastSignal = signal;
    if (signal === 'SIGSTOP') {
      proc.state = 'blocked';
    } else if (signal === 'SIGCONT') {
      proc.state = 'running';
    } else if (signal === 'SIGTERM' || signal === 'SIGINT') {
      proc.state = 'zombie';
      if (proc.kind === 'daemon' && this.services.has(proc.name as NativeServiceId)) {
        const svc = this.services.get(proc.name as NativeServiceId)!;
        if (!svc.critical) {
          this.services.set(svc.id, { ...svc, status: 'stopped', detail: `Received ${signal}` });
          proc.state = 'sleeping';
        }
      }
    } else if (signal === 'SIGKILL') {
      if (proc.kind === 'daemon') {
        const svc = this.services.get(proc.name as NativeServiceId);
        if (svc?.critical) {
          this.recordSyscall('sys_kill', 'user', { pid, signal }, 'denied', 0.1);
          return { ok: false, reason: `Critical daemon ${svc.id} cannot be SIGKILLed` };
        }
      }
      this.processes.delete(pid);
      this.recordSyscall('sys_kill', 'user', { pid, signal }, 'ok', 0.3);
      eventBus.emit({
        source: 'kernel',
        level: 'warn',
        action: 'process.signal',
        summary: `SIGKILL sent to PID ${pid} (${proc.name})`,
      });
      this.emit();
      return { ok: true, process: { ...proc, state: 'zombie' } };
    }

    this.recordSyscall('sys_kill', 'user', { pid, signal }, 'ok', 0.2);
    eventBus.emit({
      source: 'kernel',
      level: signal === 'SIGCONT' ? 'info' : 'warn',
      action: 'process.signal',
      summary: `${signal} -> PID ${pid} (${proc.name})`,
    });
    this.emit();
    return { ok: true, process: { ...proc } };
  }

  // ---- Virtual Memory Page Allocator ----

  allocPages(pid: number, count: number): { ok: boolean; pages: number; stats: KernelMemoryStats } {
    const safeCount = Math.max(1, Math.round(count));
    const proc = this.processes.get(pid);
    const statsBefore = this.getMemoryStats();
    if (!proc) {
      return { ok: false, pages: 0, stats: statsBefore };
    }
    if (statsBefore.usedPages + safeCount > TOTAL_MEMORY_PAGES) {
      this.pageFaults += 1;
      this.recordSyscall('sys_mem_alloc', proc.name, { pid, count: safeCount }, 'error', 0.3);
      return { ok: false, pages: proc.pages, stats: this.getMemoryStats() };
    }
    proc.pages += safeCount;
    this.recordSyscall('sys_mem_alloc', proc.name, { pid, count: safeCount }, 'ok', 0.2);
    const stats = this.getMemoryStats();
    this.emit();
    return { ok: true, pages: proc.pages, stats };
  }

  freePages(pid: number, count: number): { ok: boolean; pages: number; stats: KernelMemoryStats } {
    const safeCount = Math.max(1, Math.round(count));
    const proc = this.processes.get(pid);
    if (!proc) {
      return { ok: false, pages: 0, stats: this.getMemoryStats() };
    }
    proc.pages = Math.max(4, proc.pages - safeCount);
    this.recordSyscall('sys_mem_free', proc.name, { pid, count: safeCount }, 'ok', 0.2);
    const stats = this.getMemoryStats();
    this.emit();
    return { ok: true, pages: proc.pages, stats };
  }

  getMemoryStats(): KernelMemoryStats {
    let usedPages = 0;
    let kernelPages = 0;
    let userPages = 0;
    for (const p of this.processes.values()) {
      usedPages += p.pages;
      if (p.kind === 'kernel' || p.kind === 'daemon') kernelPages += p.pages;
      else userPages += p.pages;
    }
    return {
      pageSizeKb: PAGE_SIZE_KB,
      totalPages: TOTAL_MEMORY_PAGES,
      usedPages,
      freePages: Math.max(0, TOTAL_MEMORY_PAGES - usedPages),
      kernelPages,
      userPages,
      pageFaults: this.pageFaults,
      utilizationPct: Number(((usedPages / TOTAL_MEMORY_PAGES) * 100).toFixed(1)),
    };
  }

  // ---- Capabilities Sandbox ----

  grantCapabilities(subject: string, caps: KernelCapability[]): void {
    const existing = this.capabilityGrants.get(subject) || new Set<KernelCapability>();
    for (const c of caps) existing.add(c);
    this.capabilityGrants.set(subject, existing);
  }

  revokeCapability(subject: string, cap: KernelCapability): void {
    this.capabilityGrants.get(subject)?.delete(cap);
    this.emit();
  }

  getCapabilities(subject: string): KernelCapability[] {
    return Array.from(this.capabilityGrants.get(subject) || []);
  }

  listAllCapabilityGrants(): Array<{ subject: string; capabilities: KernelCapability[] }> {
    return Array.from(this.capabilityGrants.entries())
      .map(([subject, caps]) => ({ subject, capabilities: Array.from(caps).sort() }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
  }

  checkCapability(subject: string, cap: KernelCapability): boolean {
    const set = this.capabilityGrants.get(subject);
    if (!set) return true; // unregistered builtin apps default-allow unless explicitly sandboxed
    return set.has(cap);
  }

  // ---- IPC Message Bus ----

  subscribeIpc(channel: string, handler: (msg: KernelIpcMessage) => void): () => void {
    let set = this.ipcSubscribers.get(channel);
    if (!set) {
      set = new Set();
      this.ipcSubscribers.set(channel, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  sendIpc(channel: string, sender: string, payload: unknown): KernelIpcMessage {
    const handlers = this.ipcSubscribers.get(channel);
    const wildcard = this.ipcSubscribers.get('*');
    const deliveredTo = (handlers?.size ?? 0) + (wildcard?.size ?? 0);
    const msg: KernelIpcMessage = {
      id: `ipc-${this.nextIpcSeq++}`,
      ts: Date.now(),
      channel,
      sender,
      payload,
      deliveredTo,
    };
    this.ipcHistory.push(msg);
    if (this.ipcHistory.length > MAX_IPC_HISTORY) {
      this.ipcHistory.splice(0, this.ipcHistory.length - MAX_IPC_HISTORY);
    }
    handlers?.forEach((fn) => {
      try { fn(msg); } catch { /* isolate subscriber */ }
    });
    wildcard?.forEach((fn) => {
      try { fn(msg); } catch { /* isolate subscriber */ }
    });
    this.recordSyscall('sys_ipc_send', sender, { channel, deliveredTo }, 'ok', 0.15);
    eventBus.emit({
      source: 'kernel',
      level: 'info',
      action: 'ipc.send',
      summary: `${sender} -> ${channel} (${deliveredTo} listeners)`,
      meta: { id: msg.id, channel, sender },
    });
    this.emit();
    return msg;
  }

  getIpcHistory(limit = 60): KernelIpcMessage[] {
    return this.ipcHistory.slice(-Math.max(1, limit)).reverse();
  }

  // ---- Syscall Dispatcher & Audit Ring Buffer ----

  recordSyscall(
    name: KernelSyscallName,
    caller: string,
    args: Record<string, unknown>,
    status: KernelSyscallRecord['status'],
    latencyMs = 0.2
  ): KernelSyscallRecord {
    const entry: KernelSyscallRecord = {
      id: this.nextSyscallSeq++,
      ts: Date.now(),
      name,
      caller,
      args,
      status,
      latencyMs: Number(latencyMs.toFixed(2)),
    };
    this.syscallLog.push(entry);
    if (this.syscallLog.length > MAX_SYSCALL_LOG) {
      this.syscallLog.splice(0, this.syscallLog.length - MAX_SYSCALL_LOG);
    }
    return entry;
  }

  syscall(
    name: KernelSyscallName,
    caller: string,
    args: Record<string, unknown> = {}
  ): { ok: boolean; data?: unknown; error?: string } {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      let data: unknown;
      switch (name) {
        case 'sys_mem_stat':
          data = this.getMemoryStats();
          break;
        case 'sys_mem_alloc':
          data = this.allocPages(Number(args.pid ?? 1), Number(args.pages ?? 8));
          break;
        case 'sys_mem_free':
          data = this.freePages(Number(args.pid ?? 1), Number(args.pages ?? 8));
          break;
        case 'sys_spawn':
          data = this.spawnProcess({
            name: String(args.name || 'worker'),
            kind: (args.kind as KernelProcess['kind']) || 'sandbox',
            pages: Number(args.pages ?? 32),
            priority: Number(args.priority ?? 12),
          });
          break;
        case 'sys_kill':
          data = this.sendSignal(Number(args.pid), (args.signal as KernelSignal) || 'SIGTERM');
          break;
        case 'sys_ipc_send':
          data = this.sendIpc(String(args.channel || 'system'), caller, args.payload ?? {});
          break;
        case 'sys_cap_check':
          data = { allowed: this.checkCapability(String(args.subject || caller), args.capability as KernelCapability) };
          break;
        default:
          data = { acknowledged: true, name, caller };
      }
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      this.recordSyscall(name, caller, args, 'ok', elapsed);
      this.emit();
      return { ok: true, data };
    } catch (err) {
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      this.recordSyscall(name, caller, args, 'error', elapsed);
      this.emit();
      return { ok: false, error: err instanceof Error ? err.message : 'Syscall failed' };
    }
  }

  getSyscallLog(limit = 80): KernelSyscallRecord[] {
    return this.syscallLog.slice(-Math.max(1, limit)).reverse();
  }
}

export const nativeKernel = new NativeServiceKernel();

