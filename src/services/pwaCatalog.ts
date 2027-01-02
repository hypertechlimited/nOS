import type { KernelCapability, WrappedPwaPackage } from '../types/os';
import { slugifyAppId, validatePwaManifest, type PwaValidationResult } from '../lib/pwaManifestValidator';

/**
 * Remote PWA catalog for the App Store "PWA Apps" tab (Store S1).
 *
 * The catalog is a plain JSON document (`catalog.json`) served from any
 * HTTPS origin. Each entry describes a real Progressive Web App that nOS
 * can install as a URL-mode wrapped package and launch inside WebAppHost,
 * where it runs with the live nOS SDK bridge (nonce handshake + capability
 * gate, including the SandboxRpcGate traffic limits wired in PR #9).
 *
 * Install flow: fetch entry -> fetch `<origin>/manifest.webmanifest` ->
 * `validatePwaManifest` -> caller runs the antivirus scan + capability
 * audit -> `pwaStore.install(...)`. This module only owns catalog shape,
 * fetching, and manifest-to-package conversion so it stays unit-testable
 * without a browser.
 */

export type PwaCatalogMode = 'url';

export interface PwaCatalogEntry {
  /** Stable catalog id, e.g. `pwa-brickflow`. Becomes the WrappedPwaPackage id. */
  id: string;
  name: string;
  shortName?: string;
  tagline: string;
  description?: string;
  developer: string;
  version: string;
  /** HTTPS origin (or full start URL) of the PWA. */
  url: string;
  /** Explicit start URL path, defaults to `/` under `url`. */
  startPath?: string;
  category: string;
  tags: string[];
  /** Accent color used for the store card / window chrome. */
  accent: string;
  capabilities: KernelCapability[];
  /** Expected embed posture: 'allow' entries render in WebAppHost iframes. */
  embed: 'allow' | 'unknown';
  /** Optional icon URL (absolute or relative to `url`). */
  iconUrl?: string;
  featured?: boolean;
}

export interface PwaCatalogDocument {
  schema: 'nos-pwa-catalog/v1';
  name: string;
  updatedAt?: string;
  entries: PwaCatalogEntry[];
}

export const PWA_CATALOG_SCHEMA = 'nos-pwa-catalog/v1' as const;

/**
 * Built-in seed entries, always merged under any fetched remote catalog.
 * BrickFlow ("Prism Break") is live on GitHub Pages and is the first game
 * scheduled to graduate from hosted PWA to native SDK Games app (G1).
 */
export const SEEDED_PWA_CATALOG: readonly PwaCatalogEntry[] = [
  {
    id: 'pwa-brickflow',
    name: 'Prism Break',
    shortName: 'Prism Break',
    tagline: '3D neon arcade brick-breaker',
    description:
      'Smash neon prism blocks with a paddle and ball in a Three.js-powered brick-breaker. Hosted PWA — the first title on the road to a native nOS SDK Games app.',
    developer: 'hypertechlimited',
    version: '1.0.0',
    url: 'https://hypertechlimited.github.io/brickflow/',
    category: 'Games',
    tags: ['game', 'arcade', '3d', 'brick-breaker', 'threejs'],
    accent: '#22d3ee',
    capabilities: ['storage', 'audio'],
    embed: 'allow',
    featured: true,
  },
];

const KNOWN_CAPABILITIES: ReadonlySet<string> = new Set<KernelCapability>([
  'vfs:read',
  'vfs:write',
  'network',
  'location',
  'audio',
  'clipboard',
  'notify',
  'storage',
  'ipc:send',
  'kernel:read',
  'pwa:wrap',
  'system:power',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function sanitizeCapabilities(value: unknown): KernelCapability[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (v): v is KernelCapability => typeof v === 'string' && KNOWN_CAPABILITIES.has(v)
  );
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Validate + normalize one untrusted catalog entry. Returns null when unusable. */
export function sanitizePwaCatalogEntry(raw: unknown): PwaCatalogEntry | null {
  if (!isRecord(raw)) return null;
  const url = sanitizeHttpsUrl(raw.url);
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!url || !name) return null;
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : `pwa-${slugifyAppId(name)}`;
  return {
    id,
    name: name.slice(0, 80),
    shortName: typeof raw.shortName === 'string' ? raw.shortName.trim().slice(0, 24) : undefined,
    tagline: typeof raw.tagline === 'string' ? raw.tagline.trim().slice(0, 140) : '',
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 600) : undefined,
    developer: typeof raw.developer === 'string' ? raw.developer.trim().slice(0, 60) : 'Unknown',
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0',
    url,
    startPath:
      typeof raw.startPath === 'string' && raw.startPath.startsWith('/')
        ? raw.startPath
        : undefined,
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : 'Utilities',
    tags: toStringArray(raw.tags).slice(0, 12),
    accent:
      typeof raw.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.accent.trim())
        ? raw.accent.trim()
        : '#3b82f6',
    capabilities: sanitizeCapabilities(raw.capabilities),
    embed: raw.embed === 'allow' ? 'allow' : 'unknown',
    iconUrl: sanitizeHttpsUrl(raw.iconUrl) ?? undefined,
    featured: raw.featured === true,
  };
}

/** Validate + normalize an untrusted catalog document. Returns null when unusable. */
export function sanitizePwaCatalogDocument(raw: unknown): PwaCatalogDocument | null {
  if (!isRecord(raw) || raw.schema !== PWA_CATALOG_SCHEMA || !Array.isArray(raw.entries)) {
    return null;
  }
  const entries = raw.entries
    .map(sanitizePwaCatalogEntry)
    .filter((e): e is PwaCatalogEntry => e !== null);
  return {
    schema: PWA_CATALOG_SCHEMA,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'nOS PWA Catalog',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    entries,
  };
}

/**
 * Merge remote entries over the built-in seeds. Remote wins on id conflict;
 * duplicate ids within the remote list keep the first occurrence.
 */
export function mergePwaCatalog(
  remote: readonly PwaCatalogEntry[]
): PwaCatalogEntry[] {
  const byId = new Map<string, PwaCatalogEntry>();
  for (const entry of SEEDED_PWA_CATALOG) byId.set(entry.id, entry);
  for (const entry of remote) {
    if (!byId.has(entry.id) || !SEEDED_PWA_CATALOG.some((s) => s.id === entry.id)) {
      byId.set(entry.id, entry);
    } else {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function pwaCatalogSearchFilter(
  entries: readonly PwaCatalogEntry[],
  query: string,
  category?: string | null
): PwaCatalogEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (category && category !== 'All' && e.category !== category) return false;
    if (!q) return true;
    const haystack = [e.name, e.tagline, e.description ?? '', e.developer, e.category, ...e.tags]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  });
}

/** Absolute start URL for an entry, honoring `startPath`. */
export function resolvePwaStartUrl(entry: PwaCatalogEntry): string {
  const url = new URL(entry.url);
  if (entry.startPath) {
    url.pathname = entry.startPath;
    url.search = '';
    url.hash = '';
  }
  return url.toString();
}

/** Absolute manifest URL for an entry (`<origin>/manifest.webmanifest`). */
export function resolvePwaManifestUrl(entry: PwaCatalogEntry): string {
  const url = new URL(entry.url);
  url.pathname = '/manifest.webmanifest';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export interface FetchPwaCatalogOptions {
  /** Remote catalog.json URL. When omitted, only the seeded entries are used. */
  catalogUrl?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

/** Fetch + sanitize a remote catalog, always merged with the built-in seeds. */
export async function fetchPwaCatalog(
  options: FetchPwaCatalogOptions = {}
): Promise<PwaCatalogEntry[]> {
  if (!options.catalogUrl) return mergePwaCatalog([]);
  const doFetch = options.fetchImpl ?? fetch;
  const res = await doFetch(options.catalogUrl, { signal: options.signal });
  if (!res.ok) throw new Error(`PWA catalog request failed (${res.status}).`);
  const doc = sanitizePwaCatalogDocument(await res.json());
  if (!doc) throw new Error('PWA catalog document is invalid (expected nos-pwa-catalog/v1).');
  return mergePwaCatalog(doc.entries);
}

/** Fetch + validate the live web app manifest for a catalog entry. */
export async function fetchPwaManifestForEntry(
  entry: PwaCatalogEntry,
  fetchImpl: typeof fetch = fetch
): Promise<PwaValidationResult> {
  const res = await fetchImpl(resolvePwaManifestUrl(entry));
  if (!res.ok) throw new Error(`Manifest request failed (${res.status}) for ${entry.name}.`);
  return validatePwaManifest(await res.text());
}

/**
 * Convert a validated catalog entry + manifest into the WrappedPwaPackage
 * that `pwaStore.install` persists and WebAppHost launches. The caller is
 * responsible for the antivirus scan and capability audit before install.
 */
export function buildWrappedPackageFromCatalogEntry(
  entry: PwaCatalogEntry,
  manifest?: PwaValidationResult
): WrappedPwaPackage {
  const startUrl = resolvePwaStartUrl(entry);
  const normalized = manifest?.normalized;
  return {
    id: entry.id,
    name: normalized?.name || entry.name,
    shortName: normalized?.short_name || entry.shortName || entry.name.slice(0, 12),
    description: normalized?.description || entry.description || entry.tagline,
    version: entry.version,
    accent: normalized?.theme_color && normalized.theme_color !== '#3b82f6'
      ? normalized.theme_color
      : entry.accent,
    mode: 'url',
    url: startUrl,
    windowOverlay: normalized?.display === 'fullscreen' || normalized?.display === 'standalone',
    capabilities: entry.capabilities,
    manifestJson: normalized ? JSON.stringify(normalized) : undefined,
    fileHandlers: normalized?.file_handlers,
    shortcuts: normalized?.shortcuts,
    installedAt: Date.now(),
    updatedAt: Date.now(),
  };
}
