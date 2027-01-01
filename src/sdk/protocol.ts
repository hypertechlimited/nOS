import type { KernelCapability } from '../types/os';

export const NOS_SDK_VERSION = '2.1.0';
export const NOS_RPC_VERSION = '2.0';

export type NosRiskLevel = 'read' | 'write' | 'privileged';

export interface NosRpcMethodSpec {
  method: string;
  capability: KernelCapability | null;
  risk: NosRiskLevel;
  category: 'theme' | 'window' | 'notify' | 'clipboard' | 'storage' | 'fs' | 'ipc' | 'kernel' | 'net' | 'location' | 'intents' | 'tools';
  summary: string;
  signature: string;
  paramsSchema?: Record<string, string>;
}

/**
 * Single schema-first capability & RPC contract shared by:
 * - @nos/sdk Pure-TS client & browser fallback driver
 * - nOS Host bridge (WebAppHostApp, DevStudioApp, PluginsApp sandbox)
 * - Generated .d.ts definitions and Dev Studio API reference
 */
export const NOS_RPC_METHODS: readonly NosRpcMethodSpec[] = [
  { method: 'sdk.handshake', capability: null, risk: 'read', category: 'kernel', summary: 'Negotiate protocol version and session nonce with the nOS host shell.', signature: 'nOS.handshake()' },
  { method: 'theme.get', capability: null, risk: 'read', category: 'theme', summary: 'Read active theme name and light/dark polarity scheme.', signature: 'nOS.theme.get()' },
  { method: 'window.setTitle', capability: null, risk: 'write', category: 'window', summary: 'Update the host OS window titlebar label.', signature: 'nOS.window.setTitle(title)' },
  { method: 'window.setBadge', capability: null, risk: 'write', category: 'window', summary: 'Display a numeric or status badge on the window chrome.', signature: 'nOS.window.setBadge(count)' },
  { method: 'notify.send', capability: 'notify', risk: 'write', category: 'notify', summary: 'Display a toast notification inside the nOS desktop shell.', signature: 'nOS.notify(message, level?)' },
  { method: 'clipboard.write', capability: 'clipboard', risk: 'write', category: 'clipboard', summary: 'Write plain text to the nOS/host clipboard.', signature: 'nOS.clipboard.writeText(text)' },
  { method: 'clipboard.read', capability: 'clipboard', risk: 'privileged', category: 'clipboard', summary: 'Read plain text from the clipboard (requires consent).', signature: 'nOS.clipboard.readText()' },
  { method: 'storage.get', capability: 'storage', risk: 'read', category: 'storage', summary: 'Read a JSON value from app-isolated key-value storage.', signature: 'nOS.storage.get<T>(key)' },
  { method: 'storage.set', capability: 'storage', risk: 'write', category: 'storage', summary: 'Persist a JSON value in app-isolated key-value storage.', signature: 'nOS.storage.set(key, value)' },
  { method: 'storage.remove', capability: 'storage', risk: 'write', category: 'storage', summary: 'Delete a key from app-isolated key-value storage.', signature: 'nOS.storage.remove(key)' },
  { method: 'storage.keys', capability: 'storage', risk: 'read', category: 'storage', summary: 'List all keys stored for this app ID.', signature: 'nOS.storage.keys()' },
  { method: 'fs.readText', capability: 'vfs:read', risk: 'read', category: 'fs', summary: 'Read UTF-8 text from confined home:/ or opfs:/ paths.', signature: 'nOS.fs.readText(path)' },
  { method: 'fs.writeText', capability: 'vfs:write', risk: 'write', category: 'fs', summary: 'Write UTF-8 text to confined home:/ or opfs:/ paths.', signature: 'nOS.fs.writeText(path, content)' },
  { method: 'ipc.send', capability: 'ipc:send', risk: 'write', category: 'ipc', summary: 'Publish a structured message onto the nOS Kernel IPC bus.', signature: 'nOS.ipc.send(channel, payload)' },
  { method: 'kernel.status', capability: 'kernel:read', risk: 'read', category: 'kernel', summary: 'Inspect kernel uptime, services, processes, and page tables.', signature: 'nOS.kernel.status()' },
  { method: 'net.status', capability: 'network', risk: 'read', category: 'net', summary: 'Query online/offline connectivity snapshot.', signature: 'nOS.kore.net.status()' },
  { method: 'net.fetch', capability: 'network', risk: 'privileged', category: 'net', summary: 'Execute an HTTP request via the SSRF-guarded nOS proxy.', signature: 'nOS.kore.net.fetch(url, opts?)' },
  { method: 'kore.net.status', capability: 'network', risk: 'read', category: 'net', summary: 'Query online/offline connectivity snapshot.', signature: 'nOS.kore.net.status()' },
  { method: 'kore.net.fetch', capability: 'network', risk: 'privileged', category: 'net', summary: 'Execute an HTTP request via the SSRF-guarded nOS proxy.', signature: 'nOS.kore.net.fetch(url, opts?)' },
  { method: 'location.current', capability: 'location', risk: 'privileged', category: 'location', summary: 'Read geolocation with exact or privacy-preserving coarse precision.', signature: 'nOS.kore.location.current(opts?)' },
  { method: 'kore.location.current', capability: 'location', risk: 'privileged', category: 'location', summary: 'Read geolocation with exact or privacy-preserving coarse precision.', signature: 'nOS.kore.location.current(opts?)' },
  { method: 'intents.getPending', capability: null, risk: 'read', category: 'intents', summary: 'Retrieve any file-open or deep-link launch intent.', signature: 'nOS.intents.getPending()' },
  { method: 'intents.openUrl', capability: null, risk: 'write', category: 'intents', summary: 'Request launching a validated nos:// app intent or external link.', signature: 'nOS.intents.openApp(appId, args?)' },
  { method: 'tools.list', capability: 'kernel:read', risk: 'read', category: 'tools', summary: 'List read-safe and registered nOS MCP tool names.', signature: 'nOS.tools.list()' },
];

export const NOS_RPC_METHOD_MAP: Readonly<Record<string, NosRpcMethodSpec>> = Object.fromEntries(
  NOS_RPC_METHODS.map((spec) => [spec.method, spec])
);

export interface NosJsonRpcRequest {
  jsonrpc: '2.0';
  id: string;
  method: string;
  params?: Record<string, unknown>;
  nonce?: string;
}

export interface NosJsonRpcResponse {
  jsonrpc: '2.0';
  id: string;
  result?: unknown;
  error?: { code: number; message: string; capability?: KernelCapability };
}

export interface NosLegacySdkRequest {
  __nosSdk: true;
  id: string;
  method: string;
  params?: Record<string, unknown>;
  nonce?: string;
}

export interface NosLegacyPluginRequest {
  type: 'nos-plugin-rpc';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

/**
 * Translates any supported bridge envelope (JSON-RPC 2.0, __nosSdk v1, or legacy nos-plugin-rpc)
 * into a single canonical request shape so apps, plugins, and MCP tools share one policy layer.
 */
export function normalizeIncomingBridgeMessage(raw: unknown): {
  envelope: 'jsonrpc' | 'legacy-sdk' | 'legacy-plugin';
  id: string;
  method: string;
  params: Record<string, unknown>;
  nonce?: string;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (obj.jsonrpc === '2.0' && typeof obj.method === 'string' && obj.id !== undefined) {
    return {
      envelope: 'jsonrpc',
      id: String(obj.id),
      method: obj.method,
      params: isPlainObject(obj.params) ? obj.params : {},
      nonce: typeof obj.nonce === 'string' ? obj.nonce : undefined,
    };
  }

  if (obj.__nosSdk === true && typeof obj.method === 'string' && obj.id !== undefined) {
    return {
      envelope: 'legacy-sdk',
      id: String(obj.id),
      method: obj.method,
      params: isPlainObject(obj.params) ? obj.params : {},
      nonce: typeof obj.nonce === 'string' ? obj.nonce : undefined,
    };
  }

  if (obj.type === 'nos-plugin-rpc' && typeof obj.method === 'string' && obj.id !== undefined) {
    const params = isPlainObject(obj.params) ? obj.params : {};
    // Map legacy plugin method names onto canonical nOS RPC methods
    if (obj.method === 'notifications') {
      return { envelope: 'legacy-plugin', id: String(obj.id), method: 'notify.send', params };
    }
    if (obj.method === 'clipboard') {
      return { envelope: 'legacy-plugin', id: String(obj.id), method: 'clipboard.write', params };
    }
    if (obj.method === 'vfs.opfs.read') {
      return { envelope: 'legacy-plugin', id: String(obj.id), method: 'fs.readText', params };
    }
    if (obj.method === 'vfs.opfs.write') {
      return { envelope: 'legacy-plugin', id: String(obj.id), method: 'fs.writeText', params };
    }
    if (obj.method === 'storage.kv') {
      const op = String(params.op || 'get');
      return {
        envelope: 'legacy-plugin',
        id: String(obj.id),
        method: op === 'set' ? 'storage.set' : op === 'remove' ? 'storage.remove' : 'storage.get',
        params,
      };
    }
    return { envelope: 'legacy-plugin', id: String(obj.id), method: obj.method, params };
  }

  return null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Generates a TypeScript `.d.ts` declaration file describing the full `@nos/sdk` contract.
 */
export function generateNosSdkTypesDts(): string {
  return `/* @nos/sdk v${NOS_SDK_VERSION} — Auto-generated TypeScript declarations */
export type NosScheme = 'light' | 'dark';
export type NosRuntimeKind = 'nos-host' | 'tauri' | 'linux' | 'web';
export type NosNotifyLevel = 'info' | 'success' | 'warning' | 'error';

export interface NosThemeState {
  theme: string;
  scheme: NosScheme;
}

export interface NosNetFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface NosNetFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
  transport: string;
}

export interface NosLocationOptions {
  precision?: 'exact' | 'coarse';
  highAccuracy?: boolean;
  timeoutMs?: number;
  maximumAgeMs?: number;
}

export interface NosLocationReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  precision: 'exact' | 'coarse';
  timestamp: number;
  source: string;
}

export interface NosLaunchIntent {
  kind: 'file' | 'deeplink';
  path?: string;
  url?: string;
  params?: Record<string, string>;
}

export interface NosKernelStatus {
  version: string;
  uptimeSec: number;
  services: number;
  processes: number;
  memoryPagesUsed: number;
  memoryPagesTotal: number;
  ipcMessages: number;
}

export interface NosClient {
  readonly version: string;
  readonly appId: string;
  readonly runtime: NosRuntimeKind;
  theme: {
    get(): Promise<NosThemeState>;
    onChange(listener: (state: NosThemeState) => void): () => void;
  };
  window: {
    setTitle(title: string): Promise<{ ok: boolean }>;
    setBadge(count: number | null): Promise<{ ok: boolean }>;
  };
  notify(message: string, level?: NosNotifyLevel): Promise<{ delivered: boolean }>;
  clipboard: {
    writeText(text: string): Promise<{ copied: boolean; length: number }>;
    readText(): Promise<{ text: string }>;
  };
  storage: {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<{ saved: boolean }>;
    remove(key: string): Promise<{ removed: boolean }>;
    keys(): Promise<string[]>;
  };
  fs: {
    readText(path: string): Promise<string>;
    writeText(path: string, content: string): Promise<{ ok: boolean; bytes: number }>;
  };
  ipc: {
    send(channel: string, payload: unknown): Promise<{ messageId: string; channel: string }>;
  };
  kernel: {
    status(): Promise<NosKernelStatus>;
  };
  net: {
    fetch(url: string, opts?: NosNetFetchOptions): Promise<NosNetFetchResult>;
    status(): Promise<{ online: boolean; effectiveType?: string | null }>;
  };
  location: {
    current(opts?: NosLocationOptions): Promise<NosLocationReading>;
  };
  intents: {
    getPending(): Promise<NosLaunchIntent | null>;
    openApp(appId: string, args?: Record<string, unknown>): Promise<{ ok: boolean }>;
  };
  tools: {
    list(): Promise<Array<{ name: string; description: string; safety: 'read' | 'write' }>>;
  };
  kore: {
    net: NosClient['net'];
    location: NosClient['location'];
    fs: NosClient['fs'];
    storage: NosClient['storage'];
    ipc: NosClient['ipc'];
    kernel: NosClient['kernel'];
  };
}

export function createNosClient(options?: { appId?: string; timeoutMs?: number }): NosClient;
export function installNosWebCompat(client?: NosClient): () => void;

declare global {
  interface Window {
    nOS?: NosClient;
  }
}
`;
}
