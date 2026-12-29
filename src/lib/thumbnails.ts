import type { WindowThumbnail } from '../types/os';

const MAX_THUMB_WIDTH = 320;
const MAX_THUMB_HEIGHT = 200;

/**
 * Safely captures a lightweight thumbnail preview for an open window DOM node.
 * For windows containing a live <canvas> (Draw, GPU Lab), grabs a downscaled
 * image frame; otherwise extracts clean short text excerpts without cloning
 * heavyweight interactive DOM subtrees.
 */
export function captureWindowThumbnail(windowId: string): WindowThumbnail | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(`[data-window-id="${CSS.escape(windowId)}"]`);
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1.6;

  let dataUrl: string | null = null;
  const canvas = el.querySelector<HTMLCanvasElement>('canvas');
  if (canvas && canvas.width > 0 && canvas.height > 0) {
    try {
      const scale = Math.min(1, MAX_THUMB_WIDTH / canvas.width, MAX_THUMB_HEIGHT / canvas.height);
      const w = Math.max(16, Math.round(canvas.width * scale));
      const h = Math.max(16, Math.round(canvas.height * scale));
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#070b14';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(canvas, 0, 0, w, h);
        const url = off.toDataURL('image/jpeg', 0.68);
        if (url.length > 64) dataUrl = url;
      }
    } catch {
      // Guard against WebGL preserveDrawingBuffer=false or tainted canvases
      dataUrl = null;
    }
  }

  // Gather compact visible lines for live miniature DOM card rendering
  const body = el.querySelector<HTMLElement>('.nos-window-body');
  const rawText = (body?.innerText || '').trim();
  const excerpt = rawText
    ? rawText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .slice(0, 5)
        .map((line) => (line.length > 52 ? `${line.slice(0, 51)}…` : line))
    : [];

  return {
    windowId,
    dataUrl,
    excerpt,
    aspect,
    capturedAt: Date.now(),
  };
}
