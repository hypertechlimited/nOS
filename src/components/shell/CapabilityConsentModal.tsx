import React from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { KernelCapability } from '../../types/os';
import type { NosRiskLevel } from '../../sdk/index';
import type { ConsentDecision } from '../../services/nosSdk';

export interface CapabilityConsentRequest {
  appId: string;
  appName: string;
  capability: KernelCapability;
  method: string;
  risk: NosRiskLevel;
  detail?: string;
}

interface CapabilityConsentModalProps {
  request: CapabilityConsentRequest | null;
  onDecide: (decision: ConsentDecision) => void;
}

const CAP_LABELS: Record<string, string> = {
  'vfs:read': 'Read your files',
  'vfs:write': 'Create or edit files',
  network: 'Access the internet',
  location: 'Access your location',
  clipboard: 'Use your clipboard',
  notify: 'Send desktop notifications',
  storage: 'Store app data locally',
  'ipc:send': 'Send system IPC events',
  'kernel:read': 'Read kernel status',
  audio: 'Access audio hardware',
  'pwa:wrap': 'Install wrapped apps',
  'system:power': 'Control power actions',
};

export const CapabilityConsentModal: React.FC<CapabilityConsentModalProps> = ({
  request,
  onDecide,
}) => {
  if (!request) return null;

  const isPrivileged = request.risk === 'privileged';
  const friendlyLabel = CAP_LABELS[request.capability] || request.capability;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Permission request"
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
    >
      <div
        style={{
          background: 'var(--nos-window-bg, rgba(20, 26, 38, 0.96))',
          borderColor: 'var(--nos-border)',
          color: 'var(--nos-text)',
        }}
        className="w-full max-w-sm rounded-2xl border p-4 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span
            style={{
              background: isPrivileged
                ? 'rgba(245, 158, 11, 0.16)'
                : 'color-mix(in srgb, var(--nos-primary) 16%, transparent)',
              color: isPrivileged ? '#f59e0b' : 'var(--nos-primary)',
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          >
            {isPrivileged ? <ShieldAlert className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-semibold leading-snug">
              Allow <span className="text-[var(--nos-primary)]">{request.appName}</span>?
            </h3>
            <p className="text-xs text-[var(--nos-muted)]">
              This app wants permission to <strong className="text-[var(--nos-text)]">{friendlyLabel}</strong>.
            </p>
          </div>
        </div>

        <div
          style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
          className="mt-3 rounded-xl border px-3 py-2 font-mono-tabular text-[11px] text-[var(--nos-muted)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span>{request.method}</span>
            <span className="text-[10px] uppercase tracking-wide">{request.capability}</span>
          </div>
          {request.detail && (
            <div className="mt-1 truncate text-[10.5px] text-[var(--nos-text)]">{request.detail}</div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onDecide('deny')}
            className="nos-btn px-3 py-1.5 text-xs"
          >
            Deny
          </button>
          <button
            type="button"
            onClick={() => onDecide('once')}
            className="nos-btn px-3 py-1.5 text-xs"
          >
            Allow Once
          </button>
          <button
            type="button"
            onClick={() => onDecide('always')}
            className="nos-btn nos-btn-primary px-3 py-1.5 text-xs"
          >
            Always Allow
          </button>
        </div>
      </div>
    </div>
  );
};
