/**
 * Pure media-export & studio calculation helpers for nOS Video Player.
 * Handles MP3 encoding (via @breezystack/lamejs), VFS path naming,
 * video filter/transform strings, A–B range validation, frame stepping,
 * contact-sheet layout math, and bookmark/subtitle serialization.
 */

import type { SubtitleCue } from './subtitles';

export type Mp3Bitrate = 128 | 192 | 320;
export type SnapshotFormat = 'png' | 'jpg' | 'webp';

export interface VideoAdjustments {
  brightness: number; // 0.5 .. 1.5 (1 = default)
  contrast: number; // 0.5 .. 1.5 (1 = default)
  saturation: number; // 0 .. 2 (1 = default)
  grayscale: boolean;
  sepia: boolean;
  flipX: boolean;
  flipY: boolean;
  rotation: 0 | 90 | 180 | 270;
}

export const DEFAULT_VIDEO_ADJUSTMENTS: VideoAdjustments = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  grayscale: false,
  sepia: false,
  flipX: false,
  flipY: false,
  rotation: 0,
};

export interface TrimRange {
  startSec: number;
  endSec: number;
}

export interface ExportableBookmark {
  timeSec: number;
  label: string;
}

export function formatClockCompact(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatStampForFilename(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}-${String(mins).padStart(2, '0')}-${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}-${String(secs).padStart(2, '0')}`;
}

export function sanitizeMediaBasename(filePathOrName: string): string {
  const rawName = (filePathOrName || '').split('/').pop() || 'video';
  const noExt = rawName.replace(/\.[a-z0-9]{1,8}$/i, '');
  const cleaned = noExt
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 64);
  return cleaned || 'video';
}

export function buildSnapshotPath(
  videoPath: string,
  timeSec: number,
  format: SnapshotFormat = 'png',
  suffix?: string
): string {
  const base = sanitizeMediaBasename(videoPath);
  const stamp = formatStampForFilename(timeSec);
  const cleanSuffix = suffix ? `-${suffix.replace(/[^a-zA-Z0-9_-]+/g, '')}` : '';
  return `home:/Pictures/${base}${cleanSuffix}-${stamp}.${format}`;
}

export function buildAudioExportPath(
  videoPath: string,
  range?: TrimRange | null
): string {
  const base = sanitizeMediaBasename(videoPath);
  if (range && Number.isFinite(range.startSec) && Number.isFinite(range.endSec) && range.endSec > range.startSec) {
    const startStamp = formatStampForFilename(range.startSec);
    const endStamp = formatStampForFilename(range.endSec);
    return `home:/Music/${base}-${startStamp}_to_${endStamp}.mp3`;
  }
  return `home:/Music/${base}.mp3`;
}

export function buildBookmarksExportPath(videoPath: string, ext: 'md' | 'json'): string {
  const base = sanitizeMediaBasename(videoPath);
  return `home:/Documents/${base}-bookmarks.${ext}`;
}

export function buildSubtitleSavePath(videoPath: string, ext: 'vtt' | 'srt'): string {
  const base = sanitizeMediaBasename(videoPath);
  return `home:/Videos/${base}.${ext}`;
}

export function snapshotFormatToMime(format: SnapshotFormat): string {
  if (format === 'jpg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function floatToInt16Pcm(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = input[i];
    if (!Number.isFinite(sample)) {
      out[i] = 0;
      continue;
    }
    const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

export function sliceChannelRange(
  channel: Float32Array,
  sampleRate: number,
  startSec?: number,
  endSec?: number
): Float32Array {
  if (channel.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return new Float32Array(0);
  }
  const total = channel.length;
  const startIdx =
    typeof startSec === 'number' && Number.isFinite(startSec) && startSec > 0
      ? Math.min(total, Math.floor(startSec * sampleRate))
      : 0;
  const endIdx =
    typeof endSec === 'number' && Number.isFinite(endSec) && endSec > 0
      ? Math.min(total, Math.ceil(endSec * sampleRate))
      : total;
  if (endIdx <= startIdx) return new Float32Array(0);
  return channel.subarray(startIdx, endIdx);
}

/**
 * Downmixes >2 channels to stereo, or returns 1 (mono) / 2 (stereo) Float32Array channels.
 */
export function normalizeAudioChannels(rawChannels: Float32Array[]): Float32Array[] {
  if (rawChannels.length === 0) return [];
  if (rawChannels.length === 1) return [rawChannels[0]];
  if (rawChannels.length === 2) return [rawChannels[0], rawChannels[1]];
  const len = rawChannels[0].length;
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const gain = 1 / Math.sqrt(rawChannels.length / 2);
  for (let ch = 0; ch < rawChannels.length; ch += 1) {
    const src = rawChannels[ch];
    const target = ch % 2 === 0 ? left : right;
    for (let i = 0; i < len && i < src.length; i += 1) {
      target[i] += src[i] * gain;
    }
  }
  return [left, right];
}

export interface EncodeMp3Options {
  bitrate?: Mp3Bitrate;
  startSec?: number;
  endSec?: number;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export async function encodePcmToMp3(
  rawChannels: Float32Array[],
  sampleRate: number,
  options: EncodeMp3Options = {}
): Promise<Uint8Array> {
  const normalized = normalizeAudioChannels(rawChannels);
  if (normalized.length === 0) {
    throw new Error('No audio channels found in this media file.');
  }
  const sliced = normalized.map((ch) =>
    sliceChannelRange(ch, sampleRate, options.startSec, options.endSec)
  );
  const totalSamples = sliced[0].length;
  if (totalSamples === 0) {
    throw new Error('Selected audio range contains no samples.');
  }

  const lamejs = await import('@breezystack/lamejs');
  const EncoderCtor = lamejs.Mp3Encoder;
  if (typeof EncoderCtor !== 'function') {
    throw new Error('MP3 encoder failed to initialize.');
  }

  const bitrate: Mp3Bitrate = options.bitrate ?? 192;
  const numChannels = sliced.length === 1 ? 1 : 2;
  const encoder = new EncoderCtor(numChannels, Math.round(sampleRate), bitrate);

  const blockSize = 1152;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let blocksSinceYield = 0;
  const leftSrc = sliced[0];
  const rightSrc = numChannels === 2 ? sliced[1] : undefined;

  for (let i = 0; i < totalSamples; i += blockSize) {
    if (options.signal?.aborted) {
      throw new Error('MP3 extraction cancelled.');
    }
    const end = Math.min(totalSamples, i + blockSize);
    const lChunk = floatToInt16Pcm(leftSrc.subarray(i, end));
    const rChunk = rightSrc ? floatToInt16Pcm(rightSrc.subarray(i, end)) : undefined;
    const encoded = encoder.encodeBuffer(lChunk, rChunk);
    if (encoded.length > 0) {
      chunks.push(new Uint8Array(encoded));
      totalBytes += encoded.length;
    }
    blocksSinceYield += 1;
    if (blocksSinceYield >= 8) {
      blocksSinceYield = 0;
      options.onProgress?.(Math.min(0.96, end / totalSamples));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    chunks.push(new Uint8Array(tail));
    totalBytes += tail.length;
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  options.onProgress?.(1);
  return merged;
}

export function hasActiveVideoAdjustments(adj: VideoAdjustments): boolean {
  return (
    Math.abs(adj.brightness - 1) > 0.005 ||
    Math.abs(adj.contrast - 1) > 0.005 ||
    Math.abs(adj.saturation - 1) > 0.005 ||
    adj.grayscale ||
    adj.sepia ||
    adj.flipX ||
    adj.flipY ||
    adj.rotation !== 0
  );
}

export function buildVideoFilterCss(adj: VideoAdjustments): string {
  const parts: string[] = [];
  if (Math.abs(adj.brightness - 1) > 0.005) parts.push(`brightness(${adj.brightness.toFixed(2)})`);
  if (Math.abs(adj.contrast - 1) > 0.005) parts.push(`contrast(${adj.contrast.toFixed(2)})`);
  if (Math.abs(adj.saturation - 1) > 0.005) parts.push(`saturate(${adj.saturation.toFixed(2)})`);
  if (adj.grayscale) parts.push('grayscale(1)');
  if (adj.sepia) parts.push('sepia(0.85)');
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function buildVideoTransformCss(adj: VideoAdjustments): string {
  const parts: string[] = [];
  if (adj.rotation !== 0) parts.push(`rotate(${adj.rotation}deg)`);
  if (adj.flipX || adj.flipY) parts.push(`scale(${adj.flipX ? -1 : 1}, ${adj.flipY ? -1 : 1})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function stepFrameTime(
  currentTime: number,
  duration: number,
  dir: 1 | -1,
  fps = 30
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const delta = (1 / safeFps) * dir;
  const base = Number.isFinite(currentTime) ? currentTime : 0;
  const maxDur = Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, base + Math.max(0, delta));
  return Math.max(0, Math.min(maxDur, Math.round((base + delta) * 1000) / 1000));
}

export function normalizeLoopRange(
  a: number | null,
  b: number | null,
  duration: number
): TrimRange | null {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const maxDur = Number.isFinite(duration) && duration > 0 ? duration : Math.max(a, b);
  const startSec = Math.max(0, Math.min(maxDur, Math.min(a, b)));
  const endSec = Math.max(0, Math.min(maxDur, Math.max(a, b)));
  if (endSec - startSec < 0.2) return null;
  return {
    startSec: Math.round(startSec * 100) / 100,
    endSec: Math.round(endSec * 100) / 100,
  };
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y > 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '—';
  }
  const ratio = width / height;
  const known: Array<[number, string]> = [
    [16 / 9, '16:9'],
    [9 / 16, '9:16'],
    [4 / 3, '4:3'],
    [3 / 4, '3:4'],
    [21 / 9, '21:9'],
    [16 / 10, '16:10'],
    [1, '1:1'],
  ];
  for (const [target, label] of known) {
    if (Math.abs(ratio - target) < 0.04) return label;
  }
  const d = gcd(width, height);
  const rw = Math.round(width / d);
  const rh = Math.round(height / d);
  return rw <= 32 && rh <= 32 ? `${rw}:${rh}` : `${ratio.toFixed(2)}:1`;
}

export function computeSampleTimestamps(duration: number, count: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0 || count <= 0) return [];
  const safeCount = Math.max(1, Math.min(24, Math.floor(count)));
  const start = duration * 0.04;
  const end = duration * 0.96;
  if (safeCount === 1) return [Math.round(((start + end) / 2) * 100) / 100];
  const step = (end - start) / (safeCount - 1);
  return Array.from({ length: safeCount }, (_, i) => Math.round((start + i * step) * 100) / 100);
}

export function computeContactSheetLayout(
  count: number,
  videoWidth: number,
  videoHeight: number
): { cols: number; rows: number; cellW: number; cellH: number; totalW: number; totalH: number; pad: number; headerH: number } {
  const safeCount = Math.max(1, Math.min(24, Math.floor(count)));
  const cols = safeCount <= 4 ? 2 : 3;
  const rows = Math.ceil(safeCount / cols);
  const aspect =
    Number.isFinite(videoWidth) && Number.isFinite(videoHeight) && videoWidth > 0 && videoHeight > 0
      ? videoWidth / videoHeight
      : 16 / 9;
  const cellW = 360;
  const cellH = Math.max(120, Math.min(480, Math.round(cellW / Math.max(0.5, Math.min(3, aspect)))));
  const pad = 16;
  const headerH = 52;
  const totalW = pad * (cols + 1) + cellW * cols;
  const totalH = headerH + pad * (rows + 1) + cellH * rows;
  return { cols, rows, cellW, cellH, totalW, totalH, pad, headerH };
}

function fmtSubtitleTimestamp(sec: number, separator: '.' | ','): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${separator}${String(ms).padStart(3, '0')}`;
}

export function serializeCuesToVtt(cues: SubtitleCue[], offsetSec = 0): string {
  const lines = ['WEBVTT', ''];
  for (const cue of cues) {
    const start = Math.max(0, cue.startSec + offsetSec);
    const end = Math.max(start + 0.1, cue.endSec + offsetSec);
    lines.push(`${fmtSubtitleTimestamp(start, '.')} --> ${fmtSubtitleTimestamp(end, '.')}`);
    lines.push(cue.text);
    lines.push('');
  }
  return lines.join('\n');
}

export function serializeCuesToSrt(cues: SubtitleCue[], offsetSec = 0): string {
  const lines: string[] = [];
  cues.forEach((cue, idx) => {
    const start = Math.max(0, cue.startSec + offsetSec);
    const end = Math.max(start + 0.1, cue.endSec + offsetSec);
    lines.push(String(idx + 1));
    lines.push(`${fmtSubtitleTimestamp(start, ',')} --> ${fmtSubtitleTimestamp(end, ',')}`);
    lines.push(cue.text);
    lines.push('');
  });
  return lines.join('\n');
}

export function serializeBookmarksMarkdown(
  videoName: string,
  videoPath: string,
  bookmarks: ExportableBookmark[]
): string {
  const lines = [
    `# Video Bookmarks — ${videoName}`,
    '',
    `- Source: \`${videoPath}\``,
    `- Total markers: ${bookmarks.length}`,
    '',
    '| Timestamp | Label |',
    '| --- | --- |',
  ];
  for (const bm of bookmarks) {
    const safeLabel = bm.label.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    lines.push(`| \`${formatClockCompact(bm.timeSec)}\` | ${safeLabel} |`);
  }
  lines.push('');
  return lines.join('\n');
}
