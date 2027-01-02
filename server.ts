import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  attachSession,
  createUserRecord,
  getDummyPasswordHash,
  getUserSessionCount,
  getUserSessionTokenHashes,
  isSetupInProgress,
  issueSession,
  listUserSessions,
  loadAuthConfig,
  loadUsers,
  requireAdmin,
  requireAuth,
  revokeAllUserSessions,
  revokeSession,
  revokeSessionById,
  saveAuthConfig,
  saveUsers,
  setSetupInProgress,
  toPublicUser,
  validatePasswordStrength,
  verifyPassword,
  hashPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  appendAuditEvent,
  getRecentAuditEvents,
  type AuditCategory,
} from './server/audit.ts';
import {
  attachRealtimeHub,
  disconnectSessionsByTokenHashes,
} from './server/realtime.ts';
import {
  createRateLimiter,
  csrfOriginGuard,
  ENABLE_COI,
  securityHeaders,
} from './server/security.ts';
import { getServerMetrics, startMetricsSampler } from './server/metrics.ts';
import { nativeHald } from './server/nativeBridge.ts';
import { getSqliteStorageStatus } from './server/storage.ts';
import {
  fetchWeatherForecast,
  normalizeWeatherUnit,
  sanitizeGeocodeQuery,
  searchWeatherLocations,
  validateCoordinates,
} from './server/weather.ts';
import { proxyExternalRequest } from './server/net.ts';
import {
  deleteUserAppBundle,
  probeExternalPwaUrl,
  readUserAppBundleAsset,
  writeUserAppBundle,
} from './server/pwaHost.ts';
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
const NOS_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '2.0.0';
  } catch {
    return '2.0.0';
  }
})();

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
      version: NOS_VERSION,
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

  // ── Native C11 HAL & Process Telemetry Bridges (authenticated / admin) ──
  app.get('/api/native/status', requireAuth, async (_req, res) => {
    const status = await nativeHald.getStatus();
    res.json(status);
  });

  app.get('/api/native/metrics', requireAuth, async (_req, res) => {
    try {
      const metrics = await nativeHald.getMetrics();
      res.json(metrics);
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Native metrics unavailable.' });
    }
  });

  app.get('/api/native/procs', requireAuth, async (_req, res) => {
    try {
      const processes = await nativeHald.listProcesses();
      res.json({ processes });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Process list unavailable.' });
    }
  });

  app.post('/api/native/procs/signal', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const pid = Number(req.body?.pid);
      const signal = String(req.body?.signal || 'SIGTERM');
      const result = await nativeHald.signalProcess(pid, signal);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'admin',
        level: signal === 'SIGKILL' ? 'warn' : 'info',
        action: 'native.proc_signal',
        detail: `Sent ${result.signal} to host PID ${result.pid}`,
        ip: req.ip,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Signal failed.' });
    }
  });

  app.post('/api/native/procs/renice', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const pid = Number(req.body?.pid);
      const nice = Number(req.body?.nice);
      const result = await nativeHald.reniceProcess(pid, nice);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'admin',
        action: 'native.proc_renice',
        detail: `Set nice=${result.nice} on host PID ${result.pid}`,
        ip: req.ip,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Renice failed.' });
    }
  });

  app.get('/api/native/hal', requireAuth, async (_req, res) => {
    try {
      const hal = await nativeHald.probeHal();
      res.json(hal);
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'HAL probe unavailable.' });
    }
  });

  app.get('/api/native/apps', requireAuth, async (_req, res) => {
    try {
      const apps = await nativeHald.listDesktopApps();
      res.json({ apps });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Desktop app scan unavailable.' });
    }
  });

  app.post('/api/native/apps/launch', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const desktopId = String(req.body?.desktopId || '');
      const result = await nativeHald.launchDesktopApp(desktopId);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'admin',
        action: 'native.app_launch',
        detail: `Launched desktop app ${result.desktopId} (pid=${result.pid})`,
        ip: req.ip,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Launch failed.' });
    }
  });

  app.post('/api/native/power', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const action = String(req.body?.action || '') as 'suspend' | 'reboot' | 'shutdown';
    if (!['suspend', 'reboot', 'shutdown'].includes(action)) {
      res.status(400).json({ error: 'Invalid power action.' });
      return;
    }
    try {
      await nativeHald.powerAction(action);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'admin',
        level: 'warn',
        action: 'native.power_action',
        detail: `Dispatched host power action '${action}'`,
        ip: req.ip,
      });
      res.json({ ok: true, action });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Power action failed.' });
    }
  });

  app.post('/api/native/audio', requireAuth, async (req, res) => {
    try {
      const volumePct = Number(req.body?.volumePct ?? -1);
      const mute = typeof req.body?.mute === 'boolean' ? req.body.mute : undefined;
      await nativeHald.setAudio(volumePct, mute);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Audio control failed.' });
    }
  });

  app.post('/api/native/cgroup/freeze', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const appId = String(req.body?.appId || '');
      const freeze = Boolean(req.body?.freeze);
      await nativeHald.cgroupFreeze(appId, freeze);
      res.json({ ok: true, appId, freeze });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'cgroup freeze unavailable.' });
    }
  });

  app.get('/api/storage/status', requireAuth, (_req, res) => {
    res.json(getSqliteStorageStatus());
  });

  // ── Weather Proxy Routes (Open-Meteo, authenticated & validated) ────────
  app.get('/api/weather', requireAuth, async (req, res) => {
    const coords = validateCoordinates(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid latitude or longitude coordinates.' });
      return;
    }
    const unit = normalizeWeatherUnit(req.query.unit);
    try {
      const forecast = await fetchWeatherForecast(coords.lat, coords.lon, unit);
      res.json(forecast);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Weather service temporarily unavailable.',
      });
    }
  });

  app.get('/api/weather/geocode', requireAuth, async (req, res) => {
    const query = sanitizeGeocodeQuery(req.query.q);
    if (!query) {
      res.status(400).json({ error: 'Enter at least 2 characters to search for a city.' });
      return;
    }
    try {
      const results = await searchWeatherLocations(query);
      res.json({ results });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Location search temporarily unavailable.',
      });
    }
  });

  // ── Kore.net External HTTP Proxy (authenticated, SSRF-guarded) ──────────
  const netLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    message: 'Network proxy rate limit exceeded. Please wait a moment.',
  });

  app.post('/api/net/fetch', requireAuth, netLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { url, method, headers, body, timeoutMs } = req.body || {};
      const result = await proxyExternalRequest({
        url: String(url || ''),
        method: typeof method === 'string' ? method : 'GET',
        headers: headers && typeof headers === 'object' ? headers : undefined,
        body: typeof body === 'string' ? body : undefined,
        timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'External request failed.';
      const isValidation =
        /URL|permitted|blocked|private|loopback|internal|allowed|limit|Invalid/i.test(msg);
      if (isValidation) {
        appendAuditEvent({
          actorUserId: req.user?.id,
          actorUsername: req.user?.username || 'unknown',
          category: 'remote',
          level: 'warn',
          action: 'net.proxy_blocked',
          detail: msg,
          ip: req.ip,
        });
      }
      res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  // ── PWA Probe & Multi-File Bundle Host (nospkg/v2, authenticated & confined) ─
  app.post('/api/pwa/probe', requireAuth, netLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const targetUrl = String(req.body?.url || '').trim();
      const report = await probeExternalPwaUrl(targetUrl);
      res.json({ report });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to probe URL.';
      const isValidation = /URL|permitted|blocked|private|loopback|internal|Invalid/i.test(msg);
      res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  app.post('/api/pwa/bundles/:appId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const appId = String(req.params.appId || '');
      const files = Array.isArray(req.body?.files) ? req.body.files : [];
      const saved = writeUserAppBundle(req.user!.username, appId, files);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'vfs',
        action: 'pwa.bundle_installed',
        detail: `Installed bundle ${saved.appId} (${saved.fileCount} files, ${saved.totalBytes} bytes)`,
        ip: req.ip,
      });
      res.status(201).json({
        ok: true,
        ...saved,
        launchUrl: `/api/pwa/bundles/${encodeURIComponent(saved.appId)}/index.html`,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to store app bundle.' });
    }
  });

  app.delete('/api/pwa/bundles/:appId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const appId = String(req.params.appId || '');
      deleteUserAppBundle(req.user!.username, appId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove app bundle.' });
    }
  });

  app.get('/api/pwa/bundles/:appId', requireAuth, (req: AuthenticatedRequest, res) => {
    const appId = String(req.params.appId || '');
    res.redirect(302, `/api/pwa/bundles/${encodeURIComponent(appId)}/index.html`);
  });

  app.use('/api/pwa/bundles/:appId', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }
    try {
      const appId = String(req.params.appId || '');
      const assetRel = decodeURIComponent(req.path || '/index.html').replace(/^\/+/, '');
      const asset = readUserAppBundleAsset(req.user!.username, appId, assetRel || 'index.html');
      if (!asset) {
        res.status(404).send('Bundle asset not found.');
        return;
      }
      res.setHeader('Content-Type', asset.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-cache');
      // Isolate hosted bundle scripts safely while supporting ES modules, relative assets, and inline bootstrap
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'none'"
      );
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.send(asset.buffer);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid bundle asset path.' });
    }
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
    if (isSetupInProgress() || loadUsers().length > 0) {
      res.status(409).json({ error: 'Workspace administrator has already been configured.' });
      return;
    }
    setSetupInProgress(true);
    try {
      const { username, password, displayName } = req.body || {};
      const user = await createUserRecord({
        username: String(username || ''),
        password: String(password || ''),
        displayName: String(displayName || ''),
        role: 'admin',
      });
      ensureUserWorkspace(user.username);
      issueSession(req, res, user.id, req.sessionTokenHash);
      appendAuditEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        category: 'auth',
        action: 'auth.setup',
        detail: 'Initialized administrator account',
        ip: req.ip,
      });
      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Setup failed.' });
    } finally {
      setSetupInProgress(false);
    }
  });

  app.post('/api/auth/login', authLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const users = loadUsers();
      const found = users.find((u) => u.username === username);
      const hashToCheck = found ? found.passwordHash : getDummyPasswordHash();
      const passwordOk = await verifyPassword(password, hashToCheck);
      if (!found || !passwordOk) {
        appendAuditEvent({
          actorUsername: username || 'unknown',
          category: 'auth',
          level: 'warn',
          action: 'auth.login_failed',
          detail: 'Invalid credentials submitted',
          ip: req.ip,
        });
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      found.lastLoginAt = new Date().toISOString();
      saveUsers(users);
      ensureUserWorkspace(found.username);
      issueSession(req, res, found.id, req.sessionTokenHash);
      appendAuditEvent({
        actorUserId: found.id,
        actorUsername: found.username,
        category: 'auth',
        action: 'auth.login',
        detail: 'Signed in',
        ip: req.ip,
      });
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
      appendAuditEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        category: 'auth',
        action: 'auth.register',
        detail: 'Registered new user account',
        ip: req.ip,
      });
      res.status(201).json({ user });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    const actor = req.user;
    if (req.sessionTokenHash) {
      disconnectSessionsByTokenHashes([req.sessionTokenHash], 'Signed out');
    }
    revokeSession(req.sessionTokenHash, req, res);
    if (actor) {
      appendAuditEvent({
        actorUserId: actor.id,
        actorUsername: actor.username,
        category: 'auth',
        action: 'auth.logout',
        detail: 'Signed out',
        ip: req.ip,
      });
    }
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
      const oldHashes = getUserSessionTokenHashes(target.id);
      revokeAllUserSessions(target.id);
      disconnectSessionsByTokenHashes(oldHashes, 'Password changed');
      issueSession(req, res, target.id);
      appendAuditEvent({
        actorUserId: target.id,
        actorUsername: target.username,
        category: 'auth',
        action: 'auth.password_changed',
        detail: 'Updated password and revoked previous sessions',
        ip: req.ip,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Password update failed.' });
    }
  });

  // ── Session Management Routes ───────────────────────────────────────────
  app.get('/api/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ sessions: listUserSessions(req.user!.id, req.sessionTokenHash) });
  });

  app.post('/api/sessions/revoke-others', requireAuth, (req: AuthenticatedRequest, res) => {
    const otherHashes = getUserSessionTokenHashes(req.user!.id, req.sessionTokenHash);
    revokeAllUserSessions(req.user!.id, req.sessionTokenHash);
    disconnectSessionsByTokenHashes(otherHashes, 'Revoked from account settings');
    appendAuditEvent({
      actorUserId: req.user!.id,
      actorUsername: req.user!.username,
      category: 'session',
      action: 'session.revoked_others',
      detail: `Revoked ${otherHashes.length} other session(s)`,
      ip: req.ip,
    });
    res.json({ ok: true, revoked: otherHashes.length });
  });

  app.delete('/api/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.id || '').trim();
    if (!/^[a-f0-9]{12}$/i.test(sessionId)) {
      res.status(400).json({ error: 'Invalid session identifier.' });
      return;
    }
    const revokedHash = revokeSessionById(req.user!.id, sessionId);
    if (!revokedHash) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    disconnectSessionsByTokenHashes([revokedHash], 'Session revoked');
    appendAuditEvent({
      actorUserId: req.user!.id,
      actorUsername: req.user!.username,
      category: 'session',
      action: 'session.revoked',
      detail: `Revoked session ${sessionId}`,
      ip: req.ip,
    });
    res.json({ ok: true, isCurrent: Boolean(req.sessionTokenHash && revokedHash === req.sessionTokenHash) });
  });

  // ── Persistent Audit Log (Admin only) ───────────────────────────────────
  const VALID_AUDIT_CATEGORIES = new Set<string>(['auth', 'session', 'ws', 'vfs', 'remote', 'admin', 'chat', 'all']);
  app.get('/api/audit', requireAdmin, (req, res) => {
    const rawCat = String(req.query.category || 'all');
    const category = VALID_AUDIT_CATEGORIES.has(rawCat) ? (rawCat as AuditCategory | 'all') : 'all';
    const limit = Number(req.query.limit || 120);
    res.json({ events: getRecentAuditEvents({ limit, category }) });
  });

  // ── Admin User Management ───────────────────────────────────────────────
  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const users = loadUsers().map(toPublicUser);
    const cfg = loadAuthConfig();
    res.json({ users, allowRegistration: cfg.allowRegistration });
  });

  app.post('/api/admin/users', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { username, password, displayName, role } = req.body || {};
      const user = await createUserRecord({
        username: String(username || ''),
        password: String(password || ''),
        displayName: String(displayName || ''),
        role: role === 'admin' ? 'admin' : 'user',
      });
      ensureUserWorkspace(user.username);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'admin',
        action: 'admin.user_created',
        detail: `Created user @${user.username} (${user.role})`,
        ip: req.ip,
      });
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
    const removed = users.find((u) => u.id === targetId);
    const nextUsers = users.filter((u) => u.id !== targetId);
    if (nextUsers.length === users.length) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    saveUsers(nextUsers);
    const oldHashes = getUserSessionTokenHashes(targetId);
    revokeAllUserSessions(targetId);
    disconnectSessionsByTokenHashes(oldHashes, 'Account deleted');
    appendAuditEvent({
      actorUserId: req.user!.id,
      actorUsername: req.user!.username,
      category: 'admin',
      action: 'admin.user_deleted',
      detail: `Deleted user @${removed?.username || targetId}`,
      ip: req.ip,
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/config', requireAdmin, (req: AuthenticatedRequest, res) => {
    const allowRegistration = Boolean(req.body?.allowRegistration);
    saveAuthConfig({ allowRegistration });
    appendAuditEvent({
      actorUserId: req.user!.id,
      actorUsername: req.user!.username,
      category: 'admin',
      action: 'admin.config_updated',
      detail: `Set allowRegistration=${String(allowRegistration)}`,
      ip: req.ip,
    });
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
      const targetPath = String(req.query.path || '');
      deleteUserEntry(req.user!.username, targetPath);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'vfs',
        level: 'warn',
        action: 'vfs.delete',
        detail: `Deleted ${targetPath}`,
        ip: req.ip,
      });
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
      const targetPath = String(req.body?.path || '');
      const item = moveToTrash(req.user!.username, targetPath);
      appendAuditEvent({
        actorUserId: req.user!.id,
        actorUsername: req.user!.username,
        category: 'vfs',
        action: 'vfs.trash_move',
        detail: `Moved ${targetPath} to Trash`,
        ip: req.ip,
      });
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
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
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

  const httpServer = http.createServer(app);
  attachRealtimeHub(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`nOS 2.0 server listening on http://0.0.0.0:${PORT} (prod=${IS_PROD}, coi=${ENABLE_COI})`);
  });

  const cleanExit = () => {
    nativeHald.shutdown();
  };
  process.once('SIGTERM', cleanExit);
  process.once('SIGINT', cleanExit);
}

bootstrap().catch((err) => {
  console.error('Failed to start nOS 2.0 server:', err);
  process.exit(1);
});
