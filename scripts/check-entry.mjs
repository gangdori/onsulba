// 실행: Playwright가 설치된 환경에서 CHROMIUM_PATH=/usr/bin/chromium node scripts/check-entry.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createApp } from '../server/index.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--disable-webgl'] });
const app = createApp({ store: { enabled: false, load: async () => null, save() {}, close: async () => {} } });
try {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  for (const mode of ['random', 'custom', 'empty']) {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (mode === 'custom') {
      await page.addInitScript(() => {
        for (const key of ['sessionStorage', 'localStorage']) {
          Object.defineProperty(window, key, { get() { throw new DOMException('Access denied', 'SecurityError'); } });
        }
      });
    }
    if (mode === 'empty') {
      await page.addInitScript(() => localStorage.setItem('onsulba.profile', 'null'));
      await page.route('**/js/scene.js', route => route.abort());
    }
    await page.goto(`http://127.0.0.1:${app.server.address().port}/?debug`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__onsulba?.net.connected);
    const nick = page.locator('#nick');
    const first = await nick.inputValue();
    assert.ok(first);
    assert.equal(await page.locator('#reroll').isVisible(), true);
    await page.tap('#reroll');
    assert.notEqual(await nick.inputValue(), first);
    await page.tap(mode === 'custom' ? '[data-gender=f]' : '[data-gender=m]');
    if (mode === 'custom') await nick.fill('  별 하나  ');
    if (mode === 'empty') await nick.clear();
    const expected = (await nick.inputValue()).trim();
    if (mode === 'random') {
      for (const [width, height] of [[320,568], [360,640], [568,320], [844,390], [1280,720], [375,812]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(h => document.querySelector('#app').clientHeight === h, height);
        const rect = await page.locator('#enterBtn').boundingBox();
        assert.ok(rect.y >= 0 && rect.y + rect.height <= height, `입장 버튼이 잘림: ${width}×${height}`);
      }
    }
    await page.tap('#enterBtn');
    await page.waitForSelector('body[data-phase="seated"]');
    const actual = await page.evaluate(() => window.__onsulba.state.profile.name);
    assert.ok(actual);
    if (expected) assert.equal(actual, expected);
    await page.locator('.menu-row').first().tap();
    await page.waitForFunction(() => window.__onsulba.state.wallet.stayUntil > 0);
    await page.tap('#leaveBtn');
    await page.waitForSelector('body[data-phase="street"]');
    assert.deepEqual(errors, []);
    console.log('입장·착석·주문·퇴장 통과', mode);
    await page.close();
  }
} finally {
  await browser.close();
  await app.close();
}
