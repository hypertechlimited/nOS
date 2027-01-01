import type {
  AgentBrokerState,
  AgentScope,
  AgentSessionRequest,
} from '../types/os';
import { eventBus } from './eventBus';
import { nativeKernel } from './kernel';

const MAX_HISTORY = 50;
const DEFAULT_TTL_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 30_000;

export function isScopeSatisfied(granted: AgentScope, required: AgentScope): boolean {
  const rank: Record<AgentScope, number> = { read: 1, write: 2, control: 3 };
  return rank[granted] >= rank[required];
}

export class AgentConsentBroker {
  private state: AgentBrokerState = {
    status: 'idle',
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

  private emit(): void {
    const detail =
      this.state.status === 'idle'
        ? 'Idle · Zero active agent sessions'
        : this.state.status === 'requesting'
          ? `Awaiting approval: ${this.state.pendingRequest?.actor || 'agent'}`
          : this.state.status === 'paused'
            ? `Paused (${this.state.activeSession?.pauseReason || 'user input'}) · ${this.state.activeSession?.actor || ''}`
            : `Active (${this.state.activeSession?.scope}) · ${this.state.activeSession?.actor || ''}`;
    nativeKernel.updateStatus('agentd', 'running', detail);
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private pushHistory(
    entry: Omit<AgentBrokerState['history'][number], 'id' | 'ts'>
  ): void {
    const item: AgentBrokerState['history'][number] = {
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
      level: entry.outcome === 'denied' || entry.outcome === 'stopped' ? 'warn' : 'info',
      action: `agent.${entry.outcome}`,
      summary: `${entry.actor} (${entry.source}/${entry.scope}): ${entry.detail}`,
      meta: { source: entry.source, scope: entry.scope, actor: entry.actor },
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

  /**
   * Returns true if an active, non-paused, non-expired session grants the required scope.
   */
  canExecute(requiredScope: AgentScope, nowMs: number = Date.now()): boolean {
    const session = this.state.activeSession;
    if (!session || this.state.status !== 'active') return false;
    if (nowMs >= session.expiresAt) {
      this.expireActiveSession();
      return false;
    }
    return isScopeSatisfied(session.scope, requiredScope);
  }

  /**
   * Requests interactive user approval for an agent or remote session.
   * Always resolves to false on timeout, denial, or concurrent pending request.
   */
  requestAccess(input: {
    actor: string;
    source: 'mcp' | 'workflow' | 'remote';
    scope: AgentScope;
    toolName?: string;
    summary: string;
    ttlSeconds?: number;
  }): Promise<boolean> {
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
      },
    };
    this.pushHistory({
      actor: req.actor,
      source: req.source,
      scope: req.scope,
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
      outcome: 'denied',
      detail: reason,
    });

    const resolve = this.pendingResolver;
    this.pendingResolver = null;
    this.emit();
    resolve?.(false);
    return true;
  }

  /**
   * Auto-yields control immediately when the human user touches pointer or keyboard.
   */
  pauseSession(reason = 'User input detected'): boolean {
    if (this.state.status !== 'active' || !this.state.activeSession) return false;
    this.state = {
      ...this.state,
      status: 'paused',
      activeSession: {
        ...this.state.activeSession,
        pauseReason: reason,
      },
    };
    this.pushHistory({
      actor: this.state.activeSession.actor,
      source: this.state.activeSession.source,
      scope: this.state.activeSession.scope,
      outcome: 'paused',
      detail: reason,
    });
    this.emit();
    return true;
  }

  resumeSession(): boolean {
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
