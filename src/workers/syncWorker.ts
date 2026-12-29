import { computeSyncDiff, type ConflictPolicy } from '../lib/syncLogic';
import type { SyncFileMeta } from '../types/os';

interface CacheEntry {
  size: number;
  mtime: number;
  hash: string;
}

const hashCache = new Map<string, CacheEntry>();

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  try {
    if (msg.type === 'hash') {
      const { id, cacheKey, size, mtime, buffer } = msg as {
        id: number;
        cacheKey: string;
        size: number;
        mtime: number;
        buffer?: ArrayBuffer;
      };

      const cached = hashCache.get(cacheKey);
      if (cached && cached.size === size && cached.mtime === mtime) {
        self.postMessage({ id, ok: true, hash: cached.hash, cacheHit: true });
        return;
      }

      if (!buffer) {
        self.postMessage({ id, ok: true, hash: null, cacheHit: false });
        return;
      }

      const hash = await sha256Hex(buffer);
      hashCache.set(cacheKey, { size, mtime, hash });
      self.postMessage({ id, ok: true, hash, cacheHit: false });
      return;
    }

    if (msg.type === 'diff') {
      const { id, localFiles, remoteFiles, policy, propagateDeletes, baseline } = msg as {
        id: number;
        localFiles: SyncFileMeta[];
        remoteFiles: SyncFileMeta[];
        policy: ConflictPolicy;
        propagateDeletes: boolean;
        baseline: Record<string, string>;
      };
      const items = computeSyncDiff(localFiles, remoteFiles, {
        policy,
        propagateDeletes,
        baseline,
      });
      self.postMessage({ id, ok: true, items });
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker error',
    });
  }
};
