# nOS + nWokspace Unified Refactor Roadmap

This roadmap tracks the 4-phase refactor moving `nOS` from a rich multi-app web desktop toward a disciplined, secure, multi-form-factor OS ecosystem.

## Active Focus
- **Platforms now:** Web PWA, Mobile, Tablet, Desktop
- **Deferred until Core is daily-driver solid:** Developer distro, Server, Gamer, Automotive

## Phase Status

| Phase | Goal | Landed in PR #6 | Next Concrete Step |
| --- | --- | --- | --- |
| **Phase 1: Unified Core** | Shared contract across `nOS` & `nWokspace`, encrypted secret vault, unified LLM registry | `src/core/coreContract.ts`, `src/core/vaultCrypto.ts` (PBKDF2-SHA256 + AES-GCM-256), `src/services/llmProvider.ts` (BYOK / Ollama / opt-in light models) | Wire `vaultCrypto.ts` unlock UI into `AiModelsSection` & unify `nOS`/`nWokspace` VFS sync backend |
| **Phase 2: Slim Shell & Form Factors** | Clean `mobile` / `tablet` / `desktop` shell modes, smaller focused components, mobile touch polish | `src/hooks/useShellMode.ts`, mobile bottom-sheet `OsDialog.tsx`, mobile fixes in `FilesApp`, `ContactsApp`, `CalendarApp`, `SettingsApp → AI & Models` | Split `VideoPlayerApp` (2,960 lines), `DesktopShell` (1,792 lines), `TextpadApp` (1,578 lines), `FilesApp` (1,527 lines), and `SettingsApp` (1,460 lines) into `<350`-line modules |
| **Phase 3: Real Isolation & Native Bridge** | Deny-by-default capability RPC gate, OS-level sandboxing, native HAL/Tauri/Mobile bridges | `src/core/pluginSandbox.ts` (`SandboxRpcGate`: origin, payload cap, capability grant, rate limit) | Route `WebAppHostApp` and plugin Workers through `SandboxRpcGate`; wire OS Keychain & optional `llama.cpp` sidecar into Tauri v2 |
| **Phase 4: Release-Grade Discipline** | Green CI on Node 22, zero unconfirmed permanent deletes, automated tests | Fixed `.github/workflows/node.yml` & `package.json` `engines.node >=22.5.0`, added `OsConfirmDialog` to permanent deletes, added `tests/coreRefactor.test.ts` | Add desktop (`1440×900`) + mobile (`390×844`) Playwright E2E checks as required PR gates |
