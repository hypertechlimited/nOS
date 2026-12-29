import { isStaticMode } from '../lib/staticMode';
import { eventBus } from './eventBus';
import type {
  CommChannelItem,
  CommMessageItem,
  DirectoryUser,
  PresenceUser,
} from '../types/os';

export type WsConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'revoked'
  | 'static';

export interface RealtimeState {
  status: WsConnectionState;
  socketId: string | null;
  online: PresenceUser[];
  directory: DirectoryUser[];
  channels: CommChannelItem[];
  messages: Record<string, CommMessageItem[]>;
  typing: Record<string, { userId: string; displayName: string; until: number }>;
  lastError: string | null;
}

type FrameListener = (frame: Record<string, unknown>) => void;

const BACKOFF_MS = [1000, 2000, 4000, 8000, 10000];
const MAX_MESSAGES_CACHE = 200;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private intentionallyClosed = false;
  private stateListeners = new Set<() => void>();
  private frameListeners = new Set<FrameListener>();

  private state: RealtimeState = {
    status: 'disconnected',
    socketId: null,
    online: [],
    directory: [],
    channels: [],
    messages: {},
    typing: {},
    lastError: null,
  };

  getState(): RealtimeState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  private updateState(patch: Partial<RealtimeState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.stateListeners) {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    }
  }

  private emitFrame(frame: Record<string, unknown>): void {
    for (const fn of this.frameListeners) {
      try {
        fn(frame);
      } catch {
        // ignore
      }
    }
  }

  connect(): void {
    if (typeof window === 'undefined') return;
    if (isStaticMode()) {
      this.updateState({ status: 'static', lastError: null });
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionallyClosed = false;
    this.clearReconnectTimer();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.updateState({
      status: this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting',
      lastError: null,
    });

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempt = 0;
        eventBus.emit({
          source: 'ws',
          level: 'info',
          action: 'ws.open',
          summary: 'Realtime channel connected',
        });
      };

      socket.onmessage = (evt) => {
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleFrame(frame);
        this.emitFrame(frame);
      };

      socket.onclose = (evt) => {
        this.ws = null;
        if (evt.code === 4001) {
          this.intentionallyClosed = true;
          this.updateState({ status: 'revoked', socketId: null, lastError: evt.reason || 'Session revoked' });
          eventBus.emit({
            source: 'ws',
            level: 'warn',
            action: 'ws.revoked',
            summary: evt.reason || 'Session revoked by server',
          });
          return;
        }
        if (this.intentionallyClosed) {
          this.updateState({ status: 'disconnected', socketId: null });
          return;
        }
        const delay = BACKOFF_MS[Math.min(this.reconnectAttempt, BACKOFF_MS.length - 1)];
        this.reconnectAttempt += 1;
        this.updateState({ status: 'reconnecting', socketId: null });
        eventBus.emit({
          source: 'ws',
          level: 'warn',
          action: 'ws.close',
          summary: `Disconnected (code ${evt.code}); retrying in ${Math.round(delay / 1000)}s`,
        });
        this.reconnectTimer = window.setTimeout(() => {
          this.connect();
        }, delay);
      };

      socket.onerror = () => {
        eventBus.emit({
          source: 'ws',
          level: 'error',
          action: 'ws.error',
          summary: 'WebSocket transport error',
        });
      };
    } catch (err) {
      this.updateState({
        status: 'disconnected',
        lastError: err instanceof Error ? err.message : 'Unable to open realtime connection',
      });
    }
  }

  disconnect(): void {
    this.intentionallyClosed = true;
    this.clearReconnectTimer();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.updateState({ status: 'disconnected', socketId: null });
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  clearError(): void {
    if (this.state.lastError) this.updateState({ lastError: null });
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleFrame(frame: Record<string, unknown>): void {
    const type = String(frame.type || '');
    switch (type) {
      case 'ws:welcome': {
        this.updateState({
          status: 'connected',
          socketId: typeof frame.socketId === 'string' ? frame.socketId : null,
          online: Array.isArray(frame.online) ? (frame.online as PresenceUser[]) : [],
          directory: Array.isArray(frame.directory) ? (frame.directory as DirectoryUser[]) : [],
          channels: Array.isArray(frame.channels) ? (frame.channels as CommChannelItem[]) : [],
          lastError: null,
        });
        break;
      }

      case 'presence:update': {
        this.updateState({
          online: Array.isArray(frame.online) ? (frame.online as PresenceUser[]) : [],
        });
        break;
      }

      case 'chat:channel': {
        const ch = frame.channel as CommChannelItem | undefined;
        if (!ch || !ch.id) break;
        const exists = this.state.channels.some((c) => c.id === ch.id);
        if (!exists) {
          this.updateState({ channels: [...this.state.channels, ch] });
        }
        break;
      }

      case 'chat:history': {
        const channelId = String(frame.channelId || '');
        const msgs = Array.isArray(frame.messages) ? (frame.messages as CommMessageItem[]) : [];
        if (!channelId) break;
        this.updateState({
          messages: {
            ...this.state.messages,
            [channelId]: msgs,
          },
        });
        break;
      }

      case 'chat:message': {
        const msg = frame.message as CommMessageItem | undefined;
        if (!msg || !msg.channelId || !msg.id) break;
        const cur = this.state.messages[msg.channelId] || [];
        if (cur.some((m) => m.id === msg.id)) break; // Idempotent dedup
        const next = [...cur, msg];
        if (next.length > MAX_MESSAGES_CACHE) {
          next.splice(0, next.length - MAX_MESSAGES_CACHE);
        }
        this.updateState({
          messages: {
            ...this.state.messages,
            [msg.channelId]: next,
          },
        });
        break;
      }

      case 'chat:typing': {
        const channelId = String(frame.channelId || '');
        const userId = String(frame.userId || '');
        const displayName = String(frame.displayName || 'Someone');
        if (!channelId || !userId) break;
        this.updateState({
          typing: {
            ...this.state.typing,
            [channelId]: { userId, displayName, until: Date.now() + 2800 },
          },
        });
        break;
      }

      case 'log:event': {
        const ev = frame.event as
          | {
              ts?: number;
              source?: 'ws' | 'audit';
              level?: 'info' | 'warn' | 'error';
              action?: string;
              summary?: string;
              meta?: Record<string, unknown>;
            }
          | undefined;
        if (!ev || !ev.action) break;
        eventBus.emit({
          ts: ev.ts,
          source: ev.source === 'audit' ? 'audit' : 'ws',
          level: ev.level || 'info',
          action: ev.action,
          summary: ev.summary || ev.action,
          meta: ev.meta,
        });
        break;
      }

      case 'ws:error': {
        const message = typeof frame.error === 'string' ? frame.error : 'Realtime error';
        this.updateState({ lastError: message });
        eventBus.emit({
          source: 'ws',
          level: 'warn',
          action: 'ws.server_error',
          summary: message,
        });
        break;
      }

      case 'ws:revoked': {
        this.intentionallyClosed = true;
        this.updateState({
          status: 'revoked',
          socketId: null,
          lastError: typeof frame.reason === 'string' ? frame.reason : 'Session revoked',
        });
        break;
      }

      default:
        break;
    }
  }
}

export const realtimeClient = new RealtimeClient();
