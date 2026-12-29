import type { SyncDiffItem, SyncFileMeta } from '../types/os';

export type ConflictPolicy = 'newer' | 'local' | 'remote';

export interface SyncPlanOptions {
  policy: ConflictPolicy;
  propagateDeletes: boolean;
  /** Baseline hashes recorded at the end of the previous successful sync */
  baseline: Record<string, string>;
}

/**
 * Pure deterministic 3-way diff planner comparing OPFS (local), home:/OPFS_Sync (remote),
 * and the previous sync baseline. Safe to run in Web Worker, browser, or Node unit tests.
 */
export function computeSyncDiff(
  localFiles: SyncFileMeta[],
  remoteFiles: SyncFileMeta[],
  options: SyncPlanOptions
): SyncDiffItem[] {
  const localMap = new Map<string, SyncFileMeta>();
  const remoteMap = new Map<string, SyncFileMeta>();
  for (const f of localFiles) localMap.set(f.relPath, f);
  for (const f of remoteFiles) remoteMap.set(f.relPath, f);

  const allPaths = Array.from(
    new Set([...localMap.keys(), ...remoteMap.keys(), ...Object.keys(options.baseline)])
  ).sort();

  const items: SyncDiffItem[] = [];

  for (const relPath of allPaths) {
    const local = localMap.get(relPath);
    const remote = remoteMap.get(relPath);
    const baseHash = options.baseline[relPath];

    // Both missing (already deleted on both sides)
    if (!local && !remote) continue;

    // Only on local
    if (local && !remote) {
      if (baseHash && baseHash === local.hash && options.propagateDeletes) {
        items.push({ relPath, action: 'delete-local', reason: 'Deleted remotely', local });
      } else {
        items.push({ relPath, action: 'push', reason: baseHash ? 'Modified locally after remote delete' : 'New local file', local });
      }
      continue;
    }

    // Only on remote
    if (!local && remote) {
      if (baseHash && baseHash === remote.hash && options.propagateDeletes) {
        items.push({ relPath, action: 'delete-remote', reason: 'Deleted locally', remote });
      } else {
        items.push({ relPath, action: 'pull', reason: baseHash ? 'Modified remotely after local delete' : 'New server file', remote });
      }
      continue;
    }

    // Present on both sides
    if (local && remote) {
      if (local.hash === remote.hash) {
        items.push({ relPath, action: 'equal', reason: 'Up to date', local, remote });
        continue;
      }

      const localChanged = !baseHash || local.hash !== baseHash;
      const remoteChanged = !baseHash || remote.hash !== baseHash;

      if (localChanged && !remoteChanged) {
        items.push({ relPath, action: 'push', reason: 'Updated locally', local, remote });
      } else if (!localChanged && remoteChanged) {
        items.push({ relPath, action: 'pull', reason: 'Updated on server', local, remote });
      } else {
        // Genuine conflict — apply chosen policy
        if (options.policy === 'local') {
          items.push({ relPath, action: 'push', reason: 'Conflict resolved (keep local)', local, remote });
        } else if (options.policy === 'remote') {
          items.push({ relPath, action: 'pull', reason: 'Conflict resolved (keep server)', local, remote });
        } else if (local.mtime >= remote.mtime) {
          items.push({ relPath, action: 'push', reason: 'Conflict resolved (local is newer)', local, remote });
        } else {
          items.push({ relPath, action: 'pull', reason: 'Conflict resolved (server is newer)', local, remote });
        }
      }
    }
  }

  return items;
}
