# nOS

A clean, modular web operating system with a **Native Services & Hardware Abstraction Layer (HAL)** architecture designed to stay lightweight for daily desktop/mobile use and portable toward a future BIOS OS runtime.

## Architecture

- **Host & Server (`server/`, `server.ts`)**: Hardened Express server with salted `bcryptjs` authentication, `HttpOnly` cookie sessions, CSRF origin checks, and confined per-user virtual filesystem (`home:/`) with copy, search, storage usage, and soft-delete Trash.
- **Native Services & HAL (`src/services/`)**:
  - `kernel`: Native service registry, lifecycle status, diagnostics, and typed OS event bus.
  - `hal`: Host/Hardware Abstraction Layer (Display, Power & Screen Wake Lock, Network, Audio, Storage quotas, Compute capabilities).
  - `clipboard`: Persistent in-OS clipboard history and host clipboard bridge.
  - `timer`: Countdown / Pomodoro focus timer, stopwatch, and WebAudio alarms.
- **Desktop Shell (`src/components/shell/`)**: Modular top bar, dock, desktop VFS grid, Spotlight command & file search (`Ctrl/Cmd+K`), `Alt+Tab` live window switcher, notification center, and clock/focus panel.
- **Core & Daily Apps**: Files, Textpad, Terminal, Calculator (Standard / Scientific / Programmer), Task Manager (Processes, Host Metrics & Native Services/HAL Inspector), Preview, Music Player, Video Player, Draw, GPU Lab, Synth Studio, Plugin Studio, HTML Viewer, and Settings.

## Commands

- `npm run dev` — Start development server on port `3000`
- `npm run build` — Build client + service worker into `dist/`
- `npm test` — Run unit & invariant test suite (`tests/core.test.ts`)
- `npm run typecheck` — TypeScript check
- `npm run lint` — ESLint check
