# 02. Shell Architecture & Design System Guidelines

## Purpose

Deliver one coherent, accessible, responsive shell that feels native across compact phones, tablets, laptops, 4K monitors, and ultrawide displays without duplicating business logic.

## Form-Factor Shells (`src/components/shells/`)

1. **Mobile (`<=767px`, `compact-mobile` & `mobile`):**
   - Active app runs edge-to-edge fullscreen with `>=44px` touch targets.
   - Combined top + bottom sticky chrome must stay `<=15%` of viewport height.
   - Provide the bottom `MobileShell` task switcher strip with `Home` return.
   - Use bottom-sheet dialogs (`OsDialog.tsx`).

2. **Tablet (`768px–1100px`):**
   - Touch-friendly `42px–44px` controls and Dock targets.
   - Use `TabletShell` split-sidecar mode (`left`/`right` snap) whenever `>=2` workspace windows are open.

3. **Desktop (`>1100px`, `desktop`, `large-desktop`, `ultrawide`):**
   - Floating + snapped multi-window workspace, Stage Manager rail, desktop widgets, and 8-edge resize.
   - Keep `TopBar` minimal (no workspace clutter or fake telemetry tickers).

## Color Roles & Contrast Rules (`src/lib/colorTokens.ts`)

- Never hardcode surface colors (`bg-black/20`, `bg-white/[0.03]`, `text-emerald-200`) inside reusable app components. Always use semantic CSS variables:
  - Surfaces: `--nos-surface-0..4`, `--nos-card-bg`, `--nos-input-bg`
  - Roles: `--nos-on-surface`, `--nos-on-surface-muted`, `--nos-primary-container`, `--nos-on-primary-container`, `--nos-secondary-container`, `--nos-on-secondary-container`, `--nos-outline`, `--nos-outline-variant`, `--nos-inverse-surface`, `--nos-inverse-on-surface`
  - States: `--nos-text-success`, `--nos-text-warning`, `--nos-text-danger`, `--nos-text-info` (always paired with text/icon—never color alone)
- **WCAG Thresholds (automated across all 9 themes via `auditAllThemeTokens()`):**
  - `textOnSurface`: `>= 7.0:1` (AAA)
  - `mutedOnSurface`: `>= 4.5:1` (AA)
  - `primaryFgOnPrimary`: `>= 4.5:1` (AA)
  - `onPrimaryContainer`: `>= 4.5:1` (AA)
  - `inverseOnInverse`: `>= 7.0:1` (AAA)

## Spatial, Container & Motion Rules

- **4px grid:** Use `--nos-space-1..8`. Outer container padding `>=` inner child gap (minimum `16px` on cards).
- **Concentric radius:** `r_inner = max(6px, r_outer - padding)`.
- **Container queries:** `.nos-window-body` defines `container-type: inline-size; container-name: nos-window;`. Adapt internal app grids using `@container nos-window` rather than viewport media queries so snapped 1/3-width windows stay legible.
- **Compositor-only motion:** Animate only `transform` and `opacity`; settle micro-interactions in `<=200ms`; strictly honor `prefers-reduced-motion` and `settings.reducedMotion`.
- **Single-line controls:** Keep nav items, toolbar buttons, and tabs `whitespace-nowrap shrink-0`. Use clean `·` dot separators for static metadata rather than pill clutter.
- **Monolith budget:** Target `<350` lines per module when splitting `VideoPlayerApp`, `TextpadApp`, `FilesApp`, and `SettingsApp`.
