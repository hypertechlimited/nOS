import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  PlugZap,
  Plus,
  Server,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  BYOK_PRESETS,
  LIGHT_LOCAL_MODEL_CATALOG,
  detectLocalInferenceSupport,
  loadLlmRegistry,
  removeLlmProvider,
  saveLlmRegistry,
  setLlmTaskRoute,
  testProviderConnection,
  upsertLlmProvider,
  type LlmProviderConfig,
  type LlmProviderKind,
  type LlmRegistryState,
  type LlmTaskRoute,
  type LocalInferenceSupport,
} from '../../services/llmProvider';
import { OsConfirmDialog, type OsConfirmConfig } from '../OsDialog';
import type { AppRuntimeProps } from '../../types/os';

const TASK_ROUTES: Array<{ id: LlmTaskRoute; label: string; desc: string }> = [
  { id: 'automation', label: 'Basic Automation', desc: 'Command parsing, file tags, quick MCP actions' },
  { id: 'summary', label: 'Summaries', desc: 'Notes, mail digests, clipboard summaries' },
  { id: 'chat', label: 'Assistant Chat', desc: 'General OS bot conversation' },
  { id: 'coding', label: 'Coding & Dev', desc: 'Complex reasoning and Dev Studio edits' },
];

export const AiModelsSection: React.FC<{
  notify: AppRuntimeProps['notify'];
}> = ({ notify }) => {
  const [registry, setRegistry] = useState<LlmRegistryState>(() => loadLlmRegistry());
  const [support, setSupport] = useState<LocalInferenceSupport | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add provider form
  const [kind, setKind] = useState<Exclude<LlmProviderKind, 'light-local'>>('byok-openai');
  const [label, setLabel] = useState('OpenAI');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');

  useEffect(() => {
    void detectLocalInferenceSupport().then(setSupport);
  }, []);

  const applyPreset = (presetId: string) => {
    const preset = BYOK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setKind(preset.kind);
    setLabel(preset.label);
    setBaseUrl(preset.baseUrl);
    setModel(preset.defaultModel);
    if (!preset.needsKey) setApiKey('');
  };

  const handleAddProvider = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const next = upsertLlmProvider(registry, {
        label,
        kind,
        baseUrl,
        model,
        apiKey: kind === 'ollama' ? undefined : apiKey,
        enabled: true,
      });
      setRegistry(next);
      setApiKey('');
      notify(`Registered "${label.trim()}" (${model.trim()}).`, 'success', 'settings');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save provider.', 'error', 'settings');
    }
  };

  const handleTest = async (provider: LlmProviderConfig) => {
    setTestingId(provider.id);
    try {
      const res = await testProviderConnection(provider);
      const updated: LlmRegistryState = {
        ...registry,
        providers: registry.providers.map((p) =>
          p.id === provider.id
            ? {
                ...p,
                lastTestedAt: Date.now(),
                lastStatus: res.ok ? 'ok' : 'error',
                lastMessage: res.message,
              }
            : p
        ),
      };
      setRegistry(updated);
      saveLlmRegistry(updated);
      notify(res.message, res.ok ? 'success' : 'warning', 'settings');
    } finally {
      setTestingId(null);
    }
  };

  const handleRemove = (provider: LlmProviderConfig) => {
    setConfirmConfig({
      title: `Remove "${provider.label}"?`,
      description: 'This removes the provider configuration and stored API key from this device.',
      confirmLabel: 'Remove Provider',
      danger: true,
      onConfirm: () => {
        const next = removeLlmProvider(registry, provider.id);
        setRegistry(next);
        notify(`Removed "${provider.label}".`, 'info', 'settings');
      },
    });
  };

  const handleStageLightModel = (modelId: string, modelName: string, downloadMb: number) => {
    try {
      const next = upsertLlmProvider(registry, {
        label: `${modelName} (On-Device)`,
        kind: 'light-local',
        baseUrl: 'opfs://models',
        model: modelId,
        enabled: true,
        lastStatus: support?.webgpu ? undefined : 'error',
        lastMessage: `Opt-in catalog entry (${downloadMb} MB). Runtime download required for offline inference.`,
      });
      setRegistry(next);
      notify(`Added "${modelName}" to your AI registry as an opt-in local slot.`, 'info', 'settings');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add local model.', 'error', 'settings');
    }
  };

  return (
    <div className="space-y-4">
      {/* Device Inference Readiness */}
      <div className="rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]">
              <Cpu className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-[var(--nos-text)]">On-Device AI Readiness</h3>
              <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
                {support ? support.reason : 'Checking WebGPU, RAM, and OPFS storage…'}
              </p>
            </div>
          </div>
          {support && (
            <span className="rounded-full border border-[var(--nos-border)] bg-black/20 px-2.5 py-1 font-mono-tabular text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-text)]">
              Tier: {support.recommendedTier}
            </span>
          )}
        </div>
        {support && (
          <div className="mt-3 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
              <div className="text-[var(--nos-muted)]">WebGPU</div>
              <div className="mt-0.5 font-semibold">{support.webgpu ? 'Available' : 'Unavailable'}</div>
            </div>
            <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
              <div className="text-[var(--nos-muted)]">Device Memory</div>
              <div className="mt-0.5 font-mono-tabular font-semibold">
                {support.deviceMemoryGb ? `~${support.deviceMemoryGb} GB` : 'Unknown'}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
              <div className="text-[var(--nos-muted)]">Free Browser Storage</div>
              <div className="mt-0.5 font-mono-tabular font-semibold">
                {support.storageAvailableMb !== null ? `${support.storageAvailableMb} MB` : 'Unknown'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Register BYOK / Ollama Provider */}
      <form
        onSubmit={handleAddProvider}
        className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[var(--nos-primary)]" />
          <h3 className="text-sm font-semibold text-[var(--nos-text)]">Register BYOK or Local Daemon</h3>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {BYOK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                label === preset.label
                  ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/20 text-[var(--nos-text)]'
                  : 'border-[var(--nos-border)] bg-black/15 text-[var(--nos-muted)] hover:bg-white/10'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="block text-[11px] text-[var(--nos-muted)]">
            Provider Name
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="OpenAI"
              className="nos-input mt-1 text-xs"
            />
          </label>
          <label className="block text-[11px] text-[var(--nos-muted)]">
            Model ID
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-4o-mini"
              className="nos-input mt-1 font-mono-tabular text-xs"
            />
          </label>
          <label className="block text-[11px] text-[var(--nos-muted)] sm:col-span-2">
            Base URL
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="nos-input mt-1 font-mono-tabular text-xs"
            />
          </label>
          {kind !== 'ollama' && (
            <label className="block text-[11px] text-[var(--nos-muted)] sm:col-span-2">
              API Key (stored locally on this device only)
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                autoComplete="off"
                className="nos-input mt-1 font-mono-tabular text-xs"
              />
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="flex items-center gap-1.5 text-[10px] text-amber-300/90">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            Web builds store keys in browser storage; native Tauri/Mobile builds will use OS Keychain.
          </span>
          <button type="submit" className="nos-btn nos-btn-primary min-h-[36px] sm:min-h-0 px-3 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Provider
          </button>
        </div>
      </form>

      {/* Registered Providers */}
      <div className="space-y-2 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-[var(--nos-primary)]" />
          <h3 className="text-sm font-semibold text-[var(--nos-text)]">Registered Providers ({registry.providers.length})</h3>
        </div>
        {registry.providers.length === 0 ? (
          <p className="py-3 text-xs text-[var(--nos-muted)]">
            No LLM providers registered yet. Add a BYOK API key, local Ollama server, or opt-in light model below.
          </p>
        ) : (
          <div className="space-y-2">
            {registry.providers.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-2 rounded-xl border border-[var(--nos-border)] bg-black/15 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--nos-text)]">{p.label}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {p.model}
                    </span>
                    {p.lastStatus === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    {p.lastStatus === 'error' && <XCircle className="h-3.5 w-3.5 text-amber-400" />}
                  </div>
                  <div className="mt-0.5 truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    {p.baseUrl}
                    {p.apiKey ? ' · Key saved' : ''}
                  </div>
                  {p.lastMessage && (
                    <div className="mt-1 text-[10px] text-[var(--nos-muted)]">{p.lastMessage}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={testingId === p.id}
                    onClick={() => void handleTest(p)}
                    className="nos-btn min-h-[36px] sm:min-h-0 px-2.5 text-[11px]"
                  >
                    {testingId === p.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" />
                    )}
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(p)}
                    className="nos-btn nos-btn-danger min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 justify-center px-2 text-[11px]"
                    title="Remove provider"
                    aria-label={`Remove ${p.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Task Routing */}
      <div className="space-y-2 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--nos-primary)]" />
          <h3 className="text-sm font-semibold text-[var(--nos-text)]">Task Routing</h3>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {TASK_ROUTES.map((route) => (
            <label key={route.id} className="rounded-xl border border-[var(--nos-border)] bg-black/15 p-2.5 text-[11px]">
              <div className="font-semibold text-[var(--nos-text)]">{route.label}</div>
              <div className="mt-0.5 text-[10px] text-[var(--nos-muted)]">{route.desc}</div>
              <select
                value={registry.routes[route.id] || ''}
                onChange={(e) => {
                  const next = setLlmTaskRoute(registry, route.id, e.target.value || null);
                  setRegistry(next);
                }}
                className="nos-input mt-2 text-xs"
              >
                <option value="">Deterministic parser only</option>
                {registry.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.model})
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      {/* Opt-In Light On-Device Models */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-[var(--nos-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--nos-text)]">Light On-Device Models (Opt-In)</h3>
          </div>
          <span className="text-[10px] text-[var(--nos-muted)]">Not bundled — keeps nOS fast on first load</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LIGHT_LOCAL_MODEL_CATALOG.map((m) => (
            <div key={m.id} className="flex flex-col justify-between rounded-xl border border-[var(--nos-border)] bg-black/15 p-3">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[var(--nos-text)]">{m.name}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    ~{m.downloadMb} MB
                  </span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-[var(--nos-muted)]">{m.recommendedFor}</p>
                <div className="mt-1.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                  {m.params} · {m.quantization} · ≥{m.minRamGb} GB RAM · {m.runtime}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleStageLightModel(m.id, m.name, m.downloadMb)}
                className="nos-btn mt-2.5 min-h-[36px] sm:min-h-0 justify-center text-[11px]"
              >
                <Plus className="h-3 w-3" /> Add Slot
              </button>
            </div>
          ))}
        </div>
      </div>

      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};
