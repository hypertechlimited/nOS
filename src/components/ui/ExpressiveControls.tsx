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
      className={`group relative inline-flex shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nos-primary)] disabled:cursor-not-allowed disabled:opacity-45 ${trackSize} ${
        checked
          ? 'border-transparent bg-[var(--nos-primary)] shadow-[0_0_16px_rgba(var(--nos-glow-rgb),0.32)]'
          : 'border-[var(--nos-border-strong)] bg-white/12 hover:bg-white/18'
      }`}
    >
      <span
        className={`pointer-events-none inline-block rounded-full bg-white shadow-md ${thumbSize} ${translateClass} ${
          reducedMotion
            ? 'transition-none'
            : 'transition-transform duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-active:scale-90'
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
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-3.5 py-3 transition-colors duration-150 hover:border-[var(--nos-border-strong)] hover:bg-white/[0.05] ${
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
            : 'duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] group-active:scale-90'
        } ${
          checked || indeterminate
            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)] text-[#06101f] shadow-sm'
            : 'border-[var(--nos-border-strong)] bg-black/20 text-transparent group-hover:border-[var(--nos-primary)]/60'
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

interface ExpressiveCardProps extends React.HTMLAttributes<HTMLDivElement> {
  reducedMotion?: boolean;
  magnetic?: boolean;
}

/**
 * Interactive glass surface with restrained pointer-reactive spring feedback (compositor-only transform).
 */
export const ExpressiveCard: React.FC<ExpressiveCardProps> = ({
  children,
  className = '',
  reducedMotion = false,
  magnetic = true,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState(false);

  return (
    <div
      {...rest}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (reducedMotion || !magnetic) return;
        const rect = e.currentTarget.getBoundingClientRect();
        setShift(computeMagneticOffset(e.clientX, e.clientY, rect, 2.5));
        if (!hovered) setHovered(true);
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        setHovered(false);
        setShift({ x: 0, y: 0 });
      }}
      style={{
        transform:
          reducedMotion || !hovered
            ? 'translate3d(0, 0, 0)'
            : `translate3d(${shift.x}px, ${shift.y}px, 0)`,
      }}
      className={`rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] ${
        reducedMotion
          ? 'transition-colors duration-0'
          : 'transition-[transform,border-color,background-color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)]'
      } hover:border-[var(--nos-border-strong)] hover:bg-white/[0.05] ${className}`}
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
          : 'transition-[transform,background-color,border-color,color] duration-[var(--nos-spring-ms)] ease-[var(--nos-ease)] active:scale-95'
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
  const def = SHAPE_MAP[shapeId];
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
