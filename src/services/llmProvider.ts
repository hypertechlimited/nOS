/**
 * Unified LLM Provider Registry & Lightweight On-Device Model Catalog for nOS.
 * Supports:
 * - Cloud BYOK (OpenAI-compatible REST: OpenAI, Gemini, OpenRouter, Groq, custom)
 * - Local Daemon (Ollama, llama.cpp server, LM Studio)
 * - Light On-Device Catalog (opt-in quantized small models; NOT bundled into JS)
 */

export type LlmProviderKind = 'byok-openai' | 'ollama' | 'light-local';

export type LlmTaskRoute = 'automation' | 'summary' | 'chat' | 'coding';

export interface LlmProviderConfig {
  id: string;
  label: string;
  kind: LlmProviderKind;
  baseUrl: string;
  model: string;
  apiKey?: string;
  enabled: boolean;
  createdAt: number;
  lastTestedAt?: number;
  lastStatus?: 'ok' | 'error';
  lastMessage?: string;
}

export interface LightLocalModelSpec {
  id: string;
  name: string;
  params: string;
  quantization: string;
  downloadMb: number;
  minRamGb: number;
  recommendedFor: string;
  runtime: 'webgpu' | 'llama.cpp';
  tier: 'ultra-light' | 'light' | 'balanced';
}

export interface LlmRegistryState {
  providers: LlmProviderConfig[];
  routes: Record<LlmTaskRoute, string | null>;
}

export interface LocalInferenceSupport {
  webgpu: boolean;
  deviceMemoryGb: number | null;
  storageAvailableMb: number | null;
  recommendedTier: 'byok-only' | 'ultra-light' | 'light';
  reason: string;
}

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmChatResult {
  text: string;
  providerId: string;
  model: string;
  latencyMs: number;
}

const STORAGE_KEY = 'nos.llm.registry.v1';

export const LIGHT_LOCAL_MODEL_CATALOG: LightLocalModelSpec[] = [
  {
    id: 'smollm2-360m-q4',
    name: 'SmolLM2 360M Instruct',
    params: '360M',
    quantization: 'Q4_K_M',
    downloadMb: 260,
    minRamGb: 2,
    recommendedFor: 'Ultra-light command routing, quick tags, mobile PWA',
    runtime: 'webgpu',
    tier: 'ultra-light',
  },
  {
    id: 'qwen2.5-0.5b-q4',
    name: 'Qwen2.5 0.5B Instruct',
    params: '0.5B',
    quantization: 'Q4_K_M',
    downloadMb: 380,
    minRamGb: 3,
    recommendedFor: 'Basic OS automation, JSON tool calling, short summaries',
    runtime: 'webgpu',
    tier: 'ultra-light',
  },
  {
    id: 'llama-3.2-1b-q4',
    name: 'Llama 3.2 1B Instruct',
    params: '1B',
    quantization: 'Q4_K_M',
    downloadMb: 720,
    minRamGb: 4,
    recommendedFor: 'Better chat, email/note summaries, tablet & desktop offline',
    runtime: 'webgpu',
    tier: 'light',
  },
  {
    id: 'qwen2.5-3b-gguf',
    name: 'Qwen2.5 3B Instruct (Desktop)',
    params: '3B',
    quantization: 'Q4_K_M',
    downloadMb: 1950,
    minRamGb: 8,
    recommendedFor: 'Desktop llama.cpp sidecar / stronger multi-step agent tasks',
    runtime: 'llama.cpp',
    tier: 'balanced',
  },
];

export const BYOK_PRESETS: Array<{
  id: string;
  label: string;
  kind: Exclude<LlmProviderKind, 'light-local'>;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
}> = [
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'byok-openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'byok-openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.0-flash',
    needsKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'byok-openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    needsKey: true,
  },
  {
    id: 'groq',
    label: 'Groq',
    kind: 'byok-openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.1-8b-instant',
    needsKey: true,
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    kind: 'ollama',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'llama3.2:1b',
    needsKey: false,
  },
];

const DEFAULT_STATE: LlmRegistryState = {
  providers: [],
  routes: {
    automation: null,
    summary: null,
    chat: null,
    coding: null,
  },
};

function isValidUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function loadLlmRegistry(): LlmRegistryState {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<LlmRegistryState>;
    const providers = Array.isArray(parsed.providers) ? parsed.providers : [];
    const routes: Record<LlmTaskRoute, string | null> = {
      automation: parsed.routes?.automation ?? null,
      summary: parsed.routes?.summary ?? null,
      chat: parsed.routes?.chat ?? null,
      coding: parsed.routes?.coding ?? null,
    };
    return { providers, routes };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveLlmRegistry(state: LlmRegistryState): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function upsertLlmProvider(
  state: LlmRegistryState,
  input: Omit<LlmProviderConfig, 'id' | 'createdAt'> & { id?: string }
): LlmRegistryState {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (input.kind !== 'light-local' && !isValidUrl(baseUrl)) {
    throw new Error('Base URL must start with http:// or https://');
  }
  if (!input.label.trim()) {
    throw new Error('Provider name is required.');
  }
  if (!input.model.trim()) {
    throw new Error('Model ID is required.');
  }

  const existingIdx = input.id ? state.providers.findIndex((p) => p.id === input.id) : -1;
  const record: LlmProviderConfig = {
    id: input.id || `llm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: input.label.trim(),
    kind: input.kind,
    baseUrl,
    model: input.model.trim(),
    apiKey: input.apiKey?.trim() || undefined,
    enabled: input.enabled,
    createdAt: existingIdx >= 0 ? state.providers[existingIdx].createdAt : Date.now(),
    lastTestedAt: input.lastTestedAt,
    lastStatus: input.lastStatus,
    lastMessage: input.lastMessage,
  };

  const providers =
    existingIdx >= 0
      ? state.providers.map((p, i) => (i === existingIdx ? record : p))
      : [record, ...state.providers];

  // Auto-assign newly added first provider as default route if unassigned
  const routes = { ...state.routes };
  for (const key of Object.keys(routes) as LlmTaskRoute[]) {
    if (!routes[key]) routes[key] = record.id;
  }

  const next: LlmRegistryState = { providers, routes };
  saveLlmRegistry(next);
  return next;
}

export function removeLlmProvider(state: LlmRegistryState, id: string): LlmRegistryState {
  const providers = state.providers.filter((p) => p.id !== id);
  const routes: Record<LlmTaskRoute, string | null> = { ...state.routes };
  const fallback = providers[0]?.id ?? null;
  for (const key of Object.keys(routes) as LlmTaskRoute[]) {
    if (routes[key] === id) routes[key] = fallback;
  }
  const next: LlmRegistryState = { providers, routes };
  saveLlmRegistry(next);
  return next;
}

export function setLlmTaskRoute(
  state: LlmRegistryState,
  task: LlmTaskRoute,
  providerId: string | null
): LlmRegistryState {
  const next: LlmRegistryState = {
    ...state,
    routes: {
      ...state.routes,
      [task]: providerId,
    },
  };
  saveLlmRegistry(next);
  return next;
}

export async function detectLocalInferenceSupport(): Promise<LocalInferenceSupport> {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: unknown; deviceMemory?: number }) : null;
  const webgpu = Boolean(nav && 'gpu' in nav && nav.gpu);
  const deviceMemoryGb = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null;

  let storageAvailableMb: number | null = null;
  try {
    if (nav?.storage?.estimate) {
      const est = await nav.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        storageAvailableMb = Math.max(0, Math.round((est.quota - est.usage) / (1024 * 1024)));
      }
    }
  } catch {
    storageAvailableMb = null;
  }

  if (!webgpu) {
    return {
      webgpu: false,
      deviceMemoryGb,
      storageAvailableMb,
      recommendedTier: 'byok-only',
      reason: 'WebGPU is unavailable in this browser. Use BYOK Cloud or a local Ollama/llama.cpp daemon.',
    };
  }

  if (deviceMemoryGb !== null && deviceMemoryGb < 4) {
    return {
      webgpu: true,
      deviceMemoryGb,
      storageAvailableMb,
      recommendedTier: 'ultra-light',
      reason: 'Low device memory detected. Prefer 360M–0.5B quantized models or BYOK Cloud.',
    };
  }

  return {
    webgpu: true,
    deviceMemoryGb,
    storageAvailableMb,
    recommendedTier: 'light',
    reason: 'WebGPU ready. Supports opt-in 0.5B–1B quantized models for offline task automation.',
  };
}

export async function testProviderConnection(
  provider: LlmProviderConfig,
  timeoutMs = 8000
): Promise<{ ok: boolean; message: string }> {
  if (provider.kind === 'light-local') {
    const support = await detectLocalInferenceSupport();
    return {
      ok: support.webgpu,
      message: support.webgpu
        ? `WebGPU ready for ${provider.model}. Download runtime package when enabling offline mode.`
        : 'WebGPU unavailable on this device. Switch to BYOK or Ollama.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider.kind === 'ollama') {
      const res = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/api/tags`, {
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false, message: `Ollama returned HTTP ${res.status}.` };
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const count = Array.isArray(data.models) ? data.models.length : 0;
      return { ok: true, message: `Connected to Ollama (${count} local model(s) available).` };
    }

    const headers: Record<string, string> = {};
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
    const res = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/models`, {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, message: `Provider returned HTTP ${res.status}. Check URL or API key.` };
    return { ok: true, message: `Connected to ${provider.label}. Ready for ${provider.model}.` };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, message: 'Connection timed out.' };
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Network or CORS error while reaching provider.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runLlmChat(
  provider: LlmProviderConfig,
  messages: LlmChatMessage[],
  opts?: { temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<LlmChatResult> {
  if (provider.kind === 'light-local') {
    throw new Error(
      `Local model "${provider.model}" is not downloaded yet. Install the optional WebGPU/llama.cpp runtime or route this task to BYOK/Ollama.`
    );
  }

  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 25000);

  try {
    if (provider.kind === 'ollama') {
      const res = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: provider.model,
          messages,
          stream: false,
          options: {
            temperature: opts?.temperature ?? 0.3,
            num_predict: opts?.maxTokens ?? 512,
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
      const data = (await res.json()) as { message?: { content?: string } };
      return {
        text: data.message?.content ?? '',
        providerId: provider.id,
        model: provider.model,
        latencyMs: Math.round(performance.now() - started),
      };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
    const res = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: opts?.temperature ?? 0.3,
        max_tokens: opts?.maxTokens ?? 512,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Provider returned HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      providerId: provider.id,
      model: provider.model,
      latencyMs: Math.round(performance.now() - started),
    };
  } finally {
    clearTimeout(timer);
  }
}
