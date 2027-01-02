import type { KernelCapability } from '../types/os';
import { nativeKernel } from './kernel';
import { platformHal } from './hal';
import { privacyMonitor } from './privacyMonitor';
import { getNetworkSnapshot } from '../lib/nativeDevices';
import { vfsReadText, vfsWriteText } from '../lib/vfs';
import { MCP_TOOL_SPECS } from './mcpTools';
import {
  NOS_RPC_METHOD_MAP,
  NOS_RPC_VERSION,
  NOS_SDK_VERSION,
  normalizeIncomingBridgeMessage,
  type NosLaunchIntent,
  type NosRiskLevel,
} from '../sdk/index';
import { generateNosCompatScript } from '../sdk/compat';
import { SandboxRpcGate, type SandboxPolicy } from '../core/pluginSandbox';

export { NOS_SDK_VERSION, NOS_RPC_VERSION };

/**
 * Shared traffic gate for every SDK bridge request. Enforces payload cap,
 * per-app rate limit, and optional origin allowlist BEFORE capability
 * checks and dispatch, so untrusted hosted/plugin apps cannot exhaust the
 * host with oversized or flooding RPC traffic. Capability + consent
 * enforcement remains in `handleNosSdkRequest` below.
 */
export const nosSdkGate = new SandboxRpcGate();

/** Test/maintenance hook: clear per-app rate-limit windows. */
export function resetNosSdkGate(pluginId?: string): void {
  nosSdkGate.reset(pluginId);
}

export interface NosSdkBridgeRequest {
  __nosSdk?: true;
  jsonrpc?: '2.0';
  type?: 'nos-plugin-rpc';
  id: string;
  method: string;
  params?: Record<string, unknown>;
  nonce?: string;
}

export interface NosSdkBridgeResponse {
  __nosSdkReply: true;
  jsonrpc?: '2.0';
  type?: 'nos-plugin-reply';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export type ConsentDecision = 'once' | 'always' | 'deny';

export interface NosSdkHostContext {
  appId: string;
  title: string;
  theme: string;
  scheme: 'light' | 'dark';
  capabilities: KernelCapability[];
  expectedNonce?: string;
  /** Optional SandboxRpcGate traffic policy overrides (payload cap / rate limit / origins). */
  gateMaxPayloadBytes?: number;
  gateMaxRequestsPerMinute?: number;
  gateAllowedOrigins?: string[];
  /** Origin of the requesting frame when known (iframe postMessage hosts). */
  origin?: string;
  pendingIntent?: NosLaunchIntent | null;
  notify?: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  setTitle?: (title: string) => void;
  setBadge?: (count: number | null) => void;
  openApp?: (appId: string, args?: Record<string, unknown>) => void;
  onRequestConsent?: (req: {
    appId: string;
    appName: string;
    capability: KernelCapability;
    method: string;
    risk: NosRiskLevel;
    detail?: string;
  }) => Promise<ConsentDecision>;
  onLog?: (entry: { dir: 'in' | 'out' | 'err'; method: string; detail: string }) => void;
}

const APP_STORAGE_PREFIX = 'nos.sdk.kv.';

function getAppStorageKey(appId: string, key: string): string {
  return `${APP_STORAGE_PREFIX}${appId.replace(/[^a-z0-9_-]/gi, '_')}.${key}`;
}

export function createBridgeNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `nonce-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Generates the standalone client SDK (`nos-sdk.js`) embedded inside wrapped PWAs
 * or Dev Studio bundles. Uses MessageChannel when provided by the host shell,
 * includes a session nonce, and transparently falls back to browser APIs outside nOS.
 */
export function generateNosSdkClientScript(
  appId = 'sandbox-app',
  options?: { nonce?: string; includeCompat?: boolean }
): string {
  const nonceLiteral = JSON.stringify(options?.nonce || '');
  const compatChunk = options?.includeCompat ? `\n${generateNosCompatScript()}` : '';
  return `/* nOS Native SDK v${NOS_SDK_VERSION} (Unified JSON-RPC ${NOS_RPC_VERSION} + Web Fallback) */
(function (global) {
  var pending = new Map();
  var seq = 0;
  var themeListeners = new Set();
  var intentListeners = new Set();
  var port = null;
  var nonce = ${nonceLiteral} || global.__NOS_HOST_NONCE__ || '';
  var isHosted = Boolean((global.parent && global.parent !== global) || port);
  var fallbackPrefix = 'nos.web.' + ${JSON.stringify(appId)}.replace(/[^a-z0-9_-]/gi, '_') + '.';

  function sendEnvelope(payload) {
    if (port) {
      port.postMessage(payload);
      return true;
    }
    if (global.parent && global.parent !== global) {
      global.parent.postMessage(payload, '*');
      return true;
    }
    return false;
  }

  function webFallback(method, params) {
    var p = params || {};
    switch (method) {
      case 'sdk.handshake':
        return Promise.resolve({ version: '${NOS_SDK_VERSION}', protocol: '${NOS_RPC_VERSION}', runtime: 'web', ok: true });
      case 'theme.get': {
        var isLight = global.matchMedia && global.matchMedia('(prefers-color-scheme: light)').matches;
        return Promise.resolve({ theme: isLight ? 'paper' : 'liquid', scheme: isLight ? 'light' : 'dark' });
      }
      case 'window.setTitle':
        if (global.document) global.document.title = String(p.title || '');
        return Promise.resolve({ ok: true });
      case 'window.setBadge':
        return Promise.resolve({ ok: true });
      case 'notify.send':
        if (typeof global.Notification !== 'undefined' && global.Notification.permission === 'granted') {
          try { new global.Notification(${JSON.stringify(appId)}, { body: String(p.message || '') }); } catch (e) {}
          return Promise.resolve({ delivered: true });
        }
        console.info('[nOS web notify]', p.message || '');
        return Promise.resolve({ delivered: false });
      case 'storage.get':
        try {
          var raw = global.localStorage.getItem(fallbackPrefix + String(p.key || ''));
          return Promise.resolve(raw === null ? null : JSON.parse(raw));
        } catch (e) { return Promise.resolve(null); }
      case 'storage.set':
        try { global.localStorage.setItem(fallbackPrefix + String(p.key || ''), JSON.stringify(p.value === undefined ? null : p.value)); } catch (e) {}
        return Promise.resolve({ saved: true });
      case 'storage.remove':
        try { global.localStorage.removeItem(fallbackPrefix + String(p.key || '')); } catch (e) {}
        return Promise.resolve({ removed: true });
      case 'storage.keys':
        var keys = [];
        try {
          for (var i = 0; i < global.localStorage.length; i++) {
            var k = global.localStorage.key(i);
            if (k && k.indexOf(fallbackPrefix) === 0) keys.push(k.slice(fallbackPrefix.length));
          }
        } catch (e) {}
        return Promise.resolve(keys);
      case 'clipboard.write':
        if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
          return global.navigator.clipboard.writeText(String(p.text || '')).then(function () { return { copied: true, length: String(p.text || '').length }; });
        }
        return Promise.resolve({ copied: false, length: 0 });
      case 'net.status':
      case 'kore.net.status':
        return Promise.resolve({ online: global.navigator ? global.navigator.onLine : true });
      case 'intents.getPending':
        return Promise.resolve(null);
      case 'tools.list':
        return Promise.resolve([]);
      default:
        return Promise.reject(new Error('nOS host shell not detected for ' + method));
    }
  }

  function call(method, params) {
    if (!isHosted && !port) {
      return webFallback(method, params);
    }
    return new Promise(function (resolve, reject) {
      var id = 'req-' + (++seq) + '-' + Date.now();
      var timeoutMs = Math.max(10000, Math.min(30000, Number((params && params.timeoutMs) || 0) + 6000));
      var timer = setTimeout(function () {
        pending.delete(id);
        reject(new Error('nOS SDK timeout: ' + method));
      }, timeoutMs);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      var ok = sendEnvelope({
        jsonrpc: '${NOS_RPC_VERSION}',
        __nosSdk: true,
        id: id,
        method: method,
        params: params || {},
        nonce: nonce || undefined
      });
      if (!ok) {
        clearTimeout(timer);
        pending.delete(id);
        webFallback(method, params).then(resolve, reject);
      }
    });
  }

  function onMessage(ev) {
    var msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.__nosPortInit && ev.ports && ev.ports[0]) {
      port = ev.ports[0];
      isHosted = true;
      if (msg.nonce) nonce = String(msg.nonce);
      port.onmessage = onMessage;
      return;
    }
    if ((msg.__nosSdkReply || msg.jsonrpc === '2.0') && msg.id && pending.has(String(msg.id))) {
      var p = pending.get(String(msg.id));
      clearTimeout(p.timer);
      pending.delete(String(msg.id));
      if (msg.error) p.reject(new Error(typeof msg.error === 'string' ? msg.error : (msg.error.message || 'nOS SDK error')));
      else if (msg.ok === false) p.reject(new Error('nOS SDK error'));
      else p.resolve(msg.result);
    }
    if (msg.__nosThemeSync) {
      document.documentElement.dataset.theme = msg.theme || 'liquid';
      document.documentElement.dataset.scheme = msg.scheme || 'dark';
      document.documentElement.classList.toggle('dark', msg.scheme === 'dark');
      themeListeners.forEach(function (fn) { try { fn(msg); } catch (e) {} });
    }
    if (msg.__nosIntent && msg.intent) {
      intentListeners.forEach(function (fn) { try { fn(msg.intent); } catch (e) {} });
    }
  }

  global.addEventListener('message', onMessage);

  var netModule = {
    fetch: function (url, opts) {
      var o = opts || {};
      return call('kore.net.fetch', {
        url: String(url || ''),
        method: o.method || 'GET',
        headers: o.headers || undefined,
        body: o.body !== undefined ? String(o.body) : undefined,
        timeoutMs: o.timeoutMs
      });
    },
    status: function () { return call('kore.net.status'); }
  };

  var locationModule = {
    current: function (opts) {
      var o = opts || {};
      return call('kore.location.current', {
        precision: o.precision === 'coarse' ? 'coarse' : 'exact',
        highAccuracy: Boolean(o.highAccuracy),
        timeoutMs: o.timeoutMs,
        maximumAgeMs: o.maximumAgeMs
      });
    }
  };

  var fsModule = {
    readText: function (path) { return call('fs.readText', { path: String(path) }); },
    writeText: function (path, content) { return call('fs.writeText', { path: String(path), content: String(content) }); }
  };

  var storageModule = {
    get: function (key) { return call('storage.get', { key: String(key) }); },
    set: function (key, value) { return call('storage.set', { key: String(key), value: value }); },
    remove: function (key) { return call('storage.remove', { key: String(key) }); },
    keys: function () { return call('storage.keys'); }
  };

  var ipcModule = {
    send: function (channel, payload) { return call('ipc.send', { channel: String(channel), payload: payload }); }
  };

  var kernelModule = {
    status: function () { return call('kernel.status'); }
  };

  var intentsModule = {
    getPending: function () { return call('intents.getPending'); },
    openApp: function (targetAppId, args) { return call('intents.openUrl', { appId: String(targetAppId || ''), args: args || {} }); },
    onOpen: function (fn) { intentListeners.add(fn); return function () { intentListeners.delete(fn); }; }
  };

  var toolsModule = {
    list: function () { return call('tools.list'); }
  };

  global.nOS = {
    version: '${NOS_SDK_VERSION}',
    protocol: '${NOS_RPC_VERSION}',
    appId: ${JSON.stringify(appId)},
    runtime: isHosted ? 'nos-host' : 'web',
    handshake: function () { return call('sdk.handshake'); },
    theme: {
      get: function () { return call('theme.get'); },
      onChange: function (fn) { themeListeners.add(fn); return function () { themeListeners.delete(fn); }; }
    },
    window: {
      setTitle: function (title) { return call('window.setTitle', { title: String(title || '') }); },
      setBadge: function (count) { return call('window.setBadge', { count: count === null ? null : Number(count || 0) }); }
    },
    notify: function (message, level) {
      return call('notify.send', { message: String(message || ''), level: level || 'info' });
    },
    clipboard: {
      writeText: function (text) { return call('clipboard.write', { text: String(text || '') }); },
      readText: function () { return call('clipboard.read'); }
    },
    storage: storageModule,
    fs: fsModule,
    ipc: ipcModule,
    kernel: kernelModule,
    net: netModule,
    location: locationModule,
    intents: intentsModule,
    tools: toolsModule,
    kore: {
      net: netModule,
      location: locationModule,
      fs: fsModule,
      storage: storageModule,
      ipc: ipcModule,
      kernel: kernelModule
    }
  };
})(window);${compatChunk}`;
}

/**
 * Injects the nOS SDK bootstrap script and soft theme base variables into an HTML document.
 */
export function injectNosSdkIntoHtml(
  html: string,
  opts: { appId: string; theme: string; scheme: 'light' | 'dark'; nonce?: string; includeCompat?: boolean }
): string {
  const script = `<script>${generateNosSdkClientScript(opts.appId, { nonce: opts.nonce, includeCompat: opts.includeCompat })}</script>`;
  const themeStyle = `<style id="nos-sdk-theme">
:root { color-scheme: ${opts.scheme}; }
:root[data-scheme="light"] {
  --nos-bg: #f4f6fa;
  --nos-surface: rgba(255,255,255,0.88);
  --nos-text: #1c2433;
  --nos-muted: #5b687e;
  --nos-border: rgba(28,36,51,0.10);
  --nos-primary: #2f6fde;
}
:root[data-scheme="dark"] {
  --nos-bg: #121722;
  --nos-surface: rgba(28,35,50,0.85);
  --nos-text: #e8edf6;
  --nos-muted: #98a6bd;
  --nos-border: rgba(232,237,246,0.10);
  --nos-primary: #5b9bff;
}
body { background: var(--nos-bg); color: var(--nos-text); transition: background 180ms ease, color 180ms ease; }
</style>`;
  const attrPatch = `<script>document.documentElement.dataset.theme=${JSON.stringify(opts.theme)};document.documentElement.dataset.scheme=${JSON.stringify(opts.scheme)};document.documentElement.dataset.nosHost='1';document.documentElement.dataset.nosAppId=${JSON.stringify(opts.appId)};document.documentElement.classList.toggle('dark',${opts.scheme === 'dark'});</script>`;

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${themeStyle}\n${script}\n${attrPatch}\n</head>`);
  }
  return `<!doctype html><html data-theme="${opts.theme}" data-scheme="${opts.scheme}" data-nos-host="1" data-nos-app-id="${opts.appId}" class="${opts.scheme === 'dark' ? 'dark' : ''}"><head><meta charset="utf-8">${themeStyle}${script}${attrPatch}</head><body>${html}</body></html>`;
}

export function formatBridgeReply(
  envelope: 'jsonrpc' | 'legacy-sdk' | 'legacy-plugin',
  id: string,
  ok: boolean,
  result?: unknown,
  error?: string
): NosSdkBridgeResponse {
  if (envelope === 'legacy-plugin') {
    return {
      __nosSdkReply: true,
      type: 'nos-plugin-reply',
      id,
      ok,
      result,
      error,
    };
  }
  return {
    __nosSdkReply: true,
    jsonrpc: '2.0',
    id,
    ok,
    ...(ok ? { result } : { error }),
  };
}

/**
 * Unified capability-gated host dispatcher for JSON-RPC 2.0, `__nosSdk`, and `nos-plugin-rpc`.
 */
export async function handleNosSdkRequest(
  rawReq: NosSdkBridgeRequest | unknown,
  ctx: NosSdkHostContext
): Promise<NosSdkBridgeResponse> {
  const normalized = normalizeIncomingBridgeMessage(rawReq);
  if (!normalized) {
    return { __nosSdkReply: true, id: 'unknown', ok: false, error: 'Malformed SDK request envelope' };
  }

  const { envelope, id, method, params, nonce } = normalized;

  // 0. Traffic gate: payload cap + per-app rate limit + origin allowlist.
  // Runs before nonce/capability/dispatch so abusive traffic is rejected
  // cheaply and counted per appId.
  const gatePolicy: SandboxPolicy = {
    pluginId: ctx.appId,
    grantedCapabilities: [],
    allowedOrigins: ctx.gateAllowedOrigins,
    maxPayloadBytes: ctx.gateMaxPayloadBytes,
    maxRequestsPerMinute: ctx.gateMaxRequestsPerMinute,
  };
  const gateVerdict = nosSdkGate.checkTraffic(rawReq, gatePolicy, { origin: ctx.origin });
  if (gateVerdict && !gateVerdict.ok) {
    nativeKernel.recordSyscall('sys_cap_check', ctx.appId, { method, reason: gateVerdict.code }, 'denied', 0);
    ctx.onLog?.({ dir: 'err', method, detail: `Gate denied (${gateVerdict.code}): ${gateVerdict.reason}` });
    return formatBridgeReply(envelope, id, false, undefined, gateVerdict.reason);
  }

  // Enforce session nonce when configured on the host bridge (allow handshake to establish/verify)
  if (ctx.expectedNonce && method !== 'sdk.handshake' && nonce && nonce !== ctx.expectedNonce) {
    nativeKernel.recordSyscall('sys_cap_check', ctx.appId, { method, reason: 'invalid-nonce' }, 'denied', 0);
    ctx.onLog?.({ dir: 'err', method, detail: 'Denied invalid session nonce' });
    return formatBridgeReply(envelope, id, false, undefined, 'Invalid bridge session nonce');
  }

  const spec = NOS_RPC_METHOD_MAP[method];
  if (!spec) {
    ctx.onLog?.({ dir: 'err', method, detail: 'Unknown SDK method' });
    return formatBridgeReply(envelope, id, false, undefined, `Unknown SDK method: ${method}`);
  }

  const requiredCap = spec.capability;
  if (requiredCap !== null) {
    let allowed = ctx.capabilities.includes(requiredCap) && nativeKernel.checkCapability(ctx.appId, requiredCap);
    if (!allowed && ctx.onRequestConsent) {
      const detail =
        typeof params.path === 'string'
          ? params.path
          : typeof params.url === 'string'
          ? params.url
          : typeof params.message === 'string'
          ? params.message.slice(0, 80)
          : undefined;
      const decision = await ctx.onRequestConsent({
        appId: ctx.appId,
        appName: ctx.title,
        capability: requiredCap,
        method,
        risk: spec.risk,
        detail,
      });
      if (decision === 'always') {
        nativeKernel.grantCapabilities(ctx.appId, [requiredCap]);
        allowed = true;
      } else if (decision === 'once') {
        allowed = true;
      }
    }
    if (!allowed) {
      nativeKernel.recordSyscall('sys_cap_check', ctx.appId, { method, requiredCap }, 'denied', 0);
      ctx.onLog?.({ dir: 'err', method, detail: `Denied missing capability ${requiredCap}` });
      return formatBridgeReply(
        envelope,
        id,
        false,
        undefined,
        `Permission denied: missing "${requiredCap}" capability`
      );
    }
  }

  ctx.onLog?.({ dir: 'in', method, detail: JSON.stringify(params).slice(0, 120) });

  try {
    let result: unknown;
    switch (method) {
      case 'sdk.handshake':
        result = {
          version: NOS_SDK_VERSION,
          protocol: NOS_RPC_VERSION,
          appId: ctx.appId,
          runtime: 'nos-host',
          capabilities: ctx.capabilities,
        };
        break;
      case 'theme.get':
        result = { theme: ctx.theme, scheme: ctx.scheme };
        break;
      case 'window.setTitle':
        ctx.setTitle?.(String(params.title || ctx.title));
        result = { ok: true };
        break;
      case 'window.setBadge': {
        const raw = params.count;
        const count = raw === null || raw === undefined ? null : Math.max(0, Math.min(999, Math.round(Number(raw) || 0)));
        ctx.setBadge?.(count);
        result = { ok: true, count };
        break;
      }
      case 'notify.send': {
        const level = (['info', 'success', 'warning', 'error'].includes(String(params.level))
          ? String(params.level)
          : 'info') as 'info' | 'success' | 'warning' | 'error';
        ctx.notify?.(String(params.message || '').slice(0, 240), level);
        result = { delivered: true };
        break;
      }
      case 'clipboard.write': {
        const text = String(params.text || '');
        if (privacyMonitor.isBlocked('clipboard')) {
          privacyMonitor.recordBlockedAttempt('clipboard', ctx.appId, 'SDK clipboard write blocked by Security');
          throw new Error('Clipboard access is blocked in Security settings.');
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        privacyMonitor.recordPulse('clipboard', ctx.appId, `Copied ${text.length} chars`, 2200);
        result = { copied: true, length: text.length };
        break;
      }
      case 'clipboard.read': {
        if (privacyMonitor.isBlocked('clipboard')) {
          privacyMonitor.recordBlockedAttempt('clipboard', ctx.appId, 'SDK clipboard read blocked by Security');
          throw new Error('Clipboard access is blocked in Security settings.');
        }
        let text = '';
        if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
          text = await navigator.clipboard.readText();
        }
        privacyMonitor.recordPulse('clipboard', ctx.appId, 'Read host clipboard', 2200);
        result = { text };
        break;
      }
      case 'storage.get': {
        const raw = localStorage.getItem(getAppStorageKey(ctx.appId, String(params.key || '')));
        result = raw === null ? null : JSON.parse(raw);
        break;
      }
      case 'storage.set': {
        const key = getAppStorageKey(ctx.appId, String(params.key || ''));
        localStorage.setItem(key, JSON.stringify(params.value ?? null));
        result = { saved: true };
        break;
      }
      case 'storage.remove':
        localStorage.removeItem(getAppStorageKey(ctx.appId, String(params.key || '')));
        result = { removed: true };
        break;
      case 'storage.keys': {
        const prefix = `${APP_STORAGE_PREFIX}${ctx.appId.replace(/[^a-z0-9_-]/gi, '_')}.`;
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith(prefix)) keys.push(k.slice(prefix.length));
        }
        result = keys;
        break;
      }
      case 'fs.readText': {
        const path = String(params.path || '');
        if (!path.startsWith('home:/') && !path.startsWith('opfs:/')) {
          throw new Error('Sandbox fs access limited to home:/ or opfs:/');
        }
        nativeKernel.recordSyscall('sys_read', ctx.appId, { path }, 'ok', 1);
        result = await vfsReadText(path);
        break;
      }
      case 'fs.writeText': {
        const path = String(params.path || '');
        if (!path.startsWith('home:/') && !path.startsWith('opfs:/')) {
          throw new Error('Sandbox fs access limited to home:/ or opfs:/');
        }
        const content = String(params.content ?? '');
        await vfsWriteText(path, content);
        nativeKernel.recordSyscall('sys_write', ctx.appId, { path, bytes: content.length }, 'ok', 1);
        result = { ok: true, bytes: content.length };
        break;
      }
      case 'ipc.send': {
        const channel = String(params.channel || 'sdk.events');
        const msg = nativeKernel.sendIpc(channel, ctx.appId, params.payload ?? {});
        result = { messageId: msg.id, channel: msg.channel };
        break;
      }
      case 'kernel.status': {
        const mem = nativeKernel.getMemoryStats();
        result = {
          version: 'nOS-kernel 2.1',
          uptimeSec: Math.round(nativeKernel.getUptimeMs() / 1000),
          services: nativeKernel.getServices().length,
          processes: nativeKernel.getProcesses().length,
          memoryPagesUsed: mem.usedPages,
          memoryPagesTotal: mem.totalPages,
          ipcMessages: nativeKernel.getIpcHistory().length,
        };
        break;
      }
      case 'net.status':
      case 'kore.net.status': {
        result = getNetworkSnapshot();
        break;
      }
      case 'net.fetch':
      case 'kore.net.fetch': {
        const targetUrl = String(params.url || '');
        const res = await platformHal.network.fetch(targetUrl, {
          method: typeof params.method === 'string' ? params.method : 'GET',
          headers:
            params.headers && typeof params.headers === 'object' && !Array.isArray(params.headers)
              ? (params.headers as Record<string, string>)
              : undefined,
          body: typeof params.body === 'string' ? params.body : undefined,
          timeoutMs: typeof params.timeoutMs === 'number' ? params.timeoutMs : undefined,
        });
        nativeKernel.recordSyscall(
          'sys_open',
          ctx.appId,
          { module: 'kore.net', url: res.finalUrl, status: res.status, transport: res.transport },
          res.ok ? 'ok' : 'error',
          res.elapsedMs
        );
        result = res;
        break;
      }
      case 'location.current':
      case 'kore.location.current': {
        const precision = params.precision === 'coarse' ? 'coarse' : 'exact';
        const reading = await platformHal.location.getCurrentPosition({
          precision,
          highAccuracy: Boolean(params.highAccuracy),
          timeoutMs: typeof params.timeoutMs === 'number' ? params.timeoutMs : undefined,
          maximumAgeMs: typeof params.maximumAgeMs === 'number' ? params.maximumAgeMs : undefined,
        });
        nativeKernel.recordSyscall(
          'sys_read',
          ctx.appId,
          { module: 'kore.location', precision: reading.precision, source: reading.source },
          'ok',
          1
        );
        result = reading;
        break;
      }
      case 'intents.getPending':
        result = ctx.pendingIntent ?? null;
        break;
      case 'intents.openUrl': {
        const targetAppId = String(params.appId || '').trim();
        if (!targetAppId) throw new Error('Target appId is required.');
        ctx.openApp?.(targetAppId, params.args && typeof params.args === 'object' ? (params.args as Record<string, unknown>) : undefined);
        result = { ok: true };
        break;
      }
      case 'tools.list':
        result = MCP_TOOL_SPECS.map((t) => ({
          name: t.name,
          description: t.description,
          safety: t.safety,
        }));
        break;
      default:
        throw new Error(`Unhandled method: ${method}`);
    }
    ctx.onLog?.({ dir: 'out', method, detail: JSON.stringify(result).slice(0, 120) });
    return formatBridgeReply(envelope, id, true, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SDK bridge error';
    ctx.onLog?.({ dir: 'err', method, detail: message });
    return formatBridgeReply(envelope, id, false, undefined, message);
  }
}
