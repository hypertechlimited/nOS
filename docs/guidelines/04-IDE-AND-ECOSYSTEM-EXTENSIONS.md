# 04. IDE & Ecosystem Extension Guidelines

## Purpose

Keep `DevStudio` lightweight and responsive—never rebuild Electron/VS Code bloat—while sustaining **any** language, toolchain, or third-party app ecosystem through open protocols.

## Architectural Separation

| Layer | Responsibility | Runtime |
| --- | --- | --- |
| Thin UI (`AtomWorkspace`) | Tabs, split pane, search, diagnostics UI, command palette (`Ctrl+P`), live preview | Browser / WebView |
| Extension Contract (`studioExtensions.ts`) | Declares `lsp`, `formatter`, `task-runner`, `preview`, `vcs` adapters & capabilities | Pure TypeScript |
| Sandbox Boundary (`SandboxRpcGate`) | Origin, nonce, payload cap, rate limit, deny-by-default permissions | In-process gate |
| Heavy Tooling (`LspPool`, `HaldPool`, Git) | `rust-analyzer`, `clangd`, `pyright`, `gopls`, `zls`, `cargo`/`make`, `git status`/`diff` | Rust / Tauri v2 `tokio` + C11 `nos-hald` |

## Ecosystem Sustainability Rules

1. **Universal App Manifest (`src/core/ecosystemManifest.ts`, `nos-app-v2`):**
   - Every app declares `runtimes`, `formFactors`, `profiles`, `capabilities`, `storage.offlineFirst`, and `lifecycle.maxMemoryMb`.
   - Validate all manifests with `validateEcosystemManifest()` before installing or publishing.
   - Reject unsafe `entry` paths (`..`, `javascript:`), unknown capabilities, and warn when memory exceeds `512 MB` or `mobile` support is missing.

2. **Native LSP Stdio Over `tokio` Channels:**
   - Allowlist known language server binaries explicitly (`rust-analyzer`, `clangd`, `pyright-langserver`, `typescript-language-server`, `gopls`, `zls`).
   - Communicate strictly using standard LSP `Content-Length` framed JSON-RPC over child `stdin`/`stdout` forwarded through `tauri::ipc::Channel`.
   - Never block the UI thread; gracefully degrade to `nos.diagnostics.lite` when running in web/PWA mode.

3. **Native Git Adapter:**
   - Start strictly with read-only, argument-vector-safe operations (`git status --porcelain=v1 -b`, `git diff --no-ext-diff --no-color`).
   - Canonicalize and validate repository root paths (no flag injection via paths starting with `-`).
   - Require explicit user action + OS keychain integration before supporting mutating commits/pushes.

4. **Local-First Project Storage:**
   - Keep projects editable offline as plain files (`index.html`, `styles.css`, `app.js`, `nos.app.json`) exportable to `.nospkg`, ZIP, or `home:/Projects/`.

## Modularizing Core Apps

When expanding or splitting large apps (`VideoPlayerApp`, `TextpadApp`, `FilesApp`, `SettingsApp`, `TerminalApp`):
- Move pure logic (parsers, formatters, search, validation) into `src/lib/` or `src/core/` with **zero React imports** so `node --test` tests them directly.
- Keep UI panels focused (`<350` lines each) inside `src/components/<app>/`.
- Keep top-level `src/apps/<App>.tsx` as a thin orchestrator wiring state, services, and layout.
