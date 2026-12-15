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
ok(await page.isVisible('.fs-help .help-link'), 'the scoring help link is still visible');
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
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
