// Renders public/og.png (1200 by 630) from the site's own mark, type and colors.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const font = readFileSync(at('../src/fonts/schibsted-grotesk-latin-wght-normal.woff2')).toString('base64');
const mark = readFileSync(at('../public/favicon.svg'), 'utf8');
const squares = Array.from({ length: 60 * 50 }, (_, i) => {
  const color = i < 60 ? '#10332c' : i < 1530 ? '#b9dccf' : '#d9cdee';
  return `<rect x="${(i % 60) * 9}" y="${Math.floor(i / 60) * 9}" width="7.5" height="7.5" fill="${color}"/>`;
}).join('');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
  @font-face { font-family: S; src: url(data:font/woff2;base64,${font}); font-weight: 400 900 }
  body { margin: 0; height: 630px; box-sizing: border-box; padding: 72px; background: #edf2ec; color: #10332c; font-family: S; display: flex; gap: 40px; align-items: center }
  div { flex: 1 } div > svg { width: 72px }
  h1 { font-size: 76px; line-height: 1.02; letter-spacing: -.03em; font-weight: 800; margin: 28px 0 20px }
  p { font-size: 30px; margin: 0 }
</style><div>${mark}<h1>Claim one of 3,000 places</h1><p>P$T on Sepolia</p></div>
<svg width="540" height="450" viewBox="0 0 540 450">${squares}</svg>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: at('../public/og.png') });
await browser.close();
