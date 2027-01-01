import fs from 'node:fs';
import path from 'node:path';
import { proxyExternalRequest, validateExternalUrl } from './net.ts';
import { resolveConfinedPath } from './security.ts';
import { getUserRoot } from './vfs.ts';
import type { PwaProbeReport } from '../src/types/os.ts';

const BUNDLE_MIME_MAP: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  txt: 'text/plain; charset=utf-8',
  map: 'application/json; charset=utf-8',
};

const SAFE_APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const MAX_BUNDLE_FILES = 500;
const MAX_BUNDLE_TOTAL_BYTES = 25 * 1024 * 1024;

export function assertValidAppId(rawId: string): string {
  const id = String(rawId || '').trim().toLowerCase();
  if (!SAFE_APP_ID_RE.test(id)) {
    throw new Error('Invalid app id. Use lowercase letters, digits, hyphens, or underscores.');
  }
  return id;
}

export function getUserAppsRoot(username: string): string {
  return resolveConfinedPath(getUserRoot(username), '.nos/apps');
}

export function getUserAppBundleDir(username: string, appId: string): string {
  const cleanId = assertValidAppId(appId);
  return resolveConfinedPath(getUserAppsRoot(username), cleanId);
}

/**
 * Analyzes `X-Frame-Options` and CSP `frame-ancestors` headers to determine whether
 * an external PWA URL can be embedded natively inside an nOS iframe window.
 */
export function evaluateEmbeddabilityHeaders(headers: Record<string, string>): {
  embeddable: boolean;
  xFrameOptions: string | null;
  frameAncestors: string | null;
  issues: string[];
} {
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    lowerHeaders[k.toLowerCase()] = v;
  }

  const xfo = lowerHeaders['x-frame-options']?.trim() || null;
  const csp = lowerHeaders['content-security-policy'] || '';
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  const frameAncestors = faMatch ? faMatch[1].trim() : null;
  const issues: string[] = [];
  let embeddable = true;

  if (xfo) {
    const norm = xfo.toUpperCase();
    if (norm.includes('DENY') || norm.includes('SAMEORIGIN')) {
      embeddable = false;
      issues.push(`Server sends X-Frame-Options: ${xfo} (blocks iframe embedding).`);
    }
  }

  if (frameAncestors) {
    const normFa = frameAncestors.toLowerCase();
    if (normFa === "'none'" || (normFa.includes("'self'") && !normFa.includes('*'))) {
      embeddable = false;
      issues.push(`CSP frame-ancestors "${frameAncestors}" restricts embedding to the host site.`);
    }
  }

  return { embeddable, xFrameOptions: xfo, frameAncestors, issues };
}

/**
 * Probes an external PWA URL through the hardened SSRF-guarded proxy to report
 * embeddability, web app manifest readiness, and service worker hints before install.
 */
export async function probeExternalPwaUrl(rawUrl: string): Promise<PwaProbeReport> {
  const validated = validateExternalUrl(rawUrl);
  const res = await proxyExternalRequest({
    url: validated.toString(),
    method: 'GET',
    headers: { Accept: 'text/html,application/xhtml+xml,*/*' },
    timeoutMs: 8000,
  });

  const embed = evaluateEmbeddabilityHeaders(res.headers);
  const issues = [...embed.issues];
  const html = res.body || '';
  const manifestMatch = html.match(/<link[^>]+rel=["'][^"']*manifest[^"']*["'][^>]*href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*manifest[^"']*["']/i);
  const hasServiceWorkerHint = /serviceWorker\.register\s*\(/i.test(html);

  let manifestUrl: string | null = null;
  let manifestScore: number | null = null;
  let manifestName: string | null = null;

  if (manifestMatch?.[1]) {
    try {
      manifestUrl = new URL(manifestMatch[1], res.finalUrl).toString();
      const mfRes = await proxyExternalRequest({
        url: manifestUrl,
        method: 'GET',
        headers: { Accept: 'application/manifest+json,application/json,*/*' },
        timeoutMs: 6000,
      });
      if (mfRes.ok && mfRes.body) {
        const mf = JSON.parse(mfRes.body) as Record<string, unknown>;
        manifestName = typeof mf.name === 'string' ? mf.name : typeof mf.short_name === 'string' ? mf.short_name : null;
        let score = 40;
        if (manifestName) score += 20;
        if (Array.isArray(mf.icons) && mf.icons.length > 0) score += 20;
        if (typeof mf.display === 'string' && mf.display !== 'browser') score += 10;
        if (typeof mf.start_url === 'string') score += 10;
        manifestScore = Math.min(100, score);
      } else {
        issues.push(`Manifest URL returned HTTP ${mfRes.status}.`);
      }
    } catch {
      issues.push('Manifest could not be fetched or parsed as valid JSON.');
    }
  } else {
    issues.push('No <link rel="manifest"> found on landing page.');
  }

  if (!hasServiceWorkerHint) {
    issues.push('No inline serviceWorker.register() hint detected (offline support may be missing).');
  }

  return {
    url: validated.toString(),
    finalUrl: res.finalUrl,
    reachable: res.ok,
    status: res.status,
    embeddable: embed.embeddable,
    xFrameOptions: embed.xFrameOptions,
    frameAncestors: embed.frameAncestors,
    manifestUrl,
    manifestScore,
    manifestName,
    hasServiceWorkerHint,
    issues,
    checkedAt: Date.now(),
  };
}

export function writeUserAppBundle(
  username: string,
  appId: string,
  files: Array<{ path: string; contentBase64: string }>
): { appId: string; fileCount: number; totalBytes: number } {
  const cleanId = assertValidAppId(appId);
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('Bundle contains no files.');
  }
  if (files.length > MAX_BUNDLE_FILES) {
    throw new Error(`Bundle exceeds maximum file count (${MAX_BUNDLE_FILES}).`);
  }

  const bundleDir = getUserAppBundleDir(username, cleanId);
  fs.rmSync(bundleDir, { recursive: true, force: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  let totalBytes = 0;
  let written = 0;
  for (const item of files) {
    if (!item || typeof item.path !== 'string' || typeof item.contentBase64 !== 'string') continue;
    const normalizedSegments = item.path.replace(/^\/+/, '').split('/').filter(Boolean);
    if (normalizedSegments.some((seg) => seg.startsWith('.'))) continue;
    const target = resolveConfinedPath(bundleDir, item.path);
    if (target === bundleDir) continue;
    const buf = Buffer.from(item.contentBase64, 'base64');
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_BUNDLE_TOTAL_BYTES) {
      fs.rmSync(bundleDir, { recursive: true, force: true });
      throw new Error('Bundle exceeds 25 MB server limit.');
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buf);
    written += 1;
  }

  return { appId: cleanId, fileCount: written, totalBytes };
}

export function deleteUserAppBundle(username: string, appId: string): void {
  const bundleDir = getUserAppBundleDir(username, appId);
  if (fs.existsSync(bundleDir)) {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
}

export function readUserAppBundleAsset(
  username: string,
  appId: string,
  relPath: string
): { buffer: Buffer; mime: string; isHtml: boolean } | null {
  const bundleDir = getUserAppBundleDir(username, appId);
  if (!fs.existsSync(bundleDir)) return null;

  const cleanRel = relPath.replace(/^\/+/, '') || 'index.html';
  let resolved = resolveConfinedPath(bundleDir, cleanRel);
  if (cleanRel.split('/').filter(Boolean).some((seg) => seg.startsWith('.'))) {
    return null;
  }

  // SPA fallback: extension-less paths fall back to index.html
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    const ext = path.extname(cleanRel);
    if (!ext) {
      resolved = resolveConfinedPath(bundleDir, 'index.html');
    } else {
      return null;
    }
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) return null;

  const ext = path.extname(resolved).slice(1).toLowerCase();
  const mime = BUNDLE_MIME_MAP[ext] || 'application/octet-stream';
  return {
    buffer: fs.readFileSync(resolved),
    mime,
    isHtml: ext === 'html' || ext === 'htm',
  };
}
