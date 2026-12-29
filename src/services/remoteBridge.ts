import { realtimeClient } from './realtimeClient';
import type { RemoteWindowSnapshot } from '../types/os';

export type RemoteMode = 'view' | 'control';

export interface RemoteIncomingRequest {
  code: string;
  guestSocketId: string;
  guestUserId: string;
  guestUsername: string;
  guestDisplayName: string;
  requestedMode: RemoteMode;
}

export interface RemoteMirrorSnapshot {
  workspaceWidth: number;
  workspaceHeight: number;
  windows: RemoteWindowSnapshot[];
  theme: string;
  ts: number;
}

export interface RemotePointerOverlay {
  x: number;
  y: number;
  label: string;
  ts: number;
  clicking?: boolean;
}

export interface RemoteBridgeState {
  role: 'idle' | 'host' | 'guest';
  status: 'idle' | 'waiting' | 'requesting' | 'active';
  code: string | null;
  expiresAt: number | null;
  mode: RemoteMode;
  peerDisplayName: string | null;
  peerUsername: string | null;
  pendingRequest: RemoteIncomingRequest | null;
  mirror: RemoteMirrorSnapshot | null;
  pointer: RemotePointerOverlay | null;
  error: string | null;
}

type RemoteInputHandler = (input: {
  kind: 'move' | 'click' | 'focus' | 'minimize' | 'maximize' | 'close';
  x?: number;
  y?: number;
  windowId?: string;
}, fromDisplayName: string) => void;

const INITIAL_STATE: RemoteBridgeState = {
  role: 'idle',
  status: 'idle',
  code: null,
  expiresAt: null,
  mode: 'view',
  peerDisplayName: null,
  peerUsername: null,
  pendingRequest: null,
  mirror: null,
  pointer: null,
  error: null,
};

class RemoteAccessBridge {
  private state: RemoteBridgeState = { ...INITIAL_STATE };
  private listeners = new Set<() => void>();
  private inputHandler: RemoteInputHandler | null = null;
  private initialized = false;

  ensureListening(): void {
    if (this.initialized) return;
    this.initialized = true;
    realtimeClient.onFrame((frame) => this.handleFrame(frame));
  }

  getState(): RemoteBridgeState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setInputHandler(handler: RemoteInputHandler | null): void {
    this.inputHandler = handler;
  }

  private setState(patch: Partial<RemoteBridgeState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
  }

  private handleFrame(frame: Record<string, unknown>): void {
    const type = String(frame.type || '');
    switch (type) {
      case 'remote:host-ready':
        this.setState({
          role: 'host',
          status: 'waiting',
          code: String(frame.code || ''),
          expiresAt: typeof frame.expiresAt === 'number' ? frame.expiresAt : null,
          mode: 'view',
          peerDisplayName: null,
          peerUsername: null,
          pendingRequest: null,
          error: null,
        });
        break;

      case 'remote:incoming-request':
        this.setState({
          pendingRequest: {
            code: String(frame.code || ''),
            guestSocketId: String(frame.guestSocketId || ''),
            guestUserId: String(frame.guestUserId || ''),
            guestUsername: String(frame.guestUsername || ''),
            guestDisplayName: String(frame.guestDisplayName || 'Guest'),
            requestedMode: frame.requestedMode === 'control' ? 'control' : 'view',
          },
          error: null,
        });
        break;

      case 'remote:awaiting-approval':
        this.setState({
          role: 'guest',
          status: 'requesting',
          code: String(frame.code || ''),
          peerDisplayName: String(frame.hostDisplayName || 'Host'),
          error: null,
        });
        break;

      case 'remote:active':
        this.setState({
          role: frame.role === 'host' ? 'host' : 'guest',
          status: 'active',
          code: String(frame.code || this.state.code || ''),
          mode: frame.mode === 'control' ? 'control' : 'view',
          peerDisplayName: String(frame.peerDisplayName || ''),
          peerUsername: String(frame.peerUsername || ''),
          pendingRequest: null,
          error: null,
        });
        break;

      case 'remote:mode-changed':
        this.setState({
          mode: frame.mode === 'control' ? 'control' : 'view',
        });
        break;

      case 'remote:snapshot':
        this.setState({
          mirror: {
            workspaceWidth: Number(frame.workspaceWidth) || 1280,
            workspaceHeight: Number(frame.workspaceHeight) || 720,
            windows: Array.isArray(frame.windows) ? (frame.windows as RemoteWindowSnapshot[]) : [],
            theme: typeof frame.theme === 'string' ? frame.theme : 'liquid',
            ts: typeof frame.ts === 'number' ? frame.ts : Date.now(),
          },
        });
        break;

      case 'remote:input': {
        const input = frame.input as Parameters<RemoteInputHandler>[0] | undefined;
        const fromDisplayName = String(frame.fromDisplayName || 'Remote guest');
        if (!input) break;
        if (input.kind === 'move' || input.kind === 'click') {
          if (typeof input.x === 'number' && typeof input.y === 'number') {
            this.setState({
              pointer: {
                x: input.x,
                y: input.y,
                label: fromDisplayName,
                ts: Date.now(),
                clicking: input.kind === 'click',
              },
            });
          }
        }
        this.inputHandler?.(input, fromDisplayName);
        break;
      }

      case 'remote:guest-left':
        this.setState({
          status: 'waiting',
          mode: 'view',
          peerDisplayName: null,
          peerUsername: null,
          pointer: null,
        });
        break;

      case 'remote:denied':
        this.setState({
          ...INITIAL_STATE,
          error: typeof frame.reason === 'string' ? frame.reason : 'Access request declined.',
        });
        break;

      case 'remote:ended':
        this.setState({
          ...INITIAL_STATE,
          error: typeof frame.reason === 'string' ? frame.reason : null,
        });
        break;

      case 'remote:error':
        this.setState({
          error: typeof frame.error === 'string' ? frame.error : 'Remote access error.',
          status: this.state.status === 'requesting' ? 'idle' : this.state.status,
          role: this.state.status === 'requesting' ? 'idle' : this.state.role,
        });
        break;

      default:
        break;
    }
  }

  startHost(): boolean {
    this.ensureListening();
    return realtimeClient.send({ type: 'remote:host-start' });
  }

  requestJoin(code: string, mode: RemoteMode): boolean {
    this.ensureListening();
    return realtimeClient.send({ type: 'remote:request', code, mode });
  }

  approveRequest(code: string, guestSocketId: string, mode: RemoteMode): boolean {
    return realtimeClient.send({ type: 'remote:approve', code, guestSocketId, mode });
  }

  denyRequest(code: string, guestSocketId: string): boolean {
    this.setState({ pendingRequest: null });
    return realtimeClient.send({ type: 'remote:deny', code, guestSocketId });
  }

  setMode(mode: RemoteMode): boolean {
    if (!this.state.code) return false;
    return realtimeClient.send({ type: 'remote:set-mode', code: this.state.code, mode });
  }

  publishSnapshot(snapshot: {
    workspaceWidth: number;
    workspaceHeight: number;
    windows: RemoteWindowSnapshot[];
    theme: string;
  }): void {
    if (this.state.role !== 'host' || this.state.status !== 'active' || !this.state.code) return;
    realtimeClient.send({
      type: 'remote:snapshot',
      code: this.state.code,
      ...snapshot,
    });
  }

  sendInput(input: {
    kind: 'move' | 'click' | 'focus' | 'minimize' | 'maximize' | 'close';
    x?: number;
    y?: number;
    windowId?: string;
  }): void {
    if (this.state.role !== 'guest' || this.state.status !== 'active' || this.state.mode !== 'control' || !this.state.code) {
      return;
    }
    realtimeClient.send({
      type: 'remote:input',
      code: this.state.code,
      input,
    });
  }

  stop(): void {
    if (this.state.code) {
      realtimeClient.send({ type: 'remote:stop', code: this.state.code });
    }
    this.setState({ ...INITIAL_STATE });
  }

  clearError(): void {
    if (this.state.error) this.setState({ error: null });
  }
}

export const remoteBridge = new RemoteAccessBridge();
