import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { auditAllThemeTokens, buildSystemColorTokens } from '../src/lib/colorTokens.ts';
import { THEME_IDS } from '../src/lib/themes.ts';
import {
  getDbusBridgeStatus,
  isNativePtyChannelAvailable,
  openNativePtyStream,
} from '../src/lib/runtimeAdapter.ts';

describe('Target nOS — Async Tokio & Streaming PTY Channels (Tauri v2)', () => {
  it('configures tokio async runtime and optional zbus D-Bus feature flag in Cargo.toml', () => {
    const cargo = fs.readFileSync(path.resolve(process.cwd(), 'packaging/tauri/Cargo.toml'), 'utf8');
    assert.ok(cargo.includes('tokio = {'));
    assert.ok(cargo.includes('rt-multi-thread'));
    assert.ok(cargo.includes('dbus = ["dep:zbus"]'));
    assert.ok(cargo.includes('zbus = {'));
  });

  it('implements multiplexed HaldPool, Channel PTY streaming, telemetry stream, and D-Bus status in lib.rs', () => {
    const libRs = fs.readFileSync(path.resolve(process.cwd(), 'packaging/tauri/src/lib.rs'), 'utf8');
    assert.ok(libRs.includes('pub struct HaldPool'));
    assert.ok(libRs.includes('tokio::net::UnixStream'));
    assert.ok(libRs.includes('Channel<PtyStreamEvent>'));
    assert.ok(libRs.includes('async fn nos_pty_stream_open'));
    assert.ok(libRs.includes('async fn nos_pty_write'));
    assert.ok(libRs.includes('async fn nos_pty_resize'));
    assert.ok(libRs.includes('async fn nos_pty_close'));
    assert.ok(libRs.includes('async fn nos_telemetry_subscribe'));
    assert.ok(libRs.includes('fn nos_dbus_status'));
    assert.ok(libRs.includes('tauri-v2'));
    assert.ok(libRs.includes('tokio-multiplexed-unix-channel'));
  });

  it('gracefully falls back when native Tauri PTY channel or D-Bus bridge is absent in web/Node runtimes', async () => {
    assert.equal(isNativePtyChannelAvailable(), false);
    const stream = await openNativePtyStream({ cols: 80, rows: 24 }, () => {});
    assert.equal(stream, null);

    const dbus = await getDbusBridgeStatus();
    assert.equal(dbus.compiled, false);
    assert.ok(dbus.targets.includes('org.freedesktop.NetworkManager'));
    assert.ok(dbus.targets.includes('org.bluez'));
    assert.ok(dbus.targets.includes('org.freedesktop.UPower'));
  });
});

describe('Target nOS — Complete Color Roles, Container Queries & 9-Theme WCAG Audit', () => {
  it('passes WCAG AA contrast across all 9 themes for text, muted text, primary FG, containers, and inverse HUD', () => {
    const audit = auditAllThemeTokens(false);
    assert.equal(audit.length, THEME_IDS.length);
    for (const row of audit) {
      assert.ok(row.textOnSurface >= 7.0, `${row.theme} textOnSurface ${row.textOnSurface}`);
      assert.ok(row.mutedOnSurface >= 4.5, `${row.theme} mutedOnSurface ${row.mutedOnSurface}`);
      assert.ok(row.primaryFgOnPrimary >= 4.5, `${row.theme} primaryFgOnPrimary ${row.primaryFgOnPrimary}`);
      assert.ok(row.onPrimaryContainer >= 4.5, `${row.theme} onPrimaryContainer ${row.onPrimaryContainer}`);
      assert.ok(row.inverseOnInverse >= 7.0, `${row.theme} inverseOnInverse ${row.inverseOnInverse}`);
      assert.equal(row.passAllAA, true, `${row.theme} failed AA audit`);
    }

    const hcAudit = auditAllThemeTokens(true);
    assert.ok(hcAudit.every((r) => r.passAllAA));
  });

  it('exports full semantic color role CSS variables and attaches @container queries to .nos-window-body', () => {
    const t = buildSystemColorTokens({ theme: 'liquid' });
    for (const key of [
      '--nos-on-surface',
      '--nos-on-surface-muted',
      '--nos-primary-container',
      '--nos-on-primary-container',
      '--nos-secondary-container',
      '--nos-on-secondary-container',
      '--nos-outline',
      '--nos-outline-variant',
      '--nos-inverse-surface',
      '--nos-inverse-on-surface',
    ]) {
      assert.ok(typeof t.cssVars[key] === 'string' && t.cssVars[key].length > 0, `missing ${key}`);
    }

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    assert.ok(css.includes('container-type: inline-size;'));
    assert.ok(css.includes('container-name: nos-window;'));
    assert.ok(css.includes('@container nos-window'));
  });
});

describe('Target nOS — Dedicated Mobile, Tablet & Desktop Shells', () => {
  it('separates MobileShell, TabletShell, and DesktopShellLayout modules and wires them into DesktopShell.tsx', () => {
    const mobile = fs.readFileSync(path.resolve(process.cwd(), 'src/components/shells/MobileShell.tsx'), 'utf8');
    const tablet = fs.readFileSync(path.resolve(process.cwd(), 'src/components/shells/TabletShell.tsx'), 'utf8');
    const desktop = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/shells/DesktopShellLayout.tsx'),
      'utf8'
    );
    const shell = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DesktopShell.tsx'), 'utf8');

    assert.ok(mobile.includes('data-shell-form="mobile"'));
    assert.ok(tablet.includes('data-shell-form="tablet"'));
    assert.ok(desktop.includes('data-shell-form="desktop"'));
    assert.ok(shell.includes('<MobileShell'));
    assert.ok(shell.includes('<TabletShell'));
    assert.ok(shell.includes('<DesktopShellLayout'));

    // Regression guard: shell wrappers must overlay DesktopGrid (absolute inset-0 pointer-events-none)
    // so windows are never pushed below .nos-workspace and clipped out of view.
    for (const [name, src] of [
      ['MobileShell', mobile],
      ['TabletShell', tablet],
      ['DesktopShellLayout', desktop],
    ] as const) {
      assert.ok(
        src.includes('pointer-events-none absolute inset-0'),
        `${name} must use pointer-events-none absolute inset-0`
      );
      assert.ok(
        !src.includes('className="relative h-full w-full overflow-hidden"'),
        `${name} must not sit in normal flow below DesktopGrid`
      );
    }

    assert.ok(mobile.includes('pointer-events-auto absolute bottom-1.5'));
    assert.ok(tablet.includes('pointer-events-auto absolute bottom-2'));

    const frame = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WindowFrame.tsx'), 'utf8');
    assert.ok(frame.includes("'pointer-events-auto'"));
  });
});
