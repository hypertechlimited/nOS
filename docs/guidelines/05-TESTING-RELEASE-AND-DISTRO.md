# 05. Testing, Release & Distro Shipping Guidelines

## Purpose

Turn vision into a shippable OS with repeatable verification gates—if it isn't tested and reproducible, it isn't shipped.

## Required Verification Gates

Run before every release or merge:

1. **Type Safety:** `npm run typecheck` (`tsc --noEmit`, zero errors).
2. **Static Analysis:** `npm run lint` (`eslint`, zero errors).
3. **Unit & Invariant Suite:** `npm test` covering:
   - Core VFS, crypto, auth, and security policy (`tests/core.test.ts`).
   - Antivirus, Web Shield, snap/tiling, anti-slop UI invariants (`tests/golden.test.ts`).
   - Unified Core contract, `SandboxRpcGate`, LLM registry, 6-tier display matrix (`tests/coreRefactor.test.ts`).
   - Native C11 `nos-hald` Unix socket & PTY bridge (`tests/nativeBridge.test.ts`).
   - Async `tokio` Tauri host, 9-theme WCAG audit, `@container` queries, adaptive shells (`tests/targetNos.test.ts`).
   - Ecosystem manifest v2, LSP/Git wiring, `WebAppHostApp` gate, multi-file search (`tests/ecosystem.test.ts`).
4. **Production Build:** `npm run build` (must emit clean `dist/` bundle + service worker).
5. **Layout E2E:** Verify Desktop (`1440×900`), Tablet (`900×1024`), and Mobile (`390×844`) with zero horizontal overflow, working navigation, and `<=15%` sticky mobile chrome.

## Distro Packaging & Hardware Bring-Up Milestones

A real OS graduates in disciplined stages:

| Stage | Milestone | Exit Criteria |
| --- | --- | --- |
| **1. Daily-Driver Web PWA** | Core apps modular, offline-first, WCAG AA across 9 themes | All tests green, installable PWA passes Lighthouse |
| **2. Native Desktop Shell** | Tauri v2 + `tokio` `HaldPool`/`LspPool` + `nos-hald` running on real Linux | Native PTY, LSP diagnostics, Git diff, and telemetry stream with zero Node.js |
| **3. Wayland Session** | `labwc` + `wlr-layer-shell` chrome + `bwrap` app sandboxing + optional `zbus` D-Bus | Full login session manages Wi-Fi, Bluetooth, audio, power, and native Linux apps |
| **4. Bootable Distro ISO** | Debian `live-build` + Calamares installer booting on VM & bare metal | Cold boot <10s, installer works, offline recovery snapshot restores cleanly |

## Versioning & Hygiene

- Keep `package.json` as the single source of truth for OS version (`NOS_VERSION`).
- Never leave placeholder secrets (`change-me-in-production`) in `docker-compose.yml` or templates.
- Avoid mixing competing lockfiles in release branches (resolve `bun.lock` drift cleanly if standardizing on npm).
- Keep every commit focused and reversible; run full verification after refactoring any monolith app.
