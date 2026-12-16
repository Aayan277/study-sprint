// Modern style, Play and Stats (PR 5): the setup is the format cards plus one "Round settings" panel with every field open, each format
// completes a round, results and Quit work, and Stats keeps its deck filter and Edit mode. Run: node tests/browser/run.mjs modern-playstats
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => { try { localStorage.setItem('study-sprint-theme', JSON.stringify({ ui: 'modern', skin: 'violet', mode: 'dark', oled: false })); } catch { /* fine */ } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Could not save answer|Failed to load resource/.test(m.text())) errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const click = sel => page.$eval(sel, el => el.click());

await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
await page.evaluate(async () => { const db = await import('./js/db.js'); await db.setSetting('theme', { ui: 'modern', skin: 'violet', mode: 'dark', oled: false }); });
await page.reload(); await page.waitForSelector('.deck');
ok(await page.evaluate(() => document.documentElement.dataset.ui === 'modern'), 'Modern is on');
await page.goto('http://localhost:8123/#/play'); await page.waitForSelector('#startBtn');
ok(await page.locator('.modes .mode').count() === 3, 'three format cards');
ok(await page.locator('.modes .mode .mode-ico svg').count() === 3, 'each format card has an icon');
ok(await page.locator('.pl-panel h2').textContent() === 'Round settings', 'one Round settings panel');
ok(await page.isVisible('.pl-panel #pDeck') && await page.isVisible('.pl-panel input[name=diff][value=hard] + span') && await page.isVisible('.pl-panel #pace'), 'deck, difficulty and time fields are open without a fold click');
ok(!(await page.isVisible('#customBtn')), 'the Customise fold button is hidden (nothing is folded)');
ok(!(await page.isVisible('.fs-help .help-link')) && (await page.getAttribute('.fs-help .help-link', 'href')) === '#/help/play-scoring', 'V10 has no "?" on Play: it is hidden in Modern (the Help answer stays)');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');

// every format completes a round: start, answer, Quit, results
for (const fmt of ['classic', 'survival', 'lightning']) {
  if (await page.isVisible('#playMoreBtn')) { await page.click('#playMoreBtn'); await page.click('#menuBtn'); }       // (back to the setup from the last results)
  await page.waitForSelector('#startBtn');
  await click(`input[name=fmt][value=${fmt}]`);
  await page.click('#startBtn'); await page.waitForSelector('#pCard');
  await page.waitForFunction(() => document.querySelector('#pPrompt')?.textContent);
  if (await page.isVisible('#pInput')) { await page.fill('#pInput', 'x'); await page.keyboard.press('Enter'); } else await page.keyboard.press('1');
  await page.waitForSelector('.fb');
  await page.click('#quitBtn'); await page.waitForSelector('#endYes'); await page.click('#endYes');
  await page.waitForSelector('.res-head');
  ok(await page.isVisible('.stats4') && await page.isVisible('#againBtn'), fmt + ': a round ends in the results with the numbers and Play again');
}

await page.goto('http://localhost:8123/#/stats'); await page.waitForSelector('.pgrid');
ok(await page.isVisible('#editBtn') && await page.isVisible('.stats-scope .pick-btn, #sDeck'), 'Stats keeps the deck filter and Edit');
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.card.section h2, .pgrid h2'), '::before').maskImage !== 'none' || getComputedStyle(document.querySelector('.card.section h2, .pgrid h2'), '::before').webkitMaskImage !== 'none'), 'panel headings carry their icon');
await page.click('#editBtn'); await page.waitForSelector('#edBar');
ok(true, 'Edit mode opens');
// Lightning layout (#117 follow-up): no empty area beside Flash (Start round shares its row), a clear edge on selected cards and chips
for (const [w, h] of [[1440, 900], [1280, 720]]) for (const mode of ['dark', 'light']) {
  const c = await browser.newContext({ viewport: { width: w, height: h } });
  await c.addInitScript(m => { try { localStorage.setItem('study-sprint-theme', JSON.stringify({ ui: 'modern', skin: 'violet', mode: m, oled: false })); } catch { /* fine */ } }, mode);
  const q = await c.newPage(); const tag = `${w}x${h} ${mode}`;
  await q.goto('http://localhost:8123/#/decks'); await q.waitForSelector('.deck');
  await q.evaluate(async m => { const db = await import('./js/db.js'); await db.setSetting('theme', { ui: 'modern', skin: 'violet', mode: m, oled: false }); }, mode);
  await q.reload(); await q.waitForSelector('.deck');
  await q.goto('http://localhost:8123/#/play'); await q.waitForSelector('.pl-panel');
  await q.evaluate(async () => { const db = await import('./js/db.js'); await db.setSetting('playPrefs', { fmt: 'lightning' }); });
  await q.reload(); await q.waitForSelector('input[name=fmt][value=lightning]:checked');
  const r = await q.evaluate(() => { const b = s => { const el = document.querySelector(s); if (!el) throw new Error('missing ' + s); const e = el.getBoundingClientRect(); return { x: e.x, y: e.y, r: e.right, b: e.bottom, w: e.width, h: e.height }; };
    return { flash: b('fieldset:has(input[name=flash])'), start: b('.start-row'), panel: b('.pl-panel'), btn: b('#startBtn'), deck: b('.pl-panel fieldset'), btnPos: b('#startBtn') }; });
  ok(Math.abs(r.start.y - r.flash.y) < 30 && r.start.x >= r.flash.r - 2, `${tag}: Lightning: Start round sits beside Flash, not under an empty area (flash ${Math.round(r.flash.r)}px, start from ${Math.round(r.start.x)}px)`);
  ok(r.panel.b - r.flash.b < 40 && r.btn.b <= h, `${tag}: Lightning: the panel ends right under that row (${Math.round(r.panel.b - r.flash.b)}px) and Start round is on screen`);
  const sel = await q.evaluate(() => { const cs = e => getComputedStyle(e); const card = cs(document.querySelector('.modes .mode:has(input:checked)')), chip = cs(document.querySelector('.pl-panel .chip input:checked + span')), panel = cs(document.querySelector('.pl-panel'));
    return { cardRing: card.boxShadow, cardEdge: card.borderColor, chipRing: chip.boxShadow, chipBorder: chip.borderColor, chipW: chip.fontWeight, panelBg: panel.backgroundColor }; });
  ok(/inset/.test(sel.cardRing) && /2px/.test(sel.cardRing) && sel.cardEdge !== 'rgba(0, 0, 0, 0)', `${tag}: the selected mode card has a two-pixel ring and an edge`);
  ok(/1px/.test(sel.chipRing) && +sel.chipW >= 600, `${tag}: the selected chip has a ring and a heavier label`);
  // Classic and Survival keep their own layout (Questions / time fields)
  await q.evaluate(() => document.querySelector('input[name=fmt][value=classic]').click());
  ok(await q.isVisible('#pace') && await q.isVisible('input[name=len]+span') && (await q.evaluate(() => { const s = document.querySelector('.start-row').getBoundingClientRect(), f = document.querySelector('#pace').getBoundingClientRect(); return s.y > f.y; })), `${tag}: Classic keeps its Questions and time fields, with Start round on its own row`);
  await c.close();
}
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();

