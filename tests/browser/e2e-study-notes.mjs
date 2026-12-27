// v4.85, as a student uses it: pasted lecture notes make the right cards; typed Review refuses a different word that is one letter away and records
// the mix-up; a right answer in a practice test can be accepted; missed test questions wait on Today until they are drilled; a deck with
// overdue cards is not "On track"; the catch-up card is right under the queue. Phone and computer, both styles.
import { chromium } from './pw.mjs';
const SP = process.argv[2] || '/tmp';
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const base = 'http://localhost:8123/#/', DAY = 86400000;

for (const { ui, mode, w } of [{ ui: 'modern', mode: 'light', w: 390 }, { ui: 'original', mode: 'dark', w: 390 }, { ui: 'modern', mode: 'dark', w: 1280 }, { ui: 'original', mode: 'light', w: 1280 }]) {
  const tag = `${ui} ${mode} ${w}`, phone = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, serviceWorkers: 'block', isMobile: phone, hasTouch: phone, colorScheme: mode });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
  await p.goto(base + 'decks'); await p.waitForSelector('.deck, .empty');
  await p.evaluate(async ({ ui, mode, DAY }) => {
    const db = await import('./js/db.js'), now = Date.now();
    const theme = { ui, skin: 'violet', mode, oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    await db.addDeckWithCards({ id: 'an', name: 'Anatomy', color: '#529DFF', created: now, typeAnswers: true },
      [['Last part of the small intestine', 'ileum'], ['Largest hip bone', 'ilium'], ['High blood pressure', 'hypertension']].map(([front, back], i) => ({ id: 'an' + i, deckId: 'an', front, back, tags: [], created: i })));
    await db.addDeckWithCards({ id: 'ex', name: 'Exam course', color: '#46A758', created: now, examDate: new Date(now + 30 * DAY).toISOString().slice(0, 10) },
      Array.from({ length: 30 }, (_, i) => ({ id: 'ex' + i, deckId: 'ex', front: 'Q' + i, back: 'fact ' + 'pqrstuvwxy'[i / 10 | 0] + 'abcdefghij'[i % 10], tags: [], created: i })));
  }, { ui, mode, DAY });
  await p.reload();

  // ----- pasted lecture notes -----
  await p.goto(base + 'import/an'); await p.waitForSelector('#pasteBox');
  await p.fill('#pasteBox', 'Lecture 4: Memory\n\n• Working memory\n  • Limited capacity\n  • About 4 chunks\n• Long-term memory\n  • Episodic, semantic\n• Hippocampus = needed for consolidation');
  await p.waitForFunction(() => /3 cards/.test(document.querySelector('#preview')?.closest('main')?.textContent || ''));
  const text = await p.textContent('#preview');
  ok(/Working memory/.test(text) && /Hippocampus/.test(text) && !/Lecture 4/.test(text), `${tag}: nested bullets make three cards, without the title`);
  await p.screenshot({ path: `${SP}/notes-import-${ui}-${w}.png` });
  await p.click('#clearBtn').catch(() => {});

  // ----- typed Review: ilium for ileum -----
  await p.goto(base + 'review/an'); await p.waitForSelector('#typeIn, #rvType, .rv-type input, input[type=text]');
  for (let i = 0; i < 3; i++) {
    const front = await p.textContent('#flash');
    const input = p.locator('#flash input, #ratebar input, main input[type=text]').first();
    await input.fill(/small intestine/.test(front) ? 'ilium' : /hip bone/.test(front) ? 'ilium' : 'hypotension');
    await input.press('Enter');
    await p.waitForSelector('#rvTyped');
    const wrong = await p.locator('#rvTyped.no').count() === 1;
    ok(wrong === !/hip bone/.test(front), `${tag}: ${/hip bone/.test(front) ? 'the right answer passes' : 'a different word one letter away is wrong'}`);
    await p.keyboard.press(wrong ? '1' : '3');
    await p.waitForTimeout(250);
  }
  const mixed = await p.evaluate(async () => (await (await import('./js/db.js')).getLogsSince(0)).map(l => [l.cardId, l.mixedWith]));
  ok(mixed.some(([c, m]) => c === 'an0' && m === 'an1') && !mixed.some(([c, m]) => c !== 'an0' && m), `${tag}: Review records which card the answer belonged to`);

  // ----- a practice test: accept a right answer, leave with a miss -----
  await p.goto(base + 'deck/ex'); await p.click('#testBtn'); await p.waitForSelector('#ptStart');
  await p.fill('#ptCount', '3'); await p.click('#ptStart');
  const mixedUp = await p.waitForSelector('#tInput').then(() => p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')).questions[2].answer));
  for (let i = 0; i < 3; i++) {
    await p.waitForSelector('#tInput');
    await p.fill('#tInput', i === 1 ? 'zzz' : mixedUp);       // the third question's answer: wrong for the first, right for the third
    if (i < 2) await p.click('#tNext');
  }
  await p.click('#tSubmit'); await p.waitForTimeout(200);
  if (await p.locator('#tAskYes').count()) await p.click('#tAskYes');
  // The app calls the first one wrong itself (another card's answer); "zzz" is the student's to mark.
  await p.waitForSelector('#tMarkTitle');
  ok(await p.textContent('.t-response-text') === 'zzz' && (await p.textContent('#tMarkTitle')).includes('1 left'), `${tag}: only the answer it does not know is asked about`);
  await p.click('[data-mark="0"]');
  await p.waitForSelector('#tReview');
  ok(await p.locator('[data-accept]').count() === 1, `${tag}: the answer the app called wrong can be accepted, the one marked Incorrect not`);
  if (phone) ok((await p.locator('[data-accept]').first().boundingBox()).height >= 44, `${tag}: Accept is a full-size touch target`);
  await p.screenshot({ path: `${SP}/notes-results-${ui}-${w}.png`, fullPage: true });
  await p.click('#tWrong');
  await p.locator('[data-accept="0"]').click();
  await p.waitForFunction(() => document.querySelector('.res-n')?.textContent === '2');
  ok(await p.getAttribute('#tWrong', 'aria-pressed') === 'true' && await p.locator('#tReview > li:visible').count() === 1, `${tag}: after Accept the list still shows only the missed ones`);
  ok(await p.evaluate(() => document.activeElement.closest('#tReview > li') === document.querySelector('#tReview > li:not([hidden])')), `${tag}: and the keyboard goes on from the next question`);
  const kept = await p.evaluate(async () => {
    const db = await import('./js/db.js'), h = (await db.getSettings()).testHistory.ex;
    return { cards: (await db.getAll('cards')).filter(c => c.acceptAnswers?.length).map(c => c.acceptAnswers[0]), pct: h.map(r => r.pct) };
  });
  ok(kept.cards.join() === mixedUp && kept.pct.join() === '67', `${tag}: the card keeps the answer and the saved result has the new score (${JSON.stringify(kept)})`);
  await p.reload(); await p.waitForSelector('#tReview');
  ok(await p.textContent('.res-n') === '2', `${tag}: the corrected score is still there after a reload`);
  await p.click('#tDone2'); await p.waitForSelector('#testBtn');
  await p.goto(base + 'today'); await p.waitForSelector('#missedBtn');
  ok(/Exam course.*1 question missed/.test(await p.textContent('.resume')), `${tag}: Today offers the missed question after Done`);
  await p.screenshot({ path: `${SP}/notes-today-${ui}-${w}.png` });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no sideways scroll`);
  await p.click('#missedBtn'); await p.waitForSelector('#flash');
  ok(p.url().includes('#/review'), `${tag}: Drill missed starts a session with it`);
  await p.goto(base + 'today'); await p.waitForSelector('#missedBtn');
  ok(true, `${tag}: leaving without answering keeps the offer`);
  // A second test of the deck, without that question: it is still missed. (What the app keeps after a test: mock-exam-store.js keepMissed.)
  const left = await p.evaluate(async () => {
    const { keepMissed } = await import('./js/mock-exam-store.js'), at = Date.now(), read = () => JSON.parse(localStorage.getItem('study-sprint-test-missed'));
    const first = Object.keys(read().missed), [x, y] = ['ex27', 'ex28', 'ex29'].filter(id => !first.includes(id));
    keepMissed({ deckId: 'ex', questions: [{ cardId: x }, { cardId: y }] }, { finished: at }, [y]); const more = Object.keys(read().missed);
    keepMissed({ deckId: 'ex', questions: [{ cardId: y }] }, { finished: at }, []); const back = Object.keys(read().missed);
    return { same: first.length === 1 && more.length === 2 && back.join() === first.join() };
  });
  ok(left.same, `${tag}: a retest only takes out the questions it asked`);
  await p.click('#missedBtn'); await p.waitForSelector('#flash');
  await p.click('#flash'); await p.locator('.rate button, [data-rate]').nth(2).click(); await p.waitForTimeout(300);
  await p.goto(base + 'today'); await p.waitForSelector('.today-hero');
  ok(await p.locator('#missedBtn').count() === 0, `${tag}: once it is answered the offer is gone`);

  // ----- on track, then behind -----
  const track = () => p.locator('.on-track').count();
  ok(await track() === 1, `${tag}: a deck with nothing overdue is on track`);
  await p.evaluate(async DAY => {
    const db = await import('./js/db.js'), now = Date.now();
    // (a second course without an exam: the catch-up plan leaves decks with an exam alone)
    await db.addDeckWithCards({ id: 'bk', name: 'Back from a break', color: '#E5484D', created: now },
      Array.from({ length: 45 }, (_, i) => ({ id: 'bk' + i, deckId: 'bk', front: 'B' + i, back: 'C' + i, tags: [], created: i })));
    await db.putStates([...Array.from({ length: 25 }, (_, i) => 'ex' + i), ...Array.from({ length: 45 }, (_, i) => 'bk' + i)].map(cardId => ({ cardId, state: 2, due: now - 5 * DAY, stability: 10, difficulty: 5, reps: 3, lapses: 0, elapsed_days: 10, scheduled_days: 10, last_review: now - 15 * DAY })));
    await db.addLog({ cardId: 'ex0', timestamp: now - 15 * DAY, rating: 3, ms: 3000, state: 2, source: 'review' });
  }, DAY).catch(e => ok(false, tag + ' seeding: ' + e.message));
  await p.reload(); await p.waitForSelector('.today-hero');
  ok(await track() === 0, `${tag}: with overdue cards it is not`);
  if (await p.locator('.rescue-banner').count()) {
    const at = async s => (await p.locator(s).first().boundingBox());
    const hero = await at('.today-hero'), banner = await at('.rescue-banner'), next = ui === 'modern' && phone ? await at('.mt-progress') : await at('#tdTitle');
    ok(hero.y + hero.height <= banner.y && banner.y < next.y, `${tag}: the catch-up card is right under the queue`);
  } else ok(false, `${tag}: the catch-up card shows`);
  await p.screenshot({ path: `${SP}/notes-behind-${ui}-${w}.png`, fullPage: true });
  await ctx.close();
}
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
