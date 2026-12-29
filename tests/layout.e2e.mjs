/* global console, process, document, getComputedStyle */
/**
 * Automated browser layout invariant check for nOS 2.2.
 * Run against a live local server (e.g. http://127.0.0.1:3000) when Playwright is installed:
 *   node tests/layout.e2e.mjs
 */
import assert from 'node:assert/strict';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('SKIP: playwright is not installed in this environment. Install it to run live viewport assertions.');
  process.exit(0);
}

const BASE_URL = process.env.NOS_TEST_URL || 'http://127.0.0.1:3000';
const VIEWPORTS = [
  { name: 'short-landscape-1280x540', width: 1280, height: 540 },
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'mobile-390x844', width: 390, height: 844 },
];

const browser = await chromium.launch({ headless: true });
try {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    const scrollCheck = await page.evaluate(() => ({
      htmlTop: document.documentElement.scrollTop,
      bodyTop: document.body.scrollTop,
      overflowHtml: getComputedStyle(document.documentElement).overflow,
    }));
    assert.equal(scrollCheck.htmlTop, 0, `${vp.name}: html scrolled`);
    assert.equal(scrollCheck.bodyTop, 0, `${vp.name}: body scrolled`);
    assert.equal(scrollCheck.overflowHtml, 'clip', `${vp.name}: root should use overflow: clip`);

    // If workspace is rendered (authenticated session), verify chrome & icon bounds
    const hasWorkspace = (await page.locator('#nos-workspace').count()) > 0;
    if (hasWorkspace) {
      const headerBox = await page.locator('header.nos-topbar').boundingBox();
      const wsBox = await page.locator('#nos-workspace').boundingBox();
      const dockBox = await page.locator('.nos-dock-wrap').boundingBox();
      assert.ok(headerBox && wsBox && dockBox, `${vp.name}: missing shell layers`);
      assert.ok(wsBox.y >= headerBox.y + headerBox.height - 1, `${vp.name}: workspace overlaps top bar`);
      assert.ok(wsBox.y + wsBox.height <= dockBox.y + 1, `${vp.name}: workspace overlaps dock`);

      const wsScroll = await page.locator('#nos-workspace').evaluate((el) => ({
        top: el.scrollTop,
        left: el.scrollLeft,
      }));
      assert.equal(wsScroll.top, 0, `${vp.name}: workspace scrollTop drifted`);
      assert.equal(wsScroll.left, 0, `${vp.name}: workspace scrollLeft drifted`);
    }

    await context.close();
    console.log(`PASS: ${vp.name}`);
  }
} finally {
  await browser.close();
}
