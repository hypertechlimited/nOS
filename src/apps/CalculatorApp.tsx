import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Copy, Delete, History, Printer, Trash2 } from 'lucide-react';
import { clipboardService } from '../services/clipboardService';
import type { AppRuntimeProps } from '../types/os';

type UnitCategory = 'data' | 'length' | 'temp' | 'time';

interface UnitDef {
  id: string;
  label: string;
  toBase: (v: number) => number;
  fromBase: (v: number) => number;
}

const UNIT_CATALOG: Record<UnitCategory, { label: string; units: UnitDef[] }> = {
  data: {
    label: 'Data Storage',
    units: [
      { id: 'B', label: 'Bytes (B)', toBase: (v) => v, fromBase: (v) => v },
      { id: 'KB', label: 'Kilobytes (KB)', toBase: (v) => v * 1024, fromBase: (v) => v / 1024 },
      { id: 'MB', label: 'Megabytes (MB)', toBase: (v) => v * 1024 ** 2, fromBase: (v) => v / 1024 ** 2 },
      { id: 'GB', label: 'Gigabytes (GB)', toBase: (v) => v * 1024 ** 3, fromBase: (v) => v / 1024 ** 3 },
      { id: 'TB', label: 'Terabytes (TB)', toBase: (v) => v * 1024 ** 4, fromBase: (v) => v / 1024 ** 4 },
    ],
  },
  length: {
    label: 'Length',
    units: [
      { id: 'm', label: 'Meters (m)', toBase: (v) => v, fromBase: (v) => v },
      { id: 'km', label: 'Kilometers (km)', toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
      { id: 'cm', label: 'Centimeters (cm)', toBase: (v) => v / 100, fromBase: (v) => v * 100 },
      { id: 'in', label: 'Inches (in)', toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254 },
      { id: 'ft', label: 'Feet (ft)', toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
      { id: 'mi', label: 'Miles (mi)', toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
    ],
  },
  temp: {
    label: 'Temperature',
    units: [
      { id: 'C', label: 'Celsius (°C)', toBase: (v) => v, fromBase: (v) => v },
      { id: 'F', label: 'Fahrenheit (°F)', toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32 },
      { id: 'K', label: 'Kelvin (K)', toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
    ],
  },
  time: {
    label: 'Time',
    units: [
      { id: 'ms', label: 'Milliseconds (ms)', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { id: 's', label: 'Seconds (s)', toBase: (v) => v, fromBase: (v) => v },
      { id: 'min', label: 'Minutes (min)', toBase: (v) => v * 60, fromBase: (v) => v / 60 },
      { id: 'h', label: 'Hours (h)', toBase: (v) => v * 3600, fromBase: (v) => v / 3600 },
      { id: 'day', label: 'Days (d)', toBase: (v) => v * 86400, fromBase: (v) => v / 86400 },
    ],
  },
};

function factorialSafe(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error('Domain error');
  let res = 1;
  for (let i = 2; i <= n; i += 1) res *= i;
  return res;
}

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
  const [mode, setMode] = useState<'basic' | 'sci' | 'prog' | 'unit'>('basic');
  const [showTape, setShowTape] = useState(false);
  const [memory, setMemory] = useState(0);

  // Unit converter state
  const [unitCat, setUnitCat] = useState<UnitCategory>('data');
  const [unitVal, setUnitVal] = useState('1');
  const [fromUnitId, setFromUnitId] = useState('GB');
  const [toUnitId, setToUnitId] = useState('MB');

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

  const applySci = (
    fn: 'sqrt' | 'sq' | 'sin' | 'cos' | 'tan' | 'ln' | 'log10' | 'pow10' | 'fact' | 'abs' | 'inv' | 'pct'
  ) => {
    try {
      const v = evaluateSafeExpression(expr || display);
      let r = v;
      if (fn === 'sqrt') r = Math.sqrt(v);
      if (fn === 'sq') r = v * v;
      if (fn === 'sin') r = Math.sin((v * Math.PI) / 180);
      if (fn === 'cos') r = Math.cos((v * Math.PI) / 180);
      if (fn === 'tan') r = Math.tan((v * Math.PI) / 180);
      if (fn === 'ln') r = Math.log(v);
      if (fn === 'log10') r = Math.log10(v);
      if (fn === 'pow10') r = Math.pow(10, v);
      if (fn === 'fact') r = factorialSafe(v);
      if (fn === 'abs') r = Math.abs(v);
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
    if (!isFocused || mode === 'unit') return;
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
  }, [isFocused, mode]);

  const numericDisplay = Number(display);
  const intDisplay = Number.isFinite(numericDisplay) ? Math.trunc(numericDisplay) : 0;

  const activeCategoryUnits = UNIT_CATALOG[unitCat].units;
  const convertedResult = useMemo(() => {
    const num = Number(unitVal);
    if (!Number.isFinite(num)) return 'Invalid';
    const fromDef = activeCategoryUnits.find((u) => u.id === fromUnitId) || activeCategoryUnits[0];
    const toDef = activeCategoryUnits.find((u) => u.id === toUnitId) || activeCategoryUnits[1] || activeCategoryUnits[0];
    const base = fromDef.toBase(num);
    const out = toDef.fromBase(base);
    if (!Number.isFinite(out)) return 'Error';
    return String(Math.round(out * 1e6) / 1e6);
  }, [activeCategoryUnits, fromUnitId, toUnitId, unitVal]);

  const handleSelectUnitCategory = (cat: UnitCategory) => {
    setUnitCat(cat);
    const list = UNIT_CATALOG[cat].units;
    setFromUnitId(list[0].id);
    setToUnitId((list[1] || list[0]).id);
  };

  const buttons = [
    ['C', '(', ')', '÷'],
    ['7', '8', '9', '×'],
    ['4', '5', '6', '−'],
    ['1', '2', '3', '+'],
    ['0', '.', 'DEL', '='],
  ];

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--nos-bg)] p-3 text-[var(--nos-text)]">
      <div className="nos-no-print mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1 text-xs">
        <div className="flex flex-wrap gap-1">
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
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'unit' ? 'basic' : 'unit'))}
            className={`nos-btn py-1 px-2 text-[11px] ${mode === 'unit' ? 'nos-btn-primary' : ''}`}
          >
            Units
          </button>
          {mode !== 'unit' && (
            <>
              <button
                type="button"
                onClick={() => setMemory(Number(display) || 0)}
                className="nos-btn py-1 px-2 text-[11px]"
                title="Memory Store"
              >
                MS
              </button>
              <button
                type="button"
                onClick={() => setExpr((p) => p + String(memory))}
                className="nos-btn py-1 px-2 text-[11px]"
                title="Memory Recall"
              >
                MR
              </button>
            </>
          )}
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={async () => {
              const target = mode === 'unit' ? convertedResult : display;
              await clipboardService.copyText(target, 'Calculator');
              notify(`Copied ${target}`, 'success');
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

      {mode === 'unit' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain">
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-1">
            {(Object.keys(UNIT_CATALOG) as UnitCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectUnitCategory(cat)}
                className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                  unitCat === cat
                    ? 'bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] font-semibold'
                    : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
                }`}
              >
                {UNIT_CATALOG[cat].label.split(' ')[0]}
              </button>
            ))}
          </div>

          <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
            <div className="space-y-1.5">
              <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Input Value
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  value={unitVal}
                  onChange={(e) => setUnitVal(e.target.value)}
                  className="nos-input font-mono-tabular flex-1 text-base font-semibold"
                />
                <select
                  value={fromUnitId}
                  onChange={(e) => setFromUnitId(e.target.value)}
                  className="nos-input w-36 text-xs"
                  aria-label="Source unit"
                >
                  {activeCategoryUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  const prevFrom = fromUnitId;
                  setFromUnitId(toUnitId);
                  setToUnitId(prevFrom);
                }}
                className="nos-btn py-1 px-3 text-[11px]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Swap Units
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Converted Result
              </label>
              <div className="flex items-center gap-2">
                <div className="font-mono-tabular flex-1 truncate rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2 text-xl font-semibold text-[var(--nos-primary)]">
                  {convertedResult}
                </div>
                <select
                  value={toUnitId}
                  onChange={(e) => setToUnitId(e.target.value)}
                  className="nos-input w-36 text-xs"
                  aria-label="Target unit"
                >
                  {activeCategoryUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setTape((prev) => [`${unitVal} ${fromUnitId} = ${convertedResult} ${toUnitId}`, ...prev.slice(0, 29)]);
                setDisplay(convertedResult);
                setExpr(convertedResult);
                notify('Saved conversion to tape.', 'success');
              }}
              className="nos-btn nos-btn-primary w-full text-xs"
            >
              Send Result to Calculator & Tape
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Display */}
          <div className="mb-2.5 shrink-0 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-4 py-3 text-right">
            <div className="min-h-[18px] truncate font-mono-tabular text-xs text-[var(--nos-muted)]">
              {expr || ' '}
            </div>
            <div className="truncate font-mono-tabular text-3xl font-semibold tracking-tight">
              {display}
            </div>
            {mode === 'prog' && (
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 border-t border-[var(--nos-border)] pt-2 text-left font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                <div className="truncate">
                  HEX <strong className="text-[var(--nos-text)]">0x{(intDisplay >>> 0).toString(16).toUpperCase()}</strong>
                </div>
                <div className="truncate">
                  OCT <strong className="text-[var(--nos-text)]">0o{(intDisplay >>> 0).toString(8)}</strong>
                </div>
                <div className="col-span-2 truncate">
                  BIN <strong className="text-[var(--nos-text)]">0b{(intDisplay >>> 0).toString(2)}</strong>
                </div>
              </div>
            )}
          </div>

          {showTape ? (
            <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-3 font-mono-tabular text-xs">
              <div className="mb-2 flex items-center justify-between border-b border-[var(--nos-border)] pb-2">
                <span className="text-[11px] font-semibold text-[var(--nos-muted)]">
                  Calculation History ({tape.length})
                </span>
                {tape.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTape([])}
                    className="inline-flex items-center gap-1 text-[10.5px] text-[var(--nos-text-danger)] hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> Clear
                  </button>
                )}
              </div>
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">
                {tape.length === 0 ? (
                  <p className="py-6 text-center text-[var(--nos-muted)]">No calculations yet.</p>
                ) : (
                  tape.map((line, i) => {
                    const resultPart = line.split('=').pop()?.trim().split(' ')[0] || '';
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
                        className="flex w-full items-center justify-between rounded-lg border-b border-[var(--nos-border)] px-2 py-1.5 text-right hover:bg-[var(--nos-fill-hover)]"
                        title="Click to recall result"
                      >
                        <span className="text-[10px] text-[var(--nos-muted)]">Recall</span>
                        <span>{line}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pr-0.5">
              {mode === 'sci' && (
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ['sqrt', '√'],
                      ['sq', 'x²'],
                      ['inv', '1/x'],
                      ['pct', '%'],
                      ['sin', 'sin'],
                      ['cos', 'cos'],
                      ['tan', 'tan'],
                      ['ln', 'ln'],
                      ['log10', 'log₁₀'],
                      ['pow10', '10ˣ'],
                      ['fact', 'x!'],
                      ['abs', '|x|'],
                    ] as const
                  ).map(([fn, label]) => (
                    <button key={fn} type="button" onClick={() => applySci(fn)} className="nos-btn py-1.5 text-[11px]">
                      {label}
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
                  <button
                    type="button"
                    onClick={() => {
                      setMemory(0);
                      notify('Memory cleared.', 'info');
                    }}
                    className="nos-btn py-1.5 text-[11px]"
                  >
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
                          : 'border-[var(--nos-border)] bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)]'
                      }`}
                    >
                      {btn === 'DEL' ? <Delete className="h-4 w-4" /> : btn}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default CalculatorApp;
