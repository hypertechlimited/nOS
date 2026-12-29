import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type AuditCategory = 'auth' | 'session' | 'ws' | 'vfs' | 'remote' | 'admin' | 'chat';
export type AuditLevel = 'info' | 'warn' | 'error';

export interface AuditEventRecord {
  id: string;
  ts: number;
  actorUserId: string;
  actorUsername: string;
  category: AuditCategory;
  level: AuditLevel;
  action: string;
  detail: string;
  ipHint?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.jsonl');
const AUDIT_BACKUP_FILE = path.join(DATA_DIR, 'audit.jsonl.1');
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB rotation cap
const MAX_MEMORY_ENTRIES = 250;

const recentEvents: AuditEventRecord[] = [];
const listeners = new Set<(event: AuditEventRecord) => void>();
let initialized = false;

function maskIpHint(rawIp: string | undefined): string | undefined {
  if (!rawIp) return undefined;
  const cleaned = rawIp.trim();
  if (!cleaned) return undefined;
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':');
    return `${parts.slice(0, 3).join(':')}:*`;
  }
  const octets = cleaned.split('.');
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.${octets[2]}.*`;
  }
  return cleaned.slice(0, 16);
}

export function sanitizeAuditText(raw: unknown, maxLen = 240): string {
  const str = String(raw ?? '');
  let out = '';
  for (let i = 0; i < str.length && out.length < maxLen; i++) {
    const code = str.charCodeAt(i);
    if (code >= 32 && code !== 127) out += str[i];
  }
  return out.trim();
}

export function parseAuditLine(line: string): AuditEventRecord | null {
  if (!line || !line.trim()) return null;
  try {
    const parsed = JSON.parse(line) as Partial<AuditEventRecord>;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.action !== 'string') {
      return null;
    }
    return {
      id: parsed.id,
      ts: typeof parsed.ts === 'number' ? parsed.ts : Date.now(),
      actorUserId: typeof parsed.actorUserId === 'string' ? parsed.actorUserId : 'system',
      actorUsername: typeof parsed.actorUsername === 'string' ? parsed.actorUsername : 'system',
      category: parsed.category || 'admin',
      level: parsed.level || 'info',
      action: parsed.action,
      detail: typeof parsed.detail === 'string' ? parsed.detail : '',
      ipHint: typeof parsed.ipHint === 'string' ? parsed.ipHint : undefined,
    };
  } catch {
    return null;
  }
}

function ensureLoaded() {
  if (initialized) return;
  initialized = true;
  try {
    if (!fs.existsSync(AUDIT_FILE)) return;
    const content = fs.readFileSync(AUDIT_FILE, 'utf8');
    const lines = content.split('\n').filter(Boolean);
    const tail = lines.slice(-MAX_MEMORY_ENTRIES);
    for (const line of tail) {
      const parsed = parseAuditLine(line);
      if (parsed) recentEvents.push(parsed);
    }
  } catch {
    // Ignore read errors on startup
  }
}

function rotateIfNeeded(targetFile = AUDIT_FILE, backupFile = AUDIT_BACKUP_FILE) {
  try {
    if (!fs.existsSync(targetFile)) return;
    const stat = fs.statSync(targetFile);
    if (stat.size >= MAX_FILE_BYTES) {
      fs.renameSync(targetFile, backupFile);
    }
  } catch {
    // Ignore rotation errors
  }
}

export function appendAuditEvent(input: {
  actorUserId?: string;
  actorUsername?: string;
  category: AuditCategory;
  level?: AuditLevel;
  action: string;
  detail: string;
  ip?: string;
}): AuditEventRecord {
  ensureLoaded();
  const record: AuditEventRecord = {
    id: crypto.randomUUID(),
    ts: Date.now(),
    actorUserId: sanitizeAuditText(input.actorUserId || 'system', 64),
    actorUsername: sanitizeAuditText(input.actorUsername || 'system', 48),
    category: input.category,
    level: input.level || 'info',
    action: sanitizeAuditText(input.action, 64),
    detail: sanitizeAuditText(input.detail, 280),
    ipHint: maskIpHint(input.ip),
  };

  recentEvents.push(record);
  if (recentEvents.length > MAX_MEMORY_ENTRIES) {
    recentEvents.splice(0, recentEvents.length - MAX_MEMORY_ENTRIES);
  }

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    rotateIfNeeded();
    fs.appendFileSync(AUDIT_FILE, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Keep in-memory log functional even if disk is read-only
  }

  for (const fn of listeners) {
    try {
      fn(record);
    } catch {
      // Never let a listener break audit recording
    }
  }

  return record;
}

export function getRecentAuditEvents(opts?: {
  limit?: number;
  category?: AuditCategory | 'all';
}): AuditEventRecord[] {
  ensureLoaded();
  const limit = Math.max(1, Math.min(250, opts?.limit ?? 100));
  const category = opts?.category && opts.category !== 'all' ? opts.category : null;
  const filtered = category ? recentEvents.filter((e) => e.category === category) : recentEvents;
  return filtered.slice(-limit);
}

export function subscribeAuditEvents(listener: (event: AuditEventRecord) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
