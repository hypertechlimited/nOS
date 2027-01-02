import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ECOSYSTEM_PILLARS,
  buildDefaultEcosystemManifest,
  validateEcosystemManifest,
} from '../src/core/ecosystemManifest.ts';
import {
  STUDIO_EXTENSION_REGISTRY,
  searchProjectFiles,
} from '../src/components/devstudio/studioExtensions.ts';
import {
  getNativeGitDiff,
  getNativeGitStatus,
  isNativeLspAvailable,
  openNativeLspSession,
} from '../src/lib/runtimeAdapter.ts';

describe('Ecosystem Sustainability Contract (nos-app-v2)', () => {
  it('generates and validates cross-form-factor offline-first manifests', () => {
    const starter = buildDefaultEcosystemManifest('Soft Notes', 'Soft Notes PWA', '1.2.0');
    const res = validateEcosystemManifest(starter);
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
    assert.deepEqual(starter.formFactors, ['mobile', 'tablet', 'desktop']);
    assert.equal(starter.storage.offlineFirst, true);
    assert.ok(ECOSYSTEM_PILLARS.length >= 4);
  });

  it('rejects unsafe entry URLs, invalid schema, and emits warnings for high memory or missing mobile support', () => {
    const bad = validateEcosystemManifest({
      schema: 'legacy-v1',
      id: '../bad',
      name: '',
      version: 'dev',
      entry: 'javascript:alert(1)',
      runtimes: [],
      formFactors: ['desktop'],
      capabilities: ['root:all'],
      storage: { offlineFirst: false, preferredDriver: 'vfs-express', fallbackDrivers: [] },
      lifecycle: { lazyLoad: false, hibernateIdleMs: 0, maxMemoryMb: 1024 },
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 6);
    assert.ok(bad.warnings.length >= 3);
  });
});

describe('IDE Extensions & Multi-File Search', () => {
  it('searches across multiple project files accurately with literal matching and maxHits cap', () => {
    const hits = searchProjectFiles(
      [
        { path: 'index.html', content: '<h1>Hello nOS</h1>\n<p>nOS ready</p>' },
        { path: 'app.js', content: 'const app = "nos";\nconsole.log(app);' },
      ],
      'nos',
      2
    );
    assert.equal(hits.length, 2);
    assert.equal(hits[0].path, 'index.html');
    assert.equal(hits[0].line, 1);
    assert.equal(hits[1].path, 'index.html');
    assert.equal(hits[1].line, 2);
    assert.deepEqual(searchProjectFiles([{ path: 'a.txt', content: 'abc' }], '   '), []);
  });

  it('registers built-in and native Tauri LSP/PTY extension adapters', () => {
    assert.ok(STUDIO_EXTENSION_REGISTRY.some((e) => e.transport === 'tauri-stdio-channel' && e.kind === 'lsp'));
    assert.ok(STUDIO_EXTENSION_REGISTRY.some((e) => e.transport === 'hald-pty' && e.kind === 'task-runner'));
    assert.ok(STUDIO_EXTENSION_REGISTRY.some((e) => e.status === 'built-in'));
  });

  it('wires SandboxRpcGate, native PTY channels, search, and extensions into core apps', () => {
    const devStudio = fs.readFileSync(path.resolve(process.cwd(), 'src/apps/DevStudioApp.tsx'), 'utf8');
    assert.ok(devStudio.includes('SandboxRpcGate'));
    assert.ok(devStudio.includes('checkTraffic'));

    const terminal = fs.readFileSync(path.resolve(process.cwd(), 'src/apps/TerminalApp.tsx'), 'utf8');
    assert.ok(terminal.includes('isNativePtyChannelAvailable'));
    assert.ok(terminal.includes('openNativePtyStream'));

    const workspace = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/devstudio/AtomWorkspace.tsx'),
      'utf8'
    );
    assert.ok(workspace.includes('searchProjectFiles'));
    assert.ok(workspace.includes('STUDIO_EXTENSION_REGISTRY'));
    assert.ok(workspace.includes('buildDefaultEcosystemManifest'));
  });
});

describe('Guidelines, WebAppHostApp Sandbox, and Native LSP/Git Contracts', () => {
  it('provides all 7 nOS engineering guideline markdown documents', () => {
    const docs = [
      'docs/guidelines/README.md',
      'docs/guidelines/01-KERNEL-AND-HAL-GUIDELINES.md',
      'docs/guidelines/02-SHELL-AND-DESIGN-SYSTEM.md',
      'docs/guidelines/03-SECURITY-AND-SANDBOXING.md',
      'docs/guidelines/04-IDE-AND-ECOSYSTEM-EXTENSIONS.md',
      'docs/guidelines/05-TESTING-RELEASE-AND-DISTRO.md',
      'docs/guidelines/06-NETWORK-PRIVACY-FIREWALL.md',
    ];
    for (const rel of docs) {
      const full = path.resolve(process.cwd(), rel);
      assert.equal(fs.existsSync(full), true, `Missing guideline doc: ${rel}`);
      assert.ok(fs.readFileSync(full, 'utf8').trim().length > 200, `Guideline doc too short: ${rel}`);
    }
  });

  it('routes WebAppHostApp bridge messages through SandboxRpcGate identically to DevStudio', () => {
    const host = fs.readFileSync(path.resolve(process.cwd(), 'src/apps/WebAppHostApp.tsx'), 'utf8');
    assert.ok(host.includes("import { SandboxRpcGate } from '../core/pluginSandbox'"));
    assert.ok(host.includes('rpcGateRef.current.checkTraffic('));
    assert.ok(host.includes('webapp:${pkg.id}'));
    assert.ok(host.includes('maxPayloadBytes: 64 * 1024'));
    assert.ok(host.includes('maxRequestsPerMinute: 120'));
  });

  it('wires allowlisted LSP stdio pool and flag-injection-safe Git diff commands in Tauri', () => {
    const cargo = fs.readFileSync(path.resolve(process.cwd(), 'packaging/tauri/Cargo.toml'), 'utf8');
    assert.ok(cargo.includes('"process"'), 'Cargo.toml must enable tokio process feature');

    const rust = fs.readFileSync(path.resolve(process.cwd(), 'packaging/tauri/src/lib.rs'), 'utf8');
    for (const token of [
      'pub struct LspPool',
      'resolve_allowlisted_lsp',
      'validate_repo_relative_path',
      'nos_lsp_open',
      'nos_lsp_send',
      'nos_lsp_close',
      'nos_git_status',
      'nos_git_diff',
      '"lsp_stdio_channel"',
      '"git_readonly"',
      '"--no-ext-diff"',
      '"--no-color"',
      '"--"',
    ]) {
      assert.ok(rust.includes(token), `packaging/tauri/src/lib.rs missing ${token}`);
    }
  });

  it('degrades native LSP stdio and Git diff adapters cleanly in Node/web runtimes', async () => {
    assert.equal(isNativeLspAvailable(), false);
    const session = await openNativeLspSession(
      { server: 'typescript', workspaceRoot: '/tmp' },
      () => {}
    );
    assert.equal(session, null);

    const status = await getNativeGitStatus('/tmp');
    assert.equal(status.ok, false);
    assert.notEqual(status.source, 'tauri-native');

    const diff = await getNativeGitDiff('/tmp', 'src/App.tsx');
    assert.equal(diff.ok, false);
    assert.notEqual(diff.source, 'tauri-native');
  });
});
