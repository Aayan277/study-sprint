// Loads each prototype screen in a fresh browser context and dumps the final computed styles of every visible element.
// usage: node extract.mjs <outdir> [width height]
import { chromium } from 'playwright';
import fs from 'node:fs';
const out = process.argv[2], W = +(process.argv[3] || 1440), H = +(process.argv[4] || 900);
const BASE = 'http://127.0.0.1:4173/';
const screens = ['today', 'decks', 'deck', 'editor', 'import', 'review', 'answer', 'long', 'finish', 'play', 'stats', 'settings'];
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const s of screens) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE + (s === 'today' ? '' : '#' + s));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  if (s === 'editor') await page.evaluate(() => { const f = document.querySelector('#front'), b = document.querySelector('#back'), t = document.querySelector('#tags'); if (f) { f.value = 'Which organelle produces most of a cell’s **ATP**?'; b.value = 'Mitochondria'; t.value = 'cell biology, energy'; paint(); } });
  if (s === 'import') await page.evaluate(() => example());
  await page.waitForTimeout(200);
  const data = await page.evaluate(() => {
    const P = ['color', 'background-color', 'background-image', 'border-top-width', 'border-top-style', 'border-top-color', 'border-bottom-width', 'border-bottom-color', 'border-left-width', 'border-left-color', 'border-radius', 'box-shadow', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height', 'text-transform', 'padding', 'margin', 'gap', 'row-gap', 'column-gap', 'width', 'height', 'max-width', 'min-height', 'transition', 'animation-name', 'animation-duration', 'opacity', 'backdrop-filter', 'outline', 'display', 'grid-template-columns', 'position', 'font-variation-settings', 'font-optical-sizing'];
    const desc = el => {
      let d = el.tagName.toLowerCase();
      if (el.id) d += '#' + el.id;
      if (el.classList.length) d += '.' + [...el.classList].join('.');
      const r = el.getAttribute('role'); if (r) d += `[role=${r}]`;
      return d;
    };
    const path = el => { const a = []; for (let e = el; e && e !== document.body && a.length < 4; e = e.parentElement) a.unshift(desc(e)); return a.join(' > '); };
    const rows = [];
    for (const el of document.querySelectorAll('body, body *')) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (el !== document.body && (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none')) continue;
      const o = {}; for (const p of P) o[p] = cs.getPropertyValue(p);
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
      rows.push({ path: path(el), tag: el.tagName.toLowerCase(), text: own.slice(0, 80), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], css: o });
    }
    const text = document.body.innerText;
    const dialog = document.querySelector('dialog[open]') ? document.querySelector('dialog[open]').innerText : '';
    return { url: location.href, scrollH: document.documentElement.scrollHeight, rows, text, dialog };
  });
  fs.writeFileSync(`${out}/${s}.json`, JSON.stringify(data));
  console.log(s, data.rows.length, 'elements', data.url);
  await ctx.close();
}
await browser.close();
