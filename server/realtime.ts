import crypto from 'node:crypto';
import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { appendAuditEvent, subscribeAuditEvents } from './audit.ts';
import { getSessionFromRequest, loadUsers, toPublicUser, type PublicUser } from './auth.ts';
import {
  appendCommMessage,
  canUserAccessChannel,
  createRoom,
  ensureDmChannel,
  getChannelMessages,
  listChannelsForUser,
} from './comm.ts';
import { nativeHald } from './nativeBridge.ts';

interface ClientSocketMeta {
  socketId: string;
  user: PublicUser;
  sessionTokenHash: string;
  ws: WebSocket;
  isAlive: boolean;
  joinedChannels: Set<string>;
  ownedPtys: Map<number, () => void>;
  chatBucket: { count: number; resetAt: number };
  remoteInputBucket: { count: number; resetAt: number };
  remoteSnapshotBucket: { count: number; resetAt: number };
  rtcSignalBucket: { count: number; resetAt: number };
  ptyInputBucket: { count: number; resetAt: number };
}

export type RemoteControlMode = 'view' | 'control';

interface RemoteSessionRecord {
  code: string;
  hostUserId: string;
  hostUsername: string;
  hostDisplayName: string;
  hostSocketId: string;
  guestUserId?: string;
  guestUsername?: string;
  guestDisplayName?: string;
  guestSocketId?: string;
  mode: RemoteControlMode;
  status: 'waiting' | 'active';
  createdAt: number;
  expiresAt: number;
}

export interface RemoteWorkspaceWindow {
  id: string;
  appId: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  snapped: string;
  focused: boolean;
}

const WS_MAX_PAYLOAD = 64 * 1024;
const HEARTBEAT_INTERVAL_MS = 30_000;
const REMOTE_WAITING_TTL_MS = 10 * 60_000;
const REMOTE_ACTIVE_TTL_MS = 60 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const clientsBySocketId = new Map<string, ClientSocketMeta>();
const remoteSessionsByCode = new Map<string, RemoteSessionRecord>();

export function isValidWsOrigin(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser CLI fallback
  if (!hostHeader) return false;
  const expectedHost = hostHeader.split(',')[0].trim();
  if (!expectedHost) return false;
  try {
    const parsed = new URL(originHeader);
    return parsed.host === expectedHost;
  } catch {
    return false;
  }
}

export function normalizeRemoteCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== 6) return null;
  return cleaned;
}

export function generateRemoteCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function isValidRemoteInput(payload: unknown): {
  kind: 'move' | 'click' | 'focus' | 'minimize' | 'maximize' | 'close';
  x?: number;
  y?: number;
  windowId?: string;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  const kind = rec.kind;
  if (kind === 'move' || kind === 'click') {
    const x = Number(rec.x);
    const y = Number(rec.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      kind,
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
      windowId: typeof rec.windowId === 'string' ? rec.windowId.slice(0, 80) : undefined,
    };
  }
  if (kind === 'focus' || kind === 'minimize' || kind === 'maximize' || kind === 'close') {
    if (typeof rec.windowId !== 'string' || !rec.windowId.trim()) return null;
    return { kind, windowId: rec.windowId.trim().slice(0, 80) };
  }
  return null;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure on closing socket
    }
  }
}

function getPresenceList() {
  const map = new Map<string, { userId: string; username: string; displayName: string; role: string; connections: number }>();
  for (const meta of clientsBySocketId.values()) {
    const existing = map.get(meta.user.id);
    if (existing) {
      existing.connections += 1;
    } else {
      map.set(meta.user.id, {
        userId: meta.user.id,
        username: meta.user.username,
        displayName: meta.user.displayName,
        role: meta.user.role,
        connections: 1,
      });
    }
  }
  return Array.from(map.values());
}

function broadcastPresence(): void {
  const online = getPresenceList();
  for (const meta of clientsBySocketId.values()) {
    sendJson(meta.ws, { type: 'presence:update', online });
  }
}

function sendToUser(userId: string, payload: Record<string, unknown>): void {
  for (const meta of clientsBySocketId.values()) {
    if (meta.user.id === userId) {
      sendJson(meta.ws, payload);
    }
  }
}

function broadcastToChannel(channelId: string, payload: Record<string, unknown>): void {
  for (const meta of clientsBySocketId.values()) {
    if (canUserAccessChannel(meta.user.id, channelId)) {
      sendJson(meta.ws, payload);
    }
  }
}

function emitLogEvent(
  source: 'ws' | 'audit',
  level: 'info' | 'warn' | 'error',
  action: string,
  summary: string,
  meta?: Record<string, unknown>
): void {
  const frame = {
    type: 'log:event',
    event: {
      ts: Date.now(),
      source,
      level,
      action,
      summary,
      meta,
    },
  };
  for (const client of clientsBySocketId.values()) {
    if (source === 'audit' && client.user.role !== 'admin') continue;
    sendJson(client.ws, frame);
  }
}

function checkRateBucket(bucket: { count: number; resetAt: number }, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (now >= bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + windowMs;
  }
  bucket.count += 1;
  return bucket.count <= max;
}

function endRemoteSession(code: string, reason: string, actorUsername?: string): void {
  const session = remoteSessionsByCode.get(code);
  if (!session) return;
  remoteSessionsByCode.delete(code);

  const host = clientsBySocketId.get(session.hostSocketId);
  const guest = session.guestSocketId ? clientsBySocketId.get(session.guestSocketId) : undefined;
  if (host) sendJson(host.ws, { type: 'remote:ended', code, reason });
  if (guest) sendJson(guest.ws, { type: 'remote:ended', code, reason });

  appendAuditEvent({
    actorUsername: actorUsername || session.hostUsername,
    category: 'remote',
    action: 'remote.ended',
    detail: `Session ${code} ended: ${reason}`,
  });
}

function cleanupSocketRemoteSessions(socketId: string): void {
  for (const [code, session] of remoteSessionsByCode.entries()) {
    if (session.hostSocketId === socketId) {
      endRemoteSession(code, 'Host disconnected');
    } else if (session.guestSocketId === socketId) {
      session.guestSocketId = undefined;
      session.guestUserId = undefined;
      session.guestUsername = undefined;
      session.guestDisplayName = undefined;
      session.status = 'waiting';
      session.mode = 'view';
      const host = clientsBySocketId.get(session.hostSocketId);
      if (host) {
        sendJson(host.ws, { type: 'remote:guest-left', code });
      }
      appendAuditEvent({
        category: 'remote',
        action: 'remote.guest_left',
        detail: `Guest disconnected from session ${code}`,
      });
    }
  }
}

export function disconnectSessionsByTokenHashes(tokenHashes: string[], reason = 'Session revoked'): void {
  if (!tokenHashes.length) return;
  const targetSet = new Set(tokenHashes);
  for (const meta of Array.from(clientsBySocketId.values())) {
    if (targetSet.has(meta.sessionTokenHash)) {
      sendJson(meta.ws, { type: 'ws:revoked', reason });
      try {
        meta.ws.close(4001, reason);
      } catch {
        // ignore
      }
    }
  }
}

export function getActiveWsCount(): number {
  return clientsBySocketId.size;
}

export function attachRealtimeHub(server: http.Server): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });

  // Stream newly persisted audit events to connected admins
  subscribeAuditEvents((record) => {
    emitLogEvent('audit', record.level, record.action, `${record.actorUsername}: ${record.detail}`, {
      category: record.category,
      ipHint: record.ipHint,
    });
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        // Leave non-/ws upgrades untouched (e.g. dev middleware)
        return;
      }

      const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
      const originHeader = req.headers.origin as string | undefined;
      if (!isValidWsOrigin(originHeader, hostHeader)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const fakeExpressReq = { headers: req.headers } as unknown as Parameters<typeof getSessionFromRequest>[0];
      const session = getSessionFromRequest(fakeExpressReq);
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, session);
      });
    } catch {
      socket.destroy();
    }
  });

  // Periodic dead-socket sweep & remote session expiry
  setInterval(() => {
    const now = Date.now();
    for (const meta of clientsBySocketId.values()) {
      if (!meta.isAlive) {
        meta.ws.terminate();
        continue;
      }
      meta.isAlive = false;
      try {
        meta.ws.ping();
      } catch {
        // ignore
      }
    }
    for (const [code, session] of remoteSessionsByCode.entries()) {
      if (session.expiresAt <= now) {
        endRemoteSession(code, 'Session expired');
      }
    }
  }, HEARTBEAT_INTERVAL_MS).unref();

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage, session: { user: PublicUser; tokenHash: string }) => {
    const socketId = crypto.randomUUID();
    const meta: ClientSocketMeta = {
      socketId,
      user: session.user,
      sessionTokenHash: session.tokenHash,
      ws,
      isAlive: true,
      joinedChannels: new Set(),
      ownedPtys: new Map(),
      chatBucket: { count: 0, resetAt: 0 },
      remoteInputBucket: { count: 0, resetAt: 0 },
      remoteSnapshotBucket: { count: 0, resetAt: 0 },
      rtcSignalBucket: { count: 0, resetAt: 0 },
      ptyInputBucket: { count: 0, resetAt: 0 },
    };

    clientsBySocketId.set(socketId, meta);
    const ip = req.socket.remoteAddress;

    appendAuditEvent({
      actorUserId: meta.user.id,
      actorUsername: meta.user.username,
      category: 'ws',
      action: 'ws.connected',
      detail: `WebSocket connected (${clientsBySocketId.size} active)`,
      ip,
    });

    const userChannels = listChannelsForUser(meta.user.id);
    const directory = loadUsers().map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
    }));

    sendJson(ws, {
      type: 'ws:welcome',
      socketId,
      user: meta.user,
      online: getPresenceList(),
      channels: userChannels,
      directory,
    });
    broadcastPresence();
    emitLogEvent('ws', 'info', 'ws.connect', `@${meta.user.username} connected`);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'ws:error', error: 'Invalid JSON frame.' });
        return;
      }
      const type = String(msg.type || '');

      switch (type) {
        case 'ping':
          sendJson(ws, { type: 'pong', ts: Date.now() });
          break;

        // ── Chat / Rooms / DMs ────────────────────────────────────────────
        case 'chat:history': {
          const channelId = String(msg.channelId || '');
          if (!canUserAccessChannel(meta.user.id, channelId)) {
            sendJson(ws, { type: 'ws:error', error: 'Access denied to channel.' });
            return;
          }
          meta.joinedChannels.add(channelId);
          sendJson(ws, {
            type: 'chat:history',
            channelId,
            messages: getChannelMessages(channelId, 80),
          });
          break;
        }

        case 'chat:send': {
          if (!checkRateBucket(meta.chatBucket, 12, 5000)) {
            sendJson(ws, { type: 'ws:error', error: 'Sending too fast. Please wait a second.' });
            return;
          }
          try {
            const { message, duplicate } = appendCommMessage({
              id: typeof msg.id === 'string' ? msg.id : undefined,
              channelId: String(msg.channelId || ''),
              senderId: meta.user.id,
              senderName: meta.user.displayName,
              senderUsername: meta.user.username,
              text: String(msg.text || ''),
            });
            if (!duplicate) {
              broadcastToChannel(message.channelId, { type: 'chat:message', message });
              emitLogEvent('ws', 'info', 'chat.message', `@${meta.user.username} → ${message.channelId}`);
            } else {
              sendJson(ws, { type: 'chat:ack', id: message.id, channelId: message.channelId });
            }
          } catch (err) {
            sendJson(ws, { type: 'ws:error', error: err instanceof Error ? err.message : 'Send failed.' });
          }
          break;
        }

        case 'chat:typing': {
          const channelId = String(msg.channelId || '');
          if (!canUserAccessChannel(meta.user.id, channelId)) return;
          broadcastToChannel(channelId, {
            type: 'chat:typing',
            channelId,
            userId: meta.user.id,
            displayName: meta.user.displayName,
          });
          break;
        }

        case 'chat:create-room': {
          try {
            const channel = createRoom(String(msg.name || ''));
            for (const c of clientsBySocketId.values()) {
              sendJson(c.ws, { type: 'chat:channel', channel });
            }
            appendAuditEvent({
              actorUserId: meta.user.id,
              actorUsername: meta.user.username,
              category: 'chat',
              action: 'chat.room_created',
              detail: `Created room #${channel.name}`,
              ip,
            });
          } catch (err) {
            sendJson(ws, { type: 'ws:error', error: err instanceof Error ? err.message : 'Could not create room.' });
          }
          break;
        }

        case 'chat:open-dm': {
          const targetUserId = String(msg.targetUserId || '');
          const target = loadUsers().find((u) => u.id === targetUserId);
          if (!target || target.id === meta.user.id) {
            sendJson(ws, { type: 'ws:error', error: 'Invalid DM recipient.' });
            return;
          }
          const channel = ensureDmChannel(meta.user, toPublicUser(target));
          sendJson(ws, { type: 'chat:channel', channel });
          sendToUser(target.id, { type: 'chat:channel', channel });
          sendJson(ws, {
            type: 'chat:history',
            channelId: channel.id,
            messages: getChannelMessages(channel.id, 80),
          });
          break;
        }

        // ── WebRTC Audio/Video Signaling Relay ────────────────────────────
        case 'rtc:offer':
        case 'rtc:answer':
        case 'rtc:ice':
        case 'rtc:reject':
        case 'rtc:hangup': {
          if (!checkRateBucket(meta.rtcSignalBucket, 40, 5000)) return;
          const targetUserId = String(msg.targetUserId || '');
          if (!targetUserId || targetUserId === meta.user.id) return;
          sendToUser(targetUserId, {
            type,
            fromUserId: meta.user.id,
            fromDisplayName: meta.user.displayName,
            fromUsername: meta.user.username,
            callId: typeof msg.callId === 'string' ? msg.callId.slice(0, 64) : undefined,
            callKind: msg.callKind === 'video' ? 'video' : 'audio',
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
          if (type === 'rtc:offer' || type === 'rtc:hangup') {
            emitLogEvent('ws', 'info', type, `@${meta.user.username} signaling (${msg.callKind === 'video' ? 'video' : 'audio'})`);
          }
          break;
        }

        // ── Remote Access Desktop (Consent-Gated Workspace Mirroring) ─────
        case 'remote:host-start': {
          // End any prior session hosted by this socket
          for (const [code, s] of remoteSessionsByCode.entries()) {
            if (s.hostSocketId === socketId) {
              endRemoteSession(code, 'Replaced by new hosting session', meta.user.username);
            }
          }
          let code = generateRemoteCode();
          while (remoteSessionsByCode.has(code)) code = generateRemoteCode();
          const now = Date.now();
          const record: RemoteSessionRecord = {
            code,
            hostUserId: meta.user.id,
            hostUsername: meta.user.username,
            hostDisplayName: meta.user.displayName,
            hostSocketId: socketId,
            mode: 'view',
            status: 'waiting',
            createdAt: now,
            expiresAt: now + REMOTE_WAITING_TTL_MS,
          };
          remoteSessionsByCode.set(code, record);
          sendJson(ws, { type: 'remote:host-ready', code, expiresAt: record.expiresAt, mode: 'view' });
          appendAuditEvent({
            actorUserId: meta.user.id,
            actorUsername: meta.user.username,
            category: 'remote',
            action: 'remote.host_started',
            detail: `Created invite code ${code}`,
            ip,
          });
          break;
        }

        case 'remote:request': {
          const code = normalizeRemoteCode(msg.code);
          if (!code) {
            sendJson(ws, { type: 'remote:error', error: 'Enter a valid 6-character invite code.' });
            return;
          }
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec || sessionRec.expiresAt <= Date.now()) {
            sendJson(ws, { type: 'remote:error', error: 'Invite code not found or expired.' });
            return;
          }
          if (sessionRec.hostSocketId === socketId) {
            sendJson(ws, { type: 'remote:error', error: 'Cannot join your own hosting tab.' });
            return;
          }
          const host = clientsBySocketId.get(sessionRec.hostSocketId);
          if (!host) {
            remoteSessionsByCode.delete(code);
            sendJson(ws, { type: 'remote:error', error: 'Host is no longer online.' });
            return;
          }
          const requestedMode: RemoteControlMode = msg.mode === 'control' ? 'control' : 'view';
          sendJson(host.ws, {
            type: 'remote:incoming-request',
            code,
            guestSocketId: socketId,
            guestUserId: meta.user.id,
            guestUsername: meta.user.username,
            guestDisplayName: meta.user.displayName,
            requestedMode,
          });
          sendJson(ws, { type: 'remote:awaiting-approval', code, hostDisplayName: sessionRec.hostDisplayName });
          emitLogEvent('ws', 'info', 'remote.request', `@${meta.user.username} requested access to ${code}`);
          break;
        }

        case 'remote:approve': {
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec || sessionRec.hostSocketId !== socketId) return;
          const guestSocketId = String(msg.guestSocketId || '');
          const guest = clientsBySocketId.get(guestSocketId);
          if (!guest) {
            sendJson(ws, { type: 'remote:error', error: 'Guest disconnected before approval.' });
            return;
          }
          const grantedMode: RemoteControlMode = msg.mode === 'control' ? 'control' : 'view';
          sessionRec.guestSocketId = guest.socketId;
          sessionRec.guestUserId = guest.user.id;
          sessionRec.guestUsername = guest.user.username;
          sessionRec.guestDisplayName = guest.user.displayName;
          sessionRec.mode = grantedMode;
          sessionRec.status = 'active';
          sessionRec.expiresAt = Date.now() + REMOTE_ACTIVE_TTL_MS;

          sendJson(ws, {
            type: 'remote:active',
            role: 'host',
            code,
            mode: grantedMode,
            peerDisplayName: guest.user.displayName,
            peerUsername: guest.user.username,
          });
          sendJson(guest.ws, {
            type: 'remote:active',
            role: 'guest',
            code,
            mode: grantedMode,
            peerDisplayName: meta.user.displayName,
            peerUsername: meta.user.username,
          });
          appendAuditEvent({
            actorUserId: meta.user.id,
            actorUsername: meta.user.username,
            category: 'remote',
            action: 'remote.approved',
            detail: `Approved @${guest.user.username} (${grantedMode}) on ${code}`,
            ip,
          });
          break;
        }

        case 'remote:deny': {
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec || sessionRec.hostSocketId !== socketId) return;
          const guest = clientsBySocketId.get(String(msg.guestSocketId || ''));
          if (guest) {
            sendJson(guest.ws, { type: 'remote:denied', code, reason: 'Host declined access request.' });
          }
          appendAuditEvent({
            actorUserId: meta.user.id,
            actorUsername: meta.user.username,
            category: 'remote',
            action: 'remote.denied',
            detail: `Declined access request on ${code}`,
            ip,
          });
          break;
        }

        case 'remote:set-mode': {
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec || sessionRec.hostSocketId !== socketId || sessionRec.status !== 'active') return;
          const nextMode: RemoteControlMode = msg.mode === 'control' ? 'control' : 'view';
          sessionRec.mode = nextMode;
          sendJson(ws, { type: 'remote:mode-changed', code, mode: nextMode });
          if (sessionRec.guestSocketId) {
            const guest = clientsBySocketId.get(sessionRec.guestSocketId);
            if (guest) sendJson(guest.ws, { type: 'remote:mode-changed', code, mode: nextMode });
          }
          appendAuditEvent({
            actorUserId: meta.user.id,
            actorUsername: meta.user.username,
            category: 'remote',
            action: 'remote.mode_changed',
            detail: `Changed ${code} permission to ${nextMode}`,
            ip,
          });
          break;
        }

        case 'remote:snapshot': {
          if (!checkRateBucket(meta.remoteSnapshotBucket, 15, 1000)) return;
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec || sessionRec.hostSocketId !== socketId || sessionRec.status !== 'active') return;
          if (!sessionRec.guestSocketId) return;
          const guest = clientsBySocketId.get(sessionRec.guestSocketId);
          if (!guest) return;
          sendJson(guest.ws, {
            type: 'remote:snapshot',
            code,
            workspaceWidth: Number(msg.workspaceWidth) || 1280,
            workspaceHeight: Number(msg.workspaceHeight) || 720,
            windows: Array.isArray(msg.windows) ? msg.windows.slice(0, 24) : [],
            theme: typeof msg.theme === 'string' ? msg.theme : 'liquid',
            ts: Date.now(),
          });
          break;
        }

        case 'remote:input': {
          if (!checkRateBucket(meta.remoteInputBucket, 32, 1000)) return;
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (
            !sessionRec ||
            sessionRec.status !== 'active' ||
            sessionRec.guestSocketId !== socketId ||
            sessionRec.mode !== 'control'
          ) {
            return;
          }
          const validated = isValidRemoteInput(msg.input);
          if (!validated) return;
          const host = clientsBySocketId.get(sessionRec.hostSocketId);
          if (!host) return;
          sendJson(host.ws, {
            type: 'remote:input',
            code,
            fromDisplayName: meta.user.displayName,
            input: validated,
          });
          break;
        }

        case 'remote:stop': {
          const code = normalizeRemoteCode(msg.code);
          if (!code) return;
          const sessionRec = remoteSessionsByCode.get(code);
          if (!sessionRec) return;
          if (sessionRec.hostSocketId !== socketId && sessionRec.guestSocketId !== socketId) return;
          endRemoteSession(code, `Ended by @${meta.user.username}`, meta.user.username);
          break;
        }

        // ── Native C11 POSIX PTY Multiplexing (Admin-only) ────────────────
        case 'pty:spawn': {
          if (meta.user.role !== 'admin') {
            sendJson(ws, {
              type: 'pty:error',
              error: 'Administrator privileges are required for native host PTY shells.',
            });
            return;
          }
          if (meta.ownedPtys.size >= 4) {
            sendJson(ws, { type: 'pty:error', error: 'Maximum concurrent native PTY shells (4) reached.' });
            return;
          }
          const cols = Math.max(20, Math.min(320, Number(msg.cols) || 80));
          const rows = Math.max(6, Math.min(120, Number(msg.rows) || 24));
          const cwd = typeof msg.cwd === 'string' ? msg.cwd : undefined;
          void nativeHald
            .ptySpawn(cols, rows, cwd)
            .then(({ ptyId, pid }) => {
              const unsub = nativeHald.onPtyEvent(ptyId, (ev) => {
                if (ev.kind === 'output') {
                  sendJson(ws, {
                    type: 'pty:output',
                    ptyId,
                    data: ev.dataBase64,
                    text: ev.text,
                  });
                } else {
                  const clean = meta.ownedPtys.get(ptyId);
                  meta.ownedPtys.delete(ptyId);
                  if (clean) clean();
                  sendJson(ws, { type: 'pty:exit', ptyId });
                }
              });
              meta.ownedPtys.set(ptyId, unsub);
              sendJson(ws, { type: 'pty:spawned', ptyId, pid, cols, rows });
              appendAuditEvent({
                actorUserId: meta.user.id,
                actorUsername: meta.user.username,
                category: 'admin',
                action: 'pty.spawned',
                detail: `Started native PTY #${ptyId} (pid=${pid}, ${cols}x${rows})`,
                ip,
              });
            })
            .catch((err) => {
              sendJson(ws, {
                type: 'pty:error',
                error: err instanceof Error ? err.message : 'Unable to start native PTY.',
              });
            });
          break;
        }

        case 'pty:input': {
          if (meta.user.role !== 'admin') return;
          if (!checkRateBucket(meta.ptyInputBucket, 120, 1000)) return;
          const ptyId = Math.trunc(Number(msg.ptyId));
          if (!meta.ownedPtys.has(ptyId)) return;
          const isBase64 = Boolean(msg.isBase64);
          const payload = typeof msg.data === 'string' ? msg.data : '';
          if (!payload || payload.length > 16384) return;
          void nativeHald.ptyInput(ptyId, payload, isBase64).catch(() => {});
          break;
        }

        case 'pty:resize': {
          if (meta.user.role !== 'admin') return;
          const ptyId = Math.trunc(Number(msg.ptyId));
          if (!meta.ownedPtys.has(ptyId)) return;
          const cols = Math.max(20, Math.min(320, Number(msg.cols) || 80));
          const rows = Math.max(6, Math.min(120, Number(msg.rows) || 24));
          void nativeHald.ptyResize(ptyId, cols, rows).catch(() => {});
          break;
        }

        case 'pty:close': {
          const ptyId = Math.trunc(Number(msg.ptyId));
          const unsub = meta.ownedPtys.get(ptyId);
          if (unsub) {
            meta.ownedPtys.delete(ptyId);
            unsub();
            void nativeHald.ptyClose(ptyId);
          }
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      for (const [ptyId, unsub] of meta.ownedPtys.entries()) {
        unsub();
        void nativeHald.ptyClose(ptyId);
      }
      meta.ownedPtys.clear();
      clientsBySocketId.delete(socketId);
      cleanupSocketRemoteSessions(socketId);
      broadcastPresence();
      emitLogEvent('ws', 'info', 'ws.disconnect', `@${meta.user.username} disconnected`);
    });
  });
}
