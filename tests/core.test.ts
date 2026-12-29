import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../server/auth.ts';
import {
  isValidUsername,
  normalizeVirtualPath,
  resolveConfinedPath,
} from '../server/security.ts';
import { computeSyncDiff } from '../src/lib/syncLogic.ts';

describe('nOS 2.0 Security & Path Confinement', () => {
  it('validates usernames strictly', () => {
    assert.equal(isValidUsername('admin'), true);
    assert.equal(isValidUsername('dev_user-1'), true);
    assert.equal(isValidUsername('ab'), false);
    assert.equal(isValidUsername('Admin'), false);
    assert.equal(isValidUsername('../root'), false);
    assert.equal(isValidUsername('a;rm -rf'), false);
  });

  it('rejects traversal, backslashes, and null bytes', () => {
    assert.equal(normalizeVirtualPath('home:/Documents/note.md'), 'Documents/note.md');
    assert.equal(normalizeVirtualPath('home:/'), '');
    assert.throws(() => normalizeVirtualPath('../etc/passwd'));
    assert.throws(() => normalizeVirtualPath('home:/Documents/../../secret'));
    assert.throws(() => normalizeVirtualPath('Documents\\evil.txt'));
    assert.throws(() => normalizeVirtualPath('Documents/a\0b.txt'));
  });

  it('confines resolved paths and blocks symlink escapes', () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-jail-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-outside-'));
    const outsideFile = path.join(outsideDir, 'secret.txt');
    fs.writeFileSync(outsideFile, 'secret', 'utf8');

    try {
      const ok = resolveConfinedPath(tmpBase, 'Documents/hello.txt');
      assert.ok(ok.startsWith(path.resolve(tmpBase) + path.sep));

      const linkPath = path.join(tmpBase, 'escape-link');
      fs.symlinkSync(outsideFile, linkPath);
      assert.throws(() => resolveConfinedPath(tmpBase, 'escape-link'), /Symlink escapes/);
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('hashes and verifies passwords with salted bcrypt', async () => {
    assert.ok(validatePasswordStrength('short'));
    assert.equal(validatePasswordStrength('StrongPass123!'), null);

    const h1 = await hashPassword('MySecurePass#1');
    const h2 = await hashPassword('MySecurePass#1');
    assert.notEqual(h1, h2); // unique random salt per hash
    assert.equal(await verifyPassword('MySecurePass#1', h1), true);
    assert.equal(await verifyPassword('WrongPass', h1), false);
  });
});

describe('nOS 2.0 3-Way OPFS Sync Diff Planner', () => {
  it('classifies push, pull, equal, delete, and conflict policies accurately', () => {
    const local = [
      { relPath: 'same.txt', size: 10, mtime: 100, hash: 'h1' },
      { relPath: 'local-new.txt', size: 10, mtime: 200, hash: 'h2' },
      { relPath: 'conflict.txt', size: 12, mtime: 500, hash: 'hl' },
      { relPath: 'del-remote.txt', size: 5, mtime: 100, hash: 'hd' },
    ];
    const remote = [
      { relPath: 'same.txt', size: 10, mtime: 100, hash: 'h1' },
      { relPath: 'remote-new.txt', size: 10, mtime: 300, hash: 'h3' },
      { relPath: 'conflict.txt', size: 12, mtime: 400, hash: 'hr' },
    ];
    const baseline = {
      'same.txt': 'h1',
      'conflict.txt': 'h0',
      'del-remote.txt': 'hd',
    };

    const newerPlan = computeSyncDiff(local, remote, {
      policy: 'newer',
      propagateDeletes: true,
      baseline,
    });
    const byPath = Object.fromEntries(newerPlan.map((p) => [p.relPath, p.action]));
    assert.equal(byPath['same.txt'], 'equal');
    assert.equal(byPath['local-new.txt'], 'push');
    assert.equal(byPath['remote-new.txt'], 'pull');
    assert.equal(byPath['conflict.txt'], 'push'); // local mtime 500 > remote 400
    assert.equal(byPath['del-remote.txt'], 'delete-local');

    const remoteWin = computeSyncDiff(local, remote, {
      policy: 'remote',
      propagateDeletes: false,
      baseline,
    });
    const rMap = Object.fromEntries(remoteWin.map((p) => [p.relPath, p.action]));
    assert.equal(rMap['conflict.txt'], 'pull');
    assert.equal(rMap['del-remote.txt'], 'push');
  });
});

import {
  clampBoundsToWorkspace,
  clampDraggedPosition,
  compactZOrder,
  computeDesktopIconRows,
  computeResizedBounds,
  getMruWindowIds,
  migrateUserSettings,
  restoreSession,
} from '../src/lib/windowManager.ts';

describe('nOS 2.2 Window Manager Geometry & Hardening Invariants', () => {
  it('strictly clamps windows inside short 1280x540 workspace (screenshot scenario)', () => {
    const wsW = 1280;
    const wsH = 428; // 540px total minus 40px top bar and 72px dock
    const clamped = clampBoundsToWorkspace(
      { x: -120, y: -60, width: 920, height: 590 },
      { width: 440, height: 360 },
      wsW,
      wsH
    );
    assert.ok(clamped.x >= 0, `expected x >= 0, got ${clamped.x}`);
    assert.ok(clamped.y >= 0, `expected y >= 0, got ${clamped.y}`);
    assert.ok(clamped.x + clamped.width <= wsW);
    assert.ok(clamped.y + clamped.height <= wsH);
  });

  it('prevents dragging window titlebar under top bar or off-screen', () => {
    const pos = clampDraggedPosition(-900, -150, 700, 400, 1280, 428);
    assert.equal(pos.y, 0);
    assert.ok(pos.x + 700 >= 180);

    const posBottom = clampDraggedPosition(2000, 900, 700, 400, 1280, 428);
    assert.ok(posBottom.x <= 1280 - 180);
    assert.ok(posBottom.y <= 428 - 40);
  });

  it('supports all 8 resize edges while anchoring opposite edges and enforcing minSize', () => {
    const orig = { x: 200, y: 100, width: 500, height: 300 };
    const min = { width: 300, height: 220 };
    const wsW = 1200;
    const wsH = 700;

    // West edge: moving left grows width, keeps right edge anchored at 700
    const west = computeResizedBounds(orig, 'w', -50, 0, min, wsW, wsH);
    assert.equal(west.x, 150);
    assert.equal(west.x + west.width, orig.x + orig.width);

    // North edge: pushing past min height stops at bottom - min.height
    const north = computeResizedBounds(orig, 'n', 0, 200, min, wsW, wsH);
    assert.equal(north.y + north.height, orig.y + orig.height);
    assert.equal(north.height, min.height);

    // North-West corner clamps against workspace origin (0, 0)
    const nw = computeResizedBounds(orig, 'nw', -400, -400, min, wsW, wsH);
    assert.equal(nw.x, 0);
    assert.equal(nw.y, 0);
    assert.equal(nw.x + nw.width, orig.x + orig.width);
    assert.equal(nw.y + nw.height, orig.y + orig.height);

    // South-East corner clamps against workspace right/bottom
    const se = computeResizedBounds(orig, 'se', 900, 900, min, wsW, wsH);
    assert.equal(se.x, orig.x);
    assert.equal(se.y, orig.y);
    assert.equal(se.x + se.width, wsW);
    assert.equal(se.y + se.height, wsH);

    // East, South, NE, SW sanity
    assert.equal(computeResizedBounds(orig, 'e', 40, 0, min, wsW, wsH).width, 540);
    assert.equal(computeResizedBounds(orig, 's', 0, 40, min, wsW, wsH).height, 340);
    const ne = computeResizedBounds(orig, 'ne', 30, -20, min, wsW, wsH);
    assert.equal(ne.x, orig.x);
    assert.equal(ne.y + ne.height, orig.y + orig.height);
    const sw = computeResizedBounds(orig, 'sw', -30, 20, min, wsW, wsH);
    assert.equal(sw.x + sw.width, orig.x + orig.width);
    assert.equal(sw.y, orig.y);
  });

  it('dynamically reflows desktop shortcut rows for short screens', () => {
    assert.ok(computeDesktopIconRows(428) <= 4);
    assert.ok(computeDesktopIconRows(800) >= 8);
    assert.equal(computeDesktopIconRows(50), 1);
  });

  it('compacts unbounded stacking z-order and sorts MRU accurately', () => {
    const base = {
      appId: 'files' as const,
      title: 'Files',
      x: 10,
      y: 10,
      width: 400,
      height: 300,
      minWidth: 300,
      minHeight: 200,
      minimized: false,
      maximized: false,
      snapped: 'none' as const,
      openedAt: 1,
      crashCount: 0,
      recoveryKey: 0,
    };
    const wins = [
      { ...base, id: 'a', zIndex: 510, lastFocusedAt: 200 },
      { ...base, id: 'b', zIndex: 530, lastFocusedAt: 500 },
      { ...base, id: 'c', zIndex: 520, lastFocusedAt: 100 },
    ];
    const compacted = compactZOrder(wins);
    assert.ok(compacted.nextZ < 20);
    assert.deepEqual(
      compacted.windows.map((w) => w.zIndex),
      [10, 12, 11]
    );
    assert.deepEqual(getMruWindowIds(wins), ['b', 'a', 'c']);
  });

  it('migrates legacy accounts to orbital vector wallpaper without overwriting migrated users', () => {
    const legacy = migrateUserSettings({
      wallpaper: '/wallpapers/horizon.jpg',
      theme: 'ocean',
      pinnedApps: ['files', 'settings'],
    });
    assert.equal(legacy.migrated, true);
    assert.equal(legacy.settings.wallpaper, 'vector:orbital');
    assert.equal(legacy.settings.theme, 'ocean');
    assert.ok(legacy.settings.pinnedApps.includes('taskmgr'));

    const modern = migrateUserSettings({
      settingsVersion: 3,
      wallpaper: '/wallpapers/aurora.jpg',
    });
    assert.equal(modern.migrated, false);
    assert.equal(modern.settings.wallpaper, '/wallpapers/aurora.jpg');

    const v2 = migrateUserSettings({
      settingsVersion: 2,
      wallpaper: '/wallpapers/aurora.jpg',
      pinnedApps: ['files', 'settings'],
    });
    assert.equal(v2.migrated, true);
    assert.equal(v2.settings.wallpaper, '/wallpapers/aurora.jpg');
    assert.ok(v2.settings.pinnedApps.includes('video'));
  });

  it('safely restores valid windows from session snapshot and clamps out-of-bounds geometry', () => {
    const validIds = new Set(['files', 'gpulab']);
    const raw = {
      version: 1,
      savedAt: Date.now(),
      focusedId: 'bad-id',
      windows: [
        {
          id: 'w1',
          appId: 'gpulab',
          title: 'GPU Lab',
          x: -200,
          y: -100,
          width: 9999,
          height: 9999,
          zIndex: 14,
          minimized: false,
          maximized: false,
          snapped: 'none',
          openedAt: 1,
          lastFocusedAt: 1,
        },
        {
          id: 'w2',
          appId: 'removed-legacy-app',
          title: 'Ghost',
          x: 20,
          y: 20,
          width: 400,
          height: 300,
          zIndex: 15,
          minimized: false,
          maximized: false,
          snapped: 'none',
          openedAt: 1,
          lastFocusedAt: 1,
        },
      ],
    };
    const res = restoreSession(
      raw,
      validIds,
      () => ({ defaultSize: { width: 800, height: 500 }, minSize: { width: 400, height: 300 } }),
      1280,
      428,
      false
    );
    assert.equal(res.windows.length, 1);
    assert.equal(res.windows[0].appId, 'gpulab');
    assert.ok(res.windows[0].x >= 0 && res.windows[0].y >= 0);
    assert.ok(res.windows[0].y + res.windows[0].height <= 428);
    assert.equal(res.focusedId, 'w1');
  });
});

import { computeCpuPercent, getServerMetrics } from '../server/metrics.ts';

describe('nOS 2.3 Telemetry & Shell Scroll-Trap Regression Guards', () => {
  it('computes clamped CPU tick delta percentages accurately', () => {
    assert.equal(computeCpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 300 }), 50);
    assert.equal(computeCpuPercent({ idle: 100, total: 200 }, { idle: 200, total: 300 }), 0);
    assert.equal(computeCpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 300 }), 100);
    assert.equal(computeCpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 200 }), 0);
    assert.equal(computeCpuPercent({ idle: 300, total: 400 }, { idle: 100, total: 500 }), 100);

    const metrics = getServerMetrics();
    assert.ok(metrics.cpuCores >= 1);
    assert.ok(metrics.current.ramTotalBytes > 0);
    assert.ok(metrics.current.cpuPercent >= 0 && metrics.current.cpuPercent <= 100);
    assert.ok(metrics.current.ramPercent >= 0 && metrics.current.ramPercent <= 100);
    assert.ok(Array.isArray(metrics.history) && metrics.history.length >= 1);
  });

  it('prevents scrollIntoView() and raw HTML autoFocus traps anywhere in src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const skipDirs = new Set(['packages', 'client', 'server', 'cli', 'node_modules']);
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name)) walk(path.join(dir, entry.name));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const full = path.join(dir, entry.name);
          const content = fs.readFileSync(full, 'utf8');
          if (/\.scrollIntoView\s*\(/.test(content)) {
            offenders.push(`${path.relative(process.cwd(), full)}: scrollIntoView`);
          }
          if (/\bautoFocus\b/.test(content)) {
            offenders.push(`${path.relative(process.cwd(), full)}: autoFocus`);
          }
        }
      }
    };
    walk(srcRoot);
    assert.deepEqual(offenders, [], `Forbidden scroll-jump traps found: ${offenders.join(', ')}`);
  });
});

import {
  appendOsNotification,
  formatBadgeCount,
  getUnreadCountByApp,
  markAllNotificationsRead,
  markAppNotificationsRead,
} from '../src/lib/notifications.ts';
import { validateEntryName } from '../src/lib/vfs.ts';

describe('nOS 2.4 Notifications, Desktop Validation & Zero Native-Dialog Guards', () => {
  it('tracks unread counts per app, clears on focus, and formats 99+ caps cleanly', () => {
    let list = appendOsNotification(
      [],
      { appId: 'taskmgr', title: 'Task Manager', message: 'Stall detected', tone: 'warning' },
      false
    );
    list = appendOsNotification(
      list,
      { appId: 'files', title: 'Files', message: 'Sync finished', tone: 'success' },
      false
    );
    list = appendOsNotification(
      list,
      { appId: 'textpad', title: 'Textpad', message: 'Saved', tone: 'success' },
      true // already focused -> starts read
    );

    assert.deepEqual(getUnreadCountByApp(list), { taskmgr: 1, files: 1 });
    list = markAppNotificationsRead(list, 'taskmgr');
    assert.deepEqual(getUnreadCountByApp(list), { files: 1 });

    list = markAllNotificationsRead(list);
    assert.deepEqual(getUnreadCountByApp(list), {});
    assert.equal(formatBadgeCount(0), '');
    assert.equal(formatBadgeCount(4), '4');
    assert.equal(formatBadgeCount(125), '99+');
  });

  it('validates desktop file and folder names strictly', () => {
    assert.equal(validateEntryName('Project Notes'), null);
    assert.equal(validateEntryName('demo.mp4'), null);
    assert.ok(validateEntryName('   '));
    assert.ok(validateEntryName('..'));
    assert.ok(validateEntryName('bad/name'));
    assert.ok(validateEntryName('bad\\name'));
    assert.ok(validateEntryName('bad\0name'));
  });

  it('forbids blocked browser prompt/confirm/alert/open dialogs across active src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const skipDirs = new Set(['packages', 'client', 'server', 'cli', 'node_modules']);
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name)) walk(path.join(dir, entry.name));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const full = path.join(dir, entry.name);
          const content = fs.readFileSync(full, 'utf8');
          if (/\bwindow\.(prompt|confirm|alert|open)\s*\(/.test(content)) {
            offenders.push(path.relative(process.cwd(), full));
          }
        }
      }
    };
    walk(srcRoot);
    assert.deepEqual(offenders, [], `Blocked browser dialog API found: ${offenders.join(', ')}`);
  });
});

import {
  VFS_ROOT,
  copyUserEntry,
  emptyTrash,
  getStorageUsage,
  listTrash,
  moveToTrash,
  readUserFile,
  restoreFromTrash,
  searchUserFiles,
  writeUserFile,
} from '../server/vfs.ts';
import { nativeKernel } from '../src/services/kernel.ts';
import { clipboardService } from '../src/services/clipboardService.ts';
import { formatDurationClock, timerService } from '../src/services/timerService.ts';

describe('nOS 2.5 Native Services, HAL & Extended VFS Operations', () => {
  it('supports VFS copy, recursive search, storage usage, and reversible Trash', () => {
    const testUser = `unit_test_${Date.now()}`;
    const userRoot = path.join(VFS_ROOT, testUser);
    try {
      writeUserFile(testUser, 'home:/Documents/alpha.md', '# Alpha Notes');
      const copied = copyUserEntry(testUser, 'home:/Documents/alpha.md', 'home:/Projects/alpha-copy.md');
      assert.equal(copied.name, 'alpha-copy.md');

      // Blocks copying a folder into itself
      assert.throws(() => copyUserEntry(testUser, 'home:/Documents', 'home:/Documents/nested'), /into itself/);

      const found = searchUserFiles(testUser, 'home:/', 'alpha');
      assert.ok(found.some((e) => e.path === 'home:/Documents/alpha.md'));
      assert.ok(found.some((e) => e.path === 'home:/Projects/alpha-copy.md'));

      const usage = getStorageUsage(testUser);
      assert.ok(usage.fileCount >= 2);
      assert.ok(usage.totalBytes > 0);

      // Trash and restore
      const trashed = moveToTrash(testUser, 'home:/Documents/alpha.md');
      assert.equal(trashed.name, 'alpha.md');
      assert.equal(listTrash(testUser).length, 1);
      assert.throws(() => readUserFile(testUser, 'home:/Documents/alpha.md'), /not found/i);

      const restored = restoreFromTrash(testUser, trashed.id);
      assert.equal(restored.restoredPath, 'home:/Documents/alpha.md');
      assert.equal(readUserFile(testUser, 'home:/Documents/alpha.md').buffer.toString('utf8'), '# Alpha Notes');
      assert.equal(listTrash(testUser).length, 0);

      // Empty trash permanently
      const t2 = moveToTrash(testUser, 'home:/Projects/alpha-copy.md');
      assert.equal(listTrash(testUser).length, 1);
      emptyTrash(testUser, t2.id);
      assert.equal(listTrash(testUser).length, 0);
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }
  });

  it('manages Native Services lifecycle, Clipboard history, and Timer state', async () => {
    const services = nativeKernel.getServices();
    assert.ok(services.some((s) => s.id === 'hald' && s.critical));
    assert.ok(services.some((s) => s.id === 'vfsd' && s.critical));

    const stoppedCritical = await nativeKernel.stopService('hald');
    assert.equal(stoppedCritical?.status, 'running'); // critical services cannot be stopped

    const stoppedClip = await nativeKernel.stopService('clipboardd');
    assert.equal(stoppedClip?.status, 'stopped');
    const restartedClip = await nativeKernel.restartService('clipboardd');
    assert.equal(restartedClip?.status, 'running');
    assert.ok((restartedClip?.restarts || 0) >= 1);

    clipboardService.recordText('hello from native test', 'UnitTest');
    assert.equal(clipboardService.getEntries()[0]?.text, 'hello from native test');

    timerService.setCountdownPreset(15, 'Deep Work');
    assert.equal(timerService.getState().countdownRemainingSec, 900);
    assert.equal(formatDurationClock(900), '15:00');
    assert.equal(formatDurationClock(3661), '1:01:01');
  });
});

import { adPartsToBs, bsToAd, formatBsDate, utcDateToIsoAdKey } from '../src/lib/bsDate.ts';
import { findActiveCues, parseSubtitleText } from '../src/lib/subtitles.ts';
import { APP_REGISTRY } from '../src/lib/apps.ts';

describe('nOS 2.6 BS Calendar, Subtitles & Compact App Registry', () => {
  it('converts accurately between Gregorian AD and Bikram Sambat (BS)', () => {
    const todayBs = adPartsToBs(2026, 12, 29);
    assert.ok(todayBs);
    assert.equal(todayBs.year, 2083);
    assert.equal(todayBs.month, 9);
    assert.equal(todayBs.day, 14);
    assert.equal(todayBs.monthName, 'Poush');
    assert.equal(formatBsDate(todayBs), '2083 Poush 14');

    const backToAd = bsToAd(2083, 9, 14);
    assert.ok(backToAd);
    assert.equal(utcDateToIsoAdKey(backToAd), '2026-12-29');

    // Verify Baisakh 1 new year dates across 2080..2083 BS
    assert.equal(utcDateToIsoAdKey(bsToAd(2080, 1, 1)!), '2023-04-14');
    assert.equal(utcDateToIsoAdKey(bsToAd(2081, 1, 1)!), '2024-04-13');
    assert.equal(utcDateToIsoAdKey(bsToAd(2082, 1, 1)!), '2025-04-14');
    assert.equal(utcDateToIsoAdKey(bsToAd(2083, 1, 1)!), '2026-04-14');
  });

  it('parses SRT and VTT subtitles cleanly, strips tags safely, and resolves timed cues', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,200
<i>Hello</i> <b>world</b>!

2
00:00:05,000 --> 00:00:08,000
Second &amp; line
`;
    const srtCues = parseSubtitleText(srt);
    assert.equal(srtCues.length, 2);
    assert.equal(srtCues[0].startSec, 1.5);
    assert.equal(srtCues[0].text, 'Hello world!');
    assert.equal(srtCues[1].text, 'Second & line');

    assert.equal(findActiveCues(srtCues, 2.5)[0]?.text, 'Hello world!');
    assert.equal(findActiveCues(srtCues, 4.5).length, 0);
    // Offset +1s shifts 4.5s media time -> 3.5s subtitle lookup
    assert.equal(findActiveCues(srtCues, 4.5, 1.0)[0]?.text, 'Hello world!');

    const vtt = `WEBVTT

NOTE comment block

00:02.000 --> 00:05.500 align:start position:10%
{\\an8}Cue in <c>VTT</c> format
`;
    const vttCues = parseSubtitleText(vtt);
    assert.equal(vttCues.length, 1);
    assert.equal(vttCues[0].startSec, 2);
    assert.equal(vttCues[0].endSec, 5.5);
    assert.equal(vttCues[0].text, 'Cue in VTT format');
  });

  it('registers Calendar, Contacts, YouTube, Gmail and enforces compact default window sizes', () => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    for (const reqId of ['calendar', 'contacts', 'youtube', 'gmail', 'plugins', 'textpad', 'video'] as const) {
      assert.ok(ids.has(reqId), `Missing app ${reqId}`);
    }
    for (const app of APP_REGISTRY) {
      assert.ok(app.defaultSize.width <= 760, `${app.id} default width ${app.defaultSize.width} should be compact`);
      assert.ok(app.defaultSize.height <= 490, `${app.id} default height ${app.defaultSize.height} should be compact`);
    }
  });
});

import { getToolSafety, isToolMutating, parseNlCommand } from '../src/lib/nlCommandParser.ts';
import {
  createStarterWorkflows,
  evaluateWorkflowSafety,
  matchesVfsChangeTrigger,
  shouldRunDailyRule,
  shouldRunIntervalRule,
} from '../src/services/workflowService.ts';

describe('nOS 2.7 Agentic NL Parser, Workflow Daemon Safety & Hardening', () => {
  it('parses deterministic read and write NL commands accurately with safety classification', () => {
    const ctx = {
      todayIso: '2026-12-29',
      workflows: [
        { id: 'wf-read', name: 'Health Audit', mutating: false },
        { id: 'wf-write', name: 'Docs Snapshot', mutating: true },
      ],
    };

    const bsToday = parseNlCommand('bs today', ctx);
    assert.equal(bsToday?.toolName, 'clock.ad_to_bs');
    assert.equal(bsToday?.mutating, false);
    assert.deepEqual(bsToday?.args, { date: '2026-12-29' });

    const adToBs = parseNlCommand('ad to bs 2025-04-14', ctx);
    assert.equal(adToBs?.toolName, 'clock.ad_to_bs');
    assert.equal(adToBs?.args?.date, '2025-04-14');
    assert.equal(adToBs?.mutating, false);

    const bsToAd = parseNlCommand('bs 2083-09-14', ctx);
    assert.equal(bsToAd?.toolName, 'clock.bs_to_ad');
    assert.deepEqual(bsToAd?.args, { year: 2083, month: 9, day: 14 });
    assert.equal(bsToAd?.mutating, false);

    assert.equal(parseNlCommand('hal probe', ctx)?.toolName, 'hal.probe');
    assert.equal(parseNlCommand('services', ctx)?.toolName, 'kernel.services');
    assert.equal(parseNlCommand('clipboard', ctx)?.toolName, 'clipboard.list');
    assert.equal(parseNlCommand('events', ctx)?.toolName, 'calendar.list_events');

    const agenda = parseNlCommand('agenda on today', ctx);
    assert.equal(agenda?.toolName, 'calendar.list_events');
    assert.equal(agenda?.args?.date, '2026-12-29');
    assert.equal(agenda?.mutating, false);

    const searchFiles = parseNlCommand('search files for release notes', ctx);
    assert.equal(searchFiles?.toolName, 'vfs.search');
    assert.equal(searchFiles?.args?.query, 'release notes');
    assert.equal(searchFiles?.mutating, false);

    const listDir = parseNlCommand('ls home:/Documents', ctx);
    assert.equal(listDir?.toolName, 'vfs.list');
    assert.equal(listDir?.args?.path, 'home:/Documents');
    assert.equal(listDir?.mutating, false);

    const readFile = parseNlCommand('read home:/Documents/Welcome.md', ctx);
    assert.equal(readFile?.toolName, 'vfs.read');
    assert.equal(readFile?.mutating, false);

    // Mutating write intents
    const note = parseNlCommand('new note Sprint Plan :: Verify seekbar & workflows', ctx);
    assert.equal(note?.toolName, 'vfs.write');
    assert.equal(note?.mutating, true);
    assert.equal(note?.safety, 'write');
    assert.equal(note?.args?.path, 'home:/Documents/sprint-plan.md');

    const sched = parseNlCommand('schedule today 14:30 Release Review', ctx);
    assert.equal(sched?.toolName, 'calendar.add_event');
    assert.equal(sched?.mutating, true);
    assert.deepEqual(sched?.args, { date: '2026-12-29', time: '14:30', title: 'Release Review' });

    const contactPipe = parseNlCommand('add contact Ada Lovelace | ada@example.com | 9800000001', ctx);
    assert.equal(contactPipe?.toolName, 'contacts.add');
    assert.equal(contactPipe?.mutating, true);
    assert.deepEqual(contactPipe?.args, { name: 'Ada Lovelace', email: 'ada@example.com', phone: '9800000001' });

    const contactEmail = parseNlCommand('add contact Grace grace@example.com', ctx);
    assert.equal(contactEmail?.toolName, 'contacts.add');
    assert.equal(contactEmail?.args?.name, 'Grace');
    assert.equal(contactEmail?.args?.email, 'grace@example.com');

    const timer = parseNlCommand('timer 25 Deep Focus', ctx);
    assert.equal(timer?.toolName, 'timer.start');
    assert.equal(timer?.mutating, true);
    assert.deepEqual(timer?.args, { minutes: 25, label: 'Deep Focus' });

    const alarm = parseNlCommand('alarm at 7:15 Morning Standup', ctx);
    assert.equal(alarm?.toolName, 'alarm.add');
    assert.equal(alarm?.mutating, true);
    assert.deepEqual(alarm?.args, { time: '07:15', label: 'Morning Standup' });

    const copyCmd = parseNlCommand('copy hello nos', ctx);
    assert.equal(copyCmd?.toolName, 'clipboard.copy');
    assert.equal(copyCmd?.mutating, true);

    const wfRead = parseNlCommand('run workflow Health Audit', ctx);
    assert.equal(wfRead?.kind, 'workflow');
    assert.equal(wfRead?.mutating, false);

    const wfWrite = parseNlCommand('run workflow Docs Snapshot', ctx);
    assert.equal(wfWrite?.kind, 'workflow');
    assert.equal(wfWrite?.mutating, true);

    // Unrecognized queries fall back cleanly
    assert.equal(parseNlCommand(''), null);
    assert.equal(parseNlCommand('just a random phrase'), null);
  });

  it('defaults unknown or remote tool names to mutating/write safety', () => {
    assert.equal(getToolSafety('vfs.read'), 'read');
    assert.equal(isToolMutating('vfs.read'), false);
    assert.equal(getToolSafety('vfs.write'), 'write');
    assert.equal(isToolMutating('vfs.write'), true);
    assert.equal(getToolSafety('remote.shell_exec'), 'write');
    assert.equal(isToolMutating('unknown_plugin_tool'), true);
  });

  it('evaluates workflow safety, ignores /.nos/ trigger loops, and checks timed rules', () => {
    const starters = createStarterWorkflows();
    assert.ok(starters.length >= 3);

    const health = starters.find((r) => r.id === 'wf-health-audit')!;
    assert.deepEqual(evaluateWorkflowSafety(health), {
      hasWrite: false,
      requiresApproval: false,
      firstWriteStepIndex: -1,
    });

    const docsAudit = starters.find((r) => r.id === 'wf-docs-audit')!;
    assert.deepEqual(evaluateWorkflowSafety(docsAudit), {
      hasWrite: true,
      requiresApproval: true,
      firstWriteStepIndex: 1,
    });
    assert.equal(
      evaluateWorkflowSafety({ ...docsAudit, allowAutoMutate: true }).requiresApproval,
      false
    );

    const enabledDocsAudit = { ...docsAudit, enabled: true };
    assert.equal(matchesVfsChangeTrigger(enabledDocsAudit, 'home:/Documents/spec.md'), true);
    assert.equal(matchesVfsChangeTrigger(enabledDocsAudit, 'home:/.nos/workflows.json'), false);
    assert.equal(matchesVfsChangeTrigger(enabledDocsAudit, 'home:/Pictures/horizon.jpg'), false);

    assert.equal(
      shouldRunIntervalRule(
        {
          id: 'i1',
          name: 'Interval',
          description: '',
          enabled: true,
          triggerKind: 'interval',
          intervalMin: 10,
          allowAutoMutate: false,
          steps: [],
          createdAt: 0,
          lastRunAt: 1_000_000,
        },
        1_000_000 + 9 * 60_000
      ),
      false
    );
    assert.equal(
      shouldRunIntervalRule(
        {
          id: 'i1',
          name: 'Interval',
          description: '',
          enabled: true,
          triggerKind: 'interval',
          intervalMin: 10,
          allowAutoMutate: false,
          steps: [],
          createdAt: 0,
          lastRunAt: 1_000_000,
        },
        1_000_000 + 10 * 60_000
      ),
      true
    );

    const d = new Date(2026, 11, 29, 9, 0, 12);
    const dailyRule = {
      id: 'd1',
      name: 'Daily',
      description: '',
      enabled: true,
      triggerKind: 'daily' as const,
      dailyTime: '09:00',
      allowAutoMutate: false,
      steps: [],
      createdAt: 0,
    };
    assert.equal(shouldRunDailyRule(dailyRule, d), true);
    assert.equal(shouldRunDailyRule({ ...dailyRule, lastTriggeredMinute: '2026-12-29@09:00' }, d), false);

    assert.ok(nativeKernel.getServices().some((s) => s.id === 'workflowd'));
  });

  it('parses more than 250 subtitle cues without truncation and backs up corrupt trash JSON', () => {
    const blocks: string[] = [];
    for (let i = 0; i < 310; i += 1) {
      const startSec = i * 2;
      const endSec = startSec + 1;
      const fmt = (sec: number) => {
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},000`;
      };
      blocks.push(`${i + 1}\n${fmt(startSec)} --> ${fmt(endSec)}\nSubtitle line ${i + 1}`);
    }
    const cues = parseSubtitleText(blocks.join('\n\n'));
    assert.equal(cues.length, 310);
    assert.equal(cues[309].text, 'Subtitle line 310');

    const testUser = `corrupt_test_${Date.now()}`;
    const userRoot = path.join(VFS_ROOT, testUser);
    try {
      fs.mkdirSync(path.join(userRoot, '.nos'), { recursive: true });
      fs.writeFileSync(path.join(userRoot, '.nos', 'trash.json'), '{broken-json!!', 'utf8');
      const entries = listTrash(testUser);
      assert.deepEqual(entries, []);
      const nosFiles = fs.readdirSync(path.join(userRoot, '.nos'));
      assert.ok(nosFiles.some((f) => f.startsWith('trash.json.corrupt-') && f.endsWith('.bak')));
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }
  });
});

import {
  computeDockWaveTransform,
  computeMagneticOffset,
  getPhysicsCssVars,
  SPRING_PRESETS,
  stepSpring,
} from '../src/lib/physics.ts';
import { SHAPE_LIBRARY, SHAPE_MAP } from '../src/lib/shapes.ts';
import {
  buildLabelOverlayUrl,
  buildMap3dTransform,
  buildTileUrl,
  clampPitch,
  formatDistanceKm,
  generateCityExtrusionMarkers,
  haversineKm,
  lonLatToTileFloat,
  normalizeBearing,
  tileToLonLat,
} from '../src/lib/mapMath.ts';
import { STORE_APPLETS } from '../src/lib/storeCatalog.ts';

describe('nOS 2.8 Clock, Free Maps, App Store, Physics & Shape Library', () => {
  it('converges spring physics smoothly and bounds magnetic pointer offsets', () => {
    let state = { value: 0, velocity: 0 };
    for (let i = 0; i < 180; i += 1) {
      state = stepSpring(state, 90, 'expressive', 1 / 60);
    }
    assert.ok(Math.abs(state.value - 90) < 0.05);
    assert.ok(Object.keys(SPRING_PRESETS).length >= 4);

    const shift = computeMagneticOffset(300, 300, { left: 0, top: 0, width: 100, height: 100 }, 4);
    assert.deepEqual(shift, { x: 4, y: 4 });
  });

  it('provides a complete vector shape library and installable HTML5 applet catalog', () => {
    assert.ok(SHAPE_LIBRARY.length >= 16);
    for (const shape of SHAPE_LIBRARY) {
      assert.ok(shape.paths.length >= 1);
      assert.equal(typeof shape.drawCanvas, 'function');
      assert.equal(SHAPE_MAP[shape.id]?.id, shape.id);
    }

    const slugs = new Set(STORE_APPLETS.map((a) => a.slug));
    assert.equal(slugs.size, STORE_APPLETS.length);
    for (const applet of STORE_APPLETS) {
      assert.ok(applet.htmlContent.includes('<!doctype html>'));
    }
  });

  it('projects Web Mercator coordinates and computes Haversine distances accurately', () => {
    const ktm = { lat: 27.7172, lon: 85.324 };
    const tile = lonLatToTileFloat(ktm.lon, ktm.lat, 12);
    const back = tileToLonLat(tile.x, tile.y, 12);
    assert.ok(Math.abs(back.lat - ktm.lat) < 0.0001);
    assert.ok(Math.abs(back.lon - ktm.lon) < 0.0001);

    // Build open tile URLs safely & reject out-of-range Y
    assert.match(buildTileUrl('osm', 4, 17, 5), /^https:\/\/tile\.openstreetmap\.org\/4\/1\/5\.png$/);
    assert.match(
      buildTileUrl('satellite', 4, 17, 5),
      /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/4\/5\/1$/
    );
    assert.match(
      buildTileUrl('satellite-hybrid', 4, 17, 5),
      /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/4\/5\/1$/
    );
    assert.match(
      buildTileUrl('osm-hot', 4, 1, 5),
      /^https:\/\/[abc]\.tile\.openstreetmap\.fr\/hot\/4\/1\/5\.png$/
    );
    assert.match(
      buildLabelOverlayUrl('satellite-hybrid', 4, 1, 5),
      /^https:\/\/[abc]\.basemaps\.cartocdn\.com\/rastertiles\/voyager_only_labels\/4\/1\/5\.png$/
    );
    assert.equal(buildLabelOverlayUrl('osm', 4, 1, 5), '');
    assert.equal(buildTileUrl('osm', 2, 0, -1), '');
    assert.equal(buildTileUrl('osm', 2, 0, 4), '');

    // 3D camera clamping and transform strings
    assert.equal(clampPitch(-12), 0);
    assert.equal(clampPitch(99), 64);
    assert.equal(clampPitch(Number.NaN), 0);
    assert.equal(normalizeBearing(370), 10);
    assert.equal(normalizeBearing(-190), 170);
    assert.equal(normalizeBearing(Number.NaN), 0);
    assert.equal(buildMap3dTransform(false, 45, -15), 'none');
    assert.match(
      buildMap3dTransform(true, 45, -15),
      /^perspective\(1080px\) rotateX\(45deg\) rotateZ\(-15deg\) scale\([0-9.]+\)$/
    );

    // Deterministic 3D city extrusion markers
    const markersA = generateCityExtrusionMarkers(ktm.lat, ktm.lon);
    const markersB = generateCityExtrusionMarkers(ktm.lat, ktm.lon);
    assert.equal(markersA.length, 12);
    assert.deepEqual(markersA, markersB);
    assert.ok(markersA.every((m) => m.heightPx >= 18 && m.widthPx > 0 && m.depthPx > 0));

    const everest = { lat: 27.9881, lon: 86.925 };
    const dist = haversineKm(ktm, everest);
    assert.ok(dist > 150 && dist < 175);
    assert.equal(formatDistanceKm(0.45), '450 m');
  });

  it('registers Clock, Maps, and App Store cleanly and keeps TopBar free of duplicate launcher trigger', () => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    assert.ok(ids.has('clock'));
    assert.ok(ids.has('maps'));
    assert.ok(ids.has('appstore'));

    const topBarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/shell/TopBar.tsx'), 'utf8');
    assert.equal(topBarSrc.includes('onToggleLauncher'), false);
  });

  it('hardens spring physics against NaN/Infinity/dt spikes and computes smooth Dock wave transforms', () => {
    // Non-finite state/target/dt recover safely without propagating NaN
    const nanState = stepSpring({ value: Number.NaN, velocity: Number.POSITIVE_INFINITY }, 42, 'elastic', Number.NaN);
    assert.ok(Number.isFinite(nanState.value) && Number.isFinite(nanState.velocity));

    const badTarget = stepSpring({ value: 10, velocity: 2 }, Number.POSITIVE_INFINITY, 'snappy', 100);
    assert.ok(Number.isFinite(badTarget.value) && Number.isFinite(badTarget.velocity));

    // Extreme dt is clamped so elastic spring never explodes on background tab wake
    const spike = stepSpring({ value: 0, velocity: 0 }, 100, 'elastic', 60);
    assert.ok(Number.isFinite(spike.value) && spike.value > 0 && spike.value < 100);

    // Magnetic offset handles zero-dimension rects and NaN pointer coordinates
    assert.deepEqual(computeMagneticOffset(10, 10, { left: 0, top: 0, width: 0, height: 100 }, 4), { x: 0, y: 0 });
    assert.deepEqual(computeMagneticOffset(Number.NaN, 10, { left: 0, top: 0, width: 100, height: 100 }, 4), { x: 0, y: 0 });

    // Dock wave magnification: null/far -> neutral, center -> peak, monotonic falloff
    assert.deepEqual(computeDockWaveTransform(100, null), { scale: 1, liftY: 0 });
    assert.deepEqual(computeDockWaveTransform(300, 100, { radiusPx: 100 }), { scale: 1, liftY: 0 });
    const peak = computeDockWaveTransform(100, 100, { maxScale: 1.24, maxLiftPx: 7, radiusPx: 100 });
    const mid = computeDockWaveTransform(150, 100, { maxScale: 1.24, maxLiftPx: 7, radiusPx: 100 });
    assert.deepEqual(peak, { scale: 1.24, liftY: -7 });
    assert.ok(mid.scale > 1 && mid.scale < peak.scale);
    assert.ok(mid.liftY < 0 && mid.liftY > peak.liftY);

    // Every physics preset emits valid CSS custom properties
    for (const presetId of Object.keys(SPRING_PRESETS) as Array<keyof typeof SPRING_PRESETS>) {
      const vars = getPhysicsCssVars(presetId);
      assert.ok(vars['--nos-ease']?.startsWith('cubic-bezier('));
      assert.match(vars['--nos-spring-ms'] || '', /^\d+ms$/);
    }

    // Prevent double-translate off-screen popover bugs (Tailwind v4 standalone translate + keyframe transform)
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    const popoverBlock = cssSrc.match(/@keyframes\s+nos-popover-enter\s*\{[\s\S]*?\n\}/)?.[0] || '';
    assert.ok(popoverBlock.length > 0);
    assert.equal(popoverBlock.includes('-50%'), false);
    const launcherSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/shell/AppLauncher.tsx'), 'utf8');
    assert.equal(launcherSrc.includes('-translate-x-1/2'), false);
  });
});


