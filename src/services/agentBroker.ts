import {
  DEFAULT_AGENT_SECURITY_POLICY,
  type AgentAuditEntry,
  type AgentBrokerState,
  type AgentScope,
  type AgentSecurityPolicy,
  type AgentSessionRequest,
} from '../types/os';
import {
  isPathWithinLocks,
  isSensitiveVirtualPath,
  redactSensitivePayload,
} from '../lib/securityPolicy';
import { eventBus } from './eventBus';
import { nativeKernel } from './kernel';
import { privacyMonitor } from './privacyMonitor';

const MAX_HISTORY = 120;
const DEFAULT_TTL_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 30_000;

export function isScopeSatisfied(granted: AgentScope, required: AgentScope): boolean {
  const rank: Record<AgentScope, number> = { read: 1, write: 2, control: 3 };
  return rank[granted] >= rank[required];
}

export interface ToolAccessCheckResult {
  allowed: boolean;
  reason?: string;
}

export class AgentConsentBroker {
  private state: AgentBrokerState = {
    status: 'idle',
    sessionLocked: false,
    policy: { ...DEFAULT_AGENT_SECURITY_POLICY },
    activeSession: null,
    pendingRequest: null,
    history: [],
  };
  private listeners = new Set<() => void>();
  private pendingResolver: ((approved: boolean) => void) | null = null;
  private requestTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  private expiryTimeoutHandle: ReturnType<typeof setTimeout> | null = null;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): AgentBrokerState {
    return this.state;
  }

  setPolicy(next: Partial<AgentSecurityPolicy>): void {
    this.state = {
      ...this.state,
      policy: {
        ...this.state.policy,
        ...next,
        allowedTools: next.allowedTools ?? this.state.policy.allowedTools,
        vfsPathLocks: next.vfsPathLocks ?? this.state.policy.vfsPathLocks,
      },
    };
    this.emit();
  }

  isToolAllowed(toolName: string): boolean {
    const entry = this.state.policy.allowedTools[toolName];
    return entry !== false;
  }

  lockSession(reason = 'Locked by user'): void {
    if (this.state.activeSession && this.state.status === 'active') {
      this.pauseSession(`Session locked: ${reason}`);
    }
    if (this.state.pendingRequest) {
      this.denyRequest('Blocked because session was locked');
    }
    this.state = {
      ...this.state,
      sessionLocked: true,
    };
    this.pushHistory({
      actor: 'System',
      source: 'remote',
      scope: 'control',
      outcome: 'locked',
      detail: reason,
    });
    this.emit();
  }

  unlockSession(): void {
    if (!this.state.sessionLocked) return;
    this.state = {
      ...this.state,
      sessionLocked: false,
    };
    this.emit();
  }

  clearHistory(): void {
    this.state = {
      ...this.state,
      history: [],
    };
    this.emit();
  }

  recordRedaction(toolName: string, count: number, actor = 'MCP Tool'): void {
    if (count <= 0) return;
    this.pushHistory({
      actor,
      source: 'mcp',
      scope: 'read',
      toolName,
      outcome: 'redacted',
      detail: `Scrubbed ${count} sensitive secret pattern${count === 1 ? '' : 's'} from output`,
    });
    this.emit();
  }

  redactIfEnabled<T>(toolName: string, payload: T): T {
    if (!this.state.policy.redactSecrets) return payload;
    const { value, redactedCount } = redactSensitivePayload(payload);
    if (redactedCount > 0) {
      this.recordRedaction(toolName, redactedCount);
    }
    return value;
  }

  evaluateToolAccess(input: {
    toolName: string;
    scope: AgentScope;
    targetPath?: string;
    actor?: string;
    source?: 'mcp' | 'workflow' | 'remote';
  }): ToolAccessCheckResult {
    const actor = input.actor || 'MCP Tool';
    const source = input.source || 'mcp';

    if (this.state.sessionLocked) {
      this.pushHistory({
        actor,
        source,
        scope: input.scope,
        toolName: input.toolName,
        targetPath: input.targetPath,
        outcome: 'blocked',
        detail: `Blocked while screen is locked (${input.toolName})`,
      });
      this.emit();
      return { allowed: false, reason: 'Session is locked. Unlock nOS to allow tool calls.' };
    }

    if (!this.isToolAllowed(input.toolName)) {
      this.pushHistory({
        actor,
        source,
        scope: input.scope,
        toolName: input.toolName,
        targetPath: input.targetPath,
        outcome: 'blocked',
        detail: `Tool disabled in allowlist (${input.toolName})`,
      });
      this.emit();
      return { allowed: false, reason: `Tool "${input.toolName}" is disabled in Privacy & Security settings.` };
    }

    if (this.state.policy.readOnlySafeMode && input.scope !== 'read') {
      this.pushHistory({
        actor,
        source,
        scope: input.scope,
        toolName: input.toolName,
        targetPath: input.targetPath,
        outcome: 'blocked',
        detail: `Blocked by Read-Only Safe Mode (${input.toolName})`,
      });
      this.emit();
      return { allowed: false, reason: 'Read-Only Safe Mode is active. Disable it in Settings to allow writes.' };
    }

    if (input.targetPath) {
      if (isSensitiveVirtualPath(input.targetPath) && this.state.policy.redactSecrets) {
        this.pushHistory({
          actor,
          source,
          scope: input.scope,
          toolName: input.toolName,
          targetPath: input.targetPath,
          outcome: 'blocked',
          detail: `Protected sensitive file blocked (${input.targetPath})`,
        });
        this.emit();
        return { allowed: false, reason: `Access to sensitive file "${input.targetPath}" is blocked.` };
      }

      if (
        input.scope !== 'read' &&
        !isPathWithinLocks(input.targetPath, this.state.policy.vfsPathLocks)
      ) {
        this.pushHistory({
          actor,
          source,
          scope: input.scope,
          toolName: input.toolName,
          targetPath: input.targetPath,
          outcome: 'blocked',
          detail: `Outside VFS path lock (${input.targetPath})`,
        });
        this.emit();
        return {
          allowed: false,
          reason: `Write path "${input.targetPath}" is outside your allowed VFS path locks.`,
        };
      }
    }

    return { allowed: true };
  }

  private emit(): void {
    const modeTag = this.state.policy.readOnlySafeMode ? 'Safe Mode' : 'Write Guard';
    const detail = this.state.sessionLocked
      ? 'Locked · All agent access suspended'
      : this.state.status === 'idle'
        ? `Idle · ${modeTag} · Zero active sessions`
        : this.state.status === 'requesting'
          ? `Awaiting approval: ${this.state.pendingRequest?.actor || 'agent'}`
          : this.state.status === 'paused'
            ? `Paused (${this.state.activeSession?.pauseReason || 'user input'}) · ${this.state.activeSession?.actor || ''}`
            : `Active (${this.state.activeSession?.scope}) · ${this.state.activeSession?.actor || ''}`;
    nativeKernel.updateStatus('agentd', 'running', detail);
    const agentLive =
      !this.state.sessionLocked &&
      (this.state.status === 'active' || this.state.status === 'requesting');
    privacyMonitor.setStateActivity(
      'agent',
      agentLive,
      this.state.activeSession?.actor || this.state.pendingRequest?.actor || 'Agent',
      detail
    );
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private pushHistory(entry: Omit<AgentAuditEntry, 'id' | 'ts'>): void {
    const item: AgentAuditEntry = {
      ...entry,
      id: `ag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
    };
    this.state = {
      ...this.state,
      history: [item, ...this.state.history].slice(0, MAX_HISTORY),
    };
    eventBus.emit({
      source: 'audit',
      level:
        entry.outcome === 'denied' || entry.outcome === 'stopped' || entry.outcome === 'blocked'
          ? 'warn'
          : 'info',
      action: `agent.${entry.outcome}`,
      summary: `${entry.actor} (${entry.source}/${entry.scope}): ${entry.detail}`,
      meta: { source: entry.source, scope: entry.scope, actor: entry.actor, toolName: entry.toolName },
    });
  }

  private clearTimers(): void {
    if (this.requestTimeoutHandle) {
      clearTimeout(this.requestTimeoutHandle);
      this.requestTimeoutHandle = null;
    }
    if (this.expiryTimeoutHandle) {
      clearTimeout(this.expiryTimeoutHandle);
      this.expiryTimeoutHandle = null;
    }
  }

  canExecute(requiredScope: AgentScope, nowMs: number = Date.now()): boolean {
    if (this.state.sessionLocked) return false;
    if (this.state.policy.readOnlySafeMode && requiredScope !== 'read') return false;
    const session = this.state.activeSession;
    if (!session || this.state.status !== 'active') return false;
    if (nowMs >= session.expiresAt) {
      this.expireActiveSession();
      return false;
    }
    return isScopeSatisfied(session.scope, requiredScope);
  }

  requestAccess(input: {
    actor: string;
    source: 'mcp' | 'workflow' | 'remote';
    scope: AgentScope;
    toolName?: string;
    targetPath?: string;
    summary: string;
    ttlSeconds?: number;
  }): Promise<boolean> {
    if (input.toolName) {
      const check = this.evaluateToolAccess({
        toolName: input.toolName,
        scope: input.scope,
        targetPath: input.targetPath,
        actor: input.actor,
        source: input.source,
      });
      if (!check.allowed) {
        return Promise.resolve(false);
      }
    } else if (this.state.sessionLocked || (this.state.policy.readOnlySafeMode && input.scope !== 'read')) {
      this.pushHistory({
        actor: input.actor.trim() || 'Unknown Agent',
        source: input.source,
        scope: input.scope,
        targetPath: input.targetPath,
        outcome: 'blocked',
        detail: this.state.sessionLocked
          ? 'Blocked because session is locked'
          : 'Blocked by Read-Only Safe Mode',
      });
      this.emit();
      return Promise.resolve(false);
    }

    if (this.canExecute(input.scope)) {
      return Promise.resolve(true);
    }
    if (this.state.status === 'requesting') {
      return Promise.resolve(false);
    }

    const req: AgentSessionRequest = {
      id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor: input.actor.trim() || 'Unknown Agent',
      source: input.source,
      scope: input.scope,
      toolName: input.toolName,
      targetPath: input.targetPath,
      summary: input.summary,
      ttlSeconds: Math.max(30, Math.min(3600, input.ttlSeconds ?? DEFAULT_TTL_SECONDS)),
      requestedAt: Date.now(),
    };

    this.state = {
      ...this.state,
      status: 'requesting',
      pendingRequest: req,
    };
    this.emit();

    return new Promise<boolean>((resolve) => {
      this.pendingResolver = resolve;
      this.requestTimeoutHandle = setTimeout(() => {
        if (this.state.pendingRequest?.id === req.id) {
          this.denyRequest('Timed out awaiting user approval');
        }
      }, REQUEST_TIMEOUT_MS);
    });
  }

  approveRequest(): boolean {
    const req = this.state.pendingRequest;
    if (!req) return false;
    if (this.state.sessionLocked) {
      return this.denyRequest('Session is locked');
    }
    this.clearTimers();

    const now = Date.now();
    const expiresAt = now + req.ttlSeconds * 1000;
    this.state = {
      ...this.state,
      status: 'active',
      pendingRequest: null,
      activeSession: {
        id: `sess-${now}-${Math.random().toString(36).slice(2, 6)}`,
        actor: req.actor,
        source: req.source,
        scope: req.scope,
        grantedAt: now,
        expiresAt,
        lockedPaths: [...this.state.policy.vfsPathLocks],
      },
    };
    this.pushHistory({
      actor: req.actor,
      source: req.source,
      scope: req.scope,
      toolName: req.toolName,
      targetPath: req.targetPath,
      outcome: 'granted',
      detail: `Approved for ${req.ttlSeconds}s (${req.summary})`,
    });

    this.expiryTimeoutHandle = setTimeout(() => {
      this.expireActiveSession();
    }, req.ttlSeconds * 1000);

    const resolve = this.pendingResolver;
    this.pendingResolver = null;
    this.emit();
    resolve?.(true);
    return true;
  }

  denyRequest(reason = 'Denied by user'): boolean {
    const req = this.state.pendingRequest;
    if (!req) return false;
    this.clearTimers();

    this.state = {
      ...this.state,
      status: this.state.activeSession ? 'active' : 'idle',
      pendingRequest: null,
    };
    this.pushHistory({
      actor: req.actor,
      source: req.source,
      scope: req.scope,
      toolName: req.toolName,
      targetPath: req.targetPath,
      outcome: 'denied',
      detail: reason,
    });

    const resolve = this.pendingResolver;
    this.pendingResolver = null;
    this.emit();
    resolve?.(false);
    return true;
  }

  pauseSession(reason = 'User input detected'): boolean {
    const session = this.state.activeSession;
    if (this.state.status !== 'active' || !session) return false;
    this.state = {
      ...this.state,
      status: 'paused',
      activeSession: {
        ...session,
        pauseReason: reason,
      },
    };
    this.pushHistory({
      actor: session.actor,
      source: session.source,
      scope: session.scope,
      outcome: 'paused',
      detail: reason,
    });
    this.emit();
    return true;
  }

  resumeSession(): boolean {
    if (this.state.sessionLocked) return false;
    const session = this.state.activeSession;
    if (this.state.status !== 'paused' || !session) return false;
    if (Date.now() >= session.expiresAt) {
      this.expireActiveSession();
      return false;
    }
    this.state = {
      ...this.state,
      status: 'active',
      activeSession: {
        ...session,
        pauseReason: undefined,
      },
    };
    this.pushHistory({
      actor: session.actor,
      source: session.source,
      scope: session.scope,
      outcome: 'resumed',
      detail: 'Resumed by user',
    });
    this.emit();
    return true;
  }

  stopSession(reason = 'Stopped by user'): void {
    this.clearTimers();
    const session = this.state.activeSession;
    const req = this.state.pendingRequest;
    const resolve = this.pendingResolver;
    this.pendingResolver = null;

    this.state = {
      ...this.state,
      status: 'idle',
      activeSession: null,
      pendingRequest: null,
    };

    if (session) {
      this.pushHistory({
        actor: session.actor,
        source: session.source,
        scope: session.scope,
        outcome: 'stopped',
        detail: reason,
      });
    } else if (req) {
      this.pushHistory({
        actor: req.actor,
        source: req.source,
        scope: req.scope,
        toolName: req.toolName,
        targetPath: req.targetPath,
        outcome: 'denied',
        detail: reason,
      });
    }
    this.emit();
    resolve?.(false);
  }

  private expireActiveSession(): void {
    if (!this.state.activeSession) return;
    const session = this.state.activeSession;
    this.clearTimers();
    this.state = {
      ...this.state,
      status: 'idle',
      activeSession: null,
    };
    this.pushHistory({
      actor: session.actor,
      source: session.source,
      scope: session.scope,
      outcome: 'expired',
      detail: 'Session TTL expired',
    });
    this.emit();
  }
}

export const agentBroker = new AgentConsentBroker();
