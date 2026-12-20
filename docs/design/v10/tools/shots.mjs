// 390x844 captures of the prototype (viewport + full page) into the given folder, plus key layout values at that width.
import { chromium } from 'playwright';
const out = process.argv[2];
const browser = await chromium.launch();
for (const s of ['today', 'decks', 'review', 'answer', 'stats', 'settings']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4173/' + (s === 'today' ? '' : '#' + s));
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${s}.png` });
  await page.screenshot({ path: `${out}/${s}-full.png`, fullPage: true });
  const info = await page.evaluate(() => {
    const q = s => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return `${s}: ${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.x)},${Math.round(r.y)} pos=${cs.position} grid=${cs.gridTemplateColumns.split(' ').length}col ovx=${cs.overflowX} fs=${cs.fontSize}`; };
    return [document.documentElement.scrollWidth, document.documentElement.scrollHeight, ...['nav', 'aside', 'article', 'article > header', 'h1', '.grid', '.panel.hero', '#rows .row:not(.head)', '.library', '.deckline.row', '.reviewNav', '.reader', '.reading', '.controls', '.flip', '.grade', '.tiles', '.analytics', '.columns', 'label.option'].map(q).filter(Boolean)];
  });
  console.log(s, JSON.stringify(info));
  await ctx.close();
}
await browser.close();
