import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  Download,
  Globe,
  Package,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import type { AppRuntimeProps, KernelCapability, WrappedPwaPackage } from '../types/os';
import { isLightTheme } from '../lib/themes';
import {
  buildGeneratedServiceWorker,
  buildNosPkgEnvelope,
  slugifyAppId,
  validatePwaManifest,
} from '../lib/pwaManifestValidator';
import { pwaStore } from '../services/pwaStore';
import {
  NOS_SDK_VERSION,
  generateNosSdkClientScript,
  handleNosSdkRequest,
  injectNosSdkIntoHtml,
  type NosSdkBridgeRequest,
} from '../services/nosSdk';

interface TemplateDef {
  id: string;
  name: string;
  accent: string;
  description: string;
  html: string;
}

const TEMPLATES: TemplateDef[] = [
  {
    id: 'notes-pwa',
    name: 'Soft Notes PWA',
    accent: '#4f86f7',
    description: 'Persistent note card using nOS.storage & live theme sync',
    html: `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 20px; min-height: 100vh; }
  .card { max-width: 520px; margin: 0 auto; padding: 18px; border-radius: 18px; background: var(--nos-surface); border: 1px solid var(--nos-border); }
  h1 { margin: 0 0 6px; font-size: 18px; }
  p { margin: 0 0 12px; color: var(--nos-muted); font-size: 12px; }
  textarea { width: 100%; min-height: 160px; padding: 12px; border-radius: 12px; border: 1px solid var(--nos-border); background: transparent; color: var(--nos-text); font-size: 13px; resize: vertical; }
  .row { display: flex; gap: 8px; margin-top: 10px; }
  button { padding: 8px 14px; border-radius: 10px; border: 1px solid var(--nos-border); background: var(--nos-primary); color: #fff; font-weight: 600; font-size: 12px; cursor: pointer; }
  button.sec { background: transparent; color: var(--nos-text); }
</style>
</head>
<body>
  <div class="card">
    <h1>Soft Notes PWA</h1>
    <p>Powered by nOS Native SDK — automatically adapts to Light & Dark mode.</p>
    <textarea id="note" placeholder="Write something…"></textarea>
    <div class="row">
      <button id="save">Save to nOS Storage</button>
      <button class="sec" id="kstat">Check Kernel Status</button>
    </div>
    <p id="out" style="margin-top:10px;font-family:monospace;"></p>
  </div>
  <script>
    const note = document.getElementById('note');
    const out = document.getElementById('out');
    nOS.storage.get('draft').then((v) => { if (v) note.value = v; }).catch(() => {});
    document.getElementById('save').onclick = async () => {
      await nOS.storage.set('draft', note.value);
      await nOS.notify('Note saved via nOS SDK!', 'success');
      out.textContent = 'Saved ' + note.value.length + ' chars.';
    };
    document.getElementById('kstat').onclick = async () => {
      const s = await nOS.kernel.status();
      out.textContent = JSON.stringify(s);
    };
  </script>
</body>
</html>`,
  },
  {
    id: 'ipc-pulse',
    name: 'Kernel IPC Tester',
    accent: '#2ea98c',
    description: 'Send live IPC messages & query kernel memory pages',
    html: `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; padding: 20px; font-family: system-ui, sans-serif; }
  .card { max-width: 500px; margin: 0 auto; padding: 18px; border-radius: 18px; background: var(--nos-surface); border: 1px solid var(--nos-border); }
  button { padding: 8px 14px; border-radius: 10px; border: none; background: var(--nos-primary); color: #fff; font-weight: 600; cursor: pointer; margin-right: 6px; }
  pre { margin-top: 12px; padding: 10px; border-radius: 10px; border: 1px solid var(--nos-border); font-size: 11px; overflow: auto; }
</style>
</head>
<body>
  <div class="card">
    <h2 style="margin:0 0 8px;font-size:17px;">nOS IPC Bridge</h2>
    <button id="send">Emit IPC Event</button>
    <button id="stat">Refresh Kernel</button>
    <pre id="log">Ready…</pre>
  </div>
  <script>
    const log = document.getElementById('log');
    document.getElementById('send').onclick = async () => {
      const res = await nOS.ipc.send('studio.demo', { ping: Date.now() });
      log.textContent = 'IPC Sent:\n' + JSON.stringify(res, null, 2);
    };
    document.getElementById('stat').onclick = async () => {
      const res = await nOS.kernel.status();
      log.textContent = 'Kernel Snapshot:\n' + JSON.stringify(res, null, 2);
    };
  </script>
</body>
</html>`,
  },
  {
    id: 'blank',
    name: 'Blank nOS App',
    accent: '#7f78e8',
    description: 'Clean minimal starter with SDK bootstrap',
    html: `<!doctype html>
<html>
<head><meta charset="utf-8"><style>body{margin:0;padding:24px;font-family:system-ui,sans-serif;}h1{margin:0 0 8px;font-size:20px;}</style></head>
<body>
  <h1>Hello from nOS SDK</h1>
  <p style="color:var(--nos-muted);font-size:13px;">Edit HTML, CSS, or JS on the left and wrap this project as a native nOS app.</p>
  <button onclick="nOS.notify('Hello from wrapped PWA!', 'info')" style="padding:8px 14px;border-radius:10px;border:none;background:var(--nos-primary);color:#fff;cursor:pointer;">Test Notification</button>
</body>
</html>`,
  },
];

const ALL_CAPS: KernelCapability[] = [
  'storage',
  'notify',
  'clipboard',
  'network',
  'location',
  'ipc:send',
  'kernel:read',
  'vfs:read',
  'vfs:write',
];

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type StudioTab = 'editor' | 'wrapper' | 'installed' | 'docs';

export const DevStudioApp: React.FC<AppRuntimeProps> = ({
  settings,
  notify,
  openApp,
  onTitleChange,
}) => {
  const [tab, setTab] = useState<StudioTab>('editor');
  const [appName, setAppName] = useState('Soft Notes PWA');
  const [shortName, setShortName] = useState('SoftNotes');
  const [version, setVersion] = useState('1.0.0');
  const [accent, setAccent] = useState('#4f86f7');
  const [wrapMode, setWrapMode] = useState<'html' | 'url'>('html');
  const [externalUrl, setExternalUrl] = useState('https://');
  const [code, setCode] = useState(TEMPLATES[0].html);
  const [caps, setCaps] = useState<KernelCapability[]>(['storage', 'notify', 'ipc:send', 'kernel:read']);
  const [manifestJson, setManifestJson] = useState(() =>
    JSON.stringify(
      {
        id: '/?app=soft-notes-pwa',
        name: 'Soft Notes PWA',
        short_name: 'SoftNotes',
        description: 'Soft theme-aware notes PWA powered by the nOS Native SDK.',
        start_url: './index.html',
        scope: './',
        display: 'standalone',
        theme_color: '#4f86f7',
        background_color: '#121826',
        icons: [
          { src: './pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: './pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: './pwa/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      null,
      2
    )
  );
  const [installed, setInstalled] = useState<WrappedPwaPackage[]>(() => pwaStore.list());
  const [previewKey, setPreviewKey] = useState(0);
  const [logs, setLogs] = useState<Array<{ ts: number; dir: 'in' | 'out' | 'err'; method: string; detail: string }>>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const scheme: 'light' | 'dark' = isLightTheme(settings.theme) ? 'light' : 'dark';

  useEffect(() => {
    onTitleChange?.('Dev Studio');
    return pwaStore.subscribe(() => setInstalled(pwaStore.list()));
  }, [onTitleChange]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { __nosThemeSync: true, theme: settings.theme, scheme },
      '*'
    );
  }, [settings.theme, scheme]);

  useEffect(() => {
    const onMessage = async (ev: MessageEvent) => {
      const data = ev.data as NosSdkBridgeRequest | undefined;
      if (!data || typeof data !== 'object' || !data.__nosSdk) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const appId = slugifyAppId(appName);
      const reply = await handleNosSdkRequest(data, {
        appId,
        title: appName,
        theme: settings.theme,
        scheme,
        capabilities: caps,
        notify: (msg, level) => notify(msg, level, 'devstudio'),
        onLog: (entry) => setLogs((prev) => [{ ts: Date.now(), ...entry }, ...prev].slice(0, 30)),
      });
      iframeRef.current?.contentWindow?.postMessage(reply, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appName, settings.theme, scheme, caps, notify]);

  const validation = useMemo(() => validatePwaManifest(manifestJson), [manifestJson]);
  const previewSrcDoc = useMemo(
    () => injectNosSdkIntoHtml(code, { appId: slugifyAppId(appName), theme: settings.theme, scheme }),
    [code, appName, settings.theme, scheme]
  );

  const toggleCap = (c: KernelCapability) => {
    setCaps((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const applyTemplate = (tpl: TemplateDef) => {
    setAppName(tpl.name);
    setShortName(tpl.name.replace(/\s+/g, '').slice(0, 12));
    setAccent(tpl.accent);
    setWrapMode('html');
    setCode(tpl.html);
    setPreviewKey((k) => k + 1);
    notify(`Loaded template "${tpl.name}"`, 'info', 'devstudio');
  };

  const handleInstallWrapped = () => {
    const id = slugifyAppId(appName);
    if (wrapMode === 'url' && !/^https?:\/\//i.test(externalUrl.trim())) {
      notify('Enter a valid https:// URL to wrap.', 'warning', 'devstudio');
      return;
    }
    const pkg: WrappedPwaPackage = {
      id,
      name: appName.trim() || 'Untitled PWA',
      shortName: (shortName || appName).trim().slice(0, 14) || 'App',
      description: validation.normalized.description,
      version: version.trim() || '1.0.0',
      accent,
      mode: wrapMode,
      html: wrapMode === 'html' ? code : undefined,
      url: wrapMode === 'url' ? externalUrl.trim() : undefined,
      capabilities: caps,
      manifestJson,
      installedAt: Date.now(),
      updatedAt: Date.now(),
    };
    pwaStore.install(pkg);
    notify(`Installed "${pkg.name}" to nOS Desktop!`, 'success', 'devstudio');
    setTab('installed');
  };

  const exportNosPkg = () => {
    const envelope = buildNosPkgEnvelope({
      id: slugifyAppId(appName),
      name: appName,
      shortName,
      version,
      accent,
      mode: wrapMode,
      html: code,
      url: externalUrl,
      capabilities: caps,
      manifestJson,
    });
    downloadTextFile(`${envelope.id}.nospkg.json`, JSON.stringify(envelope, null, 2), 'application/json');
    notify(`Exported ${envelope.id}.nospkg.json`, 'success', 'devstudio');
  };

  const exportStandaloneBundle = () => {
    const id = slugifyAppId(appName);
    downloadTextFile('manifest.webmanifest', JSON.stringify(validation.normalized, null, 2), 'application/manifest+json');
    downloadTextFile('sw.js', buildGeneratedServiceWorker(id), 'text/javascript');
    downloadTextFile('nos-sdk.js', generateNosSdkClientScript(id), 'text/javascript');
    downloadTextFile('index.html', code.includes('nos-sdk.js') ? code : code.replace('</head>', '<script src="./nos-sdk.js"></script>\n</head>'), 'text/html');
    notify('Downloaded standalone PWA files (manifest, sw.js, nos-sdk.js, index.html).', 'success', 'devstudio');
  };

  return (
    <div className="flex h-full flex-col text-xs">
      {/* Top toolbar */}
      <div
        style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2"
      >
        <div className="flex items-center gap-1">
          {(
            [
              ['editor', 'SDK Editor', Code2],
              ['wrapper', 'PWA Wrapper', Package],
              ['installed', `Installed (${installed.length})`, Globe],
              ['docs', 'SDK API', BookOpen],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                style={{
                  background: active ? 'color-mix(in srgb, var(--nos-primary) 16%, transparent)' : 'transparent',
                  color: active ? 'var(--nos-primary)' : 'var(--nos-muted)',
                  borderColor: active ? 'color-mix(in srgb, var(--nos-primary) 38%, transparent)' : 'transparent',
                }}
                className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition"
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" onClick={exportNosPkg} className="nos-btn px-2.5 py-1 text-[11px]">
            <Download className="h-3.5 w-3.5" />
            .nospkg
          </button>
          <button type="button" onClick={handleInstallWrapped} className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]">
            <Plus className="h-3.5 w-3.5" />
            Install to Desktop
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'editor' && (
          <div className="grid h-full min-h-[380px] grid-cols-1 lg:grid-cols-2">
            {/* Editor pane */}
            <div
              style={{ borderColor: 'var(--nos-border)' }}
              className="flex min-h-0 flex-col border-b lg:border-b-0 lg:border-r"
            >
              <div className="flex flex-wrap items-center gap-1.5 px-3 py-2">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="rounded-lg border px-2 py-1 text-[11px] text-[var(--nos-text)] hover:bg-[var(--nos-fill-hover)]"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                spellCheck={false}
                aria-label="App HTML/JS source editor"
                style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                className="min-h-[240px] flex-1 resize-none border-t p-3 font-mono-tabular text-[11.5px] leading-relaxed outline-none"
              />
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="max-h-28 overflow-y-auto border-t px-3 py-2"
              >
                <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                  <span>SDK Bridge Console ({logs.length})</span>
                  {logs.length > 0 && (
                    <button type="button" onClick={() => setLogs([])} className="hover:text-[var(--nos-text)]">Clear</button>
                  )}
                </div>
                {logs.length === 0 ? (
                  <div className="text-[11px] text-[var(--nos-muted)]">Interact with the preview to inspect live nOS.* bridge calls.</div>
                ) : (
                  <div className="space-y-0.5 font-mono-tabular text-[10.5px]">
                    {logs.slice(0, 6).map((l, idx) => (
                      <div key={idx} className="flex gap-2 truncate">
                        <span className={l.dir === 'err' ? 'text-[var(--nos-text-danger)]' : l.dir === 'out' ? 'text-[var(--nos-text-success)]' : 'text-[var(--nos-primary)]'}>
                          [{l.dir}]
                        </span>
                        <span className="font-semibold text-[var(--nos-text)]">{l.method}</span>
                        <span className="truncate text-[var(--nos-muted)]">{l.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Live Preview pane */}
            <div className="flex min-h-[280px] flex-col">
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="flex items-center justify-between border-b px-3 py-2"
              >
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nos-text)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                  Live Sandbox Preview ({scheme})
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewKey((k) => k + 1)}
                  className="nos-btn px-2 py-1 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Run
                </button>
              </div>
              <iframe
                key={previewKey}
                ref={iframeRef}
                title="Dev Studio Live Preview"
                srcDoc={previewSrcDoc}
                sandbox="allow-scripts allow-forms allow-modals"
                className="flex-1 border-0"
              />
            </div>
          </div>
        )}

        {tab === 'wrapper' && (
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="space-y-3 rounded-2xl border p-4"
              >
                <h3 className="text-sm font-semibold text-[var(--nos-text)]">Wrap PWA for nOS</h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--nos-muted)]">App Name</span>
                    <input
                      value={appName}
                      onChange={(e) => setAppName(e.target.value)}
                      style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                      className="w-full rounded-lg border px-2.5 py-1.5 outline-none focus:border-[var(--nos-primary)]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--nos-muted)]">Short Label</span>
                    <input
                      value={shortName}
                      onChange={(e) => setShortName(e.target.value)}
                      style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                      className="w-full rounded-lg border px-2.5 py-1.5 outline-none focus:border-[var(--nos-primary)]"
                    />
                  </label>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--nos-muted)]">Version</span>
                    <input
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                      className="w-full rounded-lg border px-2.5 py-1.5 font-mono-tabular outline-none focus:border-[var(--nos-primary)]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--nos-muted)]">Badge Accent</span>
                    <div className="flex items-center gap-2">
                      <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 w-10 rounded border-0 bg-transparent" />
                      <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">{accent}</span>
                    </div>
                  </label>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setWrapMode('html')}
                    className={`nos-btn px-3 py-1.5 text-[11px] ${wrapMode === 'html' ? 'nos-btn-primary' : ''}`}
                  >
                    Wrap Editor Bundle
                  </button>
                  <button
                    type="button"
                    onClick={() => setWrapMode('url')}
                    className={`nos-btn px-3 py-1.5 text-[11px] ${wrapMode === 'url' ? 'nos-btn-primary' : ''}`}
                  >
                    Wrap External URL
                  </button>
                </div>

                {wrapMode === 'url' && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--nos-muted)]">PWA Start URL (https://)</span>
                    <input
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://example.com"
                      style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                      className="w-full rounded-lg border px-2.5 py-1.5 font-mono-tabular outline-none focus:border-[var(--nos-primary)]"
                    />
                  </label>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nos-text)]">
                    <Shield className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                    Granted Kernel Capabilities
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_CAPS.map((c) => {
                      const on = caps.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => toggleCap(c)}
                          style={{
                            borderColor: on ? 'var(--nos-primary)' : 'var(--nos-border)',
                            background: on ? 'color-mix(in srgb, var(--nos-primary) 15%, transparent)' : 'var(--nos-input-bg)',
                            color: on ? 'var(--nos-primary)' : 'var(--nos-muted)',
                          }}
                          className="rounded-lg border px-2 py-1 font-mono-tabular text-[10.5px] transition"
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={handleInstallWrapped} className="nos-btn nos-btn-primary px-3 py-1.5">
                    <Plus className="h-3.5 w-3.5" />
                    Install to Desktop
                  </button>
                  <button type="button" onClick={exportStandaloneBundle} className="nos-btn px-3 py-1.5">
                    <Download className="h-3.5 w-3.5" />
                    Export PWA Files
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="space-y-2.5 rounded-2xl border p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--nos-text)]">Manifest Validator</h3>
                  <span
                    className={`font-mono-tabular text-xs font-semibold ${
                      validation.valid ? 'text-[var(--nos-text-success)]' : 'text-[var(--nos-text-danger)]'
                    }`}
                  >
                    Readiness {validation.score}/100
                  </span>
                </div>
                <textarea
                  value={manifestJson}
                  onChange={(e) => setManifestJson(e.target.value)}
                  spellCheck={false}
                  style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                  className="h-48 w-full resize-none rounded-xl border p-2.5 font-mono-tabular text-[11px] outline-none focus:border-[var(--nos-primary)]"
                />
                {validation.issues.length === 0 ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--nos-text-success)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    All manifest installability checks passed.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {validation.issues.map((issue, i) => (
                      <div key={i} className="flex items-start gap-1.5 text-[11px]">
                        <TriangleAlert
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            issue.level === 'error' ? 'text-[var(--nos-text-danger)]' : 'text-[var(--nos-text-warning)]'
                          }`}
                        />
                        <span className="text-[var(--nos-text)]">
                          <span className="font-mono-tabular font-semibold">{issue.field}:</span> {issue.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'installed' && (
          <div className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--nos-text)]">Installed Wrapped PWAs</h3>
            {installed.length === 0 ? (
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="rounded-2xl border p-8 text-center text-[var(--nos-muted)]"
              >
                No wrapped PWAs installed yet. Use the SDK Editor or PWA Wrapper tab to install one straight onto your nOS Desktop.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {installed.map((pkg) => (
                  <div
                    key={pkg.id}
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="flex flex-col justify-between gap-3 rounded-2xl border p-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                        style={{ background: `linear-gradient(145deg, ${pkg.accent}, #1e293b)` }}
                      >
                        {(pkg.shortName || pkg.name).slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--nos-text)]">{pkg.name}</div>
                        <div className="font-mono-tabular text-[10.5px] text-[var(--nos-muted)]">
                          v{pkg.version} · {pkg.mode} · {pkg.capabilities.length} caps
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openApp('webapp', { webappPkgId: pkg.id })}
                        className="nos-btn nos-btn-primary flex-1 py-1.5 text-[11px]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Launch
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          pwaStore.uninstall(pkg.id);
                          notify(`Uninstalled "${pkg.name}"`, 'info', 'devstudio');
                        }}
                        className="nos-btn p-1.5 text-[var(--nos-text-danger)]"
                        aria-label={`Uninstall ${pkg.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'docs' && (
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--nos-text)]">nOS Native SDK v{NOS_SDK_VERSION}</h3>
              <button
                type="button"
                onClick={() => downloadTextFile('nos-sdk.js', generateNosSdkClientScript(slugifyAppId(appName)), 'text/javascript')}
                className="nos-btn px-2.5 py-1 text-[11px]"
              >
                <Download className="h-3.5 w-3.5" />
                Download nos-sdk.js
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                ['nOS.theme.get() / onChange(cb)', 'Read active theme name & light/dark scheme; reacts live when system theme changes.'],
                ['nOS.storage.get/set/remove/keys', 'Isolated persistent key-value storage scoped per wrapped app ID.'],
                ['nOS.notify(msg, level)', 'Display a soft toast notification inside the nOS shell.'],
                ['nOS.fs.readText / writeText(path)', 'Capability-gated access to home:/ virtual filesystem paths.'],
                ['nOS.kore.net.fetch(url, opts) / status()', 'Capability-gated ("network") internet HTTP fetch via hardened nOS proxy & connection status.'],
                ['nOS.kore.location.current(opts)', 'Capability-gated ("location") geolocation with exact or privacy-preserving coarse precision.'],
                ['nOS.ipc.send(channel, payload)', 'Publish structured messages onto the nOS Kernel IPC bus.'],
                ['nOS.kernel.status()', 'Inspect kernel uptime, scheduler process count, and page table usage.'],
              ].map(([sig, desc]) => (
                <div
                  key={sig}
                  style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                  className="rounded-xl border p-3"
                >
                  <div className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-primary)]">{sig}</div>
                  <p className="mt-1 text-[11px] text-[var(--nos-muted)]">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default DevStudioApp;
