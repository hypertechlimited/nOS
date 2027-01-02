import type { OsDistributionProfile, OsFormFactor } from './coreContract.ts';
import type { SandboxCapability } from './pluginSandbox.ts';

/**
 * Universal Ecosystem App & Runtime Manifest (`nos-app-v2`).
 *
 * Designed so any app built for nOS—whether Web PWA, Tauri Native, Sandboxed WASM,
 * Linux `.desktop` + `bwrap`, or an IDE Extension—declares its runtime targets,
 * capabilities, and storage contract once, sustaining any future OS ecosystem
 * without rewriting business logic or locking into a proprietary UI framework.
 */
export const ECOSYSTEM_MANIFEST_VERSION = '2.0.0';

export type AppRuntimeKind =
  | 'web-pwa'
  | 'native-tauri'
  | 'wasm-sandbox'
  | 'linux-bwrap'
  | 'ide-extension';

export type SyncDriverKind = 'opfs-local' | 'indexeddb' | 'sqlite-wal' | 'vfs-express' | 'crdt-relay';

export interface EcosystemAppManifest {
  id: string;
  name: string;
  version: string;
  schema: 'nos-app-v2';
  entry: string;
  runtimes: AppRuntimeKind[];
  formFactors: OsFormFactor[];
  profiles: OsDistributionProfile[];
  capabilities: SandboxCapability[];
  storage: {
    offlineFirst: boolean;
    preferredDriver: SyncDriverKind;
    fallbackDrivers: SyncDriverKind[];
  };
  lifecycle: {
    lazyLoad: boolean;
    hibernateIdleMs: number;
    maxMemoryMb: number;
  };
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export const ECOSYSTEM_PILLARS: ReadonlyArray<{
  id: string;
  title: string;
  invariant: string;
  summary: string;
}> = [
  {
    id: 'open-standards',
    title: 'Open Protocol Boundaries',
    invariant: 'JSON-RPC 2.0 + W3C Manifest + LSP + POSIX PTY',
    summary: 'Zero vendor lock-in: every surface speaks open specs so third-party tools survive framework shifts.',
  },
  {
    id: 'capability-security',
    title: 'Deny-by-Default Capabilities',
    invariant: 'SandboxRpcGate + bwrap + Polkit',
    summary: 'Apps and plugins declare exact capabilities upfront; ungranted access fails closed with rate limits.',
  },
  {
    id: 'local-first-storage',
    title: 'Offline-First Data Sovereignty',
    invariant: 'OPFS / SQLite-WAL first, sync optional',
    summary: 'Every document, project, and setting remains readable and editable offline with explicit export formats.',
  },
  {
    id: 'tiered-runtime',
    title: 'Single Core, Tiered Runtimes',
    invariant: 'Browser PWA → Tauri v2 → C11 nos-hald → Wayland',
    summary: 'Same UI and SDK contract runs in a browser tab today and over zero-Node native IPC tomorrow.',
  },
];

const VALID_RUNTIME_KINDS = new Set<AppRuntimeKind>([
  'web-pwa',
  'native-tauri',
  'wasm-sandbox',
  'linux-bwrap',
  'ide-extension',
]);

const VALID_FORM_FACTORS = new Set<OsFormFactor>(['mobile', 'tablet', 'desktop']);

const VALID_CAPABILITIES = new Set<SandboxCapability>([
  'vfs:read',
  'vfs:write',
  'notify:send',
  'clipboard:read',
  'clipboard:write',
  'llm:invoke',
  'hal:read',
  'net:fetch',
]);

export function validateEcosystemManifest(raw: unknown): ManifestValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Manifest must be a JSON object.'], warnings };
  }

  const m = raw as Partial<EcosystemAppManifest>;

  if (m.schema !== 'nos-app-v2') {
    errors.push('schema must equal "nos-app-v2".');
  }
  if (typeof m.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(m.id)) {
    errors.push('id must be 2–64 lowercase alphanumeric/dot/dash/underscore characters.');
  }
  if (typeof m.name !== 'string' || !m.name.trim()) {
    errors.push('name must be a non-empty string.');
  }
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+/.test(m.version)) {
    errors.push('version must follow semver (e.g. 1.0.0).');
  }
  if (typeof m.entry !== 'string' || !m.entry.trim() || m.entry.includes('..') || /^javascript:/i.test(m.entry)) {
    errors.push('entry must be a safe relative path or URL without traversal or javascript: scheme.');
  }
  if (!Array.isArray(m.runtimes) || m.runtimes.length === 0 || !m.runtimes.every((r) => VALID_RUNTIME_KINDS.has(r))) {
    errors.push('runtimes must be a non-empty array of valid AppRuntimeKind values.');
  }
  if (!Array.isArray(m.formFactors) || m.formFactors.length === 0 || !m.formFactors.every((f) => VALID_FORM_FACTORS.has(f))) {
    errors.push('formFactors must include at least one of mobile, tablet, or desktop.');
  }
  if (!Array.isArray(m.capabilities) || !m.capabilities.every((c) => VALID_CAPABILITIES.has(c))) {
    errors.push('capabilities contains an unrecognized SandboxCapability.');
  }
  if (!m.storage || typeof m.storage.offlineFirst !== 'boolean') {
    errors.push('storage.offlineFirst boolean is required.');
  } else if (!m.storage.offlineFirst) {
    warnings.push('App opts out of offline-first storage; users may lose access when disconnected.');
  }
  if (!m.lifecycle || typeof m.lifecycle.maxMemoryMb !== 'number' || m.lifecycle.maxMemoryMb <= 0) {
    errors.push('lifecycle.maxMemoryMb must be a positive number.');
  } else if (m.lifecycle.maxMemoryMb > 512) {
    warnings.push(`High memory budget (${m.lifecycle.maxMemoryMb} MB) exceeds lightweight 512 MB guideline.`);
  }
  if (Array.isArray(m.formFactors) && !m.formFactors.includes('mobile')) {
    warnings.push('Consider adding "mobile" formFactor for full cross-device ecosystem reach.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Generates a starter `nos.app.json` ecosystem manifest for any Dev Studio project.
 */
export function buildDefaultEcosystemManifest(
  id: string,
  name: string,
  version = '1.0.0'
): EcosystemAppManifest {
  const safeId = id.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'nos-app';
  return {
    id: safeId.length >= 2 ? safeId.slice(0, 64) : `${safeId}-app`,
    name: name.trim() || 'nOS App',
    version,
    schema: 'nos-app-v2',
    entry: './index.html',
    runtimes: ['web-pwa', 'native-tauri'],
    formFactors: ['mobile', 'tablet', 'desktop'],
    profiles: ['web-pwa', 'mobile', 'tablet', 'desktop'],
    capabilities: ['vfs:read', 'notify:send'],
    storage: {
      offlineFirst: true,
      preferredDriver: 'opfs-local',
      fallbackDrivers: ['indexeddb', 'vfs-express'],
    },
    lifecycle: {
      lazyLoad: true,
      hibernateIdleMs: 120_000,
      maxMemoryMb: 128,
    },
  };
}
