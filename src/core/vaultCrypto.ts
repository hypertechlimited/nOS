/**
 * Encrypted local secret vault powered by Web Crypto (PBKDF2-SHA256 + AES-GCM-256).
 * Works identically in browsers and Node.js 22+ (`globalThis.crypto.subtle`).
 *
 * Security notes:
 * - Passphrase is never persisted; only derived keys are held in memory while unlocked.
 * - Each encryption generates a fresh 16-byte salt (when deriving) and 12-byte random IV.
 * - Plaintext secrets (e.g., BYOK LLM API keys) should only be stored as `EncryptedEnvelope`.
 */

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ctB64: string;
}

const DEFAULT_ITERATIONS = 120_000;

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto API is unavailable in this environment.');
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export async function deriveVaultKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_ITERATIONS
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new Error('Vault passphrase cannot be empty.');
  }
  const subtle = getSubtle();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptSecret(
  plaintext: string,
  passphrase: string,
  iterations = DEFAULT_ITERATIONS
): Promise<EncryptedEnvelope> {
  if (!plaintext) {
    throw new Error('Cannot encrypt an empty secret.');
  }
  const subtle = getSubtle();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveVaultKey(passphrase, salt, iterations);
  const encoder = new TextEncoder();
  const ctBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoder.encode(plaintext))
  );

  return {
    v: 1,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ctB64: bytesToBase64(new Uint8Array(ctBuf)),
  };
}

export async function decryptSecret(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<string> {
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'AES-GCM' || envelope.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Unsupported or malformed encrypted envelope.');
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ct = base64ToBytes(envelope.ctB64);

  const key = await deriveVaultKey(passphrase, salt, envelope.iterations);
  try {
    const ptBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ct)
    );
    return new TextDecoder().decode(ptBuf);
  } catch {
    throw new Error('Unable to decrypt secret. Wrong passphrase or corrupted data.');
  }
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<EncryptedEnvelope>;
  return (
    v.v === 1 &&
    v.alg === 'AES-GCM' &&
    v.kdf === 'PBKDF2-SHA256' &&
    typeof v.iterations === 'number' &&
    typeof v.saltB64 === 'string' &&
    typeof v.ivB64 === 'string' &&
    typeof v.ctB64 === 'string'
  );
}
