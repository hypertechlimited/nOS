import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, ExternalLink, Globe, RefreshCw, Shield, Trash2 } from 'lucide-react';
import type { AppRuntimeProps, KernelCapability, WrappedPwaPackage } from '../types/os';
import { isLightTheme } from '../lib/themes';
import { STORE_CAPABILITY_TAGS } from '../lib/storeCatalog';
import { nativeKernel } from '../services/kernel';
import { pwaStore } from '../services/pwaStore';
import {
  handleNosSdkRequest,
  injectNosSdkIntoHtml,
  type NosSdkBridgeRequest,
} from '../services/nosSdk';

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
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const scheme: 'light' | 'dark' = isLightTheme(settings.theme) ? 'light' : 'dark';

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

  // Sync live Light/Dark theme changes into the sandboxed wrapped PWA
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { __nosThemeSync: true, theme: settings.theme, scheme },
      '*'
    );
  }, [settings.theme, scheme]);

  // Listen for nOS Native SDK postMessage bridge calls from the iframe
  useEffect(() => {
    if (!pkg) return;
    const onMessage = async (ev: MessageEvent) => {
      const data = ev.data as NosSdkBridgeRequest | undefined;
      if (!data || typeof data !== 'object' || !data.__nosSdk) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const reply = await handleNosSdkRequest(data, {
        appId: pkg.id,
        title: pkg.name,
        theme: settings.theme,
        scheme,
        capabilities: pkg.capabilities || [],
        notify: (msg, level) => notify(msg, level, 'webapp'),
        setTitle: (t) => onTitleChange?.(t),
      });
      iframeRef.current?.contentWindow?.postMessage(reply, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pkg, settings.theme, scheme, notify, onTitleChange]);

  const srcDoc = useMemo(() => {
    if (!pkg || pkg.mode !== 'html') return '';
    return injectNosSdkIntoHtml(pkg.html || '<p style="font-family:sans-serif;padding:24px;">Empty nOS Web App</p>', {
      appId: pkg.id,
      theme: settings.theme,
      scheme,
    });
  }, [pkg, settings.theme, scheme]);

  if (!pkg) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-xs text-[var(--nos-muted)]">
        <Globe className="h-10 w-10 text-[var(--nos-primary)]/70" />
        <div className="text-sm font-semibold text-[var(--nos-text)]">No wrapped PWA selected</div>
        <p className="max-w-xs">Open Dev Studio to build, wrap, and install a Progressive Web App directly into nOS.</p>
        <button type="button" onClick={() => openApp('devstudio')} className="nos-btn nos-btn-primary px-3 py-1.5">
          <Code2 className="h-3.5 w-3.5" />
          Open Dev Studio
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div
        style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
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
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">v{pkg.version}</span>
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
          {pkg.mode === 'url' && pkg.url && (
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
            onClick={() => {
              pwaStore.uninstall(pkg.id);
              notify(`Removed wrapped app "${pkg.name}"`, 'info', 'webapp');
            }}
            className="nos-btn p-1.5 text-[var(--nos-text-danger)]"
            title="Uninstall wrapped app"
            aria-label="Uninstall wrapped app"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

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
            title={pkg.name}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-forms allow-modals allow-downloads"
            className="h-full w-full border-0"
          />
        ) : (
          <iframe
            key={`${pkg.id}-${reloadKey}`}
            ref={iframeRef}
            title={pkg.name}
            src={pkg.url}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="h-full w-full border-0 bg-white"
          />
        )}
      </div>
    </div>
  );
};

export default WebAppHostApp;
