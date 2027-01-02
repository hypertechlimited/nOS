# nOS From-Scratch Engineering Guidelines

This directory contains the canonical, step-by-step rules and architecture guidelines for building **nOS** as a real, lightweight, daily-driver operating system distribution—not a toy browser mockup.

## Honest Scope Check

You do **not** need to rewrite the Linux kernel, GPU drivers, or TCP/IP stack from scratch. Real modern OS ecosystems (ChromeOS, SteamOS, Android, HarmonyOS) pair a hardened kernel with a fast, modular, capability-gated user space and shell.

nOS follows that exact path:

1. **Kernel & Hardware Layer:** Linux kernel + C11 `nos-hald` (`epoll`, `AF_UNIX`, `/proc`, `openpty`, cgroups v2).
2. **Native Host & System Bus:** Rust / Tauri v2 (`tokio` async IPC, streaming `Channel`s, LSP stdio, Git, optional `zbus` D-Bus).
3. **Display Server & Session:** Wayland (`labwc` / `wlr-layer-shell`) + Bubblewrap (`bwrap`) sandboxing.
4. **Adaptive User Shell & Apps:** Offline-first PWA / React shell with Mobile, Tablet, and Desktop form factors speaking open protocols.

## Guideline Index

| # | Document | Focus |
| --- | --- | --- |
| 01 | [Kernel & HAL Guidelines](./01-KERNEL-AND-HAL-GUIDELINES.md) | C11 `nos-hald`, `epoll`, PTY, cgroups v2, Rust `tokio` IPC, optional `zbus` D-Bus |
| 02 | [Shell & Design System](./02-SHELL-AND-DESIGN-SYSTEM.md) | Mobile/Tablet/Desktop shells, color roles, WCAG audit, spacing, `@container` queries |
| 03 | [Security & Sandboxing](./03-SECURITY-AND-SANDBOXING.md) | `SandboxRpcGate`, `bwrap`, Polkit, secret vault, File/Web Shield invariants |
| 04 | [IDE & Ecosystem Extensions](./04-IDE-AND-ECOSYSTEM-EXTENSIONS.md) | `nos-app-v2` manifest, thin IDE + native LSP stdio, Git adapter, zero bloat |
| 05 | [Testing, Release & Distro](./05-TESTING-RELEASE-AND-DISTRO.md) | Golden tests, E2E gates, CI discipline, reproducible ISO/packaging workflow |
| 06 | [Network Privacy Firewall](./06-NETWORK-PRIVACY-FIREWALL.md) | Kill-switch `nftables`, WireGuard/Tor/OHTTP/MASQUE egress, WebRTC, CHIPS, anti-telemetry |

## Golden Rule

Every change must preserve **one shared core contract** (`src/core/coreContract.ts`), fail **closed** on security boundaries, stay **offline-first**, and prove itself with **automated checks** (`typecheck`, `lint`, `test`, `build`).
