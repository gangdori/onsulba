// 공유용 OG 이미지(public/img/og.png, 1200×630)와 아이콘 PNG·favicon.ico 를 만든다: `node scripts/og.mjs [og|icons]`
// 서버를 임시 포트로 띄워 scripts/og.html 을 렌더링한다 (GPU 없이도 swiftshader 로 동작).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/index.js';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const only = process.argv[2]; // 'og' | 'icons' | (없으면 둘 다)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = (p) => path.join(root, 'public', p);
const app = createApp({ store: { enabled: false, load: async () => null, save() {}, heartbeat: async () => null, flush: async () => {}, close: async () => {} } });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.server.address().port}`;
fs.copyFileSync(path.join(root, 'scripts/og.html'), pub('_og.html'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  // 1) OG 이미지
  if (only !== 'icons') {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text()));
  await page.goto(`${base}/_og.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: pub('img/og.png'), type: 'png' });
  console.log('og.png done');
  }
  if (only !== 'og') {

  // 2) 아이콘 PNG (SVG 를 각 크기로 렌더링)
  const sizes = { 'img/icon-512.png': 512, 'img/icon-192.png': 192, 'img/apple-touch-icon.png': 180, 'img/favicon-32.png': 32, 'img/favicon-16.png': 16 };
  const svg = fs.readFileSync(pub('img/icon.svg'), 'utf8');
  for (const [file, size] of Object.entries(sizes)) {
    const p = await (await browser.newContext({ viewport: { width: Math.max(size, 128), height: Math.max(size, 128) }, deviceScaleFactor: 1 })).newPage(); // 너무 작은 뷰포트는 캡처가 실패한다
    await p.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg.replace(/width="512" height="512"/, `width="${size}" height="${size}"`)}</body></html>`);
    for (let attempt = 0; ; attempt++) {
      try {
        await p.screenshot({ path: pub(file), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
        break;
      } catch (err) {
        if (attempt >= 4) throw err; // 아주 작은 캡처는 가끔 실패해서 몇 번 다시 시도한다
      }
    }
  }
  // 3) favicon.ico: PNG 를 담은 ICO (32·16)
  const entries = ['img/favicon-32.png', 'img/favicon-16.png'].map((f) => ({ size: f.includes('32') ? 32 : 16, data: fs.readFileSync(pub(f)) }));
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach((e, i) => {
    const o = 6 + i * 16;
    header.writeUInt8(e.size, o); header.writeUInt8(e.size, o + 1); header.writeUInt8(0, o + 2); header.writeUInt8(0, o + 3);
    header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6); header.writeUInt32LE(e.data.length, o + 8); header.writeUInt32LE(offset, o + 12);
    offset += e.data.length;
  });
  fs.writeFileSync(pub('favicon.ico'), Buffer.concat([header, ...entries.map((e) => e.data)]));
  for (const f of ['img/favicon-32.png', 'img/favicon-16.png']) fs.rmSync(pub(f));
  console.log('icons done');
  }
} finally {
  await browser.close();
  fs.rmSync(pub('_og.html'), { force: true });
  await app.close();
}
