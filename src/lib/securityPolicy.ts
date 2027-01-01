import type { AgentSecurityPolicy, AgentSecurityPreset, FontSizePreset } from '../types/os';

export const FONT_SIZE_PRESETS: Array<{
  id: FontSizePreset;
  label: string;
  scale: number;
  percent: number;
}> = [
  { id: 'xs', label: 'XS', scale: 0.875, percent: 88 },
  { id: 'sm', label: 'SM', scale: 0.94, percent: 94 },
  { id: 'md', label: 'MD', scale: 1, percent: 100 },
  { id: 'lg', label: 'LG', scale: 1.08, percent: 108 },
  { id: 'xl', label: 'XL', scale: 1.16, percent: 116 },
  { id: 'xxl', label: 'XXL', scale: 1.25, percent: 125 },
];

export function resolveFontScale(preset?: FontSizePreset, fallbackPercent = 100): number {
  if (preset) {
    const found = FONT_SIZE_PRESETS.find((p) => p.id === preset);
    if (found) return found.scale;
  }
  return Math.max(0.875, Math.min(1.25, fallbackPercent / 100));
}

export function resolveFontPresetFromPercent(percent: number): FontSizePreset {
  if (percent <= 90) return 'xs';
  if (percent <= 97) return 'sm';
  if (percent <= 104) return 'md';
  if (percent <= 112) return 'lg';
  if (percent <= 120) return 'xl';
  return 'xxl';
}

const SENSITIVE_PATH_PATTERNS = [
  /\.env(\..+)?$/i,
  /\.session-secret$/i,
  /id_rsa|id_ed25519|\.pem$|\.key$|\.p12$/i,
  /credentials(\.json)?$/i,
  /secrets?(\.json|\.ya?ml|\.toml)?$/i,
  /tokens?\.json$/i,
];

const SECRET_VALUE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(sk-[a-zA-Z0-9_-]{12,})\b/g, '[REDACTED_API_KEY]'],
  [/\b(AIza[0-9A-Za-z_-]{20,})\b/g, '[REDACTED_GOOGLE_KEY]'],
  [/\b(ghp_[a-zA-Z0-9]{20,})\b/g, '[REDACTED_GH_TOKEN]'],
  [/(Bearer\s+)[a-zA-Z0-9._~+/-]{16,}=*/gi, '$1[REDACTED_TOKEN]'],
  [/(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g, '$1\n[REDACTED_KEY_MATERIAL]\n$2'],
  [/((?:password|passwd|secret|api_?key|access_?token|session_?secret)\s*[:=]\s*["']?)[^\s"',}\n]{4,}/gi, '$1[REDACTED]'],
];

export function isSensitiveVirtualPath(rawPath: string): boolean {
  const clean = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!clean) return false;
  return SENSITIVE_PATH_PATTERNS.some((re) => re.test(clean));
}

export function normalizeLockPath(rawPath: string): string {
  const trimmed = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!trimmed) return '';
  const withScheme = trimmed.startsWith('home:/') || trimmed.startsWith('opfs:/') || trimmed.startsWith('local:/')
    ? trimmed
    : `home:/${trimmed.replace(/^\/+/, '')}`;
  return withScheme.replace(/\/+$/, '') || 'home:/';
}

export function isPathWithinLocks(targetPath: string, locks: string[]): boolean {
  if (!locks || locks.length === 0) return false;
  const cleanTarget = normalizeLockPath(targetPath);
  if (!cleanTarget || cleanTarget.includes('..') || cleanTarget.includes('\0')) return false;
  return locks.some((rawLock) => {
    const lock = normalizeLockPath(rawLock);
    if (!lock) return false;
    if (lock === 'home:/' || lock === 'opfs:/' || lock === 'local:/') {
      return cleanTarget.startsWith(lock);
    }
    return cleanTarget === lock || cleanTarget.startsWith(`${lock}/`);
  });
}

export function redactSensitiveText(input: string): { text: string; redactedCount: number } {
  let text = String(input ?? '');
  let redactedCount = 0;
  for (const [pattern, replacement] of SECRET_VALUE_PATTERNS) {
    pattern.lastIndex = 0;
    const next = text.replace(pattern, (...args) => {
      redactedCount += 1;
      return replacement.replace('$1', String(args[1] ?? '')).replace('$2', String(args[2] ?? ''));
    });
    text = next;
  }
  return { text, redactedCount };
}

export function redactSensitivePayload<T>(payload: T): { value: T; redactedCount: number } {
  let total = 0;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const res = redactSensitiveText(node);
      total += res.redactedCount;
      return res.text;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (/^(password|passwd|secret|token|apikey|api_key|sessionsecret)$/i.test(k) && typeof v === 'string' && v.length > 0) {
          total += 1;
          out[k] = '[REDACTED]';
        } else {
          out[k] = walk(v);
        }
      }
      return out;
    }
    return node;
  };
  return { value: walk(payload) as T, redactedCount: total };
}

export function buildSecurityPresetPatch(preset: AgentSecurityPreset): Partial<AgentSecurityPolicy> {
  if (preset === 'locked_down') {
    return {
      securityPreset: 'locked_down',
      readOnlySafeMode: true,
      vfsPathLocks: ['home:/Documents'],
      redactSecrets: true,
      autoLockMinutes: 5,
    };
  }
  if (preset === 'developer') {
    return {
      securityPreset: 'developer',
      readOnlySafeMode: false,
      vfsPathLocks: ['home:/Documents', 'home:/Notes', 'home:/Downloads', 'home:/Projects'],
      redactSecrets: true,
      autoLockMinutes: 30,
    };
  }
  return {
    securityPreset: 'guided',
    readOnlySafeMode: true,
    vfsPathLocks: ['home:/Documents', 'home:/Notes', 'home:/Downloads'],
    redactSecrets: true,
    autoLockMinutes: 15,
  };
}
