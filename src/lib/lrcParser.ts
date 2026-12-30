/**
 * Pure synced lyrics (.lrc) parser, active-line resolver, and serializer.
 */

export interface LyricLine {
  id: string;
  timeSec: number;
  text: string;
}

export interface ParsedLrc {
  title?: string;
  artist?: string;
  album?: string;
  offsetSec: number;
  lines: LyricLine[];
}

const TIMESTAMP_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_RE = /^\[(ti|ar|al|offset):([^\]]*)\]$/i;

export function parseLrcText(raw: string): ParsedLrc {
  const result: ParsedLrc = { offsetSec: 0, lines: [] };
  const normalized = (raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = normalized.split('\n');

  for (let r = 0; r < rows.length; r += 1) {
    const trimmed = rows[r].trim();
    if (!trimmed) continue;

    const meta = trimmed.match(META_RE);
    if (meta) {
      const key = meta[1].toLowerCase();
      const val = meta[2].trim();
      if (key === 'ti') result.title = val;
      else if (key === 'ar') result.artist = val;
      else if (key === 'al') result.album = val;
      else if (key === 'offset') {
        const ms = Number(val);
        if (Number.isFinite(ms)) result.offsetSec = ms / 1000;
      }
      continue;
    }

    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    TIMESTAMP_RE.lastIndex = 0;
    while ((match = TIMESTAMP_RE.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] || '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        timestamps.push(mins * 60 + secs + frac);
      }
    }

    if (timestamps.length === 0) continue;
    const text = trimmed.replace(TIMESTAMP_RE, '').trim();
    for (let i = 0; i < timestamps.length; i += 1) {
      result.lines.push({
        id: `lrc-${r}-${i}-${Math.round(timestamps[i] * 100)}`,
        timeSec: Math.max(0, Math.round(timestamps[i] * 100) / 100),
        text: text || '♪',
      });
    }
  }

  result.lines.sort((a, b) => a.timeSec - b.timeSec);
  return result;
}

export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number, offsetSec = 0): number {
  if (lines.length === 0) return -1;
  const t = currentTimeSec + offsetSec;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (t >= lines[i].timeSec) active = i;
    else break;
  }
  return active;
}

export function formatLrcTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

export function serializeLrc(parsed: ParsedLrc): string {
  const out: string[] = [];
  if (parsed.title) out.push(`[ti:${parsed.title}]`);
  if (parsed.artist) out.push(`[ar:${parsed.artist}]`);
  if (parsed.album) out.push(`[al:${parsed.album}]`);
  if (parsed.offsetSec !== 0) out.push(`[offset:${Math.round(parsed.offsetSec * 1000)}]`);
  for (const line of parsed.lines) {
    out.push(`${formatLrcTimestamp(line.timeSec)}${line.text}`);
  }
  return out.join('\n');
}
