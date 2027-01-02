/**
 * Capability-checked RPC validator for sandboxed plugins, Web Workers, and agents.
 *
 * Enforces hard boundary checks *before* dispatching any host action:
 * 1. Valid envelope shape (`protocol`, `id`, `capability`, `method`, `params`)
 * 2. Explicit capability grant lookup (deny-by-default)
 * 3. Optional origin allowlist check (for iframe postMessage hosts)
 * 4. Payload size ceiling to prevent memory exhaustion / DoS
 * 5. Per-plugin sliding-window rate limit
 */

export type SandboxCapability =
  | 'vfs:read'
  | 'vfs:write'
  | 'notify:send'
  | 'clipboard:read'
  | 'clipboard:write'
  | 'llm:invoke'
  | 'hal:read'
  | 'net:fetch';

export interface SandboxRpcRequest {
  protocol: 'nos-rpc-v1';
  id: string;
  pluginId: string;
  capability: SandboxCapability;
  method: string;
  params?: Record<string, unknown>;
}

export interface SandboxPolicy {
  pluginId: string;
  grantedCapabilities: ReadonlySet<SandboxCapability> | SandboxCapability[];
  allowedOrigins?: string[];
  maxPayloadBytes?: number;
  maxRequestsPerMinute?: number;
}

export type SandboxValidationResult =
  | { ok: true; request: SandboxRpcRequest }
  | { ok: false; code: 'INVALID_MESSAGE' | 'ORIGIN_DENIED' | 'CAPABILITY_DENIED' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED'; reason: string };

const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;
const DEFAULT_MAX_RPM = 60;
const WINDOW_MS = 60_000;

export class SandboxRpcGate {
  private readonly timestamps = new Map<string, number[]>();

  validate(
    raw: unknown,
    policy: SandboxPolicy,
    opts?: { origin?: string; nowMs?: number }
  ): SandboxValidationResult {
    // 1. Origin allowlist (when supplied by postMessage event.origin)
    if (policy.allowedOrigins && policy.allowedOrigins.length > 0 && opts?.origin !== undefined) {
      if (!policy.allowedOrigins.includes(opts.origin)) {
        return {
          ok: false,
          code: 'ORIGIN_DENIED',
          reason: `Origin "${opts.origin}" is not allowed for plugin "${policy.pluginId}".`,
        };
      }
    }

    // 2. Shape check
    if (!raw || typeof raw !== 'object') {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC message must be an object.' };
    }
    const msg = raw as Partial<SandboxRpcRequest>;
    if (msg.protocol !== 'nos-rpc-v1') {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'Unsupported RPC protocol.' };
    }
    if (typeof msg.id !== 'string' || !msg.id.trim()) {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC request requires a non-empty id.' };
    }
    if (typeof msg.capability !== 'string' || !msg.capability.trim()) {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC request requires a capability.' };
    }
    if (typeof msg.method !== 'string' || !msg.method.trim()) {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC request requires a method name.' };
    }
    if (msg.pluginId !== policy.pluginId) {
      return { ok: false, code: 'CAPABILITY_DENIED', reason: 'Plugin ID mismatch.' };
    }

    // 3. Payload size cap
    const maxBytes = policy.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    try {
      const encodedLen = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
      if (encodedLen > maxBytes) {
        return {
          ok: false,
          code: 'PAYLOAD_TOO_LARGE',
          reason: `RPC payload (${encodedLen} bytes) exceeds cap of ${maxBytes} bytes.`,
        };
      }
    } catch {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC payload is not JSON-serializable.' };
    }

    // 4. Deny-by-default capability grant check
    const grants =
      policy.grantedCapabilities instanceof Set
        ? policy.grantedCapabilities
        : new Set(policy.grantedCapabilities);
    if (!grants.has(msg.capability as SandboxCapability)) {
      return {
        ok: false,
        code: 'CAPABILITY_DENIED',
        reason: `Plugin "${policy.pluginId}" lacks capability "${msg.capability}".`,
      };
    }

    // 5. Sliding-window rate limit
    const now = opts?.nowMs ?? Date.now();
    const limit = policy.maxRequestsPerMinute ?? DEFAULT_MAX_RPM;
    const prev = (this.timestamps.get(policy.pluginId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (prev.length >= limit) {
      this.timestamps.set(policy.pluginId, prev);
      return {
        ok: false,
        code: 'RATE_LIMITED',
        reason: `Plugin "${policy.pluginId}" exceeded ${limit} RPC requests per minute.`,
      };
    }
    prev.push(now);
    this.timestamps.set(policy.pluginId, prev);

    return {
      ok: true,
      request: {
        protocol: 'nos-rpc-v1',
        id: msg.id,
        pluginId: policy.pluginId,
        capability: msg.capability as SandboxCapability,
        method: msg.method,
        params: msg.params && typeof msg.params === 'object' ? msg.params : undefined,
      },
    };
  }

  /**
   * Traffic-level gate for the unified SDK dispatcher, which speaks
   * JSON-RPC 2.0 / `__nosSdk` envelopes rather than `nos-rpc-v1`.
   * Enforces the same origin, payload-size, and rate-limit rules without
   * requiring the legacy envelope; capability + consent checks stay in
   * `handleNosSdkRequest`. Returns null when the traffic is admissible.
   */
  checkTraffic(
    raw: unknown,
    policy: SandboxPolicy,
    opts?: { origin?: string; nowMs?: number }
  ): SandboxValidationResult | null {
    // 1. Origin allowlist (when supplied by the host, e.g. iframe postMessage)
    if (policy.allowedOrigins && policy.allowedOrigins.length > 0 && opts?.origin !== undefined) {
      if (!policy.allowedOrigins.includes(opts.origin)) {
        return {
          ok: false,
          code: 'ORIGIN_DENIED',
          reason: `Origin "${opts.origin}" is not allowed for plugin "${policy.pluginId}".`,
        };
      }
    }

    // 2. Payload size cap
    const maxBytes = policy.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    try {
      const encodedLen = new TextEncoder().encode(JSON.stringify(raw) ?? '').byteLength;
      if (encodedLen > maxBytes) {
        return {
          ok: false,
          code: 'PAYLOAD_TOO_LARGE',
          reason: `RPC payload (${encodedLen} bytes) exceeds cap of ${maxBytes} bytes.`,
        };
      }
    } catch {
      return { ok: false, code: 'INVALID_MESSAGE', reason: 'RPC payload is not JSON-serializable.' };
    }

    // 3. Sliding-window rate limit
    const now = opts?.nowMs ?? Date.now();
    const limit = policy.maxRequestsPerMinute ?? DEFAULT_MAX_RPM;
    const prev = (this.timestamps.get(policy.pluginId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (prev.length >= limit) {
      this.timestamps.set(policy.pluginId, prev);
      return {
        ok: false,
        code: 'RATE_LIMITED',
        reason: `Plugin "${policy.pluginId}" exceeded ${limit} RPC requests per minute.`,
      };
    }
    prev.push(now);
    this.timestamps.set(policy.pluginId, prev);

    return null;
  }

  reset(pluginId?: string): void {
    if (pluginId) this.timestamps.delete(pluginId);
    else this.timestamps.clear();
  }
}
