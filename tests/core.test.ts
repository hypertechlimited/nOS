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
  securityHeaders,
} from '../server/security.ts';
import {
  normalizeOpenMeteoForecast,
  normalizeOpenMeteoGeocode,
  normalizeWeatherUnit,
  sanitizeGeocodeQuery,
  validateCoordinates,
} from '../server/weather.ts';
import {
  computeSnapBounds,
  computeSnapDetachPosition,
  detectSnapZone,
} from '../src/lib/windowManager.ts';
import {
  THEME_GROUPS,
  THEME_IDS,
  THEME_MAP,
  THEME_META_COLORS,
  THEME_REGISTRY,
  getThemeMeta,
  getThemeToggleTarget,
  isLightTheme,
} from '../src/lib/themes.ts';
import {
  computeFlipDelta,
  computeGhostTransform,
  resolveLayoutMorphMs,
} from '../src/lib/windowMotion.ts';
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
  deleteUserEntry,
  emptyTrash,
  getStorageUsage,
  listTrash,
  moveToTrash,
  readUserFile,
  restoreFromTrash,
  saveUserSettings,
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

  it('detects all 7 snap zones accurately and computes aligned bounds & detach positions', () => {
    const wsW = 1200;
    const wsH = 720;

    // Halves and top maximize
    assert.equal(detectSnapZone(8, 360, wsW, wsH), 'left');
    assert.equal(detectSnapZone(1192, 360, wsW, wsH), 'right');
    assert.equal(detectSnapZone(600, 10, wsW, wsH), 'maximize');

    // Four quarters
    assert.equal(detectSnapZone(10, 20, wsW, wsH), 'top-left');
    assert.equal(detectSnapZone(1190, 20, wsW, wsH), 'top-right');
    assert.equal(detectSnapZone(10, 700, wsW, wsH), 'bottom-left');
    assert.equal(detectSnapZone(1190, 700, wsW, wsH), 'bottom-right');

    // Interior returns null; small workspace disables snap
    assert.equal(detectSnapZone(600, 360, wsW, wsH), null);
    assert.equal(detectSnapZone(5, 5, 360, 240), null);

    // Exact non-overlapping bounds for quarters and halves
    const tl = computeSnapBounds('top-left', wsW, wsH);
    const tr = computeSnapBounds('top-right', wsW, wsH);
    const bl = computeSnapBounds('bottom-left', wsW, wsH);
    const br = computeSnapBounds('bottom-right', wsW, wsH);
    assert.ok(tl.x + tl.width < tr.x);
    assert.ok(tl.y + tl.height < bl.y);
    assert.equal(bl.y, br.y);
    assert.deepEqual(computeSnapBounds('maximize', wsW, wsH), { x: 0, y: 0, width: wsW, height: wsH });

    // Proportional drag-out detach keeps pointer inside titlebar horizontally & vertically
    const detached = computeSnapDetachPosition(600, 12, 680, 440, wsW, wsH);
    assert.ok(detached.x <= 600 && detached.x + 680 >= 600);
    assert.ok(detached.y >= 0);

    // Session restore preserves valid quarter snap and sanitizes invalid snap values
    const restored = restoreSession(
      {
        version: 1,
        savedAt: Date.now(),
        focusedId: 'w1',
        windows: [
          { id: 'w1', appId: 'terminal', title: 'Terminal', x: 10, y: 10, width: 500, height: 320, zIndex: 10, minimized: false, maximized: false, snapped: 'top-right', openedAt: 1, lastFocusedAt: 2 },
          { id: 'w2', appId: 'files', title: 'Files', x: 20, y: 20, width: 500, height: 320, zIndex: 11, minimized: false, maximized: false, snapped: 'bogus', openedAt: 1, lastFocusedAt: 1 },
        ],
      },
      new Set(['terminal', 'files']),
      () => ({ defaultSize: { width: 500, height: 320 }, minSize: { width: 300, height: 220 } }),
      wsW,
      wsH,
      false
    );
    assert.equal(restored.windows[0]?.snapped, 'top-right');
    assert.equal(restored.windows[1]?.snapped, 'none');
  });

  it('validates Open-Meteo weather proxy inputs and normalizes forecast & geocode payloads', () => {
    assert.deepEqual(validateCoordinates('27.7172', '85.324'), { lat: 27.7172, lon: 85.324 });
    assert.equal(validateCoordinates('91', '0'), null);
    assert.equal(validateCoordinates('0', '-181'), null);
    assert.equal(validateCoordinates('NaN', '85'), null);
    assert.equal(validateCoordinates('', '85'), null);

    assert.equal(normalizeWeatherUnit('f'), 'f');
    assert.equal(normalizeWeatherUnit('F'), 'f');
    assert.equal(normalizeWeatherUnit('c'), 'c');
    assert.equal(normalizeWeatherUnit('kelvin'), 'c');

    assert.equal(sanitizeGeocodeQuery('a'), null);
    assert.equal(sanitizeGeocodeQuery('  Kathmandu\u0000  '), 'Kathmandu');
    assert.equal(sanitizeGeocodeQuery('x'.repeat(81)), null);

    const normalized = normalizeOpenMeteoForecast(
      {
        latitude: 27.71,
        longitude: 85.32,
        timezone: 'Asia/Kathmandu',
        current: {
          time: '2026-12-29T12:00',
          temperature_2m: 18.4,
          apparent_temperature: 17.8,
          relative_humidity_2m: 44,
          wind_speed_10m: 9.2,
          precipitation: 0,
          weather_code: 1,
          is_day: 1,
        },
        hourly: {
          time: ['2026-12-29T11:00', '2026-12-29T12:00', '2026-12-29T13:00'],
          temperature_2m: [17, 18.4, 19.1],
          precipitation_probability: [5, 10, 15],
          weather_code: [1, 1, 2],
          is_day: [1, 1, 1],
        },
        daily: {
          time: ['2026-12-29', '2026-12-30'],
          weather_code: [1, 61],
          temperature_2m_max: [21, 17],
          temperature_2m_min: [8, 9],
          precipitation_probability_max: [10, 75],
        },
      },
      'c',
      27.71,
      85.32,
      12345
    );
    assert.equal(normalized.current.temperature, 18.4);
    assert.equal(normalized.current.humidity, 44);
    assert.equal(normalized.hourly[0]?.time, '2026-12-29T12:00');
    assert.equal(normalized.daily.length, 2);
    assert.equal(normalized.windUnit, 'km/h');
    assert.equal(normalized.stale, false);

    const geo = normalizeOpenMeteoGeocode({
      results: [
        { name: 'Pokhara', admin1: 'Gandaki', country: 'Nepal', latitude: 28.2096, longitude: 83.9856, timezone: 'Asia/Kathmandu' },
        { name: 'Bad', latitude: 999, longitude: 0 },
      ],
    });
    assert.equal(geo.length, 1);
    assert.equal(geo[0]?.name, 'Pokhara');
  });

  it('allows same-origin camera, microphone, and geolocation for WebRTC calls & weather, and enforces PWA & UI tokens', () => {
    const headers: Record<string, string> = {};
    const middleware = securityHeaders(true);
    middleware({} as never, { setHeader: (k: string, v: string) => { headers[k] = v; } } as never, () => {});
    assert.equal(headers['Permissions-Policy'], 'camera=(self), microphone=(self), geolocation=(self)');

    const manifest = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.id, '/');
    const anyIcons = (manifest.icons as Array<{ purpose?: string }>).filter((i) => i.purpose === 'any');
    const maskableIcons = (manifest.icons as Array<{ purpose?: string }>).filter((i) => i.purpose === 'maskable');
    assert.ok(anyIcons.length >= 2);
    assert.equal(maskableIcons.length, 1);

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('name="mobile-web-app-capable"'));

    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    assert.ok(cssSrc.includes('--nos-window-alpha:'));
    assert.ok(cssSrc.includes('--nos-window-strong-alpha:'));
    assert.ok(cssSrc.includes('select.nos-input'));
    assert.ok(cssSrc.includes('appearance: none;'));
  });
});

import { clampBackdropBlur } from '../src/lib/windowManager.ts';
import { eventsToJsonl, filterKernelEvents } from '../src/services/eventBus.ts';
import { parseAuditLine, sanitizeAuditText } from '../server/audit.ts';
import {
  appendCommMessage,
  createDmChannelId,
  createRoom,
  sanitizeMessageText,
  sanitizeRoomName,
} from '../server/comm.ts';
import {
  generateRemoteCode,
  isValidRemoteInput,
  isValidWsOrigin,
  normalizeRemoteCode,
} from '../server/realtime.ts';

describe('nOS 2.9 Blur Controls, Kernel Event Log, Realtime Hub & Remote Access', () => {
  it('clamps and persists backdropBlurPx strictly within 0..40px', () => {
    assert.equal(clampBackdropBlur(undefined), undefined);
    assert.equal(clampBackdropBlur(Number.NaN), undefined);
    assert.equal(clampBackdropBlur(-5), 0);
    assert.equal(clampBackdropBlur(22.4), 22);
    assert.equal(clampBackdropBlur(99), 40);

    const migrated = migrateUserSettings({ backdropBlurPx: 28 });
    assert.equal(migrated.settings.backdropBlurPx, 28);
    const clamped = migrateUserSettings({ backdropBlurPx: 120 });
    assert.equal(clamped.settings.backdropBlurPx, 40);
  });

  it('filters kernel event logs and exports valid JSONL', () => {
    const sample = [
      { id: '1', ts: 1000, source: 'kernel' as const, level: 'info' as const, action: 'service.start', summary: 'Started vfsd' },
      { id: '2', ts: 2000, source: 'vfs' as const, level: 'warn' as const, action: 'vfs.delete', summary: 'Deleted note.md' },
      { id: '3', ts: 3000, source: 'ws' as const, level: 'error' as const, action: 'ws.error', summary: 'Socket closed' },
    ];
    assert.equal(filterKernelEvents(sample, { source: 'vfs' }).length, 1);
    assert.equal(filterKernelEvents(sample, { level: 'error' }).length, 1);
    assert.equal(filterKernelEvents(sample, { query: 'note.md' })[0]?.id, '2');

    const jsonl = eventsToJsonl(sample);
    const lines = jsonl.split('\n');
    assert.equal(lines.length, 3);
    assert.equal(JSON.parse(lines[1]).action, 'vfs.delete');
  });

  it('sanitizes audit text without control characters and parses JSONL safely', () => {
    assert.equal(sanitizeAuditText('ok\u0000\u001btext\n'), 'oktext');
    assert.equal(parseAuditLine('not-json'), null);
    const parsed = parseAuditLine(JSON.stringify({
      id: 'abc',
      ts: 1234,
      actorUserId: 'u1',
      actorUsername: 'alice',
      category: 'auth',
      level: 'info',
      action: 'auth.login',
      detail: 'Signed in',
    }));
    assert.equal(parsed?.actorUsername, 'alice');
    assert.equal(parsed?.action, 'auth.login');
  });

  it('validates Messenger channels, room names, sanitization, and idempotent message IDs', () => {
    assert.equal(createDmChannelId('b', 'a'), 'dm:a:b');
    assert.equal(createDmChannelId('a', 'b'), 'dm:a:b');
    assert.equal(sanitizeRoomName('  Dev Team!! '), 'dev-team');
    assert.equal(sanitizeRoomName('x'), null);
    assert.equal(sanitizeMessageText('   '), null);
    assert.equal(sanitizeMessageText('hello\u0000world'), 'helloworld');

    const room = createRoom(`unit-${Date.now().toString(36)}`);
    const id = `msg-${Date.now()}-abcdef`;
    const first = appendCommMessage({
      id,
      channelId: room.id,
      senderId: 'u-test',
      senderName: 'Test User',
      senderUsername: 'testuser',
      text: 'Hello realtime',
    });
    const second = appendCommMessage({
      id,
      channelId: room.id,
      senderId: 'u-test',
      senderName: 'Test User',
      senderUsername: 'testuser',
      text: 'Hello realtime',
    });
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal(first.message.id, second.message.id);
  });

  it('validates WebSocket Origin, remote invite codes, and bounded remote inputs', () => {
    assert.equal(isValidWsOrigin('https://example.com', 'example.com'), true);
    assert.equal(isValidWsOrigin('https://evil.com', 'example.com'), false);
    assert.equal(isValidWsOrigin('not-a-url', 'example.com'), false);

    const code = generateRemoteCode();
    assert.equal(code.length, 6);
    assert.equal(normalizeRemoteCode(` ${code.toLowerCase()} `), code);
    assert.equal(normalizeRemoteCode('ABC'), null);

    assert.deepEqual(isValidRemoteInput({ kind: 'move', x: 1.8, y: -0.5 }), {
      kind: 'move',
      x: 1,
      y: 0,
      windowId: undefined,
    });
    assert.deepEqual(isValidRemoteInput({ kind: 'focus', windowId: 'w-123' }), {
      kind: 'focus',
      windowId: 'w-123',
    });
    assert.equal(isValidRemoteInput({ kind: 'focus' }), null);
    assert.equal(isValidRemoteInput({ kind: 'shell', cmd: 'rm -rf' }), null);
  });

  it('registers kernellogs, messenger, and remote apps within compact default bounds', () => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    assert.ok(ids.has('kernellogs'));
    assert.ok(ids.has('messenger'));
    assert.ok(ids.has('remote'));
    for (const id of ['kernellogs', 'messenger', 'remote'] as const) {
      const app = APP_REGISTRY.find((a) => a.id === id)!;
      assert.ok(app.defaultSize.width <= 760);
      assert.ok(app.defaultSize.height <= 490);
    }
  });
});

import {
  buildAudioExportPath,
  buildBookmarksExportPath,
  buildSnapshotPath,
  buildSubtitleSavePath,
  buildVideoFilterCss,
  buildVideoTransformCss,
  computeAspectRatioLabel,
  computeContactSheetLayout,
  computeSampleTimestamps,
  DEFAULT_VIDEO_ADJUSTMENTS,
  encodePcmToMp3,
  floatToInt16Pcm,
  formatStampForFilename,
  hasActiveVideoAdjustments,
  normalizeAudioChannels,
  normalizeLoopRange,
  sanitizeMediaBasename,
  serializeBookmarksMarkdown,
  serializeCuesToSrt,
  serializeCuesToVtt,
  sliceChannelRange,
  stepFrameTime,
} from '../src/lib/videoExport.ts';

describe('nOS 3.0 Video Studio Media Exports & MP3 Encoding', () => {
  it('builds sanitized VFS output paths under home:/Music/, home:/Pictures/, home:/Documents/ and home:/Videos/', () => {
    assert.equal(sanitizeMediaBasename('home:/Videos/My Holiday Clip (4K)!!.mp4'), 'My-Holiday-Clip-4K');
    assert.equal(sanitizeMediaBasename('   .mp4'), 'video');
    assert.equal(formatStampForFilename(65), '01-05');
    assert.equal(formatStampForFilename(3723), '01-02-03');

    assert.equal(
      buildSnapshotPath('home:/Videos/Demo Reel.mp4', 12.8, 'png'),
      'home:/Pictures/Demo-Reel-00-12.png'
    );
    assert.equal(
      buildSnapshotPath('home:/Videos/Demo Reel.mp4', 90, 'png', 'sheet'),
      'home:/Pictures/Demo-Reel-sheet-01-30.png'
    );
    assert.equal(buildSnapshotPath('home:/Videos/clip.webm', 5, 'webp'), 'home:/Pictures/clip-00-05.webp');
    assert.equal(buildAudioExportPath('home:/Videos/Session Live.mp4'), 'home:/Music/Session-Live.mp3');
    assert.equal(
      buildAudioExportPath('home:/Videos/Session Live.mp4', { startSec: 10, endSec: 25 }),
      'home:/Music/Session-Live-00-10_to_00-25.mp3'
    );
    assert.equal(buildBookmarksExportPath('home:/Videos/clip.mp4', 'md'), 'home:/Documents/clip-bookmarks.md');
    assert.equal(buildSubtitleSavePath('home:/Videos/clip.mp4', 'vtt'), 'home:/Videos/clip.vtt');
  });

  it('clamps PCM Float32 samples to Int16, slices ranges, downmixes surround, and encodes valid MP3 bytes', async () => {
    const pcm = floatToInt16Pcm(new Float32Array([-2, -1, 0, 0.5, 1, 2, Number.NaN]));
    assert.equal(pcm[0], -32768);
    assert.equal(pcm[1], -32768);
    assert.equal(pcm[2], 0);
    assert.ok(pcm[3] > 16380 && pcm[3] < 16390);
    assert.equal(pcm[4], 32767);
    assert.equal(pcm[5], 32767);
    assert.equal(pcm[6], 0);

    const sampleRate = 44100;
    const tone = new Float32Array(sampleRate / 2); // 0.5s 440Hz sine
    for (let i = 0; i < tone.length; i += 1) {
      tone[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
    }

    const sliced = sliceChannelRange(tone, sampleRate, 0.1, 0.3);
    assert.ok(sliced.length >= 8800 && sliced.length <= 8850);

    const downmixed = normalizeAudioChannels([tone, tone, tone, tone]);
    assert.equal(downmixed.length, 2);
    assert.equal(downmixed[0].length, tone.length);

    const mp3 = await encodePcmToMp3([tone, tone], sampleRate, { bitrate: 128 });
    assert.ok(mp3.byteLength > 1000, `Expected real MP3 output, got ${mp3.byteLength} bytes`);
    // Valid MP3 starts with MPEG frame sync (0xFF 0xE0+) or ID3 tag
    const isFrameSync = mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
    const isId3 = mp3[0] === 0x49 && mp3[1] === 0x44 && mp3[2] === 0x33;
    assert.ok(isFrameSync || isId3, `Unexpected MP3 header bytes: ${mp3[0]}, ${mp3[1]}, ${mp3[2]}`);

    // Cancelled signal aborts cleanly
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(() => encodePcmToMp3([tone], sampleRate, { signal: abort.signal }), /cancelled/i);
  });

  it('builds live filter/transform CSS, frame steps, A–B ranges, aspect labels, and contact-sheet layouts', () => {
    assert.equal(hasActiveVideoAdjustments(DEFAULT_VIDEO_ADJUSTMENTS), false);
    assert.equal(buildVideoFilterCss(DEFAULT_VIDEO_ADJUSTMENTS), 'none');
    assert.equal(buildVideoTransformCss(DEFAULT_VIDEO_ADJUSTMENTS), 'none');

    const edited = { ...DEFAULT_VIDEO_ADJUSTMENTS, brightness: 1.2, grayscale: true, flipX: true, rotation: 90 as const };
    assert.equal(hasActiveVideoAdjustments(edited), true);
    assert.equal(buildVideoFilterCss(edited), 'brightness(1.20) grayscale(1)');
    assert.equal(buildVideoTransformCss(edited), 'rotate(90deg) scale(-1, 1)');

    assert.equal(stepFrameTime(0, 10, -1, 30), 0);
    assert.ok(Math.abs(stepFrameTime(1, 10, 1, 30) - 1.033) < 0.002);
    assert.equal(stepFrameTime(10, 10, 1, 30), 10);

    assert.equal(normalizeLoopRange(5, 5.1, 20), null); // too short
    assert.deepEqual(normalizeLoopRange(12, 4, 20), { startSec: 4, endSec: 12 }); // swaps A/B cleanly

    assert.equal(computeAspectRatioLabel(1920, 1080), '16:9');
    assert.equal(computeAspectRatioLabel(1080, 1920), '9:16');
    assert.equal(computeAspectRatioLabel(640, 480), '4:3');

    const stamps = computeSampleTimestamps(100, 9);
    assert.equal(stamps.length, 9);
    assert.ok(stamps[0] > 0 && stamps[stamps.length - 1] < 100);

    const layout = computeContactSheetLayout(9, 1280, 720);
    assert.equal(layout.cols, 3);
    assert.equal(layout.rows, 3);
    assert.ok(layout.totalW > layout.cellW * 3 && layout.totalH > layout.cellH * 3);
  });

  it('serializes bookmarks to Markdown and round-trips VTT/SRT subtitles with sync offset', () => {
    const cues = [
      { id: 'c1', startSec: 1, endSec: 3.5, text: 'Hello world' },
      { id: 'c2', startSec: 5, endSec: 7.25, text: 'Second cue' },
    ];
    const vtt = serializeCuesToVtt(cues, 0.5);
    const parsedVtt = parseSubtitleText(vtt);
    assert.equal(parsedVtt.length, 2);
    assert.ok(Math.abs(parsedVtt[0].startSec - 1.5) < 0.01);
    assert.equal(parsedVtt[1].text, 'Second cue');

    const srt = serializeCuesToSrt(cues, 0);
    const parsedSrt = parseSubtitleText(srt);
    assert.equal(parsedSrt.length, 2);
    assert.equal(parsedSrt[0].text, 'Hello world');

    const md = serializeBookmarksMarkdown('demo.mp4', 'home:/Videos/demo.mp4', [
      { timeSec: 12, label: 'Intro | Scene 1' },
    ]);
    assert.ok(md.includes('# Video Bookmarks — demo.mp4'));
    assert.ok(md.includes('Intro \\| Scene 1'));
    assert.ok(md.includes('0:12'));
  });
});

import {
  staticVfsDelete,
  staticVfsList,
  staticVfsReadBuffer,
  staticVfsSearch,
  staticVfsUsage,
  staticVfsWriteBuffer,
} from '../src/lib/staticVfsDb.ts';
import { nowPlayingService } from '../src/services/nowPlayingService.ts';
import { findActiveLyricIndex, formatLrcTimestamp, parseLrcText, serializeLrc } from '../src/lib/lrcParser.ts';
import { encodeAnimatedGif, lzwEncodeGif, quantizeRgbaToIndices } from '../src/lib/gifEncoder.ts';
import {
  buildEditedImagePath,
  buildImageFilterCss,
  clampCropRect,
  computeCropPresetRect,
  cropRectToPixels,
  DEFAULT_IMAGE_EDIT,
  hasActiveImageEdits,
  imageFormatToMime,
} from '../src/lib/imageEdit.ts';

describe('nOS 3.1 Static Binary VFS, Now Playing, LRC, GIF & Image Edit Helpers', () => {
  it('stores and retrieves exact binary buffers via staticVfsDb offline fallback', async () => {
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]);
    const pathKey = 'home:/Pictures/offline-test.png';
    await staticVfsWriteBuffer(pathKey, fakePng.buffer.slice(0), 'image/png');

    const back = await staticVfsReadBuffer(pathKey);
    assert.ok(back);
    assert.deepEqual(Array.from(new Uint8Array(back)), Array.from(fakePng));

    const listing = await staticVfsList('home:/Pictures');
    assert.ok(listing.some((e) => e.path === pathKey && e.size === fakePng.byteLength));

    const hits = await staticVfsSearch('home:/', 'offline-test');
    assert.equal(hits.length, 1);

    const usage = await staticVfsUsage();
    assert.ok(usage.totalBytes >= fakePng.byteLength);

    await staticVfsDelete(pathKey);
    assert.equal(await staticVfsReadBuffer(pathKey), null);
  });

  it('publishes Now Playing state, protects active foreground player from idle overwrite, and routes controls', () => {
    let musicToggles = 0;
    let videoToggles = 0;
    let lastSeek = -1;

    nowPlayingService.clear('music');
    nowPlayingService.clear('video');
    assert.equal(nowPlayingService.getSnapshot().active, false);

    nowPlayingService.publish(
      'music',
      { title: 'Lo-Fi Loop', path: 'home:/Music/lofi.mp3', playing: true, currentTime: 12, duration: 120 },
      { togglePlay: () => { musicToggles += 1; }, seek: (s) => { lastSeek = s; } }
    );
    assert.equal(nowPlayingService.getSnapshot().source, 'music');
    assert.equal(nowPlayingService.getSnapshot().title, 'Lo-Fi Loop');

    // Idle video player must NOT steal active playing music widget
    nowPlayingService.publish(
      'video',
      { title: 'Idle Clip', path: 'home:/Videos/idle.mp4', playing: false, currentTime: 0, duration: 60 },
      { togglePlay: () => { videoToggles += 1; } }
    );
    assert.equal(nowPlayingService.getSnapshot().source, 'music');

    nowPlayingService.togglePlay();
    nowPlayingService.seek(45);
    assert.equal(musicToggles, 1);
    assert.equal(videoToggles, 0);
    assert.equal(lastSeek, 45);

    // Actively playing video DOES take over
    nowPlayingService.publish(
      'video',
      { title: 'Reel', path: 'home:/Videos/reel.mp4', playing: true, currentTime: 3, duration: 30 },
      { togglePlay: () => { videoToggles += 1; } }
    );
    assert.equal(nowPlayingService.getSnapshot().source, 'video');
    nowPlayingService.togglePlay();
    assert.equal(videoToggles, 1);

    nowPlayingService.clear('music'); // wrong owner does not clear video
    assert.equal(nowPlayingService.getSnapshot().source, 'video');
    nowPlayingService.clear('video');
    assert.equal(nowPlayingService.getSnapshot().active, false);
  });

  it('parses synced .lrc lyrics with metadata, multi-timestamps, offset, and serializes back cleanly', () => {
    const sample = `[ti:Horizon]
[ar:nOS Synth]
[offset:500]
[00:01.00]First line
[00:04.50][00:12.00]Repeated chorus
[00:08.25]Bridge verse
`;
    const parsed = parseLrcText(sample);
    assert.equal(parsed.title, 'Horizon');
    assert.equal(parsed.artist, 'nOS Synth');
    assert.equal(parsed.offsetSec, 0.5);
    assert.equal(parsed.lines.length, 4);
    assert.equal(parsed.lines[0].text, 'First line');
    assert.equal(parsed.lines[1].timeSec, 4.5);
    assert.equal(parsed.lines[3].timeSec, 12);

    assert.equal(findActiveLyricIndex(parsed.lines, 0, 0), -1);
    assert.equal(findActiveLyricIndex(parsed.lines, 4.2, 0.5), 1); // 4.7 >= 4.5
    assert.equal(formatLrcTimestamp(65.42), '[01:05.42]');

    const serialized = serializeLrc(parsed);
    const reparsed = parseLrcText(serialized);
    assert.equal(reparsed.title, 'Horizon');
    assert.equal(reparsed.lines.length, 4);
  });

  it('encodes valid animated GIF89a bytes with quantization, LZW compression, and trailer', () => {
    const w = 4;
    const h = 4;
    const frameA = new Uint8ClampedArray(w * h * 4);
    const frameB = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      frameA[i * 4] = 255;
      frameA[i * 4 + 3] = 255;
      frameB[i * 4 + 2] = 255;
      frameB[i * 4 + 3] = 255;
    }

    const indices = quantizeRgbaToIndices(frameA, w, h);
    assert.equal(indices.length, w * h);
    const lzw = lzwEncodeGif(indices, 8);
    assert.ok(lzw.length > 0);

    const gif = encodeAnimatedGif(
      [
        { rgba: frameA, width: w, height: h, delayMs: 120 },
        { rgba: frameB, width: w, height: h, delayMs: 120 },
      ],
      w,
      h
    );
    const header = String.fromCharCode(...gif.slice(0, 6));
    assert.equal(header, 'GIF89a');
    assert.equal(gif[gif.length - 1], 0x3b);
    assert.ok(gif.length > 800);
  });

  it('computes Preview image filters, crop presets, clamps, pixel rects, and output paths', () => {
    assert.equal(hasActiveImageEdits(DEFAULT_IMAGE_EDIT), false);
    assert.equal(buildImageFilterCss(DEFAULT_IMAGE_EDIT), 'none');

    const edited = { ...DEFAULT_IMAGE_EDIT, brightness: 1.25, contrast: 0.9, sepia: true, invert: true };
    assert.equal(hasActiveImageEdits(edited), true);
    assert.equal(buildImageFilterCss(edited), 'brightness(1.25) contrast(0.90) sepia(0.85) invert(1)');

    const sq = computeCropPresetRect('1:1', 1600, 900);
    assert.ok(Math.abs(sq.w * 1600 - sq.h * 900) < 4);

    const clamped = clampCropRect({ x: 0.9, y: -0.2, w: 0.5, h: 0.01 });
    assert.equal(clamped.y, 0);
    assert.equal(clamped.h, 0.05);
    assert.ok(Math.abs(clamped.x + clamped.w - 1) < 1e-6);

    const px = cropRectToPixels({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 800, 600);
    assert.deepEqual(px, { sx: 200, sy: 150, sw: 400, sh: 300 });

    assert.match(buildEditedImagePath('home:/Pictures/shot.png', 'webp'), /^home:\/Pictures\/shot-edited-[a-z0-9]+\.webp$/);
    assert.equal(imageFormatToMime('png'), 'image/png');
    assert.equal(imageFormatToMime('jpg'), 'image/jpeg');
    assert.equal(imageFormatToMime('webp'), 'image/webp');
  });
});

import { spawnSync } from 'node:child_process';
import { NOS_VERSION } from '../src/lib/staticMode.ts';

describe('Phase 0 Distro Hygiene & Production Safety Guards', () => {
  it('fails closed in production when SESSION_SECRET is a placeholder or too short', () => {
    const weakValues = ['change-me-in-production', 'too-short-secret'];
    for (const val of weakValues) {
      const res = spawnSync(
        process.execPath,
        ['--import', 'tsx', '-e', "import('./server/security.ts')"],
        {
          cwd: process.cwd(),
          env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: val },
          encoding: 'utf8',
        }
      );
      assert.notEqual(res.status, 0, `expected non-zero exit for weak SESSION_SECRET=${val}`);
      assert.match(`${res.stderr}${res.stdout}`, /Insecure SESSION_SECRET/);
    }
  });

  it('keeps package.json as single version source and removes weak compose/lockfile drift', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    assert.equal(NOS_VERSION, pkg.version);

    const compose = fs.readFileSync(path.resolve(process.cwd(), 'docker-compose.yml'), 'utf8');
    assert.equal(compose.includes('change-me-in-production'), false);

    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'bun.lock')), false);
  });
});

import { AgentConsentBroker, isScopeSatisfied } from '../src/services/agentBroker.ts';
import { createDataBackupManifest, verifyBackupManifest } from '../server/storage.ts';
import { CORE_APP_IDS } from '../src/lib/apps.ts';
import { detectHalTarget } from '../src/services/hal.ts';

describe('Phases 1-4 Distro Contracts & Agent Safety', () => {
  it('enforces AgentConsentBroker consent, scope hierarchy, auto-pause, resume, and kill-switch', async () => {
    assert.equal(isScopeSatisfied('control', 'write'), true);
    assert.equal(isScopeSatisfied('read', 'write'), false);

    const broker = new AgentConsentBroker();
    assert.equal(broker.canExecute('read'), false);

    // Secure default: Read-Only Safe Mode blocks write/control requests without prompting
    const blockedByDefault = await broker.requestAccess({
      actor: 'Test MCP Agent',
      source: 'mcp',
      scope: 'control',
      toolName: 'vfs.write',
      summary: 'Write audit marker while safe mode is on',
      ttlSeconds: 60,
    });
    assert.equal(blockedByDefault, false);
    assert.equal(broker.getState().status, 'idle');

    // Once user disables Read-Only Safe Mode, consent overlay & session lifecycle apply
    broker.setPolicy({ readOnlySafeMode: false });
    const reqPromise = broker.requestAccess({
      actor: 'Test MCP Agent',
      source: 'mcp',
      scope: 'control',
      toolName: 'vfs.write',
      summary: 'Write audit marker',
      ttlSeconds: 60,
    });
    assert.equal(broker.getState().status, 'requesting');
    assert.equal(broker.approveRequest(), true);
    assert.equal(await reqPromise, true);
    assert.equal(broker.canExecute('write'), true);

    assert.equal(broker.pauseSession('User moved pointer'), true);
    assert.equal(broker.getState().status, 'paused');
    assert.equal(broker.canExecute('read'), false);

    assert.equal(broker.resumeSession(), true);
    assert.equal(broker.canExecute('control'), true);

    broker.stopSession('TopBar Stop clicked');
    assert.equal(broker.getState().status, 'idle');
    assert.equal(broker.canExecute('read'), false);
    assert.ok(broker.getState().history.length >= 4);
  });

  it('creates and verifies SHA-256 storage backup manifests and detects tampering', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nos-backup-test-'));
    try {
      const srcDir = path.join(tmp, 'data');
      const outDir = path.join(tmp, 'backup');
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'users.json'), '{"users":[]}', 'utf8');
      fs.writeFileSync(path.join(srcDir, '.session-secret'), 'should-not-be-copied', 'utf8');

      const manifest = createDataBackupManifest(srcDir, outDir);
      assert.equal(manifest.files.length, 1);
      assert.equal(manifest.files[0]?.relPath, 'users.json');

      const ok = verifyBackupManifest(outDir);
      assert.equal(ok.ok, true);
      assert.equal(ok.checked, 1);

      fs.writeFileSync(path.join(outDir, 'users.json'), '{"tampered":true}', 'utf8');
      const bad = verifyBackupManifest(outDir);
      assert.equal(bad.ok, false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('exposes HAL target detection, Core 11 curation, and Phase 2-4 packaging files', () => {
    assert.equal(detectHalTarget(), 'browser-host');
    assert.equal(CORE_APP_IDS.length, 11);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packaging/tauri/Cargo.toml')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packaging/linux-session/nos-session.desktop')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packaging/distro/build-iso.sh')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packaging/distro/smoke-test-qemu.sh')), true);
  });
});

describe('Theme Registry & FLIP Snap Motion', () => {
  it('defines all 9 themes with valid hex colors, polarity pairs, and meta colors', () => {
    const expected = [
      'liquid',
      'atelier',
      'parchment',
      'aurora',
      'graphite',
      'midnight',
      'ocean',
      'sunset',
      'paper',
    ];
    assert.deepEqual([...THEME_IDS].sort(), [...expected].sort());
    assert.equal(THEME_REGISTRY.length, expected.length);
    assert.equal(THEME_GROUPS.length, 3);

    const hexRe = /^#[0-9a-f]{6}$/i;
    for (const meta of THEME_REGISTRY) {
      assert.equal(THEME_MAP[meta.id], meta);
      assert.match(meta.bgHex, hexRe);
      assert.match(meta.surfaceHex, hexRe);
      assert.match(meta.primaryHex, hexRe);
      assert.match(meta.accentHex, hexRe);
      assert.match(meta.textHex, hexRe);
      assert.equal(THEME_META_COLORS[meta.id], meta.bgHex);

      const pair = THEME_MAP[meta.pairId];
      assert.ok(pair, `pairId ${meta.pairId} should exist for ${meta.id}`);
      assert.notEqual(pair.isLight, meta.isLight, `${meta.id} pairId should flip light/dark polarity`);
      assert.equal(getThemeToggleTarget(meta.id), meta.pairId);
    }

    assert.equal(isLightTheme('parchment'), true);
    assert.equal(isLightTheme('paper'), true);
    assert.equal(isLightTheme('atelier'), false);
    assert.equal(isLightTheme('liquid'), false);
    assert.equal(getThemeToggleTarget('atelier'), 'parchment');
    assert.equal(getThemeToggleTarget('parchment'), 'atelier');
    assert.equal(getThemeMeta('nonexistent').id, 'liquid');
  });

  it('computes FLIP transform deltas accurately and ignores negligible or invalid bounds', () => {
    const delta = computeFlipDelta(
      { x: 100, y: 80, width: 640, height: 480 },
      { x: 0, y: 0, width: 320, height: 960 }
    );
    assert.ok(delta);
    assert.equal(delta.dx, 100);
    assert.equal(delta.dy, 80);
    assert.equal(delta.sx, 2);
    assert.equal(delta.sy, 0.5);
    assert.equal(delta.transform, 'translate3d(100px, 80px, 0) scale(2, 0.5)');

    assert.equal(
      computeFlipDelta({ x: 10, y: 10, width: 500, height: 400 }, { x: 10.4, y: 10.2, width: 501, height: 400 }),
      null
    );
    assert.equal(computeFlipDelta(null, { x: 0, y: 0, width: 400, height: 300 }), null);
    assert.equal(
      computeFlipDelta({ x: 0, y: 0, width: 0, height: 300 }, { x: 0, y: 0, width: 400, height: 300 }),
      null
    );
    assert.equal(
      computeFlipDelta({ x: Number.NaN, y: 0, width: 400, height: 300 }, { x: 0, y: 0, width: 400, height: 300 }),
      null
    );
  });

  it('computes snap ghost transforms and caps layout morph durations', () => {
    const ghost = computeGhostTransform({ x: 720.4, y: 40.2, width: 719.6, height: 800.1 }, 1440, 900);
    assert.equal(ghost.transform, 'translate3d(720px, 40px, 0)');
    assert.equal(ghost.width, 720);
    assert.equal(ghost.height, 800);

    assert.equal(resolveLayoutMorphMs(240, true), 0);
    assert.equal(resolveLayoutMorphMs(Number.NaN, false), 0);
    assert.equal(resolveLayoutMorphMs(100, false), 180);
    assert.equal(resolveLayoutMorphMs(240, false), 276);
    assert.equal(resolveLayoutMorphMs(500, false), 340);
  });
});

import {
  isPrivateOrReservedIp,
  sanitizeProxyHeaders,
  sanitizeProxyMethod,
  validateExternalUrl,
} from '../server/net.ts';
import {
  assertSafeClientHttpUrl,
  normalizeLocationReading,
} from '../src/services/hal.ts';
import {
  generateNosSdkClientScript,
  handleNosSdkRequest,
  resetNosSdkGate,
} from '../src/services/nosSdk.ts';

describe('Kore Native Modules: kore.net & kore.location', () => {
  it('blocks private, loopback, metadata, and non-HTTP URLs in server/net.ts and hal.ts', () => {
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.24.1.5'), true);
    assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
    assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('::1'), true);
    assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('fc00::1'), true);
    assert.equal(isPrivateOrReservedIp('fe80::1'), true);
    assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
    assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);

    assert.equal(validateExternalUrl('https://api.open-meteo.com/v1/forecast').hostname, 'api.open-meteo.com');
    assert.throws(() => validateExternalUrl('http://localhost:3000/api/auth/status'));
    assert.throws(() => validateExternalUrl('http://169.254.169.254/latest/meta-data'));
    assert.throws(() => validateExternalUrl('https://user:pass@example.com/'));
    assert.throws(() => validateExternalUrl('file:///etc/passwd'));

    assert.equal(assertSafeClientHttpUrl('https://example.com/data.json').hostname, 'example.com');
    assert.throws(() => assertSafeClientHttpUrl('http://192.168.0.1/admin'));
    assert.throws(() => assertSafeClientHttpUrl('javascript:alert(1)'));

    assert.equal(sanitizeProxyMethod('post'), 'POST');
    assert.throws(() => sanitizeProxyMethod('TRACE'));

    const cleanHeaders = sanitizeProxyHeaders({
      Accept: 'application/json',
      Cookie: 'nos_session=secret',
      Authorization: 'Bearer secret',
      'X-Forwarded-For': '127.0.0.1',
      'X-Custom': 'ok',
    });
    assert.deepEqual(cleanHeaders, { Accept: 'application/json', 'X-Custom': 'ok' });
  });

  it('normalizes exact vs coarse location readings cleanly for privacy', () => {
    const raw = {
      latitude: 27.717245,
      longitude: 85.323961,
      accuracyMeters: 18,
      altitudeMeters: 1350,
      headingDeg: 90,
      speedMps: 1.5,
      timestamp: 1700000000000,
      source: 'browser-geolocation' as const,
    };

    const exact = normalizeLocationReading(raw, 'exact');
    assert.equal(exact.precision, 'exact');
    assert.equal(exact.latitude, 27.717245);
    assert.equal(exact.altitudeMeters, 1350);

    const coarse = normalizeLocationReading(raw, 'coarse');
    assert.equal(coarse.precision, 'coarse');
    assert.equal(coarse.latitude, 27.72);
    assert.equal(coarse.longitude, 85.32);
    assert.equal(coarse.accuracyMeters, 1100);
    assert.equal(coarse.altitudeMeters, null);
    assert.equal(coarse.headingDeg, null);
    assert.equal(coarse.speedMps, null);
  });

  it('gates kore.net and kore.location behind kernel capabilities in nosSdk', async () => {
    const clientJs = generateNosSdkClientScript('kore-test');
    assert.ok(clientJs.includes('kore:'));
    assert.ok(clientJs.includes('kore.net.fetch'));
    assert.ok(clientJs.includes('kore.location.current'));

    const deniedNet = await handleNosSdkRequest(
      { __nosSdk: true, id: '1', method: 'kore.net.status' },
      {
        appId: 'sandbox-unprivileged',
        title: 'Test',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: ['storage'],
      }
    );
    assert.equal(deniedNet.ok, false);
    assert.match(deniedNet.error || '', /missing "network" capability/);

    const deniedLoc = await handleNosSdkRequest(
      { __nosSdk: true, id: '2', method: 'kore.location.current' },
      {
        appId: 'sandbox-unprivileged',
        title: 'Test',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: ['network'],
      }
    );
    assert.equal(deniedLoc.ok, false);
    assert.match(deniedLoc.error || '', /missing "location" capability/);

    const allowedNetStatus = await handleNosSdkRequest(
      { __nosSdk: true, id: '3', method: 'kore.net.status' },
      {
        appId: 'sandbox-net-app',
        title: 'Net App',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: ['network'],
      }
    );
    assert.equal(allowedNetStatus.ok, true);
    assert.equal(typeof (allowedNetStatus.result as { online: boolean }).online, 'boolean');
  });
});

import {
  computeAppletRatingMap,
  filterAndSortAppletsByRating,
  isValidStoreReview,
} from '../src/lib/storeCatalog.ts';

describe('App Store Reviews & Rating Filter Helpers', () => {
  it('validates reviews, aggregates averages accurately, and filters/sorts applets deterministically', () => {
    assert.equal(
      isValidStoreReview({
        id: 'r1',
        appletId: 'applet-kanban',
        author: 'alice',
        rating: 5,
        comment: 'Fast and clean',
        updatedAt: '2027-01-01T00:00:00.000Z',
      }),
      true
    );
    assert.equal(
      isValidStoreReview({
        id: 'bad',
        appletId: 'applet-kanban',
        author: 'alice',
        rating: 6,
        updatedAt: '2027-01-01T00:00:00.000Z',
      }),
      false
    );

    const reviews = [
      { id: '1', appletId: 'applet-kanban', author: 'a', rating: 5, comment: 'Great board', updatedAt: '2027-01-01T00:00:00.000Z' },
      { id: '2', appletId: 'applet-kanban', author: 'b', rating: 4, updatedAt: '2027-01-01T00:01:00.000Z' },
      { id: '3', appletId: 'applet-pomodoro', author: 'a', rating: 3, comment: 'Useful timer', updatedAt: '2027-01-01T00:02:00.000Z' },
    ];
    const map = computeAppletRatingMap(reviews);
    assert.equal(map['applet-kanban']?.average, 4.5);
    assert.equal(map['applet-kanban']?.count, 2);
    assert.equal(map['applet-kanban']?.latestComment, 'Great board');
    assert.equal(map['applet-pomodoro']?.average, 3);

    const subset = STORE_APPLETS.slice(0, 3); // kanban, pomodoro, scratchpad (unrated)
    const desc = filterAndSortAppletsByRating(subset, map, 'rating-desc');
    assert.deepEqual(desc.map((a) => a.id), ['applet-kanban', 'applet-pomodoro', 'applet-scratchpad']);

    const asc = filterAndSortAppletsByRating(subset, map, 'rating-asc');
    assert.deepEqual(asc.map((a) => a.id), ['applet-pomodoro', 'applet-kanban', 'applet-scratchpad']);

    const fourPlus = filterAndSortAppletsByRating(subset, map, 'min-4');
    assert.deepEqual(fourPlus.map((a) => a.id), ['applet-kanban']);

    const unrated = filterAndSortAppletsByRating(subset, map, 'unrated');
    assert.deepEqual(unrated.map((a) => a.id), ['applet-scratchpad']);

    const mostReviewed = filterAndSortAppletsByRating(subset, map, 'most-reviewed');
    assert.deepEqual(mostReviewed.map((a) => a.id), ['applet-kanban', 'applet-pomodoro', 'applet-scratchpad']);
  });
});

import {
  NOS_RPC_METHODS,
  createWebFallbackDriver,
  generateNosSdkTypesDts,
  normalizeIncomingBridgeMessage,
} from '../src/sdk/index.ts';
import * as nosSdkPackage from '../packages/nos-sdk/src/index.ts';
import * as nosSdkPackageDrivers from '../packages/nos-sdk/src/drivers.ts';
import * as nosSdkDriversSource from '../src/sdk/drivers.ts';
import {
  analyzeImportedBundle,
  buildZipArchive,
  parseZipArchive,
  stripCommonRootPrefix,
} from '../src/lib/bundleImporter.ts';
import { buildNosPkgEnvelope, validatePwaManifest } from '../src/lib/pwaManifestValidator.ts';
import {
  deleteUserAppBundle,
  evaluateEmbeddabilityHeaders,
  readUserAppBundleAsset,
  writeUserAppBundle,
} from '../server/pwaHost.ts';

describe('Universal Dev SDK v2.1, nospkg/v2 Bundles & CLI', () => {
  it('unifies JSON-RPC 2.0, legacy __nosSdk, and nos-plugin-rpc envelopes and enforces nonce + consent', async () => {
    assert.ok(NOS_RPC_METHODS.length >= 18);
    assert.ok(generateNosSdkTypesDts().includes('export interface NosClient'));

    // @nos/sdk package is a pure re-export of src/sdk (single source of truth):
    // every subpath in package.json must resolve to a re-export stub, and the
    // package entrypoint must expose the identical runtime values.
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'packages/nos-sdk/package.json'), 'utf8'),
    ) as { exports: Record<string, string> };
    assert.equal(pkg.exports['.'], './src/index.ts');
    assert.equal(pkg.exports['./protocol'], './src/protocol.ts');
    assert.equal(pkg.exports['./compat'], './src/compat.ts');
    assert.equal(pkg.exports['./drivers'], './src/drivers.ts');
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      const stub = fs.readFileSync(path.resolve(process.cwd(), 'packages/nos-sdk', target), 'utf8');
      assert.ok(stub.includes("from '../../../src/sdk/"), `${subpath} must re-export src/sdk`);
    }
    assert.equal(nosSdkPackage.createNosClient, nosSdkDriversSource.createNosClient);
    assert.equal(nosSdkPackageDrivers.createWebFallbackDriver, nosSdkDriversSource.createWebFallbackDriver);
    assert.equal(nosSdkPackage.generateNosCompatScript, (await import('../src/sdk/compat.ts')).generateNosCompatScript);

    const legacyPlugin = normalizeIncomingBridgeMessage({
      type: 'nos-plugin-rpc',
      id: 7,
      method: 'vfs.opfs.read',
      params: { path: 'opfs:/note.txt' },
    });
    assert.equal(legacyPlugin?.envelope, 'legacy-plugin');
    assert.equal(legacyPlugin?.method, 'fs.readText');

    const jsonRpc = normalizeIncomingBridgeMessage({
      jsonrpc: '2.0',
      id: 'r1',
      method: 'sdk.handshake',
      params: {},
      nonce: 'abc',
    });
    assert.equal(jsonRpc?.envelope, 'jsonrpc');
    assert.equal(jsonRpc?.nonce, 'abc');

    // Nonce mismatch is rejected
    const badNonce = await handleNosSdkRequest(
      { jsonrpc: '2.0', id: 'n1', method: 'theme.get', nonce: 'wrong' },
      { appId: 'nonce-app', title: 'Nonce', theme: 'liquid', scheme: 'dark', capabilities: [], expectedNonce: 'expected' }
    );
    assert.equal(badNonce.ok, false);
    assert.match(badNonce.error || '', /nonce/i);

    // Interactive consent allows a one-time call without mutating global cap grant
    let prompted = 0;
    const consented = await handleNosSdkRequest(
      { jsonrpc: '2.0', id: 'c1', method: 'kore.net.status' },
      {
        appId: 'consent-once-app',
        title: 'Consent App',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: [],
        onRequestConsent: async () => {
          prompted += 1;
          return 'once';
        },
      }
    );
    assert.equal(prompted, 1);
    assert.equal(consented.ok, true);

    // H1: SandboxRpcGate is wired into the live dispatcher — oversized
    // payloads and flooding apps are rejected before capability/dispatch.
    resetNosSdkGate('gate-payload-app');
    const oversized = await handleNosSdkRequest(
      { jsonrpc: '2.0', id: 'g1', method: 'theme.get', params: { blob: 'x'.repeat(4096) } },
      {
        appId: 'gate-payload-app',
        title: 'Gate Payload',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: [],
        gateMaxPayloadBytes: 256,
      }
    );
    assert.equal(oversized.ok, false);
    assert.match(oversized.error || '', /exceeds cap/i);

    resetNosSdkGate('gate-flood-app');
    const floodCtx = {
      appId: 'gate-flood-app',
      title: 'Gate Flood',
      theme: 'liquid',
      scheme: 'dark' as const,
      capabilities: [] as never[],
      gateMaxRequestsPerMinute: 2,
    };
    const flood1 = await handleNosSdkRequest({ jsonrpc: '2.0', id: 'f1', method: 'theme.get' }, floodCtx);
    const flood2 = await handleNosSdkRequest({ jsonrpc: '2.0', id: 'f2', method: 'theme.get' }, floodCtx);
    const flood3 = await handleNosSdkRequest({ jsonrpc: '2.0', id: 'f3', method: 'theme.get' }, floodCtx);
    assert.equal(flood1.ok, true);
    assert.equal(flood2.ok, true);
    assert.equal(flood3.ok, false);
    assert.match(flood3.error || '', /per minute/i);
    resetNosSdkGate('gate-flood-app');

    // Origin allowlist: disallowed frame origin is denied at the gate.
    resetNosSdkGate('gate-origin-app');
    const badOrigin = await handleNosSdkRequest(
      { jsonrpc: '2.0', id: 'o1', method: 'theme.get' },
      {
        appId: 'gate-origin-app',
        title: 'Gate Origin',
        theme: 'liquid',
        scheme: 'dark',
        capabilities: [],
        gateAllowedOrigins: ['https://trusted.example'],
        origin: 'https://evil.example',
      }
    );
    assert.equal(badOrigin.ok, false);
    assert.match(badOrigin.error || '', /not allowed/i);
    resetNosSdkGate('gate-origin-app');

    // Web fallback driver operates cleanly without nOS host shell
    const webDriver = createWebFallbackDriver('unit-web');
    assert.equal(webDriver.kind, 'web');
    const hs = await webDriver.call<{ runtime: string }>('sdk.handshake');
    assert.equal(hs.runtime, 'web');
    const theme = await webDriver.call<{ scheme: string }>('theme.get');
    assert.ok(theme.scheme === 'light' || theme.scheme === 'dark');
    webDriver.dispose?.();
  });

  it('roundtrips pure-TS ZIP archives, strips wrapper folders, and emits nospkg/v2 with file_handlers', async () => {
    assert.deepEqual(stripCommonRootPrefix(['dist/index.html', 'dist/assets/app.js']), ['index.html', 'assets/app.js']);

    const enc = new TextEncoder();
    const zipBytes = buildZipArchive([
      { path: 'dist/index.html', data: enc.encode('<!doctype html><html><head></head><body>Hi</body></html>') },
      { path: 'dist/assets/app.js', data: enc.encode('console.log("ok")') },
      {
        path: 'dist/manifest.webmanifest',
        data: enc.encode(
          JSON.stringify({
            name: 'Demo Vite App',
            short_name: 'Demo',
            file_handlers: [{ action: './open', accept: { 'text/plain': ['.txt', '.md'] } }],
          })
        ),
      },
    ]);
    const parsed = await parseZipArchive(zipBytes);
    assert.equal(parsed.length, 3);
    assert.ok(parsed.some((f) => f.path === 'index.html'));
    assert.ok(parsed.some((f) => f.path === 'assets/app.js'));

    const summary = await analyzeImportedBundle(parsed, 'Fallback');
    assert.equal(summary.name, 'Demo Vite App');
    assert.equal(summary.frameworkHint, 'Vite / React / TS Bundle');
    assert.ok(summary.integrityHash.length >= 8);

    const mfVal = validatePwaManifest(summary.manifestJson || '{}');
    assert.equal(mfVal.normalized.file_handlers.length, 1);

    const env = buildNosPkgEnvelope({
      id: summary.id,
      name: summary.name,
      mode: 'bundle',
      entryPoint: 'index.html',
      integrityHash: summary.integrityHash,
      capabilities: ['storage'],
      manifestJson: summary.manifestJson,
    });
    assert.equal(env.format, 'nospkg/v2');
  });

  it('analyzes a DevStudio multi-file project as an installable bundle', async () => {
    const enc = new TextEncoder();
    // Shape produced by DevStudio projectFiles -> installBundleFiles:
    // root index.html entry, sibling assets, and nos.app.json metadata.
    const projectFiles = [
      {
        path: 'index.html',
        data: enc.encode('<!doctype html><html><head><title>Studio Notes</title></head><body><div id="root"></div></body></html>'),
        mime: 'text/html',
        size: 0,
      },
      {
        path: 'assets/app.js',
        data: enc.encode('window.__nos?.storage.set("ready", true);'),
        mime: 'application/javascript',
        size: 0,
      },
      {
        path: 'nos.app.json',
        data: enc.encode(
          JSON.stringify({
            name: 'Studio Notes',
            shortName: 'StudioNotes',
            description: 'Built inside DevStudio and installed as a bundle.',
            version: '2.0.0',
            accent: '#38bdf8',
          })
        ),
        mime: 'application/json',
        size: 0,
      },
    ].map((f) => ({ ...f, size: f.data.byteLength }));

    const summary = await analyzeImportedBundle(projectFiles, 'Fallback Name');
    assert.equal(summary.entryPoint, 'index.html');
    assert.equal(summary.name, 'Studio Notes');
    assert.equal(summary.version, '2.0.0');
    assert.ok(summary.files.some((f) => f.path === 'index.html'));
    assert.ok(summary.files.some((f) => f.path === 'assets/app.js'));
    assert.ok(summary.integrityHash.length >= 8);
  });

  it('evaluates PWA embeddability headers and serves path-confined bundles with SPA fallback', () => {
    assert.equal(evaluateEmbeddabilityHeaders({ 'X-Frame-Options': 'DENY' }).embeddable, false);
    assert.equal(evaluateEmbeddabilityHeaders({ 'X-Frame-Options': 'SAMEORIGIN' }).embeddable, false);
    assert.equal(
      evaluateEmbeddabilityHeaders({ 'Content-Security-Policy': "frame-ancestors 'none'" }).embeddable,
      false
    );
    assert.equal(evaluateEmbeddabilityHeaders({ 'Content-Type': 'text/html' }).embeddable, true);

    const testUser = `bundle_test_${Date.now()}`;
    const userRoot = path.join(VFS_ROOT, testUser);
    try {
      const saved = writeUserAppBundle(testUser, 'demo-vite-app', [
        { path: 'index.html', contentBase64: Buffer.from('<h1>Hello Bundle</h1>').toString('base64') },
        { path: 'assets/main.js', contentBase64: Buffer.from('export const x = 1;').toString('base64') },
      ]);
      assert.equal(saved.fileCount, 2);

      const index = readUserAppBundleAsset(testUser, 'demo-vite-app', 'index.html');
      assert.equal(index?.buffer.toString('utf8'), '<h1>Hello Bundle</h1>');
      assert.equal(index?.isHtml, true);

      // SPA route fallback to index.html
      const spa = readUserAppBundleAsset(testUser, 'demo-vite-app', 'settings/profile');
      assert.equal(spa?.buffer.toString('utf8'), '<h1>Hello Bundle</h1>');

      // Missing extensioned asset returns null
      assert.equal(readUserAppBundleAsset(testUser, 'demo-vite-app', 'assets/missing.js'), null);

      // Path traversal blocked
      assert.throws(() => readUserAppBundleAsset(testUser, 'demo-vite-app', '../../etc/passwd'));

      deleteUserAppBundle(testUser, 'demo-vite-app');
      assert.equal(readUserAppBundleAsset(testUser, 'demo-vite-app', 'index.html'), null);
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }

    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packages/nos-sdk/package.json')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'packages/nos-cli/index.mjs')), true);
  });
});

describe('Hardening Safeguards & Power Mode Configuration', () => {
  it('blocks reserved IPv6 prefixes and rejects WS upgrades with Origin when Host is missing', () => {
    assert.equal(isPrivateOrReservedIp('64:ff9b::7f00:1'), true);
    assert.equal(isPrivateOrReservedIp('100::1'), true);
    assert.equal(isPrivateOrReservedIp('2001:db8::1'), true);
    assert.equal(isValidWsOrigin('https://example.com', undefined), false);
    assert.equal(isValidWsOrigin('https://example.com', ''), false);
    assert.equal(isValidWsOrigin('https://example.com', 'example.com'), true);
    assert.equal(isValidWsOrigin(undefined, 'example.com'), true);
  });

  it('prevents direct writes/deletes to protected system metadata while preserving app data paths and skips dotfiles in bundles', () => {
    const testUser = `hardening_test_${Date.now()}`;
    const userRoot = path.join(VFS_ROOT, testUser);
    try {
      assert.throws(() => writeUserFile(testUser, 'home:/.nos/settings.json', '{}'));
      assert.throws(() => deleteUserEntry(testUser, 'home:/.Trash'));
      const savedApp = writeUserFile(testUser, 'home:/.nos/calendar.json', '[]');
      assert.equal(savedApp.name, 'calendar.json');

      const bundle = writeUserAppBundle(testUser, 'safe-bundle', [
        { path: 'index.html', contentBase64: Buffer.from('<p>ok</p>').toString('base64') },
        { path: '.env', contentBase64: Buffer.from('SECRET=nope').toString('base64') },
      ]);
      assert.equal(bundle.fileCount, 1);
      assert.equal(readUserAppBundleAsset(testUser, 'safe-bundle', '.env'), null);
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }
  });

  it('strips dangerous keys in settings and normalizes persisted Power Mode preferences', () => {
    const testUser = `settings_power_${Date.now()}`;
    const userRoot = path.join(VFS_ROOT, testUser);
    try {
      const payload = JSON.parse('{"theme":"liquid","__proto__":{"polluted":true}}') as Record<string, unknown>;
      const saved = saveUserSettings(testUser, payload);
      assert.equal(Object.prototype.hasOwnProperty.call(saved, '__proto__'), false);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }

    const migrated = migrateUserSettings({
      powerProfile: 'eco',
      ecoReduceBlur: false,
      ecoAutoHibernateIdle: false,
      autoRestoreBalancedOnAC: false,
    }).settings;
    assert.equal(migrated.powerProfile, 'eco');
    assert.equal(migrated.ecoReduceBlur, false);
    assert.equal(migrated.ecoAutoHibernateIdle, false);
    assert.equal(migrated.autoRestoreBalancedOnAC, false);

    const fallback = migrateUserSettings({ powerProfile: 'turbo' as unknown as 'eco' }).settings;
    assert.equal(fallback.powerProfile, 'balanced');
  });
});

describe('Hybrid Code Editor, Atom Dev Studio & Kernel Renice', () => {
  it('detects languages, tokenizes code safely, toggles comments, extracts outlines, and flags syntax issues', async () => {
    const ch = await import('../src/lib/codeHighlighter.js');

    assert.equal(ch.detectLanguageFromPath('home:/Projects/app.tsx'), 'typescript');
    assert.equal(ch.detectLanguageFromPath('README.md'), 'markdown');
    assert.equal(ch.detectLanguageFromPath('styles.css'), 'css');
    assert.equal(ch.detectLanguageFromPath('shader.wgsl'), 'wgsl');
    assert.equal(ch.detectLanguageFromPath('notes.txt'), 'plaintext');

    const tokens = ch.tokenizeCode('const greet = (n: string) => "hi";', 'typescript');
    assert.ok(tokens.some((t) => t.type === 'keyword' && t.value === 'const'));
    assert.ok(tokens.some((t) => t.type === 'string' && t.value === '"hi"'));

    const cursor = ch.offsetToCursor('alpha\nbeta\ngamma', 8);
    assert.deepEqual(cursor, { line: 2, col: 3 });

    const commented = ch.toggleLineComments('const a = 1;\nconst b = 2;', 0, 20, 'typescript');
    assert.ok(commented && commented.text.startsWith('// const a = 1;\n// const b = 2;'));
    const uncommented = ch.toggleLineComments(commented.text, 0, commented.end, 'typescript');
    assert.equal(uncommented?.text, 'const a = 1;\nconst b = 2;');

    const outline = ch.extractCodeOutline('export function boot() {}\nclass Kernel {}', 'typescript');
    assert.equal(outline.length, 2);
    assert.equal(outline[0].name, 'boot');
    assert.equal(outline[1].name, 'Kernel');

    const badJson = ch.checkLightweightProblems('{"a": }', 'json');
    assert.equal(badJson.length, 1);
    assert.equal(badJson[0].severity, 'error');

    const unclosed = ch.checkLightweightProblems('function f() { return 1;', 'javascript');
    assert.ok(unclosed.some((p) => p.severity === 'error' && p.message.includes('Unclosed')));
  });

  it('compiles multi-file Atom starter projects into self-contained HTML', async () => {
    const { ATOM_PROJECT_TEMPLATES, compileProjectToHtml } = await import(
      '../src/components/devstudio/atomProjects.js'
    );
    assert.ok(ATOM_PROJECT_TEMPLATES.length >= 4);
    const compiled = compileProjectToHtml(ATOM_PROJECT_TEMPLATES[0].files);
    assert.ok(compiled.includes('<style data-file="styles.css">'));
    assert.ok(compiled.includes('<script data-file="app.js">'));
  });

  it('supports dynamic process priority tuning via sys_renice', async () => {
    const { nativeKernel } = await import('../src/services/kernel.js');
    const proc = nativeKernel.spawnProcess({ name: 'test-renice', kind: 'daemon', priority: 10 });
    const updated = nativeKernel.reniceProcess(proc.pid, 4);
    assert.equal(updated.ok, true);
    assert.equal(updated.priority, 4);
    assert.equal(nativeKernel.getProcess(proc.pid)?.priority, 4);
    assert.equal(nativeKernel.reniceProcess(proc.pid, 99).priority, 20);
    assert.equal(nativeKernel.reniceProcess(999999, 5).ok, false);
  });
});

describe('Security Privacy Monitor & Window Close Animations', () => {
  it('tracks live hardware/privacy leases, pulses, and per-module blocking', async () => {
    const { privacyMonitor } = await import('../src/services/privacyMonitor.js');
    privacyMonitor.resetForTests();

    const stopMic = privacyMonitor.startActivity('mic', 'Messenger', 'Voice call');
    let snap = privacyMonitor.getSnapshot();
    assert.equal(snap.modules.mic.active, true);
    assert.deepEqual(snap.modules.mic.activeSources, ['Messenger']);
    assert.equal(snap.activeModules.includes('mic'), true);

    stopMic();
    snap = privacyMonitor.getSnapshot();
    assert.equal(snap.modules.mic.active, false);

    privacyMonitor.setBlocked('camera', true);
    assert.equal(privacyMonitor.isBlocked('camera'), true);
    privacyMonitor.recordBlockedAttempt('camera', 'Messenger', 'Denied by policy');
    snap = privacyMonitor.getSnapshot();
    assert.equal(snap.blockedModules.includes('camera'), true);
    assert.equal(snap.events[0]?.action, 'blocked');

    privacyMonitor.resetForTests();
  });

  it('builds genie and scale window close keyframes and normalizes windowCloseAnimation', async () => {
    const { computeGenieCloseKeyframes, computeScaleCloseKeyframes } = await import(
      '../src/lib/windowMotion.js'
    );
    const { migrateUserSettings } = await import('../src/lib/windowManager.js');

    const genie = computeGenieCloseKeyframes(
      { left: 100, top: 80, width: 640, height: 420 },
      { left: 390, top: 720, width: 48, height: 48 }
    );
    assert.equal(genie.length, 4);
    assert.equal(genie[0].opacity, 1);
    assert.ok(String(genie[3].clipPath || '').includes('polygon'));

    const scale = computeScaleCloseKeyframes();
    assert.equal(scale.length, 2);
    assert.equal(scale[1].opacity, 0);

    const def = migrateUserSettings({});
    assert.equal(def.settings.windowCloseAnimation, 'genie');
    const custom = migrateUserSettings({ windowCloseAnimation: 'scale' });
    assert.equal(custom.settings.windowCloseAnimation, 'scale');
  });
});

describe('Expanded Physics, Emotion, Expression & Color Tokenization System', () => {
  it('supports 11 spring presets, 6 emotions, 5 expressions, 2D springs, and reduced-motion token collapse', async () => {
    const physics = await import('../src/lib/physics.js');
    const { migrateUserSettings } = await import('../src/lib/windowManager.js');

    assert.ok(Object.keys(physics.SPRING_PRESETS).length >= 11);
    assert.ok(physics.SPRING_PRESETS.magnetic && physics.SPRING_PRESETS.detent && physics.SPRING_PRESETS.zen);
    assert.ok(Object.keys(physics.MOTION_EMOTIONS).length >= 6);
    assert.ok(physics.MOTION_EXPRESSIONS.dramatic.hoverLiftPx > physics.MOTION_EXPRESSIONS.subtle.hoverLiftPx);

    let s2 = { x: 0, y: 0, vx: 0, vy: 0 };
    for (let i = 0; i < 120; i += 1) {
      s2 = physics.stepSpring2D(s2, 50, -30, 'magnetic', 1 / 60, 'kinetic');
    }
    assert.ok(Math.abs(s2.x - 50) < 0.25 && Math.abs(s2.y + 30) < 0.25);

    assert.equal(physics.computeStaggerDelayMs(0, 40), 0);
    assert.equal(physics.computeStaggerDelayMs(3, 40, 200), 120);
    assert.equal(physics.computeStaggerDelayMs(99, 40, 200), 200);

    const activeVars = physics.computeMotionSystemVars({
      presetId: 'detent',
      expression: 'dramatic',
      emotion: 'kinetic',
      speed: 1.2,
      reducedMotion: false,
    });
    assert.ok(activeVars['--nos-ease']?.startsWith('cubic-bezier('));
    assert.match(activeVars['--nos-stagger-ms'] || '', /^\d+ms$/);
    assert.ok(Number(activeVars['--nos-emotion-glow']) > 1);

    const reducedVars = physics.computeMotionSystemVars({ reducedMotion: true });
    assert.equal(reducedVars['--nos-expr-hover-scale'], '1');
    assert.equal(reducedVars['--nos-expr-lift'], '0px');
    assert.equal(reducedVars['--nos-stagger-ms'], '0ms');

    const migrated = migrateUserSettings({
      physicsPreset: 'detent',
      motionExpression: 'dramatic',
      motionEmotion: 'kinetic',
    }).settings;
    assert.equal(migrated.physicsPreset, 'detent');
    assert.equal(migrated.motionExpression, 'dramatic');
    assert.equal(migrated.motionEmotion, 'kinetic');
  });

  it('builds WCAG-verified color tokens, tonal ramps, and surface elevations across light & dark themes', async () => {
    const { buildSystemColorTokens, contrastRatio, generateTonalScale } = await import(
      '../src/lib/colorTokens.js'
    );

    const ramp = generateTonalScale('#6da8ff');
    assert.match(ramp[50], /^#[0-9a-f]{6}$/);
    assert.match(ramp[950], /^#[0-9a-f]{6}$/);
    assert.ok(contrastRatio(ramp[50], ramp[950]) > 10);

    for (const theme of ['liquid', 'atelier', 'parchment', 'paper'] as const) {
      for (const seedHex of [undefined, '#fbbf24', '#2563eb', '#ec4899']) {
        const tokens = buildSystemColorTokens({ theme, seedHex, highContrast: false, emotion: 'warm' });
        assert.ok(
          tokens.wcag.primaryFgOnPrimary >= 4.5,
          `Expected AA >= 4.5 for ${theme} seed=${seedHex ?? 'default'}, got ${tokens.wcag.primaryFgOnPrimary}`
        );
        assert.match(tokens.surfaces.s0, /^#[0-9a-f]{6}$/);
        assert.match(tokens.surfaces.s4, /^#[0-9a-f]{6}$/);
        assert.ok(tokens.cssVars['--nos-info'] && tokens.cssVars['--nos-tertiary']);
      }
    }

    const hc = buildSystemColorTokens({ theme: 'liquid', seedHex: '#6da8ff', highContrast: true });
    assert.ok(hc.wcag.primaryOnSurface >= 5);
  });
});
