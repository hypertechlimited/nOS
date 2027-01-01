import React, { useEffect, useState } from 'react';
import {
  Lock,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { buildSecurityPresetPatch, normalizeLockPath } from '../../lib/securityPolicy';
import { agentBroker } from '../../services/agentBroker';
import { MCP_TOOL_SPECS } from '../../services/mcpTools';
import {
  DEFAULT_AGENT_SECURITY_POLICY,
  type AgentAuditOutcome,
  type AgentBrokerState,
  type AgentSecurityPolicy,
  type AgentSecurityPreset,
  type AppId,
  type UserSettings,
} from '../../types/os';
import { OsSwitch } from '../ui/ExpressiveControls';

interface PrivacySecuritySectionProps {
  settings: UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  notify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error', appId?: AppId) => void;
}

const PRESET_CARDS: Array<{
  id: AgentSecurityPreset;
  label: string;
  desc: string;
}> = [
  { id: 'locked_down', label: 'Locked Down', desc: 'Safe Mode on · Documents only · 5m lock' },
  { id: 'guided', label: 'Guided Assist', desc: 'Safe Mode on · 3 folders · 15m lock' },
  { id: 'developer', label: 'Developer', desc: 'Write guard · Projects allowed · 30m lock' },
];

const OUTCOME_STYLE: Record<AgentAuditOutcome, string> = {
  granted: 'text-[var(--nos-text-success)]',
  resumed: 'text-[var(--nos-text-success)]',
  denied: 'text-[var(--nos-text-danger)]',
  blocked: 'text-[var(--nos-text-danger)]',
  stopped: 'text-[var(--nos-text-danger)]',
  paused: 'text-[var(--nos-text-warning)]',
  redacted: 'text-[var(--nos-text-warning)]',
  locked: 'text-[var(--nos-primary)]',
  expired: 'text-[var(--nos-muted)]',
};

export const PrivacySecuritySection: React.FC<PrivacySecuritySectionProps> = ({
  settings,
  updateSettings,
  notify,
}) => {
  const [broker, setBroker] = useState<AgentBrokerState>(() => agentBroker.getState());
  const [newPath, setNewPath] = useState('home:/Projects');

  useEffect(() => {
    return agentBroker.subscribe(() => setBroker(agentBroker.getState()));
  }, []);

  const policy: AgentSecurityPolicy = settings.agentSecurity || DEFAULT_AGENT_SECURITY_POLICY;

  const patchPolicy = (patch: Partial<AgentSecurityPolicy>) => {
    const merged: AgentSecurityPolicy = {
      ...policy,
      ...patch,
      allowedTools: patch.allowedTools ?? policy.allowedTools,
      vfsPathLocks: patch.vfsPathLocks ?? policy.vfsPathLocks,
    };
    agentBroker.setPolicy(merged);
    void updateSettings({ agentSecurity: merged });
  };

  const applyPreset = (preset: AgentSecurityPreset) => {
    const patch = buildSecurityPresetPatch(preset);
    patchPolicy(patch);
    notify(`Applied "${PRESET_CARDS.find((c) => c.id === preset)?.label}" security posture.`, 'success', 'settings');
  };

  const addLockPath = () => {
    const norm = normalizeLockPath(newPath);
    if (!norm || norm.includes('..') || norm.includes('\0')) {
      notify('Enter a valid virtual folder path (e.g. home:/Projects).', 'warning', 'settings');
      return;
    }
    if (policy.vfsPathLocks.includes(norm)) return;
    patchPolicy({ vfsPathLocks: [...policy.vfsPathLocks, norm] });
    setNewPath('home:/');
  };

  const removeLockPath = (target: string) => {
    patchPolicy({ vfsPathLocks: policy.vfsPathLocks.filter((p) => p !== target) });
  };

  const toggleTool = (toolName: string) => {
    const currentlyAllowed = policy.allowedTools[toolName] !== false;
    patchPolicy({
      allowedTools: { ...policy.allowedTools, [toolName]: !currentlyAllowed },
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Privacy &amp; AI Agent Guard</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Prevent unauthorized agent actions with Safe Mode, VFS path locks, tool allowlists, secret redaction, and live auditing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => agentBroker.lockSession('Manual lock from Privacy settings')}
          className="nos-btn text-[11px]"
        >
          <Lock className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
          Lock Now
        </button>
      </div>

      {/* Security Posture Presets */}
      <div className="grid gap-2 sm:grid-cols-3">
        {PRESET_CARDS.map((p) => {
          const active = policy.securityPreset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`rounded-2xl border p-3 text-left transition ${
                active
                  ? 'border-[var(--nos-primary)]/60 bg-[var(--nos-primary)]/14 text-[var(--nos-text)]'
                  : 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nos-text)]">
                {active ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                ) : (
                  <Shield className="h-3.5 w-3.5 opacity-70" />
                )}
                <span>{p.label}</span>
              </div>
              <p className="mt-1 text-[10.5px] text-[var(--nos-muted)]">{p.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Core Safeguard Switches */}
      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <OsSwitch
          checked={policy.readOnlySafeMode}
          reducedMotion={settings.reducedMotion}
          label="Read-Only Safe Mode"
          description="Blocks all agent write and remote-control actions before execution."
          onChange={(next) => patchPolicy({ readOnlySafeMode: next })}
        />
        <OsSwitch
          checked={policy.redactSecrets}
          reducedMotion={settings.reducedMotion}
          label="Sensitive-File & Secret Redaction"
          description="Blocks .env / keyfiles and scrubs tokens, API keys, and passwords from tool output."
          onChange={(next) => patchPolicy({ redactSecrets: next })}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-3">
          <div>
            <div className="font-medium">Auto-Lock Idle Timeout</div>
            <div className="text-[11px] text-[var(--nos-muted)]">
              Automatically locks workspace and pauses active agent sessions when idle.
            </div>
          </div>
          <select
            value={policy.autoLockMinutes}
            onChange={(e) => patchPolicy({ autoLockMinutes: Number(e.target.value) })}
            className="nos-input w-32 py-1.5 text-xs"
            aria-label="Auto-lock timeout"
          >
            <option value={0}>Off</option>
            <option value={5}>5 min</option>
            <option value={15}>15 min</option>
            <option value={30}>30 min</option>
            <option value={60}>60 min</option>
          </select>
        </div>
      </div>

      {/* VFS Path Locks */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Allowed VFS Write Boundaries</h3>
          <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
            {policy.vfsPathLocks.length} locked path{policy.vfsPathLocks.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {policy.vfsPathLocks.map((p) => (
            <span
              key={p}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nos-border)] bg-[var(--nos-fill)] px-2.5 py-1 font-mono-tabular text-[11px]"
            >
              <span>{p}</span>
              <button
                type="button"
                onClick={() => removeLockPath(p)}
                className="text-[var(--nos-muted)] hover:text-[var(--nos-text-danger)]"
                aria-label={`Remove ${p}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
          {policy.vfsPathLocks.length === 0 && (
            <span className="text-[11px] text-[var(--nos-text-warning)]">
              No write folders allowed — all agent file writes are blocked.
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addLockPath();
            }}
            placeholder="home:/Projects"
            className="nos-input flex-1 py-1.5 font-mono-tabular text-xs"
          />
          <button type="button" onClick={addLockPath} className="nos-btn px-3 py-1.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Add Lock
          </button>
        </div>
      </div>

      {/* Per-Tool Allowlist */}
      <div className="space-y-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <h3 className="font-semibold">Per-Tool Allowlist</h3>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {MCP_TOOL_SPECS.map((tool) => {
            const allowed = policy.allowedTools[tool.name] !== false;
            return (
              <button
                key={tool.name}
                type="button"
                onClick={() => toggleTool(tool.name)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  allowed
                    ? 'border-[var(--nos-border)] bg-[var(--nos-fill)] text-[var(--nos-text)]'
                    : 'border-[var(--nos-danger)]/30 bg-[var(--nos-danger)]/10 text-[var(--nos-muted)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-mono-tabular text-[11px] font-medium">{tool.name}</div>
                  <div className="text-[10px] text-[var(--nos-muted)]">
                    {tool.safety === 'read' ? 'Read-only' : 'Write action'}
                  </div>
                </div>
                <span
                  className={`shrink-0 text-[10px] font-semibold ${
                    allowed ? 'text-[var(--nos-text-success)]' : 'text-[var(--nos-text-danger)]'
                  }`}
                >
                  {allowed ? 'Allowed' : 'Blocked'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Security Audit Timeline */}
      <div className="space-y-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Security Audit Timeline</span>
            <span className="font-mono-tabular text-[11px] font-normal text-[var(--nos-muted)]">
              · {broker.history.length} events
            </span>
          </div>
          {broker.history.length > 0 && (
            <button
              type="button"
              onClick={() => agentBroker.clearHistory()}
              className="text-[11px] text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
            >
              Clear
            </button>
          )}
        </div>

        {broker.history.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-[var(--nos-muted)]">
            No agent or lock events recorded yet. Approvals, blocked paths, redactions, and locks appear here live.
          </p>
        ) : (
          <div className="max-h-52 divide-y divide-[var(--nos-border)] overflow-y-auto pr-1">
            {broker.history.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`font-semibold uppercase ${OUTCOME_STYLE[item.outcome]}`}>
                      {item.outcome}
                    </span>
                    <span className="text-[var(--nos-text)]">{item.actor}</span>
                    {item.toolName && (
                      <code className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                        {item.toolName}
                      </code>
                    )}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-[var(--nos-muted)]">{item.detail}</div>
                </div>
                <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                  {new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
