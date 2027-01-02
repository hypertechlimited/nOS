import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  Download,
  FolderUp,
  Globe,
  Package,
  Play,
  Plus,
  Search,
  Shield,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { AtomWorkspace } from '../components/devstudio/AtomWorkspace';
import {
  ATOM_PROJECT_TEMPLATES,
  compileProjectToHtml,
  type AtomProjectTemplate,
  type VirtualProjectFile,
} from '../components/devstudio/atomProjects';
import type {
  AppRuntimeProps,
  KernelCapability,
  PwaProbeReport,
  WrappedPwaPackage,
} from '../types/os';
import { isLightTheme } from '../lib/themes';
import {
  buildGeneratedServiceWorker,
  buildNosPkgEnvelope,
  slugifyAppId,
  validatePwaManifest,
} from '../lib/pwaManifestValidator';
import {
  analyzeImportedBundle,
  base64ToUint8,
  buildZipArchive,
  guessMimeType,
  importFolderFileList,
  parseNosPkgFile,
  parseZipArchive,
  uint8ToBase64,
  type ImportedBundleSummary,
} from '../lib/bundleImporter';
import { pwaStore } from '../services/pwaStore';
import {
  NOS_RPC_METHODS,
  NOS_SDK_VERSION,
  generateNosCompatScript,
  generateNosSdkTypesDts,
} from '../sdk/index';
import {
  createBridgeNonce,
  generateNosSdkClientScript,
  handleNosSdkRequest,
  injectNosSdkIntoHtml,
  type NosSdkBridgeRequest,
} from '../services/nosSdk';
import { SandboxRpcGate } from '../core/pluginSandbox';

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

function downloadBlobFile(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  downloadBlobFile(filename, new Blob([content], { type: mime }));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

type StudioTab = 'editor' | 'import' | 'wrapper' | 'installed' | 'docs';

export const DevStudioApp: React.FC<AppRuntimeProps> = ({
  isFocused,
  args,
  settings,
  notify,
  openApp,
  onTitleChange,
}) => {
  const [tab, setTab] = useState<StudioTab>('editor');
  const [activeTemplateId, setActiveTemplateId] = useState<string>(ATOM_PROJECT_TEMPLATES[0].id);
  const [projectFiles, setProjectFiles] = useState<VirtualProjectFile[]>(() =>
    ATOM_PROJECT_TEMPLATES[0].files.map((f) => ({ ...f }))
  );
  const [appName, setAppName] = useState('Soft Notes PWA');
  const [shortName, setShortName] = useState('SoftNotes');
  const [version, setVersion] = useState('1.0.0');
  const [accent, setAccent] = useState('#4f86f7');
  const [wrapMode, setWrapMode] = useState<'html' | 'url'>('html');
  const [externalUrl, setExternalUrl] = useState('https://');
  const [windowOverlay, setWindowOverlay] = useState(true);
  const [compatShim, setCompatShim] = useState(true);
  const code = useMemo(() => compileProjectToHtml(projectFiles), [projectFiles]);
  const setCode = useCallback((html: string) => {
    setProjectFiles((prev) => {
      const idx = prev.findIndex((f) => f.path === 'index.html');
      if (idx >= 0) {
        return prev.map((f, i) => (i === idx ? { ...f, content: html, dirty: false } : f));
      }
      return [{ path: 'index.html', content: html, dirty: false }, ...prev];
    });
  }, []);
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
        display_override: ['window-controls-overlay', 'standalone'],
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
  const [importedBundle, setImportedBundle] = useState<ImportedBundleSummary | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeReport, setProbeReport] = useState<PwaProbeReport | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const nonceRef = useRef<string>(createBridgeNonce());
  const rpcGateRef = useRef<SandboxRpcGate>(new SandboxRpcGate());
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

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
      if (!data || typeof data !== 'object') return;
      if (!data.__nosSdk && data.jsonrpc !== '2.0' && data.type !== 'nos-plugin-rpc') return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const appId = slugifyAppId(appName);
      const gateErr = rpcGateRef.current.checkTraffic(data, {
        pluginId: `devstudio:${appId}`,
        grantedCapabilities: [],
        maxPayloadBytes: 64 * 1024,
        maxRequestsPerMinute: 120,
      });
      if (gateErr && !gateErr.ok) {
        setLogs((prev) =>
          [{ ts: Date.now(), dir: 'err' as const, method: gateErr.code, detail: gateErr.reason }, ...prev].slice(0, 30)
        );
        iframeRef.current?.contentWindow?.postMessage(
          {
            __nosSdk: true,
            id: data.id,
            ok: false,
            error: gateErr.reason,
          },
          '*'
        );
        return;
      }
      const reply = await handleNosSdkRequest(data, {
        appId,
        title: appName,
        theme: settings.theme,
        scheme,
        capabilities: caps,
        expectedNonce: nonceRef.current,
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
    () =>
      injectNosSdkIntoHtml(code, {
        appId: slugifyAppId(appName),
        theme: settings.theme,
        scheme,
        nonce: nonceRef.current,
        includeCompat: compatShim,
      }),
    [code, appName, settings.theme, scheme, compatShim]
  );

  const toggleCap = (c: KernelCapability) => {
    setCaps((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const applyProjectTemplate = (tpl: AtomProjectTemplate) => {
    setActiveTemplateId(tpl.id);
    setProjectFiles(tpl.files.map((f) => ({ ...f, dirty: false })));
    setAppName(tpl.name);
    setShortName(tpl.name.replace(/\s+/g, '').slice(0, 12));
    setAccent(tpl.accent);
    setWrapMode('html');
    setPreviewKey((k) => k + 1);
    notify(`Loaded project "${tpl.name}" (${tpl.files.length} files)`, 'info', 'devstudio');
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
      format: 'nospkg/v1',
      html: wrapMode === 'html' ? code : undefined,
      url: wrapMode === 'url' ? externalUrl.trim() : undefined,
      windowOverlay,
      compatShim,
      fileHandlers: validation.normalized.file_handlers,
      shortcuts: validation.normalized.shortcuts,
      pwaReport: wrapMode === 'url' ? probeReport || undefined : undefined,
      capabilities: caps,
      manifestJson,
      installedAt: Date.now(),
      updatedAt: Date.now(),
    };
    pwaStore.install(pkg);
    notify(`Installed "${pkg.name}" to nOS Desktop!`, 'success', 'devstudio');
    setTab('installed');
  };

  const installBundleFiles = async (args: {
    appId: string;
    name: string;
    shortName: string;
    description: string;
    entryPoint: string;
    integrityHash?: string;
    manifestJson?: string;
    files: Array<{ path: string; data: Uint8Array; mime: string; size: number }>;
  }) => {
    const { appId } = args;
    const sdkBytes = new TextEncoder().encode(
      generateNosSdkClientScript(appId, { includeCompat: compatShim })
    );
    const filesWithSdk = [
      ...args.files
        .filter((f) => f.path !== 'nos-sdk.js')
        .map((f) => {
          if (f.path === args.entryPoint) {
            const rawHtml = new TextDecoder('utf-8').decode(f.data);
            const injected = rawHtml.includes('nos-sdk.js')
              ? rawHtml
              : injectNosSdkIntoHtml(rawHtml, {
                  appId,
                  theme: settings.theme,
                  scheme,
                  includeCompat: compatShim,
                });
            const data = new TextEncoder().encode(injected);
            return { ...f, data, size: data.byteLength };
          }
          return f;
        }),
      {
        path: 'nos-sdk.js',
        data: sdkBytes,
        mime: 'application/javascript; charset=utf-8',
        size: sdkBytes.byteLength,
      },
    ];

    await pwaStore.putBundleFiles(appId, filesWithSdk);

    let serverHosted = false;
    const totalBytes = filesWithSdk.reduce((s, f) => s + f.size, 0);
    if (totalBytes <= 10 * 1024 * 1024) {
      const res = await fetch(`/api/pwa/bundles/${encodeURIComponent(appId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nOS' },
        body: JSON.stringify({
          files: filesWithSdk.map((f) => ({
            path: f.path,
            contentBase64: uint8ToBase64(f.data),
          })),
        }),
      }).catch(() => null);
      if (res && res.ok) serverHosted = true;
    }

    const pkg: WrappedPwaPackage = {
      id: appId,
      name: args.name,
      shortName: args.shortName,
      description: args.description,
      version: version.trim() || '1.0.0',
      accent,
      mode: 'bundle',
      format: 'nospkg/v2',
      entryPoint: args.entryPoint,
      bundleFileCount: filesWithSdk.length,
      bundleSizeBytes: totalBytes,
      serverHosted,
      integrityHash: args.integrityHash,
      windowOverlay,
      compatShim,
      capabilities: caps,
      manifestJson: args.manifestJson,
      installedAt: Date.now(),
      updatedAt: Date.now(),
    };
    pwaStore.install(pkg);
    return pkg;
  };

  const handleInstallProjectBundle = async () => {
    const encoder = new TextEncoder();
    const rawFiles = projectFiles
      .filter((f) => f.path && !f.path.startsWith('node_modules/') && !f.path.startsWith('.git/'))
      .map((f) => {
        const data = encoder.encode(f.content ?? '');
        return { path: f.path, data, mime: guessMimeType(f.path), size: data.byteLength };
      });
    if (!rawFiles.some((f) => f.path === 'index.html')) {
      notify('Project needs an index.html entry point before it can be installed.', 'warning', 'devstudio');
      return;
    }
    setImportBusy(true);
    try {
      const summary = await analyzeImportedBundle(rawFiles, appName);
      const pkg = await installBundleFiles({
        appId: slugifyAppId(appName || summary.id),
        name: appName.trim() || summary.name,
        shortName: (shortName || summary.shortName).slice(0, 16),
        description: summary.description,
        entryPoint: summary.entryPoint,
        integrityHash: summary.integrityHash,
        manifestJson: summary.manifestJson,
        files: summary.files,
      });
      notify(
        `Installed project "${pkg.name}" as a native bundle (${pkg.bundleFileCount} files).`,
        'success',
        'devstudio'
      );
      setTab('installed');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not install project bundle.', 'error', 'devstudio');
    } finally {
      setImportBusy(false);
    }
  };

  const handleProbeUrl = async () => {
    const target = externalUrl.trim();
    if (!/^https?:\/\//i.test(target)) {
      notify('Enter a valid http(s):// URL to audit.', 'warning', 'devstudio');
      return;
    }
    setProbeBusy(true);
    try {
      const res = await fetch('/api/pwa/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nOS' },
        body: JSON.stringify({ url: target }),
      });
      const json = (await res.json()) as { report?: PwaProbeReport; error?: string };
      if (!res.ok || !json.report) {
        throw new Error(json.error || `Probe failed (HTTP ${res.status})`);
      }
      setProbeReport(json.report);
      if (json.report.manifestName) {
        setAppName(json.report.manifestName);
        setShortName(json.report.manifestName.slice(0, 12));
      }
      notify(
        json.report.embeddable
          ? 'URL passed embeddability check!'
          : 'Site blocks iframe embedding — external tab fallback will be shown.',
        json.report.embeddable ? 'success' : 'warning',
        'devstudio'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to probe URL.', 'error', 'devstudio');
    } finally {
      setProbeBusy(false);
    }
  };

  const handleImportArchiveOrPkg = useCallback(
    async (file: File) => {
      setImportBusy(true);
      try {
        if (file.name.endsWith('.json') || file.name.endsWith('.nospkg')) {
          const text = await file.text();
          const envelope = parseNosPkgFile(text);
          if (envelope.mode === 'bundle' && envelope.files && envelope.files.length > 0) {
            const decoded = envelope.files.map((f) => ({
              path: f.path,
              data: base64ToUint8(f.contentBase64),
              mime: f.mime || guessMimeType(f.path),
              size: f.size,
            }));
            const summary = await analyzeImportedBundle(decoded, envelope.name);
            setImportedBundle(summary);
            setAppName(envelope.name);
            setShortName(envelope.shortName);
            setVersion(envelope.version);
            setAccent(envelope.accent);
            setCaps(envelope.capabilities.filter((c): c is KernelCapability => ALL_CAPS.includes(c as KernelCapability)));
            notify(`Loaded ${envelope.format} bundle "${envelope.name}" (${decoded.length} files).`, 'success', 'devstudio');
          } else {
            setAppName(envelope.name);
            setShortName(envelope.shortName);
            setVersion(envelope.version);
            setAccent(envelope.accent);
            setWrapMode(envelope.mode === 'url' ? 'url' : 'html');
            if (envelope.html) setCode(envelope.html);
            if (envelope.url) setExternalUrl(envelope.url);
            setCaps(envelope.capabilities.filter((c): c is KernelCapability => ALL_CAPS.includes(c as KernelCapability)));
            setTab('wrapper');
            notify(`Imported "${envelope.name}" into PWA Wrapper.`, 'success', 'devstudio');
          }
          return;
        }
        if (file.name.toLowerCase().endsWith('.zip')) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const files = await parseZipArchive(bytes);
          const summary = await analyzeImportedBundle(files, file.name.replace(/\.zip$/i, ''));
          setImportedBundle(summary);
          setAppName(summary.name);
          setShortName(summary.shortName);
          setVersion(summary.version);
          setAccent(summary.accent);
          notify(`Parsed ZIP "${file.name}" (${summary.files.length} files, ${summary.frameworkHint}).`, 'success', 'devstudio');
          return;
        }
        if (file.name.toLowerCase().endsWith('.html')) {
          const html = await file.text();
          setCode(html);
          setAppName(file.name.replace(/\.html?$/i, ''));
          setWrapMode('html');
          setTab('editor');
          notify(`Loaded "${file.name}" into SDK Editor.`, 'success', 'devstudio');
          return;
        }
        notify('Drop a .zip bundle, .nospkg.json, .html file, or select a project folder.', 'warning', 'devstudio');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Import failed.', 'error', 'devstudio');
      } finally {
        setImportBusy(false);
      }
    },
    [notify, setCode]
  );

  const handleFolderPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImportBusy(true);
    try {
      const summary = await importFolderFileList(files);
      setImportedBundle(summary);
      setAppName(summary.name);
      setShortName(summary.shortName);
      setVersion(summary.version);
      setAccent(summary.accent);
      notify(`Loaded folder (${summary.files.length} files, ${summary.frameworkHint}).`, 'success', 'devstudio');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Folder import failed.', 'error', 'devstudio');
    } finally {
      setImportBusy(false);
    }
  };

  const handleInstallImportedBundle = async () => {
    if (!importedBundle) return;
    setImportBusy(true);
    try {
      const pkg = await installBundleFiles({
        appId: slugifyAppId(appName || importedBundle.id),
        name: appName.trim() || importedBundle.name,
        shortName: (shortName || importedBundle.shortName).slice(0, 16),
        description: importedBundle.description,
        entryPoint: importedBundle.entryPoint,
        integrityHash: importedBundle.integrityHash,
        manifestJson: importedBundle.manifestJson,
        files: importedBundle.files,
      });
      notify(
        `Installed "${pkg.name}" (${pkg.serverHosted ? 'hosted multi-file runtime' : 'local IndexedDB bundle'}).`,
        'success',
        'devstudio'
      );
      setTab('installed');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not install bundle.', 'error', 'devstudio');
    } finally {
      setImportBusy(false);
    }
  };

  const exportNosPkg = async () => {
    const id = slugifyAppId(appName);
    if (importedBundle && tab === 'import') {
      const envelope = buildNosPkgEnvelope({
        id,
        name: appName,
        shortName,
        description: importedBundle.description,
        version,
        accent,
        mode: 'bundle',
        entryPoint: importedBundle.entryPoint,
        files: importedBundle.files.map((f) => ({
          path: f.path,
          mime: f.mime,
          size: f.size,
          contentBase64: uint8ToBase64(f.data),
        })),
        integrityHash: importedBundle.integrityHash,
        windowOverlay,
        compatShim,
        capabilities: caps,
        manifestJson: importedBundle.manifestJson || manifestJson,
      });
      downloadTextFile(`${envelope.id}.nospkg.json`, JSON.stringify(envelope, null, 2), 'application/json');
      notify(`Exported ${envelope.id}.nospkg.json (nospkg/v2)`, 'success', 'devstudio');
      return;
    }
    const envelope = buildNosPkgEnvelope({
      id,
      name: appName,
      shortName,
      version,
      accent,
      mode: wrapMode,
      html: code,
      url: externalUrl,
      windowOverlay,
      compatShim,
      capabilities: caps,
      manifestJson,
    });
    downloadTextFile(`${envelope.id}.nospkg.json`, JSON.stringify(envelope, null, 2), 'application/json');
    notify(`Exported ${envelope.id}.nospkg.json`, 'success', 'devstudio');
  };

  const exportStarterKitZip = () => {
    const id = slugifyAppId(appName);
    const enc = new TextEncoder();
    const zipBytes = buildZipArchive([
      {
        path: 'package.json',
        data: enc.encode(
          JSON.stringify(
            {
              name: id,
              version: version || '1.0.0',
              type: 'module',
              scripts: { dev: 'vite', build: 'vite build' },
              devDependencies: { typescript: '^5.8.0', vite: '^6.0.0' },
            },
            null,
            2
          )
        ),
      },
      {
        path: 'nos.app.json',
        data: enc.encode(
          JSON.stringify(
            {
              id,
              name: appName,
              shortName,
              version,
              accent,
              windowOverlay,
              compatShim,
              capabilities: caps,
              entryPoint: 'index.html',
            },
            null,
            2
          )
        ),
      },
      {
        path: 'manifest.webmanifest',
        data: enc.encode(JSON.stringify(validation.normalized, null, 2)),
      },
      {
        path: 'public/sw.js',
        data: enc.encode(buildGeneratedServiceWorker(id)),
      },
      {
        path: 'public/nos-sdk.js',
        data: enc.encode(generateNosSdkClientScript(id, { includeCompat: compatShim })),
      },
      {
        path: 'src/nos-sdk.d.ts',
        data: enc.encode(generateNosSdkTypesDts()),
      },
      {
        path: 'index.html',
        data: enc.encode(
          `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width,initial-scale=1" />\n  <title>${appName}</title>\n  <link rel="manifest" href="./manifest.webmanifest" />\n  <script src="./nos-sdk.js"></script>\n</head>\n<body>\n  <div id="app"></div>\n  <script type="module" src="./src/main.ts"></script>\n</body>\n</html>\n`
        ),
      },
      {
        path: 'src/main.ts',
        data: enc.encode(
          `const root = document.getElementById('app')!;\nroot.innerHTML = '<h1>${appName}</h1><p>Running on ' + (window.nOS?.runtime || 'web') + '</p>';\nwindow.nOS?.notify('Starter app booted!', 'success');\n`
        ),
      },
    ]);
    const copy = new Uint8Array(zipBytes.byteLength);
    copy.set(zipBytes);
    downloadBlobFile(`${id}-nos-starter.zip`, new Blob([copy], { type: 'application/zip' }));
    notify(`Downloaded ${id}-nos-starter.zip`, 'success', 'devstudio');
  };

  return (
    <div className="flex h-full flex-col text-xs">
      {/* Top toolbar */}
      <div
        style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2"
      >
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['editor', 'SDK Editor', Code2],
              ['import', 'Import App', FolderUp],
              ['wrapper', 'PWA Wrapper', Package],
              ['installed', `Installed (${installed.length})`, Globe],
              ['docs', 'SDK & CLI', BookOpen],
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
          <button type="button" onClick={() => void exportNosPkg()} className="nos-btn px-2.5 py-1 text-[11px]">
            <Download className="h-3.5 w-3.5" />
            .nospkg
          </button>
          <button
            type="button"
            onClick={() => {
              if (tab === 'editor') void handleInstallProjectBundle();
              else if (tab === 'import' && importedBundle) void handleInstallImportedBundle();
              else handleInstallWrapped();
            }}
            className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]"
          >
            <Plus className="h-3.5 w-3.5" />
            {tab === 'editor' ? 'Install Project' : 'Install to Desktop'}
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'editor' && (
          <AtomWorkspace
            files={projectFiles}
            onFilesChange={setProjectFiles}
            activeTemplateId={activeTemplateId}
            onSelectTemplate={applyProjectTemplate}
            previewSrcDoc={previewSrcDoc}
            previewKey={previewKey}
            onRunPreview={() => setPreviewKey((k) => k + 1)}
            iframeRef={iframeRef}
            scheme={scheme}
            logs={logs}
            onClearLogs={() => setLogs([])}
            onExportPkg={() => void exportNosPkg()}
            isFocused={isFocused}
            initialVfsPath={args?.path}
            notify={(msg, level) => notify(msg, level ?? 'info', 'devstudio')}
          />
        )}

        {tab === 'import' && (
          <div className="space-y-4 p-4">
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,.nospkg,.json,.html"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportArchiveOrPkg(file);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              className="hidden"
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              onChange={(e) => {
                void handleFolderPick(e.target.files);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleImportArchiveOrPkg(file);
              }}
              style={{
                background: dragActive ? 'color-mix(in srgb, var(--nos-primary) 12%, transparent)' : 'var(--nos-fill)',
                borderColor: dragActive ? 'var(--nos-primary)' : 'var(--nos-border)',
              }}
              className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-7 text-center transition"
            >
              <Upload className="h-8 w-8 text-[var(--nos-primary)]" />
              <div>
                <h3 className="text-sm font-semibold text-[var(--nos-text)]">Bring Your Codebase</h3>
                <p className="mt-1 max-w-md text-[11.5px] text-[var(--nos-muted)]">
                  Drop a built web app <strong>.zip</strong> (Vite, React, Next export, Lovable export), a{' '}
                  <strong>.nospkg.json</strong> v1/v2 package, or pick a local project <strong>dist/</strong> folder.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={importBusy}
                  onClick={() => zipInputRef.current?.click()}
                  className="nos-btn nos-btn-primary px-3 py-1.5 text-[11px]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Select ZIP / .nospkg
                </button>
                <button
                  type="button"
                  disabled={importBusy}
                  onClick={() => folderInputRef.current?.click()}
                  className="nos-btn px-3 py-1.5 text-[11px]"
                >
                  <FolderUp className="h-3.5 w-3.5" />
                  Select Build Folder
                </button>
              </div>
            </div>

            {importedBundle && (
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="space-y-3 rounded-2xl border p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--nos-text)]">{importedBundle.name}</h4>
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                      {importedBundle.frameworkHint} · {importedBundle.files.length} files ·{' '}
                      {formatBytes(importedBundle.totalBytes)} · sha256:{importedBundle.integrityHash.slice(0, 12)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={importBusy}
                    onClick={() => void handleInstallImportedBundle()}
                    className="nos-btn nos-btn-primary px-3 py-1.5 text-[11px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {importBusy ? 'Installing…' : 'Install as Native App'}
                  </button>
                </div>

                {importedBundle.warnings.length > 0 && (
                  <div className="space-y-1">
                    {importedBundle.warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-1.5 text-[11px] text-amber-300">
                        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="max-h-40 overflow-y-auto rounded-xl border border-[var(--nos-border)] bg-black/20 p-2.5 font-mono-tabular text-[10.5px]">
                  {importedBundle.files.slice(0, 40).map((f) => (
                    <div key={f.path} className="flex items-center justify-between gap-3 py-0.5 text-[var(--nos-muted)]">
                      <span className="truncate text-[var(--nos-text)]">{f.path}</span>
                      <span className="shrink-0">{formatBytes(f.size)}</span>
                    </div>
                  ))}
                  {importedBundle.files.length > 40 && (
                    <div className="pt-1 text-[var(--nos-muted)]">
                      …and {importedBundle.files.length - 40} more files
                    </div>
                  )}
                </div>
              </div>
            )}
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

                <div className="flex flex-wrap gap-2">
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
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--nos-muted)]">PWA Start URL (https://)</span>
                      <div className="flex gap-2">
                        <input
                          value={externalUrl}
                          onChange={(e) => setExternalUrl(e.target.value)}
                          placeholder="https://example.com"
                          style={{ background: 'var(--nos-input-bg)', borderColor: 'var(--nos-border)', color: 'var(--nos-text)' }}
                          className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 font-mono-tabular outline-none focus:border-[var(--nos-primary)]"
                        />
                        <button
                          type="button"
                          disabled={probeBusy}
                          onClick={() => void handleProbeUrl()}
                          className="nos-btn shrink-0 px-2.5 py-1.5 text-[11px]"
                        >
                          <Search className="h-3.5 w-3.5" />
                          {probeBusy ? 'Auditing…' : 'Audit URL'}
                        </button>
                      </div>
                    </label>

                    {probeReport && (
                      <div
                        style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)' }}
                        className="space-y-1.5 rounded-xl border p-3 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className={probeReport.embeddable ? 'text-[var(--nos-text-success)]' : 'text-amber-300'}>
                            {probeReport.embeddable ? 'Embeddable in nOS Window' : 'Blocked by Host Frame Policy'}
                          </span>
                          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                            HTTP {probeReport.status}
                            {probeReport.manifestScore !== null ? ` · PWA ${probeReport.manifestScore}/100` : ''}
                          </span>
                        </div>
                        {probeReport.issues.map((issue, i) => (
                          <div key={i} className="text-[10.5px] text-[var(--nos-muted)]">
                            • {issue}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
                  <label className="flex items-center gap-1.5 text-[var(--nos-text)]">
                    <input
                      type="checkbox"
                      checked={windowOverlay}
                      onChange={(e) => setWindowOverlay(e.target.checked)}
                    />
                    Window Controls Overlay
                  </label>
                  <label className="flex items-center gap-1.5 text-[var(--nos-text)]">
                    <input
                      type="checkbox"
                      checked={compatShim}
                      onChange={(e) => setCompatShim(e.target.checked)}
                    />
                    Web-API Compat Shim
                  </label>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--nos-text)]">
                    <Shield className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                    Pre-Granted Kernel Capabilities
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
                  <button type="button" onClick={exportStarterKitZip} className="nos-btn px-3 py-1.5">
                    <Download className="h-3.5 w-3.5" />
                    Starter Kit (.zip)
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
          <div className="space-y-3 p-4">
            <h3 className="text-sm font-semibold text-[var(--nos-text)]">Installed Apps &amp; Bundles</h3>
            {installed.length === 0 ? (
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="rounded-2xl border p-8 text-center text-[var(--nos-muted)]"
              >
                No wrapped apps installed yet. Use SDK Editor, Import App, or PWA Wrapper to install one onto your nOS Desktop.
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
                          v{pkg.version} · {pkg.format || 'nospkg/v1'} · {pkg.mode}
                          {pkg.bundleFileCount ? ` (${pkg.bundleFileCount} files)` : ''} · {pkg.capabilities.length} caps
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
                          if (pkg.serverHosted) {
                            void fetch(`/api/pwa/bundles/${encodeURIComponent(pkg.id)}`, {
                              method: 'DELETE',
                              headers: { 'X-Requested-With': 'nOS' },
                            }).catch(() => {});
                          }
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
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--nos-text)]">
                  @nos/sdk v{NOS_SDK_VERSION} — Pure-TS Universal SDK
                </h3>
                <p className="text-[11px] text-[var(--nos-muted)]">
                  Schema-first JSON-RPC 2.0 contract with automatic Web / nOS / Tauri / Linux drivers.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      'nos-sdk.js',
                      generateNosSdkClientScript(slugifyAppId(appName), { includeCompat: compatShim }),
                      'text/javascript'
                    )
                  }
                  className="nos-btn px-2.5 py-1 text-[11px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  nos-sdk.js
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('nos-sdk.d.ts', generateNosSdkTypesDts(), 'text/plain')}
                  className="nos-btn px-2.5 py-1 text-[11px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  nos-sdk.d.ts
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('nos-compat.js', generateNosCompatScript(), 'text/javascript')}
                  className="nos-btn px-2.5 py-1 text-[11px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  nos-compat.js
                </button>
                <button
                  type="button"
                  onClick={exportStarterKitZip}
                  className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  create-nos-app (.zip)
                </button>
              </div>
            </div>

            <div
              style={{ background: 'var(--nos-code-bg)', borderColor: 'var(--nos-border)' }}
              className="rounded-xl border p-3 font-mono-tabular text-[11px] text-[var(--nos-text)]"
            >
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                CLI Workflow (packages/nos-cli)
              </div>
              <div>node packages/nos-cli/index.mjs init my-app</div>
              <div>node packages/nos-cli/index.mjs validate ./dist</div>
              <div>node packages/nos-cli/index.mjs pack ./dist --out my-app.nospkg.json</div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {NOS_RPC_METHODS.filter((m) => !m.method.startsWith('net.') && !m.method.startsWith('location.')).map((spec) => (
                <div
                  key={spec.method}
                  style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                  className="rounded-xl border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-primary)]">
                      {spec.signature}
                    </div>
                    <span className="font-mono-tabular text-[9.5px] uppercase text-[var(--nos-muted)]">
                      {spec.capability || 'public'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--nos-muted)]">{spec.summary}</p>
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
