# 03. Security, Isolation & Sandboxing Guidelines

## Purpose

Assume every external website, plugin, uploaded file, AI agent call, and third-party package is untrusted until verified. Fail closed on every boundary.

## Mandatory Boundaries

1. **Unified RPC Traffic Gate (`src/core/pluginSandbox.ts`):**
   - Route **every** iframe/worker bridge (`DevStudioApp`, `WebAppHostApp`, plugin hosts) through `SandboxRpcGate.checkTraffic()` (or `validate()` for `nos-rpc-v1`) *before* executing any host action.
   - Enforce:
     - Origin / source window verification (`ev.source === iframe.contentWindow`).
     - Nonce handshake (`createBridgeNonce()`).
     - Payload byte ceiling (default `64 KB`).
     - Per-plugin sliding-window rate limit.
     - Deny-by-default capability grants (`vfs:read`, `vfs:write`, `notify:send`, `clipboard:*`, `llm:invoke`, `hal:read`, `net:fetch`).

2. **Encrypted Secret Storage (`src/core/vaultCrypto.ts`):**
   - Encrypt BYOK API keys, tokens, and identity credentials using PBKDF2-SHA256 + AES-GCM-256.
   - On native Linux/desktop builds, back the root key with the OS keychain (`keyring`).
   - Never log raw secrets or write API keys into client bundles or `.env.example`.

3. **File & Web Shield (`src/lib/securityScanner.ts`, `src/services/antivirusService.ts`):**
   - Scan all incoming uploads, drag-and-drop files, and wrapped PWA bundles via `antivirusService.scanIncomingPayload`.
   - Reject dangerous URL schemes (`javascript:`, `data:text/html`), userinfo credential spoofing, and Punycode homographs.
   - Quarantine critical threats inside `home:/.nos/antivirus/vault/` with SHA-256 digests.

4. **Destructive Actions & Agent Safety:**
   - Never use `window.alert`, `window.confirm`, or `window.prompt`; always use `OsConfirmDialog` / `OsPromptDialog`.
   - Require explicit confirmation for permanent deletes.
   - Keep `AgentConsentBroker` in Read-Only Safe Mode by default; pause automatically on human pointer/keyboard input during `control` sessions.

5. **Native Sandboxing (Linux):**
   - Wrap external binaries and downloaded HTML5/WASM/PWA apps in Bubblewrap (`bwrap`) namespaces with minimal bind mounts and no ambient home directory access.
   - Allowlist executable names and validate workspace paths before spawning LSPs or Git commands in Tauri (never pass raw user strings to a shell).

## Verification Checklist

- Adding a new bridge surface requires a corresponding test verifying payload cap, rate limit, and capability denial.
- Verify no server-side secret leaks into `dist/`.
- Verify production startup fails closed when `SESSION_SECRET` is weak or missing.
