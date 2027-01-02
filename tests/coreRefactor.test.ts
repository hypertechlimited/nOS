import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptSecret, encryptSecret, isEncryptedEnvelope } from '../src/core/vaultCrypto.ts';
import { SandboxRpcGate } from '../src/core/pluginSandbox.ts';
import { CORE_SUBSYSTEMS, ACTIVE_PROFILES } from '../src/core/coreContract.ts';
import {
  removeLlmProvider,
  setLlmTaskRoute,
  upsertLlmProvider,
  type LlmRegistryState,
} from '../src/services/llmProvider.ts';

test('vaultCrypto encrypts and decrypts secrets with AES-GCM-256 and rejects wrong passphrases', async () => {
  const secret = 'sk-test-byok-key-12345';
  const env = await encryptSecret(secret, 'correct-horse-battery-staple', 10_000);

  assert.equal(isEncryptedEnvelope(env), true);
  assert.notEqual(env.ctB64, secret);

  const decrypted = await decryptSecret(env, 'correct-horse-battery-staple');
  assert.equal(decrypted, secret);

  await assert.rejects(() => decryptSecret(env, 'wrong-passphrase'), /decrypt/i);
  await assert.rejects(() => encryptSecret('', 'pw', 10_000), /empty/i);
});

test('SandboxRpcGate enforces origin, payload cap, deny-by-default capability, and rate limits', () => {
  const gate = new SandboxRpcGate();
  const policy = {
    pluginId: 'demo.notes',
    grantedCapabilities: ['vfs:read', 'notify:send'] as const,
    allowedOrigins: ['https://plugins.nos.local'],
    maxPayloadBytes: 512,
    maxRequestsPerMinute: 2,
  };

  // Valid request
  const ok1 = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-1',
      pluginId: 'demo.notes',
      capability: 'vfs:read',
      method: 'readFile',
      params: { path: 'home:/note.txt' },
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://plugins.nos.local', nowMs: 1_000 }
  );
  assert.equal(ok1.ok, true);

  // Origin denied
  const badOrigin = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-2',
      pluginId: 'demo.notes',
      capability: 'vfs:read',
      method: 'readFile',
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://evil.example', nowMs: 1_100 }
  );
  assert.equal(badOrigin.ok, false);
  if (!badOrigin.ok) assert.equal(badOrigin.code, 'ORIGIN_DENIED');

  // Capability denied
  const badCap = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-3',
      pluginId: 'demo.notes',
      capability: 'net:fetch',
      method: 'fetch',
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://plugins.nos.local', nowMs: 1_200 }
  );
  assert.equal(badCap.ok, false);
  if (!badCap.ok) assert.equal(badCap.code, 'CAPABILITY_DENIED');

  // Payload too large
  const huge = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-4',
      pluginId: 'demo.notes',
      capability: 'vfs:read',
      method: 'readFile',
      params: { blob: 'x'.repeat(1024) },
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://plugins.nos.local', nowMs: 1_300 }
  );
  assert.equal(huge.ok, false);
  if (!huge.ok) assert.equal(huge.code, 'PAYLOAD_TOO_LARGE');

  // Second allowed request hits limit on third
  const ok2 = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-5',
      pluginId: 'demo.notes',
      capability: 'notify:send',
      method: 'toast',
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://plugins.nos.local', nowMs: 2_000 }
  );
  assert.equal(ok2.ok, true);

  const limited = gate.validate(
    {
      protocol: 'nos-rpc-v1',
      id: 'req-6',
      pluginId: 'demo.notes',
      capability: 'notify:send',
      method: 'toast',
    },
    { ...policy, grantedCapabilities: [...policy.grantedCapabilities] },
    { origin: 'https://plugins.nos.local', nowMs: 2_500 }
  );
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.code, 'RATE_LIMITED');
});

test('llmProvider registry validates URLs, manages providers, routes tasks, and falls back on removal', () => {
  const empty: LlmRegistryState = {
    providers: [],
    routes: { automation: null, summary: null, chat: null, coding: null },
  };

  assert.throws(
    () =>
      upsertLlmProvider(empty, {
        label: 'Bad',
        kind: 'byok-openai',
        baseUrl: 'javascript:alert(1)',
        model: 'x',
        enabled: true,
      }),
    /http/i
  );

  const s1 = upsertLlmProvider(empty, {
    label: 'OpenAI',
    kind: 'byok-openai',
    baseUrl: 'https://api.openai.com/v1/',
    model: 'gpt-4o-mini',
    apiKey: 'sk-demo',
    enabled: true,
  });
  assert.equal(s1.providers.length, 1);
  assert.equal(s1.providers[0].baseUrl, 'https://api.openai.com/v1');
  assert.equal(s1.routes.automation, s1.providers[0].id);

  const s2 = upsertLlmProvider(s1, {
    label: 'Ollama Local',
    kind: 'ollama',
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:1b',
    enabled: true,
  });
  assert.equal(s2.providers.length, 2);

  const ollamaId = s2.providers[0].id;
  const s3 = setLlmTaskRoute(s2, 'automation', ollamaId);
  assert.equal(s3.routes.automation, ollamaId);

  const s4 = removeLlmProvider(s3, ollamaId);
  assert.equal(s4.providers.length, 1);
  assert.equal(s4.routes.automation, s4.providers[0].id);
});

test('coreContract defines active focus profiles and all 5 core subsystems', () => {
  assert.deepEqual(ACTIVE_PROFILES, ['web-pwa', 'mobile', 'tablet', 'desktop']);
  assert.equal(CORE_SUBSYSTEMS.length, 5);
  assert.ok(CORE_SUBSYSTEMS.some((s) => s.id === 'identity-vault'));
  assert.ok(CORE_SUBSYSTEMS.some((s) => s.id === 'capability-broker'));
  assert.ok(CORE_SUBSYSTEMS.some((s) => s.id === 'model-registry'));
});
