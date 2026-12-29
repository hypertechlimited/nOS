import { isToolMutating } from '../lib/nlCommandParser';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import type {
  AppId,
  ToastItem,
  WorkflowPendingApproval,
  WorkflowRule,
  WorkflowRunLog,
} from '../types/os';
import { nativeKernel } from './kernel';
import { executeMcpTool } from './mcpTools';

const WORKFLOWS_VFS_PATH = 'home:/.nos/workflows.json';

interface PersistedWorkflowsPayload {
  rules: WorkflowRule[];
  pendingApprovals: WorkflowPendingApproval[];
  logs: WorkflowRunLog[];
}

export function evaluateWorkflowSafety(rule: Pick<WorkflowRule, 'steps' | 'allowAutoMutate'>): {
  hasWrite: boolean;
  requiresApproval: boolean;
  firstWriteStepIndex: number;
} {
  const firstWriteStepIndex = rule.steps.findIndex((step) => isToolMutating(step.toolName));
  const hasWrite = firstWriteStepIndex !== -1;
  return {
    hasWrite,
    requiresApproval: hasWrite && !rule.allowAutoMutate,
    firstWriteStepIndex,
  };
}

export function matchesVfsChangeTrigger(rule: WorkflowRule, changedPath: string): boolean {
  if (!rule.enabled || rule.triggerKind !== 'vfs_change') return false;
  if (!changedPath || changedPath.includes('/.nos/')) return false;
  const prefix = (rule.pathPrefix || '').trim();
  if (!prefix) return true;
  return changedPath.startsWith(prefix);
}

export function shouldRunIntervalRule(rule: WorkflowRule, nowMs: number): boolean {
  if (!rule.enabled || rule.triggerKind !== 'interval') return false;
  const mins = Math.max(1, Number(rule.intervalMin || 15));
  if (!rule.lastRunAt) return true;
  return nowMs - rule.lastRunAt >= mins * 60_000;
}

export function shouldRunDailyRule(rule: WorkflowRule, now: Date): boolean {
  if (!rule.enabled || rule.triggerKind !== 'daily') return false;
  if (!rule.dailyTime || !/^\d{2}:\d{2}$/.test(rule.dailyTime)) return false;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}@${hh}:${mm}`;
  if (`${hh}:${mm}` !== rule.dailyTime) return false;
  return rule.lastTriggeredMinute !== todayKey;
}

export function createStarterWorkflows(): WorkflowRule[] {
  const now = Date.now();
  return [
    {
      id: 'wf-health-audit',
      name: 'System & HAL Health Probe',
      description: 'Read-only probe of hardware capabilities and native kernel service states.',
      enabled: true,
      triggerKind: 'manual',
      allowAutoMutate: false,
      steps: [
        { id: 'st-1', toolName: 'hal.probe', args: {} },
        { id: 'st-2', toolName: 'kernel.services', args: {} },
      ],
      createdAt: now,
    },
    {
      id: 'wf-daily-brief',
      name: 'Morning BS Date & Agenda Brief',
      description: 'Computes today in Bikram Sambat and fetches scheduled calendar events.',
      enabled: false,
      triggerKind: 'daily',
      dailyTime: '09:00',
      allowAutoMutate: false,
      steps: [
        { id: 'st-1', toolName: 'clock.ad_to_bs', args: {} },
        { id: 'st-2', toolName: 'calendar.list_events', args: { date: '' } },
      ],
      createdAt: now + 1,
    },
    {
      id: 'wf-docs-audit',
      name: 'Documents Snapshot Marker',
      description: 'Watches home:/Documents/ changes, inspects directory, and queues a manifest write approval.',
      enabled: false,
      triggerKind: 'vfs_change',
      pathPrefix: 'home:/Documents/',
      allowAutoMutate: false,
      steps: [
        { id: 'st-1', toolName: 'vfs.list', args: { path: 'home:/Documents' } },
        {
          id: 'st-2',
          toolName: 'vfs.write',
          args: {
            path: 'home:/Documents/workspace-audit.txt',
            content: 'Documents activity verified by workflowd.\n',
          },
        },
      ],
      createdAt: now + 2,
    },
  ];
}

function isPersistedPayload(val: unknown): val is PersistedWorkflowsPayload {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return Array.isArray(obj.rules);
}

class WorkflowDaemonService {
  private rules: WorkflowRule[] = [];
  private pendingApprovals: WorkflowPendingApproval[] = [];
  private logs: WorkflowRunLog[] = [];
  private loadError: string | null = null;
  private listeners = new Set<() => void>();
  private userId = 'local';
  private initialized = false;
  private notifier: ((msg: string, tone?: ToastItem['tone'], appId?: AppId) => void) | null = null;
  private intervalHandle: number | null = null;
  private vfsListener: ((e: Event) => void) | null = null;
  private executingRules = new Set<string>();

  constructor() {
    nativeKernel.registerHooks('workflowd', {
      onRestart: async () => {
        this.stopWatchers();
        this.startWatchers();
        this.syncKernelStatus();
      },
      onStop: () => {
        this.stopWatchers();
      },
      onStart: () => {
        this.startWatchers();
        this.syncKernelStatus();
      },
    });
  }

  private storageKey(): string {
    return `nos:workflows:v1:${this.userId}`;
  }

  private emit(): void {
    this.syncKernelStatus();
    for (const fn of this.listeners) fn();
  }

  private syncKernelStatus(): void {
    const activeCount = this.rules.filter((r) => r.enabled).length;
    const pendingCount = this.pendingApprovals.length;
    const detail = pendingCount > 0
      ? `${activeCount} active rule(s) · ${pendingCount} awaiting approval`
      : `${activeCount} active · ${this.rules.length} total rules`;
    nativeKernel.updateStatus('workflowd', 'running', detail);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): {
    rules: WorkflowRule[];
    pendingApprovals: WorkflowPendingApproval[];
    logs: WorkflowRunLog[];
    loadError: string | null;
  } {
    return {
      rules: this.rules,
      pendingApprovals: this.pendingApprovals,
      logs: this.logs,
      loadError: this.loadError,
    };
  }

  private saveLocal(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const payload: PersistedWorkflowsPayload = {
        rules: this.rules,
        pendingApprovals: this.pendingApprovals,
        logs: this.logs.slice(0, 40),
      };
      localStorage.setItem(this.storageKey(), JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }

  private async persist(): Promise<void> {
    this.saveLocal();
    const payload: PersistedWorkflowsPayload = {
      rules: this.rules,
      pendingApprovals: this.pendingApprovals,
      logs: this.logs.slice(0, 40),
    };
    try {
      await vfsWriteText(WORKFLOWS_VFS_PATH, JSON.stringify(payload, null, 2));
    } catch {
      // keep local copy if VFS write temporarily fails
    }
  }

  async init(
    userId: string,
    notify?: (msg: string, tone?: ToastItem['tone'], appId?: AppId) => void
  ): Promise<void> {
    this.notifier = notify || null;
    if (this.initialized && this.userId === userId) {
      return;
    }
    this.userId = userId;
    this.initialized = true;

    // Warm start from localStorage
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = JSON.parse(localStorage.getItem(this.storageKey()) || 'null');
        if (isPersistedPayload(raw)) {
          this.rules = raw.rules;
          this.pendingApprovals = Array.isArray(raw.pendingApprovals) ? raw.pendingApprovals : [];
          this.logs = Array.isArray(raw.logs) ? raw.logs : [];
        }
      } catch {
        // ignore
      }
    }

    const vfsRes = await vfsReadJson<PersistedWorkflowsPayload>(
      WORKFLOWS_VFS_PATH,
      { rules: [], pendingApprovals: [], logs: [] },
      isPersistedPayload
    );

    if (vfsRes.error) {
      this.loadError = vfsRes.error;
      if (this.rules.length === 0) {
        this.rules = createStarterWorkflows();
      }
    } else if (vfsRes.notFound) {
      this.loadError = null;
      if (this.rules.length === 0) {
        this.rules = createStarterWorkflows();
        await this.persist();
      }
    } else {
      this.loadError = null;
      this.rules = vfsRes.data.rules;
      this.pendingApprovals = Array.isArray(vfsRes.data.pendingApprovals) ? vfsRes.data.pendingApprovals : [];
      this.logs = Array.isArray(vfsRes.data.logs) ? vfsRes.data.logs : [];
      this.saveLocal();
    }

    this.startWatchers();
    this.emit();
  }

  async reloadFromVfs(): Promise<void> {
    this.initialized = false;
    await this.init(this.userId, this.notifier || undefined);
  }

  private startWatchers(): void {
    if (typeof window === 'undefined') return;
    if (this.intervalHandle === null) {
      this.intervalHandle = window.setInterval(() => {
        void this.checkTimedTriggers();
      }, 15_000);
    }
    if (!this.vfsListener) {
      this.vfsListener = (e: Event) => {
        const detail = (e as CustomEvent<{ path?: string }>).detail;
        const changedPath = detail?.path || '';
        for (const rule of this.rules) {
          if (matchesVfsChangeTrigger(rule, changedPath)) {
            void this.runRule(rule.id, { interactiveConfirmed: false });
          }
        }
      };
      window.addEventListener('nos:vfs-changed', this.vfsListener);
    }
  }

  private stopWatchers(): void {
    if (typeof window === 'undefined') return;
    if (this.intervalHandle !== null) {
      window.clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    if (this.vfsListener) {
      window.removeEventListener('nos:vfs-changed', this.vfsListener);
      this.vfsListener = null;
    }
  }

  private async checkTimedTriggers(): Promise<void> {
    const svc = nativeKernel.getService('workflowd');
    if (svc?.status === 'stopped') return;
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    for (const rule of this.rules) {
      if (shouldRunIntervalRule(rule, nowMs)) {
        await this.runRule(rule.id, { interactiveConfirmed: false });
      } else if (shouldRunDailyRule(rule, nowDate)) {
        const hh = String(nowDate.getHours()).padStart(2, '0');
        const mm = String(nowDate.getMinutes()).padStart(2, '0');
        const todayKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}@${hh}:${mm}`;
        this.rules = this.rules.map((r) => (r.id === rule.id ? { ...r, lastTriggeredMinute: todayKey } : r));
        await this.runRule(rule.id, { interactiveConfirmed: false });
      }
    }
  }

  async addRule(input: Omit<WorkflowRule, 'id' | 'createdAt'>): Promise<WorkflowRule> {
    const created: WorkflowRule = {
      ...input,
      id: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: Date.now(),
    };
    this.rules = [created, ...this.rules];
    await this.persist();
    this.emit();
    return created;
  }

  async toggleRule(ruleId: string): Promise<void> {
    this.rules = this.rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r));
    await this.persist();
    this.emit();
  }

  async toggleAutoMutate(ruleId: string): Promise<void> {
    this.rules = this.rules.map((r) => (r.id === ruleId ? { ...r, allowAutoMutate: !r.allowAutoMutate } : r));
    await this.persist();
    this.emit();
  }

  async removeRule(ruleId: string): Promise<void> {
    this.rules = this.rules.filter((r) => r.id !== ruleId);
    this.pendingApprovals = this.pendingApprovals.filter((p) => p.ruleId !== ruleId);
    await this.persist();
    this.emit();
  }

  async runRule(
    ruleId: string,
    opts: { interactiveConfirmed?: boolean; startFromStep?: number } = {}
  ): Promise<WorkflowRunLog> {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) {
      throw new Error(`Workflow "${ruleId}" not found.`);
    }
    if (this.executingRules.has(ruleId)) {
      throw new Error(`Workflow "${rule.name}" is already running.`);
    }
    this.executingRules.add(ruleId);

    const t0 = Date.now();
    const startIdx = opts.startFromStep ?? 0;

    try {
      for (let i = startIdx; i < rule.steps.length; i += 1) {
        const step = rule.steps[i];
        const mutating = isToolMutating(step.toolName);
        if (mutating && !opts.interactiveConfirmed && !rule.allowAutoMutate) {
          const approval: WorkflowPendingApproval = {
            id: `appr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            ruleId: rule.id,
            ruleName: rule.name,
            stepIndex: i,
            toolName: step.toolName,
            args: step.args,
            reason: 'Mutating workflow step paused for user confirmation.',
            createdAt: Date.now(),
          };
          this.pendingApprovals = [approval, ...this.pendingApprovals].slice(0, 20);
          this.rules = this.rules.map((r) => (r.id === rule.id ? { ...r, lastRunAt: Date.now() } : r));
          const log: WorkflowRunLog = {
            id: `log-${Date.now()}`,
            ruleId: rule.id,
            ruleName: rule.name,
            triggerKind: rule.triggerKind,
            status: 'awaiting_approval',
            summary: `Paused before write step "${step.toolName}" (#${i + 1}) awaiting user approval.`,
            startedAt: t0,
            durationMs: Date.now() - t0,
          };
          this.logs = [log, ...this.logs].slice(0, 40);
          await this.persist();
          this.emit();
          this.notifier?.(
            `Workflow "${rule.name}" needs confirmation for ${step.toolName}. Open Plugins -> Workflows to approve.`,
            'warning',
            'plugins'
          );
          return log;
        }

        await executeMcpTool(step.toolName, step.args);
      }

      this.rules = this.rules.map((r) => (r.id === rule.id ? { ...r, lastRunAt: Date.now() } : r));
      const okLog: WorkflowRunLog = {
        id: `log-${Date.now()}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerKind: rule.triggerKind,
        status: 'ok',
        summary: `Completed ${rule.steps.length - startIdx} step(s): ${rule.steps.slice(startIdx).map((s) => s.toolName).join(' -> ')}`,
        startedAt: t0,
        durationMs: Date.now() - t0,
      };
      this.logs = [okLog, ...this.logs].slice(0, 40);
      await this.persist();
      this.emit();
      return okLog;
    } catch (err) {
      const errLog: WorkflowRunLog = {
        id: `log-${Date.now()}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerKind: rule.triggerKind,
        status: 'error',
        summary: err instanceof Error ? err.message : String(err),
        startedAt: t0,
        durationMs: Date.now() - t0,
      };
      this.logs = [errLog, ...this.logs].slice(0, 40);
      await this.persist();
      this.emit();
      return errLog;
    } finally {
      this.executingRules.delete(ruleId);
    }
  }

  async approvePending(approvalId: string): Promise<WorkflowRunLog | null> {
    const item = this.pendingApprovals.find((a) => a.id === approvalId);
    if (!item) return null;
    this.pendingApprovals = this.pendingApprovals.filter((a) => a.id !== approvalId);
    await this.persist();
    this.emit();
    return this.runRule(item.ruleId, {
      interactiveConfirmed: true,
      startFromStep: item.stepIndex,
    });
  }

  async dismissPending(approvalId: string): Promise<void> {
    this.pendingApprovals = this.pendingApprovals.filter((a) => a.id !== approvalId);
    await this.persist();
    this.emit();
  }
}

export const workflowService = new WorkflowDaemonService();
