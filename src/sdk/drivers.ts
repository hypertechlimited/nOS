import { NOS_RPC_VERSION, NOS_SDK_VERSION, type NosJsonRpcResponse } from './protocol.ts';

export type NosRuntimeKind = 'nos-host' | 'tauri' | 'linux' | 'web';
export type NosScheme = 'light' | 'dark';
export type NosNotifyLevel = 'info' | 'success' | 'warning' | 'error';

export interface NosThemeState {
  theme: string;
  scheme: NosScheme;
}

export interface NosLaunchIntent {
  kind: 'file' | 'deeplink';
  path?: string;
  url?: string;
  params?: Record<string, string>;
}

export interface NosNetFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface NosClientOptions {
  appId?: string;
  timeoutMs?: number;
}

export interface NosRuntimeDriver {
  readonly kind: NosRuntimeKind;
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  onThemeChange(listener: (state: NosThemeState) => void): () => void;
  dispose?(): void;
}

export function detectNosRuntime(): NosRuntimeKind {
  if (typeof window === 'undefined') return 'web';
  const g = globalThis as {
    __TAURI_INTERNALS__?: { invoke?: unknown };
    __NOS_LINUX_SESSION__?: boolean;
    __NOS_HOST_NONCE__?: string;
    __NOS_PORT__?: MessagePort;
  };
  if (g.__NOS_PORT__ || g.__NOS_HOST_NONCE__) return 'nos-host';
  if (window.parent && window.parent !== window && document.documentElement.dataset.nosHost === '1') {
    return 'nos-host';
  }
  if (g.__NOS_LINUX_SESSION__) return 'linux';
  if (g.__TAURI_INTERNALS__ && typeof g.__TAURI_INTERNALS__.invoke === 'function') return 'tauri';
  return 'web';
}

/**
 * Pure Web / PWA fallback driver so any app built with `@nos/sdk` runs identically
 * on standard browsers without requiring the nOS host shell.
 */
export function createWebFallbackDriver(appId = 'web-app'): NosRuntimeDriver {
  const prefix = `nos.web.${appId.replace(/[^a-z0-9_-]/gi, '_')}.`;
  const themeListeners = new Set<(state: NosThemeState) => void>();
  let channel: BroadcastChannel | null = null;
  let mediaCleanup: (() => void) | null = null;

  const getScheme = (): NosScheme => {
    if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  };

  const getChannel = () => {
    if (channel) return channel;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`nos.ipc.${appId}`);
    }
    return channel;
  };

  return {
    kind: 'web',
    onThemeChange(listener) {
      themeListeners.add(listener);
      if (!mediaCleanup && typeof window !== 'undefined' && window.matchMedia) {
        const mq = window.matchMedia('(prefers-color-scheme: light)');
        const handler = () => {
          const state: NosThemeState = { theme: mq.matches ? 'paper' : 'liquid', scheme: mq.matches ? 'light' : 'dark' };
          themeListeners.forEach((fn) => fn(state));
        };
        mq.addEventListener?.('change', handler);
        mediaCleanup = () => mq.removeEventListener?.('change', handler);
      }
      return () => {
        themeListeners.delete(listener);
      };
    },
    async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      switch (method) {
        case 'sdk.handshake':
          return { version: NOS_SDK_VERSION, protocol: NOS_RPC_VERSION, runtime: 'web', ok: true } as T;
        case 'theme.get': {
          const scheme = getScheme();
          return { theme: scheme === 'light' ? 'paper' : 'liquid', scheme } as T;
        }
        case 'window.setTitle':
          if (typeof document !== 'undefined') document.title = String(params.title || '');
          return { ok: true } as T;
        case 'window.setBadge':
          if (typeof navigator !== 'undefined' && 'setAppBadge' in navigator) {
            const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
            const count = Number(params.count);
            if (count > 0) await nav.setAppBadge?.(count).catch(() => {});
            else await nav.clearAppBadge?.().catch(() => {});
          }
          return { ok: true } as T;
        case 'notify.send': {
          const msg = String(params.message || '');
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(appId, { body: msg });
            return { delivered: true } as T;
          }
          console.info(`[nOS web fallback notify:${String(params.level || 'info')}]`, msg);
          return { delivered: false } as T;
        }
        case 'clipboard.write': {
          const text = String(params.text || '');
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
          }
          return { copied: true, length: text.length } as T;
        }
        case 'clipboard.read': {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
            const text = await navigator.clipboard.readText();
            return { text } as T;
          }
          return { text: '' } as T;
        }
        case 'storage.get': {
          if (typeof localStorage === 'undefined') return null as T;
          const raw = localStorage.getItem(prefix + String(params.key || ''));
          return (raw === null ? null : JSON.parse(raw)) as T;
        }
        case 'storage.set':
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(prefix + String(params.key || ''), JSON.stringify(params.value ?? null));
          }
          return { saved: true } as T;
        case 'storage.remove':
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(prefix + String(params.key || ''));
          }
          return { removed: true } as T;
        case 'storage.keys': {
          if (typeof localStorage === 'undefined') return [] as T;
          const keys: string[] = [];
          for (let i = 0; i < localStorage.length; i += 1) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) keys.push(k.slice(prefix.length));
          }
          return keys as T;
        }
        case 'fs.readText': {
          if (typeof localStorage === 'undefined') return '' as T;
          return (localStorage.getItem(`${prefix}fs:${String(params.path || '')}`) ?? '') as T;
        }
        case 'fs.writeText': {
          const content = String(params.content ?? '');
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(`${prefix}fs:${String(params.path || '')}`, content);
          }
          return { ok: true, bytes: content.length } as T;
        }
        case 'ipc.send': {
          const ch = getChannel();
          const id = `web-ipc-${Date.now()}`;
          ch?.postMessage({ id, channel: String(params.channel || 'default'), payload: params.payload });
          return { messageId: id, channel: String(params.channel || 'default') } as T;
        }
        case 'kernel.status':
          return {
            version: 'web-fallback',
            uptimeSec: Math.round(typeof performance !== 'undefined' ? performance.now() / 1000 : 0),
            services: 0,
            processes: 1,
            memoryPagesUsed: 0,
            memoryPagesTotal: 0,
            ipcMessages: 0,
          } as T;
        case 'net.status':
        case 'kore.net.status':
          return { online: typeof navigator !== 'undefined' ? navigator.onLine : true, effectiveType: null } as T;
        case 'net.fetch':
        case 'kore.net.fetch': {
          const started = Date.now();
          const url = String(params.url || '');
          const res = await fetch(url, {
            method: typeof params.method === 'string' ? params.method : 'GET',
            headers:
              params.headers && typeof params.headers === 'object'
                ? (params.headers as Record<string, string>)
                : undefined,
            body: typeof params.body === 'string' ? params.body : undefined,
          });
          const body = await res.text();
          const headers: Record<string, string> = {};
          res.headers.forEach((v, k) => { headers[k] = v; });
          return {
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
            finalUrl: res.url || url,
            headers,
            body,
            elapsedMs: Date.now() - started,
            transport: 'browser-fetch',
          } as T;
        }
        case 'location.current':
        case 'kore.location.current': {
          if (typeof navigator === 'undefined' || !navigator.geolocation) {
            throw new Error('Geolocation unavailable in this runtime.');
          }
          const precision = params.precision === 'coarse' ? 'coarse' : 'exact';
          return await new Promise<T>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const lat = precision === 'coarse' ? Math.round(pos.coords.latitude * 100) / 100 : pos.coords.latitude;
                const lon = precision === 'coarse' ? Math.round(pos.coords.longitude * 100) / 100 : pos.coords.longitude;
                resolve({
                  latitude: lat,
                  longitude: lon,
                  accuracyMeters: precision === 'coarse' ? Math.max(1100, pos.coords.accuracy) : pos.coords.accuracy,
                  precision,
                  timestamp: pos.timestamp,
                  source: 'browser-geolocation',
                } as T);
              },
              (err) => reject(new Error(err.message)),
              {
                enableHighAccuracy: Boolean(params.highAccuracy),
                timeout: typeof params.timeoutMs === 'number' ? params.timeoutMs : 10000,
              }
            );
          });
        }
        case 'intents.getPending':
          return null as T;
        case 'intents.openUrl':
          return { ok: false } as T;
        case 'tools.list':
          return [] as T;
        default:
          throw new Error(`Unsupported method in web fallback: ${method}`);
      }
    },
    dispose() {
      channel?.close();
      channel = null;
      mediaCleanup?.();
      mediaCleanup = null;
    },
  };
}

/**
 * Nonce-verified `MessageChannel` / `postMessage` driver used inside the nOS host shell.
 */
export function createNosHostDriver(timeoutMs = 15000): NosRuntimeDriver {
  let seq = 0;
  let port: MessagePort | null = (globalThis as { __NOS_PORT__?: MessagePort }).__NOS_PORT__ || null;
  const nonce: string | undefined = (globalThis as { __NOS_HOST_NONCE__?: string }).__NOS_HOST_NONCE__;
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const themeListeners = new Set<(state: NosThemeState) => void>();

  const handleMessage = (ev: MessageEvent) => {
    const data = ev.data as Record<string, unknown> | undefined;
    if (!data || typeof data !== 'object') return;
    if (data.__nosPortInit && ev.ports?.[0]) {
      port = ev.ports[0];
      port.onmessage = handleMessage;
      return;
    }
    if (data.__nosThemeSync) {
      const state: NosThemeState = {
        theme: String(data.theme || 'liquid'),
        scheme: data.scheme === 'light' ? 'light' : 'dark',
      };
      document.documentElement.dataset.theme = state.theme;
      document.documentElement.dataset.scheme = state.scheme;
      document.documentElement.classList.toggle('dark', state.scheme === 'dark');
      themeListeners.forEach((fn) => fn(state));
      return;
    }
    // Accept JSON-RPC 2.0 or legacy __nosSdkReply
    if ((data.jsonrpc === '2.0' || data.__nosSdkReply) && data.id !== undefined) {
      const id = String(data.id);
      const entry = pending.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(id);
      if (data.jsonrpc === '2.0') {
        const rpc = data as unknown as NosJsonRpcResponse;
        if (rpc.error) entry.reject(new Error(rpc.error.message || 'nOS RPC error'));
        else entry.resolve(rpc.result);
      } else if (data.ok) {
        entry.resolve(data.result);
      } else {
        entry.reject(new Error(String(data.error || 'nOS SDK error')));
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('message', handleMessage);
    if (port) port.onmessage = handleMessage;
  }

  return {
    kind: 'nos-host',
    onThemeChange(listener) {
      themeListeners.add(listener);
      return () => themeListeners.delete(listener);
    },
    call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const id = `nos-${++seq}-${Date.now()}`;
        const ms = Math.max(timeoutMs, Number(params.timeoutMs || 0) + 4000);
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`nOS SDK timeout: ${method}`));
        }, ms);
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });

        const payload = { jsonrpc: '2.0' as const, id, method, params, nonce };
        if (port) {
          port.postMessage(payload);
        } else if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
        } else {
          clearTimeout(timer);
          pending.delete(id);
          reject(new Error('nOS host shell not detected'));
        }
      });
    },
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', handleMessage);
      }
      pending.forEach((p) => clearTimeout(p.timer));
      pending.clear();
    },
  };
}

export function createNosClient(options: NosClientOptions = {}) {
  const appId = options.appId || (typeof document !== 'undefined' ? document.documentElement.dataset.nosAppId : undefined) || 'nos-app';
  const runtime = detectNosRuntime();
  const driver: NosRuntimeDriver =
    runtime === 'nos-host' ? createNosHostDriver(options.timeoutMs) : createWebFallbackDriver(appId);

  const net = {
    fetch: (url: string, opts?: NosNetFetchOptions) =>
      driver.call('kore.net.fetch', { url, ...(opts || {}) }),
    status: () => driver.call<{ online: boolean; effectiveType?: string | null }>('kore.net.status'),
  };
  const location = {
    current: (opts?: { precision?: 'exact' | 'coarse'; highAccuracy?: boolean; timeoutMs?: number; maximumAgeMs?: number }) =>
      driver.call('kore.location.current', opts || {}),
  };
  const fs = {
    readText: (path: string) => driver.call<string>('fs.readText', { path }),
    writeText: (path: string, content: string) =>
      driver.call<{ ok: boolean; bytes: number }>('fs.writeText', { path, content }),
  };
  const storage = {
    get: <T = unknown>(key: string) => driver.call<T | null>('storage.get', { key }),
    set: (key: string, value: unknown) => driver.call<{ saved: boolean }>('storage.set', { key, value }),
    remove: (key: string) => driver.call<{ removed: boolean }>('storage.remove', { key }),
    keys: () => driver.call<string[]>('storage.keys'),
  };
  const ipc = {
    send: (channel: string, payload: unknown) =>
      driver.call<{ messageId: string; channel: string }>('ipc.send', { channel, payload }),
  };
  const kernel = {
    status: () => driver.call('kernel.status'),
  };

  return {
    version: NOS_SDK_VERSION,
    appId,
    runtime: driver.kind,
    handshake: () => driver.call('sdk.handshake'),
    theme: {
      get: () => driver.call<NosThemeState>('theme.get'),
      onChange: (listener: (state: NosThemeState) => void) => driver.onThemeChange(listener),
    },
    window: {
      setTitle: (title: string) => driver.call<{ ok: boolean }>('window.setTitle', { title }),
      setBadge: (count: number | null) => driver.call<{ ok: boolean }>('window.setBadge', { count }),
    },
    notify: (message: string, level: NosNotifyLevel = 'info') =>
      driver.call<{ delivered: boolean }>('notify.send', { message, level }),
    clipboard: {
      writeText: (text: string) => driver.call<{ copied: boolean; length: number }>('clipboard.write', { text }),
      readText: () => driver.call<{ text: string }>('clipboard.read'),
    },
    storage,
    fs,
    ipc,
    kernel,
    net,
    location,
    intents: {
      getPending: () => driver.call<NosLaunchIntent | null>('intents.getPending'),
      openApp: (targetAppId: string, args?: Record<string, unknown>) =>
        driver.call<{ ok: boolean }>('intents.openUrl', { appId: targetAppId, args }),
    },
    tools: {
      list: () => driver.call<Array<{ name: string; description: string; safety: 'read' | 'write' }>>('tools.list'),
    },
    kore: { net, location, fs, storage, ipc, kernel },
    dispose: () => driver.dispose?.(),
  };
}

export type NosClient = ReturnType<typeof createNosClient>;
