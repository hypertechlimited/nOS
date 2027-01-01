import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  getScheme,
  parentVfsPath,
  stripScheme,
  vfsDelete,
  vfsListRecursive,
  vfsMkdir,
  vfsReadBuffer,
  vfsReadText,
  vfsWriteBuffer,
  vfsWriteText,
} from '../lib/vfs';
import {
  DEFAULT_WEB_SHIELD_CONFIG,
  EICAR_TEST_SIGNATURE,
  scanContentForThreats,
  type ContentScanResult,
  type ThreatFinding,
  type ThreatSeverity,
  type WebShieldConfig,
} from '../lib/securityScanner';
import { eventBus } from './eventBus';

export interface ScannedFileFinding {
  path: string;
  name: string;
  size: number;
  sha256: string;
  riskLevel: ThreatSeverity;
  findings: ThreatFinding[];
}

export interface AntivirusScanReport {
  id: string;
  mode: 'quick' | 'deep';
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  filesScanned: number;
  flaggedFiles: number;
  threatsFound: number;
  items: ScannedFileFinding[];
}

export interface QuarantineRecord {
  id: string;
  originalPath: string;
  name: string;
  size: number;
  sha256: string;
  quarantinedAt: number;
  riskLevel: ThreatSeverity;
  findings: ThreatFinding[];
  vaultPath: string;
}

export interface IncomingScanDecision {
  allowed: boolean;
  quarantined?: QuarantineRecord;
  warned: boolean;
  sha256: string;
  size: number;
  scan: ContentScanResult;
}

export type ThreatSourceCategory =
  | 'vfs-scanner'
  | 'file-shield'
  | 'web-shield'
  | 'app-audit'
  | 'privacy-sensors';

export interface ThreatTelemetryEvent {
  id: string;
  ts: number;
  source: ThreatSourceCategory;
  severity: Exclude<ThreatSeverity, 'clean'>;
  label: string;
  count: number;
}

export interface ThreatSourceMeta {
  id: ThreatSourceCategory;
  label: string;
  color: string;
}

export const THREAT_SOURCE_META: ThreatSourceMeta[] = [
  { id: 'web-shield', label: 'Web Shield', color: '#6ea4f7' },
  { id: 'file-shield', label: 'File Shield', color: '#eb8484' },
  { id: 'vfs-scanner', label: 'VFS Scanner', color: '#e5b869' },
  { id: 'app-audit', label: 'App Audit', color: '#8896f2' },
  { id: 'privacy-sensors', label: 'Privacy Guard', color: '#4fd1c5' },
];

export interface ThreatTelemetryBucket {
  key: string;
  startTs: number;
  endTs: number;
  label: string;
  total: number;
  severeCount: number;
  'web-shield': number;
  'file-shield': number;
  'vfs-scanner': number;
  'app-audit': number;
  'privacy-sensors': number;
}

const CONFIG_STORAGE_KEY = 'nos:antivirus-config:v1';
const HISTORY_STORAGE_KEY = 'nos:antivirus-history:v1';
const TELEMETRY_STORAGE_KEY = 'nos:antivirus-telemetry:v1';
const QUARANTINE_META_KEY = 'nos:antivirus-quarantine-meta:v1';
const QUARANTINE_PAYLOAD_PREFIX = 'nos:antivirus-quar-payload:v1:';
const QUARANTINE_DIR = 'home:/.nos/antivirus';
const QUARANTINE_VAULT_DIR = 'home:/.nos/antivirus/vault';
const QUARANTINE_INDEX_PATH = 'home:/.nos/antivirus/quarantine.json';

const TEXT_SCANNABLE_EXT = /\.(txt|md|json|js|mjs|cjs|ts|tsx|jsx|html?|htm|css|svg|sh|bash|py|rb|ps1|bat|cmd|vbs|env|ya?ml|toml|ini|conf|log|pem|key|crt|nospkg)$/i;

export async function computeSha256Hex(input: string | ArrayBuffer): Promise<string> {
  const buf = typeof input === 'string' ? new TextEncoder().encode(input).buffer : input;
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const view = new Uint8Array(buf);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < view.length; i += 1) {
    h1 = Math.imul(h1 ^ view[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (view[i] + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function createBaselineTelemetry(nowMs: number = Date.now()): ThreatTelemetryEvent[] {
  const hourMs = 3_600_000;
  const seedSpecs: Array<{
    hoursAgo: number;
    source: ThreatSourceCategory;
    severity: Exclude<ThreatSeverity, 'clean'>;
    label: string;
    count: number;
  }> = [
    { hoursAgo: 620, source: 'web-shield', severity: 'medium', label: 'Blocked unverified .zip TLD redirect', count: 2 },
    { hoursAgo: 560, source: 'file-shield', severity: 'high', label: 'Heuristic script dropper check', count: 1 },
    { hoursAgo: 495, source: 'vfs-scanner', severity: 'low', label: 'Suspicious credential header scan', count: 2 },
    { hoursAgo: 430, source: 'web-shield', severity: 'high', label: 'Punycode lookalike host intercepted', count: 3 },
    { hoursAgo: 372, source: 'app-audit', severity: 'medium', label: 'Wrapped applet capability review', count: 1 },
    { hoursAgo: 310, source: 'privacy-sensors', severity: 'low', label: 'Blocked background clipboard read', count: 2 },
    { hoursAgo: 264, source: 'web-shield', severity: 'high', label: 'Embedded credential URL blocked', count: 2 },
    { hoursAgo: 215, source: 'file-shield', severity: 'critical', label: 'Obfuscated eval loader quarantined', count: 2 },
    { hoursAgo: 170, source: 'vfs-scanner', severity: 'medium', label: 'Double-extension filename alert', count: 1 },
    { hoursAgo: 132, source: 'web-shield', severity: 'medium', label: 'Insecure HTTP downgrade warning', count: 3 },
    { hoursAgo: 98, source: 'app-audit', severity: 'high', label: 'Elevated network capability audit', count: 2 },
    { hoursAgo: 64, source: 'privacy-sensors', severity: 'medium', label: 'Camera access prompt denied', count: 2 },
    { hoursAgo: 42, source: 'file-shield', severity: 'high', label: 'Suspicious shell pipe download', count: 2 },
    { hoursAgo: 20, source: 'web-shield', severity: 'high', label: 'Data URI script execution blocked', count: 3 },
    { hoursAgo: 14, source: 'vfs-scanner', severity: 'medium', label: 'Workspace heuristic sweep finding', count: 2 },
    { hoursAgo: 8, source: 'privacy-sensors', severity: 'low', label: 'Background location ping blocked', count: 1 },
    { hoursAgo: 3, source: 'web-shield', severity: 'medium', label: 'Tracker host blocked by Web Shield', count: 2 },
  ];

  return seedSpecs.map((spec, idx) => ({
    id: `tel-base-${idx}`,
    ts: nowMs - spec.hoursAgo * hourMs,
    source: spec.source,
    severity: spec.severity,
    label: spec.label,
    count: spec.count,
  }));
}

export function aggregateThreatTelemetry(
  events: ThreatTelemetryEvent[],
  range: '24h' | '7d' | '30d',
  activeSources?: ThreatSourceCategory[],
  nowMs: number = Date.now()
): ThreatTelemetryBucket[] {
  const bucketCount = range === '24h' ? 12 : range === '7d' ? 7 : 15;
  const spanMs =
    range === '24h'
      ? 24 * 3_600_000
      : range === '7d'
        ? 7 * 86_400_000
        : 30 * 86_400_000;
  const stepMs = spanMs / bucketCount;
  const startWindow = nowMs - spanMs;
  const allowedSet = activeSources ? new Set(activeSources) : null;

  const buckets: ThreatTelemetryBucket[] = Array.from({ length: bucketCount }, (_, i) => {
    const startTs = startWindow + i * stepMs;
    const endTs = startTs + stepMs;
    const d = new Date(endTs);
    const label =
      range === '24h'
        ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
        : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return {
      key: `${range}-${i}`,
      startTs,
      endTs,
      label,
      total: 0,
      severeCount: 0,
      'web-shield': 0,
      'file-shield': 0,
      'vfs-scanner': 0,
      'app-audit': 0,
      'privacy-sensors': 0,
    };
  });

  for (const ev of events) {
    if (allowedSet && !allowedSet.has(ev.source)) continue;
    if (ev.ts < startWindow || ev.ts > nowMs + 60_000) continue;
    const idx = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((ev.ts - startWindow) / stepMs))
    );
    const b = buckets[idx];
    const amt = Math.max(1, ev.count || 1);
    b[ev.source] += amt;
    b.total += amt;
    if (ev.severity === 'high' || ev.severity === 'critical') {
      b.severeCount += amt;
    }
  }

  return buckets;
}

class AntivirusService {
  private config: WebShieldConfig;
  private history: AntivirusScanReport[] = [];
  private telemetry: ThreatTelemetryEvent[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    this.config = this.loadConfig();
    this.history = this.loadHistory();
    this.telemetry = this.loadTelemetry();
  }

  private loadConfig(): WebShieldConfig {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_WEB_SHIELD_CONFIG };
    try {
      const raw = JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return { ...DEFAULT_WEB_SHIELD_CONFIG };
      return {
        webShieldEnabled: raw.webShieldEnabled !== false,
        fileShieldEnabled: raw.fileShieldEnabled !== false,
        heuristicSensitivity: raw.heuristicSensitivity === 'strict' ? 'strict' : 'standard',
        blocklist: Array.isArray(raw.blocklist) ? raw.blocklist.filter((s: unknown): s is string => typeof s === 'string') : [],
        allowlist: Array.isArray(raw.allowlist) ? raw.allowlist.filter((s: unknown): s is string => typeof s === 'string') : [],
      };
    } catch {
      return { ...DEFAULT_WEB_SHIELD_CONFIG };
    }
  }

  private saveConfig(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(this.config));
    } catch {
      // ignore storage quota
    }
  }

  private loadHistory(): AntivirusScanReport[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
      return Array.isArray(raw) ? raw.slice(0, 12) : [];
    } catch {
      return [];
    }
  }

  private saveHistory(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.history.slice(0, 12)));
    } catch {
      // ignore
    }
  }

  private loadTelemetry(): ThreatTelemetryEvent[] {
    if (typeof localStorage === 'undefined') return createBaselineTelemetry();
    try {
      const raw = JSON.parse(localStorage.getItem(TELEMETRY_STORAGE_KEY) || 'null');
      if (Array.isArray(raw) && raw.length > 0) {
        return raw.slice(0, 200);
      }
    } catch {
      // fallback to baseline
    }
    const seeded = createBaselineTelemetry();
    this.saveTelemetry(seeded);
    return seeded;
  }

  private saveTelemetry(list: ThreatTelemetryEvent[] = this.telemetry): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(list.slice(0, 200)));
    } catch {
      // ignore
    }
  }

  recordTelemetryEvent(event: Omit<ThreatTelemetryEvent, 'id' | 'ts'> & { ts?: number }): void {
    const entry: ThreatTelemetryEvent = {
      id: `tel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: event.ts ?? Date.now(),
      source: event.source,
      severity: event.severity,
      label: event.label,
      count: Math.max(1, event.count || 1),
    };
    this.telemetry = [entry, ...this.telemetry].slice(0, 200);
    this.saveTelemetry();
    this.emit();
  }

  getThreatTelemetry(): ThreatTelemetryEvent[] {
    return this.telemetry;
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getConfig(): WebShieldConfig {
    return {
      ...this.config,
      blocklist: [...this.config.blocklist],
      allowlist: [...this.config.allowlist],
    };
  }

  updateConfig(patch: Partial<WebShieldConfig>): WebShieldConfig {
    this.config = {
      ...this.config,
      ...patch,
      blocklist: patch.blocklist ? [...patch.blocklist] : [...this.config.blocklist],
      allowlist: patch.allowlist ? [...patch.allowlist] : [...this.config.allowlist],
    };
    this.saveConfig();
    this.emit();
    return this.getConfig();
  }

  addDomainRule(list: 'blocklist' | 'allowlist', rawHost: string): boolean {
    const clean = rawHost.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!clean || !clean.includes('.')) return false;
    const other = list === 'blocklist' ? 'allowlist' : 'blocklist';
    const nextTarget = this.config[list].includes(clean) ? this.config[list] : [...this.config[list], clean];
    const nextOther = this.config[other].filter((h) => h !== clean);
    this.updateConfig({
      [list]: nextTarget,
      [other]: nextOther,
    });
    if (list === 'blocklist') {
      this.recordTelemetryEvent({
        source: 'web-shield',
        severity: 'high',
        label: `Blocked domain rule added: ${clean}`,
        count: 1,
      });
    }
    eventBus.emit({
      source: 'audit',
      level: list === 'blocklist' ? 'warn' : 'info',
      action: `webshield.${list}.add`,
      summary: `Web Shield ${list}: ${clean}`,
    });
    return true;
  }

  removeDomainRule(list: 'blocklist' | 'allowlist', host: string): void {
    this.updateConfig({
      [list]: this.config[list].filter((h) => h !== host),
    });
  }

  getScanHistory(): AntivirusScanReport[] {
    return this.history;
  }

  async scanVfsFile(filePath: string): Promise<{ scan: ContentScanResult; sha256: string; size: number }> {
    const buf = await vfsReadBuffer(filePath);
    const sha256 = await computeSha256Hex(buf);
    const name = stripScheme(filePath).split('/').pop() || filePath;
    let text = '';
    if (TEXT_SCANNABLE_EXT.test(name) || buf.byteLength <= 512 * 1024) {
      try {
        text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      } catch {
        text = '';
      }
    }
    const scan = scanContentForThreats(name, text, {
      sensitivity: this.config.heuristicSensitivity,
    });
    return { scan, sha256, size: buf.byteLength };
  }

  async runVfsScan(mode: 'quick' | 'deep'): Promise<AntivirusScanReport> {
    const startedAt = Date.now();
    let entries = await vfsListRecursive('home:/');
    if (mode === 'quick') {
      entries = entries.filter((item) => {
        const lower = item.relPath.toLowerCase();
        return (
          lower.startsWith('desktop/') ||
          lower.startsWith('documents/') ||
          lower.startsWith('downloads/') ||
          lower.startsWith('notes/') ||
          !lower.includes('/')
        );
      });
    }

    const maxBytes = mode === 'quick' ? 512 * 1024 : 2 * 1024 * 1024;
    const flagged: ScannedFileFinding[] = [];
    let filesScanned = 0;

    for (const entry of entries) {
      filesScanned += 1;
      const name = entry.relPath.split('/').pop() || entry.relPath;
      let text = '';
      let sha256 = 'skipped-large-binary';

      try {
        if (entry.size <= maxBytes && (TEXT_SCANNABLE_EXT.test(name) || entry.size <= 256 * 1024)) {
          const buf = await vfsReadBuffer(entry.path);
          sha256 = await computeSha256Hex(buf);
          text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
        }
      } catch {
        text = '';
      }

      const result = scanContentForThreats(name, text, {
        sensitivity: this.config.heuristicSensitivity,
      });

      if (!result.clean) {
        flagged.push({
          path: entry.path,
          name,
          size: entry.size,
          sha256,
          riskLevel: result.riskLevel,
          findings: result.findings,
        });
      }
    }

    const finishedAt = Date.now();
    const threatsFound = flagged.reduce((sum, item) => sum + item.findings.length, 0);
    const report: AntivirusScanReport = {
      id: `scan-${finishedAt}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      startedAt,
      finishedAt,
      durationMs: Math.max(1, finishedAt - startedAt),
      filesScanned,
      flaggedFiles: flagged.length,
      threatsFound,
      items: flagged,
    };

    this.history = [report, ...this.history].slice(0, 12);
    this.saveHistory();
    if (threatsFound > 0) {
      const topRisk = flagged[0]?.riskLevel;
      this.recordTelemetryEvent({
        source: 'vfs-scanner',
        severity: topRisk && topRisk !== 'clean' ? topRisk : 'medium',
        label: `${mode} scan flagged ${flagged.length} file(s)`,
        count: threatsFound,
      });
    }
    eventBus.emit({
      source: 'audit',
      level: flagged.length > 0 ? 'warn' : 'info',
      action: `antivirus.scan.${mode}`,
      summary: `Antivirus ${mode} scan checked ${filesScanned} file(s), flagged ${flagged.length}.`,
    });
    this.emit();
    return report;
  }

  async createEicarTestFile(): Promise<string> {
    const target = 'home:/Documents/eicar-test-sample.txt';
    try {
      await vfsMkdir('home:/Documents');
    } catch {
      // exists
    }
    await vfsWriteText(target, `${EICAR_TEST_SIGNATURE}\n# Harmless standard EICAR antivirus verification artifact.\n`);
    return target;
  }

  private readFallbackQuarantineMeta(): QuarantineRecord[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = JSON.parse(localStorage.getItem(QUARANTINE_META_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  private writeFallbackQuarantineMeta(records: QuarantineRecord[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(QUARANTINE_META_KEY, JSON.stringify(records));
    } catch {
      // ignore
    }
  }

  async listQuarantinedItems(): Promise<QuarantineRecord[]> {
    try {
      const raw = await vfsReadText(QUARANTINE_INDEX_PATH);
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.writeFallbackQuarantineMeta(parsed);
        return parsed;
      }
    } catch {
      // fallback below
    }
    return this.readFallbackQuarantineMeta();
  }

  private async saveQuarantineIndex(records: QuarantineRecord[]): Promise<void> {
    this.writeFallbackQuarantineMeta(records);
    try {
      await vfsMkdir(QUARANTINE_DIR);
      await vfsMkdir(QUARANTINE_VAULT_DIR);
      await vfsWriteText(QUARANTINE_INDEX_PATH, JSON.stringify(records, null, 2));
    } catch {
      // localStorage fallback already persisted
    }
  }

  async scanIncomingPayload(
    filename: string,
    data: ArrayBuffer | string,
    source: 'upload' | 'drop' | 'appstore' | 'launchQueue',
    intendedDir = 'home:/Documents'
  ): Promise<IncomingScanDecision> {
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    const sha256 = await computeSha256Hex(buf);
    let text = '';
    if (typeof data === 'string') {
      text = data;
    } else if (TEXT_SCANNABLE_EXT.test(filename) || buf.byteLength <= 512 * 1024) {
      try {
        text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      } catch {
        text = '';
      }
    }

    const scan = scanContentForThreats(filename, text, {
      sensitivity: this.config.heuristicSensitivity,
    });

    if (!this.config.fileShieldEnabled || scan.clean) {
      return {
        allowed: true,
        warned: !scan.clean,
        sha256,
        size: buf.byteLength,
        scan,
      };
    }

    const cleanDir = intendedDir.endsWith('/') ? intendedDir.slice(0, -1) : intendedDir;
    const cleanName = filename.replace(/^\/+/, '') || 'artifact';
    const intendedPath = `${cleanDir}/${cleanName}`;

    if (scan.riskLevel === 'critical' || scan.riskLevel === 'high') {
      const quarantined = await this.quarantineBuffer(intendedPath, buf, scan.findings);
      this.recordTelemetryEvent({
        source: source === 'appstore' ? 'app-audit' : 'file-shield',
        severity: scan.riskLevel,
        label: `Blocked ${source} payload "${cleanName}"`,
        count: Math.max(1, scan.findings.length),
      });
      eventBus.emit({
        source: 'audit',
        level: 'warn',
        action: 'antivirus.shield.blocked',
        summary: `File Shield blocked ${source} payload "${cleanName}" (${scan.riskLevel.toUpperCase()}) -> Quarantine Vault`,
      });
      return {
        allowed: false,
        quarantined,
        warned: true,
        sha256,
        size: buf.byteLength,
        scan,
      };
    }

    this.recordTelemetryEvent({
      source: source === 'appstore' ? 'app-audit' : 'file-shield',
      severity: scan.riskLevel === 'clean' ? 'low' : scan.riskLevel,
      label: `Flagged ${source} payload "${cleanName}"`,
      count: Math.max(1, scan.findings.length),
    });
    eventBus.emit({
      source: 'audit',
      level: 'warn',
      action: 'antivirus.shield.warned',
      summary: `File Shield flagged ${source} payload "${cleanName}" (${scan.riskLevel.toUpperCase()})`,
    });
    return {
      allowed: true,
      warned: true,
      sha256,
      size: buf.byteLength,
      scan,
    };
  }

  async quarantineBuffer(
    intendedPath: string,
    data: ArrayBuffer | string,
    findings: ThreatFinding[]
  ): Promise<QuarantineRecord> {
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    const sha256 = await computeSha256Hex(buf);
    const base64 = await arrayBufferToBase64(buf);
    const id = `quar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const name = stripScheme(intendedPath).split('/').pop() || 'artifact';
    const vaultPath = `${QUARANTINE_VAULT_DIR}/${id}.quar`;

    const riskOrder: Record<ThreatSeverity, number> = {
      clean: 0,
      low: 1,
      medium: 2,
      high: 3,
      critical: 4,
    };
    let riskLevel: ThreatSeverity = 'low';
    for (const f of findings) {
      if (riskOrder[f.severity] > riskOrder[riskLevel]) riskLevel = f.severity;
    }

    const record: QuarantineRecord = {
      id,
      originalPath: intendedPath,
      name,
      size: buf.byteLength,
      sha256,
      quarantinedAt: Date.now(),
      riskLevel,
      findings,
      vaultPath,
    };

    try {
      await vfsMkdir(QUARANTINE_DIR);
      await vfsMkdir(QUARANTINE_VAULT_DIR);
      await vfsWriteText(vaultPath, base64);
    } catch {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${QUARANTINE_PAYLOAD_PREFIX}${id}`, base64);
      }
    }

    const existing = await this.listQuarantinedItems();
    await this.saveQuarantineIndex([record, ...existing]);
    eventBus.emit({
      source: 'audit',
      level: 'warn',
      action: 'antivirus.quarantine',
      summary: `Quarantined ${intendedPath} (${sha256.slice(0, 12)})`,
    });
    this.emit();
    return record;
  }

  async quarantineVfsFile(filePath: string, findings: ThreatFinding[]): Promise<QuarantineRecord> {
    const buf = await vfsReadBuffer(filePath);
    const sha256 = await computeSha256Hex(buf);
    const base64 = await arrayBufferToBase64(buf);
    const id = `quar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const name = stripScheme(filePath).split('/').pop() || 'artifact';
    const vaultPath = `${QUARANTINE_VAULT_DIR}/${id}.quar`;

    const riskOrder: Record<ThreatSeverity, number> = {
      clean: 0,
      low: 1,
      medium: 2,
      high: 3,
      critical: 4,
    };
    let riskLevel: ThreatSeverity = 'low';
    for (const f of findings) {
      if (riskOrder[f.severity] > riskOrder[riskLevel]) riskLevel = f.severity;
    }

    const record: QuarantineRecord = {
      id,
      originalPath: filePath,
      name,
      size: buf.byteLength,
      sha256,
      quarantinedAt: Date.now(),
      riskLevel,
      findings,
      vaultPath,
    };

    try {
      await vfsMkdir(QUARANTINE_DIR);
      await vfsMkdir(QUARANTINE_VAULT_DIR);
      await vfsWriteText(vaultPath, base64);
    } catch {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${QUARANTINE_PAYLOAD_PREFIX}${id}`, base64);
      }
    }

    const existing = await this.listQuarantinedItems();
    await this.saveQuarantineIndex([record, ...existing]);
    await vfsDelete(filePath);

    // Strip quarantined path from latest scan view
    if (this.history.length > 0) {
      this.history = this.history.map((rep, idx) =>
        idx === 0
          ? {
              ...rep,
              items: rep.items.filter((i) => i.path !== filePath),
              flaggedFiles: rep.items.filter((i) => i.path !== filePath).length,
            }
          : rep
      );
      this.saveHistory();
    }

    eventBus.emit({
      source: 'audit',
      level: 'warn',
      action: 'antivirus.quarantine',
      summary: `Quarantined ${filePath} (${sha256.slice(0, 12)})`,
    });
    this.emit();
    return record;
  }

  async restoreQuarantinedItem(id: string): Promise<string> {
    const records = await this.listQuarantinedItems();
    const record = records.find((r) => r.id === id);
    if (!record) throw new Error('Quarantine record not found.');

    let base64: string;
    try {
      base64 = await vfsReadText(record.vaultPath);
    } catch {
      base64 = (typeof localStorage !== 'undefined' && localStorage.getItem(`${QUARANTINE_PAYLOAD_PREFIX}${id}`)) || '';
    }
    if (!base64) throw new Error('Quarantined payload could not be recovered.');

    const parent = parentVfsPath(record.originalPath);
    if (parent && parent !== getScheme(record.originalPath)) {
      try {
        await vfsMkdir(parent);
      } catch {
        // parent exists
      }
    }

    await vfsWriteBuffer(record.originalPath, base64ToArrayBuffer(base64));
    await this.deleteQuarantinedItem(id);
    eventBus.emit({
      source: 'audit',
      level: 'info',
      action: 'antivirus.restore',
      summary: `Restored quarantined artifact to ${record.originalPath}`,
    });
    this.emit();
    return record.originalPath;
  }

  async deleteQuarantinedItem(id: string): Promise<void> {
    const records = await this.listQuarantinedItems();
    const target = records.find((r) => r.id === id);
    const next = records.filter((r) => r.id !== id);
    await this.saveQuarantineIndex(next);
    if (target) {
      try {
        await vfsDelete(target.vaultPath);
      } catch {
        // ignore missing vault file
      }
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(`${QUARANTINE_PAYLOAD_PREFIX}${id}`);
      } catch {
        // ignore
      }
    }
    this.emit();
  }
}

export const antivirusService = new AntivirusService();
