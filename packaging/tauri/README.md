# nOS Desktop Runtime (Phase 2 — Tauri v2)

Lightweight native desktop wrapper for `nOS` targeting **<350–450 MB idle shell RAM** (Cutefish-inspired footprint), using WebKitGTK on Linux and talking to `PlatformHAL` v2 via Tauri IPC.

## Prerequisites (Linux)
- Rust toolchain (`rustup`)
- Node.js 22+ and `npm`
- System libraries (Debian/Ubuntu):
  ```bash
  sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf libssl-dev
  ```

## IPC Commands Implemented
- `nos_host_metrics` — live CPU core count, RAM usage, OS name & kernel version via `sysinfo`.
- `nos_power_action` — fail-closed stub delegating `suspend` / `reboot` / `shutdown` to `nos-hald` in Phase 3 (`linux-session`).
- `nos_launch_desktop_app` — strictly validated `.desktop` ID handoff to `nos-hald`.

## Next Hardening Steps
1. Wire `portable-pty` backend for real login shell sessions in `TerminalApp`.
2. Connect `nos-hald` Unix domain socket client for D-Bus (`logind`, `NetworkManager`, `PipeWire`, `UDisks2`, `fprintd`).
3. Verify WebGPU / hardware video codec parity on target WebKitGTK versions.
