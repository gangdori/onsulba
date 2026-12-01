// 캐릭터 선택 썸네일 생성: 서버를 띄운 뒤 `node scripts/thumbs.mjs` (public/img/chars/*.png)
// scripts/thumb.html 을 public/ 에 잠시 복사해 렌더링한다.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
fs.copyFileSync(new URL('./thumb.html', import.meta.url), new URL('../public/_thumb.html', import.meta.url));
try {

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 120, height: 150 }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
for (const g of ['m', 'f']) for (let v = 0; v < 6; v++) {
  await page.goto(`http://localhost:3000/_thumb.html?name=${g}-${v}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  await page.locator('canvas').screenshot({ path: `public/img/chars/${g}-${v}.png`, omitBackground: true });
}
await browser.close();
console.log('thumbs done');
} finally {
  fs.rmSync(new URL('../public/_thumb.html', import.meta.url), { force: true });
}
