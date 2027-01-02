import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildChartTokens } from '../src/lib/chartTokens.ts';
import type { ThemeId } from '../src/types/os.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const ALL_THEMES: ThemeId[] = [
  'liquid',
  'atelier',
  'parchment',
  'aurora',
  'graphite',
  'midnight',
  'ocean',
  'sunset',
  'paper',
];

test('buildChartTokens returns complete 6-series harmonious contract for all 9 themes', () => {
  for (const theme of ALL_THEMES) {
    const tokens = buildChartTokens({ theme });
    assert.equal(tokens.theme, theme);
    assert.equal(tokens.series.length, 6, `${theme} must expose 6 series colors`);
    assert.equal(tokens.seriesLabels.length, 6);
    for (const color of tokens.series) {
      assert.match(color, /^#[0-9a-fA-F]{6}$/, `${theme} series color must be hex: ${color}`);
    }
    assert.ok(tokens.gridStroke.length > 0);
    assert.ok(tokens.gridDasharray.length > 0);
    assert.ok(tokens.axisTextColor.length > 0);
    assert.ok(tokens.axisFontSizePx >= 10);
    assert.ok(tokens.tooltipBg.length > 0);
    assert.ok(tokens.tooltipBorder.length > 0);
    assert.ok(tokens.tooltipText.length > 0);
    assert.ok(tokens.tooltipMuted.length > 0);
    assert.ok(tokens.areaTopOpacity > tokens.areaBottomOpacity);
  }
});

test('OsIcon defines uniform 1.75px stroke weight and snapped optical sizes', () => {
  const src = read('src/components/ui/OsIcon.tsx');
  assert.match(src, /NOS_ICON_STROKE_WIDTH\s*=\s*1\.75/);
  assert.match(src, /sm:\s*14/);
  assert.match(src, /md:\s*18/);
  assert.match(src, /lg:\s*22/);
  assert.match(src, /strokeLinecap="round"/);
  assert.match(src, /strokeLinejoin="round"/);
});

test('TopBar and MobileOverflowSheet enforce minimal mobile essentials + overflow drawer', () => {
  const topBar = read('src/components/shell/TopBar.tsx');
  const sheet = read('src/components/shell/MobileOverflowSheet.tsx');
  assert.match(topBar, /MobileOverflowSheet/);
  assert.match(topBar, /MoreHorizontal/);
  assert.match(sheet, /rounded-t-3xl/);
  assert.match(sheet, /density/);
  assert.match(sheet, /Escape/);
});

test('Dock enforces 4 pinned apps + Grid launcher + More overflow bottom sheet on mobile', () => {
  const dock = read('src/components/shell/Dock.tsx');
  assert.match(dock, /dockApps\.slice\(0,\s*4\)/);
  assert.match(dock, /dockApps\.slice\(4\)/);
  assert.match(dock, /__more__/);
  assert.match(dock, /Escape/);
});

test('Adaptive density, optical typography polish, and mobile 44px touch floor exist in index.css', () => {
  const css = read('src/styles/index.css');
  assert.match(css, /\[data-density="compact"\]/);
  assert.match(css, /\[data-density="default"\]/);
  assert.match(css, /\[data-density="comfortable"\]/);
  assert.match(css, /--nos-row-h/);
  assert.match(css, /text-wrap:\s*balance/);
  assert.match(css, /html\.dark\s+body[\s\S]*letter-spacing:\s*0\.01em/);
  assert.match(css, /@media\s*\(max-width:\s*767px\)[\s\S]*--nos-control-h:\s*44px/);
});

test('DesktopShell syncs data-density and ThreatTelemetryChart consumes buildChartTokens', () => {
  const shell = read('src/components/DesktopShell.tsx');
  assert.match(shell, /setAttribute\('data-density',\s*settings\.density\s*\|\|\s*'default'\)/);

  const chart = read('src/components/security/ThreatTelemetryChart.tsx');
  assert.match(chart, /buildChartTokens/);
  assert.match(chart, /chartTokens\.gridStroke/);
  assert.match(chart, /chartTokens\.tooltipBg/);
  assert.match(chart, /chartTokens\.areaTopOpacity/);

  const designSection = read('src/components/settings/DesignSystemSection.tsx');
  assert.match(designSection, /buildChartTokens/);
  assert.match(designSection, /updateSettings\(\{\s*density:\s*next\s*\}\)/);
});

test('Core shell surfaces avoid hardcoded hover:bg-white/10 and bg-white/[0.03] overlays', () => {
  const files = [
    'src/components/shell/TopBar.tsx',
    'src/components/shell/Dock.tsx',
    'src/components/shell/DesktopGrid.tsx',
    'src/components/shell/MobileOverflowSheet.tsx',
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.doesNotMatch(src, /hover:bg-white\/10/, `${rel} must use semantic --nos-fill-hover`);
    assert.doesNotMatch(src, /bg-white\/\[0\.03\]/, `${rel} must avoid raw bg-white/[0.03]`);
  }
});
