import React from 'react';
import { LayoutGrid, X } from 'lucide-react';
import type { UserSettings } from '../../types/os';
import { OsSwitch } from '../ui/ExpressiveControls';
import { DEFAULT_WIDGETS, WIDGET_CATALOG, resolveWidgetConfigs } from './DesktopWidgets';

interface WidgetGalleryModalProps {
  open: boolean;
  settings: UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onClose: () => void;
}

export const WidgetGalleryModal: React.FC<WidgetGalleryModalProps> = ({
  open,
  settings,
  updateSettings,
  onClose,
}) => {
  if (!open) return null;
  const widgets = resolveWidgetConfigs(settings.widgets);
  const showWidgets = settings.showWidgets !== false;

  const toggleWidget = (kind: string) => {
    const next = widgets.map((w) => (w.kind === kind ? { ...w, enabled: !w.enabled } : w));
    updateSettings({ widgets: next, showWidgets: true });
  };

  const resetLayout = () => {
    updateSettings({ widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })), showWidgets: true });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Desktop Widgets Gallery"
      onClick={onClose}
      className="nos-overlay-scrim fixed inset-0 z-[82] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--nos-overlay-bg)', borderColor: 'var(--nos-border-strong)' }}
        className="w-full max-w-2xl overflow-hidden rounded-3xl border shadow-[var(--nos-shadow-focused)] backdrop-blur-2xl"
      >
        <div
          style={{ borderColor: 'var(--nos-border)' }}
          className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
        >
          <div className="flex items-center gap-2.5">
            <div
              style={{ background: 'color-mix(in srgb, var(--nos-primary) 14%, transparent)' }}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--nos-primary)]"
            >
              <LayoutGrid className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--nos-text)]">Desktop Widgets</h2>
              <p className="text-[11px] text-[var(--nos-muted)]">Pin Notes, Kernel Monitor, Weather &amp; more directly onto your desktop.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={resetLayout} className="nos-btn px-2.5 py-1 text-[11px]">
              Reset layout
            </button>
            <button type="button" onClick={onClose} className="nos-btn p-1.5" aria-label="Close Widgets Gallery">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div
            style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
            className="flex items-center justify-between rounded-2xl border px-4 py-3"
          >
            <div>
              <div className="text-xs font-semibold text-[var(--nos-text)]">Show widgets on desktop</div>
              <div className="text-[11px] text-[var(--nos-muted)]">Drag any widget header to arrange it cleanly around your windows.</div>
            </div>
            <OsSwitch
              size="sm"
              checked={showWidgets}
              reducedMotion={settings.reducedMotion}
              ariaLabel="Show desktop widgets"
              onChange={(v) => updateSettings({ showWidgets: v })}
            />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {WIDGET_CATALOG.map((meta) => {
              const Icon = meta.icon;
              const cfg = widgets.find((w) => w.kind === meta.kind);
              const enabled = Boolean(cfg?.enabled);
              return (
                <div
                  key={meta.kind}
                  style={{
                    background: enabled
                      ? 'color-mix(in srgb, var(--nos-primary) 10%, var(--nos-surface-soft))'
                      : 'var(--nos-fill)',
                    borderColor: enabled ? 'var(--nos-primary)' : 'var(--nos-border)',
                  }}
                  className="flex flex-col justify-between gap-2.5 rounded-2xl border p-3 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
                      <span className="text-xs font-semibold text-[var(--nos-text)]">{meta.name}</span>
                    </div>
                    <OsSwitch
                      size="sm"
                      checked={enabled}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel={`Toggle ${meta.name} widget`}
                      onChange={() => toggleWidget(meta.kind)}
                    />
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--nos-muted)]">{meta.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
