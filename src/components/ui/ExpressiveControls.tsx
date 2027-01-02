import React, { useState } from 'react';
import { Check, Minus } from 'lucide-react';
import { computeMagneticOffset } from '../../lib/physics';
import { SHAPE_MAP } from '../../lib/shapes';

interface OsSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  reducedMotion?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Tactile spring-animated Toggle Switch.
 * Reserved strictly for immediate binary settings that apply live without a form Submit step.
 */
export const OsSwitch: React.FC<OsSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  size = 'md',
  reducedMotion = false,
  className = '',
  ariaLabel,
}) => {
  const trackSize = size === 'sm' ? 'h-5 w-9 p-0.5' : 'h-6 w-11 p-0.5';
  const thumbSize = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const translateClass = size === 'sm'
    ? checked
      ? 'translate-x-4'
      : 'translate-x-0'
    : checked
    ? 'translate-x-5'
    : 'translate-x-0';

  const switchControl = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label || 'Toggle setting'}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`group relative inline-flex shrink-0 cursor-pointer items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)] disabled:cursor-not-allowed disabled:opacity-45 ${trackSize} ${
        checked
          ? 'border-transparent bg-[var(--nos-primary)] shadow-[0_0_16px_rgba(var(--nos-glow-rgb),0.32)]'
          : 'border-[var(--nos-border-strong)] bg-[var(--nos-fill)] hover:bg-[var(--nos-fill-hover)]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block rounded-full bg-white shadow-md ${thumbSize} ${translateClass} ${
          reducedMotion
            ? 'transition-none'
            : 'transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-active:scale-x-125 group-active:scale-y-90'
        }`}
      />
    </button>
  );

  if (!label && !description) {
    return <span className={className}>{switchControl}</span>;
  }

  return (
    <div
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-card-bg)] px-3.5 py-3 shadow-[inset_0_1px_0_var(--nos-rim-highlight)] transition-[border-color,background-color,transform] duration-150 hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)] active:scale-[0.99] ${
        disabled ? 'cursor-not-allowed opacity-55' : ''
      } ${className}`}
    >
      <div className="min-w-0 flex-1">
        {label && <div className="text-xs font-semibold text-[var(--nos-text)]">{label}</div>}
        {description && <div className="mt-0.5 text-[11px] leading-snug text-[var(--nos-muted)]">{description}</div>}
      </div>
      {switchControl}
    </div>
  );
};

interface OsCheckboxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  indeterminate?: boolean;
  label?: string;
  description?: string;
  disabled?: boolean;
  reducedMotion?: boolean;
  className?: string;
}

/**
 * Expressive animated Checkbox.
 * Reserved strictly for multi-select lists, consent choices, and options submitted with an action button.
 */
export const OsCheckbox: React.FC<OsCheckboxProps> = ({
  checked,
  onChange,
  indeterminate = false,
  label,
  description,
  disabled = false,
  reducedMotion = false,
  className = '',
}) => {
  return (
    <label
      className={`group flex cursor-pointer items-center gap-2.5 select-none ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      } ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-[6px] border transition-[transform,background-color,border-color,color] ${
          reducedMotion
            ? 'duration-0'
            : 'duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-active:scale-85'
        } ${
          checked || indeterminate
            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)] text-[var(--nos-primary-fg)] shadow-sm'
            : 'border-[var(--nos-border-strong)] bg-[var(--nos-input-bg)] text-transparent group-hover:border-[var(--nos-primary)]/60'
        }`}
      >
        {indeterminate ? (
          <Minus className="h-3 w-3 stroke-[2.8]" />
        ) : checked ? (
          <Check className="h-3 w-3 stroke-[2.8]" />
        ) : null}
      </span>
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && <span className="block truncate text-xs font-medium text-[var(--nos-text)]">{label}</span>}
          {description && <span className="block text-[11px] text-[var(--nos-muted)]">{description}</span>}
        </span>
      )}
    </label>
  );
};

interface OsSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Expressive macOS-style tactile range slider with glowing fill track and spring thumb.
 */
export const OsSlider: React.FC<OsSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel = 'Adjust value',
  disabled = false,
  className = '',
}) => {
  const safeSpan = Math.max(0.0001, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / safeSpan) * 100));

  return (
    <div className={`group relative flex h-6 items-center ${disabled ? 'opacity-45' : ''} ${className}`}>
      <div className="pointer-events-none relative h-2 w-full overflow-hidden rounded-full bg-[var(--nos-fill-hover)]">
        <div
          className="h-full rounded-full bg-[var(--nos-primary)] transition-[width] duration-75 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/60 bg-white shadow-md transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-hover:scale-115 group-active:scale-95"
        style={{ left: `${pct}%` }}
      />
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
};

interface OsSegmentedOption<T extends string> {
  id: T;
  label: string;
}

interface OsSegmentedProps<T extends string> {
  options: Array<OsSegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  reducedMotion?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Spring-animated segmented control with sliding active thumb indicator (compositor transform).
 */
export function OsSegmented<T extends string>({
  options,
  value,
  onChange,
  reducedMotion = false,
  className = '',
  size = 'md',
}: OsSegmentedProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === value)
  );
  const count = Math.max(1, options.length);
  const thumbWidthPct = 100 / count;

  return (
    <div
      role="tablist"
      className={`relative grid rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        style={{
          width: `calc(${thumbWidthPct}% - 4px)`,
          transform: `translate3d(calc(${activeIdx * 100}% + ${activeIdx * 0}px), 0, 0)`,
        }}
        className={`pointer-events-none absolute bottom-1 left-1 top-1 rounded-lg bg-[var(--nos-primary)] shadow-[0_2px_10px_rgba(var(--nos-glow-rgb),0.3)] ${
          reducedMotion
            ? 'transition-none'
            : 'transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)]'
        }`}
      />
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`relative z-10 whitespace-nowrap rounded-lg px-2 font-medium transition-colors duration-150 ${
              size === 'sm' ? 'py-1 text-[10px]' : 'py-1.5 text-xs'
            } ${active ? 'text-[var(--nos-primary-fg)] font-semibold' : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface ExpressiveCardProps extends React.HTMLAttributes<HTMLDivElement> {
  reducedMotion?: boolean;
  magnetic?: boolean;
  tilt?: boolean;
}

/**
 * Interactive glass surface with restrained pointer-reactive spring feedback (compositor-only transform).
 */
export const ExpressiveCard: React.FC<ExpressiveCardProps> = ({
  children,
  className = '',
  reducedMotion = false,
  magnetic = true,
  tilt = false,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState(false);

  const transform =
    reducedMotion || !hovered
      ? 'translate3d(0, 0, 0)'
      : tilt
      ? `perspective(600px) translate3d(${shift.x}px, ${shift.y}px, 0) rotateX(${(-shift.y * 0.85).toFixed(
          2
        )}deg) rotateY(${(shift.x * 0.85).toFixed(2)}deg)`
      : `translate3d(${shift.x}px, ${shift.y}px, 0)`;

  return (
    <div
      {...rest}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (reducedMotion || !magnetic) return;
        const rect = e.currentTarget.getBoundingClientRect();
        setShift(computeMagneticOffset(e.clientX, e.clientY, rect, tilt ? 3.5 : 2.5));
        if (!hovered) setHovered(true);
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        setHovered(false);
        setShift({ x: 0, y: 0 });
      }}
      style={{ transform }}
      className={`rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-card-bg)] shadow-[inset_0_1px_0_var(--nos-rim-highlight)] ${
        reducedMotion
          ? 'transition-colors duration-0'
          : 'transition-[transform,scale,translate,border-color,background-color,box-shadow] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)]'
      } hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-card-hover-bg)] ${className}`}
    >
      {children}
    </div>
  );
};

interface SpringButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  reducedMotion?: boolean;
  magneticShiftPx?: number;
}

/**
 * Tactile button with bounded magnetic pull on pointer hover and spring press detent.
 */
export const SpringButton: React.FC<SpringButtonProps> = ({
  children,
  className = '',
  reducedMotion = false,
  magneticShiftPx = 2.2,
  disabled = false,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState(false);

  return (
    <button
      {...rest}
      disabled={disabled}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (reducedMotion || disabled) return;
        const rect = e.currentTarget.getBoundingClientRect();
        setShift(computeMagneticOffset(e.clientX, e.clientY, rect, magneticShiftPx));
        if (!hovered) setHovered(true);
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        setHovered(false);
        setShift({ x: 0, y: 0 });
      }}
      style={{
        transform:
          reducedMotion || disabled || !hovered
            ? 'translate3d(0, 0, 0)'
            : `translate3d(${shift.x}px, ${shift.y}px, 0)`,
      }}
      className={`cursor-pointer disabled:cursor-not-allowed ${
        reducedMotion
          ? 'transition-colors duration-0'
          : 'transition-[transform,background-color,border-color,color,box-shadow] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95'
      } ${className}`}
    >
      {children}
    </button>
  );
};

export const ShapeIcon: React.FC<{ shapeId: string; className?: string; strokeWidth?: number }> = ({
  shapeId,
  className = 'h-4 w-4',
  strokeWidth = 1.9,
}) => {
  const def = SHAPE_MAP[shapeId] || SHAPE_MAP.squircle;
  if (!def) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {def.paths.map((d, idx) => (
        <path key={idx} d={d} fillRule={def.fillRule} />
      ))}
    </svg>
  );
};
