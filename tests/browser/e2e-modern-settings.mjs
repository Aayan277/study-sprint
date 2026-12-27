// Settings in the Modern style (PR 6): every setting still has a place and is reachable; the three Modern-only settings (Large card text,
// Shuffle cards, Show review intervals) show only in Modern, save on this device only, and do what they say; Original's Settings screen has
// none of them. Run with: node tests/browser/run.mjs modern-settings
import { chromium } from './pw.mjs';
const URL = 'http://localhost:8123/';
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
async function open(ui, size = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  await p.goto(URL); await p.waitForSelector('.today-hero, .empty');
  await p.evaluate(async ui => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', { ui, skin: 'violet', mode: 'dark', oled: false });
    await db.setSetting('newPerDay', 50);
    await db.addDeckWithCards({ id: 'd1', name: 'Biology', color: '#46A758', created: Date.now() }, Array.from({ length: 10 }, (_, i) => ({ id: 'c' + i, deckId: 'd1', front: 'Front ' + i, back: 'Back ' + i, tags: [], created: Date.now() + i })));
  }, ui);
  await p.reload(); await p.waitForSelector('.tdeck, .deck, .today-hero');
  return { ctx, p };
}
const visible = (p, id) => p.evaluate(id => { const e = document.getElementById(id); if (!e) return false; for (let d = e.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return (r.width > 0 && r.height > 0) || (e.type === 'file' || e.classList.contains('switch')) && cs.display !== 'none'; }, id);

// ---------------- Modern at desktop
{
  const { ctx, p } = await open('modern');
  await p.goto(URL + '#/settings'); await p.waitForSelector('#skins');
  ok(await p.evaluate(() => document.documentElement.dataset.ui) === 'modern', 'the page is drawn in Modern');
  const cols = await p.evaluate(() => getComputedStyle(document.querySelector('main[data-route="settings"] > .view')).gridTemplateColumns.split(' ').length);
  ok(cols === 2, 'Settings is two columns of panels on a computer');
  const ids = ['skins', 'oled', 'alignChips', 'compactDecks', 'ratingFeedback', 'smoothMotion', 'statsReadiness', 'glossaryUnderline', 'uiChips', 'npd', 'rpd', 'playCounts', 'ret', 'retHelp', 'learnOrderChips', 'singleKeys', 'glossBtn',
    'advanced', 'lsteps', 'rsteps', 'maxDays', 'fuzz', 'fsrsChips', 'ownSection', 'optOpen', 'healthOpen', 'ignoreBefore', 'timerSec', 'leech', 'schedReset', 'syncBox', 'syncEmail', 'syncPw', 'tabIn', 'tabCreate', 'authGo',
    'installRow', 'trashBtn', 'exportBtn', 'importIn', 'dangerZone', 'resetBtn', 'newBtn', 'aboutRow', 'setNav', 'helpTop',
    'largeCardText', 'shuffleCards', 'showIntervals'];
  const missing = [];
  for (const id of ids) if (!(await visible(p, id))) missing.push(id);
  ok(missing.length === 0, `every setting has a visible home in Modern (${ids.length} checked)${missing.length ? ': missing ' + missing.join(', ') : ''}`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll at 1440');

  // Large card text
  ok(await p.evaluate(() => document.documentElement.dataset.cardText) === 'normal', 'Large card text starts off');
  await p.click('label:has(#largeCardText)');
  ok(await p.evaluate(() => document.documentElement.dataset.cardText) === 'large', 'Large card text sets data-card-text');
  const saved = await p.evaluate(async () => { const s = await (await import('./js/db.js')).getSettings(); const m = await import('./js/sync-data.js'); return [s.largeCardText, s.shuffleCards, s.showIntervals, ['largeCardText', 'shuffleCards', 'showIntervals'].some(k => m.SYNCED_SETTINGS.includes(k))]; });
  ok(saved[0] === true && saved[1] === false && saved[2] === true && saved[3] === false, 'saved on this device, none of the three is a synced setting');
  await p.click('label:has(#shuffleCards)'); await p.click('label:has(#showIntervals)');
  const s2 = await p.evaluate(async () => { const s = await (await import('./js/db.js')).getSettings(); return [s.shuffleCards, s.showIntervals]; });
  ok(s2[0] === true && s2[1] === false, 'Shuffle cards and Show review intervals save');

  // A session: all cards come up once, the buttons have no times, the text is bigger
  await p.goto(URL + '#/today'); await p.waitForSelector('#startBtn');
  await p.click('#startBtn'); await p.waitForSelector('#flash, .flash');
  const seen = [];
  for (let i = 0; i < 60 && seen.filter(t => /^Front \d$/.test(t)).length < 10; i++) {                 // (Today also holds the sample deck's cards, so a session is longer than the 10 new ones)
    if (!(await p.$('.flash-front'))) break;
    await p.waitForFunction(prev => { const t = document.querySelector('.flash-front')?.textContent.trim(); return t && t !== prev; }, seen[seen.length - 1] ?? '');
    seen.push((await p.textContent('.flash-front')).trim());
    const size = await p.evaluate(() => getComputedStyle(document.querySelector('.flash-front')).zoom);
    if (i === 0) ok(+size > 1, 'Large card text makes the card text bigger in Review');
    await p.keyboard.press('Space'); await p.waitForSelector('.rate');
    if (i === 0) ok(await p.evaluate(() => !document.querySelector('.rate .mono') && !/next review/.test(document.querySelector('.rate').getAttribute('aria-label'))), 'Show review intervals off: no time under the rating buttons');
    await p.keyboard.press('3');
  }
  const mine = seen.filter(t => /^Front \d$/.test(t));
  ok(new Set(mine).size === 10, 'a shuffled session still shows all 10 cards (a card pressed Good on its learning step can come back early) ' + JSON.stringify(mine));
  await ctx.close();
}

// ---------------- Intervals back on: the times return
{
  const { ctx, p } = await open('modern');
  await p.goto(URL + '#/today'); await p.waitForSelector('#startBtn'); await p.click('#startBtn'); await p.waitForSelector('.flash-front');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate');
  ok(await p.evaluate(() => document.querySelectorAll('.rate .mono').length === 4 && /next review in/.test(document.querySelector('.rate').getAttribute('aria-label'))), 'by default the rating buttons show their times');
  await ctx.close();
}

// ---------------- Original: none of the three is on screen
{
  const { ctx, p } = await open('original');
  await p.goto(URL + '#/settings'); await p.waitForSelector('#skins');
  const hidden = await p.evaluate(() => ['largeCardTextRow', 'shuffleCardsRow', 'showIntervalsRow'].every(id => getComputedStyle(document.getElementById(id)).display === 'none'));
  ok(hidden, 'Original does not show Large card text, Shuffle cards or Show review intervals');
  await ctx.close();
}

// ---------------- Modern on a phone: one column, no sideways scroll
{
  const { ctx, p } = await open('modern', { width: 390, height: 844 });
  await p.goto(URL + '#/settings'); await p.waitForSelector('#skins');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll at 390 in Modern Settings');
  await ctx.close();
}
ok(errors.length === 0, 'no console or page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
