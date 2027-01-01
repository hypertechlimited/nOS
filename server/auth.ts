import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import {
  atomicWriteFile,
  clearSessionCookie,
  hashToken,
  isValidUsername,
  parseCookies,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from './security.ts';

export type UserRole = 'admin' | 'user';

export interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string | null;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  userAgent: string;
}

interface AuthConfig {
  allowRegistration: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
  sessionTokenHash?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
const BCRYPT_ROUNDS = 12;

let usersCache: StoredUser[] | null = null;
let sessionsCache: StoredSession[] | null = null;
let configCache: AuthConfig | null = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function loadUsers(): StoredUser[] {
  if (usersCache) return usersCache;
  ensureDataDir();
  usersCache = readJson<StoredUser[]>(USERS_FILE, []);
  return usersCache;
}

export function saveUsers(users: StoredUser[]): void {
  usersCache = users;
  atomicWriteFile(USERS_FILE, JSON.stringify(users, null, 2));
}

function loadSessions(): StoredSession[] {
  const now = Date.now();
  if (!sessionsCache) {
    ensureDataDir();
    sessionsCache = readJson<StoredSession[]>(SESSIONS_FILE, []);
  }
  const active = sessionsCache.filter((s) => s.expiresAt > now);
  if (active.length !== sessionsCache.length) {
    sessionsCache = active;
    atomicWriteFile(SESSIONS_FILE, JSON.stringify(active, null, 2));
  }
  return sessionsCache;
}

function saveSessions(sessions: StoredSession[]): void {
  const now = Date.now();
  const active = sessions.filter((s) => s.expiresAt > now);
  sessionsCache = active;
  atomicWriteFile(SESSIONS_FILE, JSON.stringify(active, null, 2));
}

// Periodically prune expired sessions from cache and disk
setInterval(() => {
  if (sessionsCache) {
    const now = Date.now();
    const active = sessionsCache.filter((s) => s.expiresAt > now);
    if (active.length !== sessionsCache.length) {
      saveSessions(active);
    }
  }
}, 5 * 60_000).unref();

export function loadAuthConfig(): AuthConfig {
  if (configCache) return configCache;
  ensureDataDir();
  configCache = readJson<AuthConfig>(CONFIG_FILE, { allowRegistration: false });
  return configCache;
}

export function saveAuthConfig(cfg: AuthConfig): void {
  configCache = cfg;
  atomicWriteFile(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
  return bcrypt.hash(password, salt);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

const DUMMY_PASSWORD_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO9k9t1H3q3z2qX8o8dH9hO9j0j1k2l3m';
let setupInProgress = false;
const pendingUsernames = new Set<string>();

export function isSetupInProgress(): boolean {
  return setupInProgress;
}

export function setSetupInProgress(active: boolean): void {
  setupInProgress = active;
}

export function getDummyPasswordHash(): string {
  return DUMMY_PASSWORD_HASH;
}

export async function createUserRecord(params: {
  username: string;
  password: string;
  displayName?: string;
  role: UserRole;
}): Promise<PublicUser> {
  const username = params.username.trim().toLowerCase();
  if (!isValidUsername(username)) {
    throw new Error('Username must be 3–30 chars (lowercase letters, numbers, _ or -).');
  }
  const pwErr = validatePasswordStrength(params.password);
  if (pwErr) throw new Error(pwErr);

  if (pendingUsernames.has(username)) {
    throw new Error('That username is already being registered.');
  }
  pendingUsernames.add(username);
  try {
    const users = loadUsers().slice();
    if (users.some((u) => u.username === username)) {
      throw new Error('That username is already registered.');
    }

    const passwordHash = await hashPassword(params.password);
    // Re-check after async hash to prevent concurrent duplicate registration
    const latestUsers = loadUsers().slice();
    if (latestUsers.some((u) => u.username === username)) {
      throw new Error('That username is already registered.');
    }

    const now = new Date().toISOString();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: (params.displayName || username).trim().slice(0, 48) || username,
      role: params.role,
      passwordHash,
      createdAt: now,
      lastLoginAt: null,
    };

    latestUsers.push(user);
    saveUsers(latestUsers);
    return toPublicUser(user);
  } finally {
    pendingUsernames.delete(username);
  }
}

export function issueSession(req: Request, res: Response, userId: string, replaceTokenHash?: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const sessions = loadSessions().filter((s) => !replaceTokenHash || s.tokenHash !== replaceTokenHash);
  sessions.push({
    tokenHash,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    userAgent: (req.get('user-agent') || '').slice(0, 120),
  });
  saveSessions(sessions);
  setSessionCookie(req, res, token, SESSION_TTL_SECONDS);
  return tokenHash;
}

export function revokeSession(tokenHash: string | undefined, req: Request, res: Response): void {
  if (tokenHash) {
    const sessions = loadSessions().filter((s) => s.tokenHash !== tokenHash);
    saveSessions(sessions);
  }
  clearSessionCookie(req, res);
}

export function revokeAllUserSessions(userId: string, exceptTokenHash?: string): void {
  const sessions = loadSessions().filter(
    (s) => s.userId !== userId || (exceptTokenHash && s.tokenHash === exceptTokenHash)
  );
  saveSessions(sessions);
}

export function getSessionFromRequest(req: Request): { user: PublicUser; tokenHash: string } | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const sessions = loadSessions();
  const match = sessions.find((s) => s.tokenHash === tokenHash);
  if (!match) return null;

  const users = loadUsers();
  const user = users.find((u) => u.id === match.userId);
  if (!user) return null;

  return { user: toPublicUser(user), tokenHash };
}

export function attachSession(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const session = getSessionFromRequest(req);
  if (session) {
    req.user = session.user;
    req.sessionTokenHash = session.tokenHash;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function getUserSessionCount(userId: string): number {
  return loadSessions().filter((s) => s.userId === userId).length;
}

export interface PublicSessionInfo {
  id: string;
  createdAt: number;
  expiresAt: number;
  userAgent: string;
  isCurrent: boolean;
}

export function listUserSessions(userId: string, currentTokenHash?: string): PublicSessionInfo[] {
  return loadSessions()
    .filter((s) => s.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      id: s.tokenHash.slice(0, 12),
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      userAgent: s.userAgent || 'Browser session',
      isCurrent: Boolean(currentTokenHash && s.tokenHash === currentTokenHash),
    }));
}

export function revokeSessionById(userId: string, sessionId: string): string | null {
  const sessions = loadSessions();
  const target = sessions.find((s) => s.userId === userId && s.tokenHash.startsWith(sessionId));
  if (!target) return null;
  saveSessions(sessions.filter((s) => s.tokenHash !== target.tokenHash));
  return target.tokenHash;
}

export function getUserSessionTokenHashes(userId: string, exceptTokenHash?: string): string[] {
  return loadSessions()
    .filter((s) => s.userId === userId && (!exceptTokenHash || s.tokenHash !== exceptTokenHash))
    .map((s) => s.tokenHash);
}
