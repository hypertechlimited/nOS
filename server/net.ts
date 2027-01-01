import dns from 'node:dns/promises';
import net from 'node:net';

export interface ExternalProxyRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface ExternalProxyResponse {
  ok: boolean;
  status: number;
  statusText: string;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  elapsedMs: number;
}

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'cookie',
  'authorization',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'origin',
  'referer',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'set-cookie2',
  'connection',
  'keep-alive',
  'transfer-encoding',
]);

const MAX_REQUEST_BODY_BYTES = 256 * 1024; // 256 KB
const MAX_RESPONSE_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 8000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 12000;

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    val = (val << 8) | num;
  }
  return val >>> 0;
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private,
 * link-local, CGNAT, multicast, or unspecified/reserved ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/%.+$/, '');
  const version = net.isIP(ip);
  if (version === 0) return true;

  if (version === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    const inRange = (cidrBase: number, prefix: number) => {
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      return (n & mask) === (cidrBase & mask);
    };
    return (
      inRange(0x00000000, 8) || // 0.0.0.0/8 (unspecified/current network)
      inRange(0x0a000000, 8) || // 10.0.0.0/8 (RFC1918)
      inRange(0x64400000, 10) || // 100.64.0.0/10 (CGNAT)
      inRange(0x7f000000, 8) || // 127.0.0.0/8 (loopback)
      inRange(0xa9fe0000, 16) || // 169.254.0.0/16 (link-local & cloud metadata)
      inRange(0xac100000, 12) || // 172.16.0.0/12 (RFC1918)
      inRange(0xc0000000, 24) || // 192.0.0.0/24 (IETF protocol assignments)
      inRange(0xc0000200, 24) || // 192.0.2.0/24 (TEST-NET-1)
      inRange(0xc0a80000, 16) || // 192.168.0.0/16 (RFC1918)
      inRange(0xc6120000, 15) || // 198.18.0.0/15 (benchmarking)
      inRange(0xc6336400, 24) || // 198.51.100.0/24 (TEST-NET-2)
      inRange(0xcb007100, 24) || // 203.0.113.0/24 (TEST-NET-3)
      inRange(0xe0000000, 4) // 224.0.0.0/4 (multicast & reserved)
    );
  }

  // IPv6 checks
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mappedV4 = ip.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIp(mappedV4);
    }
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(ip) || /^f[cd][0-9a-f]{0,2}$/.test(ip)) return true; // fc00::/7 ULA
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // fe80::/10 link-local
  if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // ff00::/8 multicast
  if (ip.startsWith('64:ff9b:')) return true; // 64:ff9b::/96 NAT64
  if (ip.startsWith('100::')) return true; // 100::/64 discard prefix
  if (ip.startsWith('2001:db8:')) return true; // 2001:db8::/32 documentation
  return false;
}

/**
 * Validates that a user-supplied URL is a safe public http/https URL without
 * embedded credentials, localhost, or private/link-local targets.
 */
export function validateExternalUrl(rawUrl: unknown): URL {
  if (typeof rawUrl !== 'string') {
    throw new Error('URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('URL is empty or exceeds maximum length.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('URL hostname is required.');
  }
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error('Access to local or internal hostnames is blocked.');
  }

  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    throw new Error('Access to private, loopback, or reserved IP addresses is blocked.');
  }

  return parsed;
}

export function sanitizeProxyMethod(rawMethod: unknown): string {
  const method = String(rawMethod || 'GET').trim().toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`HTTP method "${method}" is not allowed.`);
  }
  return method;
}

export function sanitizeProxyHeaders(rawHeaders: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    return out;
  }
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(rawHeaders as Record<string, unknown>)) {
    if (count >= 24) break;
    const key = rawKey.trim();
    const lower = key.toLowerCase();
    if (!/^[a-z0-9-]+$/i.test(key)) continue;
    if (
      STRIPPED_REQUEST_HEADERS.has(lower) ||
      lower.startsWith('proxy-') ||
      lower.startsWith('sec-') ||
      lower.startsWith('x-forwarded-')
    ) {
      continue;
    }
    const val = String(rawVal ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (val.length > 2048) continue;
    out[key] = val;
    count += 1;
  }
  return out;
}

async function assertPublicDnsResolution(hostname: string): Promise<void> {
  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Target IP address is private or reserved.');
    }
    return;
  }
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`Unable to resolve host "${hostname}".`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Host "${hostname}" resolved to a blocked private or internal address.`);
    }
  }
}

async function readBoundedResponseText(res: Response): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) {
    return { text: '', truncated: false };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > MAX_RESPONSE_BODY_BYTES) {
        const remaining = MAX_RESPONSE_BODY_BYTES - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
    truncated,
  };
}

export async function proxyExternalRequest(input: ExternalProxyRequest): Promise<ExternalProxyResponse> {
  const started = Date.now();
  let currentUrl = validateExternalUrl(input.url);
  const method = sanitizeProxyMethod(input.method);
  const reqHeaders = sanitizeProxyHeaders(input.headers);
  if (!reqHeaders['Accept'] && !reqHeaders['accept']) {
    reqHeaders['Accept'] = 'application/json, text/plain, */*';
  }

  let bodyStr: string | undefined;
  if (input.body !== undefined && input.body !== null && method !== 'GET' && method !== 'HEAD') {
    bodyStr = typeof input.body === 'string' ? input.body : JSON.stringify(input.body);
    if (Buffer.byteLength(bodyStr, 'utf8') > MAX_REQUEST_BODY_BYTES) {
      throw new Error('Request body exceeds 256 KB limit.');
    }
  }

  const rawTimeout = Number(input.timeoutMs);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, rawTimeout))
    : DEFAULT_TIMEOUT_MS;
  let activeHeaders: Record<string, string> = { ...reqHeaders };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const host = currentUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    await assertPublicDnsResolution(host);

    const res = await fetch(currentUrl.toString(), {
      method: hop > 0 && resNeedsGet(method) ? 'GET' : method,
      headers: activeHeaders,
      body: hop === 0 ? bodyStr : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      if (hop === MAX_REDIRECTS) {
        throw new Error('Too many HTTP redirects.');
      }
      const nextUrl = new URL(location, currentUrl);
      const validatedNext = validateExternalUrl(nextUrl.toString());
      if (validatedNext.origin !== currentUrl.origin) {
        // Drop caller-supplied custom headers when redirecting to a different origin
        activeHeaders = { Accept: activeHeaders['Accept'] || activeHeaders['accept'] || 'application/json, text/plain, */*' };
      }
      currentUrl = validatedNext;
      continue;
    }

    const resHeaders: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        resHeaders[key] = value;
      }
    });

    const { text, truncated } = method === 'HEAD' ? { text: '', truncated: false } : await readBoundedResponseText(res);
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      finalUrl: currentUrl.toString(),
      headers: resHeaders,
      body: text,
      truncated,
      elapsedMs: Date.now() - started,
    };
  }

  throw new Error('Redirect loop detected.');
}

function resNeedsGet(method: string): boolean {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}
