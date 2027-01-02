import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Calculator,
  CheckCircle2,
  Clipboard,
  Clock,
  Copy,
  CopyPlus,
  File,
  Folder,
  Keyboard,
  Layers,
  LayoutGrid,
  Moon,
  Play,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal as TermIcon,
  Workflow,
  XCircle,
} from 'lucide-react';
import { APP_REGISTRY, findAppForFile } from '../../lib/apps';
import { parseNlCommand } from '../../lib/nlCommandParser';
import { THEME_REGISTRY } from '../../lib/themes';
import { vfsSearch } from '../../lib/vfs';
import { SHELL_PROFILES } from '../../lib/windowManager';
import { clipboardService } from '../../services/clipboardService';
import { CONTINUITY_TARGET_LABELS } from '../../services/continuityService';
import { executeMcpTool } from '../../services/mcpTools';
import { evaluateWorkflowSafety, workflowService } from '../../services/workflowService';
import type {
  AppId,
  ContinuityTarget,
  NlCommandIntent,
  RecentFileEntry,
  ShellProfile,
  ThemeId,
  UserSettings,
  VfsEntry,
  WindowLaunchArgs,
  WindowState,
} from '../../types/os';
import { AppIconBadge } from '../AppIconBadge';

function safeEvalArithmetic(raw: string): number | null {
  const expr = raw.trim().replace(/^=\s*/, '');
  if (!expr || !/[+\-*/%()]/.test(expr)) return null;
  if (!/^[0-9+\-*/%.()\s_eEpiPI]+$/.test(expr)) return null;

  const normalized = expr.replace(/\bpi\b/gi, String(Math.PI)).replace(/\be\b/g, String(Math.E));
  let pos = 0;

  const skipWs = () => {
    while (pos < normalized.length && /\s/.test(normalized[pos])) pos += 1;
  };

  const parseExpr = (): number => {
    let val = parseTerm();
    while (true) {
      skipWs();
      const ch = normalized[pos];
      if (ch === '+') {
        pos += 1;
        val += parseTerm();
      } else if (ch === '-') {
        pos += 1;
        val -= parseTerm();
      } else {
        break;
      }
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    while (true) {
      skipWs();
      const ch = normalized[pos];
      if (ch === '*') {
        pos += 1;
        val *= parseFactor();
      } else if (ch === '/') {
        pos += 1;
        val /= parseFactor();
      } else if (ch === '%') {
        pos += 1;
        val %= parseFactor();
      } else {
        break;
      }
    }
    return val;
  };

  const parseFactor = (): number => {
    skipWs();
    if (normalized[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (normalized[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (normalized[pos] === '(') {
      pos += 1;
      const inner = parseExpr();
      skipWs();
      if (normalized[pos] !== ')') throw new Error('Unmatched parenthesis');
      pos += 1;
      return inner;
    }
    const start = pos;
    while (pos < normalized.length && /[0-9.]/.test(normalized[pos])) pos += 1;
    if (pos === start) throw new Error('Expected number');
    const num = Number(normalized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  try {
    const out = parseExpr();
    skipWs();
    if (pos !== normalized.length || !Number.isFinite(out)) return null;
    return Math.round(out * 1e10) / 1e10;
  } catch {
    return null;
  }
}

interface CommandPaletteProps {
  open: boolean;
  query: string;
  recentFiles: RecentFileEntry[];
  activeWorkspace?: number;
  autoTilingEnabled?: boolean;
  shellProfile?: ShellProfile;
  focusedWindow?: WindowState | null;
  onQueryChange: (q: string) => void;
  onClose: () => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onSwitchWorkspace?: (ws: number) => void;
  onToggleAutoTiling?: () => void;
  onSendHandoff?: (win: WindowState, target: ContinuityTarget) => void;
  onTileWindows: () => void;
  onResetAllBounds: () => void;
  onOpenShortcuts: () => void;
  onOpenClipboard: () => void;
  onApplyTheme: (patch: Partial<UserSettings>) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  query,
  recentFiles,
  activeWorkspace = 1,
  autoTilingEnabled = false,
  shellProfile = 'hybrid',
  focusedWindow = null,
  onQueryChange,
  onClose,
  onOpenApp,
  onSwitchWorkspace,
  onToggleAutoTiling,
  onSendHandoff,
  onTileWindows,
  onResetAllBounds,
  onOpenShortcuts,
  onOpenClipboard,
  onApplyTheme,
  onNotify,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [fileHits, setFileHits] = useState<VfsEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [wfRules, setWfRules] = useState(() => workflowService.getSnapshot().rules);
  const [pendingWriteIntent, setPendingWriteIntent] = useState<NlCommandIntent | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentResult, setAgentResult] = useState<{
    intentId: string;
    title: string;
    ok: boolean;
    data: unknown;
    autoRan: boolean;
  } | null>(null);

  useEffect(() => {
    return workflowService.subscribe(() => {
      setWfRules(workflowService.getSnapshot().rules);
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setPendingWriteIntent(null);
      setAgentResult(null);
      return;
    }
    setSelectedIndex(0);
    setWfRules(workflowService.getSnapshot().rules);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  // Debounced live VFS file search across home:/
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed.startsWith('=')) {
      setFileHits([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const hits = await vfsSearch('home:/', trimmed, 8);
        if (active) setFileHits(hits);
      } catch {
        if (active) setFileHits([]);
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const parsedIntent = useMemo(
    () =>
      parseNlCommand(query, {
        workflows: wfRules.map((w) => ({
          id: w.id,
          name: w.name,
          mutating: evaluateWorkflowSafety(w).requiresApproval,
        })),
      }),
    [query, wfRules]
  );

  const executeIntentNow = useCallback(
    async (intent: NlCommandIntent, autoRan: boolean) => {
      setAgentBusy(true);
      setPendingWriteIntent(null);
      try {
        let data: unknown;
        if (intent.kind === 'workflow' && intent.workflowId) {
          data = await workflowService.runRule(intent.workflowId, { interactiveConfirmed: !autoRan });
        } else if (intent.toolName) {
          data = await executeMcpTool(intent.toolName, intent.args || {});
        }
        setAgentResult({
          intentId: intent.id,
          title: intent.title,
          ok: true,
          data,
          autoRan,
        });
        if (!autoRan) {
          onNotify(`Executed "${intent.title}".`, 'success');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setAgentResult({
          intentId: intent.id,
          title: intent.title,
          ok: false,
          data: { error: msg },
          autoRan,
        });
        if (!autoRan) {
          onNotify(msg, 'error');
        }
      } finally {
        setAgentBusy(false);
      }
    },
    [onNotify]
  );

  // Auto-run read-only intents deterministically on query pause; NEVER auto-run mutating intents
  useEffect(() => {
    if (!open || !parsedIntent || parsedIntent.mutating) {
      if (!parsedIntent) setPendingWriteIntent(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void executeIntentNow(parsedIntent, true);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, parsedIntent, executeIntentNow]);

  const handleTriggerIntent = useCallback(
    (intent: NlCommandIntent) => {
      if (intent.mutating) {
        setPendingWriteIntent(intent);
        return;
      }
      void executeIntentNow(intent, false);
    },
    [executeIntentNow]
  );

  const results = useMemo(() => {
    const raw = query.trim();
    const q = raw.toLowerCase();

    const mathVal = safeEvalArithmetic(raw);
    const mathItems =
      mathVal !== null
        ? [
            {
              key: 'math-result',
              label: `= ${mathVal}`,
              sub: 'Press Enter to copy result to clipboard',
              kind: 'Calculate',
              badgeId: undefined as AppId | undefined,
              icon: Calculator,
              run: () => {
                void clipboardService.copyText(String(mathVal), 'Spotlight Math');
                onClose();
                onNotify(`Copied ${mathVal} to clipboard.`, 'success');
              },
            },
          ]
        : [];

    const agentItems = parsedIntent
      ? [
          {
            key: `agent-${parsedIntent.id}`,
            label: parsedIntent.title,
            sub: parsedIntent.mutating
              ? `${parsedIntent.summary} · Confirmation required`
              : `${parsedIntent.summary} · Auto-run read`,
            kind: parsedIntent.mutating ? 'Confirm Write' : 'Read · Auto',
            badgeId: undefined as AppId | undefined,
            icon: parsedIntent.mutating ? ShieldAlert : Sparkles,
            run: () => handleTriggerIntent(parsedIntent),
          },
        ]
      : [];

    const workflowItems = wfRules
      .filter((w) => q.length >= 2 && (`workflow ${w.name}`.toLowerCase().includes(q) || w.name.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((w) => {
        const safety = evaluateWorkflowSafety(w);
        return {
          key: `wf-${w.id}`,
          label: `Workflow: ${w.name}`,
          sub: w.description,
          kind: safety.requiresApproval ? 'Write Rule' : 'Read Rule',
          badgeId: undefined as AppId | undefined,
          icon: Workflow,
          run: () =>
            handleTriggerIntent({
              id: `wf-spot-${w.id}`,
              kind: 'workflow',
              title: `Run Workflow: ${w.name}`,
              summary: w.description,
              workflowId: w.id,
              safety: safety.requiresApproval ? 'write' : 'read',
              mutating: safety.requiresApproval,
            }),
        };
      });

    const appItems = APP_REGISTRY.filter(
      (a) =>
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    ).map((a) => ({
      key: `app-${a.id}`,
      label: a.name,
      sub: a.description,
      kind: 'App',
      badgeId: a.id as AppId | undefined,
      icon: a.icon,
      run: () => onOpenApp(a.id),
    }));

    const fileItems = fileHits.map((entry) => {
      const targetApp: AppId = entry.isDirectory ? 'files' : findAppForFile(entry.name);
      return {
        key: `file-${entry.path}`,
        label: entry.name,
        sub: entry.path,
        kind: entry.isDirectory ? 'Folder' : 'File',
        badgeId: targetApp as AppId | undefined,
        icon: entry.isDirectory ? Folder : File,
        run: () => onOpenApp(targetApp, { path: entry.path }),
      };
    });

    const newWinItems = APP_REGISTRY.filter(
      (a) => q.length > 0 && `new window ${a.name}`.toLowerCase().includes(q)
    ).map((a) => ({
      key: `newwin-${a.id}`,
      label: `New Window: ${a.name}`,
      sub: 'Open an independent window instance',
      kind: 'Window',
      badgeId: a.id as AppId | undefined,
      icon: CopyPlus,
      run: () => onOpenApp(a.id, undefined, { forceNewWindow: true }),
    }));

    const recentItems = recentFiles
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q))
      .slice(0, 4)
      .map((r) => ({
        key: `recent-${r.path}`,
        label: r.name,
        sub: r.path,
        kind: 'Recent',
        badgeId: r.appId as AppId | undefined,
        icon: Clock,
        run: () => onOpenApp(r.appId, { path: r.path }),
      }));

    const clipItems = clipboardService
      .getEntries()
      .filter((c) => q.length >= 2 && (q.startsWith('clip') || c.text.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((c) => ({
        key: `clip-${c.id}`,
        label: c.text.replace(/\s+/g, ' ').slice(0, 60),
        sub: `Copy snippet (${c.source})`,
        kind: 'Clipboard',
        badgeId: undefined as AppId | undefined,
        icon: Clipboard,
        run: () => {
          void clipboardService.copyText(c.text, c.source);
          onClose();
          onNotify('Copied snippet from clipboard history.', 'success');
        },
      }));

    const workspaceItems = onSwitchWorkspace
      ? [1, 2, 3, 4]
          .filter((ws) => {
            if (!q) return false;
            const hay = `ws ${ws} workspace ${ws} switch desktop ${ws}`;
            return hay.includes(q);
          })
          .map((ws) => ({
            key: `ws-${ws}`,
            label: `Switch to Workspace ${ws}${ws === activeWorkspace ? ' (Active)' : ''}`,
            sub: `Jump to virtual desktop ${ws} (Alt+Shift+${ws})`,
            kind: 'Workspace',
            badgeId: undefined as AppId | undefined,
            icon: Layers,
            run: () => {
              onClose();
              onSwitchWorkspace(ws);
              onNotify(`Switched to Workspace ${ws}.`, 'info');
            },
          }))
      : [];

    const profileItems = (Object.keys(SHELL_PROFILES) as ShellProfile[])
      .filter((pid) => {
        if (!q) return false;
        const prof = SHELL_PROFILES[pid];
        const hay = `profile os shell ${prof.id} ${prof.label} ${prof.inspiration}`.toLowerCase();
        return hay.includes(q);
      })
      .map((pid) => {
        const prof = SHELL_PROFILES[pid];
        return {
          key: `profile-${pid}`,
          label: `OS Profile: ${prof.label}${pid === shellProfile ? ' (Active)' : ''}`,
          sub: `${prof.inspiration} — ${prof.summary}`,
          kind: 'Shell',
          badgeId: undefined as AppId | undefined,
          icon: LayoutGrid,
          run: () => {
            onApplyTheme(prof.patch);
            onClose();
            onNotify(`Switched OS shell profile to ${prof.label}.`, 'success');
          },
        };
      });

    const handoffItems =
      focusedWindow && !focusedWindow.minimized && onSendHandoff
        ? (['desktop', 'tablet', 'phone'] as ContinuityTarget[])
            .filter((target) => {
              if (!q) return false;
              const label = CONTINUITY_TARGET_LABELS[target];
              const hay = `handoff continuity super device send window ${target} ${label}`.toLowerCase();
              return hay.includes(q);
            })
            .map((target) => ({
              key: `handoff-${target}`,
              label: `Handoff "${focusedWindow.title}" → ${CONTINUITY_TARGET_LABELS[target]}`,
              sub: 'HarmonyOS Super Device instant session continuity',
              kind: 'Continuity',
              badgeId: focusedWindow.appId as AppId | undefined,
              icon: Share2,
              run: () => {
                onClose();
                onSendHandoff(focusedWindow, target);
              },
            }))
        : [];

    const themes: Array<{ id: ThemeId; label: string; isLight?: boolean }> = THEME_REGISTRY.map((t) => ({
      id: t.id,
      label: `Switch Theme: ${t.name}${t.isLight ? ' (Light)' : ''}`,
      isLight: t.isLight,
    }));

    const actionItems = [
      {
        key: 'act-clipboard',
        label: 'Clipboard History',
        sub: 'View, pin, and reuse copied snippets (Ctrl+Shift+V)',
        kind: 'Service',
        badgeId: undefined as AppId | undefined,
        icon: Clipboard,
        run: () => {
          onClose();
          onOpenClipboard();
        },
      },
      {
        key: 'act-tile',
        label: 'Tile Visible Windows',
        sub: 'Arrange open windows cleanly (Alt+Shift+T)',
        kind: 'Action',
        badgeId: undefined as AppId | undefined,
        icon: LayoutGrid,
        run: () => {
          onClose();
          onTileWindows();
        },
      },
      ...(onToggleAutoTiling
        ? [
            {
              key: 'act-auto-tile',
              label: `Auto-Tile WM: ${autoTilingEnabled ? 'Disable' : 'Enable'}`,
              sub: 'Hyprland-style automatic master-stack window tiling',
              kind: 'Tiling',
              badgeId: undefined as AppId | undefined,
              icon: Layers,
              run: () => {
                onClose();
                onToggleAutoTiling();
                onNotify(
                  autoTilingEnabled ? 'Disabled automatic window tiling.' : 'Enabled automatic window tiling.',
                  'info'
                );
              },
            },
          ]
        : []),
      {
        key: 'act-av-quick',
        label: 'Run Quick Antivirus Scan',
        sub: 'Scan Desktop, Documents, Downloads & Notes via Hybrid AV',
        kind: 'Security',
        badgeId: 'security' as AppId | undefined,
        icon: ShieldCheck,
        run: () =>
          handleTriggerIntent({
            id: 'nl-security-scan-quick',
            kind: 'tool',
            title: 'Run Quick Antivirus Scan',
            summary: 'Inspect Desktop, Documents, Downloads & Notes',
            toolName: 'security.scan',
            args: { mode: 'quick' },
            safety: 'read',
            mutating: false,
          }),
      },
      {
        key: 'act-av-deep',
        label: 'Run Deep Antivirus Scan',
        sub: 'Full recursive VFS scan across home:/ including hidden folders',
        kind: 'Security',
        badgeId: 'security' as AppId | undefined,
        icon: ShieldCheck,
        run: () =>
          handleTriggerIntent({
            id: 'nl-security-scan-deep',
            kind: 'tool',
            title: 'Run Deep Antivirus Scan',
            summary: 'Inspect all files inside home:/ for signatures & heuristics',
            toolName: 'security.scan',
            args: { mode: 'deep' },
            safety: 'read',
            mutating: false,
          }),
      },
      {
        key: 'act-reset-bounds',
        label: 'Reset All Window Bounds',
        sub: 'Rescue any awkward or overlapping windows (Alt+Shift+R)',
        kind: 'Action',
        badgeId: undefined as AppId | undefined,
        icon: RotateCcw,
        run: () => {
          onClose();
          onResetAllBounds();
          onNotify('All window bounds reset inside workspace.', 'success');
        },
      },
      {
        key: 'act-taskmgr',
        label: 'Open Task Manager & Native Services',
        sub: 'Inspect windows, HAL, services & host metrics (Alt+Shift+M)',
        kind: 'System',
        badgeId: 'taskmgr' as AppId | undefined,
        icon: Activity,
        run: () => onOpenApp('taskmgr'),
      },
      {
        key: 'act-shortcuts',
        label: 'Keyboard Shortcuts',
        sub: 'View desktop chords and tiling shortcuts',
        kind: 'Help',
        badgeId: undefined as AppId | undefined,
        icon: Keyboard,
        run: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      ...themes.map((t) => ({
        key: `theme-${t.id}`,
        label: t.label,
        sub: 'Apply system appearance immediately',
        kind: 'Theme',
        badgeId: undefined as AppId | undefined,
        icon: t.isLight ? Sun : Moon,
        run: () => {
          onApplyTheme({ theme: t.id });
          onClose();
          onNotify(`Applied ${t.label.replace('Switch Theme: ', '')} theme.`, 'success');
        },
      })),
    ].filter((i) => !q || i.label.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q) || i.kind.toLowerCase().includes(q));

    return [
      ...agentItems,
      ...mathItems,
      ...workspaceItems,
      ...handoffItems,
      ...profileItems,
      ...workflowItems,
      ...fileItems,
      ...appItems,
      ...newWinItems,
      ...clipItems,
      ...recentItems,
      ...actionItems,
    ];
  }, [
    query,
    parsedIntent,
    wfRules,
    fileHits,
    recentFiles,
    activeWorkspace,
    autoTilingEnabled,
    shellProfile,
    focusedWindow,
    onSwitchWorkspace,
    onToggleAutoTiling,
    onSendHandoff,
    handleTriggerIntent,
    onOpenApp,
    onClose,
    onNotify,
    onOpenClipboard,
    onTileWindows,
    onResetAllBounds,
    onOpenShortcuts,
    onApplyTheme,
  ]);

  if (!open) return null;

  const safeSelected = Math.min(selectedIndex, Math.max(0, results.length - 1));

  const keepIndexVisible = (nextIdx: number) => {
    const container = listRef.current;
    if (!container) return;
    const item = container.children[nextIdx] as HTMLElement | undefined;
    if (!item) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < container.scrollTop) {
      container.scrollTop = Math.max(0, top - 6);
    } else if (bottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = bottom - container.clientHeight + 6;
    }
  };

  return (
    <div
      className="nos-no-print fixed inset-0 z-[105] flex items-start justify-center bg-black/50 p-3 pt-14 backdrop-blur-sm sm:p-4 sm:pt-20"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Spotlight Search"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong nos-panel-enter flex max-h-[min(78vh,540px)] w-full max-w-xl flex-col overflow-hidden rounded-[22px] border border-[var(--nos-border-strong)] shadow-2xl"
      >
        <div className="nos-ai-fluid-bar w-full shrink-0" aria-hidden="true" />
        <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--nos-border)] px-4 py-3.5">
          <Search className="h-4.5 w-4.5 shrink-0 text-[var(--nos-primary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label="Spotlight search query"
            onChange={(e) => {
              onQueryChange(e.target.value);
              setSelectedIndex(0);
              setPendingWriteIntent(null);
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => {
                  const next = Math.min(results.length - 1, i + 1);
                  requestAnimationFrame(() => keepIndexVisible(next));
                  return next;
                });
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => {
                  const next = Math.max(0, i - 1);
                  requestAnimationFrame(() => keepIndexVisible(next));
                  return next;
                });
              } else if (e.key === 'Enter' && results[safeSelected]) {
                e.preventDefault();
                results[safeSelected].run();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Spotlight Search — apps, files, math (24*7), 'bs today', or commands…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--nos-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                onQueryChange('');
                setSelectedIndex(0);
                inputRef.current?.focus({ preventScroll: true });
              }}
              className="rounded-md px-1.5 py-0.5 text-[10px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="font-mono-tabular shrink-0 rounded-md border border-[var(--nos-border)] px-1.5 py-0.5 text-[10px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
          >
            ESC
          </button>
        </div>

        {/* Write Confirmation Gate */}
        {pendingWriteIntent && (
          <div className="shrink-0 space-y-2 border-b border-amber-400/35 bg-amber-500/12 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-100">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                Confirm Mutating Command
              </span>
              <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-mono-tabular text-[10px] text-amber-200">
                {pendingWriteIntent.toolName || 'workflow'}
              </span>
            </div>
            <p className="text-[11px] text-amber-100/90">{pendingWriteIntent.title}</p>
            {pendingWriteIntent.args && (
              <pre className="max-h-24 overflow-auto rounded-lg bg-black/35 p-2 font-mono-tabular text-[10px] text-amber-100">
                {JSON.stringify(pendingWriteIntent.args, null, 2)}
              </pre>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingWriteIntent(null)}
                className="nos-btn px-2.5 py-1 text-[11px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={agentBusy}
                onClick={() => void executeIntentNow(pendingWriteIntent, false)}
                className="nos-btn nos-btn-primary px-3 py-1 text-[11px]"
              >
                <Play className="h-3 w-3" /> {agentBusy ? 'Running…' : 'Confirm & Execute'}
              </button>
            </div>
          </div>
        )}

        {/* Live Agentic Tool Output Card */}
        {agentResult && (
          <div className="shrink-0 space-y-1.5 border-b border-[var(--nos-border)] bg-black/25 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 truncate text-[11px] font-semibold">
                {agentResult.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                )}
                <span className="truncate">{agentResult.title}</span>
              </span>
              <div className="flex shrink-0 items-center gap-2 text-[10px] text-[var(--nos-muted)]">
                <span>{agentResult.autoRan ? 'Auto-read' : 'Executed'}</span>
                <button
                  type="button"
                  onClick={() => {
                    void clipboardService.copyText(JSON.stringify(agentResult.data, null, 2), 'Spotlight Result');
                    onNotify('Copied command output to clipboard.', 'success');
                  }}
                  className="flex items-center gap-1 hover:text-[var(--nos-text)]"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
              </div>
            </div>
            <pre className="max-h-32 overflow-auto rounded-lg border border-[var(--nos-border)] bg-black/35 p-2 font-mono-tabular text-[10px] leading-relaxed text-[var(--nos-text)]">
              {JSON.stringify(agentResult.data, null, 2)}
            </pre>
          </div>
        )}

        <div ref={listRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {results.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--nos-muted)]">
              No matching apps, files, or commands for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            results.map((item, idx) => {
              const Icon = item.icon;
              const isSel = idx === safeSelected;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.run}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-[background-color,transform] duration-100 ${
                    isSel ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)]' : 'hover:bg-white/8'
                  }`}
                >
                  {item.badgeId ? (
                    <AppIconBadge appId={item.badgeId} size="xs" />
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/8 text-[var(--nos-primary)]">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold">{item.label}</div>
                    <div className="truncate text-[11px] text-[var(--nos-muted)]">{item.sub}</div>
                  </div>
                  <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--nos-muted)]">{item.kind}</span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--nos-border)] bg-black/15 px-3.5 py-2 text-[10px] text-[var(--nos-muted)]">
          <span className="flex items-center gap-1.5 truncate">
            <TermIcon className="h-3 w-3 shrink-0 text-[var(--nos-primary)]" />
            <span>↑↓ Navigate · Enter Open · Try &lsquo;24*7&rsquo; or &lsquo;maps&rsquo;</span>
          </span>
          <button
            type="button"
            onClick={() => onOpenApp('plugins', { tab: 'workflows' })}
            className="shrink-0 text-[var(--nos-primary)] hover:underline"
          >
            Workflows →
          </button>
        </div>
      </div>
    </div>
  );
};
