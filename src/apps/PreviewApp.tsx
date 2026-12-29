import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { parentVfsPath, vfsDownloadToHost, vfsList, vfsMediaUrl } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg)$/i;

export const PreviewApp: React.FC<AppRuntimeProps> = ({ args, isFocused, openApp, notify, onTitleChange }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [siblings, setSiblings] = useState<string[]>([]);
  const [activePath, setActivePath] = useState(args?.path || '');

  useEffect(() => {
    setActivePath(args?.path || '');
  }, [args?.path]);

  const lower = activePath.toLowerCase();
  const isVideo = /\.(mp4|webm|mov|ogv)$/.test(lower);
  const isPdf = lower.endsWith('.pdf');

  useEffect(() => {
    if (!activePath) return;
    let cancelled = false;
    const parentDir = parentVfsPath(activePath);
    vfsList(parentDir)
      .then((items) => {
        if (cancelled) return;
        const images = items.filter((e) => !e.isDirectory && IMAGE_EXT_RE.test(e.name)).map((e) => e.path);
        setSiblings(images);
      })
      .catch(() => {
        if (!cancelled) setSiblings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activePath]);

  useEffect(() => {
    if (!activePath) return;
    let revokeUrl: string | null = null;
    onTitleChange?.(`Preview — ${activePath.split('/').pop()}`);
    setZoom(1);
    setRot(0);
    setFlipX(false);
    setFlipY(false);
    vfsMediaUrl(activePath)
      .then((res) => {
        setUrl(res.url);
        if (res.revoke) revokeUrl = res.url;
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load media.'));
    return () => {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [activePath, onTitleChange]);

  const currentIdx = siblings.indexOf(activePath);
  const stepSibling = (dir: -1 | 1) => {
    if (siblings.length <= 1 || currentIdx === -1) return;
    const nextIdx = (currentIdx + dir + siblings.length) % siblings.length;
    setActivePath(siblings[nextIdx]);
  };

  useEffect(() => {
    if (!isFocused || siblings.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') stepSibling(-1);
      else if (e.key === 'ArrowRight') stepSibling(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!activePath) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-xs text-[var(--nos-muted)]">
        <p>Open an image, PDF, or video from Files to inspect it here.</p>
        <button type="button" onClick={() => openApp('files', { path: 'home:/Pictures' })} className="nos-btn nos-btn-primary">
          <FolderOpen className="h-3.5 w-3.5" /> Browse Pictures
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col bg-[#060a12] text-[#eef3fb]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono-tabular text-white/70">{activePath}</span>
        <div className="flex items-center gap-1">
          {siblings.length > 1 && (
            <>
              <button type="button" onClick={() => stepSibling(-1)} className="nos-btn p-1.5" title="Previous image">
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-tabular px-1 text-[10px] text-white/60">
                {currentIdx + 1}/{siblings.length}
              </span>
              <button type="button" onClick={() => stepSibling(1)} className="nos-btn p-1.5" title="Next image">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {!isVideo && !isPdf && (
            <>
              <button type="button" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))} className="nos-btn p-1.5" title="Zoom out">
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-tabular w-11 text-center text-[11px]">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} className="nos-btn p-1.5" title="Zoom in">
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setRot((r) => (r + 90) % 360)} className="nos-btn p-1.5" title="Rotate 90°">
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setFlipX((v) => !v)} className={`nos-btn p-1.5 ${flipX ? 'nos-btn-primary' : ''}`} title="Flip horizontal">
                <FlipHorizontal2 className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setFlipY((v) => !v)} className={`nos-btn p-1.5 ${flipY ? 'nos-btn-primary' : ''}`} title="Flip vertical">
                <FlipVertical2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setRot(0);
                  setFlipX(false);
                  setFlipY(false);
                }}
                className="nos-btn p-1.5"
                title="Reset view"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => vfsDownloadToHost(activePath).catch((err) => notify(err instanceof Error ? err.message : 'Download failed.', 'error'))}
            className="nos-btn p-1.5"
            title="Download to host"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        {error ? (
          <p className="text-xs text-red-300">{error}</p>
        ) : !url ? (
          <p className="text-xs text-white/60">Loading media…</p>
        ) : isVideo ? (
          <video src={url} controls className="max-h-full max-w-full rounded-xl" />
        ) : isPdf ? (
          <iframe src={url} title={activePath} className="h-full w-full rounded-xl border border-white/10 bg-white" />
        ) : (
          <img
            src={url}
            alt={activePath}
            style={{
              transform: `scale(${zoom}) rotate(${rot}deg) scaleX(${flipX ? -1 : 1}) scaleY(${flipY ? -1 : 1})`,
            }}
            className="max-h-full max-w-full rounded-xl object-contain transition-transform duration-150"
          />
        )}
      </div>
    </div>
  );
};

export default PreviewApp;
