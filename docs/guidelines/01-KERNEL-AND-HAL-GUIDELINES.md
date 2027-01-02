# 01. Kernel, C11 HAL & Native Host Guidelines

## Purpose

Keep the privileged hardware boundary tiny, auditable, fast, and completely independent of Node.js or Electron.

## Rules

1. **Single-binary C11 daemon (`native/nos-hald/`):**
   - Use a non-blocking `epoll` event loop over `AF_UNIX` (`NOS_HALD_SOCKET`, mode `0600`).
   - Allocate zero unbounded memory per client; cap `HALD_MAX_CLIENTS`, `HALD_MAX_PTYS`, and RX/TX buffer sizes.
   - Use strict allowlisted RPC methods (`ping`, `metrics`, `procs`, `proc_signal`, `proc_renice`, `hal_probe`, `desktop_apps`, `audio_set`, `cgroup_freeze`, `pty_*`).
   - Reap child processes cleanly (`waitpid(-1, &status, WNOHANG)`) to prevent zombies.
   - Never run shell interpolation (`system()`, `popen()`); always pass explicit `argv` arrays to `execvp()`.

2. **Per-app resource isolation (cgroups v2):**
   - Place launched external apps and heavy IDE toolchains under per-app cgroup v2 scopes with explicit `memory.high`, `memory.max`, and `cpu.weight`.
   - Freeze background apps cleanly when entering Eco or idle-hibernate mode.

3. **Async Rust host (`packaging/tauri/`):**
   - Hold one persistent multiplexed `tokio::net::UnixStream` pool (`HaldPool`) instead of reconnecting per command.
   - Forward high-frequency streams (`pty_data`, `pty_exit`, `/proc` deltas, LSP stdio frames) over `tauri::ipc::Channel`—never poll through HTTP or bounce through Express.
   - Put blocking OS queries (`sysinfo`) inside `spawn_blocking`.
   - Set explicit timeouts on every connect, write, and reply wait.

4. **Optional native D-Bus (`zbus`):**
   - Gate Linux D-Bus behind Cargo feature `dbus = ["dep:zbus"]` so web/PWA/mobile builds stay zero-dependency.
   - Use D-Bus strictly for standard desktop daemons: `org.freedesktop.NetworkManager`, `org.bluez`, `org.freedesktop.UPower`, `org.freedesktop.login1`, and `org.freedesktop.portal.Desktop`.
   - Keep `nos-hald` focused on `/proc`, PTYs, and cgroups v2—do not duplicate what systemd/NetworkManager already own.

5. **Privileged actions require Polkit:**
   - Before executing `power_action`, `proc_signal` on non-owned PIDs, or `cgroup_freeze`, enforce explicit authorization checks.

## Verification Checklist

- `nos-hald` builds cleanly with strict warnings (`-Wall -Wextra -Werror`) and passes `native/nos-hald/tests`.
- Every new Tauri command validates inputs before forwarding to `nos-hald`, LSP, or Git.
- Web/PWA builds degrade gracefully through `src/lib/runtimeAdapter.ts` when native IPC is absent.
