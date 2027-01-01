# nOS 2.0 — Architecture, Workstation Roadmap & Optimization Guide

This guide documents how **nOS 2.0** evolves from a browser desktop into a low-resource, installable workstation ecosystem while staying honest about browser sandbox limits and real engineering tradeoffs.

---

## 1. From Prototype to Real Workstation

What separates a web prototype from a dependable daily workstation:

| Layer | Current nOS 2.0 Baseline | Next Workstation Step |
| --- | --- | --- |
| **Browser & Web Apps** | Multi-tab `BrowserApp` with `nos://start`, `nos://bookmarks`, `nos://history`, bookmark Markdown export, and one-click `Wrap App` into `pwaStore` (`WebAppHostApp`). | Native desktop shell (Tauri / Electron / Chromium kiosk) to lift `X-Frame-Options` / CSP embedding restrictions and expose true tabbed WebView isolation. |
| **Installability (PWA)** | `public/manifest.webmanifest` (`standalone`, `window-controls-overlay`, maskable icons, shortcuts, `share_target`, `file_handlers`, `protocol_handlers`), build-time `sw.js`, `PWAInstallButton`, and `OfflineIndicator`. | Background Sync API queues for offline VFS writes and periodic sync for calendar/mail refreshes where supported. |
| **Filesystem & Persistence** | Unified `vfsd` router (`home:/`, `opfs:/`, `local:/`, Trash) plus backend sync where authenticated. | OPFS streaming handles for large media files, signed export bundles, and chunked delta sync. |
| **Process & Security Model** | `nativeKernel` PCB scheduler, virtual page slab (`4 KB` pages), capabilities sandbox, IPC bus, syscall audit ring buffer, and `agentd` consent broker. | OS-level process isolation via out-of-process iframes/WebViews and hardware-backed credential storage (WebAuthn / Keychain). |

---

## 2. Owned Ecosystem Strategy (Integrated Like Apple / Vertical Stacks)

Building a cohesive ecosystem starts with shared contracts rather than bolted-on apps:

1. **Single App Contract (`APP_REGISTRY` + `storeCatalog.ts`)**: Native workspace apps and installable HTML5 applets share discovery, icons, capabilities, and metadata.
2. **Searchable App Distribution (`AppStoreApp.tsx`)**: Category tabs (`Productivity`, `Utilities`, `Games`, `Developer`) and a weighted inverted search index (`buildAppletSearchIndex`) index applet name, tags, category, tagline, and developer with multi-term prefix matching.
3. **One-Click Web-to-App (`pwaStore` + `WebAppHostApp`)**: Applets and external sites wrap into sandboxed `webapp` packages with explicit capability grants and live theme synchronization through `nosSdk`.
4. **System Bus & Daemons (`nativeKernel` IPC + `eventBus`)**: Apps communicate through typed channels rather than ad-hoc globals, enabling unified notifications, clipboard history, workflow triggers, and power governance.

---

## 3. Core OS Bottlenecks & Concrete Fixes

| Bottleneck | Why It Hurts | Fix Applied / Recommended |
| --- | --- | --- |
| **Compositor blur & overdraw** | Full-screen `backdrop-filter` layers across many overlapping windows force expensive GPU repaints on laptops and mobile GPUs. | Expose glass presets (`clear` / `balanced` / `solid`), clamp blur radius in Settings, and avoid layering extra glass cards inside scrolling panes. |
| **Background timer wakeups** | Every visible or minimized panel running its own `setInterval` drains battery and wakes the CPU even while idle. | Drive kernel scheduling from the **Power Governor** (`Eco` 5000ms, `Balanced` 2000ms, `Performance` 1000ms) and pause inactive polling when tabs/windows are hidden. |
| **Idle app working-set bloat** | Minimized apps keep full page allocations and DOM state alive indefinitely. | Use `nativeKernel.hibernateIdleProcesses()` in **Task Manager → Kernel → Efficiency & Power** to trim sleeping app working sets down to a low-power baseline and record reclaimed pages. |
| **Main-thread long tasks** | Heavy parsing, search filtering, or media decoding on the UI thread drops frame pacing. | Use precomputed inverted indexes (`storeCatalog.ts`), Web Workers (`syncd`), and lazy/conditional rendering for inactive tabs. |
| **IPC fan-out & chatty syscalls** | Unbounded logs and unbatched broadcasts increase memory churn and dispatch latency. | Cap ring buffers (`MAX_SYSCALL_LOG = 240`, `MAX_IPC_HISTORY = 160`), track average latency in `getEfficiencySummary()`, and surface warnings automatically when dispatch latency exceeds `1.5 ms`. |
| **Third-party iframe limits** | Major sites send `X-Frame-Options` or `frame-ancestors 'none'`, causing blank panes in pure-web browsers. | Detect likely-blocked hosts (`mayBlockIframeEmbedding`) honestly in `BrowserApp` and provide clean external-tab links plus `Wrap App` for compatible web apps. |

---

## 4. Low-Resource & Low-Power Operating Model

- **Three Scheduler Profiles**:
  - **Eco** (`5000ms` tick, `8ms` quantum): Best for battery laptops, low-end tablets, and mobile sessions.
  - **Balanced** (`2000ms` tick, `16ms` quantum): Default desktop trade-off between responsiveness and energy use.
  - **Performance** (`1000ms` tick, `24ms` quantum): Snappiest sampling when plugged in and profiling workloads.
- **Explicit Hibernation**: Clicking **Hibernate Idle Apps** trims excess virtual pages from sleeping app processes, updates `reclaimedPagesTotal`, and logs `sys_mem_free`.
- **Lean Defaults**: Keep app window defaults compact (`<= 760×490`), honor `prefers-reduced-motion`, serve static assets through the service worker cache, and use CSS tokens rather than runtime inline style recomputation.

---

## 5. Multi-Screen Responsiveness

nOS adapts across three layout tiers without duplicating app code:
- **Desktop (`1440×900`+)**: Floating resizable windows, snapping zones, full taskbar/dock, multi-column grids.
- **Tablet (~`768–1100px`)**: Compact header controls (`whitespace-nowrap shrink-0`), wrapped filter toolbars, reduced default panel padding.
- **Mobile (`390×844`)**: Single-column stacking, horizontally scrollable tab strips where needed, no fixed-width overflow, and touch-friendly action targets.

---

## 6. How to Keep Research & System Data High-Quality

1. **Measure Before Guessing**: Pull real CPU/RAM/RSS samples from `/api/system/metrics` (when running the server) and real syscall/process telemetry from `nativeKernel.getEfficiencySummary()`.
2. **Test Contracts Continuously**: Decouple pure logic (`src/lib/storeCatalog.ts`, `src/lib/browserUtils.ts`, `src/services/kernel.ts`) and verify behavior with `node:test` (`tsx --test`).
3. **Verify in Real Browsers**: Run headless Playwright checks on both desktop (`1440×900`) and mobile (`390×844`) viewports to catch console errors, layout clipping, overflow, and broken interactions after every major change.
4. **Use Open, Verifiable Data Sources**: Prefer documented open standards and APIs (such as Open-Meteo for weather and OpenStreetMap for mapping) with explicit error/offline fallbacks instead of hardcoded guesses.
