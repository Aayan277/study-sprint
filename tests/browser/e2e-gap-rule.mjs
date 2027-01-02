// Time-saving gaps (Settings → Study → Advanced scheduling): off by default, the gaps on the review buttons with it on, the saved dates,
// switching off again, FSRS-7, a deck with an exam, and how the row looks in every style. Run with: node tests/browser/run.mjs gap-rule
import { chromium } from './pw.mjs';
const SP = process.argv[2];
const URL = 'http://localhost:8123/';
const DAY = 86400000;
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
await page.goto(URL + '#/decks'); await page.waitForSelector('.deck');

const setting = (key, value) => page.evaluate(async ([k, v]) => { const db = await import('./js/db.js'); if (v !== undefined) await db.setSetting(k, v); return (await db.getSettings())[k]; }, [key, value]);
const states = () => page.evaluate(async () => Object.fromEntries((await (await import('./js/db.js')).getAll('cardStates')).map(s => [s.cardId, s])));
// Four cards with the same memory, due now. g-0 takes you 2 seconds, the others 20. Random fuzz and evening out are off, so gaps are exact.
const seed = () => page.evaluate(async () => {
  const db = await import('./js/db.js');
  const DAY = 86400000, now = Date.now();
  await db.deleteDeck('sample');
  await db.setSetting('fuzz', false);
  await db.addDeckWithCards({ id: 'g', name: 'Gaps', color: '#5B48E8', created: now }, Array.from({ length: 4 }, (_, i) => ({ id: `g-${i}`, deckId: 'g', front: `Question ${i}`, back: `Answer ${i}`, tags: [], created: now + i })));
  for (let i = 0; i < 4; i++) for (let k = 3; k >= 1; k--) {
    const when = now - k * 20 * DAY - i * 60000;
    await db.saveReview({ cardId: `g-${i}`, due: now - 3600000, stability: 20, difficulty: 5, elapsedDays: 0, scheduledDays: 20, learningSteps: 0, reps: 4, lapses: 0, state: 2, lastReview: when },
      { cardId: `g-${i}`, timestamp: when, source: 'review', mode: 'flip', correct: true, ms: i ? 20000 : 2000, rating: 3, state: 2 });
  }
});
const openAdvanced = async () => {
  await page.goto(URL + '#/help'); await page.goto(URL + '#/settings'); await page.waitForSelector('#advanced');
  await page.evaluate(() => { document.getElementById('advanced').open = true; });
};
// Opens Review, shows the answer of the first card; -> { id, labels: [Again, Hard, Good, Easy] }
const openCard = async () => {
  await page.goto(URL + '#/decks'); await page.goto(URL + '#/review/g'); await page.waitForSelector('#flash');
  return showCard();
};
const showCard = async () => {
  const front = (await page.textContent('.flash-front')).trim();
  await page.keyboard.press('Space'); await page.waitForSelector('.rate');
  return { id: 'g-' + front.match(/\d/)[0], labels: await page.$$eval('.rate', bs => bs.map(b => b.querySelector('span').textContent.trim())) };
};
const rateGood = async () => {
  const front = await page.textContent('.flash-front');
  await page.keyboard.press('3');
  await page.waitForFunction(f => document.querySelector('.flash-front')?.textContent !== f, front);
};
// What the rule says for this card, from the app's own modules.
const expected = id => page.evaluate(async id => {
  const db = await import('./js/db.js'), { previewIntervals } = await import('./js/srs.js'), { deckSchedulerOptions } = await import('./js/sched-settings.js');
  const { loadGapTimes, gapOptions } = await import('./js/gap-rule.js');
  const s = await db.getSettings(), st = (await db.getAll('cardStates')).find(x => x.cardId === id), now = Date.now();
  const days = p => [2, 3, 4].map(r => Math.round(p[r] / 86400000));
  return { plain: days(previewIntervals(st, deckSchedulerOptions(s, null), now)), rule: days(previewIntervals(st, { ...deckSchedulerOptions(s, null), ...gapOptions({ ...s, gapRule: true }, null, await loadGapTimes({ ...s, gapRule: true }), id, now) }, now)) };
}, id);

await seed();

// ---------- the switch ----------
await openAdvanced();
ok(await setting('gapRule') === false && !(await page.locator('#gapRule').isChecked()), 'off by default');
const plainCard = await openCard();
const want = await expected(plainCard.id);
ok(want.rule.every((d, i) => d !== want.plain[i]), `the rule gives other gaps than plain FSRS-6: ${want.rule} instead of ${want.plain}`);
const offLabels = plainCard.labels;

await openAdvanced();
await page.check('#gapRule');
await page.waitForFunction(async () => (await (await import('./js/db.js')).getSettings()).gapRule === true);
await openAdvanced();
ok(await page.locator('#gapRule').isChecked(), 'on, and remembered');
const box = await page.locator('label:has(#gapRule)').boundingBox();
ok(box.height >= 44, 'the row is at least 44px high: ' + box.height);
ok(await page.locator('label:has(#gapRule) a').getAttribute('href') === '#/help/time-saving-gaps', 'its ? opens the help answer');

// ---------- the buttons and the saved dates ----------
const saved = {};
for (let i = 0; i < 2; i++) {
  const c = i ? await showCard() : await openCard();
  if (!i) { ok(c.id === plainCard.id && c.labels[0] === offLabels[0], 'Again is unchanged: ' + c.labels[0]); ok(c.labels.join() !== offLabels.join(), `the other buttons changed: ${offLabels.join(' ')} → ${c.labels.join(' ')}`); }
  const w = (await expected(c.id)).rule[1], t = Date.now();
  await rateGood();
  const st = (await states())[c.id];
  saved[c.id] = st.scheduledDays;
  ok(st.scheduledDays === w && Math.abs(st.due - t - w * DAY) < 10000, `${c.id}: Good saved the gap of the rule, ${st.scheduledDays} days`);
}
const rest = await expected('g-3'), quick = Object.keys(saved).includes('g-0') ? saved['g-0'] : (await expected('g-0')).rule[1];
ok(quick < rest.rule[1], `the quick card waits less than a slow one with the same memory: ${quick} and ${rest.rule[1]} days`);

// ---------- an open session starts again when the setting changes, here or on another device; practice uses the rule too ----------
const restarts = await page.evaluate(async () => {
  const db = await import('./js/db.js'), out = [];
  let v = db.scheduleVersion();
  const step = () => { out.push(db.scheduleVersion() !== v); v = db.scheduleVersion(); };
  await db.setSetting('gapRule', false); step();
  const t = Date.now() + 1000;
  await db.applyRemote([{ store: 'settings', id: 'gapRule', data: { value: 'junk' }, updated_at: t, seq: 1, deleted: false }]); out.push((await db.getSettings()).gapRule); step();
  await db.applyRemote([{ store: 'settings', id: 'gapRule', data: { value: true }, updated_at: t + 1, seq: 2, deleted: false }]); out.push((await db.getSettings()).gapRule); step();
  return out;
});
ok(JSON.stringify(restarts) === '[true,false,false,true,true]', 'a change here or from sync restarts an open session, junk from sync does nothing: ' + restarts);
const practice = await page.evaluate(async () => {
  const db = await import('./js/db.js'), { savePracticeAnswer } = await import('./js/practice-save.js');
  const [settings, decks, states, cards] = [await db.getSettings(), await db.getDecks(), await db.getAll('cardStates'), await db.getAll('cards')];
  const st = states.find(s => s.due < Date.now());
  const data = { settings, decks, statesById: new Map(states.map(s => [s.cardId, s])), examCaps: new Map(), playedToday: new Set(), newLeft: new Map(), speed: new Map() };
  const entry = { card: cards.find(c => c.id === st.cardId), ok: true, ms: 4000, limitMs: 0, chars: 8, given: 'x' };
  // (worked out before the answer is saved, for the rating that practice gives)
  const { previewIntervals } = await import('./js/srs.js'), { deckSchedulerOptions } = await import('./js/sched-settings.js'), { loadGapTimes, gapOptions } = await import('./js/gap-rule.js');
  const o = deckSchedulerOptions(settings, null), now = Date.now(), times = await loadGapTimes(settings);
  const plain = previewIntervals(st, o, now), rule = previewIntervals(st, { ...o, ...gapOptions(settings, null, times, st.cardId, now) }, now);
  const undo = { ...st };
  await savePracticeAnswer(data, entry, { source: 'test', qtype: 'typing', fmt: 'type', untimed: true });
  const after = (await db.getAll('cardStates')).find(s => s.cardId === st.cardId).scheduledDays;
  await db.putStates([undo]);
  return { rating: entry.rating, after, plain: Math.round(plain[entry.rating] / 86400000), rule: Math.round(rule[entry.rating] / 86400000) };
});
ok(practice.after === practice.rule && practice.rule !== practice.plain, 'a practice answer gets the gap of the rule: ' + JSON.stringify(practice));

// ---------- off again, FSRS-7, an exam ----------
await openAdvanced(); await page.uncheck('#gapRule');
await page.waitForFunction(async () => (await (await import('./js/db.js')).getSettings()).gapRule === false);
const back = await openCard();
const backWant = await expected(back.id);
await rateGood();
ok((await states())[back.id].scheduledDays === backWant.plain[1], 'switched off: plain FSRS-6 gaps again');

await setting('gapRule', true);
await page.evaluate(async () => { const d = new Date(Date.now() + 40 * 86400000); const db = await import('./js/db.js'); await db.saveDeck({ ...(await db.getDeck('g')), examDate: d.toISOString().slice(0, 10) }); });
const exam = await openCard();
const examWant = await page.evaluate(async id => {
  const db = await import('./js/db.js'), { rate } = await import('./js/srs.js'), { deckSchedulerOptions } = await import('./js/sched-settings.js'), { examOptions } = await import('./js/exam.js');
  const s = await db.getSettings(), st = (await db.getAll('cardStates')).find(x => x.cardId === id), deck = (await db.getDecks()).find(d => d.id === 'g');
  return rate(id, st, 3, examOptions(deckSchedulerOptions(s, deck), deck, Date.now()), Date.now()).scheduledDays;
}, exam.id);
await rateGood();
ok((await states())[exam.id].scheduledDays === examWant, 'a deck with an exam coming up keeps the exam\'s own gaps: ' + examWant);

await setting('fsrsVersion', 7); await page.reload(); await openAdvanced();
ok(await page.locator('#gapRule').count() === 0, 'with FSRS-7 the row is not there');
await setting('fsrsVersion', 6);

// ---------- help, and every style on a phone and a computer ----------
await page.goto(URL + '#/help/time-saving-gaps'); await page.waitForSelector('#h-time-saving-gaps');
ok(/off by default/.test(await page.textContent('#h-time-saving-gaps')), 'the help answer opens');
for (const [w, h] of [[390, 844], [1280, 900]]) for (const ui of ['modern', 'original']) for (const theme of ['light', 'dark']) {
  await page.setViewportSize({ width: w, height: h });
  await setting('theme', { ui, skin: 'violet', mode: theme, oled: false });
  await page.reload(); await openAdvanced();
  await page.locator('#gapRule').scrollIntoViewIfNeeded();
  const row = await page.locator('label:has(#gapRule)').boundingBox(), sw = await page.locator('#gapRule').boundingBox();
  ok(row.x >= 0 && sw.x + sw.width <= w, `${w}px ${ui} ${theme}: the row and its switch fit the screen`);
  await page.screenshot({ path: `${SP}/gap-${w}-${ui}-${theme}.png` });
}
ok(errors.length === 0, 'no errors: ' + errors.join(' | '));
await browser.close();
