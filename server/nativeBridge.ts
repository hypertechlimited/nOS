import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface NativeHaldMetrics {
  cpu_percent: number;
  ram_total_bytes: number;
  ram_available_bytes: number;
  ram_used_bytes: number;
  ram_percent: number;
  swap_total_bytes: number;
  swap_free_bytes: number;
  uptime_seconds: number;
  load_1m: number;
  load_5m: number;
  load_15m: number;
  cpu_cores: number;
  cgroup_v2: boolean;
  cgroup_controllers: string;
  cgroup_memory_bytes: number;
}

export interface NativeProcEntry {
  pid: number;
  ppid: number;
  state: string;
  nice: number;
  rss_bytes: number;
  utime_ticks: number;
  stime_ticks: number;
  uid: number;
  name: string;
}

export interface NativeHalProbe {
  cgroup: {
    v2: boolean;
    freeze_writable: boolean;
    memory_reclaim_writable: boolean;
    memory_current_bytes: number;
    controllers: string;
  };
  battery: {
    present: boolean;
    capacity_pct: number;
    status: string;
    ac_online: boolean;
    supply: string;
  };
  net: Array<{
    name: string;
    operstate: string;
    wireless: boolean;
    rx_bytes: number;
    tx_bytes: number;
  }>;
  audio: {
    available: boolean;
    volume_pct: number;
    muted: boolean;
  };
  wayland: {
    active: boolean;
    display: string;
    labwc: boolean;
  };
}

export interface NativeDesktopApp {
  id: string;
  name: string;
  exec: string;
  icon: string;
  categories: string;
}

export type NativePtyEvent =
  | { kind: 'output'; ptyId: number; dataBase64: string; text: string }
  | { kind: 'exit'; ptyId: number };

const VALID_SIGNALS = new Set(['SIGINT', 'SIGTERM', 'SIGSTOP', 'SIGCONT', 'SIGKILL']);
const SAFE_ID_RE = /^[A-Za-z0-9._-]+$/;

interface PendingRpc {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export function resolveHaldSocketPath(): string {
  const explicit = process.env.NOS_HALD_SOCKET?.trim();
  if (explicit) return explicit;
  const xdg = process.env.XDG_RUNTIME_DIR?.trim();
  if (xdg) return path.join(xdg, 'nos-hald.sock');
  const uid = typeof process.getuid === 'function' ? process.getuid() : os.userInfo().uid;
  return path.join('/tmp', `nos-hald-${uid}.sock`);
}

export function resolveHaldBinaryPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'native/nos-hald/nos-hald'),
    '/usr/bin/nos-hald',
    '/usr/local/bin/nos-hald',
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

class NativeHaldBridge {
  private socket: net.Socket | null = null;
  private rxBuffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private ptyListeners = new Map<number, Set<(ev: NativePtyEvent) => void>>();
  private connectPromise: Promise<void> | null = null;
  private spawnedChild: ChildProcess | null = null;
  private version: string | null = null;
  private waylandCache: { active: boolean; display: string; labwc: boolean } = {
    active: false,
    display: '',
    labwc: false,
  };

  isBinaryAvailable(): boolean {
    return resolveHaldBinaryPath() !== null;
  }

  getSocketPath(): string {
    return resolveHaldSocketPath();
  }

  private rejectAllPending(reason: string): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    const eventName = typeof msg.event === 'string' ? msg.event : '';
    if (eventName === 'pty_data' || eventName === 'pty_output') {
      const ptyId = Number(msg.ptyId ?? msg.pty_id);
      const dataBase64 = typeof msg.dataB64 === 'string' ? msg.dataB64 : typeof msg.data === 'string' ? msg.data : '';
      const text = Buffer.from(dataBase64, 'base64').toString('utf8');
      const listeners = this.ptyListeners.get(ptyId);
      if (listeners) {
        for (const fn of listeners) {
          try {
            fn({ kind: 'output', ptyId, dataBase64, text });
          } catch {
            // ignore listener error
          }
        }
      }
      return;
    }

    if (eventName === 'pty_exit') {
      const ptyId = Number(msg.ptyId ?? msg.pty_id);
      const listeners = this.ptyListeners.get(ptyId);
      if (listeners) {
        for (const fn of listeners) {
          try {
            fn({ kind: 'exit', ptyId });
          } catch {
            // ignore
          }
        }
      }
      this.ptyListeners.delete(ptyId);
      return;
    }

    const id = Number(msg.id);
    if (!Number.isFinite(id)) return;
    const req = this.pending.get(id);
    if (!req) return;
    this.pending.delete(id);
    clearTimeout(req.timer);

    if (msg.ok === false) {
      req.reject(new Error(typeof msg.error === 'string' ? msg.error : 'nos-hald RPC error'));
    } else {
      const payload =
        msg.result && typeof msg.result === 'object' && !Array.isArray(msg.result)
          ? (msg.result as Record<string, unknown>)
          : msg;
      req.resolve(payload);
    }
  }

  private openUnixSocket(sockPath: string): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(sockPath);
      const onErr = (err: Error) => {
        sock.removeAllListeners();
        sock.destroy();
        reject(err);
      };
      sock.once('error', onErr);
      sock.once('connect', () => {
        sock.removeListener('error', onErr);
        resolve(sock);
      });
    });
  }

  private async ensureConnected(): Promise<void> {
    if (process.env.NOS_DISABLE_HALD === '1') {
      throw new Error('Native HAL daemon disabled by NOS_DISABLE_HALD=1.');
    }
    if (this.socket && !this.socket.destroyed) return;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = (async () => {
      const sockPath = resolveHaldSocketPath();
      let sock: net.Socket | null = null;

      try {
        sock = await this.openUnixSocket(sockPath);
      } catch {
        const binPath = resolveHaldBinaryPath();
        if (!binPath) {
          throw new Error('Native C daemon (nos-hald) binary is not built or installed.');
        }

        if (!this.spawnedChild || this.spawnedChild.killed || this.spawnedChild.exitCode !== null) {
          fs.mkdirSync(path.dirname(sockPath), { recursive: true });
          const child = spawn(binPath, ['--socket', sockPath], {
            stdio: ['ignore', 'ignore', 'pipe'],
            detached: false,
          });
          child.unref();
          child.once('exit', () => {
            if (this.spawnedChild === child) {
              this.spawnedChild = null;
            }
          });
          this.spawnedChild = child;
        }

        let lastErr: Error | null = null;
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await new Promise((r) => setTimeout(r, 40));
          try {
            sock = await this.openUnixSocket(sockPath);
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err : new Error('Unix socket connection failed');
          }
        }
        if (!sock) {
          throw lastErr || new Error('Timed out connecting to nos-hald Unix socket.');
        }
      }

      this.rxBuffer = '';
      this.socket = sock;
      sock.setEncoding('utf8');
      sock.on('data', (chunk: string) => {
        this.rxBuffer += chunk;
        let nl = this.rxBuffer.indexOf('\n');
        while (nl !== -1) {
          const line = this.rxBuffer.slice(0, nl);
          this.rxBuffer = this.rxBuffer.slice(nl + 1);
          this.handleLine(line);
          nl = this.rxBuffer.indexOf('\n');
        }
      });
      sock.on('error', () => {
        this.rejectAllPending('nos-hald Unix socket error');
      });
      sock.on('close', () => {
        if (this.socket === sock) this.socket = null;
        this.rejectAllPending('nos-hald connection closed');
      });
    })().finally(() => {
      this.connectPromise = null;
    });

    return this.connectPromise;
  }

  async call(method: string, params: Record<string, unknown> = {}, timeoutMs = 4000): Promise<Record<string, unknown>> {
    await this.ensureConnected();
    const sock = this.socket;
    if (!sock || sock.destroyed) {
      throw new Error('nos-hald socket unavailable.');
    }

    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, ...params }) + '\n';

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`nos-hald RPC '${method}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      sock.write(payload, 'utf8', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  async getStatus(): Promise<{
    available: boolean;
    binaryInstalled: boolean;
    socketPath: string;
    version: string | null;
    error?: string;
  }> {
    const binaryInstalled = this.isBinaryAvailable();
    const socketPath = this.getSocketPath();
    try {
      const res = await this.call('ping', {}, 1500);
      this.version = typeof res.version === 'string' ? res.version : '2.1.0-c11';
      this.waylandCache = {
        active: Boolean(res.waylandActive),
        display: typeof res.waylandDisplay === 'string' ? res.waylandDisplay : '',
        labwc: Boolean(res.labwc),
      };
      return {
        available: true,
        binaryInstalled,
        socketPath,
        version: this.version,
      };
    } catch (err) {
      return {
        available: false,
        binaryInstalled,
        socketPath,
        version: this.version,
        error: err instanceof Error ? err.message : 'nos-hald unavailable',
      };
    }
  }

  async getMetrics(): Promise<NativeHaldMetrics> {
    const res = await this.call('metrics');
    const loadArr = Array.isArray(res.loadAvg) ? (res.loadAvg as number[]) : [];
    return {
      cpu_percent: Number(res.cpuPercent ?? 0),
      ram_total_bytes: Number(res.ramTotalBytes ?? 0),
      ram_available_bytes: Number(res.ramAvailableBytes ?? 0),
      ram_used_bytes: Number(res.ramUsedBytes ?? 0),
      ram_percent: Number(res.ramPercent ?? 0),
      swap_total_bytes: Number(res.swapTotalBytes ?? 0),
      swap_free_bytes: Number(res.swapFreeBytes ?? 0),
      uptime_seconds: Number(res.uptimeSeconds ?? 0),
      load_1m: Number(loadArr[0] ?? 0),
      load_5m: Number(loadArr[1] ?? 0),
      load_15m: Number(loadArr[2] ?? 0),
      cpu_cores: Number(res.cpuCores ?? 1),
      cgroup_v2: Boolean(res.cgroupV2),
      cgroup_controllers: typeof res.cgroupControllers === 'string' ? res.cgroupControllers : '',
      cgroup_memory_bytes: Number(res.cgroupMemoryBytes ?? 0),
    };
  }

  async listProcesses(): Promise<NativeProcEntry[]> {
    const res = await this.call('procs');
    const rawList = Array.isArray(res.processes) ? (res.processes as Array<Record<string, unknown>>) : [];
    return rawList.map((p) => ({
      pid: Number(p.pid ?? 0),
      ppid: Number(p.ppid ?? 0),
      state: String(p.state ?? 'S'),
      nice: Number(p.nice ?? 0),
      rss_bytes: Number(p.rssBytes ?? p.rss_bytes ?? 0),
      utime_ticks: Number(p.cpuTicks ?? p.utime_ticks ?? 0),
      stime_ticks: 0,
      uid: Number(p.uid ?? 0),
      name: String(p.name ?? ''),
    }));
  }

  async signalProcess(pid: number, signal: string): Promise<{ pid: number; signal: string }> {
    const safePid = Math.trunc(Number(pid));
    if (!Number.isFinite(safePid) || safePid <= 1) {
      throw new Error('Refusing signal against invalid or init PID (must be > 1).');
    }
    const sig = String(signal || '').trim().toUpperCase();
    if (!VALID_SIGNALS.has(sig)) {
      throw new Error(`Unsupported signal '${sig}'.`);
    }
    await this.call('proc_signal', { pid: safePid, signal: sig });
    return { pid: safePid, signal: sig };
  }

  async reniceProcess(pid: number, nice: number): Promise<{ pid: number; nice: number }> {
    const safePid = Math.trunc(Number(pid));
    const safeNice = Math.trunc(Number(nice));
    if (!Number.isFinite(safePid) || safePid <= 1) {
      throw new Error('Invalid PID for renice.');
    }
    if (!Number.isFinite(safeNice) || safeNice < -20 || safeNice > 19) {
      throw new Error('Nice value must be between -20 and 19.');
    }
    await this.call('proc_renice', { pid: safePid, nice: safeNice });
    return { pid: safePid, nice: safeNice };
  }

  async probeHal(): Promise<NativeHalProbe> {
    const [probe, metrics] = await Promise.all([
      this.call('hal_probe'),
      this.getMetrics().catch(() => null),
    ]);
    const bat = (probe.battery as Record<string, unknown>) || {};
    const aud = (probe.audio as Record<string, unknown>) || {};
    const netRaw = Array.isArray(probe.net) ? (probe.net as Array<Record<string, unknown>>) : [];

    return {
      cgroup: {
        v2: Boolean(metrics?.cgroup_v2),
        freeze_writable: false,
        memory_reclaim_writable: false,
        memory_current_bytes: metrics?.cgroup_memory_bytes ?? 0,
        controllers: metrics?.cgroup_controllers ?? '',
      },
      battery: {
        present: Boolean(bat.present),
        capacity_pct: Number(bat.capacity ?? -1),
        status: String(bat.status ?? 'Unknown'),
        ac_online: Boolean(bat.acOnline),
        supply: String(bat.name ?? ''),
      },
      net: netRaw.map((n) => ({
        name: String(n.name ?? ''),
        operstate: String(n.state ?? 'unknown'),
        wireless: Boolean(n.wireless),
        rx_bytes: Number(n.rxBytes ?? 0),
        tx_bytes: Number(n.txBytes ?? 0),
      })),
      audio: {
        available: Boolean(aud.available),
        volume_pct: Number(aud.volumePct ?? 0),
        muted: Boolean(aud.muted),
      },
      wayland: this.waylandCache,
    };
  }

  async listDesktopApps(): Promise<NativeDesktopApp[]> {
    const res = await this.call('desktop_apps');
    const list = Array.isArray(res.apps) ? (res.apps as Array<Record<string, unknown>>) : [];
    return list.map((a) => ({
      id: String(a.id ?? ''),
      name: String(a.name ?? ''),
      exec: '',
      icon: String(a.icon ?? ''),
      categories: String(a.categories ?? ''),
    }));
  }

  async launchDesktopApp(desktopId: string): Promise<{ pid: number; desktopId: string }> {
    const clean = String(desktopId || '').trim();
    if (!clean || !SAFE_ID_RE.test(clean)) {
      throw new Error('Invalid desktop entry identifier.');
    }
    const res = await this.call('launch_app', { desktopId: clean });
    return { pid: Number(res.pid) || 0, desktopId: clean };
  }

  async powerAction(action: 'suspend' | 'reboot' | 'shutdown'): Promise<void> {
    await this.call('power_action', { action });
  }

  async setAudio(volumePct: number, mute?: boolean): Promise<void> {
    const vol = Math.max(0, Math.min(150, Math.round(Number(volumePct))));
    await this.call('audio_set', {
      volumePct: Number.isFinite(vol) ? vol : -1,
      ...(typeof mute === 'boolean' ? { muted: mute } : {}),
    });
  }

  async cgroupFreeze(appId: string, freeze: boolean): Promise<void> {
    const clean = String(appId || '').trim();
    if (!clean || !SAFE_ID_RE.test(clean)) {
      throw new Error('Invalid app cgroup identifier.');
    }
    await this.call('cgroup_freeze', { appId: clean, freeze: Boolean(freeze) });
  }

  async ptySpawn(cols = 80, rows = 24, cwd?: string): Promise<{ ptyId: number; pid: number }> {
    const safeCols = Math.max(20, Math.min(320, Math.round(cols)));
    const safeRows = Math.max(6, Math.min(120, Math.round(rows)));
    const params: Record<string, unknown> = { cols: safeCols, rows: safeRows };
    if (cwd && path.isAbsolute(cwd)) params.cwd = cwd;
    const res = await this.call('pty_spawn', params);
    return {
      ptyId: Number(res.ptyId ?? res.pty_id),
      pid: Number(res.pid) || 0,
    };
  }

  async ptyInput(ptyId: number, utf8TextOrBase64: string, isBase64 = false): Promise<void> {
    const dataB64 = isBase64
      ? utf8TextOrBase64
      : Buffer.from(utf8TextOrBase64, 'utf8').toString('base64');
    await this.call('pty_input', { ptyId: Math.trunc(ptyId), dataB64 });
  }

  async ptyResize(ptyId: number, cols: number, rows: number): Promise<void> {
    await this.call('pty_resize', {
      ptyId: Math.trunc(ptyId),
      cols: Math.max(20, Math.min(320, Math.round(cols))),
      rows: Math.max(6, Math.min(120, Math.round(rows))),
    });
  }

  async ptyClose(ptyId: number): Promise<void> {
    this.ptyListeners.delete(Math.trunc(ptyId));
    await this.call('pty_close', { ptyId: Math.trunc(ptyId) }).catch(() => {});
  }

  onPtyEvent(ptyId: number, fn: (ev: NativePtyEvent) => void): () => void {
    const id = Math.trunc(ptyId);
    let set = this.ptyListeners.get(id);
    if (!set) {
      set = new Set();
      this.ptyListeners.set(id, set);
    }
    set.add(fn);
    return () => {
      const cur = this.ptyListeners.get(id);
      if (cur) {
        cur.delete(fn);
        if (cur.size === 0) this.ptyListeners.delete(id);
      }
    };
  }

  shutdown(): void {
    this.ptyListeners.clear();
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    if (this.spawnedChild && !this.spawnedChild.killed) {
      try {
        this.spawnedChild.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.spawnedChild = null;
    }
  }
}

export const nativeHald = new NativeHaldBridge();
