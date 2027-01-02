import type { SandboxCapability } from '../../core/pluginSandbox.ts';
import type { VirtualProjectFile } from './atomProjects.ts';

/**
 * Modular IDE Extension & LSP Adapter Protocol for nOS Dev Studio.
 *
 * Keeps the editor thin (zero Electron bloat) while allowing external language servers,
 * native Rust/C11 compilers, formatters, and preview runners to attach safely behind
 * `SandboxRpcGate` and Tauri v2 `tokio` channels.
 */
export type IdeExtensionKind = 'lsp' | 'formatter' | 'task-runner' | 'preview' | 'vcs';

export interface IdeExtensionDescriptor {
  id: string;
  name: string;
  kind: IdeExtensionKind;
  languages: string[];
  transport: 'in-process' | 'web-worker' | 'tauri-stdio-channel' | 'hald-pty';
  capabilities: SandboxCapability[];
  status: 'built-in' | 'ready-native' | 'planned';
  summary: string;
}

export const STUDIO_EXTENSION_REGISTRY: IdeExtensionDescriptor[] = [
  {
    id: 'nos.diagnostics.lite',
    name: 'Lightweight Syntax Checker',
    kind: 'lsp',
    languages: ['html', 'css', 'javascript', 'typescript', 'json'],
    transport: 'in-process',
    capabilities: ['vfs:read'],
    status: 'built-in',
    summary: 'Zero-latency bracket, JSON, and basic JS/TS checks inside the browser thread.',
  },
  {
    id: 'nos.formatter.json',
    name: 'JSON Pretty Formatter',
    kind: 'formatter',
    languages: ['json'],
    transport: 'in-process',
    capabilities: ['vfs:read', 'vfs:write'],
    status: 'built-in',
    summary: 'Deterministic 2-space formatting with validation guard.',
  },
  {
    id: 'nos.preview.sandbox',
    name: 'nOS SDK Sandbox Preview',
    kind: 'preview',
    languages: ['html', 'css', 'javascript'],
    transport: 'web-worker',
    capabilities: ['notify:send'],
    status: 'built-in',
    summary: 'Nonce-authenticated iframe runner gated by SandboxRpcGate.',
  },
  {
    id: 'nos.lsp.native-bridge',
    name: 'Native LSP Bridge (rust-analyzer, clangd, pyright)',
    kind: 'lsp',
    languages: ['rust', 'c', 'cpp', 'python', 'typescript', 'go', 'zig'],
    transport: 'tauri-stdio-channel',
    capabilities: ['vfs:read', 'hal:read'],
    status: 'ready-native',
    summary: 'Streams JSON-RPC LSP frames over Tauri v2 async tokio channels without Node.js overhead.',
  },
  {
    id: 'nos.task.hald-runner',
    name: 'Native Build & Test Runner',
    kind: 'task-runner',
    languages: ['rust', 'c', 'shell', 'typescript'],
    transport: 'hald-pty',
    capabilities: ['vfs:read', 'vfs:write', 'hal:read'],
    status: 'ready-native',
    summary: 'Executes cargo/make/npm builds inside an isolated C11 nos-hald PTY session.',
  },
  {
    id: 'nos.vcs.git-adapter',
    name: 'Git & Patch Adapter',
    kind: 'vcs',
    languages: ['*'],
    transport: 'tauri-stdio-channel',
    capabilities: ['vfs:read', 'vfs:write'],
    status: 'planned',
    summary: 'Unified diff staging, branch inspection, and commit signing via OS keychain.',
  },
];

export interface ProjectSearchHit {
  path: string;
  line: number;
  column: number;
  preview: string;
}

/**
 * Case-insensitive literal search across all workspace files (safe, zero ReDoS risk).
 */
export function searchProjectFiles(
  files: Pick<VirtualProjectFile, 'path' | 'content'>[],
  query: string,
  maxHits = 80
): ProjectSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const hits: ProjectSearchHit[] = [];
  for (const file of files) {
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      const idx = lineText.toLowerCase().indexOf(needle);
      if (idx >= 0) {
        hits.push({
          path: file.path,
          line: i + 1,
          column: idx + 1,
          preview: lineText.trim().slice(0, 140),
        });
        if (hits.length >= maxHits) return hits;
      }
    }
  }
  return hits;
}
