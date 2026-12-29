import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Delete, History, Printer } from 'lucide-react';
import { clipboardService } from '../services/clipboardService';
import type { AppRuntimeProps } from '../types/os';

/**
 * Safe recursive-descent arithmetic evaluator (zero eval / Function usage).
 */
function evaluateSafeExpression(expr: string): number {
  const sanitized = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, String(Math.PI))
    .replace(/\s+/g, '');
  if (!sanitized) return 0;
  let pos = 0;

  const peek = () => sanitized[pos];
  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = sanitized[pos++];
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  };
  const parseTerm = (): number => {
    let val = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = sanitized[pos++];
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero');
      if (op === '*') val = val * right;
      else if (op === '/') val = val / right;
      else val = val % right;
    }
    return val;
  };
  const parsePower = (): number => {
    let val = parseUnary();
    if (peek() === '^') {
      pos++;
      val = Math.pow(val, parsePower());
    }
    return val;
  };
  const parseUnary = (): number => {
    if (peek() === '-') {
      pos++;
      return -parseUnary();
    }
    if (peek() === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };
  const parsePrimary = (): number => {
    if (peek() === '(') {
      pos++;
      const val = parseExpr();
      if (sanitized[pos++] !== ')') throw new Error('Unmatched parenthesis');
      return val;
    }
    const start = pos;
    while (pos < sanitized.length && /[\d.]/.test(sanitized[pos])) pos++;
    if (pos === start) throw new Error('Invalid expression');
    const num = Number(sanitized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  const result = parseExpr();
  if (pos < sanitized.length) throw new Error('Unexpected character');
  return Math.round(result * 1e10) / 1e10;
}

export const CalculatorApp: React.FC<AppRuntimeProps> = ({ isFocused, playSound, notify }) => {
  const [expr, setExpr] = useState('');
  const [display, setDisplay] = useState('0');
  const [tape, setTape] = useState<string[]>([]);
  const [mode, setMode] = useState<'basic' | 'sci' | 'prog'>('basic');
  const [showTape, setShowTape] = useState(false);
  const [memory, setMemory] = useState(0);

  const append = useCallback(
    (token: string) => {
      playSound('click');
      setExpr((prev) => prev + token);
    },
    [playSound]
  );

  const compute = useCallback(() => {
    if (!expr.trim()) return;
    try {
      const val = evaluateSafeExpression(expr);
      setDisplay(String(val));
      setTape((prev) => [`${expr} = ${val}`, ...prev.slice(0, 29)]);
      setExpr(String(val));
    } catch (err) {
      setDisplay(err instanceof Error ? err.message : 'Error');
    }
  }, [expr]);

  const computeRef = useRef(compute);
  computeRef.current = compute;

  const applySci = (fn: 'sqrt' | 'sq' | 'sin' | 'cos' | 'tan' | 'ln' | 'inv' | 'pct') => {
    try {
      const v = evaluateSafeExpression(expr || display);
      let r = v;
      if (fn === 'sqrt') r = Math.sqrt(v);
      if (fn === 'sq') r = v * v;
      if (fn === 'sin') r = Math.sin((v * Math.PI) / 180);
      if (fn === 'cos') r = Math.cos((v * Math.PI) / 180);
      if (fn === 'tan') r = Math.tan((v * Math.PI) / 180);
      if (fn === 'ln') r = Math.log(v);
      if (fn === 'inv') {
        if (v === 0) throw new Error('Division by zero');
        r = 1 / v;
      }
      if (fn === 'pct') r = v / 100;
      if (!Number.isFinite(r)) throw new Error('Math error');
      const rounded = Math.round(r * 1e10) / 1e10;
      setDisplay(String(rounded));
      setTape((prev) => [`${fn}(${v}) = ${rounded}`, ...prev.slice(0, 29)]);
      setExpr(String(rounded));
    } catch {
      setDisplay('Error');
    }
  };

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[\d.+\-*/^()%]$/.test(e.key)) {
        e.preventDefault();
        setExpr((p) => p + e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        computeRef.current();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setExpr((p) => p.slice(0, -1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setExpr('');
        setDisplay('0');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused]);

  const numericDisplay = Number(display);
  const intDisplay = Number.isFinite(numericDisplay) ? Math.trunc(numericDisplay) : 0;

  const buttons = [
    ['C', '(', ')', '÷'],
    ['7', '8', '9', '×'],
    ['4', '5', '6', '−'],
    ['1', '2', '3', '+'],
    ['0', '.', 'DEL', '='],
  ];

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-black/10 p-3 text-[var(--nos-text)]">
      <div className="nos-no-print mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1 text-xs">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'sci' ? 'basic' : 'sci'))}
            className={`nos-btn py-1 px-2 text-[11px] ${mode === 'sci' ? 'nos-btn-primary' : ''}`}
          >
            Sci
          </button>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'prog' ? 'basic' : 'prog'))}
            className={`nos-btn py-1 px-2 text-[11px] ${mode === 'prog' ? 'nos-btn-primary' : ''}`}
          >
            Prog
          </button>
          <button type="button" onClick={() => setMemory(Number(display) || 0)} className="nos-btn py-1 px-2 text-[11px]" title="Memory Store">
            MS
          </button>
          <button type="button" onClick={() => setExpr((p) => p + String(memory))} className="nos-btn py-1 px-2 text-[11px]" title="Memory Recall">
            MR
          </button>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={async () => {
              await clipboardService.copyText(display, 'Calculator');
              notify(`Copied ${display}`, 'success');
            }}
            className="nos-btn p-1.5"
            title="Copy result"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="nos-btn p-1.5"
            title="Print tape"
          >
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowTape((v) => !v)}
            className={`nos-btn py-1 px-2 text-[11px] ${showTape ? 'nos-btn-primary' : ''}`}
          >
            <History className="h-3.5 w-3.5" /> Tape
          </button>
        </div>
      </div>

      {/* Display */}
      <div className="mb-2.5 shrink-0 rounded-2xl border border-[var(--nos-border)] bg-black/20 px-4 py-3 text-right">
        <div className="min-h-[18px] truncate font-mono-tabular text-xs text-[var(--nos-muted)]">
          {expr || ' '}
        </div>
        <div className="truncate font-mono-tabular text-3xl font-semibold tracking-tight">
          {display}
        </div>
        {mode === 'prog' && (
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 border-t border-[var(--nos-border)] pt-2 text-left font-mono-tabular text-[10px] text-[var(--nos-muted)]">
            <div className="truncate">HEX <strong className="text-[var(--nos-text)]">0x{(intDisplay >>> 0).toString(16).toUpperCase()}</strong></div>
            <div className="truncate">OCT <strong className="text-[var(--nos-text)]">0o{(intDisplay >>> 0).toString(8)}</strong></div>
            <div className="col-span-2 truncate">BIN <strong className="text-[var(--nos-text)]">0b{(intDisplay >>> 0).toString(2)}</strong></div>
          </div>
        )}
      </div>

      {showTape ? (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--nos-border)] bg-black/15 p-3 font-mono-tabular text-xs space-y-1">
          {tape.length === 0 ? (
            <p className="text-[var(--nos-muted)]">No calculations yet.</p>
          ) : (
            tape.map((line, i) => {
              const resultPart = line.split('=').pop()?.trim() || '';
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    if (resultPart) {
                      setExpr(resultPart);
                      setDisplay(resultPart);
                      setShowTape(false);
                    }
                  }}
                  className="flex w-full items-center justify-between rounded-lg border-b border-[var(--nos-border)] px-2 py-1.5 text-right hover:bg-white/10"
                  title="Click to recall result"
                >
                  <span className="text-[10px] text-[var(--nos-muted)]">Recall</span>
                  <span>{line}</span>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pr-0.5">
          {mode === 'sci' && (
            <div className="grid grid-cols-4 gap-1.5">
              {(['sqrt', 'sq', 'inv', 'pct', 'sin', 'cos', 'tan', 'ln'] as const).map((fn) => (
                <button key={fn} type="button" onClick={() => applySci(fn)} className="nos-btn py-1.5 text-[11px]">
                  {fn === 'sq' ? 'x²' : fn === 'sqrt' ? '√' : fn === 'inv' ? '1/x' : fn === 'pct' ? '%' : fn}
                </button>
              ))}
              <button type="button" onClick={() => append('π')} className="nos-btn py-1.5 text-[11px]">
                π
              </button>
              <button type="button" onClick={() => append('^')} className="nos-btn py-1.5 text-[11px]">
                x^y
              </button>
              <button type="button" onClick={() => append('%')} className="nos-btn py-1.5 text-[11px]">
                mod
              </button>
              <button type="button" onClick={() => { setMemory(0); notify('Memory cleared.', 'info'); }} className="nos-btn py-1.5 text-[11px]">
                MC
              </button>
            </div>
          )}

          {mode === 'prog' && (
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { label: '<<1', fn: () => setDisplay(String(intDisplay << 1)) },
                { label: '>>1', fn: () => setDisplay(String(intDisplay >> 1)) },
                { label: '~NOT', fn: () => setDisplay(String(~intDisplay)) },
                { label: '&FF', fn: () => setDisplay(String(intDisplay & 0xff)) },
                { label: '|1', fn: () => setDisplay(String(intDisplay | 1)) },
              ].map((op) => (
                <button
                  key={op.label}
                  type="button"
                  onClick={() => {
                    playSound('click');
                    op.fn();
                  }}
                  className="nos-btn py-1.5 font-mono-tabular text-[11px]"
                >
                  {op.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid min-h-[220px] flex-1 grid-cols-4 gap-2">
            {buttons.flat().map((btn) => {
              const isOp = ['÷', '×', '−', '+'].includes(btn);
              const isEq = btn === '=';
              return (
                <button
                  key={btn}
                  type="button"
                  onClick={() => {
                    if (btn === 'C') {
                      setExpr('');
                      setDisplay('0');
                    } else if (btn === 'DEL') {
                      setExpr((p) => p.slice(0, -1));
                    } else if (btn === '=') {
                      compute();
                    } else {
                      append(btn);
                    }
                  }}
                  className={`flex items-center justify-center rounded-2xl border text-base font-medium transition-transform active:scale-95 ${
                    isEq
                      ? 'nos-btn-primary border-transparent font-semibold'
                      : isOp
                      ? 'border-[var(--nos-border)] bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]'
                      : 'border-[var(--nos-border)] bg-white/[0.06] hover:bg-white/12'
                  }`}
                >
                  {btn === 'DEL' ? <Delete className="h-4 w-4" /> : btn}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default CalculatorApp;
