# nOS Distro Architecture & Release Verification

`nOS` is evolving across five disciplined phases inspired by [Cutefish](https://cutefish.org/) — unified shell ergonomics, curated daily-driver apps, real app compatibility, consent-first MCP agent control, and public CI-signed reproducible builds.

## Phase Overview

| Phase | Deliverable | Location |
|---|---|---|
| **Phase 0** | Single lockfile (`npm`), single version source (`package.json`), untracked `/data/`, fail-closed `SESSION_SECRET`, SHA-pinned Actions | `package.json`, `server/security.ts`, `docker-compose.yml`, `.github/workflows/` |
| **Phase 1** | `PlatformHAL` v2 multi-target interface, **Core 11** app curation (`core` / `beta` / `lab`), Cutefish-style `AgentConsentBroker` + TopBar `Stop` pill + auto-pause, storage migration/backup manifest contract | `src/services/hal.ts`, `src/lib/apps.ts`, `src/services/agentBroker.ts`, `src/components/shell/AgentConsentOverlay.tsx`, `server/storage.ts` |
| **Phase 2** | Lightweight **Tauri v2 (Rust + WebKitGTK)** native desktop shell scaffold & CI workflow | `packaging/tauri/`, `.github/workflows/desktop-tauri.yml` |
| **Phase 3** | Selectable **Wayland (`labwc`)** session + `nos-hald` D-Bus architecture (`logind`, `UPower`, `NetworkManager`, `PipeWire`, `UDisks2`, `Flatpak`, `fprintd`) | `packaging/linux-session/` |
| **Phase 4** | Reproducible **Debian Stable (`live-build`)** ISO blueprint, Calamares AD/BS locale preset, headless QEMU boot smoke test, CI validation workflow | `packaging/distro/`, `.github/workflows/build-iso.yml` |

## Verifying Releases (Cutefish Open-Build Standard)

Every official release artifact (web bundle, desktop installer, or ISO) should be:
1. Built exclusively on ephemeral public GitHub Actions runners from a tagged commit.
2. Accompanied by `SHA256SUMS`, an SPDX SBOM, and keyless Sigstore Cosign provenance.
3. Smoke-tested in headless QEMU (`packaging/distro/smoke-test-qemu.sh`) before publication.

## Curated Core 11 Apps
`Files`, `Textpad`, `Terminal`, `Calculator`, `Calendar` (AD + BS), `Clock`, `Settings`, `Task Manager`, `Preview`, `Video Player`, `App Store`.
Experimental/secondary apps remain available in the Launcher with honest `Beta` / `Lab` badges.
