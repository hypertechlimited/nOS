import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Columns2, Copy, Cpu, Terminal as TermIcon } from 'lucide-react';
import { apiFetch, formatBytes } from '../lib/api';
import { APP_REGISTRY, findAppForFile } from '../lib/apps';
import { evaluateUrlSafety } from '../lib/securityScanner';
import { THEME_IDS } from '../lib/themes';
import { isStaticMode } from '../lib/staticMode';
import { clampWorkspaceIndex } from '../lib/windowManager';
import { antivirusService } from '../services/antivirusService';
import { clipboardService } from '../services/clipboardService';
import { platformHal } from '../services/hal';
import { nativeKernel } from '../services/kernel';
import { realtimeClient } from '../services/realtimeClient';
import {
  isNativePtyChannelAvailable,
  openNativePtyStream,
  type NativePtyStreamHandle,
} from '../lib/runtimeAdapter';
import {
  getScheme,
  joinVfsPath,
  parentVfsPath,
  vfsCopy,
  vfsDelete,
  vfsGetStorageUsage,
  vfsList,
  vfsMkdir,
  vfsMoveToTrash,
  vfsReadText,
  vfsRename,
  vfsSearch,
  vfsStat,
  vfsWriteText,
} from '../lib/vfs';
import { loadWasmMath } from '../lib/wasm';
import type {
  AppId,
  AppRuntimeProps,
  NativeServiceId,
  ServerMetricsResponse,
  ThemeId,
} from '../types/os';

interface Line {
  id: number;
  kind: 'cmd' | 'out' | 'err' | 'sys';
  text: string;
}

const COMMANDS = [
  'help',
  'clear',
  'pwd',
  'whoami',
  'date',
  'uptime',
  'echo',
  'ls',
  'cd',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'find',
  'df',
  'touch',
  'mkdir',
  'cp',
  'mv',
  'rm',
  'stat',
  'edit',
  'ps',
  'top',
  'kill',
  'service',
  'hal',
  'clip',
  'wasm',
  'theme',
  'open',
  'gpu',
  'runtime',
  'sysinfo',
  'scan',
  'shield',
  'workspace',
  'tiling',
];

const THEMES: ThemeId[] = THEME_IDS;

const RUNTIME_MATRIX = [
  {
    name: 'WebContainers',
    coi: 'Required (COOP + COEP)',
    runtime: 'Node.js in-browser via Service Worker + SAB',
    bestFor: 'Full npm dev servers, Vite, test suites inside nOS',
  },
  {
    name: 'CheerpX',
    coi: 'Required (COOP + COEP)',
    runtime: 'x86-to-WASM Linux VM + virtual block disk',
    bestFor: 'Native Python, C/C++, bash & Debian packages',
  },
  {
    name: 'v86',
    coi: 'Optional (faster w/ SAB)',
    runtime: 'Emulated x86 PC (BIOS/ISO boot)',
    bestFor: 'Booting lightweight Alpine/FreeDOS images',
  },
];

function splitShellArgs(raw: string): string[] {
  return raw.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((s) => s.replace(/^"|"$/g, '')) || [];
}

function commonPrefix(items: string[]): string {
  if (items.length === 0) return '';
  let prefix = items[0];
  for (let i = 1; i < items.length; i += 1) {
    while (!items[i].startsWith(prefix) && prefix.length > 0) {
      prefix = prefix.slice(0, -1);
    }
  }
  return prefix;
}

function stripAnsiControl(raw: string): string {
  // Strip CSI/OSC ANSI escape codes cleanly in TypeScript (no regex literals in templates)
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const code = raw.charCodeAt(i);
    if (code === 27) {
      const next = raw[i + 1];
      if (next === '[') {
        i += 2;
        while (i < raw.length && !(raw.charCodeAt(i) >= 0x40 && raw.charCodeAt(i) <= 0x7e)) {
          i += 1;
        }
        i += 1;
        continue;
      }
      if (next === ']') {
        i += 2;
        while (i < raw.length && raw.charCodeAt(i) !== 7 && !(raw[i] === '\x1b' && raw[i + 1] === '\\')) {
          i += 1;
        }
        if (raw[i] === '\x1b') i += 2;
        else i += 1;
        continue;
      }
    }
    if (code === 13) {
      i += 1;
      continue;
    }
    out += raw[i];
    i += 1;
  }
  return out;
}

export const TerminalApp: React.FC<AppRuntimeProps> = ({
  isFocused,
  args,
  user,
  settings,
  layoutMode,
  openApp,
  updateSettings,
  notify,
  windowManager,
}) => {
  const isMobile = layoutMode === 'mobile';
  const [tab, setTab] = useState<'shell' | 'pty' | 'runtime'>('shell');
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitRatio, setSplitRatio] = useState(62);
  const [copied, setCopied] = useState(false);
  const [ptyId, setPtyId] = useState<number | null>(null);
  const [ptyPid, setPtyPid] = useState<number | null>(null);
  const [ptyStatus, setPtyStatus] = useState<'idle' | 'connecting' | 'active' | 'exited' | 'error'>('idle');
  const [ptyError, setPtyError] = useState<string | null>(null);
  const [ptyBuffer, setPtyBuffer] = useState<string>('Connect to launch a real POSIX shell (openpty + C11 epoll daemon)...\n');
  const [ptyInput, setPtyInput] = useState<string>('');
  const ptyOutputRef = useRef<HTMLDivElement | null>(null);
  const ptyInputRef = useRef<HTMLInputElement | null>(null);
  const ptyIdRef = useRef<number | null>(null);
  const nativePtyRef = useRef<NativePtyStreamHandle | null>(null);
  const [cwd, setCwd] = useState(() => (args?.path && /^(home|opfs|local):/.test(args.path) ? args.path : 'home:/'));
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [topActive, setTopActive] = useState(false);
  const [topSnapshot, setTopSnapshot] = useState<ServerMetricsResponse | null>(null);
  const [lines, setLines] = useState<Line[]>([
    { id: 1, kind: 'sys', text: `nOS Shell — signed in as @${user.username}` },
    {
      id: 2,
      kind: 'sys',
      text: 'Type "help" for commands. Supports > / >> redirection, Tab autocomplete, Ctrl+L clear, Ctrl+C cancel.',
    },
  ]);

  const seq = useRef(3);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const splitWrapRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitRef = useRef(false);

  useEffect(() => {
    const el = outputRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines, tab]);

  useEffect(() => {
    if (isFocused && (tab === 'shell' || splitOpen)) {
      const raf = requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isFocused, tab, splitOpen]);

  useEffect(() => {
    if (!topActive) return;
    let alive = true;
    const poll = async () => {
      try {
        const data = await apiFetch<ServerMetricsResponse>('/api/system/metrics');
        if (alive) setTopSnapshot(data);
      } catch {
        // ignore transient error
      }
    };
    poll();
    const timer = window.setInterval(poll, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [topActive]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingSplitRef.current || !splitWrapRef.current) return;
      const rect = splitWrapRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.max(38, Math.min(78, Math.round(pct))));
    };
    const onUp = () => {
      draggingSplitRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  useEffect(() => {
    ptyIdRef.current = ptyId;
  }, [ptyId]);

  useEffect(() => {
    const el = ptyOutputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ptyBuffer, tab]);

  useEffect(() => {
    const unsub = realtimeClient.onFrame((frame) => {
      const ftype = String(frame.type || '');
      if (ftype === 'pty:spawned') {
        const id = Number(frame.ptyId);
        const pid = Number(frame.pid) || null;
        setPtyId(id);
        setPtyPid(pid);
        setPtyStatus('active');
        setPtyError(null);
        setPtyBuffer((prev) => `${prev}[nos-hald] Attached POSIX PTY #${id} (pid=${pid ?? '—'})\n`);
      } else if (ftype === 'pty:output' && Number(frame.ptyId) === ptyIdRef.current) {
        const text = stripAnsiControl(String(frame.text || ''));
        setPtyBuffer((prev) => (prev + text).slice(-24_000));
      } else if (ftype === 'pty:exit' && Number(frame.ptyId) === ptyIdRef.current) {
        setPtyStatus('exited');
        setPtyId(null);
        setPtyPid(null);
        setPtyBuffer((prev) => `${prev}\n[nos-hald] Shell exited.\n`);
      } else if (ftype === 'pty:error') {
        const msg = String(frame.error || 'Unable to start native PTY.');
        setPtyStatus('error');
        setPtyError(msg);
      }
    });
    return () => {
      unsub();
      if (nativePtyRef.current) {
        void nativePtyRef.current.close();
        nativePtyRef.current = null;
      }
      if (ptyIdRef.current !== null) {
        realtimeClient.send({ type: 'pty:close', ptyId: ptyIdRef.current });
      }
    };
  }, []);

  const spawnNativePty = useCallback(() => {
    if (nativePtyRef.current) {
      void nativePtyRef.current.close();
      nativePtyRef.current = null;
      setPtyId(null);
      setPtyPid(null);
    }
    if (ptyIdRef.current !== null) {
      realtimeClient.send({ type: 'pty:close', ptyId: ptyIdRef.current });
      setPtyId(null);
      setPtyPid(null);
    }

    // Prefer direct Tauri v2 async tokio streaming PTY channel when packaged natively
    if (isNativePtyChannelAvailable()) {
      setPtyError(null);
      setPtyStatus('connecting');
      void openNativePtyStream({ cols: 96, rows: 28 }, (ev) => {
        if (ev.kind === 'opened') {
          setPtyId(ev.pty_id);
          setPtyPid(null);
          setPtyStatus('active');
          setPtyBuffer((prev) => `${prev}[tauri-tokio] Attached native PTY channel #${ev.pty_id}\n`);
        } else if (ev.kind === 'data') {
          const text = stripAnsiControl(ev.chunk);
          setPtyBuffer((prev) => (prev + text).slice(-24_000));
        } else if (ev.kind === 'exit') {
          nativePtyRef.current = null;
          setPtyStatus('exited');
          setPtyId(null);
          setPtyPid(null);
          setPtyBuffer((prev) => `${prev}\n[tauri-tokio] Shell exited (code=${ev.code}).\n`);
        } else if (ev.kind === 'error') {
          nativePtyRef.current = null;
          setPtyStatus('error');
          setPtyError(ev.message);
        }
      }).then((handle) => {
        if (handle) {
          nativePtyRef.current = handle;
        } else {
          setPtyStatus('error');
          setPtyError('Unable to open native Tauri PTY channel.');
        }
      });
      return;
    }

    if (isStaticMode()) {
      setPtyStatus('error');
      setPtyError('Native C11 PTY requires a running nOS Linux/Node host server or Tauri desktop shell.');
      return;
    }
    if (user.role !== 'admin') {
      setPtyStatus('error');
      setPtyError('Administrator privileges are required for native host PTY shells.');
      return;
    }
    setPtyError(null);
    setPtyStatus('connecting');
    realtimeClient.connect();
    const sent = realtimeClient.send({ type: 'pty:spawn', cols: 96, rows: 28 });
    if (!sent) {
      window.setTimeout(() => {
        const retried = realtimeClient.send({ type: 'pty:spawn', cols: 96, rows: 28 });
        if (!retried) {
          setPtyStatus('error');
          setPtyError('Realtime WebSocket is still connecting — click Connect PTY again.');
        }
      }, 450);
    }
  }, [user.role]);

  const closeNativePty = useCallback(() => {
    if (nativePtyRef.current) {
      void nativePtyRef.current.close();
      nativePtyRef.current = null;
      setPtyId(null);
      setPtyPid(null);
      setPtyStatus('idle');
      setPtyBuffer((prev) => `${prev}\n[tauri-tokio] Detached native PTY channel.\n`);
      return;
    }
    if (ptyIdRef.current !== null) {
      realtimeClient.send({ type: 'pty:close', ptyId: ptyIdRef.current });
      setPtyId(null);
      setPtyPid(null);
      setPtyStatus('idle');
      setPtyBuffer((prev) => `${prev}\n[nos-hald] Detached PTY session.\n`);
    }
  }, []);

  const push = useCallback((text: string, kind: Line['kind'] = 'out') => {
    setLines((prev) => [...prev.slice(-350), { id: ++seq.current, kind, text }]);
  }, []);

  const resolveArg = useCallback(
    (raw: string) => {
      if (!raw || raw === '.') return cwd;
      if (raw.startsWith('home:/') || raw.startsWith('opfs:/') || raw.startsWith('local:/')) {
        return raw;
      }
      if (raw === 'home:' || raw === 'opfs:' || raw === 'local:') return `${raw}/`;
      if (raw === '..') return parentVfsPath(cwd);
      if (raw === '/') return getScheme(cwd);
      return joinVfsPath(cwd, raw);
    },
    [cwd]
  );

  const handleCopyOutput = async () => {
    const text = lines.map((l) => l.text).join('\n');
    await clipboardService.copyText(text, 'Terminal');
    setCopied(true);
    notify('Copied terminal output to clipboard.', 'success');
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleAutocomplete = async () => {
    const current = input;
    const parts = current.split(/\s+/);
    const trailingSpace = /\s$/.test(current);
    const wordIdx = trailingSpace ? parts.length : parts.length - 1;
    const partial = trailingSpace ? '' : parts[parts.length - 1] || '';

    if (wordIdx === 0) {
      const matches = COMMANDS.filter((c) => c.startsWith(partial.toLowerCase()));
      if (matches.length === 1) {
        setInput(`${matches[0]} `);
      } else if (matches.length > 1) {
        setInput(commonPrefix(matches));
        push(matches.join('  '), 'sys');
      }
      return;
    }

    const cmd = (parts[0] || '').toLowerCase();
    if (cmd === 'open') {
      const matches = APP_REGISTRY.map((a) => a.id).filter((id) => id.startsWith(partial.toLowerCase()));
      if (matches.length === 1) setInput(`open ${matches[0]}`);
      else if (matches.length > 1) push(matches.join('  '), 'sys');
      return;
    }
    if (cmd === 'theme') {
      const matches = THEMES.filter((t) => t.startsWith(partial.toLowerCase()));
      if (matches.length === 1) setInput(`theme ${matches[0]}`);
      else if (matches.length > 1) push(matches.join('  '), 'sys');
      return;
    }
    if (cmd === 'service' && wordIdx === 2) {
      const ids = nativeKernel.getServices().map((s) => s.id);
      const matches = ids.filter((id) => id.startsWith(partial.toLowerCase()));
      if (matches.length === 1) {
        const prefix = current.slice(0, current.length - partial.length);
        setInput(`${prefix}${matches[0]}`);
      } else if (matches.length > 1) {
        push(matches.join('  '), 'sys');
      }
      return;
    }
    if (cmd === 'kill' && windowManager) {
      const ids = windowManager.windows.map((w) => w.appId);
      const unique = Array.from(new Set(ids)).filter((id) => id.startsWith(partial.toLowerCase()));
      if (unique.length === 1) setInput(`kill ${unique[0]}`);
      else if (unique.length > 1) push(unique.join('  '), 'sys');
      return;
    }
    if (['ls', 'cd', 'cat', 'head', 'tail', 'wc', 'grep', 'cp', 'mv', 'rm', 'stat', 'edit', 'scan'].includes(cmd)) {
      try {
        const entries = await vfsList(cwd);
        const matches = entries
          .map((e) => (e.isDirectory ? `${e.name}/` : e.name))
          .filter((name) => name.toLowerCase().startsWith(partial.toLowerCase()));
        if (matches.length === 1) {
          const prefix = current.slice(0, current.length - partial.length);
          setInput(`${prefix}${matches[0]}`);
        } else if (matches.length > 1) {
          const cp = commonPrefix(matches);
          if (cp.length > partial.length) {
            const prefix = current.slice(0, current.length - partial.length);
            setInput(`${prefix}${cp}`);
          } else {
            push(matches.join('  '), 'sys');
          }
        }
      } catch {
        // ignore autocomplete errors
      }
    }
  };

  const runCommand = async (rawLine: string) => {
    const trimmed = rawLine.trim();
    push(`${cwd} $ ${trimmed}`, 'cmd');
    if (!trimmed) return;
    setHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    setHistIdx(-1);

    let tokens = splitShellArgs(trimmed);
    let redirectMode: 'overwrite' | 'append' | null = null;
    let redirectTarget = '';

    const redirIdx = tokens.findIndex((t) => t === '>' || t === '>>');
    if (redirIdx !== -1 && tokens[redirIdx + 1]) {
      redirectMode = tokens[redirIdx] === '>>' ? 'append' : 'overwrite';
      redirectTarget = resolveArg(tokens[redirIdx + 1]);
      tokens = tokens.slice(0, redirIdx);
    }

    const cmd = (tokens[0] || '').toLowerCase();
    const cmdArgs = tokens.slice(1);
    const outBuffer: string[] = [];

    const emitOut = (text: string) => {
      if (redirectMode) outBuffer.push(text);
      else push(text);
    };

    try {
      switch (cmd) {
        case 'help':
          emitOut(
            [
              'Files:    ls [dir], cd <dir>, pwd, cat <file>, head <file> [n], tail <file> [n], wc <file>',
              'Search:   grep <text> [file|dir], find [dir] <query>, stat <path>, df',
              'Edit:     touch <file>, mkdir <dir>, cp <src> <dst>, mv <src> <dst>, rm [-f] <path>, edit <file>',
              'Services: ps, top, kill <id|app>, service [ls|start|stop|restart <id>], hal, clip [ls|copy <text>]',
              'Kernel:   kstat, mem, ipc [send <ch> <msg>], syscall, caps',
              'System:   sysinfo, whoami, date, uptime, runtime, wasm [n]',
              'Shell:    echo <text>, open <app|file>, workspace [1-4], tiling [on|off], gpu, theme <id>, clear',
              'Security: scan [quick|deep|<file>], shield <url>',
              'Redirect: <cmd> > <file> (overwrite) or <cmd> >> <file> (append)',
            ].join('\n')
          );
          break;
        case 'clear':
          setLines([]);
          break;
        case 'pwd':
          emitOut(cwd);
          break;
        case 'whoami':
          emitOut(`${user.username} (${user.displayName}, role=${user.role})`);
          break;
        case 'date':
          emitOut(new Date().toString());
          break;
        case 'uptime': {
          const info = await apiFetch<{ uptimeSeconds: number }>('/api/system/info');
          const s = info.uptimeSeconds;
          const h = Math.floor(s / 3600);
          const m = Math.floor((s % 3600) / 60);
          emitOut(`Server uptime: ${h}h ${m}m ${s % 60}s`);
          break;
        }
        case 'echo':
          emitOut(cmdArgs.join(' '));
          break;
        case 'ls': {
          const target = cmdArgs[0] ? resolveArg(cmdArgs[0]) : cwd;
          const entries = await vfsList(target);
          if (entries.length === 0) emitOut('(empty)');
          else {
            emitOut(
              entries
                .map((e) => (e.isDirectory ? `${e.name}/` : `${e.name}  (${formatBytes(e.size)})`))
                .join('\n')
            );
          }
          break;
        }
        case 'cd': {
          const target = cmdArgs[0] ? resolveArg(cmdArgs[0]) : 'home:/';
          await vfsList(target);
          setCwd(target);
          break;
        }
        case 'cat': {
          if (!cmdArgs[0]) throw new Error('Usage: cat <file>');
          const text = await vfsReadText(resolveArg(cmdArgs[0]));
          emitOut(text.slice(0, 12_000));
          break;
        }
        case 'head': {
          if (!cmdArgs[0]) throw new Error('Usage: head <file> [lines]');
          const n = Math.max(1, Number(cmdArgs[1] ?? 10));
          const text = await vfsReadText(resolveArg(cmdArgs[0]));
          emitOut(text.split('\n').slice(0, n).join('\n'));
          break;
        }
        case 'tail': {
          if (!cmdArgs[0]) throw new Error('Usage: tail <file> [lines]');
          const n = Math.max(1, Number(cmdArgs[1] ?? 10));
          const text = await vfsReadText(resolveArg(cmdArgs[0]));
          const arr = text.split('\n');
          emitOut(arr.slice(Math.max(0, arr.length - n)).join('\n'));
          break;
        }
        case 'wc': {
          if (!cmdArgs[0]) throw new Error('Usage: wc <file>');
          const text = await vfsReadText(resolveArg(cmdArgs[0]));
          const lineCount = text ? text.split('\n').length : 0;
          const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
          const bytes = new TextEncoder().encode(text).byteLength;
          emitOut(`${lineCount} lines  ${wordCount} words  ${bytes} bytes  ${cmdArgs[0]}`);
          break;
        }
        case 'grep': {
          if (!cmdArgs[0]) throw new Error('Usage: grep <pattern> [file|dir]');
          const needle = cmdArgs[0];
          const target = cmdArgs[1] ? resolveArg(cmdArgs[1]) : cwd;
          const info = await vfsStat(target);
          const filesToScan = info.isDirectory
            ? (await vfsList(target)).filter((e) => !e.isDirectory).slice(0, 30)
            : [info];
          const hits: string[] = [];
          for (const f of filesToScan) {
            try {
              const content = await vfsReadText(f.path);
              content.split('\n').forEach((line, idx) => {
                if (line.toLowerCase().includes(needle.toLowerCase())) {
                  hits.push(`${f.name}:${idx + 1}: ${line}`);
                }
              });
            } catch {
              // skip binary/unreadable
            }
          }
          emitOut(hits.length > 0 ? hits.slice(0, 80).join('\n') : '(no matches)');
          break;
        }
        case 'find': {
          const base = cmdArgs.length >= 2 ? resolveArg(cmdArgs[0]) : cwd;
          const q = cmdArgs.length >= 2 ? cmdArgs[1] : cmdArgs[0] || '';
          const results = await vfsSearch(base, q, 60);
          emitOut(
            results.length > 0
              ? results.map((r) => `${r.isDirectory ? '[DIR] ' : '      '}${r.path}`).join('\n')
              : '(no matches)'
          );
          break;
        }
        case 'df': {
          const usage = await vfsGetStorageUsage();
          const linesOut = [
            `home:/ Total: ${formatBytes(usage.totalBytes)} (${usage.fileCount} files, ${usage.dirCount} dirs)`,
            ...usage.breakdown.map((b) => `  ${b.folder.padEnd(16)} ${formatBytes(b.bytes).padStart(10)}  (${b.files} files)`),
          ];
          if (navigator.storage?.estimate) {
            const est = await navigator.storage.estimate();
            linesOut.push(`Browser Quota: ${formatBytes(est.usage || 0)} / ${formatBytes(est.quota || 0)}`);
          }
          emitOut(linesOut.join('\n'));
          break;
        }
        case 'stat': {
          if (!cmdArgs[0]) throw new Error('Usage: stat <path>');
          const match = await vfsStat(resolveArg(cmdArgs[0]));
          emitOut(
            [
              `Path:     ${match.path}`,
              `Type:     ${match.isDirectory ? 'directory' : 'file'}`,
              `MIME:     ${match.mime}`,
              `Size:     ${match.isDirectory ? '—' : `${formatBytes(match.size)} (${match.size} B)`}`,
              `Modified: ${new Date(match.mtime).toLocaleString()}`,
            ].join('\n')
          );
          break;
        }
        case 'touch': {
          if (!cmdArgs[0]) throw new Error('Usage: touch <file>');
          await vfsWriteText(resolveArg(cmdArgs[0]), '');
          emitOut(`Created ${cmdArgs[0]}`);
          break;
        }
        case 'mkdir': {
          if (!cmdArgs[0]) throw new Error('Usage: mkdir <dir>');
          await vfsMkdir(resolveArg(cmdArgs[0]));
          emitOut(`Created directory ${cmdArgs[0]}`);
          break;
        }
        case 'cp': {
          if (cmdArgs.length < 2) throw new Error('Usage: cp <src> <dst>');
          const src = resolveArg(cmdArgs[0]);
          const dst = resolveArg(cmdArgs[1]);
          await vfsCopy(src, dst);
          emitOut(`Copied ${src} → ${dst}`);
          break;
        }
        case 'mv': {
          if (cmdArgs.length < 2) throw new Error('Usage: mv <src> <dst>');
          const src = resolveArg(cmdArgs[0]);
          const dst = resolveArg(cmdArgs[1]);
          await vfsRename(src, dst);
          emitOut(`Moved ${src} → ${dst}`);
          break;
        }
        case 'rm': {
          const force = cmdArgs.includes('-f');
          const targetArg = cmdArgs.find((a) => a !== '-f');
          if (!targetArg) throw new Error('Usage: rm [-f] <path>');
          const target = resolveArg(targetArg);
          if (!force && getScheme(target) === 'home:/') {
            await vfsMoveToTrash(target);
            emitOut(`Moved ${targetArg} to Trash (use "rm -f" to permanently delete)`);
          } else {
            await vfsDelete(target);
            emitOut(`Deleted ${targetArg}`);
          }
          break;
        }
        case 'edit': {
          if (!cmdArgs[0]) throw new Error('Usage: edit <file>');
          const target = resolveArg(cmdArgs[0]);
          openApp('textpad', { path: target });
          emitOut(`Opened ${target} in Textpad`);
          break;
        }
        case 'ps': {
          if (!windowManager) throw new Error('Window manager bridge unavailable.');
          if (windowManager.windows.length === 0) {
            emitOut('No open windows.');
            break;
          }
          const table = windowManager.windows
            .slice()
            .sort((a, b) => b.zIndex - a.zIndex)
            .map((w) => {
              const state = w.minimized
                ? 'MIN'
                : windowManager.focusedId === w.id
                ? 'ACT'
                : 'BG ';
              return `${state}  z${String(w.zIndex).padEnd(3)}  ${w.appId.padEnd(11)}  ${w.width}x${w.height}  ${w.id}  "${w.title}"`;
            })
            .join('\n');
          emitOut(`ST   Z     APP          SIZE       WINDOW ID\n${table}`);
          break;
        }
        case 'top': {
          setTopActive(true);
          push('Live system monitor started (press Ctrl+C or "q" to stop).', 'sys');
          break;
        }
        case 'q': {
          if (topActive) {
            setTopActive(false);
            push('Stopped live monitor.', 'sys');
          } else {
            push('Command not found: q. Type "help" for available commands.', 'err');
          }
          break;
        }
        case 'kill': {
          if (!windowManager) throw new Error('Window manager bridge unavailable.');
          const target = (cmdArgs[0] || '').toLowerCase();
          if (!target) throw new Error('Usage: kill <window-id | app-id>');
          const match = windowManager.windows.find(
            (w) => w.id.toLowerCase() === target || w.appId.toLowerCase() === target
          );
          if (!match) throw new Error(`No open window matching "${cmdArgs[0]}".`);
          windowManager.closeWindow(match.id);
          emitOut(`Closed window "${match.title}" (${match.id}).`);
          break;
        }
        case 'service': {
          const action = (cmdArgs[0] || 'ls').toLowerCase();
          const svcId = cmdArgs[1] as NativeServiceId | undefined;
          if (action === 'ls') {
            const list = nativeKernel.getServices();
            emitOut(
              list
                .map((s) => `${s.id.padEnd(12)} ${s.status.padEnd(9)} restarts=${String(s.restarts).padEnd(2)}  ${s.detail}`)
                .join('\n')
            );
          } else if (action === 'restart' && svcId) {
            const res = await nativeKernel.restartService(svcId);
            if (!res) throw new Error(`Unknown service: ${svcId}`);
            emitOut(`Restarted ${res.id} (${res.status})`);
          } else if (action === 'stop' && svcId) {
            const res = await nativeKernel.stopService(svcId);
            if (!res) throw new Error(`Unknown service: ${svcId}`);
            emitOut(res.critical ? `${res.id} is critical and cannot be stopped` : `Stopped ${res.id}`);
          } else if (action === 'start' && svcId) {
            const res = await nativeKernel.startService(svcId);
            if (!res) throw new Error(`Unknown service: ${svcId}`);
            emitOut(`Started ${res.id} (${res.status})`);
          } else {
            throw new Error('Usage: service [ls | start <id> | stop <id> | restart <id>]');
          }
          break;
        }
        case 'hal': {
          const snap = await platformHal.probeCapabilities();
          emitOut(
            [
              `Target:   ${snap.target}`,
              `CPU:      ${snap.cpuCores} cores · Memory: ${snap.deviceMemoryGb ?? 'N/A'} GB`,
              `Display:  ${snap.displayWidth}x${snap.displayHeight} @ ${snap.pixelRatio}x`,
              `WebGPU:   ${snap.webGpuAvailable ? snap.webGpuAdapterName : 'Fallback (2D)'}`,
              `Storage:  OPFS=${snap.opfsAvailable} · LocalFS=${snap.localFsAvailable}`,
              `COI/SAB:  COI=${snap.coiActive} · SAB=${snap.sharedArrayBuffer}`,
              `Power:    WakeLock=${snap.wakeLockSupported ? (snap.wakeLockActive ? 'active' : 'standby') : 'unsupported'}`,
            ].join('\n')
          );
          break;
        }
        case 'kstat': {
          const procs = nativeKernel.getProcesses();
          const mem = nativeKernel.getMemoryStats();
          const ipc = nativeKernel.getIpcHistory(20);
          emitOut(
            [
              `nOS Kernel v2.0 · uptime=${Math.round(nativeKernel.getUptimeMs() / 1000)}s · ticks=${nativeKernel.getSchedulerTicks()}`,
              `Processes: ${procs.length} (running=${procs.filter((p) => p.state === 'running').length}, sleeping=${procs.filter((p) => p.state === 'sleeping').length}, blocked=${procs.filter((p) => p.state === 'blocked').length})`,
              `Memory:    ${mem.usedPages}/${mem.totalPages} pages (${mem.utilizationPct}% · ${mem.pageSizeKb} KB/page · faults=${mem.pageFaults})`,
              `IPC Bus:   ${ipc.length} recent messages · Syscalls logged: ${nativeKernel.getSyscallLog(200).length}`,
            ].join('\n')
          );
          break;
        }
        case 'mem': {
          const mem = nativeKernel.getMemoryStats();
          emitOut(
            [
              `Total Slab:   ${((mem.totalPages * mem.pageSizeKb) / 1024).toFixed(1)} MB (${mem.totalPages} x ${mem.pageSizeKb} KB)`,
              `Used Pages:   ${mem.usedPages} (${mem.utilizationPct}%)`,
              `Free Pages:   ${mem.freePages}`,
              `Kernel Pages: ${mem.kernelPages} · User Pages: ${mem.userPages}`,
              `Page Faults:  ${mem.pageFaults}`,
            ].join('\n')
          );
          break;
        }
        case 'ipc': {
          const sub = (cmdArgs[0] || 'ls').toLowerCase();
          if (sub === 'send') {
            const ch = cmdArgs[1] || 'shell';
            const body = cmdArgs.slice(2).join(' ') || 'ping';
            const msg = nativeKernel.sendIpc(ch, 'terminal', body);
            emitOut(`Sent ${msg.id} -> ${msg.channel} (${msg.deliveredTo} listener(s))`);
          } else {
            const items = nativeKernel.getIpcHistory(12);
            emitOut(
              items.length === 0
                ? '(no IPC messages yet — try: ipc send demo hello)'
                : items.map((m) => `${m.id}  ${m.channel.padEnd(14)}  from=${m.sender}  ${JSON.stringify(m.payload)}`).join('\n')
            );
          }
          break;
        }
        case 'syscall': {
          const logs = nativeKernel.getSyscallLog(15);
          emitOut(
            logs
              .map((s) => `#${String(s.id).padEnd(3)} ${s.name.padEnd(14)} ${s.status.padEnd(6)} ${s.latencyMs}ms  ${s.caller}`)
              .join('\n')
          );
          break;
        }
        case 'caps': {
          const list = nativeKernel.listAllCapabilityGrants();
          emitOut(
            list
              .slice(0, 16)
              .map((c) => `${c.subject.padEnd(16)} ${c.capabilities.join(', ')}`)
              .join('\n')
          );
          break;
        }
        case 'clip': {
          const sub = (cmdArgs[0] || 'ls').toLowerCase();
          if (sub === 'copy') {
            const text = cmdArgs.slice(1).join(' ');
            if (!text) throw new Error('Usage: clip copy <text>');
            await clipboardService.copyText(text, 'Terminal');
            emitOut(`Copied "${text}" to clipboard history.`);
          } else {
            const items = clipboardService.getEntries();
            emitOut(
              items.length === 0
                ? '(clipboard history empty)'
                : items
                    .slice(0, 10)
                    .map((c, idx) => `${idx + 1}. [${c.pinned ? '*' : ' '}] (${c.source}) ${c.text.replace(/\n/g, ' ').slice(0, 72)}`)
                    .join('\n')
            );
          }
          break;
        }
        case 'wasm': {
          const n = Math.max(0, Math.min(40, Number(cmdArgs[0] ?? 24)));
          const t0 = performance.now();
          const mod = await loadWasmMath();
          const sum = mod.add(19, 23);
          const fib = mod.fib(n);
          emitOut(`WASM 99B module: add(19,23)=${sum}, fib(${n})=${fib} (${(performance.now() - t0).toFixed(2)} ms)`);
          break;
        }
        case 'theme': {
          const next = cmdArgs[0] as ThemeId;
          if (!THEMES.includes(next)) {
            throw new Error(`Choose: ${THEMES.join(', ')}`);
          }
          await updateSettings({ theme: next });
          emitOut(`Applied theme: ${next}`);
          break;
        }
        case 'open': {
          const rawTarget = cmdArgs[0] || '';
          if (!rawTarget) throw new Error('Usage: open <app | file>');
          const asApp = rawTarget.toLowerCase() as AppId;
          if (APP_REGISTRY.some((a) => a.id === asApp)) {
            openApp(asApp);
            emitOut(`Launched ${asApp}`);
            break;
          }
          const filePath = resolveArg(rawTarget);
          const info = await vfsStat(filePath);
          if (info.isDirectory) {
            openApp('files', { path: info.path });
          } else {
            openApp(findAppForFile(info.name), { path: info.path });
          }
          emitOut(`Opened ${info.path}`);
          break;
        }
        case 'gpu':
          openApp('gpulab');
          emitOut('Opening standalone GPU Lab…');
          break;
        case 'runtime':
          if (!isMobile) setSplitOpen(true);
          else setTab('runtime');
          emitOut('Opened Runtime & Isolation Matrix.');
          break;
        case 'sysinfo': {
          let serverLine = 'Server metrics: unavailable';
          try {
            const m = await apiFetch<ServerMetricsResponse>('/api/system/metrics');
            serverLine = `Server CPU: ${m.current.cpuPercent.toFixed(1)}% (${m.cpuCores} cores) · RAM: ${m.current.ramPercent.toFixed(1)}% (${formatBytes(m.current.rssBytes)} RSS)`;
          } catch {
            // ignore
          }
          emitOut(
            [
              `nOS (Vite + TypeScript + React)`,
              serverLine,
              `Cross-Origin Isolated: ${typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated}`,
              `SharedArrayBuffer: ${typeof SharedArrayBuffer !== 'undefined'}`,
              `WebGPU: ${'gpu' in navigator}`,
              `OPFS: ${Boolean(navigator.storage?.getDirectory)}`,
              `Client Cores: ${navigator.hardwareConcurrency || 'unknown'}`,
            ].join('\n')
          );
          break;
        }
        case 'scan': {
          const targetArg = cmdArgs[0];
          if (!targetArg || targetArg.toLowerCase() === 'quick' || targetArg.toLowerCase() === 'deep') {
            const mode = targetArg?.toLowerCase() === 'deep' ? 'deep' : 'quick';
            const report = await antivirusService.runVfsScan(mode);
            const linesOut = [
              `Antivirus ${mode.toUpperCase()} Scan · ${report.filesScanned} file(s) · ${report.durationMs}ms · ${report.flaggedFiles} flagged`,
              ...report.items.map(
                (i) =>
                  `  [${i.riskLevel.toUpperCase()}] ${i.path} (${i.sha256.slice(0, 12)}) — ${i.findings.map((f) => f.title).join('; ')}`
              ),
            ];
            emitOut(linesOut.join('\n'));
          } else {
            const resolved = resolveArg(targetArg);
            const res = await antivirusService.scanVfsFile(resolved);
            emitOut(
              res.scan.clean
                ? `CLEAN · ${resolved} · ${res.size}B · SHA-256 ${res.sha256.slice(0, 16)}`
                : `FLAGGED [${res.scan.riskLevel.toUpperCase()}] · ${resolved} · SHA-256 ${res.sha256.slice(0, 16)}\n${res.scan.findings.map((f) => `  - [${f.ruleId}] ${f.title}: ${f.detail}`).join('\n')}`
            );
          }
          break;
        }
        case 'shield': {
          const targetUrl = cmdArgs[0];
          if (!targetUrl) throw new Error('Usage: shield <url>');
          const report = evaluateUrlSafety(targetUrl, antivirusService.getConfig());
          emitOut(
            [
              `Web Shield Verdict: ${report.verdict.toUpperCase()} (${report.host || report.scheme})`,
              ...(report.reasons.length ? report.reasons.map((r) => `  - ${r}`) : ['  - No threats or spoofing indicators detected.']),
              ...(report.upgradeHttpsUrl ? [`  HTTPS Upgrade Available: ${report.upgradeHttpsUrl}`] : []),
            ].join('\n')
          );
          break;
        }
        case 'workspace': {
          if (!cmdArgs[0]) {
            const curWs = windowManager?.activeWorkspace ?? 1;
            const winList = windowManager?.windows || [];
            const summary = [1, 2, 3, 4].map((ws) => {
              const items = winList.filter((w) => clampWorkspaceIndex(w.workspace) === ws);
              return `  W${ws}${ws === curWs ? '*' : ' '}: ${items.length ? items.map((w) => w.title).join(', ') : '(empty)'}`;
            });
            emitOut(`Active Workspace: W${curWs}\n${summary.join('\n')}`);
          } else {
            const nextWs = clampWorkspaceIndex(Number(cmdArgs[0]));
            if (windowManager?.switchWorkspace) {
              windowManager.switchWorkspace(nextWs);
              emitOut(`Switched to Workspace ${nextWs}`);
            } else {
              throw new Error('Workspace switcher bridge unavailable.');
            }
          }
          break;
        }
        case 'tiling': {
          const arg = (cmdArgs[0] || '').toLowerCase();
          const next = arg === 'on' ? true : arg === 'off' ? false : !settings.autoTilingEnabled;
          await updateSettings({ autoTilingEnabled: next });
          emitOut(`Auto-Tiling WM: ${next ? 'enabled (master-stack)' : 'disabled (floating)'}`);
          break;
        }
        default:
          push(`Command not found: ${cmd}. Type "help" for available commands.`, 'err');
      }

      if (redirectMode && redirectTarget && outBuffer.length > 0) {
        const textToWrite = `${outBuffer.join('\n')}\n`;
        if (redirectMode === 'append') {
          let prev = '';
          try {
            prev = await vfsReadText(redirectTarget);
          } catch {
            prev = '';
          }
          await vfsWriteText(redirectTarget, prev + textToWrite);
        } else {
          await vfsWriteText(redirectTarget, textToWrite);
        }
        push(`Wrote output to ${redirectTarget}`, 'sys');
      }
    } catch (err) {
      push(err instanceof Error ? err.message : 'Command failed.', 'err');
    }
  };

  const renderRuntimePanel = () => (
    <div className="h-full min-h-0 overflow-y-auto p-3.5 space-y-3.5">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="text-[10px] text-white/60">crossOriginIsolated</div>
          <div className="mt-0.5 font-mono-tabular text-[11px] font-semibold">
            {typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? 'Enabled' : 'Disabled'}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="text-[10px] text-white/60">SharedArrayBuffer</div>
          <div className="mt-0.5 font-mono-tabular text-[11px] font-semibold">
            {typeof SharedArrayBuffer !== 'undefined' ? 'Available' : 'Unavailable'}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="text-[10px] text-white/60">WebGPU</div>
          <div className="mt-0.5 font-mono-tabular text-[11px] font-semibold">
            {'gpu' in navigator ? 'Detected' : 'Fallback (2D)'}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-white/[0.04] text-[10px] uppercase tracking-wider text-white/60">
            <tr>
              <th className="px-2.5 py-2 font-medium">Runtime</th>
              <th className="px-2.5 py-2 font-medium">COI</th>
              <th className="px-2.5 py-2 font-medium">Best For</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {RUNTIME_MATRIX.map((r) => (
              <tr key={r.name}>
                <td className="px-2.5 py-2 font-semibold whitespace-nowrap">{r.name}</td>
                <td className="px-2.5 py-2 font-mono-tabular text-[10px]">{r.coi}</td>
                <td className="px-2.5 py-2 text-white/60">{r.bestFor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] leading-relaxed text-white/60">
        Enable <code className="font-mono-tabular text-white">ENABLE_COI=true</code> in standalone hosting for multi-threaded WASM and container runtimes.
      </p>
    </div>
  );

  const renderPtyPanel = () => (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-3 py-1.5 font-mono-tabular text-[11px]">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              ptyStatus === 'active'
                ? 'bg-emerald-400'
                : ptyStatus === 'connecting'
                ? 'bg-amber-400'
                : ptyStatus === 'error'
                ? 'bg-red-400'
                : 'bg-slate-400'
            }`}
          />
          <span>
            {ptyStatus === 'active'
              ? `Native POSIX PTY #${ptyId} (PID ${ptyPid ?? '—'})`
              : ptyStatus === 'connecting'
              ? 'Spawning native PTY via nos-hald…'
              : 'POSIX PTY Disconnected (openpty + C11 epoll)'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {ptyStatus === 'active' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (nativePtyRef.current) void nativePtyRef.current.write('\x03');
                  else if (ptyId !== null) realtimeClient.send({ type: 'pty:input', ptyId, data: '\x03' });
                }}
                className="nos-btn py-0.5 px-2 text-[10.5px]"
              >
                Ctrl+C
              </button>
              <button
                type="button"
                onClick={() => setPtyBuffer('')}
                className="nos-btn py-0.5 px-2 text-[10.5px]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={closeNativePty}
                className="nos-btn nos-btn-danger py-0.5 px-2 text-[10.5px]"
              >
                Detach
              </button>
            </>
          ) : (
            <button type="button" onClick={spawnNativePty} className="nos-btn nos-btn-primary py-0.5 px-2.5 text-[10.5px]">
              Connect Native PTY
            </button>
          )}
        </div>
      </div>

      {ptyError && (
        <div className="border-b border-red-400/20 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-200">
          {ptyError}
        </div>
      )}

      <div
        ref={ptyOutputRef}
        onClick={() => ptyInputRef.current?.focus({ preventScroll: true })}
        style={{ fontSize: 'var(--nos-terminal-font, 12px)' }}
        className="min-h-0 flex-1 overflow-y-auto p-3 font-mono-tabular leading-relaxed text-[#d6e0f0] select-text whitespace-pre-wrap break-words"
      >
        {ptyBuffer}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ptyId === null) {
            spawnNativePty();
            return;
          }
          const line = ptyInput;
          setPtyInput('');
          if (nativePtyRef.current) void nativePtyRef.current.write(`${line}\n`);
          else realtimeClient.send({ type: 'pty:input', ptyId, data: `${line}\n` });
        }}
        className="flex shrink-0 items-center gap-2 border-t border-white/10 px-3 py-2 font-mono-tabular"
      >
        <span className="shrink-0 text-emerald-400">{ptyStatus === 'active' ? 'sh>' : 'pty>'}</span>
        <input
          ref={ptyInputRef}
          type="text"
          value={ptyInput}
          onChange={(e) => setPtyInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key.toLowerCase() === 'c' && ptyId !== null) {
              e.preventDefault();
              if (nativePtyRef.current) void nativePtyRef.current.write('\x03');
              else realtimeClient.send({ type: 'pty:input', ptyId, data: '\x03' });
            } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
              e.preventDefault();
              setPtyBuffer('');
            }
          }}
          placeholder={ptyStatus === 'active' ? 'Run native Linux shell command (Enter to send)...' : 'Click Connect Native PTY or press Enter...'}
          className="w-full min-w-0 bg-transparent text-xs text-white outline-none"
          spellCheck={false}
        />
      </form>
    </div>
  );

  const showShell = splitOpen && !isMobile ? true : tab === 'shell';
  const showPty = !splitOpen && tab === 'pty';
  const showRuntime = splitOpen && !isMobile ? true : tab === 'runtime';

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[#060b14] text-xs text-[#e2e8f0]">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/10 bg-white/[0.03] px-3 py-1.5">
        <button
          type="button"
          onClick={() => setTab('shell')}
          className={`nos-btn py-1 text-[11px] ${!splitOpen && tab === 'shell' ? 'nos-btn-primary' : ''}`}
        >
          <TermIcon className="h-3.5 w-3.5" /> VFS Shell
        </button>
        <button
          type="button"
          onClick={() => {
            setSplitOpen(false);
            setTab('pty');
          }}
          className={`nos-btn py-1 text-[11px] ${!splitOpen && tab === 'pty' ? 'nos-btn-primary' : ''}`}
        >
          <TermIcon className="h-3.5 w-3.5 text-emerald-300" /> Native PTY (C)
        </button>
        <button
          type="button"
          onClick={() => setTab('runtime')}
          className={`nos-btn py-1 text-[11px] ${!splitOpen && tab === 'runtime' ? 'nos-btn-primary' : ''}`}
        >
          <Cpu className="h-3.5 w-3.5" /> Runtime
        </button>
        {!isMobile && (
          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            className={`nos-btn py-1 text-[11px] ${splitOpen ? 'nos-btn-primary' : ''}`}
            title="Toggle side-by-side split view"
          >
            <Columns2 className="h-3.5 w-3.5" /> Split
          </button>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={handleCopyOutput} className="nos-btn py-1 text-[11px]" title="Copy terminal output">
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={() => openApp('gpulab')} className="hidden sm:inline-flex nos-btn py-1 text-[11px]">
            GPU Lab →
          </button>
        </div>
      </div>

      {topActive && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#6da8ff]/15 px-3 py-1.5 font-mono-tabular text-[11px]">
          <span>
            TOP · CPU {topSnapshot ? `${topSnapshot.current.cpuPercent.toFixed(1)}%` : '—'} · RAM{' '}
            {topSnapshot ? `${topSnapshot.current.ramPercent.toFixed(1)}%` : '—'} · Windows{' '}
            {windowManager?.windows.length ?? 0}
          </span>
          <button type="button" onClick={() => setTopActive(false)} className="text-[10px] underline hover:text-white">
            Stop (Ctrl+C)
          </button>
        </div>
      )}

      <div ref={splitWrapRef} className="flex min-h-0 flex-1 overflow-hidden">
        {showPty && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{renderPtyPanel()}</div>}
        {showShell && (
          <div
            className="flex min-h-0 min-w-0 flex-col"
            style={splitOpen && !isMobile ? { width: `${splitRatio}%` } : { flex: 1 }}
            onClick={() => inputRef.current?.focus({ preventScroll: true })}
          >
            <div
              ref={outputRef}
              style={{ fontSize: 'var(--nos-terminal-font, 12px)' }}
              className="min-h-0 flex-1 overflow-y-auto p-3 font-mono-tabular leading-relaxed select-text"
            >
              {lines.map((l) => (
                <pre
                  key={l.id}
                  className={`m-0 whitespace-pre-wrap break-words ${
                    l.kind === 'cmd'
                      ? 'mt-1.5 text-[#7eb6ff]'
                      : l.kind === 'err'
                      ? 'text-red-300'
                      : l.kind === 'sys'
                      ? 'text-white/55'
                      : 'text-[#d6e0f0]'
                  }`}
                >
                  {l.text}
                </pre>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cmd = input;
                setInput('');
                void runCommand(cmd);
              }}
              className="flex shrink-0 items-center gap-2 border-t border-white/10 px-3 py-2 font-mono-tabular"
            >
              <span className="shrink-0 text-[#7eb6ff]">{cwd} $</span>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    void handleAutocomplete();
                  } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
                    e.preventDefault();
                    setLines([]);
                  } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
                    e.preventDefault();
                    if (topActive) {
                      setTopActive(false);
                      push('^C (stopped live monitor)', 'sys');
                    } else if (input) {
                      push(`${cwd} $ ${input}^C`, 'sys');
                      setInput('');
                    }
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const next = Math.min(histIdx + 1, history.length - 1);
                    if (history[next]) {
                      setHistIdx(next);
                      setInput(history[next]);
                    }
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = histIdx - 1;
                    setHistIdx(next);
                    setInput(next >= 0 ? history[next] || '' : '');
                  }
                }}
                placeholder="Enter command (Tab to autocomplete)..."
                className="w-full min-w-0 bg-transparent text-xs text-white outline-none"
                spellCheck={false}
              />
            </form>
          </div>
        )}

        {splitOpen && !isMobile && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              draggingSplitRef.current = true;
            }}
            className="w-1.5 shrink-0 cursor-col-resize bg-white/10 transition-colors hover:bg-[#7eb6ff]/60"
            title="Drag to resize split pane"
            aria-hidden="true"
          />
        )}

        {showRuntime && (
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden border-l border-white/10">
            {renderRuntimePanel()}
          </div>
        )}
      </div>
    </div>
  );
};

export default TerminalApp;
