export type ThreatSeverity = 'clean' | 'low' | 'medium' | 'high' | 'critical';
export type ThreatCategory =
  | 'signature'
  | 'obfuscation'
  | 'credentials'
  | 'shell'
  | 'xss'
  | 'spoofing'
  | 'heuristic';

export interface ThreatFinding {
  id: string;
  ruleId: string;
  category: ThreatCategory;
  severity: Exclude<ThreatSeverity, 'clean'>;
  title: string;
  detail: string;
  evidence?: string;
}

export interface ContentScanResult {
  filename: string;
  clean: boolean;
  riskLevel: ThreatSeverity;
  findings: ThreatFinding[];
  scannedBytes: number;
  scannedAt: number;
}

export type HeuristicSensitivity = 'standard' | 'strict';

export interface WebShieldConfig {
  webShieldEnabled: boolean;
  fileShieldEnabled: boolean;
  heuristicSensitivity: HeuristicSensitivity;
  blocklist: string[];
  allowlist: string[];
}

export const DEFAULT_WEB_SHIELD_CONFIG: WebShieldConfig = {
  webShieldEnabled: true,
  fileShieldEnabled: true,
  heuristicSensitivity: 'standard',
  blocklist: [],
  allowlist: [],
};

export interface UrlSafetyReport {
  inputUrl: string;
  normalizedUrl: string;
  host: string;
  scheme: string;
  verdict: 'safe' | 'caution' | 'blocked';
  reasons: string[];
  upgradeHttpsUrl: string | null;
  isInternal: boolean;
  isAllowlisted: boolean;
  isBlocklisted: boolean;
}

export interface WrappedAppAuditInput {
  id: string;
  name: string;
  mode: 'html' | 'url' | 'bundle';
  url?: string;
  html?: string;
  capabilities: string[];
}

export interface AppCapabilityAuditResult {
  appId: string;
  appName: string;
  riskLevel: 'low' | 'medium' | 'high';
  highRiskCapabilities: string[];
  notes: string[];
}

export interface SecurityPostureItem {
  id: string;
  area: 'web-shield' | 'file-shield' | 'agent-guard' | 'sensors' | 'quarantine';
  label: string;
  status: 'ok' | 'warn' | 'action-needed';
  detail: string;
  actionTab: 'antivirus' | 'webshield' | 'sensors' | 'guard';
  actionLabel: string;
}

// Standard EICAR Anti-Virus Test Signature (built dynamically so repo scanners don't treat source as malware)
export const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

const SEVERITY_ORDER: Record<ThreatSeverity, number> = {
  clean: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

function maxSeverity(a: ThreatSeverity, b: ThreatSeverity): ThreatSeverity {
  return SEVERITY_ORDER[b] > SEVERITY_ORDER[a] ? b : a;
}

function truncateEvidence(snippet: string): string {
  const clean = snippet.replace(/\s+/g, ' ').trim();
  return clean.length > 88 ? `${clean.slice(0, 85)}...` : clean;
}

export function scanContentForThreats(
  filename: string,
  content: string,
  options?: { sensitivity?: HeuristicSensitivity }
): ContentScanResult {
  const name = String(filename || 'unnamed');
  const text = String(content ?? '');
  const sensitivity: HeuristicSensitivity = options?.sensitivity ?? 'standard';
  const findings: ThreatFinding[] = [];
  const lowerName = name.toLowerCase();

  const addFinding = (
    ruleId: string,
    category: ThreatCategory,
    severity: Exclude<ThreatSeverity, 'clean'>,
    title: string,
    detail: string,
    evidence?: string
  ) => {
    findings.push({
      id: `${ruleId}-${findings.length + 1}`,
      ruleId,
      category,
      severity,
      title,
      detail,
      evidence: evidence ? truncateEvidence(evidence) : undefined,
    });
  };

  // 1. EICAR industry-standard test signature
  if (text.includes(EICAR_TEST_SIGNATURE)) {
    addFinding(
      'AV-EICAR-001',
      'signature',
      'critical',
      'EICAR Standard Antivirus Test Signature',
      'Matched the industry-standard non-harmful EICAR verification test string.',
      EICAR_TEST_SIGNATURE
    );
  }

  // 2. Double extension spoofing (e.g. invoice.pdf.exe or archive.jpg.sh)
  if (/\.(pdf|docx?|xlsx?|png|jpe?g|txt|md)\.(exe|scr|bat|cmd|vbs|ps1|sh|msi|hta)$/i.test(lowerName)) {
    addFinding(
      'AV-SPOOF-002',
      'spoofing',
      'high',
      'Double-Extension Executable Masquerading',
      'Filename appends an executable or script extension after a benign document extension.',
      name
    );
  }

  // 3. Obfuscated script loaders
  const evalAtobMatch = text.match(/\beval\s*\(\s*(?:atob|unescape|decodeURIComponent)\s*\([^)]{0,60}/i);
  if (evalAtobMatch) {
    addFinding(
      'AV-OBF-003',
      'obfuscation',
      'high',
      'Encoded Dynamic Code Evaluation',
      'Uses eval() combined with base64/URI decoding, common in dropper payloads.',
      evalAtobMatch[0]
    );
  }

  const newFuncMatch = text.match(/new\s+Function\s*\(\s*['"`]?[\s\S]{0,60}/);
  if (newFuncMatch && (sensitivity === 'strict' || /atob|fromCharCode|charCodeAt/i.test(text))) {
    addFinding(
      'AV-OBF-004',
      'obfuscation',
      'medium',
      'Dynamic Function Constructor Execution',
      'Constructs runtime code dynamically via Function() alongside character decoding.',
      newFuncMatch[0]
    );
  }

  // 4. Reverse shells and pipe-to-shell remote loaders
  const shellPipeMatch = text.match(/(?:curl|wget)\s+[^\n|]{4,120}\|\s*(?:ba)?sh\b/i);
  if (shellPipeMatch) {
    addFinding(
      'AV-SHELL-005',
      'shell',
      'critical',
      'Remote Pipe-to-Shell Loader',
      'Downloads remote payload and pipes directly into a shell interpreter.',
      shellPipeMatch[0]
    );
  }

  const revShellMatch = text.match(/(?:\/dev\/tcp\/[\d.]+\/\d+|nc\s+-e\s+\/bin\/|bash\s+-i\s+>&)/i);
  if (revShellMatch) {
    addFinding(
      'AV-SHELL-006',
      'shell',
      'critical',
      'Reverse Shell Connection Pattern',
      'Contains interactive network shell redirection signature.',
      revShellMatch[0]
    );
  }

  // 5. Embedded Private Key or live secret exposure
  const privKeyMatch = text.match(/-----BEGIN\s+(?:RSA|EC|OPENSSH|PGP|DSA)?\s*PRIVATE KEY-----/);
  if (privKeyMatch) {
    addFinding(
      'AV-CRED-007',
      'credentials',
      'high',
      'Exposed Private Key Material',
      'Contains unencrypted PEM/OpenSSH private key header inside workspace file.',
      privKeyMatch[0]
    );
  }

  const apiKeyMatch = text.match(/\b(?:sk-[a-zA-Z0-9_-]{18,}|AIza[0-9A-Za-z_-]{24,}|ghp_[a-zA-Z0-9]{24,})\b/);
  if (apiKeyMatch) {
    addFinding(
      'AV-CRED-008',
      'credentials',
      'medium',
      'Hardcoded API Secret Token',
      'Detected plain-text API token pattern; consider moving to secure runtime configuration.',
      `${apiKeyMatch[0].slice(0, 10)}...[redacted]`
    );
  }

  // 6. High-risk DOM / XSS injection sinks inside HTML/JS artifacts
  const isCodeOrMarkup = /\.(html?|js|mjs|ts|tsx|jsx|svg)$/i.test(lowerName);
  const xssMatch = text.match(/<script[^>]*>[\s\S]{0,120}?(?:document\.cookie|localStorage\.getItem|eval\()/i);
  if (xssMatch && (isCodeOrMarkup || sensitivity === 'strict')) {
    addFinding(
      'AV-XSS-009',
      'xss',
      'high',
      'Suspicious Inline Script Data Access',
      'Inline <script> accesses browser storage/cookies or invokes eval().',
      xssMatch[0]
    );
  }

  // 7. Strict heuristic: massive hex/charcode payload density
  if (sensitivity === 'strict') {
    const hexEscapes = text.match(/\\x[0-9a-fA-F]{2}/g);
    if (hexEscapes && hexEscapes.length >= 24) {
      addFinding(
        'AV-HEUR-010',
        'heuristic',
        'medium',
        'Dense Hex-Escaped Payload',
        `Detected ${hexEscapes.length} hex escape sequences often used to conceal scripts.`,
        hexEscapes.slice(0, 8).join('')
      );
    }
  }

  let riskLevel: ThreatSeverity = 'clean';
  for (const f of findings) {
    riskLevel = maxSeverity(riskLevel, f.severity);
  }

  return {
    filename: name,
    clean: findings.length === 0,
    riskLevel,
    findings,
    scannedBytes: text.length,
    scannedAt: Date.now(),
  };
}

function normalizeHostList(list: string[]): string[] {
  return list
    .map((item) => item.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter(Boolean);
}

function hostMatchesEntry(host: string, entry: string): boolean {
  const h = host.toLowerCase();
  const e = entry.toLowerCase();
  return h === e || h.endsWith(`.${e}`);
}

const SUSPICIOUS_TLDS = new Set([
  'zip',
  'mov',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'top',
  'click',
  'work',
  'country',
]);

const KNOWN_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

export function evaluateUrlSafety(rawUrl: string, config?: Partial<WebShieldConfig>): UrlSafetyReport {
  const merged: WebShieldConfig = {
    ...DEFAULT_WEB_SHIELD_CONFIG,
    ...config,
    blocklist: config?.blocklist ?? DEFAULT_WEB_SHIELD_CONFIG.blocklist,
    allowlist: config?.allowlist ?? DEFAULT_WEB_SHIELD_CONFIG.allowlist,
  };
  const trimmed = String(rawUrl || '').trim();

  if (!trimmed || trimmed.startsWith('nos://') || trimmed === 'about:blank') {
    return {
      inputUrl: trimmed,
      normalizedUrl: trimmed || 'nos://start',
      host: 'internal',
      scheme: 'nos:',
      verdict: 'safe',
      reasons: [],
      upgradeHttpsUrl: null,
      isInternal: true,
      isAllowlisted: false,
      isBlocklisted: false,
    };
  }

  const lower = trimmed.toLowerCase();
  if (/^(javascript|vbscript|data|file):/i.test(lower)) {
    const scheme = lower.split(':')[0] + ':';
    return {
      inputUrl: trimmed,
      normalizedUrl: trimmed,
      host: '',
      scheme,
      verdict: 'blocked',
      reasons: [`Active or local URL scheme "${scheme}" is blocked by Internet Web Shield.`],
      upgradeHttpsUrl: null,
      isInternal: false,
      isAllowlisted: false,
      isBlocklisted: false,
    };
  }

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      inputUrl: trimmed,
      normalizedUrl: trimmed,
      host: '',
      scheme: 'invalid:',
      verdict: 'blocked',
      reasons: ['Malformed URL syntax failed Web Shield validation.'],
      upgradeHttpsUrl: null,
      isInternal: false,
      isAllowlisted: false,
      isBlocklisted: false,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const scheme = parsed.protocol.toLowerCase();
  const allowlist = normalizeHostList(merged.allowlist);
  const blocklist = normalizeHostList(merged.blocklist);
  const isAllowlisted = allowlist.some((e) => hostMatchesEntry(host, e));
  const isBlocklisted = blocklist.some((e) => hostMatchesEntry(host, e));

  if (isBlocklisted) {
    return {
      inputUrl: trimmed,
      normalizedUrl: parsed.toString(),
      host,
      scheme,
      verdict: 'blocked',
      reasons: [`Host "${host}" matches your custom Web Shield blocklist.`],
      upgradeHttpsUrl: null,
      isInternal: false,
      isAllowlisted,
      isBlocklisted: true,
    };
  }

  if (isAllowlisted) {
    return {
      inputUrl: trimmed,
      normalizedUrl: parsed.toString(),
      host,
      scheme,
      verdict: 'safe',
      reasons: [],
      upgradeHttpsUrl: scheme === 'http:' ? parsed.toString().replace(/^http:/i, 'https:') : null,
      isInternal: false,
      isAllowlisted: true,
      isBlocklisted: false,
    };
  }

  if (!merged.webShieldEnabled) {
    return {
      inputUrl: trimmed,
      normalizedUrl: parsed.toString(),
      host,
      scheme,
      verdict: 'safe',
      reasons: [],
      upgradeHttpsUrl: scheme === 'http:' && !KNOWN_LOCAL_HOSTS.has(host) ? parsed.toString().replace(/^http:/i, 'https:') : null,
      isInternal: false,
      isAllowlisted: false,
      isBlocklisted: false,
    };
  }

  const blockedReasons: string[] = [];
  const cautionReasons: string[] = [];

  if (parsed.username || parsed.password) {
    blockedReasons.push('URL contains embedded "@credentials", a common destination spoofing trick.');
  }

  if (host.includes('xn--')) {
    blockedReasons.push('Internationalized Punycode domain (xn--) detected — verify against IDN homograph phishing.');
  }

  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) && !KNOWN_LOCAL_HOSTS.has(host)) {
    cautionReasons.push('Direct IPv4 host address without verified domain identity.');
  }

  const tld = host.split('.').pop() || '';
  if (SUSPICIOUS_TLDS.has(tld)) {
    cautionReasons.push(`High-abuse top-level domain (.${tld}) flagged by Web Shield heuristics.`);
  }

  if (/(login|signin|verify|wallet|seed-phrase|account-update)/i.test(host) && !/(google|github|microsoft|apple)\.com$/i.test(host)) {
    cautionReasons.push('Hostname mimics authentication or financial credential keywords.');
  }

  const isLocal = KNOWN_LOCAL_HOSTS.has(host);
  const upgradeHttpsUrl =
    scheme === 'http:' && !isLocal ? parsed.toString().replace(/^http:/i, 'https:') : null;

  if (scheme === 'http:' && !isLocal) {
    cautionReasons.push('Unencrypted HTTP connection — upgrade to HTTPS recommended.');
  }

  const verdict: UrlSafetyReport['verdict'] =
    blockedReasons.length > 0 ? 'blocked' : cautionReasons.length > 0 ? 'caution' : 'safe';

  return {
    inputUrl: trimmed,
    normalizedUrl: parsed.toString(),
    host,
    scheme,
    verdict,
    reasons: [...blockedReasons, ...cautionReasons],
    upgradeHttpsUrl,
    isInternal: false,
    isAllowlisted: false,
    isBlocklisted: false,
  };
}

const ELEVATED_CAPS = new Set(['vfs:write', 'network', 'clipboard', 'location', 'pwa:wrap', 'system:power']);

export function auditWrappedPackage(pkg: WrappedAppAuditInput): AppCapabilityAuditResult {
  const highRiskCapabilities = pkg.capabilities.filter((cap) => ELEVATED_CAPS.has(cap));
  const notes: string[] = [];

  if (pkg.mode === 'url' && pkg.url) {
    const urlReport = evaluateUrlSafety(pkg.url);
    if (urlReport.verdict !== 'safe') {
      notes.push(...urlReport.reasons);
    }
  }
  if (pkg.mode === 'html' && pkg.html) {
    const scan = scanContentForThreats(`${pkg.id}.html`, pkg.html);
    for (const f of scan.findings) {
      notes.push(`${f.title} (${f.severity})`);
    }
  }
  if (highRiskCapabilities.length >= 3) {
    notes.push(`Requests ${highRiskCapabilities.length} elevated capabilities (${highRiskCapabilities.join(', ')}).`);
  }

  const riskLevel: AppCapabilityAuditResult['riskLevel'] =
    notes.some((n) => /critical|blocked|script|private key/i.test(n)) || highRiskCapabilities.length >= 4
      ? 'high'
      : highRiskCapabilities.length >= 2 || notes.length > 0
        ? 'medium'
        : 'low';

  return {
    appId: pkg.id,
    appName: pkg.name,
    riskLevel,
    highRiskCapabilities,
    notes,
  };
}

export function evaluateSecurityPosture(input: {
  webShieldEnabled: boolean;
  fileShieldEnabled: boolean;
  agentSafeMode: boolean;
  redactSecrets: boolean;
  quarantineCount: number;
  lastScanAt: number | null;
  lastScanThreats: number;
}): SecurityPostureItem[] {
  const items: SecurityPostureItem[] = [
    {
      id: 'posture-web-shield',
      area: 'web-shield',
      label: 'Internet Web Shield',
      status: input.webShieldEnabled ? 'ok' : 'action-needed',
      detail: input.webShieldEnabled
        ? 'Blocking dangerous schemes, Punycode spoofing, and unsafe domains in Browser.'
        : 'Web Shield is disabled — external URLs are not inspected before navigation.',
      actionTab: 'webshield',
      actionLabel: input.webShieldEnabled ? 'Manage rules' : 'Enable Web Shield',
    },
    {
      id: 'posture-file-shield',
      area: 'file-shield',
      label: 'Real-Time File & Content Guard',
      status: !input.fileShieldEnabled
        ? 'action-needed'
        : input.lastScanThreats > 0
          ? 'warn'
          : input.lastScanAt
            ? 'ok'
            : 'warn',
      detail: !input.fileShieldEnabled
        ? 'File Shield is paused.'
        : input.lastScanThreats > 0
          ? `${input.lastScanThreats} unquarantined finding(s) detected in last workspace scan.`
          : input.lastScanAt
            ? `Clean workspace verified (${new Date(input.lastScanAt).toLocaleTimeString()}).`
            : 'Run a Quick or Deep Scan to baseline your VFS home workspace.',
      actionTab: 'antivirus',
      actionLabel: input.lastScanThreats > 0 ? 'Review threats' : 'Open Scanner',
    },
    {
      id: 'posture-agent-guard',
      area: 'agent-guard',
      label: 'Agent Guard & Secret Redaction',
      status: input.agentSafeMode && input.redactSecrets ? 'ok' : 'warn',
      detail:
        input.agentSafeMode && input.redactSecrets
          ? 'Read-only safe mode & credential redaction active for MCP/workflow tools.'
          : 'Enable Read-Only Safe Mode or Secret Redaction to harden automated tool runs.',
      actionTab: 'guard',
      actionLabel: 'Configure Guard',
    },
    {
      id: 'posture-quarantine',
      area: 'quarantine',
      label: 'Quarantine Vault Isolation',
      status: input.quarantineCount > 0 ? 'warn' : 'ok',
      detail:
        input.quarantineCount > 0
          ? `${input.quarantineCount} isolated artifact(s) held in encrypted VFS quarantine.`
          : 'No active artifacts isolated in Quarantine Vault.',
      actionTab: 'antivirus',
      actionLabel: 'Inspect Vault',
    },
  ];
  return items;
}
