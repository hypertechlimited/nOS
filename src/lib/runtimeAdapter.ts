import type { AppId, WindowLaunchArgs } from '../types/os';
import { apiFetch } from './api';
import { isStaticMode } from './staticMode';

/**
 * Target nOS Unified Runtime Transport Adapter (Part 1)
 *
 * Bridges the frontend cleanly across:
 *   1. `tauri-native`  — Direct Rust IPC (`window.__TAURI_INTERNALS__.invoke`) to C11 `nos-hald`
 *   2. `pwa-standalone`— Installed Web App (Window Controls Overlay / standalone display mode)
 *   3. `web-express`   — Browser shell backed by Express `/api/*` + `ws`
 *   4. `static-offline`— Client-only / GitHub Pages OPFS + IndexedDB mode
 */
export type NosRuntimeEnvironment =
  | 'tauri-native'
  | 'pwa-standalone'
  | 'web-express'
  | 'static-offline';

interface TauriInternalsLike {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternalsLike['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternalsLike }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

export function isPwaStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function detectRuntimeEnvironment(): NosRuntimeEnvironment {
  if (getTauriInvoke()) return 'tauri-native';
  if (isStaticMode()) return 'static-offline';
  if (isPwaStandaloneDisplay()) return 'pwa-standalone';
  return 'web-express';
}

export interface HalRpcEnvelope<T = unknown> {
  ok: boolean;
  source: NosRuntimeEnvironment;
  message: string;
  data?: T;
}

/**
 * Dispatches a HAL RPC request cleanly via Tauri Rust IPC when packaged natively,
 * or falls back to the Express `/api/native/hald` endpoint in web/PWA sessions.
 */
export async function invokeUnifiedHalRpc<T = unknown>(
  method: string,
  params?: Record<string, unknown>
): Promise<HalRpcEnvelope<T>> {
  const env = detectRuntimeEnvironment();
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      const res = await tauriInvoke<{ ok: boolean; message: string; data?: T }>('nos_hald_rpc', {
        method,
        params: params ?? null,
      });
      return {
        ok: Boolean(res?.ok),
        source: 'tauri-native',
        message: res?.message || (res?.ok ? 'OK' : 'HAL call failed'),
        data: res?.data,
      };
    } catch (err) {
      return {
        ok: false,
        source: 'tauri-native',
        message: err instanceof Error ? err.message : 'Tauri HAL invocation failed',
      };
    }
  }

  if (env === 'static-offline') {
    return {
      ok: false,
      source: 'static-offline',
      message: 'Native C11 HAL is disabled in static offline builds.',
    };
  }

  try {
    const res = await apiFetch<{ ok?: boolean; error?: string; result?: T }>('/api/native/hald/rpc', {
      method: 'POST',
      body: JSON.stringify({ method, params: params ?? {} }),
    });
    return {
      ok: res.ok !== false,
      source: env,
      message: res.error || 'OK',
      data: res.result,
    };
  } catch (err) {
    return {
      ok: false,
      source: env,
      message: err instanceof Error ? err.message : 'Native bridge unavailable',
    };
  }
}

export type NativePtyStreamEvent =
  | { kind: 'opened'; pty_id: number; cols: number; rows: number }
  | { kind: 'data'; pty_id: number; chunk: string }
  | { kind: 'exit'; pty_id: number; code: number }
  | { kind: 'error'; pty_id: number; message: string };

export interface DbusBridgeStatus {
  compiled: boolean;
  sessionBusPresent: boolean;
  systemBusPresent: boolean;
  targets: string[];
}

export function isNativePtyChannelAvailable(): boolean {
  return detectRuntimeEnvironment() === 'tauri-native';
}

export async function getDbusBridgeStatus(): Promise<DbusBridgeStatus> {
  const tauriInvoke = getTauriInvoke();
  if (!tauriInvoke) {
    return {
      compiled: false,
      sessionBusPresent: false,
      systemBusPresent: false,
      targets: [
        'org.freedesktop.NetworkManager',
        'org.bluez',
        'org.freedesktop.UPower',
        'org.freedesktop.portal.Desktop',
        'org.freedesktop.login1',
      ],
    };
  }
  try {
    const raw = await tauriInvoke<{
      compiled: boolean;
      session_bus_present: boolean;
      system_bus_present: boolean;
      targets: string[];
    }>('nos_dbus_status');
    return {
      compiled: Boolean(raw?.compiled),
      sessionBusPresent: Boolean(raw?.session_bus_present),
      systemBusPresent: Boolean(raw?.system_bus_present),
      targets: Array.isArray(raw?.targets) ? raw.targets : [],
    };
  } catch {
    return {
      compiled: false,
      sessionBusPresent: false,
      systemBusPresent: false,
      targets: [],
    };
  }
}

export interface NativePtyStreamHandle {
  ptyId: number;
  write: (data: string) => Promise<boolean>;
  resize: (cols: number, rows: number) => Promise<boolean>;
  close: () => Promise<boolean>;
}

/**
 * Opens an async streaming PTY channel over Tauri v2 (`tokio::net::UnixStream` + `Channel`),
 * bypassing Express and WebSockets when running inside the native shell.
 */
export async function openNativePtyStream(
  options: { cwd?: string; cols?: number; rows?: number },
  onEvent: (ev: NativePtyStreamEvent) => void
): Promise<NativePtyStreamHandle | null> {
  const tauriInvoke = getTauriInvoke();
  if (!tauriInvoke) return null;

  const channel = { onmessage: onEvent };
  const res = await tauriInvoke<{
    ok: boolean;
    message: string;
    data?: { ptyId?: number };
  }>('nos_pty_stream_open', {
    cwd: options.cwd ?? null,
    cols: options.cols ?? 80,
    rows: options.rows ?? 24,
    onEvent: channel,
  });

  const ptyId = res?.data?.ptyId;
  if (!res?.ok || typeof ptyId !== 'number' || ptyId <= 0) {
    return null;
  }

  return {
    ptyId,
    write: async (data: string) => {
      const r = await tauriInvoke<{ ok: boolean }>('nos_pty_write', { ptyId, data });
      return Boolean(r?.ok);
    },
    resize: async (cols: number, rows: number) => {
      const r = await tauriInvoke<{ ok: boolean }>('nos_pty_resize', { ptyId, cols, rows });
      return Boolean(r?.ok);
    },
    close: async () => {
      const r = await tauriInvoke<{ ok: boolean }>('nos_pty_close', { ptyId });
      return Boolean(r?.ok);
    },
  };
}

export type LspServerId =
  | 'rust-analyzer'
  | 'clangd'
  | 'pyright'
  | 'typescript'
  | 'gopls'
  | 'zls';

export type LspStreamEvent =
  | { kind: 'opened'; session_id: number; server: string; workspace_root: string }
  | { kind: 'message'; session_id: number; payload: string }
  | { kind: 'stderr'; session_id: number; chunk: string }
  | { kind: 'exit'; session_id: number; code: number | null }
  | { kind: 'error'; session_id: number; message: string };

export interface NativeLspHandle {
  sessionId: number;
  server: LspServerId;
  send: (jsonPayload: string | Record<string, unknown>) => Promise<boolean>;
  close: () => Promise<boolean>;
}

export interface NativeGitStatusResult {
  ok: boolean;
  source: NosRuntimeEnvironment;
  message: string;
  stdout?: string;
  stderr?: string;
  truncated?: boolean;
}

export interface NativeGitDiffResult {
  ok: boolean;
  source: NosRuntimeEnvironment;
  message: string;
  diff?: string;
  stderr?: string;
  truncated?: boolean;
  filePath?: string | null;
}

export function isNativeLspAvailable(): boolean {
  return detectRuntimeEnvironment() === 'tauri-native';
}

/**
 * Opens an allowlisted native LSP server over stdio in Tauri v2 and streams
 * Content-Length framed JSON-RPC messages via `tauri::ipc::Channel`.
 * Returns null cleanly in web/PWA/offline runtimes.
 */
export async function openNativeLspSession(
  options: { server: LspServerId; workspaceRoot: string },
  onEvent: (ev: LspStreamEvent) => void
): Promise<NativeLspHandle | null> {
  const tauriInvoke = getTauriInvoke();
  if (!tauriInvoke) return null;

  const channel = { onmessage: onEvent };
  const res = await tauriInvoke<{
    ok: boolean;
    message: string;
    data?: { sessionId?: number };
  }>('nos_lsp_open', {
    server: options.server,
    workspaceRoot: options.workspaceRoot,
    onEvent: channel,
  });

  const sessionId = res?.data?.sessionId;
  if (!res?.ok || typeof sessionId !== 'number' || sessionId <= 0) {
    return null;
  }

  return {
    sessionId,
    server: options.server,
    send: async (jsonPayload: string | Record<string, unknown>) => {
      const serialized =
        typeof jsonPayload === 'string' ? jsonPayload : JSON.stringify(jsonPayload);
      const r = await tauriInvoke<{ ok: boolean }>('nos_lsp_send', {
        sessionId,
        jsonPayload: serialized,
      });
      return Boolean(r?.ok);
    },
    close: async () => {
      const r = await tauriInvoke<{ ok: boolean }>('nos_lsp_close', { sessionId });
      return Boolean(r?.ok);
    },
  };
}

/**
 * Fetches read-only porcelain Git status directly via Tauri v2 (no shell).
 * Degrades cleanly outside `tauri-native`.
 */
export async function getNativeGitStatus(repoRoot: string): Promise<NativeGitStatusResult> {
  const env = detectRuntimeEnvironment();
  const tauriInvoke = getTauriInvoke();
  if (!tauriInvoke) {
    return {
      ok: false,
      source: env,
      message: 'Native Git status requires the Tauri desktop runtime.',
    };
  }
  try {
    const res = await tauriInvoke<{
      ok: boolean;
      message: string;
      data?: { stdout?: string; stderr?: string; truncated?: boolean };
    }>('nos_git_status', { repoRoot });
    return {
      ok: Boolean(res?.ok),
      source: 'tauri-native',
      message: res?.message || (res?.ok ? 'OK' : 'Git status failed'),
      stdout: res?.data?.stdout,
      stderr: res?.data?.stderr,
      truncated: res?.data?.truncated,
    };
  } catch (err) {
    return {
      ok: false,
      source: 'tauri-native',
      message: err instanceof Error ? err.message : 'Git status invocation failed',
    };
  }
}

/**
 * Fetches a read-only Git diff (`--no-ext-diff --no-color`) via Tauri v2.
 * Guards against flag injection and path traversal on the native side.
 */
export async function getNativeGitDiff(
  repoRoot: string,
  filePath?: string
): Promise<NativeGitDiffResult> {
  const env = detectRuntimeEnvironment();
  const tauriInvoke = getTauriInvoke();
  if (!tauriInvoke) {
    return {
      ok: false,
      source: env,
      message: 'Native Git diff requires the Tauri desktop runtime.',
    };
  }
  try {
    const res = await tauriInvoke<{
      ok: boolean;
      message: string;
      data?: { diff?: string; stderr?: string; truncated?: boolean; filePath?: string | null };
    }>('nos_git_diff', { repoRoot, filePath: filePath ?? null });
    return {
      ok: Boolean(res?.ok),
      source: 'tauri-native',
      message: res?.message || (res?.ok ? 'OK' : 'Git diff failed'),
      diff: res?.data?.diff,
      stderr: res?.data?.stderr,
      truncated: res?.data?.truncated,
      filePath: res?.data?.filePath ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      source: 'tauri-native',
      message: err instanceof Error ? err.message : 'Git diff invocation failed',
    };
  }
}


export interface PwaLaunchIntent {
  appId?: AppId;
  args?: WindowLaunchArgs;
}

const SHORTCUT_APP_IDS = new Set<AppId>([
  'files',
  'terminal',
  'textpad',
  'settings',
  'browser',
  'messenger',
  'music',
  'video',
  'calendar',
  'contacts',
  'clock',
  'maps',
  'security',
  'taskmgr',
  'appstore',
]);

/**
 * Parses Web App Manifest launch URLs cleanly:
 *  - App Shortcuts: `/?open=files|terminal|textpad|settings`
 *  - Protocol Handlers: `/?uri=web+nos:files?path=home:/Documents`
 *  - Web Share Target: `/?title=...&text=...&url=...`
 */
export function readPwaLaunchIntent(search: string): PwaLaunchIntent | null {
  if (!search || typeof search !== 'string') return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  } catch {
    return null;
  }

  const openRaw = params.get('open')?.trim().toLowerCase() as AppId | undefined;
  const pathRaw = params.get('path')?.trim();
  if (openRaw && SHORTCUT_APP_IDS.has(openRaw)) {
    return {
      appId: openRaw,
      args: pathRaw ? { path: pathRaw } : undefined,
    };
  }

  const uriRaw = params.get('uri')?.trim();
  if (uriRaw && uriRaw.toLowerCase().startsWith('web+nos:')) {
    const rest = uriRaw.slice('web+nos:'.length).replace(/^\/+/, '');
    const [targetPart, queryPart] = rest.split('?');
    const targetApp = targetPart?.trim().toLowerCase() as AppId | undefined;
    if (targetApp && SHORTCUT_APP_IDS.has(targetApp)) {
      const inner = new URLSearchParams(queryPart || '');
      const targetPath = inner.get('path')?.trim();
      const targetTab = inner.get('tab')?.trim();
      return {
        appId: targetApp,
        args: {
          ...(targetPath ? { path: targetPath } : {}),
          ...(targetTab ? { tab: targetTab } : {}),
        },
      };
    }
  }

  const shareUrl = params.get('url')?.trim();
  const shareText = params.get('text')?.trim();
  const shareTitle = params.get('title')?.trim();
  if (shareUrl && /^https?:\/\//i.test(shareUrl)) {
    return {
      appId: 'browser',
      args: { searchQuery: shareUrl, ...(shareTitle ? { search: shareTitle } : {}) },
    };
  }
  if (shareText || shareTitle) {
    return {
      appId: 'textpad',
      args: {
        compose: {
          subject: shareTitle,
          body: [shareTitle, shareText].filter(Boolean).join('\n\n'),
        },
      },
    };
  }

  return null;
}
