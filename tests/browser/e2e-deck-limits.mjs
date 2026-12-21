// Per-deck daily limits (v4.80). Edit deck → Daily limits: New cards/day and Maximum reviews/day, each Preset or This deck,
// saved and reloaded in Modern and Classic; Start with three decks at different limits shows the right new-card total
// (no overall cap); one phone-width (390) check of the section.
// Run with: node tests/browser/run.mjs deck-limits   (set LIMIT_SHOTS=<folder> to also save screenshots there)
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const SHOTS = process.env.LIMIT_SHOTS || '';

async function open(ui, viewport, mobile = false) {
  const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, theme);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.stack));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async theme => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    await db.deleteDeck('sample');
    // Three decks of 30 new cards each: A has its own 5 a day, B follows the Preset, C has its own 12.
    const cards = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `Q ${id} ${i}?`, back: `A ${id} ${i}`, tags: [], created: i + 1 }));
    await db.addDeckWithCards({ id: 'dA', name: 'Alpha', color: '#3E63DD', created: 100, newPerDay: 5 }, cards('dA', 30));
    await db.addDeckWithCards({ id: 'dB', name: 'Beta', color: '#46A758', created: 200 }, cards('dB', 30));
    await db.addDeckWithCards({ id: 'dC', name: 'Gamma', color: '#E5484D', created: 300, newPerDay: 12, reviewPerDay: 40 }, cards('dC', 30));
  }, theme);
  await p.reload(); await p.waitForSelector('.deck');
  return p;
}
const editDeck = async (p, id) => {
  await p.evaluate(async id => { const db = await import('./js/db.js'); (await import('./js/decks.js')).openDeckEditor(await db.getDeck(id), () => {}); }, id);
  await p.waitForSelector('#sheet[open] .deck-limits');
};
const getDeck = (p, id) => p.evaluate(async id => { const d = await (await import('./js/db.js')).getDeck(id); return { n: d.newPerDay ?? null, r: d.reviewPerDay ?? null }; }, id);
const save = async p => { await p.click('#sheet button[type=submit]'); await p.waitForFunction(() => !document.getElementById('sheet').open); };
const pressed = (p, key) => p.$eval(`.lim-row[data-lim=${key}] [aria-pressed=true]`, b => b.dataset.mode);
const newCount = async p => { await p.goto(APP + '#/today'); await p.waitForSelector('[data-count=new]'); return +(await p.textContent('[data-count=new]')); };

for (const [ui, label] of [['modern', 'Modern'], ['original', 'Classic']]) {
  const p = await open(ui, { width: 1280, height: 900 });
  ok(await p.evaluate(ui => document.documentElement.dataset.ui === ui, ui), `${label}: the style is applied`);

  // No overall cap: 5 + 20 (Preset) + 12 = 37 new cards, not 20
  ok(await newCount(p) === 37, `${label}: Start counts each deck's own new limit (5 + 20 + 12 = 37), got ${await p.textContent('[data-count=new]')}`);
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');

  // Beta follows the Preset
  await editDeck(p, 'dB');
  ok((await p.textContent('.deck-limits h3')).trim() === 'Daily limits', `${label}: the section is called Daily limits`);
  ok(await p.evaluate(() => { const f = document.getElementById('deckForm'), g = f.querySelector('.deck-limits'); return [...f.children].indexOf(g) <= 6 && g.getBoundingClientRect().top < innerHeight; }), `${label}: it sits near the top of Edit deck`);
  ok(await pressed(p, 'new') === 'preset' && await pressed(p, 'rev') === 'preset', `${label}: a deck with no number shows Preset`);
  ok((await p.textContent('.lim-row[data-lim=new] [data-mode=preset]')).replace(/\s+/g, ' ').trim() === 'Preset 20', `${label}: Preset shows the preset number (new 20)`);
  ok((await p.textContent('.lim-row[data-lim=rev] [data-mode=preset]')).replace(/\s+/g, ' ').trim() === 'Preset No limit', `${label}: Preset shows no limit for reviews by default`);
  ok(await p.$eval('#deckNew', e => e.hidden) && await p.$eval('#deckRev', e => e.hidden), `${label}: the number boxes appear only for This deck`);
  ok(await p.$eval('#deckRev', e => e.hidden && e.placeholder === '200') && await p.locator('.lim-rec').count() === 0, `${label}: no bare hint text: the ≈ 10× number is only the faint number inside an empty review box (200)`);
  // Buttons are the app's own chips (rounded like the rest of the app, not square)
  ok(await p.$eval('.lim-row .tchip', b => parseFloat(getComputedStyle(b).borderTopLeftRadius) >= 8), `${label}: the choices use the app's chip shape`);
  if (SHOTS && ui === 'modern') { await p.locator('.deck-limits').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/edit-deck-limits-modern-desktop.png` }); }

  await p.click('.lim-row[data-lim=new] [data-mode=own]');
  ok(await p.$eval('#deckNew', e => !e.hidden && e.value === '20'), `${label}: This deck starts from the preset number`);
  await p.fill('#deckNew', '8');
  await p.dispatchEvent('#deckNew', 'input');
  await p.click('.lim-row[data-lim=rev] [data-mode=own]');
  ok(await p.$eval('#deckRev', e => e.value === '80' && e.placeholder === '80'), `${label}: with no review Preset, This deck starts from ≈ 10× the new limit (80)`);
  await p.fill('#deckRev', '75');
  await save(p);
  const b = await getDeck(p, 'dB');
  ok(b.n === 8 && b.r === 75, `${label}: This deck saves the numbers (8 and 75): ${JSON.stringify(b)}`);
  ok(await newCount(p) === 25, `${label}: Start now counts 5 + 8 + 12 = 25, got ${await p.textContent('[data-count=new]')}`);

  // Reload: This deck is remembered, and Alpha/Gamma (own numbers) show This deck too
  await p.reload(); await p.waitForSelector('[data-count=new]');
  await editDeck(p, 'dB');
  ok(await pressed(p, 'new') === 'own' && await pressed(p, 'rev') === 'own' && await p.inputValue('#deckNew') === '8' && await p.inputValue('#deckRev') === '75', `${label}: after a reload Beta shows This deck 8 / 75`);
  await p.click('#deckCancel');
  await editDeck(p, 'dC');
  ok(await pressed(p, 'new') === 'own' && await p.inputValue('#deckNew') === '12' && await p.inputValue('#deckRev') === '40', `${label}: Gamma keeps its own 12 / 40`);
  await p.click('#deckCancel');

  // Back to Preset saves null, and the preset in Settings moves every deck on Preset
  await editDeck(p, 'dB');
  await p.click('.lim-row[data-lim=new] [data-mode=preset]'); await p.click('.lim-row[data-lim=rev] [data-mode=preset]');
  ok(await p.$eval('#deckNew', e => e.hidden), `${label}: choosing Preset hides the number box`);
  await save(p);
  const b2 = await getDeck(p, 'dB');
  ok(b2.n === null && b2.r === null, `${label}: Preset is saved as null on the deck: ${JSON.stringify(b2)}`);
  await p.evaluate(async () => (await import('./js/db.js')).setSetting('newPerDay', 30));
  await p.reload(); await p.waitForSelector('[data-count=new]');
  ok(await newCount(p) === 5 + 30 + 12, `${label}: changing the Preset to 30 moves a deck on Preset (5 + 30 + 12), got ${await p.textContent('[data-count=new]')}`);
  await editDeck(p, 'dB');
  ok((await p.textContent('.lim-row[data-lim=new] [data-mode=preset]')).replace(/\s+/g, ' ').trim() === 'Preset 30', `${label}: Preset shows the new preset number (30)`);
  await p.click('#deckCancel');

  // Settings: the old boxes are the Preset
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck'); await p.goto(APP + '#/settings'); await p.waitForSelector('#npd');
  ok(await p.inputValue('#npd') === '30' && await p.inputValue('#rpd') === '', `${label}: Settings shows the Preset (30 new, no review limit)`);
  ok(await p.evaluate(() => ['npd', 'rpd'].every(id => { const row = document.getElementById(id).closest('.set-row'); return row.textContent.includes('(preset)') && !!row.querySelector('a.help-link'); })), `${label}: Settings names both boxes as the preset, each with a help link`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no sideways scroll`);
  await p.context().close();
}

// ---------------- reviews: no limit by default, a limit shows what is left over, Review N more lifts it for today
for (const [ui, label] of [['modern', 'Modern'], ['original', 'Classic']]) {
  const p = await open(ui, { width: 1280, height: 900 });
  await p.evaluate(async () => {
    const db = await import('./js/db.js'), DAY = 86400000, now = Date.now();
    const rc = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `R ${id} ${i}?`, back: `A ${id} ${i}`, tags: [], created: 1000 + i }));
    const st = c => ({ cardId: c.id, due: now - DAY, stability: 5, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: now - 6 * DAY, elapsedDays: 6, scheduledDays: 5, learningSteps: 0 });
    for (const [id, name, own] of [['rFree', 'Free', undefined], ['rCap', 'Capped', 3]]) {
      const cs = rc(id, 10);
      await db.addDeckWithCards({ id, name, color: '#3E63DD', created: 400 + cs.length, ...(own ? { reviewPerDay: own } : {}) }, cs);
      await db.putMany('cardStates', cs.map(st));
    }
    for (const d of ['dA', 'dB', 'dC']) await db.deleteDeck(d);          // only the review decks here
  });
  await p.goto(APP + '#/today'); await p.reload(); await p.waitForSelector('[data-count=due]');
  // Free has no limit (10 due), Capped has its own 3: 13 due, 7 left over the limit
  ok(+(await p.textContent('[data-count=due]')) === 13, `${label}: no review limit by default (10), a deck's own limit of 3: 13 due`);
  ok(/7 reviews left over your limit/.test(await p.textContent('.over-limit')) && await p.locator('#moreRevBtn').textContent().then(t => t.trim() === 'Review 7 more'), `${label}: Today says 7 reviews are left over the limit, with Review 7 more`);
  if (ui === 'modern') ok(await p.locator('.mt-row:has-text("Capped") .md-over').textContent() === '+7' && await p.locator('.mt-row:has-text("Free") .md-over').count() === 0, `${label}: the Capped row shows +7 beside its due number`);
  if (SHOTS && ui === 'modern') await p.screenshot({ path: `${SHOTS}/today-over-limit-modern.png` });
  // the deck page too
  await p.goto(APP + '#/deck/rFree'); await p.waitForSelector('.deck-summary'); await p.goto(APP + '#/deck/rCap'); await p.waitForSelector('[data-more-rev]');      // (the deck page twice: still one handler)
  ok(/7 held to tomorrow/.test(await p.textContent('.held-note')) && (await p.textContent('[data-more-rev]')).trim() === 'Review 7 more', `${label}: the deck page shows the 7 and the button`);
  await p.evaluate(() => { window.__lifts = 0; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (k === 'extraReviews' && v) window.__lifts++; return put.apply(this, arguments); }; });
  await p.click('[data-more-rev]'); await p.waitForFunction(() => !document.querySelector('[data-more-rev]'));
  ok(await p.evaluate(() => window.__lifts) === 1, `${label}: one click on Review 7 more lifts once, even after the deck page was opened twice`);
  await p.evaluate(async () => { const db = await import('./js/db.js'); await db.setSetting('extraReviews', null); });
  // End of a session: answer the 3 allowed, the finish screen says what is left
  await p.goto(APP + '#/today'); await p.waitForSelector('#startBtn');
  await p.goto(APP + '#/review/rCap'); await p.waitForSelector('.flash, #flash');
  for (let i = 0; i < 3; i++) { await p.keyboard.press(' '); await p.waitForSelector('.rate'); await p.keyboard.press('3'); await p.waitForTimeout(250); }
  await p.waitForSelector('#moreRevBtn');
  ok(/7 reviews left over your limit/.test(await p.textContent('.over-limit')), `${label}: the end-of-session screen says 7 reviews are left over your limit`);
  if (SHOTS && ui === 'modern') await p.screenshot({ path: `${SHOTS}/finish-over-limit-modern.png` });
  await p.click('#moreRevBtn'); await p.waitForSelector('.flash, #flash');
  const lifted = await p.evaluate(async () => (await (await import('./js/db.js')).getSettings()).extraReviews);
  ok(lifted && lifted.byDeck.rCap?.at > 0 && lifted.day > 0, `${label}: Review 7 more stores the lift for today only: ${JSON.stringify(lifted)}`);
  ok(await p.locator('.flash, #flash').count() > 0 && /7/.test(await p.textContent('.rv-counts, .flash-deck, #flash') || ''), `${label}: the session carries on with the 7`);
  // it ends at tomorrow
  await p.evaluate(async () => { const db = await import('./js/db.js'); const e = (await db.getSettings()).extraReviews; await db.setSetting('extraReviews', { ...e, day: e.day - 86400000 }); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck'); await p.goto(APP + '#/today'); await p.waitForSelector('[data-count=due]');
  ok(+(await p.textContent('[data-count=due]')) === 10 && /7 reviews left over your limit/.test(await p.textContent('.over-limit')), `${label}: yesterday's lift is ignored: the limit is back (Free 10 due, 7 left over)`);
  await p.context().close();
}

// ---------------- the "+N" beside the due chip stays with it, even with 4-digit numbers (Modern)
{
  const p = await open('modern', { width: 1280, height: 900 });
  await p.evaluate(async () => {
    const db = await import('./js/db.js'), DAY = 86400000, now = Date.now();
    await db.deleteDeck('dA'); await db.deleteDeck('dB'); await db.deleteDeck('dC');
    const cs = Array.from({ length: 1354 }, (_, i) => ({ id: 'big' + i, deckId: 'big', front: 'Q' + i, back: 'A' + i, tags: [], created: i + 1 }));
    await db.addDeckWithCards({ id: 'big', name: 'Big', color: '#3E63DD', created: 500, reviewPerDay: 1234, newPerDay: 5 }, cs);
    await db.putMany('cardStates', cs.map(c => ({ cardId: c.id, due: now - DAY, stability: 5, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: now - 6 * DAY, elapsedDays: 6, scheduledDays: 5, learningSteps: 0 })));
  });
  await p.goto(APP + '#/today'); await p.reload(); await p.waitForSelector('.md-over');
  const m = await p.evaluate(() => {
    const row = document.querySelector('.mt-row'), over = row.querySelector('.md-over').getBoundingClientRect(), chip = row.querySelector('.md-chip.due').getBoundingClientRect();
    const next = row.querySelectorAll('.md-cell')[1].getBoundingClientRect();
    return { text: row.querySelector('.md-over').textContent, chip: row.querySelector('.md-chip.due').textContent.trim(), gap: over.left - chip.right, clear: over.right <= next.left + next.width / 2 };
  });
  ok(m.chip === '1,234' && m.text === '+120' && m.gap >= 0 && m.gap < 12 && m.clear, `+120 sits right after the 1,234 chip and stays out of the New column: ${JSON.stringify(m)}`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/today-over-limit-4digit.png` });
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
  const ph = await p.evaluate(() => { const row = document.querySelector('.mt-row'), over = row.querySelector('.md-over').getBoundingClientRect(); return { right: over.right, w: innerWidth, scroll: document.documentElement.scrollWidth }; });
  ok(ph.right <= ph.w && ph.scroll <= ph.w, `at 390 wide the +120 stays on the screen: ${JSON.stringify(ph)}`);
  await p.locator(".mt-row").first().scrollIntoViewIfNeeded();
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/today-over-limit-4digit-390.png` });
  await p.context().close();
}

// ---------------- phone, 390 wide
{
  const p = await open('modern', { width: 390, height: 800 }, true);
  await editDeck(p, 'dC');
  const m = await p.evaluate(() => {
    const g = document.querySelector('.deck-limits').getBoundingClientRect(), s = document.getElementById('sheet').getBoundingClientRect();
    const kids = [...document.querySelectorAll('.deck-limits button, .deck-limits input, .deck-limits .lim-rec')].map(e => e.getBoundingClientRect());
    return { inside: g.left >= s.left - 1 && g.right <= s.right + 1, kidsInside: kids.every(r => r.left >= s.left - 1 && r.right <= s.right + 1), tap: [...document.querySelectorAll('.deck-limits .tchip')].every(b => b.getBoundingClientRect().height >= 40),
      noScroll: document.documentElement.scrollWidth <= innerWidth && document.getElementById('sheet').scrollWidth <= document.getElementById('sheet').clientWidth + 1 };
  });
  ok(m.inside && m.kidsInside, '390px: the Daily limits section and its controls fit inside the sheet');
  ok(m.tap, '390px: the Preset / This deck buttons are at least 40px tall');
  ok(m.noScroll, '390px: no sideways scroll');
  ok(await p.$eval('#deckRev', e => e.placeholder === '120' && e.value === '40'), '390px: Gamma shows its own 40 reviews, and the faint number would be 120 (12 new)');
  if (SHOTS) { await p.locator('.deck-limits').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/edit-deck-limits-modern-phone.png` }); }
  await p.context().close();
}

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
