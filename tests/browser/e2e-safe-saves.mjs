// Work is not lost on one device: a save that fails says so, a half-typed card survives the app being closed, a deck with subdecks is
// deleted whole or not at all, a submitted practice test's answers are all counted, and Undo in Review takes back Suspend and Bury.
import { chromium, sheetSettled } from './pw.mjs';
const URL0 = 'http://localhost:8123/';
const ok = (cond, msg) => { console.log((cond ? 'PASS' : 'FAIL') + ' ' + msg); if (!cond) process.exitCode = 1; };
const b = await chromium.launch();
const errs = [];
async function open(width = 390) {
  const ctx = await b.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  // A full device: with window.__full on, every save fails the way the browser does it (the request works, the save after it does not).
  await ctx.addInitScript(() => {
    for (const m of ['put', 'add']) {
      const real = IDBObjectStore.prototype[m];
      IDBObjectStore.prototype[m] = function (...a) {
        const r = real.apply(this, a), t = this.transaction;
        if (window.__full && t.db.name === 'study-sprint' && !t.__full) {
          t.__full = true;
          Object.defineProperty(t, 'error', { get: () => (t.__err ||= new DOMException('The quota has been exceeded.', 'QuotaExceededError')) });
          r.addEventListener('success', () => { try { t.abort(); } catch { /* over already */ } });
        }
        return r;
      };
    }
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  p.on('pageerror', e => { if (!/quota/i.test(e.message)) errs.push(e.message); });
  await p.goto(URL0 + '#/decks'); await p.waitForSelector('.deck, .empty');
  await p.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now(); await db.deleteDeck('sample');
    await db.addDeckWithCards({ id: 'd', name: 'Bio', color: '#46A758', created: now }, Array.from({ length: 8 }, (_, i) => ({ id: 'c' + i, deckId: 'd', front: 'Front ' + i, back: 'Back ' + i, tags: [], created: now + i }))); });
  return p;
}
const full = (p, on) => p.evaluate(v => { window.__full = v; document.getElementById('toast').textContent = ''; }, on);
const says = (p, re) => p.waitForFunction(r => new RegExp(r).test(document.getElementById('toast').textContent), re.source).then(() => true, () => false);
const card = (p, id) => p.evaluate(async id => (await import('./js/db.js')).get('cards', id), id);
const count = (p, store) => p.evaluate(async s => (await (await import('./js/db.js')).getAll(s)).length, store);
const box = (p, sel) => p.$eval(sel, e => (e.value ?? e.textContent).trim());
const NO_ROOM = /Couldn't save\. Your device may be out of space\./;

// ---------- a device with no space left ----------
{
  const p = await open();
  await p.goto(URL0 + '#/review/d'); await p.waitForSelector('#flash');
  const front = await p.textContent('.rv-front'); await full(p, true);
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3');
  ok(await says(p, NO_ROOM), 'a rating that could not be saved says so');
  ok(await p.textContent('.rv-front') === front && await count(p, 'reviewLog') === 0, 'and the card stays, not counted');
  await full(p, false); await p.keyboard.press('3');
  await p.waitForFunction(f => document.querySelector('.rv-front').textContent !== f, front);
  ok(await count(p, 'reviewLog') === 1, 'with space again the same card can be rated');
  await p.goto(URL0 + '#/deck/d'); await p.waitForSelector('.crow'); await p.locator('.crow').first().click(); await p.waitForSelector('#ceForm');
  await full(p, true); await p.fill('#ceTags', 'later'); await p.evaluate(() => document.querySelector('#ceForm').requestSubmit());
  ok(await says(p, NO_ROOM) && await p.inputValue('#ceTags') === 'later', 'an edit that could not be saved says so, and the text stays in the box');
  await full(p, false); await p.evaluate(() => { const f = document.querySelector('#ceForm'); f.dataset.old = '1'; f.requestSubmit(); });
  ok(await says(p, /saved|Saved/), 'and saves once there is space');
  await p.waitForSelector('#ceForm:not([data-old])');          // (the panel is drawn again with the saved card)
  await p.goto(URL0 + '#/today'); await sheetSettled(p); await p.goto(URL0 + '#/settings'); await p.waitForSelector('#npdPlus', { state: 'attached' });
  await full(p, true); await p.evaluate(() => document.querySelector('#npdPlus').click());
  ok(await says(p, NO_ROOM), 'so does a setting');
  await p.context().close();
}

// ---------- typed, then the app was closed ----------
{
  const p = await open();
  const away = () => p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  const drafts = () => p.evaluate(() => sessionStorage.getItem('study-sprint-card-drafts'));
  await p.goto(URL0 + '#/deck/d'); await p.waitForSelector('#brAdd'); await p.click('#brAdd'); await p.waitForSelector('#acFront');
  await p.click('#acFront'); await p.keyboard.type('Half typed'); await p.click('#acBack'); await p.keyboard.type('A long answer'); await p.fill('#acTags', 'renal');
  await away(); await p.reload(); await p.waitForSelector('#brAdd');
  ok(await drafts() === null, 'what was kept is taken back at once, not left in storage');
  await p.click('#brAdd'); await p.waitForSelector('#acFront');
  ok((await box(p, '#acFront')) === 'Half typed' && (await box(p, '#acBack')) === 'A long answer' && await p.inputValue('#acTags') === 'renal', 'a new card that was half typed is back');
  ok(await p.$eval('#sheet button[type=submit]', x => x.getAttribute('aria-disabled')) === 'false', 'and can be saved');
  await p.evaluate(() => document.querySelector('#sheet button[type=submit]').click());
  await p.waitForFunction(async () => (await (await import('./js/db.js')).getAll('cards')).some(c => c.front === 'Half typed'));
  await p.goto(URL0 + '#/today'); await sheetSettled(p); await p.goto(URL0 + '#/deck/d'); await p.waitForSelector('#brAdd'); await p.click('#brAdd'); await p.waitForSelector('#acFront');
  ok((await box(p, '#acFront')) === '', 'the next new card starts empty');
  await p.click('#acFront'); await p.keyboard.type('Not wanted'); await away();
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  ok(await drafts() === null, 'coming back to the app forgets the kept copy');
  await p.evaluate(() => document.querySelector('#sheet .sheet-x, #sheet [aria-label="Close"]').click()); await p.waitForSelector('#discardYes'); await p.click('#discardYes');
  await p.waitForFunction(() => !document.getElementById('sheet').open && history.state?.k !== 'ov');
  await p.click('#brAdd'); await p.waitForSelector('#acFront');
  ok((await box(p, '#acFront')) === '', 'a discarded card stays discarded');
  await p.goto(URL0 + '#/today'); await sheetSettled(p); await p.goto(URL0 + '#/deck/d'); await p.waitForSelector('.crow');
  await p.locator('.crow', { hasText: 'Front 2' }).first().click(); await p.waitForSelector('#ceForm');
  await p.fill('#ceTags', 'rewritten'); await away(); await p.reload(); await p.waitForSelector('.crow');
  await p.locator('.crow', { hasText: 'Front 2' }).first().click(); await p.waitForSelector('#ceForm');
  ok(await p.inputValue('#ceTags') === 'rewritten' && !(await card(p, 'c2')).tags.length, 'so is an edit that was not saved yet');
  await p.context().close();
}

// ---------- Suspend and Bury in Review can be undone ----------
{
  const p = await open(1280);
  const now = () => p.evaluate(() => document.querySelector('.rv-front').textContent.match(/Front (\d+)/)[1]);
  const other = id => p.waitForFunction(id => !document.querySelector('.rv-front').textContent.includes('Front ' + id), id);
  await p.goto(URL0 + '#/review/d'); await p.waitForSelector('#flash');
  const first = await now(); await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('4'); await other(first);
  for (const [key, field, word] of [['@', 'suspended', 'Unsuspended'], ['-', 'buriedUntil', 'Unburied']]) {
    const id = await now(); await p.keyboard.press(key); await other(id);
    ok(!!(await card(p, 'c' + id))[field], `${key} takes the card out`);
    await p.keyboard.press('z'); await p.waitForFunction(id => document.querySelector('.rv-front').textContent.includes('Front ' + id), id);
    ok(!(await card(p, 'c' + id))[field] && await count(p, 'reviewLog') === 1, `Undo brings that card back, and the rating before it stays (${word})`);
    ok(await says(p, new RegExp('^' + word + ': Front ' + id)), 'and says which card');
  }
  const id = await now(); await p.click('#moreBtn'); await p.waitForSelector('#sheet [data-act=suspend]'); await p.click('#sheet [data-act=suspend]'); await other(id);
  await p.waitForFunction(() => !document.getElementById('sheet').open);
  await p.click('#undoBtn'); await p.waitForFunction(id => document.querySelector('.rv-front').textContent.includes('Front ' + id), id);
  ok(!(await card(p, 'c' + id)).suspended, 'the same from the card menu');
  await p.keyboard.press('z'); await p.waitForFunction(id => document.querySelector('.rv-front').textContent.includes('Front ' + id), first);
  ok(await count(p, 'reviewLog') === 0, 'one more Undo takes back the rating');
  // Two quick presses are one Bury: the card that comes next is not taken out by the second.
  const buried = () => p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).filter(c => c.buriedUntil).length);
  const left = () => p.evaluate(() => +document.querySelector('.c-new').textContent.match(/\d+/)[0]);
  const n0 = await left();
  await p.evaluate(() => { for (let i = 0; i < 2; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true })); });
  await other(first); await p.waitForTimeout(300);
  ok(await buried() === 1 && n0 - await left() === 1, `two quick presses of - bury one card and take one out (${n0} to ${await left()})`);
  await p.context().close();
}
// Beside an open card panel the review can move on: Suspend in the panel is about the panel's card, not the one now on screen.
{
  const p = await open(1400);
  const now = () => p.evaluate(() => document.querySelector('.rv-front').textContent.match(/Front (\d+)/)[1]);
  await p.goto(URL0 + '#/review/d'); await p.waitForSelector('#flash');
  const first = await now(); await p.keyboard.press('i'); await p.waitForSelector('#sheet.side [data-act=suspend]', { state: 'attached' });
  await p.evaluate(() => document.querySelector('#showBtn').click()); await p.waitForSelector('.rate'); await p.evaluate(() => document.querySelectorAll('.rate')[0].click());
  await p.waitForFunction(id => !document.querySelector('.rv-front').textContent.includes('Front ' + id), first);
  const second = await now();
  await p.evaluate(() => document.querySelector('#sheet [data-act=suspend]').click()); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok((await card(p, 'c' + first)).suspended && !(await card(p, 'c' + second)).suspended && await now() === second, 'Suspend in the panel beside takes out its own card, and the one on screen stays');
  await p.click('#undoBtn');
  ok(await says(p, new RegExp('^Unsuspended: Front ' + first)) && !(await card(p, 'c' + first)).suspended, 'and Undo brings back that card');
  await p.context().close();
}

// ---------- a deck with subdecks: all of it, or nothing ----------
{
  const p = await open();
  await p.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now();
    for (const k of ['s1', 's2']) await db.addDeckWithCards({ id: k, name: k, parentId: 'd', color: '#46A758', created: now }, [{ id: k + 'c', deckId: k, front: k, back: k, tags: [], created: now }]); });
  const ids = () => p.evaluate(async () => { const db = await import('./js/db.js'); return [(await db.getDecks()).map(d => d.id).sort().join(), (await db.getAll('cards')).length].join(' '); });
  const failed = await p.evaluate(async () => { const db = await import('./js/db.js'); const real = IDBObjectStore.prototype.put; let n = 0;
    IDBObjectStore.prototype.put = function (...a) { if (this.name === 'deleted' && ++n === 9) { this.transaction.abort(); return {}; } return real.apply(this, a); };
    try { await db.deleteDecks(['d', 's1', 's2']); return false; } catch { return true; } finally { IDBObjectStore.prototype.put = real; } });
  errs.length = 0;          // (the browser reports the cut-off transaction)
  ok(failed && await ids() === 'd,s1,s2 10', 'a delete that breaks off half-way deletes nothing');
  const back = await p.evaluate(async () => { const db = await import('./js/db.js'); const snap = await db.deleteDecks(['d', 's1', 's2']); const left = (await db.getAll('cards')).length + (await db.getDecks()).length; await db.restoreSnapshot(snap); return left; });
  ok(back === 0 && await ids() === 'd,s1,s2 10', 'and one that works takes everything, and Undo brings it all back');
  await p.context().close();
}

// ---------- a practice test's answers ----------
{
  const p = await open();
  await p.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now(); await db.setSetting('playCountsAsReviews', true);
    await db.putStates(Array.from({ length: 8 }, (_, i) => ({ cardId: 'c' + i, state: 2, due: now - 864e5, stability: 5, difficulty: 5, reps: 3, lapses: 0, lastReview: now - 6 * 864e5 }))); });
  const start = async () => { await p.goto(URL0 + '#/today'); await sheetSettled(p); await p.goto(URL0 + '#/deck/d'); await p.waitForSelector('#testBtn'); await p.click('#testBtn'); await p.waitForSelector('#ptStart'); await p.click('#ptStart'); await p.waitForSelector('#tNext'); };
  // Answers everything and submits, and the app closes once `n` answers are saved.
  const breakOff = async n => {
    for (;;) { if (await p.locator('#tInput').count()) await p.fill('#tInput', await p.evaluate(() => { const get = k => JSON.parse(localStorage.getItem('study-sprint-test-' + k)); return get('run').questions[get('state').i].answer; })); else await p.locator('#tAnswer button').first().click(); const last = /submit/i.test(await p.textContent('#tNext')); await p.click('#tNext'); if (last) break; }
    await p.waitForSelector('#tAskYes, #tResTitle');
    await p.evaluate(n => { const real = Storage.prototype.setItem; let k = 0;
      Storage.prototype.setItem = function (key, v) { if (window.__closed) return; real.call(this, key, v); if (key === 'study-sprint-test-state' && JSON.parse(v).rec?.filter(Boolean).length === n) { window.__closed = true; location.replace('about:blank'); } };
      document.querySelector('#tAskYes')?.click(); }, n);
    await p.waitForURL('about:blank');
  };
  const left = () => p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-state'))?.rec?.filter(x => x === 0).length ?? 0);
  const logs = () => p.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(l => l.source === 'test').map(l => l.cardId));
  await start(); const total = await p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')).questions.length);
  await breakOff(2); await p.goto(URL0 + '#/today');
  await p.waitForFunction(() => !JSON.parse(localStorage.getItem('study-sprint-test-state')).rec.includes(0));
  let rows = await logs();
  ok(total >= 4 && rows.length === total && new Set(rows).size === total, `the app closed while saving a test: the next start saves the rest, each once (${rows.length} of ${total})`);
  await start();
  ok(await left() === 0, 'another test can start');
  await p.goto(URL0 + '#/today'); await sheetSettled(p); await p.goto(URL0 + '#/settings'); await p.waitForSelector('#resetBtn', { state: 'attached' });
  await p.evaluate(() => document.querySelector('#resetBtn').click()); await p.waitForSelector('#rsYes'); await p.click('#rsYes'); ok(await says(p, /All data reset/), 'Reset all data');
  ok(await p.evaluate(() => !localStorage.getItem('study-sprint-test-state') && !localStorage.getItem('study-sprint-test-run')), 'forgets the last practice test too');
  await p.context().close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close();
