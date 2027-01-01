import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findTextMatches,
  offsetToLineNumber,
  splitTextByMatches,
  stepMatchIndex,
} from '../src/lib/textHighlight.ts';
import {
  buildGeneratedServiceWorker,
  buildNosPkgEnvelope,
  slugifyAppId,
  validatePwaManifest,
} from '../src/lib/pwaManifestValidator.ts';
import { computeDockMinimizeTransform } from '../src/lib/windowMotion.ts';
import { nativeKernel } from '../src/services/kernel.ts';

test('textHighlight finds all occurrences case-insensitively and preserves literal regex chars', () => {
  const sample = 'alpha (beta) Alpha [alpha] a.*b a.*b ALPHA';
  const res = findTextMatches(sample, 'alpha');
  assert.equal(res.truncated, false);
  assert.equal(res.matches.length, 4);

  const exact = findTextMatches(sample, 'Alpha', { caseSensitive: true });
  assert.equal(exact.matches.length, 1);

  const regexChars = findTextMatches(sample, 'a.*b');
  assert.equal(regexChars.matches.length, 2);

  const segs = splitTextByMatches('hi foo bar foo!', findTextMatches('hi foo bar foo!', 'foo').matches);
  assert.equal(segs.filter((s) => s.isMatch).length, 2);
  assert.equal(segs.map((s) => s.text).join(''), 'hi foo bar foo!');
});

test('textHighlight caps matches, wraps index navigation, and computes line numbers', () => {
  const repeated = 'x '.repeat(50);
  const capped = findTextMatches(repeated, 'x', { maxMatches: 12 });
  assert.equal(capped.matches.length, 12);
  assert.equal(capped.truncated, true);

  assert.equal(stepMatchIndex(0, -1, 5), 4);
  assert.equal(stepMatchIndex(4, 1, 5), 0);
  assert.equal(stepMatchIndex(0, 1, 0), -1);

  assert.equal(offsetToLineNumber('a\nb\nc', 0), 1);
  assert.equal(offsetToLineNumber('a\nb\nc', 2), 2);
  assert.equal(offsetToLineNumber('a\nb\nc', 4), 3);
});

test('computeDockMinimizeTransform computes finite dock-targeted vector and handles null fallback', () => {
  const fallback = computeDockMinimizeTransform(null, null);
  assert.match(fallback.transform, /translate3d\(/);
  assert.match(fallback.transform, /scale\(/);

  const vec = computeDockMinimizeTransform(
    { left: 200, top: 100, width: 600, height: 400 },
    { left: 480, top: 820, width: 44, height: 44 }
  );
  assert.ok(vec.dy > 0);
  assert.ok(vec.sx > 0 && vec.sx <= 0.28);
  assert.ok(vec.sy > 0 && vec.sy <= 0.24);
  assert.match(vec.transform, /translate3d\(/);
});

test('pwaManifestValidator validates manifests, blocks unsafe protocols, and generates SW + nospkg', () => {
  const good = validatePwaManifest({
    id: '/?app=demo',
    name: 'Demo PWA',
    short_name: 'Demo',
    start_url: './index.html',
    display: 'standalone',
    theme_color: '#3b82f6',
    icons: [
      { src: './192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: './mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });
  assert.equal(good.valid, true);
  assert.equal(good.score, 100);

  const bad = validatePwaManifest({ name: '', start_url: 'javascript:alert(1)' });
  assert.equal(bad.valid, false);
  assert.equal(bad.normalized.start_url, './');

  assert.equal(slugifyAppId('My Cool PWA!'), 'my-cool-pwa');
  const sw = buildGeneratedServiceWorker('demo-cache');
  assert.match(sw, /demo-cache-v1/);
  assert.match(sw, /addEventListener\('fetch'/);

  const pkg = buildNosPkgEnvelope({
    id: 'demo-app',
    name: 'Demo App',
    mode: 'html',
    html: '<h1>Hi</h1>',
    capabilities: ['storage', 'notify'],
  });
  assert.equal(pkg.format, 'nospkg/v1');
  assert.equal(pkg.id, 'demo-app');
});

test('nativeKernel supports PCB scheduler, signals, memory pages, IPC bus, syscalls, and capabilities', () => {
  const spawned = nativeKernel.spawnProcess({
    name: 'test-sandbox',
    kind: 'sandbox',
    pages: 32,
    priority: 12,
    capabilities: ['storage'],
  });
  assert.ok(spawned.pid >= 100);

  const beforeTicks = nativeKernel.getSchedulerTicks();
  nativeKernel.tickScheduler(16);
  assert.equal(nativeKernel.getSchedulerTicks(), beforeTicks + 1);

  const stopped = nativeKernel.sendSignal(spawned.pid, 'SIGSTOP');
  assert.equal(stopped.ok, true);
  assert.equal(stopped.process?.state, 'blocked');

  const resumed = nativeKernel.sendSignal(spawned.pid, 'SIGCONT');
  assert.equal(resumed.ok, true);
  assert.equal(resumed.process?.state, 'running');

  const protect = nativeKernel.sendSignal(1, 'SIGKILL');
  assert.equal(protect.ok, false);

  const alloc = nativeKernel.allocPages(spawned.pid, 16);
  assert.equal(alloc.ok, true);
  assert.equal(alloc.pages, 48);

  const freed = nativeKernel.freePages(spawned.pid, 8);
  assert.equal(freed.ok, true);
  assert.equal(freed.pages, 40);

  assert.equal(nativeKernel.checkCapability('test-sandbox', 'storage'), true);
  assert.equal(nativeKernel.checkCapability('test-sandbox', 'vfs:write'), false);

  let received = '';
  const unsub = nativeKernel.subscribeIpc('test.chan', (m) => {
    received = String(m.payload);
  });
  const msg = nativeKernel.sendIpc('test.chan', 'unit-test', 'hello-ipc');
  unsub();
  assert.equal(msg.deliveredTo, 1);
  assert.equal(received, 'hello-ipc');

  const sc = nativeKernel.syscall('sys_mem_stat', 'unit-test');
  assert.equal(sc.ok, true);
  assert.ok(nativeKernel.getSyscallLog(50).length > 0);

  const killed = nativeKernel.sendSignal(spawned.pid, 'SIGKILL');
  assert.equal(killed.ok, true);
  assert.equal(nativeKernel.getProcess(spawned.pid), undefined);
});
