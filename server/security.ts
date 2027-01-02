import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'nos_session';

const WEAK_SECRET_PLACEHOLDERS = new Set([
  'change-me',
  'change-me-in-production',
  'changeme',
  'secret',
  'dev-secret',
  'replace-me',
]);

function resolveSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    if (process.env.NODE_ENV === 'production') {
      if (envSecret.length < 32 || WEAK_SECRET_PLACEHOLDERS.has(envSecret.toLowerCase())) {
        throw new Error(
          'Insecure SESSION_SECRET in production: must be at least 32 characters and not a placeholder. Leave unset to auto-generate data/.session-secret.'
        );
      }
    }
    return envSecret;
  }

  const secretFile = path.resolve(process.cwd(), 'data', '.session-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        `Failed to read or persist production session secret at ${secretFile}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
    return crypto.randomBytes(32).toString('hex');
  }
}

export const EPHEMERAL_SECRET = resolveSessionSecret();
export const ENABLE_COI = process.env.ENABLE_COI === 'true';

/**
 * Emits hardened HTTP security headers compatible with embedded preview iframes
 * and WebAssembly/WebGPU apps (opt-in COOP/COEP via ENABLE_COI=true).
 */
export function securityHeaders(isProd: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const scriptSrc = isProd
      ? "'self' 'wasm-unsafe-eval'"
      : "'self' 'unsafe-inline' 'wasm-unsafe-eval'";

    const csp = [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.tile.openstreetmap.fr https://*.basemaps.cartocdn.com https://*.tile.opentopomap.org https://server.arcgisonline.com",
      "media-src 'self' blob: data:",
      "connect-src 'self' ws: wss: https://nominatim.openstreetmap.org https://router.project-osrm.org https://overpass-api.de https://api.open-meteo.com https://geocoding-api.open-meteo.com",
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      "frame-src 'self' blob: data: https://www.youtube-nocookie.com https://www.youtube.com https://www.openstreetmap.org",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');

    if (isProd && isHttpsRequest(_req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (ENABLE_COI) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    }

    next();
  };
}

/**
 * Verifies same-origin or explicit custom header on state-changing routes
 * to prevent cross-site request forgery alongside HttpOnly session cookies.
 */
export function csrfOriginGuard(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) {
        return next();
      }
      res.status(403).json({ error: 'Cross-origin request blocked by CSRF guard.' });
      return;
    } catch {
      res.status(403).json({ error: 'Cross-origin request blocked by CSRF guard.' });
      return;
    }
  }

  const customHeader = req.get('x-requested-with');
  if (customHeader && (customHeader === 'nOS' || customHeader === 'XMLHttpRequest')) {
    return next();
  }

  res.status(403).json({ error: 'Cross-origin request blocked by CSRF guard.' });
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Sliding-window in-memory rate limiter keyed by client IP.
 */
export function createRateLimiter(opts: { windowMs: number; max: number; message: string }) {
  const buckets = new Map<string, RateBucket>();

  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (now >= bucket.resetAt) buckets.delete(key);
    }
  }, Math.max(opts.windowMs, 30_000)).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').toString();
    const now = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (bucket.count > opts.max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: opts.message, retryAfter });
      return;
    }
    next();
  };
}

export function isHttpsRequest(req: Request): boolean {
  const forwardedProto =
    typeof req.get === 'function'
      ? req.get('x-forwarded-proto')
      : (req.headers?.['x-forwarded-proto'] as string | string[] | undefined);
  const proto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return Boolean(req.secure);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string, maxAgeSeconds: number) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Atomically writes data to disk using a temp file in the same directory and rename.
 */
export function atomicWriteFile(filePath: string, data: string | Buffer): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpName = `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = path.join(dir, tmpName);
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    if (typeof data === 'string') {
      fs.writeFileSync(fd, data, 'utf8');
    } else {
      fs.writeFileSync(fd, data);
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

export function normalizeVirtualPath(rawPath: string): string {
  if (typeof rawPath !== 'string') {
    throw new Error('Invalid path');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new Error('Invalid characters in path');
  }
  let cleaned = rawPath.trim();
  if (cleaned.startsWith('home:/')) {
    cleaned = cleaned.slice('home:/'.length);
  } else if (cleaned === 'home:') {
    cleaned = '';
  }
  cleaned = cleaned.replace(/^\/+/, '');
  const segments = cleaned.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Path traversal is not allowed');
    }
  }
  return segments.join('/');
}

/**
 * Resolves a virtual path strictly inside baseDir, rejecting traversal and symlink escapes.
 */
export function resolveConfinedPath(baseDir: string, virtualPath: string): string {
  const normalizedBase = path.resolve(baseDir);
  fs.mkdirSync(normalizedBase, { recursive: true });
  const rel = normalizeVirtualPath(virtualPath);
  const resolved = rel ? path.resolve(normalizedBase, rel) : normalizedBase;

  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Path escapes workspace boundary');
  }

  // Walk existing ancestors to ensure no symlinks escape baseDir
  let probe = resolved;
  while (probe !== normalizedBase && probe !== path.dirname(probe)) {
    if (fs.existsSync(probe)) {
      const stat = fs.lstatSync(probe);
      if (stat.isSymbolicLink()) {
        const realTarget = fs.realpathSync(probe);
        if (realTarget !== normalizedBase && !realTarget.startsWith(normalizedBase + path.sep)) {
          throw new Error('Symlink escapes workspace boundary');
        }
      }
    }
    probe = path.dirname(probe);
  }

  return resolved;
}

export function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', EPHEMERAL_SECRET).update(rawToken).digest('hex');
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(username);
}
