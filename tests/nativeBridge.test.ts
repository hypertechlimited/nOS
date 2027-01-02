import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteWalStore } from '../server/storage.ts';
import { nativeHald } from '../server/nativeBridge.ts';
import { detectLowPowerCompositor } from '../src/lib/windowManager.ts';

test('SqliteWalStore enables WAL mode, tracks migrations, protects KV params, and maintains bounded telemetry ring', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-sqlite-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const store = new SqliteWalStore(dbPath);

  try {
    const stats = store.getStats();
    assert.equal(stats.enabled, true);
    assert.equal(stats.journalMode.toLowerCase(), 'wal');
    assert.ok(stats.schemaVersion >= 2);

    const migrations = store.listMigrations();
    assert.equal(migrations.length, 2);
    assert.equal(migrations[0].version, 1);
    assert.equal(migrations[1].version, 2);

    // Parameterized write/read with SQL metacharacters
    const payload = { theme: "liquid'; DROP TABLE kv_store;--", blur: 16 };
    store.setKv('settings', 'admin', payload);
    assert.deepEqual(store.getKv('settings', 'admin'), payload);
    assert.deepEqual(store.listKvKeys('settings'), ['admin']);

    store.appendTelemetrySample({
      ts: Date.now(),
      cpuPct: 14.5,
      ramPct: 42.2,
      rssBytes: 64 * 1024 * 1024,
      source: 'test',
    });
    const recent = store.getRecentTelemetry(10);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].cpuPct, 14.5);

    assert.equal(store.deleteKv('settings', 'admin'), true);
    assert.equal(store.getKv('settings', 'admin'), null);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('detectLowPowerCompositor disables heavy blur for software renderers and low-RAM hosts', () => {
  const llvmpipe = detectLowPowerCompositor({
    deviceMemoryGb: 8,
    hardwareConcurrency: 4,
    rendererName: 'llvmpipe (LLVM 15.0.6, 256 bits)',
  });
  assert.equal(llvmpipe.lowPower, true);
  assert.equal(llvmpipe.recommendedBlurPx, 0);
  assert.equal(llvmpipe.recommendedGlassMode, 'solid');

  const lowMem = detectLowPowerCompositor({ deviceMemoryGb: 2, hardwareConcurrency: 4, rendererName: 'Apple GPU' });
  assert.equal(lowMem.lowPower, true);
  assert.equal(lowMem.recommendedGlassMode, 'solid');

  const fast = detectLowPowerCompositor({ deviceMemoryGb: 16, hardwareConcurrency: 8, rendererName: 'AMD Radeon RX' });
  assert.equal(fast.lowPower, false);
  assert.equal(fast.recommendedBlurPx, 22);
});

test('nativeHald Unix-socket bridge queries live C11 daemon metrics, /proc processes, HAL probe, and interactive PTY', async () => {
  if (!nativeHald.isBinaryAvailable()) {
    return; // Skip gracefully if C toolchain not built
  }

  const tmpSockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-hald-sock-'));
  const prevSockEnv = process.env.NOS_HALD_SOCKET;
  process.env.NOS_HALD_SOCKET = path.join(tmpSockDir, 'hald.sock');

  try {
    const status = await nativeHald.getStatus();
    assert.equal(status.available, true);
    assert.match(String(status.version), /c11/);

    const metrics = await nativeHald.getMetrics();
    assert.ok(metrics.cpu_cores >= 1);
    assert.ok(metrics.ram_total_bytes > 0);
    assert.ok(metrics.ram_percent >= 0 && metrics.ram_percent <= 100);

    const procs = await nativeHald.listProcesses();
    assert.ok(procs.length > 0);
    assert.ok(procs.some((p) => p.pid > 0 && p.name.length > 0));

    await assert.rejects(() => nativeHald.signalProcess(1, 'SIGTERM'), /PID/i);

    const hal = await nativeHald.probeHal();
    assert.equal(typeof hal.cgroup.v2, 'boolean');
    assert.ok(Array.isArray(hal.net));

    // Spawn real POSIX PTY over Unix socket and execute a command
    const { ptyId, pid } = await nativeHald.ptySpawn(80, 24);
    assert.ok(ptyId > 0);
    assert.ok(pid > 0);

    let captured = '';
    const unsub = nativeHald.onPtyEvent(ptyId, (ev) => {
      if (ev.kind === 'output') captured += ev.text;
    });

    await nativeHald.ptyResize(ptyId, 100, 30);
    await nativeHald.ptyInput(ptyId, 'echo NOS_TS_C_BRIDGE_OK\n');

    for (let i = 0; i < 40 && !captured.includes('NOS_TS_C_BRIDGE_OK'); i += 1) {
      await new Promise((r) => setTimeout(r, 40));
    }

    unsub();
    await nativeHald.ptyClose(ptyId);
    assert.match(captured, /NOS_TS_C_BRIDGE_OK/);
  } finally {
    nativeHald.shutdown();
    if (prevSockEnv === undefined) delete process.env.NOS_HALD_SOCKET;
    else process.env.NOS_HALD_SOCKET = prevSockEnv;
    fs.rmSync(tmpSockDir, { recursive: true, force: true });
  }
});
