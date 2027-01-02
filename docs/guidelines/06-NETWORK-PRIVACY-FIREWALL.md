# 06. Network Privacy Firewall, IP Masking & Anti-Telemetry Guidelines

## Purpose

Define the **real, physically possible** privacy architecture for nOS so zero real IP addresses, hardware identifiers, or cross-site tracking telemetry leak by default—while being strictly honest about what **cannot** be solved by a sandbox alone.

---

## Hard Technical Truths (No Security Theater)

1. **You cannot "generate a random fake IP" on a direct TCP/UDP connection.**
   - Internet routing requires the destination server to send reply packets back to the connection's source IP.
   - To present a different IP to a website, traffic **must** pass through an intermediary exit node:
     - **WireGuard VPN** (fast, masks ISP IP from sites; VPN provider sees real IP).
     - **Tor** (3-hop onion routing; no single node knows both real IP and destination; highest anonymity, higher latency).
     - **MASQUE (HTTP/3 proxy) / Oblivious HTTP (OHTTP)** (standardised relay decoupling client IP from request payload).
2. **A sandbox alone cannot stop IP exposure.**
   - Any process allowed to open a raw socket directly to the internet leaks the real public IP at Layer 3 (IPv4/IPv6).
   - **Rule:** Apps never get raw `eth0`/`wlan0` egress by default; only the **Privacy Firewall namespace** does.
3. **Cookies cannot both "authenticate a server" and "never leave the device".**
   - First-party session cookies **must** be transmitted over TLS to their owning origin on requests so the server knows you are logged in.
   - What *does* stay strictly on-device / isolated:
     - Third-party tracking cookies (**blocked by default**, or isolated per top-level site via **CHIPS** partitioning).
     - Full cookie jars, `localStorage`, IndexedDB, and HTTP caches (**partitioned per origin + ephemeral by default**, wiped when the isolated container closes unless the user pins persistence).
     - Zero cross-app or cross-site sharing of cookies or device IDs.

---

## Five-Layer nOS Privacy Firewall Architecture (Default: Fail Closed)

| Layer | Component | Default Behavior |
| --- | --- | --- |
| **1. Kernel / OS Kill-Switch** | Linux `nftables` + cgroup / network namespace (`bwrap --unshare-net`) | Drop **all** outbound packets on `eth0`/`wlan0`/`wwan0` (IPv4 **and** IPv6) except encrypted traffic from the tunnel daemon itself. If the tunnel drops, traffic halts instead of leaking the real IP. |
| **2. Egress Relay** | `WireGuard` (`wg0`), `Tor`, or `OHTTP` / `MASQUE` relay | Assigns a relay exit IP per session/circuit (`Tor` rotates exit circuits automatically; `WireGuard` uses a rotating exit peer). No direct ISP IP reaches destination sites. |
| **3. DNS & Leak Guard** | Stub resolver bound strictly to the tunnel interface | Force DNS over the tunnel (Tor `DNSPort` or DoH/DoT inside `wg0`). Block plaintext UDP/53 and non-proxied IPv6 egress to stop DNS/IPv6 leaks. |
| **4. Browser / WebView Hardening** | Engine flags + header scrubber | Enforce WebRTC `disable_non_proxied_udp` (blocks STUN/TURN real-IP leaks), strip `Referer` cross-origin, reduce `User-Agent` / Client Hints, disable third-party cookies, enforce CHIPS + storage partitioning, and normalize/round fingerprinting surfaces (Canvas, WebGL, AudioContext, fonts, timezone `UTC`, rounded viewport). |
| **5. Per-Site Consent Broker** | nOS Privacy Permission Gate | Default mode: **Private Relay Profile** (relay IP, ephemeral synthetic session ID, stripped telemetry, partitioned cookies). Only when the user explicitly approves a per-origin prompt does nOS grant a time-limited lease for direct route, real geolocation, camera/mic, or persistent login cookies. |

---

## Default vs. User-Approved Exposure Matrix

| Data / Surface | Default (No Consent) | After Explicit Per-Site Permission |
| --- | --- | --- |
| **Public IP (IPv4 / IPv6)** | Relay/exit IP only (direct egress blocked by kill-switch) | Still relay IP unless user explicitly enables *Direct Route* bypass for that domain |
| **WebRTC Real IP (STUN/TURN)** | Non-proxied UDP blocked (`0` host candidates leaked) | Relay/ICE only unless *Direct Route* + *Media Call* approved |
| **DNS Queries** | Sent only through encrypted tunnel | Sent only through encrypted tunnel |
| **Device / Hardware ID** | Never exposed; ephemeral per-origin synthetic ID if required | Never expose raw MAC, serial, DMI/UUID, or machine-id to web origins |
| **Telemetry (Canvas / GPU / TZ / UA)** | Minimal, standardized profile (UTC, reduced UA, rounded metrics) | Exact hardware/timezone only if user toggles *Compatibility Mode* for that origin |
| **Session Cookies** | First-party ephemeral & partitioned per site; third-party blocked | Persistent first-party only if user chooses *Keep Me Signed In* for that origin |

---

## Web/PWA Mode vs. Native Linux/Tauri Mode (Honest Boundary)

| Capability | Web / PWA Mode | Native Linux / Tauri + `nos-hald` |
| --- | --- | --- |
| Block real ISP IP via `nftables` kill-switch | **No** (browser tab cannot control host NICs) | **Yes** (enforced at kernel/netns level) |
| Force Tor / WireGuard / MASQUE tunnel | **No** (relies on host VPN or configured server proxy) | **Yes** (dedicated egress namespace) |
| Enforce WebRTC leak protection & header scrubbing | **Partial** (sandboxed iframes / Express proxy only) | **Yes** (owned WebView/Chromium/Gecko engine policy) |
| Sandbox RPC gate & capability consent UI | **Yes** (`SandboxRpcGate`, `CapabilityConsentModal`, `privacyMonitor`) | **Yes** (plus `bwrap` & Polkit enforcement) |
| Partitioned storage / ephemeral app containers | **Partial** (browser CHIPS + isolated OPFS prefixes) | **Yes** (separate OS-level profile dirs per app/site) |

---

## Implementation Rules for nOS

1. **Never ship fake "random IP" UI toggles** that change a displayed label while sending real packets over `eth0`/`wlan0`.
2. **Never bypass the tunnel for convenience** (no automatic fallback to direct DNS or direct IPv6 when the relay is down—fail closed and notify the user).
3. **Never persist raw hardware identifiers** (`machine-id`, MAC address, disk UUID, CPU serial) in web-accessible storage or bridge APIs.
4. **Keep per-origin permissions scoped, visible, and revocable** with clear active indicators in the shell privacy bar (`privacyMonitor`).
5. **Re-test for leaks before shipping native builds:** verify IPv4, IPv6, DNS, WebRTC STUN, and kill-switch drop behavior inside a fresh QEMU/live ISO session.
