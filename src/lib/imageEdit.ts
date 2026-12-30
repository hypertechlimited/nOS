/**
 * Pure image editing & format conversion math helpers for Preview App.
 */

export type ImageExportFormat = 'png' | 'jpg' | 'webp';
export type CropPresetId = 'free' | '1:1' | '4:3' | '16:9' | '9:16';

export interface ImageEditState {
  brightness: number; // 0.5..1.5
  contrast: number; // 0.5..1.5
  saturation: number; // 0..2
  grayscale: boolean;
  sepia: boolean;
  invert: boolean;
  rot: number; // 0 | 90 | 180 | 270
  flipX: boolean;
  flipY: boolean;
}

export const DEFAULT_IMAGE_EDIT: ImageEditState = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  grayscale: false,
  sepia: false,
  invert: false,
  rot: 0,
  flipX: false,
  flipY: false,
};

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0.05..1
  h: number; // 0.05..1
}

export interface MarkupStroke {
  id: string;
  color: string;
  size: number; // relative to 1000px width
  opacity: number;
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

export function hasActiveImageEdits(state: ImageEditState): boolean {
  return (
    Math.abs(state.brightness - 1) > 0.005 ||
    Math.abs(state.contrast - 1) > 0.005 ||
    Math.abs(state.saturation - 1) > 0.005 ||
    state.grayscale ||
    state.sepia ||
    state.invert ||
    state.rot !== 0 ||
    state.flipX ||
    state.flipY
  );
}

export function buildImageFilterCss(state: ImageEditState): string {
  const parts: string[] = [];
  if (Math.abs(state.brightness - 1) > 0.005) parts.push(`brightness(${state.brightness.toFixed(2)})`);
  if (Math.abs(state.contrast - 1) > 0.005) parts.push(`contrast(${state.contrast.toFixed(2)})`);
  if (Math.abs(state.saturation - 1) > 0.005) parts.push(`saturate(${state.saturation.toFixed(2)})`);
  if (state.grayscale) parts.push('grayscale(1)');
  if (state.sepia) parts.push('sepia(0.85)');
  if (state.invert) parts.push('invert(1)');
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function computeCropPresetRect(
  preset: CropPresetId,
  imageWidth: number,
  imageHeight: number
): NormalizedCropRect {
  if (preset === 'free' || imageWidth <= 0 || imageHeight <= 0) {
    return { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  }
  const ratioMap: Record<Exclude<CropPresetId, 'free'>, number> = {
    '1:1': 1,
    '4:3': 4 / 3,
    '16:9': 16 / 9,
    '9:16': 9 / 16,
  };
  const targetRatio = ratioMap[preset];
  const imgRatio = imageWidth / imageHeight;

  let w = 0.86;
  let h = (w * imgRatio) / targetRatio;
  if (h > 0.86) {
    h = 0.86;
    w = (h * targetRatio) / imgRatio;
  }
  return {
    x: Math.round(((1 - w) / 2) * 1000) / 1000,
    y: Math.round(((1 - h) / 2) * 1000) / 1000,
    w: Math.round(w * 1000) / 1000,
    h: Math.round(h * 1000) / 1000,
  };
}

export function clampCropRect(rect: NormalizedCropRect): NormalizedCropRect {
  const w = Math.max(0.05, Math.min(1, Number.isFinite(rect.w) ? rect.w : 1));
  const h = Math.max(0.05, Math.min(1, Number.isFinite(rect.h) ? rect.h : 1));
  const x = Math.max(0, Math.min(1 - w, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.max(0, Math.min(1 - h, Number.isFinite(rect.y) ? rect.y : 0));
  return { x, y, w, h };
}

export function cropRectToPixels(
  rect: NormalizedCropRect,
  width: number,
  height: number
): { sx: number; sy: number; sw: number; sh: number } {
  const safe = clampCropRect(rect);
  const sx = Math.round(safe.x * width);
  const sy = Math.round(safe.y * height);
  const sw = Math.max(1, Math.min(width - sx, Math.round(safe.w * width)));
  const sh = Math.max(1, Math.min(height - sy, Math.round(safe.h * height)));
  return { sx, sy, sw, sh };
}

export function buildEditedImagePath(sourcePath: string, format: ImageExportFormat, suffix = 'edited'): string {
  const fileName = (sourcePath || 'image.png').split('/').pop() || 'image.png';
  const base = fileName.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 56) || 'image';
  const stamp = Math.floor(Date.now() / 1000).toString(36).slice(-4);
  return `home:/Pictures/${base}-${suffix}-${stamp}.${format}`;
}

export function imageFormatToMime(format: ImageExportFormat): string {
  if (format === 'jpg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}
