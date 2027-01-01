export interface PwaManifestInput {
  id?: string;
  name?: string;
  short_name?: string;
  description?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  display_override?: string[];
  theme_color?: string;
  background_color?: string;
  orientation?: string;
  categories?: string[];
  icons?: Array<{ src?: string; sizes?: string; type?: string; purpose?: string }>;
  shortcuts?: Array<{ name?: string; short_name?: string; url?: string }>;
  file_handlers?: Array<{ action?: string; accept?: Record<string, string[]> }>;
}

export interface PwaValidationIssue {
  level: 'error' | 'warn';
  field: string;
  message: string;
}

export interface PwaValidationResult {
  valid: boolean;
  score: number;
  issues: PwaValidationIssue[];
  normalized: {
    id: string;
    name: string;
    short_name: string;
    description: string;
    start_url: string;
    scope: string;
    display: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser';
    display_override: string[];
    theme_color: string;
    background_color: string;
    categories: string[];
    icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    shortcuts: Array<{ name: string; url: string }>;
    file_handlers: Array<{ action: string; accept: Record<string, string[]> }>;
  };
}

const VALID_DISPLAY_MODES = new Set(['standalone', 'fullscreen', 'minimal-ui', 'browser']);
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function slugifyAppId(name: string): string {
  const clean = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'nos-webapp';
}

export function sanitizeStartUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return './';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return './';
  return trimmed;
}

export function validatePwaManifest(input: PwaManifestInput | string): PwaValidationResult {
  const issues: PwaValidationIssue[] = [];
  let parsed: PwaManifestInput = {};

  if (typeof input === 'string') {
    try {
      const obj = JSON.parse(input);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        issues.push({ level: 'error', field: 'manifest', message: 'Manifest root must be a JSON object.' });
      } else {
        parsed = obj as PwaManifestInput;
      }
    } catch (err) {
      issues.push({
        level: 'error',
        field: 'manifest',
        message: `Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
      });
    }
  } else if (input && typeof input === 'object') {
    parsed = input;
  }

  const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const shortName = typeof parsed.short_name === 'string' ? parsed.short_name.trim() : name.slice(0, 12);
  const description = typeof parsed.description === 'string' ? parsed.description.trim() : '';
  const startUrl = sanitizeStartUrl(parsed.start_url);
  const scope = typeof parsed.scope === 'string' && parsed.scope.trim() ? parsed.scope.trim() : './';
  const rawDisplay = typeof parsed.display === 'string' ? parsed.display.trim().toLowerCase() : 'standalone';
  const display = (VALID_DISPLAY_MODES.has(rawDisplay) ? rawDisplay : 'standalone') as PwaValidationResult['normalized']['display'];
  const displayOverride = Array.isArray(parsed.display_override)
    ? parsed.display_override.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    : [];
  const themeColor = typeof parsed.theme_color === 'string' && HEX_COLOR_RE.test(parsed.theme_color.trim())
    ? parsed.theme_color.trim()
    : '#3b82f6';
  const backgroundColor = typeof parsed.background_color === 'string' && HEX_COLOR_RE.test(parsed.background_color.trim())
    ? parsed.background_color.trim()
    : '#121826';

  if (!name) {
    issues.push({ level: 'error', field: 'name', message: 'App name is required.' });
  }
  if (!shortName) {
    issues.push({ level: 'warn', field: 'short_name', message: 'short_name improves home screen labels.' });
  } else if (shortName.length > 16) {
    issues.push({ level: 'warn', field: 'short_name', message: 'short_name over 16 chars may truncate.' });
  }
  if (!parsed.id) {
    issues.push({ level: 'warn', field: 'id', message: 'Explicit manifest id keeps installs stable across URL changes.' });
  }
  if (!VALID_DISPLAY_MODES.has(rawDisplay)) {
    issues.push({ level: 'warn', field: 'display', message: `Unknown display "${rawDisplay}", defaulted to standalone.` });
  }
  if (typeof parsed.theme_color === 'string' && parsed.theme_color.trim() && !HEX_COLOR_RE.test(parsed.theme_color.trim())) {
    issues.push({ level: 'warn', field: 'theme_color', message: 'theme_color should be a valid hex color.' });
  }
  if (typeof parsed.start_url === 'string' && /^(javascript|data|vbscript):/i.test(parsed.start_url.trim())) {
    issues.push({ level: 'error', field: 'start_url', message: 'Unsafe start_url protocol blocked.' });
  }

  const icons = Array.isArray(parsed.icons)
    ? parsed.icons
        .filter((ic) => ic && typeof ic.src === 'string' && ic.src.trim())
        .map((ic) => ({
          src: ic.src!.trim(),
          sizes: typeof ic.sizes === 'string' && ic.sizes.trim() ? ic.sizes.trim() : '512x512',
          type: typeof ic.type === 'string' && ic.type.trim() ? ic.type.trim() : 'image/png',
          purpose: typeof ic.purpose === 'string' && ic.purpose.trim() ? ic.purpose.trim() : 'any',
        }))
    : [];

  if (icons.length === 0) {
    issues.push({ level: 'warn', field: 'icons', message: 'Add 192x192 and 512x512 icons for installability.' });
  } else {
    const has192 = icons.some((i) => i.sizes.includes('192'));
    const has512 = icons.some((i) => i.sizes.includes('512'));
    const hasMaskable = icons.some((i) => i.purpose.includes('maskable'));
    if (!has192 || !has512) {
      issues.push({ level: 'warn', field: 'icons', message: 'Include both 192x192 and 512x512 icon sizes.' });
    }
    if (!hasMaskable) {
      issues.push({ level: 'warn', field: 'icons', message: 'Include a maskable icon for adaptive launchers.' });
    }
  }

  const shortcuts = Array.isArray(parsed.shortcuts)
    ? parsed.shortcuts
        .filter((s) => s && typeof s.name === 'string' && typeof s.url === 'string')
        .map((s) => ({ name: s.name!.trim(), url: sanitizeStartUrl(s.url) }))
    : [];

  const fileHandlers = Array.isArray(parsed.file_handlers)
    ? parsed.file_handlers
        .filter((fh) => fh && typeof fh.action === 'string' && fh.accept && typeof fh.accept === 'object')
        .map((fh) => {
          const safeAccept: Record<string, string[]> = {};
          for (const [mime, exts] of Object.entries(fh.accept!)) {
            if (Array.isArray(exts)) {
              safeAccept[mime] = exts.filter((e): e is string => typeof e === 'string' && /^\.[a-z0-9]{1,12}$/i.test(e));
            }
          }
          return { action: sanitizeStartUrl(fh.action), accept: safeAccept };
        })
        .filter((fh) => Object.keys(fh.accept).length > 0)
    : [];

  const categories = Array.isArray(parsed.categories)
    ? parsed.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : ['utilities'];

  const errorCount = issues.filter((i) => i.level === 'error').length;
  const warnCount = issues.filter((i) => i.level === 'warn').length;
  const score = Math.max(0, 100 - errorCount * 30 - warnCount * 8);

  return {
    valid: errorCount === 0,
    score,
    issues,
    normalized: {
      id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : `/?app=${slugifyAppId(name || 'app')}`,
      name: name || 'Untitled nOS App',
      short_name: shortName || 'nOS App',
      description: description || 'Wrapped Progressive Web App running inside nOS.',
      start_url: startUrl,
      scope,
      display,
      display_override: displayOverride,
      theme_color: themeColor,
      background_color: backgroundColor,
      categories,
      icons,
      shortcuts,
      file_handlers: fileHandlers,
    },
  };
}

export function buildGeneratedServiceWorker(
  cacheName: string,
  assets: string[] = ['./', './index.html', './manifest.webmanifest', './nos-sdk.js']
): string {
  const safeCache = cacheName.replace(/[^a-zA-Z0-9._-]/g, '-');
  const assetList = JSON.stringify(assets, null, 2);
  return `const CACHE_NAME = '${safeCache}-v1';
const PRECACHE = ${assetList};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;
}

export interface NosPkgV2FileEntry {
  path: string;
  mime: string;
  size: number;
  contentBase64: string;
}

export interface NosPkgEnvelope {
  format: 'nospkg/v1' | 'nospkg/v2';
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  accent: string;
  mode: 'html' | 'url' | 'bundle';
  html?: string;
  url?: string;
  entryPoint?: string;
  files?: NosPkgV2FileEntry[];
  integrityHash?: string;
  windowOverlay?: boolean;
  compatShim?: boolean;
  capabilities: string[];
  manifest: PwaValidationResult['normalized'];
  exportedAt: number;
}

export function buildNosPkgEnvelope(params: {
  id: string;
  name: string;
  shortName?: string;
  description?: string;
  version?: string;
  accent?: string;
  mode: 'html' | 'url' | 'bundle';
  html?: string;
  url?: string;
  entryPoint?: string;
  files?: NosPkgV2FileEntry[];
  integrityHash?: string;
  windowOverlay?: boolean;
  compatShim?: boolean;
  capabilities: string[];
  manifestJson?: string;
}): NosPkgEnvelope {
  const validation = validatePwaManifest(
    params.manifestJson || {
      id: `nos://app/${params.id}`,
      name: params.name,
      short_name: params.shortName || params.name.slice(0, 12),
      description: params.description || 'Wrapped nOS PWA package',
      start_url: params.mode === 'url' ? params.url || './' : './index.html',
      display: 'standalone',
      theme_color: params.accent || '#3b82f6',
      background_color: '#141a26',
    }
  );
  const isV2 = params.mode === 'bundle' || (params.files && params.files.length > 0) || Boolean(params.integrityHash);
  return {
    format: isV2 ? 'nospkg/v2' : 'nospkg/v1',
    id: slugifyAppId(params.id || params.name),
    name: params.name.trim() || validation.normalized.name,
    shortName: (params.shortName || params.name).trim().slice(0, 16) || 'App',
    description: (params.description || validation.normalized.description).trim(),
    version: (params.version || '1.0.0').trim(),
    accent: HEX_COLOR_RE.test(params.accent || '') ? params.accent! : '#3b82f6',
    mode: params.mode,
    html: params.mode === 'html' ? params.html || '' : undefined,
    url: params.mode === 'url' ? sanitizeStartUrl(params.url) : undefined,
    entryPoint: params.mode === 'bundle' ? params.entryPoint || 'index.html' : undefined,
    files: params.mode === 'bundle' ? params.files || [] : undefined,
    integrityHash: params.integrityHash,
    windowOverlay: params.windowOverlay,
    compatShim: params.compatShim,
    capabilities: Array.from(new Set(params.capabilities)),
    manifest: validation.normalized,
    exportedAt: Date.now(),
  };
}
