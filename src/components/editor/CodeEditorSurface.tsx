import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  offsetToCursor,
  toggleLineComments,
  tokenizeCode,
  tokenClassName,
  type CodeLanguageId,
  type SyntaxToken,
} from '../../lib/codeHighlighter';

export interface EditorMatchRange {
  start: number;
  end: number;
}

export interface EditorCursorState {
  line: number;
  col: number;
  selChars: number;
}

export interface CodeEditorSurfaceProps {
  value: string;
  onChange: (next: string) => void;
  language: CodeLanguageId;
  fontSize?: number;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  tabSize?: 2 | 4;
  proseMode?: boolean;
  findMatches?: EditorMatchRange[];
  activeMatchIdx?: number;
  placeholder?: string;
  ariaLabel?: string;
  onCursorChange?: (cursor: EditorCursorState) => void;
  onSaveShortcut?: () => void;
  jumpRequest?: { line: number; nonce: number } | null;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  problemLines?: Set<number>;
  className?: string;
  readOnly?: boolean;
}

const AUTO_CLOSE_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};

/**
 * Splits syntax tokens against optional find-match character ranges so syntax
 * coloring and search highlighting coexist with zero innerHTML.
 */
function renderTokensWithMatches(
  text: string,
  tokens: SyntaxToken[],
  matches: EditorMatchRange[],
  activeMatchIdx: number
): React.ReactNode {
  if (!text) return null;
  if (!matches || matches.length === 0) {
    return tokens.map((tok, i) => {
      const cls = tokenClassName(tok.type);
      return cls ? (
        <span key={i} className={cls}>
          {tok.value}
        </span>
      ) : (
        <React.Fragment key={i}>{tok.value}</React.Fragment>
      );
    });
  }

  const out: React.ReactNode[] = [];
  let charPos = 0;
  let mIdx = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const tokStart = charPos;
    const tokEnd = tokStart + tok.value.length;
    const cls = tokenClassName(tok.type);

    while (mIdx < matches.length && matches[mIdx].end <= tokStart) {
      mIdx += 1;
    }

    let localCursor = tokStart;
    let scan = mIdx;
    while (scan < matches.length && matches[scan].start < tokEnd) {
      const m = matches[scan];
      const ovStart = Math.max(localCursor, m.start);
      const ovEnd = Math.min(tokEnd, m.end);

      if (ovStart > localCursor) {
        const seg = text.slice(localCursor, ovStart);
        out.push(
          cls ? (
            <span key={`t-${i}-${localCursor}`} className={cls}>
              {seg}
            </span>
          ) : (
            <React.Fragment key={`t-${i}-${localCursor}`}>{seg}</React.Fragment>
          )
        );
      }

      if (ovEnd > ovStart) {
        const seg = text.slice(ovStart, ovEnd);
        out.push(
          <mark
            key={`m-${scan}-${ovStart}`}
            className={scan === activeMatchIdx ? 'nos-highlight-active' : 'nos-highlight-mark'}
          >
            {seg}
          </mark>
        );
      }

      localCursor = ovEnd;
      if (m.end <= tokEnd) scan += 1;
      else break;
    }

    if (localCursor < tokEnd) {
      const seg = text.slice(localCursor, tokEnd);
      out.push(
        cls ? (
          <span key={`t-${i}-tail-${localCursor}`} className={cls}>
            {seg}
          </span>
        ) : (
          <React.Fragment key={`t-${i}-tail-${localCursor}`}>{seg}</React.Fragment>
        )
      );
    }

    charPos = tokEnd;
  }

  return out;
}

/**
 * Shared, XSS-safe hybrid code & prose editor surface used by both Textpad
 * and the Atom-inspired Dev Studio. Uses synchronized backdrop layers so the
 * native textarea handles selection, IME, undo/redo, and caret rendering.
 */
export const CodeEditorSurface: React.FC<CodeEditorSurfaceProps> = ({
  value,
  onChange,
  language,
  fontSize = 13,
  wordWrap = true,
  lineNumbers = true,
  tabSize = 2,
  proseMode = false,
  findMatches = [],
  activeMatchIdx = 0,
  placeholder,
  ariaLabel,
  onCursorChange,
  onSaveShortcut,
  jumpRequest,
  textareaRef: externalRef,
  problemLines,
  className = '',
  readOnly = false,
}) => {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const taRef = externalRef ?? internalRef;
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [cursor, setCursor] = useState<EditorCursorState>({ line: 1, col: 1, selChars: 0 });
  const [scrollTop, setScrollTop] = useState(0);

  const showSyntax = !proseMode && language !== 'plaintext';
  const useBackdrop = showSyntax || findMatches.length > 0;
  const lineHeightPx = fontSize * 1.65;

  const lineCount = useMemo(() => {
    let count = 1;
    for (let i = 0; i < value.length; i += 1) {
      if (value.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [value]);

  const tokens = useMemo(() => {
    if (!showSyntax) return [{ type: 'plain' as const, value }];
    // Avoid freezing on massive single-line blobs
    if (value.length > 180_000) return [{ type: 'plain' as const, value }];
    return tokenizeCode(value, language);
  }, [value, language, showSyntax]);

  const backdropNodes = useMemo(() => {
    if (!useBackdrop) return null;
    const rendered = renderTokensWithMatches(value, tokens, findMatches, activeMatchIdx);
    return (
      <>
        {rendered}
        {value.endsWith('\n') ? ' ' : null}
      </>
    );
  }, [useBackdrop, value, tokens, findMatches, activeMatchIdx]);

  const syncScroll = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = ta.scrollTop;
      backdropRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
    setScrollTop(ta.scrollTop);
  }, [taRef]);

  const reportCursor = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const pos = offsetToCursor(value, start);
    const next = { line: pos.line, col: pos.col, selChars: Math.max(0, end - start) };
    setCursor(next);
    onCursorChange?.(next);
  }, [taRef, value, onCursorChange]);

  useEffect(() => {
    if (!jumpRequest) return;
    const ta = taRef.current;
    if (!ta) return;
    const lines = value.split('\n');
    const targetIdx = Math.max(0, Math.min(lines.length - 1, jumpRequest.line - 1));
    let offset = 0;
    for (let i = 0; i < targetIdx; i += 1) {
      offset += lines[i].length + 1;
    }
    ta.scrollTop = Math.max(0, targetIdx * lineHeightPx - ta.clientHeight * 0.28);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(offset, offset + (lines[targetIdx]?.length ?? 0));
    syncScroll();
    const next = { line: targetIdx + 1, col: 1, selChars: lines[targetIdx]?.length ?? 0 };
    setCursor(next);
    onCursorChange?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpRequest?.nonce]);

  const setSelectionAfterUpdate = (start: number, end: number) => {
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.setSelectionRange(start, end);
      syncScroll();
      const pos = offsetToCursor(ta.value, start);
      const next = { line: pos.line, col: pos.col, selChars: Math.max(0, end - start) };
      setCursor(next);
      onCursorChange?.(next);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const ta = e.currentTarget;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const indent = ' '.repeat(tabSize);

    // Save shortcut
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's' && onSaveShortcut) {
      e.preventDefault();
      onSaveShortcut();
      return;
    }

    // Toggle line comments: Ctrl/Cmd + /
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === '/') {
      const toggled = toggleLineComments(value, start, end, language);
      if (toggled) {
        e.preventDefault();
        onChange(toggled.text);
        setSelectionAfterUpdate(toggled.start, toggled.end);
      }
      return;
    }

    // Tab / Shift+Tab indent & outdent
    if (e.key === 'Tab') {
      e.preventDefault();
      const hasMultiLine = start !== end && value.slice(start, end).includes('\n');
      if (hasMultiLine || e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const lineEndIdx = value.indexOf('\n', end);
        const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
        const block = value.slice(lineStart, lineEnd);
        const lines = block.split('\n');
        let firstDelta = 0;
        let totalDelta = 0;

        const nextLines = lines.map((ln, idx) => {
          if (e.shiftKey) {
            const match = ln.match(new RegExp(`^ {1,${tabSize}}`));
            const remove = match ? match[0].length : 0;
            if (idx === 0) firstDelta = -remove;
            totalDelta -= remove;
            return ln.slice(remove);
          }
          if (idx === 0) firstDelta = indent.length;
          totalDelta += indent.length;
          return indent + ln;
        });

        const nextVal = value.slice(0, lineStart) + nextLines.join('\n') + value.slice(lineEnd);
        onChange(nextVal);
        setSelectionAfterUpdate(
          Math.max(lineStart, start + firstDelta),
          Math.max(lineStart, end + totalDelta)
        );
      } else {
        const nextVal = value.slice(0, start) + indent + value.slice(end);
        onChange(nextVal);
        setSelectionAfterUpdate(start + indent.length, start + indent.length);
      }
      return;
    }

    // Smart Enter auto-indent & Markdown list continuation
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const beforeCursor = value.slice(lineStart, start);
      const leadingWs = (beforeCursor.match(/^\s*/) || [''])[0];
      const trimmed = beforeCursor.trim();

      let extra = '';
      if (!proseMode && language === 'markdown') {
        if (/^- \[[ xX]\]\s+.+/.test(trimmed)) {
          extra = '- [ ] ';
        } else if (/^[-*]\s+.+/.test(trimmed)) {
          extra = `${trimmed[0]} `;
        } else if (/^\d+\.\s+.+/.test(trimmed)) {
          const num = parseInt(trimmed, 10) + 1;
          extra = `${num}. `;
        }
      } else if (!proseMode && (/[{([:]$/.test(trimmed) || (language === 'html' && /^<[^/!][^>]*>$/.test(trimmed)))) {
        extra = indent;
      }

      if (leadingWs || extra) {
        const afterCursor = value.slice(end);
        const betweenClosing =
          !proseMode &&
          /[{([]$/.test(trimmed) &&
          /^[}\])]/.test(afterCursor);
        if (betweenClosing) {
          e.preventDefault();
          const insert = `\n${leadingWs}${extra}\n${leadingWs}`;
          onChange(value.slice(0, start) + insert + afterCursor);
          setSelectionAfterUpdate(start + 1 + leadingWs.length + extra.length, start + 1 + leadingWs.length + extra.length);
          return;
        }
        e.preventDefault();
        const insert = `\n${leadingWs}${extra}`;
        onChange(value.slice(0, start) + insert + afterCursor);
        const nextPos = start + insert.length;
        setSelectionAfterUpdate(nextPos, nextPos);
      }
      return;
    }

    // Bracket & quote auto-close in code mode
    if (!proseMode && !e.metaKey && !e.ctrlKey && !e.altKey && AUTO_CLOSE_PAIRS[e.key]) {
      const open = e.key;
      const close = AUTO_CLOSE_PAIRS[open];
      const nextCh = value[end];
      if (start !== end) {
        e.preventDefault();
        const selected = value.slice(start, end);
        onChange(value.slice(0, start) + open + selected + close + value.slice(end));
        setSelectionAfterUpdate(start + 1, end + 1);
      } else if ((open === '"' || open === "'" || open === '`') && nextCh === open) {
        e.preventDefault();
        setSelectionAfterUpdate(start + 1, start + 1);
      } else if (!nextCh || /[\s)\]}.,;:]/.test(nextCh)) {
        e.preventDefault();
        onChange(value.slice(0, start) + open + close + value.slice(end));
        setSelectionAfterUpdate(start + 1, start + 1);
      }
      return;
    }

    // Step over closing delimiter
    if (!proseMode && !e.metaKey && !e.ctrlKey && [')', ']', '}'].includes(e.key) && value[start] === e.key && start === end) {
      e.preventDefault();
      setSelectionAfterUpdate(start + 1, start + 1);
      return;
    }

    // Delete empty pair cleanly on Backspace
    if (!proseMode && e.key === 'Backspace' && start === end && start > 0) {
      const prevCh = value[start - 1];
      const nextCh = value[start];
      if (AUTO_CLOSE_PAIRS[prevCh] && AUTO_CLOSE_PAIRS[prevCh] === nextCh) {
        e.preventDefault();
        onChange(value.slice(0, start - 1) + value.slice(start + 1));
        setSelectionAfterUpdate(start - 1, start - 1);
      }
    }
  };

  const lineNumberNodes = useMemo(() => {
    if (!lineNumbers) return null;
    const nodes: React.ReactNode[] = [];
    for (let n = 1; n <= lineCount; n += 1) {
      const isCurrent = n === cursor.line;
      const hasProblem = problemLines?.has(n);
      nodes.push(
        <div
          key={n}
          className={`flex items-center justify-end gap-1 pr-2 ${
            isCurrent ? 'text-[var(--nos-text)] font-medium' : 'text-[var(--nos-muted)]/75'
          }`}
          style={{ height: `${lineHeightPx}px` }}
        >
          {hasProblem && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--nos-danger)]"
            />
          )}
          <span>{n}</span>
        </div>
      );
    }
    return nodes;
  }, [lineNumbers, lineCount, cursor.line, problemLines, lineHeightPx]);

  const activeLineTop = 16 + (cursor.line - 1) * lineHeightPx - scrollTop;

  return (
    <div
      className={`relative flex min-h-0 flex-1 overflow-hidden ${className}`}
      style={{ ['--nos-editor-font-size' as string]: `${fontSize}px` }}
    >
      {lineNumbers && !proseMode && (
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="nos-no-print w-12 shrink-0 overflow-hidden border-r border-[var(--nos-border)] bg-[var(--nos-code-bg)]/45 py-4 text-right font-mono-tabular select-none"
          style={{ fontSize: `${Math.max(10, fontSize - 1)}px` }}
        >
          {lineNumberNodes}
        </div>
      )}

      <div
        className="relative min-h-0 flex-1 overflow-hidden cursor-text"
        onClick={() => {
          if (document.activeElement !== taRef.current) {
            taRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        {/* Subtle active line highlight band */}
        {!proseMode && wordWrap === false && (
          <div
            aria-hidden="true"
            className="nos-code-active-line nos-no-print pointer-events-none absolute inset-x-0 z-0 transition-transform duration-75"
            style={{
              top: 0,
              height: `${lineHeightPx}px`,
              transform: `translate3d(0, ${activeLineTop}px, 0)`,
            }}
          />
        )}

        {useBackdrop && (
          <div
            ref={backdropRef}
            aria-hidden="true"
            className={`nos-editor-layer nos-no-print pointer-events-none absolute inset-0 overflow-hidden ${
              proseMode
                ? 'nos-editor-prose mx-auto max-w-3xl px-8 text-transparent'
                : showSyntax
                  ? 'text-[var(--nos-text)]'
                  : 'text-transparent'
            } ${wordWrap ? '' : 'is-nowrap'}`}
            style={{ tabSize, scrollbarGutter: 'stable' }}
          >
            {backdropNodes}
          </div>
        )}

        <textarea
          ref={taRef}
          value={value}
          readOnly={readOnly}
          onChange={(e) => {
            onChange(e.target.value);
            reportCursor();
          }}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
          onClick={reportCursor}
          onKeyUp={reportCursor}
          onSelect={reportCursor}
          wrap={wordWrap ? 'soft' : 'off'}
          placeholder={placeholder}
          aria-label={ariaLabel}
          spellCheck={proseMode || language === 'markdown' || language === 'plaintext'}
          style={{
            tabSize,
            scrollbarGutter: 'stable',
            color: showSyntax ? 'transparent' : 'var(--nos-text)',
          }}
          className={`nos-editor-layer nos-printable-content relative z-10 h-full w-full resize-none overflow-auto bg-transparent outline-none select-text ${
            proseMode ? 'nos-editor-prose mx-auto max-w-3xl px-8' : ''
          } ${wordWrap ? '' : 'is-nowrap'}`}
        />
      </div>
    </div>
  );
};
