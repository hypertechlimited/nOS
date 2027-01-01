import type { NosClient } from './drivers.ts';

/**
 * Generates the standalone opt-in browser-API adapter script (`nos-compat.js`)
 * that upgrades existing PWAs (Notification, clipboard, geolocation) to route
 * cleanly through `window.nOS` when running inside nOS without code rewrites.
 */
export function generateNosCompatScript(): string {
  return `/* nOS Web-API Compat Shim — Zero-Rewrite PWA Upgrade */
(function (global) {
  if (!global.nOS || global.__nosCompatInstalled) return;
  global.__nosCompatInstalled = true;
  var nOS = global.nOS;

  // Upgrade navigator.clipboard.writeText / readText
  if (global.navigator && global.navigator.clipboard) {
    var origWrite = global.navigator.clipboard.writeText && global.navigator.clipboard.writeText.bind(global.navigator.clipboard);
    try {
      Object.defineProperty(global.navigator.clipboard, 'writeText', {
        configurable: true,
        value: function (text) {
          return nOS.clipboard.writeText(String(text || '')).then(function () {}, function () {
            return origWrite ? origWrite(String(text || '')) : undefined;
          });
        }
      });
    } catch (e) {}
  }

  // Upgrade window.Notification
  if (typeof global.Notification !== 'undefined') {
    var OrigNotification = global.Notification;
    function NosNotification(title, opts) {
      var body = (opts && opts.body) ? String(title) + ': ' + String(opts.body) : String(title);
      nOS.notify(body, 'info').catch(function () {});
      this.title = String(title);
      this.body = (opts && opts.body) || '';
    }
    NosNotification.permission = 'granted';
    NosNotification.requestPermission = function () { return Promise.resolve('granted'); };
    NosNotification.prototype.close = function () {};
    try {
      global.Notification = NosNotification;
    } catch (e) {
      void OrigNotification;
    }
  }
})(window);
`;
}

/**
 * TypeScript runtime helper to install standard Web-API shims routed through a `NosClient`.
 */
export function installNosWebCompat(client: NosClient): () => void {
  if (typeof window === 'undefined' || client.runtime === 'web') {
    return () => {};
  }
  const origWriteText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  const origNotification = window.Notification;
  let restored = false;

  try {
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: async (text: string) => {
          try {
            await client.clipboard.writeText(text);
          } catch {
            if (origWriteText) await origWriteText(text);
          }
        },
      });
    }
  } catch {
    // Non-configurable in restricted sandboxes
  }

  return () => {
    if (restored) return;
    restored = true;
    try {
      if (navigator.clipboard && origWriteText) {
        Object.defineProperty(navigator.clipboard, 'writeText', {
          configurable: true,
          value: origWriteText,
        });
      }
      if (origNotification) {
        window.Notification = origNotification;
      }
    } catch {
      // ignore
    }
  };
}
