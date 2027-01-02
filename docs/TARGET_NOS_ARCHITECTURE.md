# Target nOS — Part-by-Part Architecture & Native Expansion Plan

This specification defines **Target nOS**, expanding the current TypeScript + Express + C11 stack into a zero-Node desktop runtime, Wayland session, and cross-form-factor PWA/native shell.

---

## Part 1: C11 System & Hardware Abstraction Daemon (`native/nos-hald/`)

- **Current State:** Single non-blocking `epoll` loop listening on `AF_UNIX` (`NOS_HALD_SOCKET`), implementing `/proc` telemetry, process signaling/`renice`, PTY allocation (`openpty`), cgroups v2 freeze/thaw, sysfs display/battery/audio probing, and XDG `.desktop` scanning (`54 KB` compiled binary).
- **Target Expansion:**
  1. **Polkit Authorization Gate:** Require `org.freedesktop.policykit` verification before `power_action`, `proc_signal`, or `cgroup_freeze` executes.
  2. **Per-App cgroup v2 Quotas:** Enforce memory high/max limits and CPU weights per launched `.desktop` or `bwrap` sandboxed app.
  3. **Zero-Copy Telemetry Ring:** Publish batched CPU, thermal, and GPU samples over `AF_UNIX` with adaptive sampling (`1000 ms` active, `5000 ms` idle/eco).

---

## Part 2: Rust / Tauri v2 Native Host (`packaging/tauri/`)

- **Current State:** Synchronous `UnixStream` commands (`nos_runtime_capabilities`, `nos_host_metrics`, `nos_hald_rpc`, `nos_power_action`, `nos_launch_desktop_app`).
- **Target Expansion:**
  1. **Async Persistent IPC (`tokio::net::UnixStream`):** Hold a multiplexed `State<HaldConnection>` pool instead of opening a fresh Unix socket per command.
  2. **Streaming Channels (`tauri::ipc::Channel`):** Forward `pty_data` / `pty_exit` and live `/proc` deltas straight to `TerminalApp` and `TaskManagerApp` without Express or WebSockets.
  3. **Native Storage & Keychain:** Replace Express `server/vfs.ts`, `server/auth.ts`, and browser secret storage with `rusqlite` (WAL mode) + OS `keyring`.
  4. **D-Bus Hardware Control (`zbus`):** Connect Settings & Control Center directly to `NetworkManager`, `BlueZ`, `UPower`, `PipeWire`, and `xdg-desktop-portal`.

---

## Part 3: Wayland Compositor & Session (`packaging/linux-session/`, `packaging/distro/`)

- **Current State:** `labwc` Wayland compositor launching `nos-session` in kiosk/WebView mode plus Debian `live-build` + Calamares ISO pipeline.
- **Target Expansion:**
  1. **Multi-Window & Layer-Shell Chrome:** Pin `TopBar` and `Dock` as native `wlr-layer-shell` surfaces while native Linux apps and Tauri windows share workspaces cleanly.
  2. **Multi-Display & HiDPI Scaling:** Sync Wayland output scale factors (`1x`, `1.25x`, `2x`) directly with nOS `DisplayTier` and `--nos-ui-scale`.
  3. **Sandboxed App Execution (`bwrap`):** Wrap downloaded HTML5/WASM/PWA apps and external binaries inside Bubblewrap namespaces with `SandboxRpcGate` capability enforcement.

---

## Part 4: Unified Frontend Runtime & Adaptive Responsive Shell (`src/`)

- **Current State:** `src/lib/runtimeAdapter.ts` unifies runtime detection (`tauri-native` | `pwa-standalone` | `web-express` | `static-offline`), HAL RPC transport, and PWA manifest launch intents (`?open=`, `?uri=web+nos:...`, `share_target`).
- **6-Tier Display Matrix (`src/hooks/useShellMode.ts`):**
  - **`compact-mobile` (`<=430px`):** 3-column grid, `44px` minimum touch targets, edge-to-edge native fullscreen sheets, `<=15%` combined top/bottom chrome.
  - **`mobile` (`431–767px`):** 4-column grid, `44px` touch targets, bottom safe-area cushion.
  - **`tablet` (`768–1100px`):** Touch-friendly `42px`–`44px` Dock & sidecar split panes.
  - **`desktop` (`1101–1799px`):** Standard floating + snapped multi-window workspace with macOS/Windows/Harmony/Samsung AI Fluid chrome.
  - **`large-desktop` (`1800–2399px`):** Scaled `44px` Dock icons, wider `w-24` desktop tiles, spacious margins.
  - **`ultrawide` (`>=2400px`):** `46px` Dock icons, 3-column/60-40 snap layouts, proportional top bar and desktop padding.
- **PWA Native Parity (`public/manifest.webmanifest`, `vite.config.ts`, `src/styles/index.css`):**
  - Window Controls Overlay (`display_override: ["window-controls-overlay", "standalone"]`) with `-webkit-app-region: drag/no-drag`.
  - Versioned SHA-256 precache Service Worker, OPFS offline persistence, `launchQueue` file opening, and File Shield payload scanning.
