export type CodeLanguageId =
  | 'plaintext'
  | 'markdown'
  | 'typescript'
  | 'javascript'
  | 'html'
  | 'css'
  | 'json'
  | 'python'
  | 'bash'
  | 'rust'
  | 'wgsl'
  | 'sql';

export type SyntaxTokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'function'
  | 'type'
  | 'operator'
  | 'property'
  | 'tag'
  | 'heading'
  | 'punctuation';

export interface SyntaxToken {
  type: SyntaxTokenKind;
  value: string;
}

export interface CodeProblem {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface CodeOutlineSymbol {
  lineIndex: number;
  kind: 'heading' | 'function' | 'class' | 'section';
  level: 1 | 2 | 3;
  name: string;
}

export const CODE_LANGUAGE_OPTIONS: ReadonlyArray<{ id: CodeLanguageId; label: string }> = [
  { id: 'markdown', label: 'Markdown' },
  { id: 'plaintext', label: 'Plain Text' },
  { id: 'typescript', label: 'TypeScript / TSX' },
  { id: 'javascript', label: 'JavaScript / JSX' },
  { id: 'html', label: 'HTML / SVG' },
  { id: 'css', label: 'CSS / SCSS' },
  { id: 'json', label: 'JSON' },
  { id: 'python', label: 'Python' },
  { id: 'bash', label: 'Shell / Bash' },
  { id: 'rust', label: 'Rust' },
  { id: 'wgsl', label: 'WGSL Shader' },
  { id: 'sql', label: 'SQL' },
];

export function getLanguageLabel(lang: CodeLanguageId): string {
  return CODE_LANGUAGE_OPTIONS.find((item) => item.id === lang)?.label ?? 'Plain Text';
}

export function detectLanguageFromPath(filePath: string): CodeLanguageId {
  const lower = (filePath || '').toLowerCase();
  if (/\.(md|mdx|markdown)$/.test(lower)) return 'markdown';
  if (/\.(ts|tsx|mts|cts|d\.ts)$/.test(lower)) return 'typescript';
  if (/\.(js|jsx|mjs|cjs)$/.test(lower)) return 'javascript';
  if (/\.(html|htm|xml|svg)$/.test(lower)) return 'html';
  if (/\.(css|scss|less)$/.test(lower)) return 'css';
  if (/\.(json|webmanifest|nospkg)$/.test(lower)) return 'json';
  if (/\.(py|pyw)$/.test(lower)) return 'python';
  if (/\.(sh|bash|zsh|fish)$/.test(lower)) return 'bash';
  if (/\.rs$/.test(lower)) return 'rust';
  if (/\.wgsl$/.test(lower)) return 'wgsl';
  if (/\.sql$/.test(lower)) return 'sql';
  return 'plaintext';
}

export function getCommentPrefix(lang: CodeLanguageId): string | null {
  switch (lang) {
    case 'typescript':
    case 'javascript':
    case 'rust':
    case 'wgsl':
      return '// ';
    case 'python':
    case 'bash':
      return '# ';
    case 'sql':
      return '-- ';
    default:
      return null;
  }
}

const JS_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
  'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface',
  'let', 'new', 'null', 'of', 'private', 'protected', 'public', 'readonly', 'return',
  'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof',
  'undefined', 'var', 'void', 'while', 'with', 'yield', 'as', 'satisfies',
]);

const PY_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'try', 'while', 'with', 'yield',
]);

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum',
  'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod',
  'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'super',
  'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while',
]);

const WGSL_KEYWORDS = new Set([
  'alias', 'break', 'case', 'const', 'continue', 'default', 'discard', 'else', 'enable',
  'false', 'fn', 'for', 'if', 'let', 'loop', 'override', 'return', 'struct', 'switch',
  'true', 'var', 'while', 'uniform', 'storage', 'workgroup', 'private', 'function',
]);

const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete',
  'create', 'table', 'alter', 'drop', 'index', 'join', 'left', 'right', 'inner', 'outer',
  'on', 'group', 'by', 'order', 'asc', 'desc', 'limit', 'offset', 'having', 'as', 'and',
  'or', 'not', 'null', 'is', 'in', 'like', 'between', 'distinct', 'count', 'sum', 'avg',
  'min', 'max', 'primary', 'key', 'references', 'foreign', 'default', 'true', 'false',
]);

const BASH_KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'do', 'done', 'case', 'esac',
  'function', 'return', 'export', 'local', 'readonly', 'unset', 'echo', 'cd', 'ls',
  'cat', 'grep', 'sed', 'awk', 'exit', 'source', 'true', 'false',
]);

function pushToken(out: SyntaxToken[], type: SyntaxTokenKind, value: string): void {
  if (!value) return;
  const last = out[out.length - 1];
  if (last && last.type === type) {
    last.value += value;
  } else {
    out.push({ type, value });
  }
}

function tokenizeMarkdown(text: string): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  const lines = text.split('\n');
  let inFence = false;

  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li];
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      pushToken(out, 'tag', line);
    } else if (inFence) {
      pushToken(out, 'string', line);
    } else if (/^#{1,6}\s/.test(line)) {
      pushToken(out, 'heading', line);
    } else if (/^>\s?/.test(line)) {
      pushToken(out, 'comment', line);
    } else {
      // Inline bold, italic, code, checklist, links
      const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\)|^- \[[ xX]\]|^- |\d+\. )/g;
      let cursor = 0;
      let match: RegExpExecArray | null;
      while ((match = re.exec(line)) !== null) {
        if (match.index > cursor) {
          pushToken(out, 'plain', line.slice(cursor, match.index));
        }
        const tok = match[0];
        if (tok.startsWith('`')) pushToken(out, 'string', tok);
        else if (tok.startsWith('**')) pushToken(out, 'keyword', tok);
        else if (tok.startsWith('*')) pushToken(out, 'type', tok);
        else if (tok.startsWith('[')) pushToken(out, 'function', tok);
        else pushToken(out, 'operator', tok);
        cursor = match.index + tok.length;
      }
      if (cursor < line.length) pushToken(out, 'plain', line.slice(cursor));
    }

    if (li < lines.length - 1) pushToken(out, 'plain', '\n');
  }
  return out;
}

function tokenizeHtml(text: string): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      const sliceEnd = end === -1 ? n : end + 3;
      pushToken(out, 'comment', text.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }
    if (text[i] === '<') {
      const close = text.indexOf('>', i + 1);
      if (close === -1) {
        pushToken(out, 'tag', text.slice(i));
        break;
      }
      const tagContent = text.slice(i, close + 1);
      // Tokenize tag name and attributes safely
      const parts = tagContent.match(/(<\/?[\w:-]+|\/?>|\s+|[\w:-]+(?==)|=|"[^"]*"|'[^']*'|[^\s>]+)/g) || [tagContent];
      let sawName = false;
      for (const part of parts) {
        if (part.startsWith('<') || part === '>' || part === '/>') {
          pushToken(out, 'tag', part);
          sawName = true;
        } else if (part.startsWith('"') || part.startsWith("'")) {
          pushToken(out, 'string', part);
        } else if (part === '=') {
          pushToken(out, 'operator', part);
        } else if (/^\s+$/.test(part)) {
          pushToken(out, 'plain', part);
        } else if (sawName && /^[\w:-]+$/.test(part)) {
          pushToken(out, 'property', part);
        } else {
          pushToken(out, 'plain', part);
        }
      }
      i = close + 1;
      continue;
    }
    const nextLt = text.indexOf('<', i);
    const sliceEnd = nextLt === -1 ? n : nextLt;
    pushToken(out, 'plain', text.slice(i, sliceEnd));
    i = sliceEnd;
  }
  return out;
}

function tokenizeJson(text: string): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}[\],:]/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) pushToken(out, 'plain', text.slice(cursor, match.index));
    if (match[1]) {
      if (match[2]) {
        pushToken(out, 'property', match[1]);
        pushToken(out, 'punctuation', match[2]);
      } else {
        pushToken(out, 'string', match[1]);
      }
    } else if (match[3]) {
      pushToken(out, 'keyword', match[3]);
    } else if (/^-?\d/.test(match[0])) {
      pushToken(out, 'number', match[0]);
    } else {
      pushToken(out, 'punctuation', match[0]);
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) pushToken(out, 'plain', text.slice(cursor));
  return out;
}

function tokenizeCss(text: string): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  const re = /(\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[0-9a-fA-F]{3,8}\b|@[a-z-]+|--[\w-]+|\b[a-z-]+(?=\s*:)|-?\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg|fr)?\b|[{}();:,])/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) pushToken(out, 'plain', text.slice(cursor, match.index));
    const tok = match[0];
    if (tok.startsWith('/*')) pushToken(out, 'comment', tok);
    else if (tok.startsWith('"') || tok.startsWith("'")) pushToken(out, 'string', tok);
    else if (tok.startsWith('@')) pushToken(out, 'keyword', tok);
    else if (tok.startsWith('--')) pushToken(out, 'property', tok);
    else if (tok.startsWith('#') || /^-?\d/.test(tok)) pushToken(out, 'number', tok);
    else if (/^[{}();:,]$/.test(tok)) pushToken(out, 'punctuation', tok);
    else pushToken(out, 'property', tok);
    cursor = match.index + tok.length;
  }
  if (cursor < text.length) pushToken(out, 'plain', text.slice(cursor));
  return out;
}

function getKeywordSet(lang: CodeLanguageId): Set<string> {
  switch (lang) {
    case 'python':
      return PY_KEYWORDS;
    case 'rust':
      return RUST_KEYWORDS;
    case 'wgsl':
      return WGSL_KEYWORDS;
    case 'sql':
      return SQL_KEYWORDS;
    case 'bash':
      return BASH_KEYWORDS;
    default:
      return JS_KEYWORDS;
  }
}

/**
 * Pure, XSS-safe tokenizer returning flat typed segments for React rendering.
 */
export function tokenizeCode(text: string, lang: CodeLanguageId): SyntaxToken[] {
  if (!text) return [];
  if (lang === 'plaintext') return [{ type: 'plain', value: text }];
  if (lang === 'markdown') return tokenizeMarkdown(text);
  if (lang === 'html') return tokenizeHtml(text);
  if (lang === 'json') return tokenizeJson(text);
  if (lang === 'css') return tokenizeCss(text);

  const keywords = getKeywordSet(lang);
  const hashComments = lang === 'python' || lang === 'bash';
  const dashComments = lang === 'sql';
  const out: SyntaxToken[] = [];
  const n = text.length;
  let i = 0;

  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];

    // Comments
    if (!hashComments && !dashComments && ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const sliceEnd = end === -1 ? n : end;
      pushToken(out, 'comment', text.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }
    if (!hashComments && ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const sliceEnd = end === -1 ? n : end + 2;
      pushToken(out, 'comment', text.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }
    if (hashComments && ch === '#') {
      const end = text.indexOf('\n', i);
      const sliceEnd = end === -1 ? n : end;
      pushToken(out, 'comment', text.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }
    if (dashComments && ch === '-' && next === '-') {
      const end = text.indexOf('\n', i);
      const sliceEnd = end === -1 ? n : end;
      pushToken(out, 'comment', text.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text[j] === ch) {
          j += 1;
          break;
        }
        if (ch !== '`' && text[j] === '\n') break;
        j += 1;
      }
      pushToken(out, 'string', text.slice(i, j));
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._]/.test(text[j])) j += 1;
      pushToken(out, 'number', text.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers / keywords / types / function calls
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j += 1;
      const word = text.slice(i, j);
      const cmp = lang === 'sql' ? word.toLowerCase() : word;
      if (keywords.has(cmp)) {
        pushToken(out, 'keyword', word);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1) {
        pushToken(out, 'type', word);
      } else {
        let k = j;
        while (k < n && text[k] === ' ') k += 1;
        if (text[k] === '(') {
          pushToken(out, 'function', word);
        } else {
          pushToken(out, 'plain', word);
        }
      }
      i = j;
      continue;
    }

    // Operators & punctuation
    if (/[+\-*/%=&|!<>?:^~]/.test(ch)) {
      pushToken(out, 'operator', ch);
      i += 1;
      continue;
    }
    if (/[{}[\](),.;]/.test(ch)) {
      pushToken(out, 'punctuation', ch);
      i += 1;
      continue;
    }

    pushToken(out, 'plain', ch);
    i += 1;
  }

  return out;
}

export function offsetToCursor(text: string, offset: number): { line: number; col: number } {
  const safe = Math.max(0, Math.min(text.length, offset));
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < safe; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNl = i;
    }
  }
  return { line, col: safe - lastNl };
}

export function toggleLineComments(
  text: string,
  selStart: number,
  selEnd: number,
  lang: CodeLanguageId
): { text: string; start: number; end: number } | null {
  const prefix = getCommentPrefix(lang);
  if (!prefix) return null;

  const lineStart = text.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const lineEndIdx = text.indexOf('\n', selEnd);
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const trimmedPrefix = prefix.trimEnd();
  const allCommented = lines.every((l) => !l.trim() || l.trimStart().startsWith(trimmedPrefix));

  let delta = 0;
  const nextLines = lines.map((line) => {
    if (!line.trim()) return line;
    if (allCommented) {
      const idx = line.indexOf(prefix);
      if (idx >= 0) {
        delta -= prefix.length;
        return line.slice(0, idx) + line.slice(idx + prefix.length);
      }
      const idxShort = line.indexOf(trimmedPrefix);
      if (idxShort >= 0) {
        delta -= trimmedPrefix.length;
        return line.slice(0, idxShort) + line.slice(idxShort + trimmedPrefix.length);
      }
      return line;
    }
    delta += prefix.length;
    return `${prefix}${line}`;
  });

  const nextBlock = nextLines.join('\n');
  return {
    text: text.slice(0, lineStart) + nextBlock + text.slice(lineEnd),
    start: lineStart,
    end: Math.max(lineStart, lineEnd + delta),
  };
}

export function extractCodeOutline(content: string, lang: CodeLanguageId): CodeOutlineSymbol[] {
  const lines = content.split('\n');
  const out: CodeOutlineSymbol[] = [];

  if (lang === 'markdown') {
    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim().startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (line.startsWith('### ')) out.push({ lineIndex: i, kind: 'heading', level: 3, name: line.slice(4).trim() });
      else if (line.startsWith('## ')) out.push({ lineIndex: i, kind: 'heading', level: 2, name: line.slice(3).trim() });
      else if (line.startsWith('# ')) out.push({ lineIndex: i, kind: 'heading', level: 1, name: line.slice(2).trim() });
    }
    return out;
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fnMatch = line.match(/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/);
    if (fnMatch) {
      out.push({ lineIndex: i, kind: 'function', level: 2, name: fnMatch[1] });
      continue;
    }
    const constFnMatch = line.match(/^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/);
    if (constFnMatch) {
      out.push({ lineIndex: i, kind: 'function', level: 2, name: constFnMatch[1] });
      continue;
    }
    const classMatch = line.match(/^\s*(?:export\s+)?(?:class|interface|struct|enum)\s+([A-Za-z_$][\w$]*)/);
    if (classMatch) {
      out.push({ lineIndex: i, kind: 'class', level: 1, name: classMatch[1] });
      continue;
    }
    const pyDef = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/);
    if (pyDef && lang === 'python') {
      out.push({ lineIndex: i, kind: 'function', level: 2, name: pyDef[1] });
      continue;
    }
    const rsFn = line.match(/^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/);
    if (rsFn && (lang === 'rust' || lang === 'wgsl')) {
      out.push({ lineIndex: i, kind: 'function', level: 2, name: rsFn[1] });
      continue;
    }
    const htmlHeading = line.match(/<h([1-3])[^>]*>([^<]+)<\/h\1>/i);
    if (htmlHeading && lang === 'html') {
      out.push({
        lineIndex: i,
        kind: 'section',
        level: Number(htmlHeading[1]) as 1 | 2 | 3,
        name: htmlHeading[2].trim(),
      });
    }
  }
  return out;
}

/**
 * Lightweight, synchronous syntax sanity checker for Dev Studio & Textpad.
 */
export function checkLightweightProblems(code: string, lang: CodeLanguageId): CodeProblem[] {
  const problems: CodeProblem[] = [];
  if (!code.trim()) return problems;

  if (lang === 'json') {
    try {
      JSON.parse(code);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
      problems.push({ line: 1, column: 1, severity: 'error', message: msg });
    }
    return problems;
  }

  if (lang === 'typescript' || lang === 'javascript' || lang === 'css' || lang === 'rust' || lang === 'wgsl') {
    const stack: Array<{ ch: string; line: number; col: number }> = [];
    const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
    const closing = new Set([')', ']', '}']);
    let line = 1;
    let col = 0;
    let quote: string | null = null;

    for (let i = 0; i < code.length; i += 1) {
      const ch = code[i];
      const next = code[i + 1];
      if (ch === '\n') {
        line += 1;
        col = 0;
        if (quote === '"' || quote === "'") quote = null;
        continue;
      }
      col += 1;

      if (quote) {
        if (ch === '\\') {
          i += 1;
          col += 1;
        } else if (ch === quote) {
          quote = null;
        }
        continue;
      }

      if (ch === '/' && next === '/') {
        const nl = code.indexOf('\n', i);
        i = nl === -1 ? code.length : nl - 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        const close = code.indexOf('*/', i + 2);
        if (close === -1) {
          problems.push({ line, column: col, severity: 'error', message: 'Unclosed block comment /*' });
          break;
        }
        const chunk = code.slice(i, close + 2);
        const newlines = chunk.match(/\n/g)?.length || 0;
        line += newlines;
        i = close + 1;
        continue;
      }

      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }

      if (pairs[ch]) {
        stack.push({ ch, line, col });
      } else if (closing.has(ch)) {
        const top = stack.pop();
        if (!top || pairs[top.ch] !== ch) {
          problems.push({
            line,
            column: col,
            severity: 'error',
            message: `Unexpected closing "${ch}"`,
          });
        }
      }
    }

    for (const unclosed of stack.slice(-3)) {
      problems.push({
        line: unclosed.line,
        column: unclosed.col,
        severity: 'error',
        message: `Unclosed "${unclosed.ch}"`,
      });
    }
  }

  if (lang === 'html') {
    const scriptOpen = (code.match(/<script\b/gi) || []).length;
    const scriptClose = (code.match(/<\/script>/gi) || []).length;
    if (scriptOpen !== scriptClose) {
      problems.push({
        line: 1,
        column: 1,
        severity: 'error',
        message: `Mismatched <script> tags (${scriptOpen} open, ${scriptClose} closed)`,
      });
    }
    const styleOpen = (code.match(/<style\b/gi) || []).length;
    const styleClose = (code.match(/<\/style>/gi) || []).length;
    if (styleOpen !== styleClose) {
      problems.push({
        line: 1,
        column: 1,
        severity: 'error',
        message: `Mismatched <style> tags (${styleOpen} open, ${styleClose} closed)`,
      });
    }
  }

  // Flag TODO/FIXME markers softly as warnings for developer awareness
  const lines = code.split('\n');
  let todoCount = 0;
  for (let i = 0; i < lines.length && todoCount < 5; i += 1) {
    if (/\b(TODO|FIXME)\b/.test(lines[i])) {
      todoCount += 1;
      problems.push({
        line: i + 1,
        column: lines[i].search(/\b(TODO|FIXME)\b/) + 1,
        severity: 'warning',
        message: lines[i].trim().slice(0, 80),
      });
    }
  }

  return problems;
}

/**
 * Shared React renderer for syntax token classes (zero innerHTML / XSS exposure).
 */
export function tokenClassName(type: SyntaxTokenKind): string {
  switch (type) {
    case 'keyword':
      return 'nos-syn-keyword';
    case 'string':
      return 'nos-syn-string';
    case 'comment':
      return 'nos-syn-comment';
    case 'number':
      return 'nos-syn-number';
    case 'function':
      return 'nos-syn-function';
    case 'type':
      return 'nos-syn-type';
    case 'operator':
      return 'nos-syn-operator';
    case 'property':
      return 'nos-syn-property';
    case 'tag':
      return 'nos-syn-tag';
    case 'heading':
      return 'nos-syn-heading';
    case 'punctuation':
      return 'nos-syn-punct';
    default:
      return '';
  }
}
