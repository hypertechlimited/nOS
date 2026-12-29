/**
 * Safe, zero-DOM-injection SRT & WebVTT subtitle parser and active cue resolver.
 */

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  // Matches MM:SS.mmm or HH:MM:SS.mmm
  const match = cleaned.match(/^(?:(\d{1,3}):)?([0-5]?\d):([0-5]?\d)(?:\.(\d{1,3}))?$/);
  if (!match) return null;
  const hrs = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  const msStr = (match[4] || '0').padEnd(3, '0').slice(0, 3);
  const ms = Number(msStr);
  if (!Number.isFinite(hrs) || !Number.isFinite(mins) || !Number.isFinite(secs) || !Number.isFinite(ms)) {
    return null;
  }
  return hrs * 3600 + mins * 60 + secs + ms / 1000;
}

function sanitizeCueText(lines: string[]): string {
  return lines
    .join('\n')
    .replace(/<[^>]{1,120}>/g, '')
    .replace(/\{\\[^}]+\}/g, '') // strip ASS/SSA override tags like {\an8}
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export function parseSubtitleText(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const lines = blocks[i]
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    // Skip WEBVTT headers, STYLE, REGION, NOTE blocks
    const firstUpper = lines[0].trim().toUpperCase();
    if (
      firstUpper.startsWith('WEBVTT') ||
      firstUpper.startsWith('NOTE') ||
      firstUpper.startsWith('STYLE') ||
      firstUpper.startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length < 2) continue;

    const startSec = parseTimestamp(arrowParts[0].trim());
    // End timestamp may have VTT cue settings after whitespace (e.g. "00:00:05.000 align:start")
    const endToken = arrowParts[1].trim().split(/\s+/)[0] || '';
    const endSec = parseTimestamp(endToken);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const textLines = lines.slice(timingIdx + 1);
    const text = sanitizeCueText(textLines);
    if (!text) continue;

    const cueId = timingIdx > 0 ? lines[0].trim() : `cue-${cues.length + 1}`;
    cues.push({
      id: `${cueId}-${cues.length}`,
      startSec,
      endSec,
      text,
    });
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

export function findActiveCues(cues: SubtitleCue[], currentTimeSec: number, offsetSec = 0): SubtitleCue[] {
  if (cues.length === 0) return [];
  const t = currentTimeSec - offsetSec;
  return cues.filter((c) => t >= c.startSec && t <= c.endSec);
}
