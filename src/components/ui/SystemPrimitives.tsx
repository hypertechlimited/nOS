import React from 'react';

export type OsBadgeTone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const BADGE_TONE_CLASSES: Record<OsBadgeTone, string> = {
  neutral: 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)]',
  primary: 'border-[var(--nos-primary)]/30 bg-[var(--nos-primary-soft)] text-[var(--nos-primary)]',
  accent: 'border-[var(--nos-accent)]/30 bg-[var(--nos-accent-soft)] text-[var(--nos-accent)]',
  success: 'border-[var(--nos-success)]/30 bg-[var(--nos-success-soft)] text-[var(--nos-text-success)]',
  warning: 'border-[var(--nos-warning)]/30 bg-[var(--nos-warning-soft)] text-[var(--nos-text-warning)]',
  danger: 'border-[var(--nos-danger)]/30 bg-[var(--nos-danger-soft)] text-[var(--nos-text-danger)]',
  info: 'border-[var(--nos-info)]/30 bg-[var(--nos-info-soft)] text-[var(--nos-text-info)]',
};

const TONE_DOT_CLASS: Record<OsBadgeTone, string> = {
  neutral: 'bg-[var(--nos-muted)]',
  primary: 'bg-[var(--nos-primary)]',
  accent: 'bg-[var(--nos-accent)]',
  success: 'bg-[var(--nos-success)]',
  warning: 'bg-[var(--nos-warning)]',
  danger: 'bg-[var(--nos-danger)]',
  info: 'bg-[var(--nos-info)]',
};

const TONE_TEXT_CLASS: Record<OsBadgeTone, string> = {
  neutral: 'text-[var(--nos-muted)]',
  primary: 'text-[var(--nos-primary)]',
  accent: 'text-[var(--nos-accent)]',
  success: 'text-[var(--nos-text-success)]',
  warning: 'text-[var(--nos-text-warning)]',
  danger: 'text-[var(--nos-text-danger)]',
  info: 'text-[var(--nos-text-info)]',
};

interface OsBadgeProps {
  tone?: OsBadgeTone;
  children: React.ReactNode;
  className?: string;
}

export const OsBadge: React.FC<OsBadgeProps> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-[var(--nos-radius-inner,8px)] border px-2 py-0.5 text-[10.5px] font-semibold tracking-tight ${BADGE_TONE_CLASSES[tone]} ${className}`}
  >
    {children}
  </span>
);

interface OsMetaLineProps {
  items: Array<string | null | undefined | false>;
  tone?: OsBadgeTone;
  className?: string;
}

export const OsMetaLine: React.FC<OsMetaLineProps> = ({ items, tone = 'neutral', className = '' }) => {
  const clean = items.filter((item): item is string => Boolean(item && item.trim()));
  if (clean.length === 0) return null;
  return (
    <div className={`font-mono-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] ${TONE_TEXT_CLASS[tone]} ${className}`}>
      {clean.map((part, idx) => (
        <React.Fragment key={`${part}-${idx}`}>
          {idx > 0 && <span className="opacity-45" aria-hidden="true">·</span>}
          <span>{part}</span>
        </React.Fragment>
      ))}
    </div>
  );
};

interface OsSectionCardProps {
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Primary surface container enforcing outer padding (16px) >= internal child gap (12px)
 * and outer radius (16px) aligned with 10px nested controls.
 */
export const OsSectionCard: React.FC<OsSectionCardProps> = ({
  title,
  subtitle,
  badge,
  headerAction,
  children,
  className = '',
}) => (
  <section
    className={`space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4 ${className}`}
  >
    {(title || subtitle || headerAction) && (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {title && (
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-[var(--nos-text)]">{title}</h3>
              {badge}
            </div>
          )}
          {subtitle && (
            <p className="mt-1 text-[11px] leading-snug text-[var(--nos-muted)]">{subtitle}</p>
          )}
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>
    )}
    {children}
  </section>
);

interface OsStatTileProps {
  label: string;
  value: string;
  hint?: string;
  tone?: OsBadgeTone;
  statusLabel?: string;
  className?: string;
}

export const OsStatTile: React.FC<OsStatTileProps> = ({
  label,
  value,
  hint,
  tone = 'neutral',
  statusLabel,
  className = '',
}) => (
  <div
    className={`rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-4 py-3 ${className}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium text-[var(--nos-muted)]">{label}</span>
      {tone !== 'neutral' && (
        <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide ${TONE_TEXT_CLASS[tone]}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT_CLASS[tone]}`} aria-hidden="true" />
          {statusLabel || tone}
        </span>
      )}
    </div>
    <div className="font-mono-tabular mt-1.5 text-base font-semibold tracking-tight text-[var(--nos-text)]">
      {value}
    </div>
    {hint && <div className="mt-0.5 text-[10.5px] text-[var(--nos-muted)]">{hint}</div>}
  </div>
);

interface OsKeyValueRowProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  className?: string;
}

export const OsKeyValueRow: React.FC<OsKeyValueRowProps> = ({
  label,
  value,
  hint,
  className = '',
}) => (
  <div
    className={`flex items-center justify-between gap-3 border-b border-[var(--nos-border)] py-2.5 last:border-b-0 ${className}`}
  >
    <div className="min-w-0">
      <div className="text-xs font-medium text-[var(--nos-text)]">{label}</div>
      {hint && <div className="mt-0.5 text-[10.5px] text-[var(--nos-muted)]">{hint}</div>}
    </div>
    <div className="font-mono-tabular shrink-0 text-xs font-semibold text-[var(--nos-text)]">{value}</div>
  </div>
);

interface OsEmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const OsEmptyState: React.FC<OsEmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div
    className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-4 py-8 text-center ${className}`}
  >
    {icon && (
      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)]">
        {icon}
      </div>
    )}
    <div className="text-xs font-semibold text-[var(--nos-text)]">{title}</div>
    {description && (
      <p className="max-w-sm text-[11px] leading-relaxed text-[var(--nos-muted)]">{description}</p>
    )}
    {action && <div className="pt-1">{action}</div>}
  </div>
);

interface OsRuleCardProps {
  title: string;
  invariant: string;
  guideline: string;
  antiPattern?: string;
  category?: string;
}

export const OsRuleCard: React.FC<OsRuleCardProps> = ({
  title,
  invariant,
  guideline,
  antiPattern,
  category,
}) => (
  <div className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-3.5">
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--nos-text)]">{title}</span>
        {category && (
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-primary)]">
            {category}
          </span>
        )}
      </div>
      <div className="font-mono-tabular mt-1 text-[10.5px] font-medium text-[var(--nos-text-info)]">
        {invariant}
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--nos-muted)]">{guideline}</p>
    </div>
    {antiPattern && (
      <div className="border-t border-[var(--nos-border)] pt-2 text-[10.5px] text-[var(--nos-muted)]">
        <span className="font-semibold text-[var(--nos-text-danger)]">Avoid:</span> {antiPattern}
      </div>
    )}
  </div>
);

interface OsTokenSwatchProps {
  name: string;
  hex: string;
  fgHex?: string;
  note?: string;
  onClick?: () => void;
}

export const OsTokenSwatch: React.FC<OsTokenSwatchProps> = ({
  name,
  hex,
  fgHex,
  note,
  onClick,
}) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`flex items-center gap-2.5 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] p-2.5 text-left ${
        onClick ? 'cursor-pointer transition-colors hover:border-[var(--nos-border-strong)] hover:bg-[var(--nos-fill-hover)]' : ''
      }`}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-black/15 text-[10px] font-bold shadow-xs"
        style={{ background: hex, color: fgHex || 'transparent' }}
      >
        {fgHex ? 'Aa' : ''}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold text-[var(--nos-text)]">{name}</span>
        <span className="font-mono-tabular block truncate text-[10px] text-[var(--nos-muted)]">
          {hex.toUpperCase()}
          {note ? ` · ${note}` : ''}
        </span>
      </span>
    </Tag>
  );
};
