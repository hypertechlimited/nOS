export interface TextMatchRange {
  start: number;
  end: number;
  index: number;
}

export interface TextHighlightSegment {
  text: string;
  isMatch: boolean;
  matchIndex: number;
}

export const DEFAULT_MAX_HIGHLIGHT_MATCHES = 1000;

export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds all non-overlapping literal occurrences of `query` inside `text`.
 * Hardened against empty queries, regex meta-characters, and runaway DOM sizes.
 */
export function findTextMatches(
  text: string,
  query: string,
  options: { caseSensitive?: boolean; maxMatches?: number } = {}
): { matches: TextMatchRange[]; truncated: boolean } {
  const needleRaw = query || '';
  if (!text || needleRaw.length === 0) {
    return { matches: [], truncated: false };
  }
  const caseSensitive = Boolean(options.caseSensitive);
  const maxMatches = Math.max(1, options.maxMatches ?? DEFAULT_MAX_HIGHLIGHT_MATCHES);
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? needleRaw : needleRaw.toLowerCase();

  const matches: TextMatchRange[] = [];
  let cursor = 0;
  let truncated = false;

  while (cursor <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, cursor);
    if (found === -1) break;
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    matches.push({
      start: found,
      end: found + needle.length,
      index: matches.length,
    });
    cursor = found + Math.max(1, needle.length);
  }

  return { matches, truncated };
}

/**
 * Splits `text` into plain and matched segments for safe React rendering
 * (zero dangerouslySetInnerHTML / XSS surface).
 */
export function splitTextByMatches(
  text: string,
  matches: TextMatchRange[]
): TextHighlightSegment[] {
  if (!text) return [];
  if (!matches || matches.length === 0) {
    return [{ text, isMatch: false, matchIndex: -1 }];
  }

  const segments: TextHighlightSegment[] = [];
  let pos = 0;

  for (const m of matches) {
    if (m.start < pos || m.end > text.length || m.end <= m.start) continue;
    if (m.start > pos) {
      segments.push({ text: text.slice(pos, m.start), isMatch: false, matchIndex: -1 });
    }
    segments.push({ text: text.slice(m.start, m.end), isMatch: true, matchIndex: m.index });
    pos = m.end;
  }

  if (pos < text.length) {
    segments.push({ text: text.slice(pos), isMatch: false, matchIndex: -1 });
  }

  return segments;
}

/**
 * Wraps an active match index cleanly around [0, total - 1].
 */
export function stepMatchIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return -1;
  const safeCur = current < 0 || current >= total ? 0 : current;
  return (safeCur + delta + total) % total;
}

/**
 * Returns the 1-based line number for a character offset inside `text`.
 */
export function offsetToLineNumber(text: string, offset: number): number {
  if (!text || offset <= 0) return 1;
  const clamped = Math.min(text.length, offset);
  let line = 1;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}
