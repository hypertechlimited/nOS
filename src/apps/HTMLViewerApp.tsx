import React, { useEffect, useState } from 'react';
import { Code2, Eye, Save, Shield } from 'lucide-react';
import { vfsReadText, vfsWriteText } from '../lib/vfs';
import { OsSwitch } from '../components/ui/ExpressiveControls';
import type { AppRuntimeProps } from '../types/os';

const DEFAULT_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #091122; color: #f8fafc; font-family: system-ui, sans-serif; }
  .box { padding: 28px; border-radius: 20px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.15); text-align: center; }
</style>
</head>
<body>
  <div class="box">
    <h2>Isolated HTML Viewer</h2>
    <p>Rendered safely inside a sandboxed opaque-origin iframe.</p>
  </div>
</body>
</html>`;

export const HTMLViewerApp: React.FC<AppRuntimeProps> = ({ args, notify, onTitleChange }) => {
  const [path, setPath] = useState(args?.path || 'home:/Projects/LiquidCard.html');
  const [source, setSource] = useState(DEFAULT_HTML);
  const [view, setView] = useState<'split' | 'preview' | 'source'>('preview');
  const [allowScripts, setAllowScripts] = useState(false);

  useEffect(() => {
    const target = args?.path || 'home:/Projects/LiquidCard.html';
    setPath(target);
    onTitleChange?.(`HTML Viewer — ${target.split('/').pop()}`);
    vfsReadText(target)
      .then(setSource)
      .catch(() => {});
  }, [args?.path, onTitleChange]);

  const handleSave = async () => {
    try {
      await vfsWriteText(path, source);
      notify(`Saved ${path}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.', 'error');
    }
  };

  // Inject strict CSP meta unless user explicitly allows scripts
  const cspMeta = allowScripts
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;">`
    : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;">`;

  const srcDoc = source.includes('<head>')
    ? source.replace('<head>', `<head>${cspMeta}`)
    : `${cspMeta}${source}`;

  return (
    <div className="flex h-full w-full flex-col bg-[#080d17] text-xs text-[#eef3fb]">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2">
        <button type="button" onClick={() => setView('preview')} className={`nos-btn py-1 ${view === 'preview' ? 'nos-btn-primary' : ''}`}>
          <Eye className="h-3.5 w-3.5" /> Preview
        </button>
        <button type="button" onClick={() => setView('split')} className={`nos-btn py-1 ${view === 'split' ? 'nos-btn-primary' : ''}`}>
          Split
        </button>
        <button type="button" onClick={() => setView('source')} className={`nos-btn py-1 ${view === 'source' ? 'nos-btn-primary' : ''}`}>
          <Code2 className="h-3.5 w-3.5" /> Source
        </button>
        <div className="ml-2 flex items-center gap-2 text-[11px] text-white/75">
          <Shield className="h-3.5 w-3.5 text-[#6da8ff]" />
          <span>Allow inline JS</span>
          <OsSwitch
            size="sm"
            checked={allowScripts}
            ariaLabel="Allow inline JS"
            onChange={setAllowScripts}
          />
        </div>
        <button type="button" onClick={handleSave} className="nos-btn ml-auto py-1">
          <Save className="h-3.5 w-3.5" /> Save
        </button>
      </div>

      <div className={`grid min-h-0 flex-1 ${view === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
        {(view === 'source' || view === 'split') && (
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="resize-none border-b border-white/10 bg-black/35 p-3 font-mono-tabular text-[11px] leading-relaxed text-[#e2e8f0] outline-none md:border-b-0 md:border-r"
            spellCheck={false}
          />
        )}
        {(view === 'preview' || view === 'split') && (
          <iframe
            title="Isolated HTML Preview"
            sandbox={allowScripts ? 'allow-scripts' : ''}
            srcDoc={srcDoc}
            className="h-full w-full border-0 bg-[#091122]"
          />
        )}
      </div>
    </div>
  );
};

export default HTMLViewerApp;
