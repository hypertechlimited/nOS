export interface SpacingTokenSpec {
  token: string;
  px: number;
  rem: string;
  role: string;
}

export interface RadiusTierSpec {
  tier: string;
  outerPx: number;
  paddingPx: number;
  innerPx: number;
  formula: string;
  usage: string;
}

export type DesignRuleCategory = 'spacing' | 'geometry' | 'contrast' | 'typography' | 'controls';

export interface SystemDesignRule {
  id: string;
  category: DesignRuleCategory;
  title: string;
  invariant: string;
  guideline: string;
  antiPattern: string;
}

export interface SystemDesignPlanPhase {
  id: string;
  phase: string;
  title: string;
  status: 'shipped' | 'in-progress' | 'planned';
  summary: string;
  deliverables: string[];
}

export const SPACING_SCALE: SpacingTokenSpec[] = [
  { token: '--nos-space-1', px: 4, rem: '0.25rem', role: 'Micro gap (icon-to-badge, hairline offset)' },
  { token: '--nos-space-2', px: 8, rem: '0.5rem', role: 'Compact element gap & tight control clusters' },
  { token: '--nos-space-3', px: 12, rem: '0.75rem', role: 'Default group spacing & grid gutter' },
  { token: '--nos-space-4', px: 16, rem: '1rem', role: 'Minimum container padding (p >= inner gap)' },
  { token: '--nos-space-6', px: 24, rem: '1.5rem', role: 'Major section vertical separation' },
  { token: '--nos-space-8', px: 32, rem: '2rem', role: 'Workspace breathing room & hero panels' },
];

export const RADIUS_HIERARCHY: RadiusTierSpec[] = [
  {
    tier: 'Window Chrome',
    outerPx: 18,
    paddingPx: 16,
    innerPx: 10,
    formula: '18px outer → 10–12px nested card',
    usage: 'OS window containers and floating popovers',
  },
  {
    tier: 'Section Card',
    outerPx: 16,
    paddingPx: 16,
    innerPx: 10,
    formula: 'r_inner = max(6, r_outer − padding)',
    usage: 'OsSectionCard, dashboard panels, telemetry frames',
  },
  {
    tier: 'Interactive Control',
    outerPx: 10,
    paddingPx: 4,
    innerPx: 6,
    formula: '10px control frame · 6–8px inner thumb',
    usage: 'Buttons, text inputs, selects, OsSegmented tracks',
  },
  {
    tier: 'Floating Popover',
    outerPx: 16,
    paddingPx: 14,
    innerPx: 8,
    formula: 'r_inner = max(6, 16 − 14) → 8px inner tile',
    usage: 'Control Center, Clock Panel, App Launcher popovers',
  },
];

export const SYSTEM_DESIGN_RULES: SystemDesignRule[] = [
  {
    id: 'rule-containment-padding',
    category: 'spacing',
    title: 'Container Padding Invariant',
    invariant: 'P_outer >= G_inner (>= 16px for cards)',
    guideline: 'Every card or panel keeps at least 16px (space-4) outer padding, always equal to or larger than internal child gaps.',
    antiPattern: 'Cards with 8px padding and 16px child gaps that look detached and cramped.',
  },
  {
    id: 'rule-concentric-radius',
    category: 'geometry',
    title: 'Concentric Border Radius Math',
    invariant: 'r_inner = max(6px, r_outer - padding)',
    guideline: 'Nested boxes compute their corner radius proportionally from their parent radius minus padding so corners track smoothly.',
    antiPattern: 'Putting rounded-2xl buttons inside rounded-2xl containers with 8px padding.',
  },
  {
    id: 'rule-button-proportion',
    category: 'controls',
    title: 'Button Aspect & Touch Ergonomics',
    invariant: 'H_pad ≈ 2 × V_pad · >= 36px desktop / 44px touch',
    guideline: 'Action buttons maintain horizontal padding near twice vertical padding (e.g., 7px × 14px) with crisp single-elevation borders.',
    antiPattern: 'Squished vertical pills, 2px×2px icon targets, or heavy drop shadows inside flat windows.',
  },
  {
    id: 'rule-single-elevation',
    category: 'geometry',
    title: 'Single-Elevation Depth Limit',
    invariant: 'Max 1 nested border layer per panel',
    guideline: 'Separate visual groups with surface fill steps (--nos-fill, --nos-input-bg) or 1px hairline dividers instead of nested bordered boxes.',
    antiPattern: 'Stacking bordered cards three levels deep inside popovers or sidebars.',
  },
  {
    id: 'rule-zero-pill-metadata',
    category: 'typography',
    title: 'Zero-Pill Metadata Policy',
    invariant: 'Plain separated text (·) for static status/tags',
    guideline: 'Render timestamps, counts, and read-only status metadata as clean typographic runs with dot/slash separators; reserve pills for interactive toggles.',
    antiPattern: 'Wrapping every tag, count, and timestamp in tiny rounded-full badges.',
  },
  {
    id: 'rule-theme-polarity',
    category: 'contrast',
    title: 'Semantic Polarity & Contrast Tokens',
    invariant: 'Contrast >= 4.5:1 across all 9 themes',
    guideline: 'Always consume --nos-fill, --nos-input-bg, --nos-border, and --nos-text-* semantic tokens so light and dark themes remain crisp.',
    antiPattern: 'Hardcoded bg-black/20, bg-white/[0.03], or text-emerald-200 inside multi-theme apps.',
  },
  {
    id: 'rule-tabular-numbers',
    category: 'typography',
    title: 'Tabular Telemetry Numerals',
    invariant: 'font-mono-tabular on clocks, percentages & axes',
    guideline: 'Apply .font-mono-tabular on every ticking clock, stopwatch, chart axis, metric tile, and table column to eliminate layout jitter.',
    antiPattern: 'Proportional sans digits shifting horizontally every second in live counters.',
  },
  {
    id: 'rule-motion-a11y',
    category: 'controls',
    title: 'Compositor Motion & Focus Discipline',
    invariant: 'transform/opacity only · zero auto-focus traps',
    guideline: 'Animate strictly via compositor transform/opacity respecting reducedMotion, preserve focus-visible rings, and avoid forced scroll jumps.',
    antiPattern: 'Animating width/height/top/left on cards or stealing user focus on background refreshes.',
  },
];

export const SYSTEM_DESIGN_GAP_PLAN: SystemDesignPlanPhase[] = [
  {
    id: 'phase-1-tokens',
    phase: 'Phase 1',
    title: 'Spatial Scale, Concentric Radius & Chrome Minimalism',
    status: 'shipped',
    summary:
      'Formalized 4px spacing tokens, concentric radius rules, clean Top Bar (workspace clutter removed), minimal Quick Settings, and semantic token cleanup.',
    deliverables: [
      'CSS tokens --nos-space-1..8 and --nos-radius-window/card/control/inner',
      'Minimal Control Center & uncluttered Top Bar chrome',
      'SystemPrimitives expanded with OsEmptyState, OsKeyValueRow, OsMetaLine, OsRuleCard',
      'Interactive Design System Rules, Spacing & Gap Plan Inspector in Settings',
    ],
  },
  {
    id: 'phase-2-primitives',
    phase: 'Phase 2',
    title: 'App-Wide Primitive Adoption & Zero Hardcoded Overlays',
    status: 'in-progress',
    summary:
      'Eliminate legacy bg-black/* and bg-white/[0.03] surface classes across core apps and standardize empty states, toolbars, and split panes.',
    deliverables: [
      'Migrate SecurityApp, ClockApp, ClockPanel, CalendarApp, CalculatorApp, SettingsApp to semantic tokens',
      'Consolidate toolbar action button heights and spacing across core utilities',
      'Replace static read-only status pills with crisp unboxed dot-separated metadata',
    ],
  },
  {
    id: 'phase-3-container-queries',
    phase: 'Phase 3',
    title: 'Window-Scoped Container Queries & Adaptive Density',
    status: 'in-progress',
    summary:
      'CSS @container nos-window queries are live on .nos-window-body and .nos-adaptive-split so snapped 1/3-width panes adapt cleanly; density scaling and chart contracts remain.',
    deliverables: [
      'Shipped: container-type: inline-size & @container nos-window (max-width: 560px)',
      'Compact vs Comfortable density user setting scaling --nos-space-* multipliers',
      'Unified chart color & axis typography contract for Recharts and D3 modules',
    ],
  },
  {
    id: 'phase-4-audit-gate',
    phase: 'Phase 4',
    title: 'Automated Design System Linting & Contrast Gate',
    status: 'in-progress',
    summary:
      'All 9 themes pass programmatic WCAG AA/AAA audits via auditAllThemeTokens(); static overlay linting completes enforcement.',
    deliverables: [
      'Shipped: auditAllThemeTokens() WCAG sweep across all 9 themes in normal & high-contrast modes',
      'Static lint guard blocking raw focus traps, browser dialogs, and hardcoded dark overlays',
    ],
  },
  {
    id: 'phase-5-native-polish',
    phase: 'Phase 5',
    title: 'Native Form-Factor Polish & Privacy Realism',
    status: 'in-progress',
    summary:
      'Unify Mobile, Tablet, and Desktop shells with optical glass depth, 44px touch targets, named split-pane handoff, and honest 5-layer network privacy guidance.',
    deliverables: [
      'Shipped: MobileShell & TabletShell 44px touch targets, optical rim highlights, and named companion swap',
      'Shipped: 5-layer Network Privacy Firewall blueprint (nftables kill-switch, Tor/WireGuard/OHTTP, CHIPS)',
      'Split remaining monolith apps (VideoPlayerApp, TextpadApp, FilesApp, SettingsApp) into @container-aware modules',
      'Wire native keyboard shortcuts, haptic/audio micro-feedback, and adaptive reduced-motion polish on Linux Wayland',
    ],
  },
];
