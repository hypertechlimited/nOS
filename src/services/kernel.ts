import type { NativeServiceDescriptor, NativeServiceId, NativeServiceState } from '../types/os';
import { eventBus } from './eventBus';

interface ServiceControlHooks {
  onStart?: () => Promise<void> | void;
  onStop?: () => Promise<void> | void;
  onRestart?: () => Promise<void> | void;
}

class NativeServiceKernel {
  private services = new Map<NativeServiceId, NativeServiceDescriptor>();
  private hooks = new Map<NativeServiceId, ServiceControlHooks>();
  private listeners = new Set<() => void>();

  constructor() {
    const now = Date.now();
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
}

export const nativeKernel = new NativeServiceKernel();
