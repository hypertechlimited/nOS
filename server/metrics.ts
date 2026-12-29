import os from 'node:os';

export interface CpuTickSnapshot {
  idle: number;
  total: number;
}

export interface ServerMetricSample {
  timestamp: number;
  cpuPercent: number;
  ramPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  rssBytes: number;
  uptimeSeconds: number;
}

export interface ServerMetricsResponse {
  cpuCores: number;
  current: ServerMetricSample;
  history: ServerMetricSample[];
}

const MAX_SAMPLES = 60;
const SAMPLE_INTERVAL_MS = 2000;

export function snapshotCpuTicks(cpus: os.CpuInfo[] = os.cpus()): CpuTickSnapshot {
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

/**
 * Pure CPU tick delta calculator returning a clamped [0, 100] percentage.
 */
export function computeCpuPercent(prev: CpuTickSnapshot, next: CpuTickSnapshot): number {
  const totalDelta = next.total - prev.total;
  const idleDelta = next.idle - prev.idle;
  if (totalDelta <= 0 || !Number.isFinite(totalDelta) || !Number.isFinite(idleDelta)) {
    return 0;
  }
  const busy = Math.max(0, Math.min(1, 1 - idleDelta / totalDelta));
  return Math.round(busy * 1000) / 10;
}

function buildSample(cpuPercent: number): ServerMetricSample {
  const ramTotalBytes = os.totalmem();
  const ramFreeBytes = os.freemem();
  const ramUsedBytes = Math.max(0, ramTotalBytes - ramFreeBytes);
  const ramPercent =
    ramTotalBytes > 0 ? Math.round((ramUsedBytes / ramTotalBytes) * 1000) / 10 : 0;

  return {
    timestamp: Date.now(),
    cpuPercent,
    ramPercent,
    ramUsedBytes,
    ramTotalBytes,
    rssBytes: process.memoryUsage().rss,
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

const history: ServerMetricSample[] = [];
let prevTicks: CpuTickSnapshot = snapshotCpuTicks();
let timerHandle: NodeJS.Timeout | null = null;

function collectSample(): ServerMetricSample {
  const nextTicks = snapshotCpuTicks();
  const cpuPercent = computeCpuPercent(prevTicks, nextTicks);
  prevTicks = nextTicks;
  const sample = buildSample(cpuPercent);
  history.push(sample);
  if (history.length > MAX_SAMPLES) {
    history.splice(0, history.length - MAX_SAMPLES);
  }
  return sample;
}

export function startMetricsSampler(): void {
  if (timerHandle) return;
  prevTicks = snapshotCpuTicks();
  // Seed initial sample immediately so first poll has real data
  history.push(buildSample(0));
  timerHandle = setInterval(collectSample, SAMPLE_INTERVAL_MS);
  timerHandle.unref();
}

export function getServerMetrics(): ServerMetricsResponse {
  if (history.length === 0) {
    history.push(buildSample(0));
  }
  const current = history[history.length - 1];
  return {
    cpuCores: os.cpus().length || 1,
    current,
    history: history.slice(),
  };
}
