import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from './security.ts';

export interface CommChannel {
  id: string;
  name: string;
  kind: 'room' | 'dm';
  memberIds: string[];
  createdAt: number;
}

export interface CommMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  text: string;
  createdAt: number;
}

interface CommStoreData {
  channels: CommChannel[];
  messages: Record<string, CommMessage[]>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const COMM_FILE = path.join(DATA_DIR, 'comm.json');
const MAX_MESSAGES_PER_CHANNEL = 200;
const MAX_MESSAGE_LEN = 2000;

let storeCache: CommStoreData | null = null;

function createSeedStore(): CommStoreData {
  const now = Date.now();
  return {
    channels: [
      { id: 'room:general', name: 'general', kind: 'room', memberIds: [], createdAt: now },
      { id: 'room:dev', name: 'dev', kind: 'room', memberIds: [], createdAt: now },
    ],
    messages: {
      'room:general': [],
      'room:dev': [],
    },
  };
}

function loadStore(): CommStoreData {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(COMM_FILE)) {
      const raw = JSON.parse(fs.readFileSync(COMM_FILE, 'utf8')) as Partial<CommStoreData>;
      if (raw && Array.isArray(raw.channels) && raw.messages && typeof raw.messages === 'object') {
        storeCache = {
          channels: raw.channels,
          messages: raw.messages,
        };
        if (!storeCache.channels.some((c) => c.id === 'room:general')) {
          storeCache.channels.unshift({
            id: 'room:general',
            name: 'general',
            kind: 'room',
            memberIds: [],
            createdAt: Date.now(),
          });
        }
        return storeCache;
      }
    }
  } catch {
    // Fall back to fresh store if corrupted
  }
  storeCache = createSeedStore();
  saveStore(storeCache);
  return storeCache;
}

function saveStore(data: CommStoreData): void {
  storeCache = data;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    atomicWriteFile(COMM_FILE, JSON.stringify(data, null, 2));
  } catch {
    // Keep in-memory state if disk write fails
  }
}

export function createDmChannelId(userA: string, userB: string): string {
  const sorted = [userA, userB].sort();
  return `dm:${sorted[0]}:${sorted[1]}`;
}

export function sanitizeMessageText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 10 || code === 13 || code === 9 || (code >= 32 && code !== 127)) {
      out += raw[i];
    }
  }
  const trimmed = out.trim();
  if (!trimmed || trimmed.length > MAX_MESSAGE_LEN) return null;
  return trimmed;
}

export function sanitizeRoomName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (cleaned.length < 2 || cleaned.length > 28) return null;
  return cleaned;
}

export function listChannelsForUser(userId: string): CommChannel[] {
  const store = loadStore();
  return store.channels.filter((c) => c.kind === 'room' || c.memberIds.includes(userId));
}

export function getChannelById(channelId: string): CommChannel | undefined {
  const store = loadStore();
  return store.channels.find((c) => c.id === channelId);
}

export function canUserAccessChannel(userId: string, channelId: string): boolean {
  const ch = getChannelById(channelId);
  if (!ch) return false;
  return ch.kind === 'room' || ch.memberIds.includes(userId);
}

export function createRoom(rawName: string): CommChannel {
  const name = sanitizeRoomName(rawName);
  if (!name) {
    throw new Error('Room name must be 2–28 letters, numbers, dashes, or underscores.');
  }
  const id = `room:${name}`;
  const store = loadStore();
  const existing = store.channels.find((c) => c.id === id);
  if (existing) return existing;

  const channel: CommChannel = {
    id,
    name,
    kind: 'room',
    memberIds: [],
    createdAt: Date.now(),
  };
  store.channels.push(channel);
  store.messages[id] = [];
  saveStore(store);
  return channel;
}

export function ensureDmChannel(
  userA: { id: string; displayName: string },
  userB: { id: string; displayName: string }
): CommChannel {
  const id = createDmChannelId(userA.id, userB.id);
  const store = loadStore();
  const existing = store.channels.find((c) => c.id === id);
  if (existing) return existing;

  const channel: CommChannel = {
    id,
    name: `${userA.displayName} & ${userB.displayName}`,
    kind: 'dm',
    memberIds: [userA.id, userB.id].sort(),
    createdAt: Date.now(),
  };
  store.channels.push(channel);
  store.messages[id] = [];
  saveStore(store);
  return channel;
}

export function getChannelMessages(channelId: string, limit = 80): CommMessage[] {
  const store = loadStore();
  const list = store.messages[channelId] || [];
  return list.slice(-Math.max(1, Math.min(200, limit)));
}

export function appendCommMessage(input: {
  id?: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  text: string;
}): { message: CommMessage; duplicate: boolean } {
  const store = loadStore();
  const text = sanitizeMessageText(input.text);
  if (!text) {
    throw new Error('Message must be between 1 and 2,000 characters.');
  }
  if (!canUserAccessChannel(input.senderId, input.channelId)) {
    throw new Error('Access denied to that channel.');
  }

  const list = store.messages[input.channelId] || [];
  const candidateId =
    typeof input.id === 'string' && input.id.trim().length >= 8 && input.id.trim().length <= 64
      ? input.id.trim()
      : crypto.randomUUID();

  // Idempotent guard against duplicate sends on reconnect
  const existing = list.find((m) => m.id === candidateId);
  if (existing) {
    return { message: existing, duplicate: true };
  }

  const message: CommMessage = {
    id: candidateId,
    channelId: input.channelId,
    senderId: input.senderId,
    senderName: input.senderName,
    senderUsername: input.senderUsername,
    text,
    createdAt: Date.now(),
  };

  const nextList = [...list, message];
  if (nextList.length > MAX_MESSAGES_PER_CHANNEL) {
    nextList.splice(0, nextList.length - MAX_MESSAGES_PER_CHANNEL);
  }
  store.messages[input.channelId] = nextList;
  saveStore(store);
  return { message, duplicate: false };
}
