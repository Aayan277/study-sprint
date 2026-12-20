// Review on a deck with nothing due and nothing new (#117): the deck page's Review button, like the direct route, shows the caught-up page
// (next due date, Study ahead, a way back), never a "Session done" screen with 0 cards. Original and Modern. A learning card waiting out a
// step later today still opens the session, and a deck with due cards still starts.
// Run with: node tests/browser/run.mjs review-caughtup
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const D = 86400000;

for (const ui of ['original', 'modern']) {
  const ctx = await browser.newContext({ viewport: { width: 1380, height: 973 }, colorScheme: 'dark', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${ui} ${e.stack}`));
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async ui => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', { ui, skin: 'violet', mode: 'dark', oled: false });
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    const now = Date.now(), D = 86400000;
    const mk = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `Q ${id} ${i}`, back: `A ${i}`, tags: [], created: i }));
    const review = (id, due) => ({ cardId: id, due, stability: 30, difficulty: 5, reps: 4, lapses: 0, state: 2, lastReview: now - D, elapsedDays: 1, scheduledDays: 30, learningSteps: 0 });
    await db.addDeckWithCards({ id: 'done', name: 'Done', color: '#3E63DD', created: 1 }, mk('done', 3));
    await db.addDeckWithCards({ id: 'wait', name: 'Waiting', color: '#46A758', created: 2 }, mk('wait', 1));
    await db.addDeckWithCards({ id: 'due', name: 'Due', color: '#E5484D', created: 3 }, mk('due', 2));
    await db.addDeckWithCards({ id: 'none', name: 'Empty', color: '#8E4EC6', created: 4 }, []);
    await db.putStates([0, 1, 2].map(i => review('done' + i, now + (5 + i) * D)).concat([
      { cardId: 'wait0', due: now + 10 * 60000, stability: 1, difficulty: 5, reps: 1, lapses: 0, state: 1, lastReview: now, elapsedDays: 0, scheduledDays: 0, learningSteps: 1 },
      review('due0', now - D), review('due1', now - D)]));
  }, ui);
  await p.reload(); await p.waitForSelector('.deck');

  // the deck page's Review button, nothing due
  await p.goto(APP + '#/deck/done'); await p.waitForSelector('#reviewBtn');
  const cls = await p.getAttribute('#reviewBtn', 'class');
  if (ui === 'modern') ok(!/\bprimary\b/.test(cls), `Modern: Review is not the primary button when nothing is due (${cls})`);
  else ok(/\bprimary\b/.test(cls), `Original: Review keeps its look (${cls})`);
  await p.click('#reviewBtn');
  await p.waitForFunction(() => /All caught up/.test(document.body.innerText) || /Session done/i.test(document.body.innerText), null, { timeout: 5000 });
  let text = await p.evaluate(() => document.body.innerText);
  ok(/All caught up/.test(text) && !/Session done/i.test(text), `${ui}: the Review click shows the caught-up page, not an empty session`);
  ok(/Next|due/i.test(await p.textContent('.empty')) && /Study ahead/.test(text) && await p.locator('#aheadBtn').count() === 1, `${ui}: the next due date and Study ahead are there`);
  ok(await p.locator('a[href="#/today"]').count() > 0 && await p.locator('a[href="#/deck/done"]').count() > 0, `${ui}: Back to Today and Open deck stay reachable`);
  const clicked = await p.evaluate(() => document.querySelector('.empty').innerText);

  // the direct route says the same
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  await p.goto(APP + '#/review/done'); await p.waitForSelector('.empty');
  ok((await p.evaluate(() => document.querySelector('.empty').innerText)) === clicked, `${ui}: the direct route shows the same caught-up text as the button`);

  // Study ahead still starts from there; Practice test is on the deck page
  await p.click('#aheadBtn'); await p.waitForSelector('#showBtn', { timeout: 5000 });
  ok(true, `${ui}: Study ahead opens a session`);
  await p.goto(APP + '#/deck/done'); await p.waitForSelector('#testBtn');
  ok(await p.locator('#testBtn').count() === 1, `${ui}: Practice test is still on the deck page`);

  // a card waiting out a learning step is not empty; due cards start; an empty deck has no Review (a fresh page: no session in progress)
  await p.goto(APP + '#/decks'); await p.reload(); await p.waitForSelector('.deck');
  await p.goto(APP + '#/deck/wait'); await p.waitForSelector('#reviewBtn'); await p.click('#reviewBtn'); await p.waitForSelector('#showBtn, .empty, .fin', { timeout: 5000 });
  text = await p.evaluate(() => document.body.innerText);
  ok(!/All caught up/.test(text) && !/Session done/i.test(text), `${ui}: a deck with a learning step waiting later today does not show caught up`);
  await p.goto(APP + '#/decks'); await p.reload(); await p.waitForSelector('.deck');
  await p.goto(APP + '#/deck/due'); await p.waitForSelector('#reviewBtn');
  ok(/\bprimary\b/.test(await p.getAttribute('#reviewBtn', 'class')), `${ui}: Review stays the main button with cards due`);
  await p.click('#reviewBtn'); await p.waitForSelector('#showBtn', { timeout: 5000 });
  ok(true, `${ui}: Review with cards due starts the session`);
  await p.goto(APP + '#/deck/none'); await p.waitForSelector('.head-actions');
  ok(await p.locator('#reviewBtn').count() === 0, `${ui}: an empty deck has no Review button`);
  await ctx.close();
}
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
await browser.close();
