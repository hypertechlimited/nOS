import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Download, Eraser, FolderOpen, Minus, Pen, Redo2, Save, Shapes, Square, Trash2, Undo2 } from 'lucide-react';
import { SHAPE_LIBRARY, SHAPE_MAP } from '../lib/shapes';
import { vfsWriteBuffer } from '../lib/vfs';
import { OsSwitch, ShapeIcon } from '../components/ui/ExpressiveControls';
import type { AppRuntimeProps } from '../types/os';

type Tool = 'pen' | 'eraser' | 'line' | 'rect' | 'circle' | 'shape';
const SWATCHES = ['#eef3fb', '#6da8ff', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#f97316', '#0b1220'];

export const DrawApp: React.FC<AppRuntimeProps> = ({ isFocused, settings, notify, playSound }) => {
  const [tool, setTool] = useState<Tool>('pen');
  const [selectedShapeId, setSelectedShapeId] = useState<string>('star');
  const [shapeFilled, setShapeFilled] = useState<boolean>(false);
  const [shapePickerOpen, setShapePickerOpen] = useState<boolean>(false);
  const [color, setColor] = useState('#6da8ff');
  const [size, setSize] = useState(4);
  const [bgColor, setBgColor] = useState<'#0d1424' | '#ffffff'>('#0d1424');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef<{ active: boolean; startX: number; startY: number; snapshot: ImageData | null }>({
    active: false,
    startX: 0,
    startY: 0,
    snapshot: null,
  });
  const undoStack = useRef<ImageData[]>([]);
  const redoStack = useRef<ImageData[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 1280;
    canvas.height = 760;
    ctx.fillStyle = '#0d1424';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    undoStack.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
  }, []);

  const coords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const pushHistory = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > 25) undoStack.current.shift();
    redoStack.current = [];
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = coords(e);
    drawingRef.current = {
      active: true,
      startX: x,
      startY: y,
      snapshot: ctx.getImageData(0, 0, canvas.width, canvas.height),
    };
    ctx.strokeStyle = tool === 'eraser' ? bgColor : color;
    ctx.fillStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (tool === 'pen' || tool === 'eraser') {
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = coords(e);
    const { startX, startY, snapshot } = drawingRef.current;

    if (tool === 'pen' || tool === 'eraser') {
      ctx.lineTo(x, y);
      ctx.stroke();
    } else if (snapshot) {
      ctx.putImageData(snapshot, 0, 0);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = size;
      if (tool === 'shape') {
        const def = SHAPE_MAP[selectedShapeId];
        if (def) {
          const radius = Math.max(12, Math.hypot(x - startX, y - startY));
          def.drawCanvas(ctx, startX, startY, radius, shapeFilled);
        }
        return;
      }
      ctx.beginPath();
      if (tool === 'line') {
        ctx.moveTo(startX, startY);
        ctx.lineTo(x, y);
      } else if (tool === 'rect') {
        ctx.rect(startX, startY, x - startX, y - startY);
      } else if (tool === 'circle') {
        const r = Math.hypot(x - startX, y - startY);
        ctx.arc(startX, startY, r, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  };

  const onUp = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    pushHistory();
  };

  const undo = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || undoStack.current.length <= 1) return;
    const cur = undoStack.current.pop()!;
    redoStack.current.push(cur);
    ctx.putImageData(undoStack.current[undoStack.current.length - 1], 0, 0);
  }, []);

  const redo = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || redoStack.current.length === 0) return;
    const next = redoStack.current.pop()!;
    undoStack.current.push(next);
    ctx.putImageData(next, 0, 0);
  }, []);

  const clearCanvas = (fill = bgColor) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    pushHistory();
  };

  const savePng = useCallback(() => {
    canvasRef.current?.toBlob(async (blob) => {
      if (!blob) return;
      try {
        const name = `sketch-${Date.now()}.png`;
        await vfsWriteBuffer(`home:/Pictures/${name}`, await blob.arrayBuffer());
        playSound('sync');
        notify(`Saved sketch to home:/Pictures/${name}`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Save failed.', 'error');
      }
    }, 'image/png');
  }, [notify, playSound]);

  const downloadPng = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sketch-${Date.now()}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  };

  const handleImportImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        pushHistory();
        notify(`Loaded "${file.name}" onto canvas.`, 'success');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      } else if (key === 's') {
        e.preventDefault();
        savePng();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, undo, redo, savePng]);

  const tools: Array<{ id: Tool; icon: React.ComponentType<{ className?: string }>; label: string }> = [
    { id: 'pen', icon: Pen, label: 'Pen' },
    { id: 'eraser', icon: Eraser, label: 'Eraser' },
    { id: 'line', icon: Minus, label: 'Line' },
    { id: 'rect', icon: Square, label: 'Rectangle' },
    { id: 'circle', icon: Circle, label: 'Circle' },
    { id: 'shape', icon: Shapes, label: 'Shape Library' },
  ];

  return (
    <div className="relative flex h-full w-full flex-col bg-[#080d17] text-[#eef3fb]">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
        <div className="flex items-center gap-1">
          {tools.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTool(t.id);
                  if (t.id === 'shape') setShapePickerOpen((v) => !v);
                  else setShapePickerOpen(false);
                }}
                className={`nos-btn p-1.5 ${tool === t.id ? 'nos-btn-primary' : ''}`}
                title={t.label}
              >
                {t.id === 'shape' ? <ShapeIcon shapeId={selectedShapeId} className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 px-1">
          {SWATCHES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setColor(s)}
              className={`h-5 w-5 rounded-full border ${color === s ? 'scale-110 border-white' : 'border-white/25'}`}
              style={{ background: s }}
              title={s}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            aria-label="Custom color"
            className="ml-1 h-5 w-6 cursor-pointer rounded border border-white/20 bg-transparent p-0"
          />
        </div>

        <input
          type="range"
          min={1}
          max={28}
          value={size}
          onChange={(e) => setSize(Number(e.target.value))}
          className="w-20"
          title="Brush size"
        />

        <button
          type="button"
          onClick={() => {
            const nextBg = bgColor === '#0d1424' ? '#ffffff' : '#0d1424';
            setBgColor(nextBg);
            if (nextBg === '#ffffff' && color === '#eef3fb') setColor('#0b1220');
            if (nextBg === '#0d1424' && color === '#0b1220') setColor('#eef3fb');
            clearCanvas(nextBg);
          }}
          className="nos-btn py-1 px-2 text-[11px]"
          title="Switch canvas paper background"
        >
          {bgColor === '#0d1424' ? 'Dark' : 'White'}
        </button>

        <div className="ml-auto flex items-center gap-1">
          <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImportImage} />
          <button type="button" onClick={() => fileInputRef.current?.click()} className="nos-btn p-1.5" title="Import image">
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={undo} className="nos-btn p-1.5" title="Undo (Ctrl+Z)">
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={redo} className="nos-btn p-1.5" title="Redo (Ctrl+Y)">
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => clearCanvas()} className="nos-btn p-1.5" title="Clear">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={downloadPng} className="nos-btn p-1.5" title="Download PNG">
            <Download className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={savePng} className="nos-btn nos-btn-primary py-1 text-xs">
            <Save className="h-3.5 w-3.5" /> Save PNG
          </button>
        </div>
      </div>

      {shapePickerOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d1526] px-3 py-2 text-xs">
          <div className="flex flex-1 items-center gap-1 overflow-x-auto pb-0.5">
            {SHAPE_LIBRARY.map((sh) => {
              const active = selectedShapeId === sh.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => {
                    setSelectedShapeId(sh.id);
                    setTool('shape');
                  }}
                  title={`${sh.name} (${sh.category})`}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-white/75 hover:bg-white/10'
                  }`}
                >
                  <ShapeIcon shapeId={sh.id} className="h-3.5 w-3.5" />
                  <span className="whitespace-nowrap">{sh.name}</span>
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-2 pl-2">
            <span className="text-[11px] text-white/70">Fill</span>
            <OsSwitch
              size="sm"
              checked={shapeFilled}
              reducedMotion={settings.reducedMotion}
              ariaLabel="Fill stamped shape"
              onChange={setShapeFilled}
            />
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
          className="max-h-full max-w-full cursor-crosshair rounded-2xl border border-white/15 shadow-xl touch-none"
        />
      </div>
    </div>
  );
};

export default DrawApp;
