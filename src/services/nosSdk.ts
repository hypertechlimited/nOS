import type { KernelCapability } from '../types/os';
import { nativeKernel } from './kernel';
import { platformHal } from './hal';
import { getNetworkSnapshot } from '../lib/nativeDevices';
import { vfsReadText, vfsWriteText } from '../lib/vfs';

export const NOS_SDK_VERSION = '2.0.0';

export interface NosSdkBridgeRequest {
  __nosSdk: true;
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface NosSdkBridgeResponse {
  __nosSdkReply: true;
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface NosSdkHostContext {
  appId: string;
  title: string;
  theme: string;
  scheme: 'light' | 'dark';
  capabilities: KernelCapability[];
  notify?: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  setTitle?: (title: string) => void;
  onLog?: (entry: { dir: 'in' | 'out' | 'err'; method: string; detail: string }) => void;
}

const APP_STORAGE_PREFIX = 'nos.sdk.kv.';

function getAppStorageKey(appId: string, key: string): string {
  return `${APP_STORAGE_PREFIX}${appId.replace(/[^a-z0-9_-]/gi, '_')}.${key}`;
}

const METHOD_CAPABILITY: Record<string, KernelCapability | null> = {
  'theme.get': null,
  'window.setTitle': null,
  'notify.send': 'notify',
  'clipboard.write': 'clipboard',
  'storage.get': 'storage',
  'storage.set': 'storage',
  'storage.remove': 'storage',
  'storage.keys': 'storage',
  'fs.readText': 'vfs:read',
  'fs.writeText': 'vfs:write',
  'ipc.send': 'ipc:send',
  'kernel.status': 'kernel:read',
  'net.fetch': 'network',
  'net.status': 'network',
  'kore.net.fetch': 'network',
  'kore.net.status': 'network',
  'location.current': 'location',
  'kore.location.current': 'location',
};

/**
 * Generates the standalone client SDK (`nos-sdk.js`) that can be embedded
 * inside any wrapped PWA or Dev Studio project to talk to the nOS host shell.
 */
export function generateNosSdkClientScript(appId = 'sandbox-app'): string {
  return `/* nOS Native SDK v${NOS_SDK_VERSION} */
(function (global) {
  var pending = new Map();
  var seq = 0;
  var themeListeners = new Set();

  function call(method, params) {
    return new Promise(function (resolve, reject) {
      if (!global.parent || global.parent === global) {
        return reject(new Error('nOS host shell not detected'));
      }
      var id = 'req-' + (++seq) + '-' + Date.now();
      var timeoutMs = Math.max(8000, Math.min(25000, Number((params && params.timeoutMs) || 0) + 4000));
      var timer = setTimeout(function () {
        pending.delete(id);
        reject(new Error('nOS SDK timeout: ' + method));
      }, timeoutMs);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      global.parent.postMessage({ __nosSdk: true, id: id, method: method, params: params || {} }, '*');
    });
  }

  global.addEventListener('message', function (ev) {
    var msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.__nosSdkReply && msg.id && pending.has(msg.id)) {
      var p = pending.get(msg.id);
      clearTimeout(p.timer);
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error || 'nOS SDK error'));
    }
    if (msg.__nosThemeSync) {
      document.documentElement.dataset.theme = msg.theme || 'liquid';
      document.documentElement.dataset.scheme = msg.scheme || 'dark';
      document.documentElement.classList.toggle('dark', msg.scheme === 'dark');
      themeListeners.forEach(function (fn) { try { fn(msg); } catch (e) {} });
    }
  });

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

  global.nOS = {
    version: '${NOS_SDK_VERSION}',
    appId: ${JSON.stringify(appId)},
    theme: {
      get: function () { return call('theme.get'); },
      onChange: function (fn) { themeListeners.add(fn); return function () { themeListeners.delete(fn); }; }
    },
    window: {
      setTitle: function (title) { return call('window.setTitle', { title: String(title || '') }); }
    },
    notify: function (message, level) {
      return call('notify.send', { message: String(message || ''), level: level || 'info' });
    },
    clipboard: {
      writeText: function (text) { return call('clipboard.write', { text: String(text || '') }); }
    },
    storage: storageModule,
    fs: fsModule,
    ipc: ipcModule,
    kernel: kernelModule,
    net: netModule,
    location: locationModule,
    kore: {
      net: netModule,
      location: locationModule,
      fs: fsModule,
      storage: storageModule,
      ipc: ipcModule,
      kernel: kernelModule
    }
  };
})(window);`;
}

/**
 * Injects the nOS SDK bootstrap script and soft theme base variables into an HTML document.
 */
export function injectNosSdkIntoHtml(
  html: string,
  opts: { appId: string; theme: string; scheme: 'light' | 'dark' }
): string {
  const script = `<script>${generateNosSdkClientScript(opts.appId)}</script>`;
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
  const attrPatch = `<script>document.documentElement.dataset.theme=${JSON.stringify(opts.theme)};document.documentElement.dataset.scheme=${JSON.stringify(opts.scheme)};document.documentElement.classList.toggle('dark',${opts.scheme === 'dark'});</script>`;

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${themeStyle}\n${script}\n${attrPatch}\n</head>`);
  }
  return `<!doctype html><html data-theme="${opts.theme}" data-scheme="${opts.scheme}" class="${opts.scheme === 'dark' ? 'dark' : ''}"><head><meta charset="utf-8">${themeStyle}${script}${attrPatch}</head><body>${html}</body></html>`;
}

/**
 * Capability-gated host dispatcher for sandboxed iframe `nOS.*` SDK requests.
 */
export async function handleNosSdkRequest(
  req: NosSdkBridgeRequest,
  ctx: NosSdkHostContext
): Promise<NosSdkBridgeResponse> {
  const { id, method, params = {} } = req;
  const requiredCap = METHOD_CAPABILITY[method];
  if (requiredCap === undefined) {
    ctx.onLog?.({ dir: 'err', method, detail: `Unknown SDK method` });
    return { __nosSdkReply: true, id, ok: false, error: `Unknown SDK method: ${method}` };
  }

  if (requiredCap !== null) {
    const allowed = ctx.capabilities.includes(requiredCap) && nativeKernel.checkCapability(ctx.appId, requiredCap);
    if (!allowed) {
      nativeKernel.recordSyscall('sys_cap_check', ctx.appId, { method, requiredCap }, 'denied', 0);
      ctx.onLog?.({ dir: 'err', method, detail: `Denied missing capability ${requiredCap}` });
      return { __nosSdkReply: true, id, ok: false, error: `Permission denied: missing "${requiredCap}" capability` };
    }
  }

  ctx.onLog?.({ dir: 'in', method, detail: JSON.stringify(params).slice(0, 120) });

  try {
    let result: unknown;
    switch (method) {
      case 'theme.get':
        result = { theme: ctx.theme, scheme: ctx.scheme };
        break;
      case 'window.setTitle':
        ctx.setTitle?.(String(params.title || ctx.title));
        result = { ok: true };
        break;
      case 'notify.send': {
        const level = (['info', 'success', 'warning', 'error'].includes(String(params.level))
          ? String(params.level)
          : 'info') as 'info' | 'success' | 'warning' | 'error';
        ctx.notify?.(String(params.message || ''), level);
        result = { delivered: true };
        break;
      }
      case 'clipboard.write': {
        const text = String(params.text || '');
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        result = { copied: true, length: text.length };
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
        if (!path.startsWith('home:/')) throw new Error('Sandbox fs access limited to home:/');
        nativeKernel.recordSyscall('sys_read', ctx.appId, { path }, 'ok', 1);
        result = await vfsReadText(path);
        break;
      }
      case 'fs.writeText': {
        const path = String(params.path || '');
        if (!path.startsWith('home:/')) throw new Error('Sandbox fs access limited to home:/');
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
          version: 'nOS-kernel 2.0',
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
      default:
        throw new Error(`Unhandled method: ${method}`);
    }
    ctx.onLog?.({ dir: 'out', method, detail: JSON.stringify(result).slice(0, 120) });
    return { __nosSdkReply: true, id, ok: true, result };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SDK bridge error';
    ctx.onLog?.({ dir: 'err', method, detail: message });
    return { __nosSdkReply: true, id, ok: false, error: message };
  }
}
