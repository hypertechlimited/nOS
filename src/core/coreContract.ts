/**
 * Unified Core Contract linking nOS (shell, HAL, desktop/mobile runtime)
 * and nWokspace (local-first encryption, CRDT sync, vault backup).
 *
 * One core contract lets Web, Mobile, Tablet, Desktop, Developer, Server,
 * Gamer, and Car profiles share identical security & storage invariants.
 */

export type OsFormFactor = 'mobile' | 'tablet' | 'desktop';

export type OsDistributionProfile =
  | 'web-pwa'
  | 'mobile'
  | 'tablet'
  | 'desktop'
  | 'developer'
  | 'server'
  | 'gamer'
  | 'automotive';

export type CoreSubsystemId =
  | 'identity-vault'
  | 'encrypted-vfs'
  | 'capability-broker'
  | 'model-registry'
  | 'platform-hal';

export interface CoreSubsystemSpec {
  id: CoreSubsystemId;
  label: string;
  owner: 'nOS' | 'nWokspace' | 'shared';
  status: 'active' | 'bridging' | 'planned';
  summary: string;
}

export const CORE_CONTRACT_VERSION = '1.0.0';

export const CORE_SUBSYSTEMS: CoreSubsystemSpec[] = [
  {
    id: 'identity-vault',
    label: 'Identity & Crypto Vault',
    owner: 'shared',
    status: 'bridging',
    summary: 'PBKDF2-SHA256 + AES-GCM-256 secret storage for BYOK keys, tokens, and identity.',
  },
  {
    id: 'encrypted-vfs',
    label: 'Unified VFS & Delta Sync',
    owner: 'shared',
    status: 'bridging',
    summary: 'Confined home:/, opfs:/, local:/ paths with Trash recovery and future CRDT sync.',
  },
  {
    id: 'capability-broker',
    label: 'Capability & Agent Broker',
    owner: 'nOS',
    status: 'active',
    summary: 'Human-gated consent, RPC sandbox validation, kill-switch, and audit trail.',
  },
  {
    id: 'model-registry',
    label: 'Hybrid LLM Registry',
    owner: 'nOS',
    status: 'active',
    summary: 'Unified BYOK Cloud, Ollama daemon, and opt-in light on-device model routing.',
  },
  {
    id: 'platform-hal',
    label: 'Platform HAL v2 & nos-hald',
    owner: 'nOS',
    status: 'active',
    summary: 'Display, power, storage, network, audio, C11 PTY, and /proc hardware bridge.',
  },
];

export const ACTIVE_PROFILES: OsDistributionProfile[] = ['web-pwa', 'mobile', 'tablet', 'desktop'];
export const DEFERRED_PROFILES: OsDistributionProfile[] = ['developer', 'server', 'gamer', 'automotive'];
