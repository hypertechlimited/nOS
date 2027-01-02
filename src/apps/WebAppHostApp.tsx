import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Code2,
  ExternalLink,
  Globe,
  RefreshCw,
  Shield,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import type { AppRuntimeProps, KernelCapability, WrappedPwaPackage } from '../types/os';
import { isLightTheme } from '../lib/themes';
import { STORE_CAPABILITY_TAGS } from '../lib/storeCatalog';
import { nativeKernel } from '../services/kernel';
import { pwaStore } from '../services/pwaStore';
import {
  createBridgeNonce,
  handleNosSdkRequest,
  injectNosSdkIntoHtml,
  type ConsentDecision,
  type NosSdkBridgeRequest,
} from '../services/nosSdk';
import {
  CapabilityConsentModal,
  type CapabilityConsentRequest,
} from '../components/shell/CapabilityConsentModal';
import type { NosLaunchIntent } from '../sdk/index';
import { SandboxRpcGate } from '../core/pluginSandbox';

export const WebAppHostApp: React.FC<AppRuntimeProps> = ({
  args,
  settings,
  notify,
  openApp,
  onTitleChange,
}) => {
  const [pkg, setPkg] = useState<WrappedPwaPackage | undefined>(() =>
    args?.webappPkgId ? pwaStore.get(args.webappPkgId) : pwaStore.list()[0]
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [permsOpen, setPermsOpen] = useState(false);
  const [badgeCount, setBadgeCount] = useState<number | null>(null);
  const [bundleBlobUrl, setBundleBlobUrl] = useState<string | null>(null);
  const [consentReq, setConsentReq] = useState<CapabilityConsentRequest | null>(null);
  const consentResolverRef = useRef<((decision: ConsentDecision) => void) | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const portRef = useRef<MessagePort | null>(null);
  const nonceRef = useRef<string>(createBridgeNonce());
  const rpcGateRef = useRef<SandboxRpcGate>(new SandboxRpcGate());
  const scheme: 'light' | 'dark' = isLightTheme(settings.theme) ? 'light' : 'dark';

  const pendingIntent: NosLaunchIntent | null = useMemo(() => {
    if (args?.openFilePath) {
      return { kind: 'file', path: String(args.openFilePath) };
    }
    return null;
  }, [args?.openFilePath]);

  useEffect(() => {
    const sync = () => {
      const id = args?.webappPkgId;
      setPkg(id ? pwaStore.get(id) : pwaStore.list()[0]);
    };
    sync();
    return pwaStore.subscribe(sync);
  }, [args?.webappPkgId]);

  useEffect(() => {
    if (pkg?.name) onTitleChange?.(pkg.name);
  }, [pkg?.name, onTitleChange]);

  // Build offline fallback HTML blob when a multi-file bundle isn't server-hosted
  useEffect(() => {
    if (!pkg || pkg.mode !== 'bundle' || pkg.serverHosted) {
      setBundleBlobUrl(null);
      return;
    }
    let revokedUrl: string | null = null;
    let active = true;
    void (async () => {
      const files = await pwaStore.getBundleFiles(pkg.id);
      if (!active) return;
      const entry =
        files.find((f) => f.path === (pkg.entryPoint || 'index.html')) ||
        files.find((f) => f.path.endsWith('index.html'));
      if (!entry) {
        setBundleBlobUrl(null);
        return;
      }
      const rawHtml = new TextDecoder('utf-8').decode(entry.data);
      const patched = injectNosSdkIntoHtml(rawHtml, {
        appId: pkg.id,
        theme: settings.theme,
        scheme,
        nonce: nonceRef.current,
        includeCompat: Boolean(pkg.compatShim),
      });
      const blob = new Blob([patched], { type: 'text/html;charset=utf-8' });
      revokedUrl = URL.createObjectURL(blob);
      setBundleBlobUrl(revokedUrl);
    })();
    return () => {
      active = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [pkg, settings.theme, scheme, reloadKey]);

  // Request interactive runtime permission via in-OS modal (never window.confirm)
  const requestConsent = useCallback((req: CapabilityConsentRequest): Promise<ConsentDecision> => {
    return new Promise((resolve) => {
      consentResolverRef.current = resolve;
      setConsentReq(req);
    });
  }, []);

  const handleConsentDecision = useCallback(
    (decision: ConsentDecision) => {
      const current = consentReq;
      setConsentReq(null);
      if (decision === 'always' && current && pkg) {
        const nextCaps = Array.from(new Set([...(pkg.capabilities || []), current.capability]));
        nativeKernel.grantCapabilities(pkg.id, [current.capability]);
        pwaStore.install({ ...pkg, capabilities: nextCaps });
      }
      consentResolverRef.current?.(decision);
      consentResolverRef.current = null;
    },
    [consentReq, pkg]
  );

  // Dispatch bridge messages from either MessagePort or fallback postMessage
  const dispatchBridge = useCallback(
    async (
      raw: NosSdkBridgeRequest,
      replyFn: (reply: unknown) => void
    ) => {
      if (!pkg) return;
      const gateErr = rpcGateRef.current.checkTraffic(raw, {
        pluginId: `webapp:${pkg.id}`,
        grantedCapabilities: [],
        maxPayloadBytes: 64 * 1024,
        maxRequestsPerMinute: 120,
      });
      if (gateErr && !gateErr.ok) {
        notify(`${pkg.name}: ${gateErr.reason}`, 'warning', 'webapp');
        replyFn({
          __nosSdk: true,
          id: raw.id,
          ok: false,
          error: gateErr.reason,
        });
        return;
      }
      const reply = await handleNosSdkRequest(raw, {
        appId: pkg.id,
        title: pkg.name,
        theme: settings.theme,
        scheme,
        capabilities: pkg.capabilities || [],
        expectedNonce: nonceRef.current,
        pendingIntent,
        notify: (msg, level) => notify(msg, level, 'webapp'),
        setTitle: (t) => onTitleChange?.(t),
        setBadge: (count) => setBadgeCount(count),
        openApp: (targetId, openArgs) => openApp(targetId as never, openArgs as never),
        onRequestConsent: requestConsent,
      });
      replyFn(reply);
    },
    [pkg, settings.theme, scheme, pendingIntent, notify, onTitleChange, openApp, requestConsent]
  );

  // Sync live Light/Dark theme changes into the running app
  useEffect(() => {
    const msg = { __nosThemeSync: true, theme: settings.theme, scheme };
    portRef.current?.postMessage(msg);
    iframeRef.current?.contentWindow?.postMessage(msg, '*');
  }, [settings.theme, scheme]);

  // Listen for fallback window postMessage bridge calls (for opaque srcDoc sandboxes)
  useEffect(() => {
    if (!pkg) return;
    const onMessage = async (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as NosSdkBridgeRequest | undefined;
      if (!data || typeof data !== 'object') return;
      if (!data.__nosSdk && data.jsonrpc !== '2.0' && data.type !== 'nos-plugin-rpc') return;
      await dispatchBridge(data, (reply) => {
        iframeRef.current?.contentWindow?.postMessage(reply, '*');
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pkg, dispatchBridge]);

  // Establish dedicated MessageChannel handshake with nonce whenever iframe loads
  const handleIframeLoad = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !pkg) return;
    try {
      portRef.current?.close();
      const ch = new MessageChannel();
      portRef.current = ch.port1;
      ch.port1.onmessage = (ev: MessageEvent) => {
        const data = ev.data as NosSdkBridgeRequest | undefined;
        if (!data || typeof data !== 'object') return;
        void dispatchBridge(data, (reply) => ch.port1.postMessage(reply));
      };
      win.postMessage({ __nosPortInit: true, nonce: nonceRef.current }, '*', [ch.port2]);
      ch.port1.postMessage({ __nosThemeSync: true, theme: settings.theme, scheme });
      if (pendingIntent) {
        ch.port1.postMessage({ __nosIntent: true, intent: pendingIntent });
      }
    } catch {
      // Cross-origin URLs skip MessagePort transfer cleanly
    }
  }, [pkg, dispatchBridge, settings.theme, scheme, pendingIntent]);

  useEffect(() => {
    return () => {
      portRef.current?.close();
      portRef.current = null;
    };
  }, []);

  const srcDoc = useMemo(() => {
    if (!pkg || pkg.mode !== 'html') return '';
    return injectNosSdkIntoHtml(pkg.html || '<p style="font-family:sans-serif;padding:24px;">Empty nOS Web App</p>', {
      appId: pkg.id,
      theme: settings.theme,
      scheme,
      nonce: nonceRef.current,
      includeCompat: pkg.compatShim !== false,
    });
  }, [pkg, settings.theme, scheme]);

  const handleUninstall = async () => {
    if (!pkg) return;
    if (pkg.serverHosted) {
      await fetch(`/api/pwa/bundles/${encodeURIComponent(pkg.id)}`, {
        method: 'DELETE',
        headers: { 'X-Requested-With': 'nOS' },
      }).catch(() => {});
    }
    pwaStore.uninstall(pkg.id);
    notify(`Removed wrapped app "${pkg.name}"`, 'info', 'webapp');
  };

  if (!pkg) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-xs text-[var(--nos-muted)]">
        <Globe className="h-10 w-10 text-[var(--nos-primary)]/70" />
        <div className="text-sm font-semibold text-[var(--nos-text)]">No wrapped PWA selected</div>
        <p className="max-w-xs">
          Open Dev Studio to import a Vite/React bundle, ZIP archive, or Progressive Web App directly into nOS.
        </p>
        <button type="button" onClick={() => openApp('devstudio')} className="nos-btn nos-btn-primary px-3 py-1.5">
          <Code2 className="h-3.5 w-3.5" />
          Open Dev Studio
        </button>
      </div>
    );
  }

  const bundleLaunchUrl =
    pkg.mode === 'bundle'
      ? pkg.serverHosted
        ? `/api/pwa/bundles/${encodeURIComponent(pkg.id)}/${pkg.entryPoint || 'index.html'}`
        : bundleBlobUrl || undefined
      : undefined;

  const isEmbedBlocked = pkg.mode === 'url' && pkg.pwaReport?.embeddable === false;

  return (
    <div className="flex h-full flex-col">
      <div
        style={{
          background: pkg.windowOverlay
            ? `color-mix(in srgb, ${pkg.accent || '#3b82f6'} 16%, var(--nos-fill))`
            : 'var(--nos-fill)',
          borderColor: 'var(--nos-border)',
        }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px]"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white"
            style={{ background: pkg.accent || '#3b82f6' }}
          >
            {(pkg.shortName || pkg.name).slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate font-semibold text-[var(--nos-text)]">{pkg.name}</span>
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
            v{pkg.version}
          </span>
          {pkg.mode === 'bundle' && (
            <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
              {pkg.serverHosted ? 'Hosted Bundle' : 'Local Bundle'}
            </span>
          )}
          {badgeCount !== null && badgeCount > 0 && (
            <span
              style={{ background: pkg.accent || 'var(--nos-primary)' }}
              className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[9.5px] font-bold text-white"
            >
              {badgeCount > 99 ? '99+' : badgeCount}
            </span>
          )}
          <button
            type="button"
            aria-expanded={permsOpen}
            onClick={() => setPermsOpen((v) => !v)}
            className={`nos-btn px-2 py-0.5 text-[10px] ${permsOpen ? 'nos-btn-primary' : ''}`}
            title="Inspect & toggle sandbox permissions"
          >
            <Shield className="h-3 w-3" />
            <span>{pkg.capabilities.length} caps</span>
          </button>
        </div>
        <div className="flex items-center gap-1">
          {(pkg.mode === 'url' && pkg.url) && (
            <a
              href={pkg.url}
              target="_blank"
              rel="noopener noreferrer"
              className="nos-btn p-1.5"
              title="Open wrapped URL in host browser tab"
              aria-label="Open wrapped URL in host browser tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="nos-btn p-1.5"
            title="Reload app"
            aria-label="Reload wrapped app"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openApp('devstudio')}
            className="nos-btn px-2 py-1 text-[11px]"
          >
            <Code2 className="h-3 w-3" />
            Dev Studio
          </button>
          <button
            type="button"
            onClick={() => void handleUninstall()}
            className="nos-btn p-1.5 text-[var(--nos-text-danger)]"
            title="Uninstall wrapped app"
            aria-label="Uninstall wrapped app"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isEmbedBlocked && (
        <div
          style={{ borderColor: 'var(--nos-border)', background: 'rgba(245,158,11,0.12)' }}
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px] text-amber-200"
        >
          <span className="flex items-center gap-1.5">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            This site blocks embedded windows ({pkg.pwaReport?.xFrameOptions || 'CSP frame-ancestors'}).
          </span>
          {pkg.url && (
            <a
              href={pkg.url}
              target="_blank"
              rel="noopener noreferrer"
              className="nos-btn nos-btn-primary px-2.5 py-1 text-[10.5px]"
            >
              <ExternalLink className="h-3 w-3" />
              Launch External Tab
            </a>
          )}
        </div>
      )}

      {permsOpen && (
        <div
          style={{ background: 'var(--nos-surface-soft)', borderColor: 'var(--nos-border)' }}
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px]"
        >
          <span className="font-medium text-[var(--nos-muted)]">Sandbox Permissions:</span>
          <div className="flex flex-wrap items-center gap-1">
            {STORE_CAPABILITY_TAGS.map((cap: KernelCapability) => {
              const granted = pkg.capabilities.includes(cap);
              return (
                <button
                  key={cap}
                  type="button"
                  aria-pressed={granted}
                  onClick={() => {
                    const nextCaps = granted
                      ? pkg.capabilities.filter((c) => c !== cap)
                      : [...pkg.capabilities, cap];
                    if (granted) {
                      nativeKernel.revokeCapability(pkg.id, cap);
                    } else {
                      nativeKernel.grantCapabilities(pkg.id, [cap]);
                    }
                    pwaStore.install({ ...pkg, capabilities: nextCaps });
                    notify(
                      `${granted ? 'Revoked' : 'Granted'} "${cap}" for ${pkg.name}.`,
                      granted ? 'info' : 'success',
                      'webapp'
                    );
                  }}
                  style={{
                    background: granted
                      ? 'color-mix(in srgb, var(--nos-primary) 18%, transparent)'
                      : 'var(--nos-input-bg)',
                    color: granted ? 'var(--nos-primary)' : 'var(--nos-muted)',
                    borderColor: granted
                      ? 'color-mix(in srgb, var(--nos-primary) 48%, transparent)'
                      : 'var(--nos-border)',
                  }}
                  className="whitespace-nowrap rounded-lg border px-2 py-0.5 font-mono-tabular text-[10px] font-medium transition-colors"
                >
                  {granted ? '✓ ' : '+ '}
                  {cap}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-hidden">
        {pkg.mode === 'html' ? (
          <iframe
            key={`${pkg.id}-${reloadKey}`}
            ref={iframeRef}
            onLoad={handleIframeLoad}
            title={pkg.name}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-forms allow-modals allow-downloads"
            className="h-full w-full border-0"
          />
        ) : pkg.mode === 'bundle' ? (
          bundleLaunchUrl ? (
            <iframe
              key={`${pkg.id}-${reloadKey}`}
              ref={iframeRef}
              onLoad={handleIframeLoad}
              title={pkg.name}
              src={bundleLaunchUrl}
              sandbox={
                pkg.serverHosted
                  ? 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads'
                  : 'allow-scripts allow-forms allow-modals allow-downloads'
              }
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--nos-muted)]">
              Loading app bundle…
            </div>
          )
        ) : (
          <iframe
            key={`${pkg.id}-${reloadKey}`}
            ref={iframeRef}
            onLoad={handleIframeLoad}
            title={pkg.name}
            src={pkg.url}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="h-full w-full border-0 bg-white"
          />
        )}
      </div>

      <CapabilityConsentModal request={consentReq} onDecide={handleConsentDecision} />
    </div>
  );
};

export default WebAppHostApp;
