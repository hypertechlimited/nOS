# nOS Linux Session (`nos-session`, Phase 3)

Turns `nOS` into a selectable Wayland desktop session using **`labwc` (wlroots)** so native Linux applications (`.deb`, Flatpak, AppImage) run seamlessly alongside the `nOS` shell while targeting **<1 GB idle RAM**.

## Architecture
- `nos-session.desktop` — Display-manager entry (`/usr/share/wayland-sessions/`).
- `bin/nos-session` — Exports Wayland env vars, starts `nos-hald`, and execs `labwc`.
- `labwc/rc.xml` — Rounded server-side decorations, `Alt+Tab`, media keys (`wpctl`/PipeWire).
- `labwc/autostart` — Launches Polkit agent and `nos-desktop`.

## Planned `nos-hald` D-Bus Bridges
| Subsystem | Linux Interface | nOS `PlatformHAL` v2 Controller |
|---|---|---|
| Power / Suspend / Reboot | `org.freedesktop.login1` | `power` |
| Battery / Lid / AC | `org.freedesktop.UPower` | `power` |
| Wi-Fi / Ethernet | `org.freedesktop.NetworkManager` | `network` |
| Audio Mixer / Devices | PipeWire (`wpctl` / `libpipewire`) | `audio` |
| Removable Disks | `org.freedesktop.UDisks2` | `storage` |
| External App Launch | `.desktop` / `flatpak run` | `launcher` |
| Biometric Unlock | `net.reactivated.Fprint` (`fprintd`) | `auth` |

> Security invariant: `nos-hald` listens only on a `0600` per-user Unix domain socket under `$XDG_RUNTIME_DIR/nos-hald.sock` and never exposes unauthenticated TCP ports.
