import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { agentBroker } from '../../services/agentBroker';
import type { AgentBrokerState } from '../../types/os';

export const AgentConsentOverlay: React.FC = () => {
  const [broker, setBroker] = useState<AgentBrokerState>(() => agentBroker.getState());

  useEffect(() => {
    return agentBroker.subscribe(() => setBroker(agentBroker.getState()));
  }, []);

  const req = broker.pendingRequest;
  if (broker.status !== 'requesting' || !req) return null;

  const isElevated = req.scope === 'write' || req.scope === 'control';

  return (
    <div
      className="nos-no-print fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nos-agent-consent-title"
    >
      <div className="nos-glass-strong nos-panel-enter relative w-full max-w-md overflow-hidden rounded-[24px] border border-[var(--nos-border-strong)] p-5 shadow-2xl">
        <div className="nos-ai-fluid-bar absolute inset-x-0 top-0" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                isElevated
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
              }`}
            >
              {isElevated ? <ShieldAlert className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="nos-agent-consent-title" className="text-sm font-semibold">
                Allow agent access to nOS?
              </h2>
              <p className="text-[11px] text-[var(--nos-muted)]">
                {req.actor} · {req.source.toUpperCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => agentBroker.denyRequest('Dismissed by user')}
            className="rounded-lg p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
            aria-label="Deny request"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="nos-card-surface mt-4 space-y-2 rounded-2xl p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--nos-muted)]">Requested scope</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                req.scope === 'control'
                  ? 'bg-rose-500/20 text-rose-300'
                  : req.scope === 'write'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {req.scope}
            </span>
          </div>
          {req.toolName && (
            <div className="flex items-center justify-between">
              <span className="text-[var(--nos-muted)]">Tool</span>
              <code className="font-mono-tabular text-[11px]">{req.toolName}</code>
            </div>
          )}
          {req.targetPath && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--nos-muted)]">Target Path</span>
              <code className="font-mono-tabular truncate text-[11px]">{req.targetPath}</code>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-[var(--nos-muted)]">Path Locks</span>
            <span className="font-mono-tabular text-[11px] text-[var(--nos-text)]">
              {broker.policy.vfsPathLocks.length} allowed {broker.policy.redactSecrets ? '· Redaction ON' : ''}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--nos-muted)]">Duration</span>
            <span className="font-mono-tabular">{Math.round(req.ttlSeconds / 60)} min max</span>
          </div>
          <p className="border-t border-[var(--nos-border)] pt-2 text-[11px] leading-relaxed text-[var(--nos-muted)]">
            {req.summary}
          </p>
        </div>

        <p className="mt-3 text-[11px] text-[var(--nos-muted)]">
          A persistent <strong>Stop</strong> button stays in the top bar while active. Moving your pointer or pressing a key immediately pauses control.
        </p>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => agentBroker.denyRequest()}
            className="nos-btn px-3.5 py-1.5 text-xs"
          >
            Deny
          </button>
          <button
            type="button"
            onClick={() => agentBroker.approveRequest()}
            className="rounded-xl bg-[var(--nos-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--nos-primary-fg)] transition-opacity hover:opacity-90"
          >
            Allow ({req.scope})
          </button>
        </div>
      </div>
    </div>
  );
};
