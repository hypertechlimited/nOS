import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  attachSession,
  createUserRecord,
  getUserSessionCount,
  issueSession,
  loadAuthConfig,
  loadUsers,
  requireAdmin,
  requireAuth,
  revokeAllUserSessions,
  revokeSession,
  saveAuthConfig,
  saveUsers,
  toPublicUser,
  validatePasswordStrength,
  verifyPassword,
  hashPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  createRateLimiter,
  csrfOriginGuard,
  ENABLE_COI,
  securityHeaders,
} from './server/security.ts';
import { getServerMetrics, startMetricsSampler } from './server/metrics.ts';
import {
  copyUserEntry,
  createSnapshot,
  deleteSnapshot,
  deleteUserEntry,
  emptyTrash,
  ensureUserWorkspace,
  getSnapshot,
  getStorageUsage,
  getUserSettings,
  listDirectory,
  listSnapshots,
  listTrash,
  makeUserDirectory,
  moveToTrash,
  readUserFile,
  renameUserEntry,
  restoreFromTrash,
  saveUserSettings,
  searchUserFiles,
  statUserEntry,
  writeUserFile,
} from './server/vfs.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeaders(IS_PROD));
  app.use(express.json({ limit: '16mb' }));
  app.use(attachSession);

  // Rate limiters
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    message: 'Too many authentication attempts. Please wait a moment and try again.',
  });
  const apiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 300,
    message: 'Rate limit exceeded. Please slow down.',
  });

  app.use('/api', apiLimiter);
  app.use('/api', csrfOriginGuard);

  startMetricsSampler();

  // ── System & Runtime Info (public subset) ───────────────────────────────
  app.get('/api/system/info', (req: AuthenticatedRequest, res) => {
    res.json({
      name: 'nOS',
      version: '2.0.0',
      coiEnabled: ENABLE_COI,
      nodeVersion: process.version,
      authenticated: Boolean(req.user),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // ── Real-Time Host CPU/RAM Metrics (authenticated) ──────────────────────
  app.get('/api/system/metrics', requireAuth, (_req, res) => {
    res.json(getServerMetrics());
  });

  // ── Auth Routes ─────────────────────────────────────────────────────────
  app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
    const users = loadUsers();
    const cfg = loadAuthConfig();
    res.json({
      needsSetup: users.length === 0,
      allowRegistration: cfg.allowRegistration,
      user: req.user || null,
      activeSessions: req.user ? getUserSessionCount(req.user.id) : 0,
    });
  });

  app.post('/api/auth/setup', authLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      if (loadUsers().length > 0) {
        res.status(409).json({ error: 'Workspace administrator has already been configured.' });
        return;
      }
      const { username, password, displayName } = req.body || {};
      const user = await createUserRecord({
        username: String(username || ''),
        password: String(password || ''),
        displayName: String(displayName || ''),
        role: 'admin',
      });
      ensureUserWorkspace(user.username);
      issueSession(req, res, user.id, req.sessionTokenHash);
      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Setup failed.' });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const users = loadUsers();
      const found = users.find((u) => u.username === username);
      if (!found || !(await verifyPassword(password, found.passwordHash))) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      found.lastLoginAt = new Date().toISOString();
      saveUsers(users);
      ensureUserWorkspace(found.username);
      issueSession(req, res, found.id, req.sessionTokenHash);
      res.json({ user: toPublicUser(found) });
    } catch {
      res.status(500).json({ error: 'Unable to sign in.' });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const cfg = loadAuthConfig();
      const users = loadUsers();
      if (users.length === 0) {
        res.status(400).json({ error: 'Complete initial administrator setup first.' });
        return;
      }
      if (!cfg.allowRegistration) {
        res.status(403).json({ error: 'Public sign-ups are disabled by the administrator.' });
        return;
      }
      const { username, password, displayName } = req.body || {};
      const user = await createUserRecord({
        username: String(username || ''),
        password: String(password || ''),
        displayName: String(displayName || ''),
        role: 'user',
      });
      ensureUserWorkspace(user.username);
      issueSession(req, res, user.id, req.sessionTokenHash);
      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    revokeSession(req.sessionTokenHash, req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/password', requireAuth, authLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }
      const users = loadUsers();
      const target = users.find((u) => u.id === req.user!.id);
      if (!target || !(await verifyPassword(currentPassword, target.passwordHash))) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      target.passwordHash = await hashPassword(newPassword);
      saveUsers(users);
      revokeAllUserSessions(target.id);
      issueSession(req, res, target.id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Password update failed.' });
    }
  });

  // ── Admin User Management ───────────────────────────────────────────────
  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const users = loadUsers().map(toPublicUser);
    const cfg = loadAuthConfig();
    res.json({ users, allowRegistration: cfg.allowRegistration });
  });

  app.post('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      const { username, password, displayName, role } = req.body || {};
      const user = await createUserRecord({
        username: String(username || ''),
        password: String(password || ''),
        displayName: String(displayName || ''),
        role: role === 'admin' ? 'admin' : 'user',
      });
      ensureUserWorkspace(user.username);
      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create user.' });
    }
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
      return;
    }
    const users = loadUsers();
    const nextUsers = users.filter((u) => u.id !== targetId);
    if (nextUsers.length === users.length) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    saveUsers(nextUsers);
    revokeAllUserSessions(targetId);
    res.json({ ok: true });
  });

  app.post('/api/admin/config', requireAdmin, (req, res) => {
    const allowRegistration = Boolean(req.body?.allowRegistration);
    saveAuthConfig({ allowRegistration });
    res.json({ allowRegistration });
  });

  // ── Settings API (per-user) ─────────────────────────────────────────────
  app.get('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ settings: getUserSettings(req.user!.username) });
  });

  app.post('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const raw = req.body?.settings;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        res.status(400).json({ error: 'Invalid settings object.' });
        return;
      }
      const saved = saveUserSettings(req.user!.username, raw as Record<string, unknown>);
      res.json({ settings: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save settings.' });
    }
  });

  // ── VFS API (per-user confined root) ────────────────────────────────────
  app.get('/api/vfs/list', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const targetPath = String(req.query.path || 'home:/');
      res.json({ entries: listDirectory(req.user!.username, targetPath) });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Directory unavailable.' });
    }
  });

  app.get('/api/vfs/read', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const targetPath = String(req.query.path || '');
      const { buffer, mime, name } = readUserFile(req.user!.username, targetPath);
      if (req.query.format === 'base64') {
        res.json({ name, mime, size: buffer.length, contentBase64: buffer.toString('base64') });
        return;
      }
      if (req.query.format === 'text') {
        res.json({ name, mime, size: buffer.length, content: buffer.toString('utf8') });
        return;
      }
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/["\r\n]/g, '_')}"`);
      }
      res.send(buffer);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'File not found.' });
    }
  });

  app.post('/api/vfs/write', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const targetPath = String(req.body?.path || '');
      const encoding = req.body?.encoding === 'base64' ? 'base64' : 'utf8';
      const content = String(req.body?.content ?? '');
      const data = encoding === 'base64' ? Buffer.from(content, 'base64') : content;
      const entry = writeUserFile(req.user!.username, targetPath, data);
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Write failed.' });
    }
  });

  app.post('/api/vfs/mkdir', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      makeUserDirectory(req.user!.username, String(req.body?.path || ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create folder.' });
    }
  });

  app.post('/api/vfs/rename', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      renameUserEntry(req.user!.username, String(req.body?.from || ''), String(req.body?.to || ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed.' });
    }
  });

  app.delete('/api/vfs/delete', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      deleteUserEntry(req.user!.username, String(req.query.path || ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
    }
  });

  app.get('/api/vfs/stat', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const entry = statUserEntry(req.user!.username, String(req.query.path || ''));
      res.json({ entry });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Entry not found.' });
    }
  });

  app.post('/api/vfs/copy', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const entry = copyUserEntry(
        req.user!.username,
        String(req.body?.from || ''),
        String(req.body?.to || '')
      );
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Copy failed.' });
    }
  });

  app.get('/api/vfs/search', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const basePath = String(req.query.path || 'home:/');
      const query = String(req.query.q || '');
      const limit = Number(req.query.limit || 60);
      const entries = searchUserFiles(req.user!.username, basePath, query, limit);
      res.json({ entries });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Search failed.' });
    }
  });

  app.get('/api/vfs/usage', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(getStorageUsage(req.user!.username));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Usage lookup failed.' });
    }
  });

  app.get('/api/vfs/trash', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json({ items: listTrash(req.user!.username) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read Trash.' });
    }
  });

  app.post('/api/vfs/trash/move', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const item = moveToTrash(req.user!.username, String(req.body?.path || ''));
      res.json({ item });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Move to Trash failed.' });
    }
  });

  app.post('/api/vfs/trash/restore', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const result = restoreFromTrash(req.user!.username, String(req.body?.id || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.delete('/api/vfs/trash', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = req.query.id ? String(req.query.id) : undefined;
      emptyTrash(req.user!.username, id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Empty Trash failed.' });
    }
  });

  // ── OPFS Sync Server Snapshots ──────────────────────────────────────────
  app.get('/api/vfs/snapshots', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ snapshots: listSnapshots(req.user!.username) });
  });

  app.post('/api/vfs/snapshots', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const label = String(req.body?.label || 'OPFS Snapshot');
      const files = Array.isArray(req.body?.files) ? req.body.files : [];
      const manifest = createSnapshot(req.user!.username, label, files);
      res.status(201).json({ snapshot: manifest });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Snapshot creation failed.' });
    }
  });

  app.get('/api/vfs/snapshots/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(getSnapshot(req.user!.username, String(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Snapshot not found.' });
    }
  });

  app.delete('/api/vfs/snapshots/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      deleteSnapshot(req.user!.username, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Snapshot deletion failed.' });
    }
  });

  // Static public assets (wallpapers & PWA icons)
  const publicDir = path.resolve(process.cwd(), 'public');
  app.use('/wallpapers', express.static(path.join(publicDir, 'wallpapers')));
  app.use('/pwa', express.static(path.join(publicDir, 'pwa')));
  app.get('/manifest.webmanifest', (_req, res) => {
    res.type('application/manifest+json');
    res.sendFile(path.join(publicDir, 'manifest.webmanifest'));
  });

  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.get('/sw.js', (_req, res) => {
      const swPath = path.join(distDir, 'sw.js');
      if (fs.existsSync(swPath)) {
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache');
        res.type('application/javascript').sendFile(swPath);
      } else {
        res.status(404).end();
      }
    });
    app.use(express.static(distDir, { index: false }));
    // Express 5 safe SPA fallback
    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`nOS 2.0 server listening on http://0.0.0.0:${PORT} (prod=${IS_PROD}, coi=${ENABLE_COI})`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start nOS 2.0 server:', err);
  process.exit(1);
});
