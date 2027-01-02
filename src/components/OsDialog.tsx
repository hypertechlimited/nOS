import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface OsPromptConfig {
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  validate?: (value: string) => string | null;
  onConfirm: (value: string) => Promise<void> | void;
}

export interface OsConfirmConfig {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

export const OsPromptDialog: React.FC<{
  config: OsPromptConfig | null;
  onClose: () => void;
}> = ({ config, onClose }) => {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!config) return;
    setValue(config.initialValue || '');
    setError(null);
    setBusy(false);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [config]);

  if (!config) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    const validationError = config.validate ? config.validate(trimmed) : !trimmed ? 'Please enter a value.' : null;
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    try {
      await config.onConfirm(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong max-h-[85dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--nos-text)] break-words">{config.title}</h3>
            {config.description && (
              <p className="mt-1 text-xs leading-relaxed text-[var(--nos-muted)]">{config.description}</p>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg p-1.5 sm:p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-white"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block text-[11px] font-medium text-[var(--nos-muted)]">
          {config.label}
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !busy) {
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder={config.placeholder}
            className="nos-input mt-1.5 select-text"
            disabled={busy}
          />
        </label>

        {error && <p className="mt-2 text-[11px] text-red-300">{error}</p>}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="nos-btn min-h-[40px] sm:min-h-0 justify-center text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="nos-btn nos-btn-primary min-h-[40px] sm:min-h-0 justify-center text-xs"
          >
            {busy ? 'Working…' : config.confirmLabel || 'Confirm'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const OsConfirmDialog: React.FC<{
  config: OsConfirmConfig | null;
  onClose: () => void;
}> = ({ config, onClose }) => {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!config) return;
    setBusy(false);
    busyRef.current = false;
    const raf = requestAnimationFrame(() => {
      cancelBtnRef.current?.focus({ preventScroll: true });
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [config, onClose]);

  if (!config) return null;

  const confirm = async () => {
    setBusy(true);
    try {
      await config.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong max-h-[85dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl p-4 sm:p-5 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              config.danger ? 'bg-red-500/20 text-red-300' : 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-[var(--nos-text)] break-words">{config.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--nos-muted)]">{config.description}</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={busy}
            onClick={onClose}
            className="nos-btn min-h-[40px] sm:min-h-0 justify-center text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={confirm}
            className={`nos-btn min-h-[40px] sm:min-h-0 justify-center text-xs ${config.danger ? 'nos-btn-danger' : 'nos-btn-primary'}`}
          >
            {busy ? 'Working…' : config.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};
