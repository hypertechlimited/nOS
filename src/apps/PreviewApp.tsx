import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Highlighter,
  Loader2,
  Pencil,
  RotateCcw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { OsSegmented, OsSlider } from '../components/ui/ExpressiveControls';
import {
  buildEditedImagePath,
  buildImageFilterCss,
  clampCropRect,
  computeCropPresetRect,
  cropRectToPixels,
  DEFAULT_IMAGE_EDIT,
  hasActiveImageEdits,
  imageFormatToMime,
  type CropPresetId,
  type ImageEditState,
  type ImageExportFormat,
  type MarkupStroke,
  type NormalizedCropRect,
} from '../lib/imageEdit';
import { parentVfsPath, vfsDownloadToHost, vfsList, vfsMediaUrl, vfsMkdir, vfsWriteBuffer } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg)$/i;
const MARKUP_COLORS = ['#38bdf8', '#f43f5e', '#fbbf24', '#34d399', '#ffffff', '#000000'];

type EditTab = 'crop' | 'adjust' | 'markup' | 'export';

export const PreviewApp: React.FC<AppRuntimeProps> = ({ args, isFocused, openApp, notify, onTitleChange }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [croppedDataUrl, setCroppedDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [siblings, setSiblings] = useState<string[]>([]);
  const [activePath, setActivePath] = useState(args?.path || '');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Progressive Edit Drawer (collapsed by default for clean viewing)
  const [editOpen, setEditOpen] = useState(false);
  const [editTab, setEditTab] = useState<EditTab>('adjust');
  const [edits, setEdits] = useState<ImageEditState>(DEFAULT_IMAGE_EDIT);

  // Crop state
  const [cropPreset, setCropPreset] = useState<CropPresetId>('free');
  const [cropRect, setCropRect] = useState<NormalizedCropRect>({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const cropDragRef = useRef<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    origin: NormalizedCropRect;
  } | null>(null);

  // Markup state
  const [markupColor, setMarkupColor] = useState('#38bdf8');
  const [markupSize, setMarkupSize] = useState(6);
  const [highlighter, setHighlighter] = useState(false);
  const [strokes, setStrokes] = useState<MarkupStroke[]>([]);
  const activeStrokeRef = useRef<MarkupStroke | null>(null);

  // Export state
  const [exportFormat, setExportFormat] = useState<ImageExportFormat>('png');
  const [exportQuality, setExportQuality] = useState(0.92);
  const [saving, setSaving] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const markupCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setActivePath(args?.path || '');
  }, [args?.path]);

  const lower = activePath.toLowerCase();
  const isVideo = /\.(mp4|webm|mov|ogv)$/.test(lower);
  const isPdf = lower.endsWith('.pdf');
  const isImage = Boolean(activePath) && !isVideo && !isPdf;
  const displayUrl = croppedDataUrl || url;
  const filterCss = useMemo(() => buildImageFilterCss(edits), [edits]);
  const hasEdits = useMemo(
    () => hasActiveImageEdits(edits) || strokes.length > 0 || Boolean(croppedDataUrl),
    [edits, strokes.length, croppedDataUrl]
  );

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
    setEdits(DEFAULT_IMAGE_EDIT);
    setCroppedDataUrl(null);
    setStrokes([]);
    setCropPreset('free');
    setCropRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    setNaturalSize({ w: 0, h: 0 });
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
  const stepSibling = useCallback(
    (dir: -1 | 1) => {
      if (siblings.length <= 1 || currentIdx === -1) return;
      const nextIdx = (currentIdx + dir + siblings.length) % siblings.length;
      setActivePath(siblings[nextIdx]);
    },
    [currentIdx, siblings]
  );

  useEffect(() => {
    if (!isFocused || siblings.length <= 1 || (editOpen && editTab === 'crop')) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.key === 'ArrowLeft') stepSibling(-1);
      else if (e.key === 'ArrowRight') stepSibling(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, siblings.length, editOpen, editTab, stepSibling]);

  // Draw live markup strokes overlay onto synced canvas
  const redrawMarkup = useCallback(
    (extraStroke?: MarkupStroke | null) => {
      const canvas = markupCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      const list = extraStroke ? [...strokes, extraStroke] : strokes;
      for (const stroke of list) {
        if (stroke.points.length === 0) continue;
        ctx.save();
        ctx.strokeStyle = stroke.color;
        ctx.globalAlpha = stroke.opacity;
        ctx.lineWidth = Math.max(1.5, (stroke.size / 1000) * Math.max(w, h));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        stroke.points.forEach((pt, idx) => {
          const px = pt.x * w;
          const py = pt.y * h;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        if (stroke.points.length === 1) {
          const pt = stroke.points[0];
          ctx.lineTo(pt.x * w + 0.5, pt.y * h + 0.5);
        }
        ctx.stroke();
        ctx.restore();
      }
    },
    [strokes]
  );

  useEffect(() => {
    redrawMarkup();
  }, [redrawMarkup, naturalSize, editOpen, editTab, displayUrl]);

  // Bake current image + crop + rotation/flip + filter + markup to an offscreen canvas
  const renderBakedCanvas = useCallback(
    async (optionalCrop?: NormalizedCropRect): Promise<HTMLCanvasElement> => {
      const src = displayUrl;
      if (!src) throw new Error('No image loaded.');
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image for export.'));
        el.src = src;
      });

      const baseW = img.naturalWidth || img.width;
      const baseH = img.naturalHeight || img.height;
      const { sx, sy, sw, sh } = optionalCrop
        ? cropRectToPixels(optionalCrop, baseW, baseH)
        : { sx: 0, sy: 0, sw: baseW, sh: baseH };

      const swap = edits.rot === 90 || edits.rot === 270;
      const canvas = document.createElement('canvas');
      canvas.width = swap ? sh : sw;
      canvas.height = swap ? sw : sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create export canvas.');

      if (exportFormat === 'jpg' && !optionalCrop) {
        ctx.fillStyle = '#0a0e18';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      ctx.save();
      if (filterCss !== 'none' && 'filter' in ctx) {
        ctx.filter = filterCss;
      }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (edits.rot !== 0) ctx.rotate((edits.rot * Math.PI) / 180);
      ctx.scale(edits.flipX ? -1 : 1, edits.flipY ? -1 : 1);
      ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();

      // Burn markup strokes when exporting (not during crop step)
      if (!optionalCrop && strokes.length > 0) {
        for (const stroke of strokes) {
          if (stroke.points.length === 0) continue;
          ctx.save();
          ctx.strokeStyle = stroke.color;
          ctx.globalAlpha = stroke.opacity;
          ctx.lineWidth = Math.max(2, (stroke.size / 1000) * Math.max(canvas.width, canvas.height));
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          stroke.points.forEach((pt, idx) => {
            const px = pt.x * canvas.width;
            const py = pt.y * canvas.height;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          if (stroke.points.length === 1) {
            ctx.lineTo(stroke.points[0].x * canvas.width + 0.5, stroke.points[0].y * canvas.height + 0.5);
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      return canvas;
    },
    [displayUrl, edits, exportFormat, filterCss, strokes]
  );

  const applyCrop = async () => {
    try {
      const canvas = await renderBakedCanvas(cropRect);
      setCroppedDataUrl(canvas.toDataURL('image/png'));
      setNaturalSize({ w: canvas.width, h: canvas.height });
      setEdits(DEFAULT_IMAGE_EDIT);
      setStrokes([]);
      setCropPreset('free');
      setCropRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
      setEditTab('adjust');
      notify(`Cropped to ${canvas.width}×${canvas.height}`, 'success', 'preview');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Crop failed.', 'error', 'preview');
    }
  };

  const handleSaveEdited = async () => {
    if (!activePath || saving) return;
    setSaving(true);
    try {
      const canvas = await renderBakedCanvas();
      const mime = imageFormatToMime(exportFormat);
      const quality = exportFormat === 'png' ? undefined : exportQuality;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Browser could not encode image.'))),
          mime,
          quality
        );
      });
      const buf = await blob.arrayBuffer();
      const outPath = buildEditedImagePath(activePath, exportFormat, hasEdits ? 'edited' : 'converted');
      await vfsMkdir('home:/Pictures').catch(() => {});
      await vfsWriteBuffer(outPath, buf);
      notify(`Saved ${exportFormat.toUpperCase()} (${canvas.width}×${canvas.height}) to ${outPath}`, 'success', 'preview');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save image.', 'error', 'preview');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPng = async () => {
    try {
      const canvas = await renderBakedCanvas();
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG.'))), 'image/png');
      });
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('Clipboard image copy is unavailable in this browser.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      notify('Copied edited PNG to clipboard.', 'success', 'preview');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Copy failed.', 'warning', 'preview');
    }
  };

  const resetAllEdits = () => {
    setZoom(1);
    setEdits(DEFAULT_IMAGE_EDIT);
    setCroppedDataUrl(null);
    setStrokes([]);
    setCropPreset('free');
    setCropRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  };

  // Pointer handlers for crop box
  const onCropPointerDown = (
    e: React.PointerEvent,
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    cropDragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origin: { ...cropRect },
    };
  };

  const onCropPointerMove = (e: React.PointerEvent) => {
    const drag = cropDragRef.current;
    const box = stageBoxRef.current;
    if (!drag || !box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const o = drag.origin;
    if (drag.mode === 'move') {
      setCropRect(clampCropRect({ ...o, x: o.x + dx, y: o.y + dy }));
    } else if (drag.mode === 'se') {
      setCropRect(clampCropRect({ ...o, w: Math.max(0.08, o.w + dx), h: Math.max(0.08, o.h + dy) }));
    } else if (drag.mode === 'sw') {
      const nextX = Math.max(0, Math.min(o.x + o.w - 0.08, o.x + dx));
      setCropRect(clampCropRect({ ...o, x: nextX, w: o.x + o.w - nextX, h: Math.max(0.08, o.h + dy) }));
    } else if (drag.mode === 'ne') {
      const nextY = Math.max(0, Math.min(o.y + o.h - 0.08, o.y + dy));
      setCropRect(clampCropRect({ ...o, y: nextY, w: Math.max(0.08, o.w + dx), h: o.y + o.h - nextY }));
    } else if (drag.mode === 'nw') {
      const nextX = Math.max(0, Math.min(o.x + o.w - 0.08, o.x + dx));
      const nextY = Math.max(0, Math.min(o.y + o.h - 0.08, o.y + dy));
      setCropRect(clampCropRect({ x: nextX, y: nextY, w: o.x + o.w - nextX, h: o.y + o.h - nextY }));
    }
  };

  const onCropPointerUp = () => {
    cropDragRef.current = null;
  };

  // Pointer handlers for freehand markup canvas
  const getMarkupPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    };
  };

  const onMarkupDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editOpen || editTab !== 'markup') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: MarkupStroke = {
      id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      color: markupColor,
      size: highlighter ? markupSize * 2.6 : markupSize,
      opacity: highlighter ? 0.42 : 1,
      points: [getMarkupPoint(e)],
    };
    activeStrokeRef.current = stroke;
    redrawMarkup(stroke);
  };

  const onMarkupMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    cur.points.push(getMarkupPoint(e));
    redrawMarkup(cur);
  };

  const onMarkupUp = () => {
    const cur = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (cur && cur.points.length > 0) {
      setStrokes((prev) => [...prev, cur]);
    }
  };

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

  const cropMode = isImage && editOpen && editTab === 'crop';
  const markupMode = isImage && editOpen && editTab === 'markup';

  return (
    <div className="@container flex h-full w-full flex-col bg-[#060a12] text-[#eef3fb]">
      {/* Compact Responsive Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono-tabular text-white/70">
          {activePath.split('/').pop()}
          {naturalSize.w > 0 && isImage && (
            <span className="hidden @xl:inline ml-2 text-[10px] text-white/45">
              {naturalSize.w}×{naturalSize.h}
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {siblings.length > 1 && (
            <>
              <button type="button" onClick={() => stepSibling(-1)} className="nos-btn p-1.5" title="Previous image">
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="hidden @md:inline font-mono-tabular px-1 text-[10px] text-white/60">
                {currentIdx + 1}/{siblings.length}
              </span>
              <button type="button" onClick={() => stepSibling(1)} className="nos-btn p-1.5" title="Next image">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {isImage && (
            <>
              <button type="button" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))} className="nos-btn hidden @md:inline-flex p-1.5" title="Zoom out">
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="hidden @lg:inline font-mono-tabular w-10 text-center text-[11px]">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} className="nos-btn hidden @md:inline-flex p-1.5" title="Zoom in">
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEdits((p) => ({ ...p, rot: (p.rot + 90) % 360 }))}
                className="nos-btn p-1.5"
                title="Rotate 90°"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditOpen((v) => !v)}
                className={`nos-btn px-2 py-1.5 text-[11px] ${editOpen ? 'nos-btn-primary' : ''}`}
                title="Toggle Edit & Convert Studio"
                aria-label="Toggle edit panel"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden @sm:inline">Edit</span>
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

      {/* Main Content Area: Stage + Collapsible Edit Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          {error ? (
            <p className="text-xs text-red-300">{error}</p>
          ) : !displayUrl ? (
            <p className="text-xs text-white/60">Loading media…</p>
          ) : isVideo ? (
            <video src={displayUrl} controls className="max-h-full max-w-full rounded-xl" />
          ) : isPdf ? (
            <iframe src={displayUrl} title={activePath} className="h-full w-full rounded-xl border border-white/10 bg-white" />
          ) : (
            <div
              ref={stageBoxRef}
              onPointerMove={onCropPointerMove}
              onPointerUp={onCropPointerUp}
              onPointerCancel={onCropPointerUp}
              style={{
                transform: cropMode || markupMode ? undefined : `scale(${zoom})`,
              }}
              className="relative inline-flex max-h-full max-w-full items-center justify-center transition-transform duration-150 select-none"
            >
              <img
                ref={imgRef}
                src={displayUrl}
                alt={activePath}
                draggable={false}
                onLoad={(e) => {
                  setNaturalSize({
                    w: e.currentTarget.naturalWidth,
                    h: e.currentTarget.naturalHeight,
                  });
                }}
                style={{
                  filter: filterCss === 'none' ? undefined : filterCss,
                  transform: `rotate(${edits.rot}deg) scaleX(${edits.flipX ? -1 : 1}) scaleY(${edits.flipY ? -1 : 1})`,
                }}
                className="block max-h-[calc(100vh-12rem)] max-w-full rounded-xl object-contain transition-[filter,transform] duration-150"
              />

              {/* Freehand Markup Overlay Canvas */}
              {isImage && (strokes.length > 0 || markupMode) && (
                <canvas
                  ref={markupCanvasRef}
                  onPointerDown={onMarkupDown}
                  onPointerMove={onMarkupMove}
                  onPointerUp={onMarkupUp}
                  onPointerCancel={onMarkupUp}
                  className={`absolute inset-0 h-full w-full rounded-xl ${
                    markupMode ? 'cursor-crosshair pointer-events-auto touch-none' : 'pointer-events-none'
                  }`}
                />
              )}

              {/* Interactive Crop Overlay */}
              {cropMode && (
                <div className="absolute inset-0 overflow-hidden rounded-xl bg-black/50">
                  <div
                    onPointerDown={(e) => onCropPointerDown(e, 'move')}
                    style={{
                      left: `${cropRect.x * 100}%`,
                      top: `${cropRect.y * 100}%`,
                      width: `${cropRect.w * 100}%`,
                      height: `${cropRect.h * 100}%`,
                    }}
                    className="absolute cursor-move border-2 border-cyan-300 bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                  >
                    {/* Rule of thirds guides */}
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                      {Array.from({ length: 9 }).map((_, idx) => (
                        <div key={idx} className="border border-white/20" />
                      ))}
                    </div>
                    {/* Corner Resize Handles */}
                    {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                      <div
                        key={corner}
                        onPointerDown={(e) => onCropPointerDown(e, corner)}
                        className={`absolute h-3.5 w-3.5 rounded-full border-2 border-[#060a12] bg-cyan-300 ${
                          corner === 'nw'
                            ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                            : corner === 'ne'
                            ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                            : corner === 'sw'
                            ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                            : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Progressive Edit & Convert Drawer */}
        {isImage && editOpen && (
          <aside className="absolute inset-y-0 right-0 z-30 flex w-64 max-w-[85vw] flex-col border-l border-white/10 bg-[#080d18]/95 backdrop-blur-md @xl:static @xl:bg-black/30">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
              <span className="text-[11px] font-semibold">Edit &amp; Convert</span>
              <div className="flex items-center gap-1">
                {hasEdits && (
                  <button type="button" onClick={resetAllEdits} className="rounded px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-white/10">
                    Reset
                  </button>
                )}
                <button type="button" onClick={() => setEditOpen(false)} className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white @xl:hidden">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="border-b border-white/10 p-2">
              <OsSegmented
                size="sm"
                value={editTab}
                onChange={setEditTab}
                options={[
                  { id: 'crop', label: 'Crop' },
                  { id: 'adjust', label: 'Color' },
                  { id: 'markup', label: 'Draw' },
                  { id: 'export', label: 'Save' },
                ]}
              />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 text-xs space-y-3">
              {editTab === 'crop' && (
                <>
                  <div className="text-[11px] text-white/65">Aspect Ratio</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['free', '1:1', '4:3', '16:9', '9:16'] as CropPresetId[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCropPreset(preset);
                          setCropRect(computeCropPresetRect(preset, naturalSize.w || 16, naturalSize.h || 9));
                        }}
                        className={`nos-btn justify-center py-1 text-[10px] ${cropPreset === preset ? 'nos-btn-primary' : ''}`}
                      >
                        {preset === 'free' ? 'Free' : preset}
                      </button>
                    ))}
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[10px] text-white/65 font-mono-tabular">
                    Selection: {Math.round(cropRect.w * (naturalSize.w || 0))} × {Math.round(cropRect.h * (naturalSize.h || 0))} px
                  </div>
                  <button type="button" onClick={() => void applyCrop()} className="nos-btn nos-btn-primary w-full justify-center py-1.5 text-[11px]">
                    <Crop className="h-3.5 w-3.5" /> Apply Crop
                  </button>
                </>
              )}

              {editTab === 'adjust' && (
                <>
                  <div className="space-y-2">
                    <div>
                      <div className="flex justify-between text-[10px] text-white/65">
                        <span>Brightness</span>
                        <span className="font-mono-tabular text-white">{Math.round(edits.brightness * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        value={edits.brightness}
                        onChange={(v) => setEdits((p) => ({ ...p, brightness: v }))}
                        ariaLabel="Brightness"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-white/65">
                        <span>Contrast</span>
                        <span className="font-mono-tabular text-white">{Math.round(edits.contrast * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        value={edits.contrast}
                        onChange={(v) => setEdits((p) => ({ ...p, contrast: v }))}
                        ariaLabel="Contrast"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-white/65">
                        <span>Saturation</span>
                        <span className="font-mono-tabular text-white">{Math.round(edits.saturation * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0}
                        max={2}
                        step={0.05}
                        value={edits.saturation}
                        onChange={(v) => setEdits((p) => ({ ...p, saturation: v }))}
                        ariaLabel="Saturation"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEdits((p) => ({ ...p, grayscale: !p.grayscale }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${edits.grayscale ? 'nos-btn-primary' : ''}`}
                    >
                      B&amp;W
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdits((p) => ({ ...p, sepia: !p.sepia }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${edits.sepia ? 'nos-btn-primary' : ''}`}
                    >
                      Sepia
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdits((p) => ({ ...p, invert: !p.invert }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${edits.invert ? 'nos-btn-primary' : ''}`}
                    >
                      Invert
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 border-t border-white/10 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setEdits((p) => ({ ...p, flipX: !p.flipX }))}
                      className={`nos-btn justify-center py-1.5 text-[10px] ${edits.flipX ? 'nos-btn-primary' : ''}`}
                      title="Flip horizontal"
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdits((p) => ({ ...p, flipY: !p.flipY }))}
                      className={`nos-btn justify-center py-1.5 text-[10px] ${edits.flipY ? 'nos-btn-primary' : ''}`}
                      title="Flip vertical"
                    >
                      <FlipVertical2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdits(DEFAULT_IMAGE_EDIT)}
                      className="nos-btn justify-center py-1.5 text-[10px]"
                      title="Reset adjustments"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}

              {editTab === 'markup' && (
                <>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHighlighter(false)}
                      className={`nos-btn flex-1 justify-center py-1.5 text-[10px] ${!highlighter ? 'nos-btn-primary' : ''}`}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Pen
                    </button>
                    <button
                      type="button"
                      onClick={() => setHighlighter(true)}
                      className={`nos-btn flex-1 justify-center py-1.5 text-[10px] ${highlighter ? 'nos-btn-primary' : ''}`}
                    >
                      <Highlighter className="h-3.5 w-3.5" /> Highlight
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 text-[10px] text-white/65">Color</div>
                    <div className="flex items-center gap-2">
                      {MARKUP_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setMarkupColor(c)}
                          aria-label={`Select color ${c}`}
                          style={{ backgroundColor: c }}
                          className={`h-6 w-6 rounded-full border-2 transition-transform ${
                            markupColor === c ? 'scale-110 border-cyan-300' : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[10px] text-white/65">
                      <span>Brush Size</span>
                      <span className="font-mono-tabular text-white">{markupSize}px</span>
                    </div>
                    <OsSlider
                      min={2}
                      max={18}
                      step={1}
                      value={markupSize}
                      onChange={setMarkupSize}
                      ariaLabel="Brush size"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={() => setStrokes((p) => p.slice(0, -1))}
                      className="nos-btn justify-center py-1.5 text-[10px]"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Undo
                    </button>
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={() => setStrokes([])}
                      className="nos-btn nos-btn-danger justify-center py-1.5 text-[10px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Clear
                    </button>
                  </div>
                </>
              )}

              {editTab === 'export' && (
                <>
                  <div className="space-y-1.5">
                    <div className="text-[10px] text-white/65">Output Format</div>
                    <OsSegmented
                      size="sm"
                      value={exportFormat}
                      onChange={setExportFormat}
                      options={[
                        { id: 'png', label: 'PNG' },
                        { id: 'jpg', label: 'JPG' },
                        { id: 'webp', label: 'WEBP' },
                      ]}
                    />
                  </div>

                  {exportFormat !== 'png' && (
                    <div>
                      <div className="flex justify-between text-[10px] text-white/65">
                        <span>Quality</span>
                        <span className="font-mono-tabular text-white">{Math.round(exportQuality * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0.4}
                        max={1}
                        step={0.02}
                        value={exportQuality}
                        onChange={setExportQuality}
                        ariaLabel="Export quality"
                      />
                    </div>
                  )}

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[10px] text-white/65 space-y-1">
                    <div className="flex justify-between">
                      <span>Dimensions</span>
                      <span className="font-mono-tabular text-white">
                        {naturalSize.w > 0 ? `${naturalSize.w}×${naturalSize.h}` : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Destination</span>
                      <span className="font-mono-tabular text-cyan-300">home:/Pictures/</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveEdited()}
                    className="nos-btn nos-btn-primary w-full justify-center py-2 text-[11px]"
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save as {exportFormat.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyPng()}
                    className="nos-btn w-full justify-center py-1.5 text-[11px]"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy PNG
                  </button>
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default PreviewApp;
