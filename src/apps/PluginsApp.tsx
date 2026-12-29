import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Copy,
  Database,
  FolderTree,
  Globe,
  Layers,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Square,
  Terminal as TermIcon,
  Trash2,
  Workflow,
  Wrench,
} from 'lucide-react';
import { getToolSafety } from '../lib/nlCommandParser';
import { vfsReadText, vfsWriteText } from '../lib/vfs';
import { loadWasmMath } from '../lib/wasm';
import { clipboardService } from '../services/clipboardService';
import { BUILT_IN_CONNECTOR_META, MCP_TOOL_SPECS } from '../services/mcpTools';
import { evaluateWorkflowSafety, workflowService } from '../services/workflowService';
import { OsCheckbox, OsSwitch } from '../components/ui/ExpressiveControls';
import type {
  AppRuntimeProps,
  McpToolSafety,
  WorkflowRule,
  WorkflowTriggerKind,
} from '../types/os';

type CapabilityKey = 'notifications' | 'storage.kv' | 'vfs.opfs.read' | 'vfs.opfs.write' | 'clipboard';
type PluginTab = 'mcp' | 'workflows' | 'sandbox';

interface RpcLog {
  id: number;
  time: string;
  method: string;
  status: 'allowed' | 'denied' | 'error';
  detail: string;
}

interface McpToolDefinition {
  name: string;
  description: string;
  safety: McpToolSafety;
  inputSchema: Record<string, unknown>;
  defaultArgs: Record<string, unknown>;
  run?: (args: Record<string, unknown>) => Promise<unknown>;
}

interface McpConnector {
  id: string;
  name: string;
  kind: 'native' | 'remote';
  endpoint?: string;
  bearerToken?: string;
  description: string;
  enabled: boolean;
  tools: McpToolDefinition[];
}

interface CustomMcpEndpoint {
  id: string;
  name: string;
  endpoint: string;
  bearerToken?: string;
}

const CUSTOM_MCP_STORAGE_KEY = 'nos:custom-mcp-endpoints:v1';

const DEFAULT_PLUGIN_CODE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';">
<style>
  body { margin: 0; padding: 18px; font-family: system-ui, sans-serif; background: #0c1424; color: #e2e8f0; }
  button { margin: 4px 6px 4px 0; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.16); background: rgba(109,168,255,.18); color: #e2e8f0; cursor: pointer; }
  pre { margin-top: 12px; padding: 10px; border-radius: 10px; background: rgba(0,0,0,.35); font-size: 12px; white-space: pre-wrap; }
</style>
</head>
<body>
  <h3 style="margin:0 0 8px">Sandboxed Plugin Harness</h3>
  <p style="margin:0 0 12px;font-size:12px;color:#94a3b8">Opaque origin (no allow-same-origin). All host access routes through gated RPC.</p>
  <button onclick="rpc('notifications', { message: 'Hello from sandboxed plugin!' })">Notify Host</button>
  <button onclick="rpc('storage.kv', { op: 'set', key: 'ping', value: Date.now() })">Write KV</button>
  <button onclick="rpc('vfs.opfs.write', { path: 'opfs:/plugin-note.txt', content: 'Written from isolated plugin' })">Write OPFS</button>
  <button onclick="rpc('vfs.opfs.read', { path: 'opfs:/plugin-note.txt' })">Read OPFS</button>
  <pre id="out">Ready.</pre>
  <script>
    let seq = 0;
    const out = document.getElementById('out');
    function rpc(method, params) {
      const id = ++seq;
      parent.postMessage({ type: 'nos-plugin-rpc', id, method, params }, '*');
    }
    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'nos-plugin-reply') {
        out.textContent = JSON.stringify(e.data, null, 2);
      }
    });
  </script>
</body>
</html>`;

async function sendJsonRpc(
  endpoint: string,
  method: string,
  params: Record<string, unknown>,
  bearerToken?: string
): Promise<unknown> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken?.trim()) {
    headers.Authorization = `Bearer ${bearerToken.trim()}`;
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(json.error.message || JSON.stringify(json.error));
  }
  return json.result ?? json;
}

export const PluginsApp: React.FC<AppRuntimeProps> = ({ args, notify, playSound }) => {
  const [activeTab, setActiveTab] = useState<PluginTab>(() =>
    args?.tab === 'workflows' || args?.tab === 'sandbox' ? args.tab : 'mcp'
  );

  useEffect(() => {
    if (args?.tab === 'mcp' || args?.tab === 'workflows' || args?.tab === 'sandbox') {
      setActiveTab(args.tab);
    }
  }, [args?.tab]);

  // Workflow Daemon subscription
  const [wfSnapshot, setWfSnapshot] = useState(() => workflowService.getSnapshot());
  useEffect(() => {
    return workflowService.subscribe(() => {
      setWfSnapshot(workflowService.getSnapshot());
    });
  }, []);

  const [newWfOpen, setNewWfOpen] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfTrigger, setNewWfTrigger] = useState<WorkflowTriggerKind>('manual');
  const [newWfIntervalMin, setNewWfIntervalMin] = useState(15);
  const [newWfDailyTime, setNewWfDailyTime] = useState('09:00');
  const [newWfPathPrefix, setNewWfPathPrefix] = useState('home:/Documents/');
  const [newWfTool, setNewWfTool] = useState(MCP_TOOL_SPECS[0]?.name || 'hal.probe');
  const [newWfArgs, setNewWfArgs] = useState(JSON.stringify(MCP_TOOL_SPECS[0]?.defaultArgs || {}, null, 2));
  const [confirmRunRuleId, setConfirmRunRuleId] = useState<string | null>(null);

  // Built-in MCP Connector enabled flags
  const [enabledConnectors, setEnabledConnectors] = useState<Record<string, boolean>>({
    'mcp-vfs': true,
    'mcp-system': true,
    'mcp-workspace': true,
  });

  // Custom remote MCP servers persisted locally
  const [customEndpoints, setCustomEndpoints] = useState<CustomMcpEndpoint[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_MCP_STORAGE_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [remoteToolsMap, setRemoteToolsMap] = useState<Record<string, McpToolDefinition[]>>({});
  const [newEndpointName, setNewEndpointName] = useState('');
  const [newEndpointUrl, setNewEndpointUrl] = useState('');
  const [newEndpointToken, setNewEndpointToken] = useState('');
  const [addRemoteOpen, setAddRemoteOpen] = useState(false);

  const builtInConnectors = useMemo<McpConnector[]>(
    () =>
      BUILT_IN_CONNECTOR_META.map((meta) => ({
        id: meta.id,
        name: meta.name,
        kind: 'native' as const,
        description: meta.description,
        enabled: enabledConnectors[meta.id] !== false,
        tools: MCP_TOOL_SPECS.filter((t) => t.connectorId === meta.id).map((t) => ({
          name: t.name,
          description: t.description,
          safety: t.safety,
          inputSchema: t.inputSchema,
          defaultArgs: t.defaultArgs,
          run: t.run,
        })),
      })),
    [enabledConnectors]
  );

  const remoteConnectors = useMemo<McpConnector[]>(
    () =>
      customEndpoints.map((ep) => ({
        id: ep.id,
        name: ep.name,
        kind: 'remote',
        endpoint: ep.endpoint,
        bearerToken: ep.bearerToken,
        description: `JSON-RPC 2.0 MCP endpoint (${ep.endpoint})`,
        enabled: enabledConnectors[ep.id] !== false,
        tools: remoteToolsMap[ep.id] || [],
      })),
    [customEndpoints, enabledConnectors, remoteToolsMap]
  );

  const allConnectors = useMemo(() => [...builtInConnectors, ...remoteConnectors], [builtInConnectors, remoteConnectors]);
  const [selectedConnectorId, setSelectedConnectorId] = useState('mcp-vfs');
  const activeConnector = allConnectors.find((c) => c.id === selectedConnectorId) || allConnectors[0];

  const [selectedToolName, setSelectedToolName] = useState('vfs.list');
  const activeTool =
    activeConnector.tools.find((t) => t.name === selectedToolName) || activeConnector.tools[0] || null;

  const [argsJson, setArgsJson] = useState(JSON.stringify({ path: 'home:/Documents' }, null, 2));
  const [toolBusy, setToolBusy] = useState(false);
  const [pendingConfirmArgs, setPendingConfirmArgs] = useState<Record<string, unknown> | null>(null);
  const [toolOutput, setToolOutput] = useState<{
    ok: boolean;
    durationMs: number;
    data: unknown;
  } | null>(null);

  useEffect(() => {
    if (activeTool) {
      setSelectedToolName(activeTool.name);
      setArgsJson(JSON.stringify(activeTool.defaultArgs, null, 2));
      setToolOutput(null);
      setPendingConfirmArgs(null);
    }
  }, [activeConnector.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectTool = (tool: McpToolDefinition) => {
    setSelectedToolName(tool.name);
    setArgsJson(JSON.stringify(tool.defaultArgs, null, 2));
    setToolOutput(null);
    setPendingConfirmArgs(null);
  };

  const discoverRemoteTools = useCallback(
    async (connector: McpConnector) => {
      if (!connector.endpoint) return;
      try {
        const res = (await sendJsonRpc(connector.endpoint, 'tools/list', {}, connector.bearerToken)) as {
          tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>;
        };
        const discovered: McpToolDefinition[] = (res?.tools || []).map((t) => ({
          name: t.name,
          description: t.description || 'Remote MCP tool',
          safety: getToolSafety(t.name),
          inputSchema: t.inputSchema || { type: 'object', properties: {} },
          defaultArgs: {},
        }));
        setRemoteToolsMap((prev) => ({ ...prev, [connector.id]: discovered }));
        notify(`Loaded ${discovered.length} tool(s) from ${connector.name}.`, 'success', 'plugins');
      } catch (err) {
        notify(
          `MCP discovery failed (${err instanceof Error ? err.message : 'CORS/network error'}).`,
          'error',
          'plugins'
        );
      }
    },
    [notify]
  );

  const executeSelectedTool = async (parsedArgs: Record<string, unknown>) => {
    if (!activeTool) return;
    setToolBusy(true);
    setPendingConfirmArgs(null);
    const t0 = performance.now();
    try {
      let data: unknown;
      if (activeConnector.kind === 'native' && activeTool.run) {
        data = await activeTool.run(parsedArgs);
      } else if (activeConnector.endpoint) {
        data = await sendJsonRpc(
          activeConnector.endpoint,
          'tools/call',
          { name: activeTool.name, arguments: parsedArgs },
          activeConnector.bearerToken
        );
      }
      setToolOutput({ ok: true, durationMs: Math.round(performance.now() - t0), data });
    } catch (err) {
      setToolOutput({
        ok: false,
        durationMs: Math.round(performance.now() - t0),
        data: { error: err instanceof Error ? err.message : String(err) },
      });
    } finally {
      setToolBusy(false);
    }
  };

  const runSelectedTool = async () => {
    if (!activeTool) return;
    if (!activeConnector.enabled) {
      notify(`Enable "${activeConnector.name}" before invoking tools.`, 'warning', 'plugins');
      return;
    }
    let parsedArgs: Record<string, unknown>;
    try {
      parsedArgs = argsJson.trim() ? JSON.parse(argsJson) : {};
    } catch {
      notify('Arguments must be valid JSON.', 'error', 'plugins');
      return;
    }
    if (activeTool.safety === 'write' || activeConnector.kind === 'remote') {
      setPendingConfirmArgs(parsedArgs);
      return;
    }
    await executeSelectedTool(parsedArgs);
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newWfName.trim();
    if (!cleanName) {
      notify('Workflow name is required.', 'warning', 'plugins');
      return;
    }
    let parsedArgs: Record<string, unknown>;
    try {
      parsedArgs = newWfArgs.trim() ? JSON.parse(newWfArgs) : {};
    } catch {
      notify('Step arguments must be valid JSON.', 'error', 'plugins');
      return;
    }
    await workflowService.addRule({
      name: cleanName,
      description: `Runs ${newWfTool} on ${newWfTrigger} trigger`,
      enabled: true,
      triggerKind: newWfTrigger,
      intervalMin: newWfTrigger === 'interval' ? Math.max(1, newWfIntervalMin) : undefined,
      dailyTime: newWfTrigger === 'daily' ? newWfDailyTime : undefined,
      pathPrefix: newWfTrigger === 'vfs_change' ? newWfPathPrefix.trim() : undefined,
      allowAutoMutate: false,
      steps: [{ id: `st-${Date.now()}`, toolName: newWfTool, args: parsedArgs }],
    });
    setNewWfName('');
    setNewWfOpen(false);
    playSound('sync');
    notify(`Created workflow "${cleanName}".`, 'success', 'plugins');
  };

  const handleRunWorkflowRule = async (rule: WorkflowRule) => {
    const safety = evaluateWorkflowSafety(rule);
    if (safety.hasWrite && confirmRunRuleId !== rule.id) {
      setConfirmRunRuleId(rule.id);
      return;
    }
    setConfirmRunRuleId(null);
    const log = await workflowService.runRule(rule.id, { interactiveConfirmed: true });
    playSound(log.status === 'ok' ? 'sync' : 'notify');
    notify(log.summary, log.status === 'error' ? 'error' : 'info', 'plugins');
  };

  const handleAddCustomEndpoint = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newEndpointName.trim();
    const cleanUrl = newEndpointUrl.trim();
    if (!cleanName || !/^https?:\/\//i.test(cleanUrl)) {
      notify('Provide a connector name and valid http(s):// MCP JSON-RPC URL.', 'warning', 'plugins');
      return;
    }
    const created: CustomMcpEndpoint = {
      id: `mcp-remote-${Date.now()}`,
      name: cleanName,
      endpoint: cleanUrl,
      bearerToken: newEndpointToken.trim() || undefined,
    };
    const next = [...customEndpoints, created];
    setCustomEndpoints(next);
    try {
      localStorage.setItem(CUSTOM_MCP_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setNewEndpointName('');
    setNewEndpointUrl('');
    setNewEndpointToken('');
    setAddRemoteOpen(false);
    setSelectedConnectorId(created.id);
    notify(`Added MCP connector "${cleanName}". Click Refresh Tools to inspect.`, 'success', 'plugins');
  };

  const removeCustomEndpoint = (id: string) => {
    const next = customEndpoints.filter((e) => e.id !== id);
    setCustomEndpoints(next);
    try {
      localStorage.setItem(CUSTOM_MCP_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (selectedConnectorId === id) setSelectedConnectorId('mcp-vfs');
  };

  // Legacy Sandboxed Plugin Harness states
  const [caps, setCaps] = useState<Record<CapabilityKey, boolean>>({
    notifications: true,
    'storage.kv': true,
    'vfs.opfs.read': false,
    'vfs.opfs.write': false,
    clipboard: false,
  });
  const [code, setCode] = useState(DEFAULT_PLUGIN_CODE);
  const [runningCode, setRunningCode] = useState<string | null>(DEFAULT_PLUGIN_CODE);
  const [logs, setLogs] = useState<RpcLog[]>([]);
  const [wasmResult, setWasmResult] = useState<string>('');
  const [workerResult, setWorkerResult] = useState<string>('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const kvStore = useRef<Map<string, string>>(new Map());
  const logSeq = useRef(0);
  const rpcTimestamps = useRef<number[]>([]);

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const msg = event.data;
      if (!msg || msg.type !== 'nos-plugin-rpc' || typeof msg.method !== 'string') return;

      const reply = (payload: Record<string, unknown>) => {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'nos-plugin-reply', id: msg.id, ...payload },
          '*'
        );
      };

      const now = Date.now();
      rpcTimestamps.current = rpcTimestamps.current.filter((t) => now - t < 10_000);
      if (rpcTimestamps.current.length >= 30) {
        reply({ ok: false, error: 'RPC rate limit exceeded.' });
        return;
      }
      rpcTimestamps.current.push(now);

      const method = msg.method as CapabilityKey;
      const addLog = (status: RpcLog['status'], detail: string) => {
        setLogs((prev) => [
          { id: ++logSeq.current, time: new Date().toLocaleTimeString(), method, status, detail },
          ...prev.slice(0, 39),
        ]);
      };

      if (!(method in caps) || !caps[method]) {
        addLog('denied', 'Permission denied by host policy.');
        reply({ ok: false, error: `Capability "${method}" is denied.` });
        return;
      }

      try {
        if (method === 'notifications') {
          const text = String(msg.params?.message || '').slice(0, 120);
          notify(`[Plugin] ${text}`, 'info');
          addLog('allowed', text);
          reply({ ok: true });
        } else if (method === 'storage.kv') {
          const op = String(msg.params?.op || 'get');
          const key = String(msg.params?.key || '').slice(0, 64);
          if (op === 'set') {
            const val = String(msg.params?.value ?? '').slice(0, 1024);
            kvStore.current.set(key, val);
            addLog('allowed', `set ${key}`);
            reply({ ok: true });
          } else {
            const val = kvStore.current.get(key) ?? null;
            addLog('allowed', `get ${key}`);
            reply({ ok: true, value: val });
          }
        } else if (method === 'vfs.opfs.write') {
          const target = String(msg.params?.path || '');
          if (!target.startsWith('opfs:/')) throw new Error('Only opfs:/ paths allowed');
          await vfsWriteText(target, String(msg.params?.content || '').slice(0, 64 * 1024));
          addLog('allowed', `wrote ${target}`);
          reply({ ok: true });
        } else if (method === 'vfs.opfs.read') {
          const target = String(msg.params?.path || '');
          if (!target.startsWith('opfs:/')) throw new Error('Only opfs:/ paths allowed');
          const text = await vfsReadText(target);
          addLog('allowed', `read ${target}`);
          reply({ ok: true, content: text });
        } else if (method === 'clipboard') {
          const text = String(msg.params?.text || '').slice(0, 1024);
          await clipboardService.copyText(text, 'Plugin');
          addLog('allowed', 'copied text');
          reply({ ok: true });
        }
      } catch (err) {
        const msgText = err instanceof Error ? err.message : 'RPC error';
        addLog('error', msgText);
        reply({ ok: false, error: msgText });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [caps, notify]);

  const runWasmTest = async () => {
    const t0 = performance.now();
    const mod = await loadWasmMath();
    const sum = mod.add(19, 23);
    const fib32 = mod.fib(32);
    const dt = (performance.now() - t0).toFixed(2);
    setWasmResult(`add(19, 23) = ${sum} · fib(32) = ${fib32} (${dt} ms)`);
  };

  const runWorkerTest = () => {
    const src = `self.onmessage = () => { let s = 0; for (let i = 0; i < 5e6; i++) s += i & 7; self.postMessage(s); };`;
    const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
    const worker = new Worker(url);
    const t0 = performance.now();
    worker.onmessage = (e) => {
      setWorkerResult(`Blob Worker finished sum=${e.data} in ${(performance.now() - t0).toFixed(1)} ms`);
      worker.terminate();
      URL.revokeObjectURL(url);
    };
    worker.postMessage(null);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs">
      {/* Top Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-black/20 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('mcp')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${activeTab === 'mcp' ? 'nos-btn-primary' : ''}`}
          >
            <PlugZap className="h-3.5 w-3.5" /> MCP Tools
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('workflows')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${activeTab === 'workflows' ? 'nos-btn-primary' : ''}`}
          >
            <Workflow className="h-3.5 w-3.5" /> Workflows
            {wfSnapshot.pendingApprovals.length > 0 && (
              <span className="ml-1 rounded bg-amber-400 px-1.5 py-0.2 font-mono-tabular text-[9px] font-bold text-black">
                {wfSnapshot.pendingApprovals.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sandbox')}
            className={`nos-btn py-1 px-2.5 text-[11px] ${activeTab === 'sandbox' ? 'nos-btn-primary' : ''}`}
          >
            <Shield className="h-3.5 w-3.5" /> Sandbox
          </button>
        </div>

        {activeTab === 'mcp' && (
          <button
            type="button"
            onClick={() => setAddRemoteOpen((v) => !v)}
            className="nos-btn py-1 px-2.5 text-[11px]"
          >
            <Plus className="h-3.5 w-3.5" /> Connect Remote MCP
          </button>
        )}
        {activeTab === 'workflows' && (
          <button
            type="button"
            onClick={() => setNewWfOpen((v) => !v)}
            className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]"
          >
            <Plus className="h-3.5 w-3.5" /> New Workflow Rule
          </button>
        )}
      </div>

      {activeTab === 'mcp' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:overflow-hidden md:flex-row">
          {/* Connectors Sidebar */}
          <aside className="w-full shrink-0 md:overflow-y-auto border-b border-[var(--nos-border)] bg-black/15 p-3 md:w-64 md:border-b-0 md:border-r space-y-2">
            {addRemoteOpen && (
              <form
                onSubmit={handleAddCustomEndpoint}
                className="rounded-xl border border-[var(--nos-primary)]/40 bg-[var(--nos-primary)]/8 p-2.5 space-y-1.5"
              >
                <div className="text-[11px] font-semibold">Custom HTTP MCP Server</div>
                <input
                  type="text"
                  value={newEndpointName}
                  onChange={(e) => setNewEndpointName(e.target.value)}
                  placeholder="Name (e.g. Local Tools)"
                  className="nos-input py-1 text-[11px]"
                />
                <input
                  type="url"
                  value={newEndpointUrl}
                  onChange={(e) => setNewEndpointUrl(e.target.value)}
                  placeholder="http://localhost:8787/mcp"
                  className="nos-input py-1 text-[11px]"
                />
                <input
                  type="password"
                  value={newEndpointToken}
                  onChange={(e) => setNewEndpointToken(e.target.value)}
                  placeholder="Bearer token (optional)"
                  className="nos-input py-1 text-[11px]"
                />
                <div className="flex justify-end gap-1.5 pt-1">
                  <button type="button" onClick={() => setAddRemoteOpen(false)} className="nos-btn py-1 px-2 text-[10px]">
                    Cancel
                  </button>
                  <button type="submit" className="nos-btn nos-btn-primary py-1 px-2.5 text-[10px]">
                    Add
                  </button>
                </div>
              </form>
            )}

            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Registered Connectors ({allConnectors.length})
            </div>

            {allConnectors.map((conn) => {
              const selected = conn.id === activeConnector.id;
              const Icon =
                conn.id === 'mcp-vfs'
                  ? FolderTree
                  : conn.id === 'mcp-system'
                  ? Cpu
                  : conn.id === 'mcp-workspace'
                  ? Layers
                  : Globe;
              return (
                <div
                  key={conn.id}
                  onClick={() => setSelectedConnectorId(conn.id)}
                  className={`cursor-pointer rounded-xl border p-2.5 transition-colors ${
                    selected
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/14'
                      : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/8'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
                      <span className="truncate font-semibold">{conn.name}</span>
                    </div>
                    <OsSwitch
                      size="sm"
                      checked={conn.enabled}
                      ariaLabel={`Toggle ${conn.name}`}
                      onChange={(next) =>
                        setEnabledConnectors((prev) => ({ ...prev, [conn.id]: next }))
                      }
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                    <span>
                      {conn.kind === 'native' ? 'Native Service' : 'JSON-RPC Remote'} · {conn.tools.length} tools
                    </span>
                    {conn.kind === 'remote' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCustomEndpoint(conn.id);
                        }}
                        className="text-red-400 hover:text-red-300"
                        title="Remove connector"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Tools & Runner Pane */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col md:overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-black/10 px-4 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{activeConnector.name}</span>
                  <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    {activeConnector.enabled ? 'Connected' : 'Disabled'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[var(--nos-muted)]">{activeConnector.description}</p>
              </div>
              {activeConnector.kind === 'remote' && (
                <button
                  type="button"
                  onClick={() => void discoverRemoteTools(activeConnector)}
                  className="nos-btn py-1 px-2.5 text-[11px]"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh tools/list
                </button>
              )}
            </div>

            <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] lg:grid-rows-1 lg:grid-cols-[235px_1fr]">
              {/* Tools list */}
              <div className="max-h-48 overflow-y-auto border-b border-[var(--nos-border)] bg-black/10 p-2.5 space-y-1 lg:max-h-none lg:border-b-0 lg:border-r">
                <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                  Available Tools
                </div>
                {activeConnector.tools.length === 0 ? (
                  <p className="px-1 py-4 text-[11px] text-[var(--nos-muted)]">
                    No tools discovered yet. Click &ldquo;Refresh tools/list&rdquo; to query this MCP server.
                  </p>
                ) : (
                  activeConnector.tools.map((tool) => {
                    const isSel = activeTool?.name === tool.name;
                    const isWrite = tool.safety === 'write' || activeConnector.kind === 'remote';
                    return (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() => selectTool(tool)}
                        className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors ${
                          isSel
                            ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/14'
                            : 'border-transparent hover:bg-white/8'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 font-mono-tabular text-[11px] font-semibold">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <Wrench className="h-3 w-3 shrink-0 text-[var(--nos-primary)]" />
                            <span className="truncate">{tool.name}</span>
                          </span>
                          <span
                            className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-medium ${
                              isWrite
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {isWrite ? 'Write' : 'Read'}
                          </span>
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[10px] text-[var(--nos-muted)]">
                          {tool.description}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Inspector & Output */}
              <div className="flex min-h-0 flex-col overflow-y-auto p-3.5 space-y-3">
                {activeTool ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-sm font-semibold">{activeTool.name}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                              activeTool.safety === 'write' || activeConnector.kind === 'remote'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {activeTool.safety === 'write' || activeConnector.kind === 'remote'
                              ? 'Write · Confirm'
                              : 'Read · Auto'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--nos-muted)]">{activeTool.description}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runSelectedTool()}
                        disabled={toolBusy}
                        className="nos-btn nos-btn-primary py-1.5 px-3 text-xs"
                      >
                        <Play className="h-3.5 w-3.5" /> {toolBusy ? 'Calling…' : 'Invoke Tool'}
                      </button>
                    </div>

                    {pendingConfirmArgs && (
                      <div className="rounded-xl border border-amber-400/45 bg-amber-500/12 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
                          <ShieldAlert className="h-4 w-4 text-amber-400" />
                          Confirm Mutating Action ({activeTool.name})
                        </div>
                        <pre className="max-h-28 overflow-auto rounded-lg bg-black/35 p-2 font-mono-tabular text-[10px] text-amber-100">
                          {JSON.stringify(pendingConfirmArgs, null, 2)}
                        </pre>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setPendingConfirmArgs(null)}
                            className="nos-btn py-1 px-2.5 text-[11px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void executeSelectedTool(pendingConfirmArgs)}
                            className="nos-btn nos-btn-primary py-1 px-3 text-[11px]"
                          >
                            Confirm &amp; Execute
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                          <span>Arguments (JSON)</span>
                          <button
                            type="button"
                            onClick={() => setArgsJson(JSON.stringify(activeTool.defaultArgs, null, 2))}
                            className="underline hover:text-[var(--nos-text)]"
                          >
                            Reset defaults
                          </button>
                        </div>
                        <textarea
                          value={argsJson}
                          onChange={(e) => setArgsJson(e.target.value)}
                          rows={6}
                          spellCheck={false}
                          className="w-full rounded-xl border border-[var(--nos-border)] bg-black/30 p-2.5 font-mono-tabular text-[11px] leading-relaxed outline-none focus:border-[var(--nos-primary)]"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                          <Database className="h-3 w-3" /> Input Schema
                        </div>
                        <pre className="h-[132px] overflow-auto rounded-xl border border-[var(--nos-border)] bg-black/20 p-2.5 font-mono-tabular text-[10px] leading-relaxed text-[var(--nos-muted)]">
                          {JSON.stringify(activeTool.inputSchema, null, 2)}
                        </pre>
                      </div>
                    </div>

                    <div className="flex min-h-0 flex-1 flex-col">
                      <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3 w-3" />
                          Response {toolOutput ? `· ${toolOutput.durationMs} ms` : ''}
                        </span>
                        {toolOutput && (
                          <button
                            type="button"
                            onClick={() => {
                              void clipboardService.copyText(JSON.stringify(toolOutput.data, null, 2), 'MCP Output');
                              notify('Copied tool response to clipboard.', 'success', 'plugins');
                            }}
                            className="flex items-center gap-1 hover:text-[var(--nos-text)]"
                          >
                            <Copy className="h-3 w-3" /> Copy JSON
                          </button>
                        )}
                      </div>
                      <pre
                        className={`min-h-[120px] flex-1 overflow-auto rounded-xl border p-3 font-mono-tabular text-[11px] leading-relaxed ${
                          toolOutput?.ok === false
                            ? 'border-red-400/35 bg-red-500/10 text-red-200'
                            : 'border-[var(--nos-border)] bg-black/30 text-[var(--nos-text)]'
                        }`}
                      >
                        {toolOutput
                          ? JSON.stringify(toolOutput.data, null, 2)
                          : 'Click "Invoke Tool" to execute against live nOS Native Services or remote MCP endpoint.'}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-xs text-[var(--nos-muted)]">
                    Select a tool on the left to inspect its schema and run it.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === 'workflows' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5 space-y-4">
          {wfSnapshot.loadError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {wfSnapshot.loadError}
              </span>
              <button type="button" onClick={() => void workflowService.reloadFromVfs()} className="nos-btn py-0.5 px-2 text-[10px]">
                Retry
              </button>
            </div>
          )}

          {/* New Rule Composer */}
          {newWfOpen && (
            <form
              onSubmit={(e) => void handleCreateWorkflow(e)}
              className="rounded-2xl border border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/8 p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold">Create Deterministic Workflow Rule</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={newWfName}
                  onChange={(e) => setNewWfName(e.target.value)}
                  placeholder="Rule name (e.g. Daily Agenda Snapshot)"
                  className="nos-input py-1.5 text-xs"
                />
                <select
                  value={newWfTrigger}
                  onChange={(e) => setNewWfTrigger(e.target.value as WorkflowTriggerKind)}
                  className="nos-input py-1.5 text-xs"
                >
                  <option value="manual">Manual trigger</option>
                  <option value="interval">Every N minutes</option>
                  <option value="daily">Daily at HH:MM</option>
                  <option value="vfs_change">On VFS file change</option>
                </select>
                {newWfTrigger === 'interval' && (
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={newWfIntervalMin}
                    onChange={(e) => setNewWfIntervalMin(Number(e.target.value))}
                    placeholder="Interval (minutes)"
                    className="nos-input py-1.5 text-xs"
                  />
                )}
                {newWfTrigger === 'daily' && (
                  <input
                    type="time"
                    value={newWfDailyTime}
                    onChange={(e) => setNewWfDailyTime(e.target.value)}
                    className="nos-input py-1.5 text-xs"
                  />
                )}
                {newWfTrigger === 'vfs_change' && (
                  <input
                    type="text"
                    value={newWfPathPrefix}
                    onChange={(e) => setNewWfPathPrefix(e.target.value)}
                    placeholder="Path prefix (e.g. home:/Documents/)"
                    className="nos-input py-1.5 text-xs"
                  />
                )}
                <select
                  value={newWfTool}
                  onChange={(e) => {
                    const name = e.target.value;
                    setNewWfTool(name);
                    const found = MCP_TOOL_SPECS.find((t) => t.name === name);
                    setNewWfArgs(JSON.stringify(found?.defaultArgs || {}, null, 2));
                  }}
                  className="nos-input py-1.5 text-xs font-mono-tabular"
                >
                  {MCP_TOOL_SPECS.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.safety})
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                value={newWfArgs}
                onChange={(e) => setNewWfArgs(e.target.value)}
                spellCheck={false}
                className="w-full rounded-xl border border-[var(--nos-border)] bg-black/30 p-2 font-mono-tabular text-[11px] outline-none focus:border-[var(--nos-primary)]"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setNewWfOpen(false)} className="nos-btn py-1 px-2.5 text-xs">
                  Cancel
                </button>
                <button type="submit" className="nos-btn nos-btn-primary py-1 px-3 text-xs">
                  Save Rule
                </button>
              </div>
            </form>
          )}

          {/* Pending Approvals Queue */}
          {wfSnapshot.pendingApprovals.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-300">
                <ShieldAlert className="h-3.5 w-3.5" /> Pending Write Approvals ({wfSnapshot.pendingApprovals.length})
              </div>
              {wfSnapshot.pendingApprovals.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-amber-100">{item.ruleName}</div>
                      <div className="font-mono-tabular text-[10px] text-amber-300">
                        Step #{item.stepIndex + 1} · {item.toolName}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void workflowService.dismissPending(item.id)}
                        className="nos-btn py-1 px-2 text-[11px]"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => void workflowService.approvePending(item.id)}
                        className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]"
                      >
                        Approve &amp; Run
                      </button>
                    </div>
                  </div>
                  <pre className="max-h-24 overflow-auto rounded-lg bg-black/30 p-2 font-mono-tabular text-[10px] text-amber-100">
                    {JSON.stringify(item.args, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {/* Saved Workflow Rules */}
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Workflow Rules ({wfSnapshot.rules.length}) · Read-only auto-runs, writes require confirmation
            </div>
            <div className="grid gap-2.5 lg:grid-cols-2">
              {wfSnapshot.rules.map((rule) => {
                const safety = evaluateWorkflowSafety(rule);
                const confirming = confirmRunRuleId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className="flex flex-col justify-between rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3 space-y-2.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{rule.name}</div>
                          <div className="text-[11px] text-[var(--nos-muted)]">{rule.description}</div>
                        </div>
                        <OsSwitch
                          size="sm"
                          checked={rule.enabled}
                          ariaLabel={`Enable ${rule.name}`}
                          onChange={() => void workflowService.toggleRule(rule.id)}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono-tabular text-[10px]">
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[var(--nos-text)]">
                          {rule.triggerKind === 'interval'
                            ? `Every ${rule.intervalMin || 15}m`
                            : rule.triggerKind === 'daily'
                            ? `Daily @ ${rule.dailyTime || '09:00'}`
                            : rule.triggerKind === 'vfs_change'
                            ? `Watch ${rule.pathPrefix || '*'}`
                            : 'Manual'}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 ${
                            safety.hasWrite ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {safety.hasWrite ? 'Contains Write' : 'Read-Only'}
                        </span>
                        {rule.steps.map((s) => (
                          <span key={s.id} className="rounded bg-black/30 px-1.5 py-0.5 text-[var(--nos-muted)]">
                            {s.toolName}
                          </span>
                        ))}
                      </div>
                    </div>

                    {confirming ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                        <span className="text-amber-200">Confirm executing write step(s)?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmRunRuleId(null)}
                            className="nos-btn py-0.5 px-2 text-[10px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRunWorkflowRule(rule)}
                            className="nos-btn nos-btn-primary py-0.5 px-2 text-[10px]"
                          >
                            Confirm Run
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-2">
                        {safety.hasWrite ? (
                          <OsCheckbox
                            checked={rule.allowAutoMutate}
                            onChange={() => void workflowService.toggleAutoMutate(rule.id)}
                            label="Pre-authorize unattended writes"
                          />
                        ) : (
                          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                            {rule.lastRunAt ? `Last run ${new Date(rule.lastRunAt).toLocaleTimeString()}` : 'Never run'}
                          </span>
                        )}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void workflowService.removeRule(rule.id)}
                            className="nos-btn py-1 px-2 text-[10px] text-red-300"
                            title="Delete rule"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRunWorkflowRule(rule)}
                            className="nos-btn nos-btn-primary py-1 px-2.5 text-[10px]"
                          >
                            <Play className="h-3 w-3" /> Run
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Execution History */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Recent Execution Log ({wfSnapshot.logs.length})
            </div>
            {wfSnapshot.logs.length === 0 ? (
              <p className="rounded-xl border border-[var(--nos-border)] bg-black/20 p-3 text-[11px] text-[var(--nos-muted)]">
                No workflow runs recorded yet. Click Run on any rule or trigger one via Spotlight.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--nos-border)] bg-black/25 divide-y divide-[var(--nos-border)]">
                {wfSnapshot.logs.map((log) => (
                  <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
                    <div className="min-w-0 flex-1">
                      <span
                        className={`mr-2 font-mono-tabular text-[10px] font-semibold ${
                          log.status === 'ok'
                            ? 'text-emerald-400'
                            : log.status === 'awaiting_approval'
                            ? 'text-amber-300'
                            : 'text-red-400'
                        }`}
                      >
                        [{log.status.toUpperCase()}]
                      </span>
                      <span className="font-medium">{log.ruleName}</span>
                      <span className="ml-2 text-[var(--nos-muted)]">{log.summary}</span>
                    </div>
                    <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {new Date(log.startedAt).toLocaleTimeString()} · {log.durationMs}ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:overflow-hidden md:flex-row">
          {/* Left Control Column */}
          <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-b border-[var(--nos-border)] bg-black/15 p-4 md:w-72 md:border-b-0 md:border-r">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold">
                <Shield className="h-4 w-4 text-[var(--nos-primary)]" />
                Capability Policies
              </div>
              <div className="space-y-1.5 text-xs">
                {(Object.keys(caps) as CapabilityKey[]).map((key) => (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2"
                  >
                    <span className="font-mono-tabular text-[11px]">{key}</span>
                    <OsSwitch
                      size="sm"
                      checked={caps[key]}
                      ariaLabel={`Toggle ${key}`}
                      onChange={(next) => setCaps((prev) => ({ ...prev, [key]: next }))}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--nos-border)] pt-3 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <Cpu className="h-4 w-4 text-[var(--nos-primary)]" />
                Native Compute Probes
              </div>
              <button type="button" onClick={runWasmTest} className="nos-btn w-full">
                Run 99-byte WASM Math
              </button>
              {wasmResult && <p className="font-mono-tabular text-[11px] text-emerald-400">{wasmResult}</p>}
              <button type="button" onClick={runWorkerTest} className="nos-btn w-full">
                Run Isolated Blob Worker
              </button>
              {workerResult && <p className="font-mono-tabular text-[11px] text-cyan-400">{workerResult}</p>}
            </div>

            <div className="min-h-0 flex-1 border-t border-[var(--nos-border)] pt-3 text-xs">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <TermIcon className="h-4 w-4 text-[var(--nos-primary)]" />
                RPC Inspector ({logs.length})
              </div>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {logs.length === 0 ? (
                  <p className="text-[11px] text-[var(--nos-muted)]">No plugin calls yet.</p>
                ) : (
                  logs.map((l) => (
                    <div key={l.id} className="rounded-lg bg-black/25 px-2 py-1 text-[10px] font-mono-tabular">
                      <span className={l.status === 'allowed' ? 'text-emerald-400' : 'text-red-400'}>
                        [{l.status.toUpperCase()}]
                      </span>{' '}
                      {l.method} — {l.detail}
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>

          {/* Sandbox Stage + Editor */}
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-[var(--nos-border)] px-3 py-2">
              <button type="button" onClick={() => setRunningCode(code)} className="nos-btn nos-btn-primary text-xs">
                <Play className="h-3.5 w-3.5" /> Run Plugin
              </button>
              <button type="button" onClick={() => setRunningCode(null)} className="nos-btn nos-btn-danger text-xs">
                <Square className="h-3.5 w-3.5" /> Kill Sandbox
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-rows-2 md:grid-rows-1 md:grid-cols-2">
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="resize-none border-b border-[var(--nos-border)] bg-black/35 p-3 font-mono-tabular text-[11px] leading-relaxed outline-none md:border-b-0 md:border-r"
                spellCheck={false}
              />
              <div className="relative bg-[#0b1220]">
                {runningCode ? (
                  <iframe
                    ref={iframeRef}
                    title="Sandboxed Plugin"
                    sandbox="allow-scripts"
                    srcDoc={runningCode}
                    className="h-full w-full border-0"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[var(--nos-muted)]">
                    Sandbox terminated. Click Run Plugin to start a fresh opaque-origin instance.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PluginsApp;
