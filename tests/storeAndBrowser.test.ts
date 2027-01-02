import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STORE_APPLETS,
  STORE_CAPABILITY_TAGS,
  STORE_CATEGORIES,
  buildAppletSearchIndex,
  getStoreCapabilityCounts,
  getStoreCategoryCounts,
  searchAndFilterApplets,
} from '../src/lib/storeCatalog';
import {
  addBookmarkUnique,
  appendBrowserHistory,
  createBrowserTab,
  formatBookmarksMarkdown,
  formatBrowserHost,
  mayBlockIframeEmbedding,
  navigateTabState,
  resolveBrowserInput,
} from '../src/lib/browserUtils';
import { nativeKernel } from '../src/services/kernel';
import {
  SEEDED_PWA_CATALOG,
  buildWrappedPackageFromCatalogEntry,
  mergePwaCatalog,
  pwaCatalogSearchFilter,
  resolvePwaManifestUrl,
  resolvePwaStartUrl,
  sanitizePwaCatalogDocument,
  sanitizePwaCatalogEntry,
} from '../src/services/pwaCatalog';

test('store catalog covers Productivity, Utilities, Games, and Developer with valid HTML5 manifests', () => {
  const counts = getStoreCategoryCounts(STORE_APPLETS);
  assert.equal(counts.All, STORE_APPLETS.length);
  for (const cat of STORE_CATEGORIES) {
    assert.ok(counts[cat] >= 1, `Expected at least 1 applet in category ${cat}`);
  }
  const capCounts = getStoreCapabilityCounts(STORE_APPLETS);
  for (const cap of STORE_CAPABILITY_TAGS) {
    assert.ok((capCounts[cap] ?? 0) >= 1, `Expected at least 1 applet declaring capability ${cap}`);
  }
  const slugs = new Set<string>();
  for (const applet of STORE_APPLETS) {
    assert.ok(!slugs.has(applet.slug), `Duplicate slug: ${applet.slug}`);
    assert.ok(applet.capabilities.length >= 1, `${applet.slug} must declare capabilities`);
    slugs.add(applet.slug);
    assert.ok(
      applet.htmlContent.toLowerCase().includes('<!doctype html>'),
      `${applet.slug} must include <!doctype html>`
    );
  }
});

test('store search index supports tag, prefix, multi-term, capability, and category-scoped queries with relevance ranking', () => {
  const index = buildAppletSearchIndex(STORE_APPLETS);

  const games = searchAndFilterApplets(index, { category: 'Games', query: '' });
  assert.ok(games.length >= 3);
  assert.ok(games.every((a) => a.category === 'Games'));

  const notifyAndStorage = searchAndFilterApplets(index, {
    category: 'All',
    query: '',
    capabilities: ['notify', 'storage'],
  });
  assert.ok(notifyAndStorage.length >= 2);
  assert.ok(
    notifyAndStorage.every((a) => a.capabilities.includes('notify') && a.capabilities.includes('storage'))
  );

  const notifyAudioPomodoro = searchAndFilterApplets(index, {
    category: 'Productivity',
    query: 'focus',
    capabilities: ['notify', 'audio'],
  });
  assert.equal(notifyAudioPomodoro.length, 1);
  assert.equal(notifyAudioPomodoro[0]?.slug, 'focus-timer');

  const byTag = searchAndFilterApplets(index, { category: 'All', query: '2048' });
  assert.equal(byTag[0]?.slug, 'grid-2048');

  const pomodoro = searchAndFilterApplets(index, { category: 'Productivity', query: 'pomod' });
  assert.equal(pomodoro[0]?.slug, 'focus-timer');

  const base64 = searchAndFilterApplets(index, { category: 'Utilities', query: 'base64' });
  assert.equal(base64[0]?.slug, 'base64-toolkit');

  const wcag = searchAndFilterApplets(index, { category: 'Developer', query: 'wcag' });
  assert.ok(wcag.some((a) => a.slug === 'contrast-studio'));

  const scopedMiss = searchAndFilterApplets(index, { category: 'Games', query: 'base64' });
  assert.equal(scopedMiss.length, 0);

  const globalMiss = searchAndFilterApplets(index, { category: 'All', query: 'zzzznonexistent' });
  assert.equal(globalMiss.length, 0);
});

test('resolveBrowserInput handles internal pages, domains, URLs, search fallback, and blocks unsafe schemes', () => {
  assert.deepEqual(resolveBrowserInput(''), {
    kind: 'internal',
    url: 'nos://start',
    title: 'Start Page',
  });
  assert.deepEqual(resolveBrowserInput('nos://bookmarks'), {
    kind: 'internal',
    url: 'nos://bookmarks',
    title: 'Bookmarks',
  });
  assert.deepEqual(resolveBrowserInput('nos://history'), {
    kind: 'internal',
    url: 'nos://history',
    title: 'History',
  });

  const domain = resolveBrowserInput('example.com/docs');
  assert.equal(domain.kind, 'external');
  if (domain.kind === 'external') {
    assert.equal(domain.url, 'https://example.com/docs');
    assert.equal(domain.isSearch, false);
  }

  const search = resolveBrowserInput('lightweight operating systems');
  assert.equal(search.kind, 'external');
  if (search.kind === 'external') {
    assert.ok(search.url.startsWith('https://duckduckgo.com/?q='));
    assert.equal(search.isSearch, true);
  }

  for (const unsafe of ['javascript:alert(1)', 'data:text/html,hi', 'vbscript:msgbox(1)', 'file:///etc/passwd']) {
    assert.equal(resolveBrowserInput(unsafe).kind, 'blocked', `Expected ${unsafe} to be blocked`);
  }
});

test('browser tab history navigation, bookmarks deduplication, markdown export, and iframe hint work correctly', () => {
  let tab = createBrowserTab('nos://start', 'Start Page', 'tab-test');
  tab = navigateTabState(tab, 'https://example.com/a', 'A');
  tab = navigateTabState(tab, 'https://example.com/b', 'B');
  assert.equal(tab.historyIndex, 2);
  assert.equal(tab.history.length, 3);

  // Navigate back one step then push a new page; forward stack must be trimmed
  const backTab = { ...tab, historyIndex: 1, url: tab.history[1] };
  const branched = navigateTabState(backTab, 'https://example.com/c', 'C');
  assert.deepEqual(branched.history, ['nos://start', 'https://example.com/a', 'https://example.com/c']);

  // History capped at 40 entries
  let longTab = createBrowserTab('nos://start', 'Start Page', 'tab-cap');
  for (let i = 0; i < 45; i++) {
    longTab = navigateTabState(longTab, `https://example.com/${i}`, `P${i}`);
  }
  assert.equal(longTab.history.length, 40);
  assert.equal(longTab.historyIndex, 39);

  // Bookmarks deduplicate and ignore nos:// internal URLs
  let bms = addBookmarkUnique([], { title: 'Internal', url: 'nos://bookmarks' });
  assert.equal(bms.length, 0);
  bms = addBookmarkUnique(bms, { title: 'Example', url: 'https://example.com' });
  bms = addBookmarkUnique(bms, { title: 'Duplicate', url: 'https://example.com' });
  assert.equal(bms.length, 1);

  const md = formatBookmarksMarkdown(bms);
  assert.ok(md.includes('# nOS Browser Bookmarks'));
  assert.ok(md.includes('- [Example](https://example.com)'));

  const hist = appendBrowserHistory([], { title: 'Example', url: 'https://example.com' });
  assert.equal(hist.length, 1);
  assert.equal(appendBrowserHistory(hist, { title: 'Start', url: 'nos://start' }).length, 1);

  assert.equal(formatBrowserHost('https://www.example.org/path'), 'example.org');
  assert.equal(mayBlockIframeEmbedding('https://github.com/openai'), true);
  assert.equal(mayBlockIframeEmbedding('https://en.wikipedia.org/wiki/OS'), false);
});

test('nativeKernel power profiles, idle hibernation, and bottleneck diagnostics operate on live PCB state', () => {
  const prevProfile = nativeKernel.getPowerProfile();
  try {
    nativeKernel.setPowerProfile('eco');
    assert.deepEqual(nativeKernel.getTickConfig(), { tickIntervalMs: 5000, quantumMs: 8 });

    nativeKernel.setPowerProfile('performance');
    assert.deepEqual(nativeKernel.getTickConfig(), { tickIntervalMs: 1000, quantumMs: 24 });

    nativeKernel.setPowerProfile('balanced');
    assert.deepEqual(nativeKernel.getTickConfig(), { tickIntervalMs: 2000, quantumMs: 16 });

    const spawned = nativeKernel.spawnProcess({
      name: 'idle-test-app',
      appId: 'idle-test',
      kind: 'app',
      pages: 160,
    });
    nativeKernel.syncWindowProcesses([
      { id: 'win-idle-test', appId: 'idle-test', title: 'Idle Test', minimized: true },
    ]);
    // Also mark our spawned process sleeping via a minimized window id
    nativeKernel.syncWindowProcesses([
      { id: 'win-idle-test', appId: 'idle-test', title: 'Idle Test', minimized: true },
    ]);

    const res = nativeKernel.hibernateIdleProcesses();
    assert.ok(res.hibernatedCount >= 1);
    assert.ok(res.reclaimedPages > 0);

    const summary = nativeKernel.getEfficiencySummary();
    assert.equal(summary.profile, 'balanced');
    assert.ok(summary.reclaimedPagesTotal >= res.reclaimedPages);
    assert.ok(summary.bottlenecks.length >= 3);
    for (const item of summary.bottlenecks) {
      assert.ok(['ok', 'warn', 'high'].includes(item.severity));
      assert.ok(item.detail.length > 0);
      assert.ok(item.recommendation.length > 0);
    }

    // Clean up test processes
    nativeKernel.sendSignal(spawned.pid, 'SIGKILL');
    nativeKernel.syncWindowProcesses([]);
  } finally {
    nativeKernel.setPowerProfile(prevProfile);
  }
});

test('PWA catalog seeds BrickFlow as a featured Games entry with valid capabilities', () => {
  const brickflow = SEEDED_PWA_CATALOG.find((e) => e.id === 'pwa-brickflow');
  assert.ok(brickflow, 'seeded BrickFlow entry must exist');
  assert.equal(brickflow.category, 'Games');
  assert.equal(brickflow.featured, true);
  assert.equal(brickflow.embed, 'allow');
  assert.ok(brickflow.url.startsWith('https://hypertechlimited.github.io/brickflow'));
  assert.ok(brickflow.capabilities.length >= 1);
  assert.equal(resolvePwaStartUrl(brickflow), 'https://hypertechlimited.github.io/brickflow/');
  assert.equal(
    resolvePwaManifestUrl(brickflow),
    'https://hypertechlimited.github.io/manifest.webmanifest'
  );
});

test('PWA catalog sanitizers reject unsafe schemes and unknown capabilities', () => {
  assert.equal(sanitizePwaCatalogEntry(null), null);
  assert.equal(sanitizePwaCatalogEntry({ name: 'X', url: 'javascript:alert(1)' }), null);
  assert.equal(sanitizePwaCatalogEntry({ name: 'X', url: 'http://evil.example.com/' }), null);
  assert.equal(sanitizePwaCatalogEntry({ url: 'https://example.com/' }), null);

  const entry = sanitizePwaCatalogEntry({
    name: 'Demo PWA',
    url: 'https://demo.example.com/app',
    capabilities: ['storage', 'bogus-cap', 'audio'],
    accent: 'not-a-color',
    embed: 'allow',
  });
  assert.ok(entry);
  assert.equal(entry.id, 'pwa-demo-pwa');
  assert.deepEqual(entry.capabilities, ['storage', 'audio']);
  assert.equal(entry.accent, '#3b82f6');
  assert.equal(entry.embed, 'allow');
});

test('PWA catalog document validation requires the v1 schema', () => {
  assert.equal(sanitizePwaCatalogDocument({ schema: 'other/v9', entries: [] }), null);
  assert.equal(sanitizePwaCatalogDocument({ schema: 'nos-pwa-catalog/v1' }), null);
  const doc = sanitizePwaCatalogDocument({
    schema: 'nos-pwa-catalog/v1',
    name: 'Test Catalog',
    entries: [
      { name: 'Good', url: 'https://good.example.com/' },
      { name: 'Bad', url: 'data:text/html;base64,x' },
    ],
  });
  assert.ok(doc);
  assert.equal(doc.entries.length, 1);
  assert.equal(doc.entries[0].name, 'Good');
});

test('PWA catalog merge keeps seeds, lets remote win on conflict, and sorts featured first', () => {
  const remote = sanitizePwaCatalogEntry({
    id: 'pwa-brickflow',
    name: 'Prism Break Remote',
    url: 'https://remote.example.com/brickflow/',
    capabilities: ['storage'],
  });
  assert.ok(remote);
  const merged = mergePwaCatalog([remote]);
  assert.equal(merged.length, SEEDED_PWA_CATALOG.length);
  assert.equal(merged[0].id, 'pwa-brickflow');
  assert.equal(merged[0].name, 'Prism Break Remote');

  const searched = pwaCatalogSearchFilter(merged, 'prism');
  assert.equal(searched.length, 1);
  assert.equal(pwaCatalogSearchFilter(merged, 'prism', 'Games').length, 0);
  assert.equal(pwaCatalogSearchFilter(merged, '', 'Utilities').length, 1);
});

test('PWA catalog entry converts to a url-mode WrappedPwaPackage for WebAppHost', () => {
  const entry = SEEDED_PWA_CATALOG[0];
  const pkg = buildWrappedPackageFromCatalogEntry(entry);
  assert.equal(pkg.id, 'pwa-brickflow');
  assert.equal(pkg.mode, 'url');
  assert.equal(pkg.url, 'https://hypertechlimited.github.io/brickflow/');
  assert.deepEqual(pkg.capabilities, entry.capabilities);
});
