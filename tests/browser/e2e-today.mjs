// Today: the home screen. Counts, Start, per-deck start, Options, exam badge, done state, flip and focus mode.
import { chromium, sheetSettled } from './pw.mjs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const noHScroll = async w => ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll: ' + w);
const focusOn = () => page.evaluate(() => document.body.classList.contains('focus'));
const run = (fn, arg) => page.evaluate(fn, arg);

// Opening the app with no hash goes to Today
await page.goto('http://localhost:8123/'); await page.waitForSelector('.today-hero');
ok(page.url().endsWith('#/today'), 'app opens on Today');
ok((await page.textContent('.tab[aria-current=page]')).trim() === 'Today', 'Today tab is highlighted');
ok(JSON.stringify(await page.$$eval('.tab', t => t.map(x => x.textContent.trim()))) === '["Today","Decks","Play","Stats"]', 'tabs: Today, Decks, Play, Stats');
ok((await page.getAttribute('#startBtn', 'aria-label')).includes('12 cards') && (await page.getAttribute('#startBtn', 'aria-label')).includes('min'), 'Start shows 12 cards and a time estimate');
ok(+(await page.textContent('[data-count=new]')) === 12 && +(await page.textContent('[data-count=due]')) === 0, 'counts: 12 new, 0 due');
ok((await page.textContent('.streak')).includes('0') && !(await page.textContent('.streak')).includes('Study today'), 'no streak yet');
ok(await page.evaluate(() => { const g = document.querySelector('.today-hero .goal'); return !!g && getComputedStyle(g).display === 'none'; }), "Original: Today's goal line (Modern's) is in the page but hidden");
await noHScroll('today'); await page.screenshot({ path: SP + '/t-today.png', fullPage: true });

// More decks, an exam, and some history
await run(async () => {
  const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
  await db.addDeckWithCards({ id: 'B', name: 'Second', color: '#E5484D', created: now + 1, course: 'BIO 2' }, [1, 2, 3, 4].map(i => ({ id: 'b' + i, deckId: 'B', front: 'B front ' + i, back: 'B back ' + i, tags: [], created: i })));
  await db.putMany('cardStates', [1, 2].map(i => ({ cardId: 'b' + i, due: now - D, stability: 5, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: now - 6 * D, elapsedDays: 6, scheduledDays: 5, learningSteps: 0 })));
  const x = new Date(now + 9 * D);
  await db.saveDeck({ ...(await db.getDeck('B')), examDate: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` });
});
await page.reload(); await page.waitForSelector('.tdeck');
ok(await page.locator('.tdeck').count() === 1 && (await page.getAttribute('#startBtn', 'aria-label')).includes('4 cards'), 'the untouched sample deck makes way for your own cards');
await run(async () => { const db = await import('./js/db.js'); await db.saveDeck({ ...(await db.getDeck('sample')), name: 'Psychology' }); });      // renamed, it is an ordinary deck
await page.reload(); await page.waitForSelector('.tdeck');
ok(await page.locator('.tdeck').count() === 2, 'a row per deck');
const rowB = await page.locator('.tdeck', { hasText: 'Second' }).textContent();
// (UI audit L2, intended change: the exam countdown is said once, in Upcoming exams, so the deck row no longer repeats it)
ok(/2\s*due/.test(rowB) && /2\s*new/.test(rowB) && !rowB.includes('Exam in') && (await page.locator('.exams').textContent()).includes('Exam in'), 'deck row: due and new; the exam countdown is in Upcoming exams, not repeated here: ' + rowB.replace(/\s+/g, ' ').trim());
ok((await page.textContent('.exams')).includes('Second') && (await page.textContent('.exams')).includes('Exam in'), 'upcoming exams lists the deck');
ok((await page.getAttribute('#startBtn', 'aria-label')).includes('16 cards'), 'Start counts every deck: 16');

// One tap on a deck row starts just that deck
await page.click('.tdeck:has-text("Second")'); await page.waitForSelector('#flash');
ok((await page.textContent('.flash-deck')).includes('Second'), 'deck row starts that deck');
ok(await focusOn(), 'focus mode is on during a round');
// Both faces are in the page; Space then 3 straight away rates the card
ok(await page.locator('.rv-face').count() === 2, 'front and back are both in the page');
const front = await page.textContent('.flash-front');
await page.keyboard.press('Space'); await page.keyboard.press('3');
await page.waitForFunction(f => document.querySelector('.flash-front')?.textContent !== f, front, { timeout: 2000 });
ok((await page.textContent('.flash-front')) !== front && (await page.locator('.rv-card.flipped').count()) === 0, 'Space then 3 rates at once, without waiting for the flip: a new, unflipped card is showing');
await page.evaluate(() => { location.hash = '#/decks'; }); await page.waitForSelector('.deck');
ok(!(await focusOn()), 'focus mode is off after leaving a round');

// Resume banner, then old #/review link
await page.click('.tab[data-tab=today]'); await page.waitForSelector('#resumeBtn');
ok((await page.textContent('.resume')).includes('Second'), 'Resume identifies the paused deck');
ok(/\d+ cards? left/.test(await page.textContent('.resume')) && (await page.getAttribute('#resumeBtn', 'href')).startsWith('#/review/'), 'Today offers Resume with the cards left: ' + (await page.textContent('.resume')).replace(/\s+/g, ' ').trim());
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
await page.goto('http://localhost:8123/#/review'); await page.waitForFunction(() => history.state?.k === 'ov'); await page.reload(); await page.waitForSelector('.today-hero');   // (a reload: no session in memory)
ok(page.url().endsWith('#/today'), '#/review with nothing started goes to Today');

// Options: decks, answer by, custom study
await page.click('#optBtn'); await page.waitForSelector('#deckChips');
ok(await page.locator('#modeChips [data-typing]').count() === 2 && await page.locator('#customBtn').count() === 1 && await page.locator('#deckChips [data-deck]').count() === 2, 'Options has decks, answer by and Custom study');
await page.click('#deckChips [data-deck="B"]');
ok((await page.getAttribute('#startBtn', 'aria-label')).includes('3 cards') && (await page.textContent('.filtered')).includes('1 of 2'), 'choosing a deck narrows Start to its cards: ' + await page.getAttribute('#startBtn', 'aria-label') + ' | ' + await page.textContent('.filtered'));
await page.click('#optDone');
await page.click('#startBtn'); await page.waitForSelector('#flash');
ok((await page.textContent('.flash-deck')).includes('Second'), 'Start follows the chosen decks');
await page.click('#endBtn'); await page.waitForSelector('.finish-next');
ok((await page.textContent('.finish-next')).includes('day streak') && (await page.textContent('.stats4')).includes('Due tomorrow') && !(await page.textContent('#screen')).includes('Play a round'), 'finish shows streak and due tomorrow (in the stats), and no longer suggests Play (v4.9)');
ok(!(await focusOn()), 'focus mode is off on the finish screen');
await page.screenshot({ path: SP + '/t-finish.png' });
await page.click('#againBtn'); await page.waitForSelector('.today-hero');
await page.click('#optBtn'); await page.click('[data-all]'); await page.click('#optDone');

// "N new a day to finish by the exam", with one tap (and an in-page confirm) to set the deck's limit
await run(async () => {
  const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
  const x = new Date(now - 4 * 3600000 + 6 * D);
  const examDate = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  await db.addDeckWithCards({ id: 'Nx', name: 'Plan me', color: '#46A758', created: now + 5, examDate, newPerDay: 5 },
    Array.from({ length: 30 }, (_, i) => ({ id: 'nx' + i, deckId: 'Nx', front: 'Nx ' + i, back: 'Nx back ' + i, tags: [], created: i })));
});
await page.reload(); await page.waitForSelector('.exam-new');
const planLine = (await page.locator('[data-newplan=Nx]').textContent()).replace(/\s+/g, ' ').trim();
// 6 days left, 30 unstarted: 30 ÷ (6 − 4) = 15 a day
ok(/15 new a day/.test(planLine) && / · by /.test(planLine) && !/unstarted/.test(planLine), 'Today shows "15 new a day" for 30 unstarted cards and 6 days left: ' + planLine);
ok((await page.locator('[data-newplan=Nx] [data-setnew]').textContent()).includes('Set to 15 a day'), 'with a button to set it');
ok(await page.locator('[data-newplan=B]').count() === 1 && await page.locator('.exam-row:has([data-newplan=B]) .on-track').count() === 1, 'a deck whose limit already covers it says On track (no button)');
await page.click('[data-setnew=Nx]'); await page.waitForSelector('#sheet[open] #snYes');
ok((await page.textContent('#sheetTitle')).includes('Set 15 new cards a day'), 'the button asks first, in the page (no browser dialog)');
ok(await page.evaluate(async () => (await (await import('./js/db.js')).getDeck('Nx')).newPerDay) === 5, 'nothing changed yet');
await page.click('#snNo'); await page.waitForFunction(() => !document.getElementById('sheet').open);
ok(await page.evaluate(async () => (await (await import('./js/db.js')).getDeck('Nx')).newPerDay) === 5, 'Cancel leaves the limit alone');
await page.click('[data-setnew=Nx]'); await page.waitForSelector('#snYes'); await page.click('#snYes');
await page.waitForFunction(() => /15 new cards a day/.test(document.getElementById('toast').textContent));
ok(await page.evaluate(async () => (await (await import('./js/db.js')).getDeck('Nx')).newPerDay) === 15, 'Set 15 a day saves the deck\'s new-cards-per-day');
await page.waitForSelector('[data-newplan=Nx]');
ok(await page.locator('.exam-row:has([data-newplan=Nx]) .on-track').count() === 1 && await page.locator('[data-setnew=Nx]').count() === 0, 'afterwards the line says On track');
await page.screenshot({ path: SP + '/t-exam-new.png', fullPage: true }); await noHScroll('today with the new-a-day line');
// There is no overall limit any more (v4.80): the Preset is only what a deck without its own number uses. A lower Preset does not hold
// back a deck that has its own 15; a deck on the Preset gets the "Set to 15 a day" button. When a limit the button can't change is what
// holds it back, the line says which one instead of offering a button that wouldn't get there: a parent deck's, or a subdeck's.
await run(async () => { await (await import('./js/db.js')).setSetting('newPerDay', 10); });
await page.reload(); await page.waitForSelector('[data-newplan=Nx]');
let nx = await page.locator('[data-newplan=Nx]').textContent();
ok(!/Settings limit/.test(nx) && await page.locator('[data-setnew=Nx]').count() === 0 && await page.locator('.exam-row:has([data-newplan=Nx]) .on-track').count() === 1, 'a lower Preset does not hold back a deck with its own limit: On track: ' + nx.replace(/\s+/g, ' '));
await run(async () => { const db = await import('./js/db.js'); await db.saveDeck({ ...(await db.getDeck('Nx')), newPerDay: null }); });
await page.reload(); await page.waitForSelector('[data-newplan=Nx]');
ok(await page.locator('[data-setnew=Nx]').count() === 1 && await page.locator('.exam-row:has([data-newplan=Nx]) .on-track').count() === 0, 'a deck on the Preset (10 < 15) offers Set to 15 a day');
await run(async () => {
  const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
  await db.setSetting('newPerDay', 20);
  const x = new Date(now - 4 * 3600000 + 6 * D);
  const examDate = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const cards = (deckId, p) => Array.from({ length: 30 }, (_, i) => ({ id: p + i, deckId, front: p + i, back: p + i, tags: [], created: i }));
  await db.addDeckWithCards({ id: 'Pp', name: 'Parent', color: '#46A758', created: now + 6, newPerDay: 6 }, []);
  await db.addDeckWithCards({ id: 'Cc', name: 'Child', parentId: 'Pp', color: '#46A758', created: now + 7, examDate, newPerDay: 5 }, cards('Cc', 'cc'));
  await db.addDeckWithCards({ id: 'Pq', name: 'Top', color: '#46A758', created: now + 8, examDate, newPerDay: 5 }, []);
  await db.addDeckWithCards({ id: 'Cq', name: 'Under', parentId: 'Pq', color: '#46A758', created: now + 9, newPerDay: 4 }, cards('Cq', 'cq'));
});
await page.reload(); await page.waitForSelector('[data-newplan=Cc]');
// A parent with its own limit below what the deck needs: the line still offers the button, and the sheet explains the conflict and offers to raise the parent.
ok(await page.locator('[data-setnew=Cc]').count() === 1, 'a parent deck\'s own limit: the line offers Set to N a day');
await page.click('[data-setnew=Cc]'); await page.waitForSelector('#snYes');
ok(/Parent<\/b>|Parent/.test(await page.textContent('#sheet .rs-warn')) && /allows 6 a day/.test(await page.textContent('#sheet .rs-warn')) && await page.locator('#snRaise').count() === 1, 'the sheet explains the parent\'s limit and offers to raise it: ' + (await page.textContent('#sheet .rs-warn')).trim());
const planN = +/Set (\d+)/.exec(await page.textContent('#sheetTitle'))[1];
await page.click('#snRaise'); await page.waitForFunction(() => !document.getElementById('sheet').open);
ok(await page.evaluate(async () => { const db = await import('./js/db.js'); const [p, c] = [await db.getDeck('Pp'), await db.getDeck('Cc')]; return [p.newPerDay, c.newPerDay]; }).then(([pn, cn]) => pn >= planN && cn === planN), 'Raise sets the parent to at least N and the deck to N (' + planN + ')');
ok(/subdeck's limit holds it back/.test(await page.locator('[data-newplan=Pq]').textContent()) && await page.locator('[data-setnew=Pq]').count() === 0, 'a subdeck\'s limit holds it back: a note, no button');
await run(async () => { const db = await import('./js/db.js'); for (const id of ['Cc', 'Pp', 'Cq', 'Pq']) await db.deleteDeck(id); });
// A deck without a limit of its own, three subdecks on the Preset (20 a day each): together they start 60 a day, enough for the 45 a day that 90 cards need.
await run(async () => {
  const db = await import('./js/db.js'); const now = Date.now(), x = new Date(now - 4 * 3600000 + 6 * 86400000);
  const examDate = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  await db.addDeckWithCards({ id: 'Up', name: 'Course', color: '#46A758', created: now + 20, examDate }, []);
  for (const k of ['Ua', 'Ub', 'Uc']) await db.addDeckWithCards({ id: k, name: k, parentId: 'Up', color: '#46A758', created: now + 21 }, Array.from({ length: 30 }, (_, i) => ({ id: k + i, deckId: k, front: k + i, back: k + i, tags: [], created: i })));
});
await page.reload(); await page.waitForSelector('[data-newplan=Up]');
ok(await page.locator('[data-setnew=Up]').count() === 0 && await page.locator('.exam-row:has([data-newplan=Up]) .on-track').count() === 1, 'subdecks that together start enough a day are On track (no button)');
await run(async () => { const db = await import('./js/db.js'); for (const id of ['Ua', 'Ub', 'Uc', 'Up']) await db.deleteDeck(id); });
// Nested: Grand (own 20) > Mid (Preset, 10 cards of its own) > Deep (the exam deck), and Side (30 cards) next to Mid. Grand must allow
// Deep's N plus what Mid's own cards and Side can start, and the Raise button says the number it saves.
await run(async () => {
  const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
  const x = new Date(now - 4 * 3600000 + 6 * D);
  const examDate = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const cards = (deckId, p, n) => Array.from({ length: n }, (_, i) => ({ id: p + i, deckId, front: p + i, back: p + i, tags: [], created: i }));
  await db.addDeckWithCards({ id: 'Gg', name: 'Grand', color: '#46A758', created: now + 10, newPerDay: 20 }, []);
  await db.addDeckWithCards({ id: 'Mm', name: 'Mid', parentId: 'Gg', color: '#46A758', created: now + 11 }, cards('Mm', 'mm', 10));
  await db.addDeckWithCards({ id: 'Dd', name: 'Deep', parentId: 'Mm', color: '#46A758', created: now + 12, examDate, newPerDay: 15 }, cards('Dd', 'dd', 90));
  await db.addDeckWithCards({ id: 'Ss', name: 'Side', parentId: 'Gg', color: '#46A758', created: now + 13 }, cards('Ss', 'ss', 30));
});
await page.reload(); await page.waitForSelector('[data-newplan=Dd]');
await page.click('[data-setnew=Dd]'); await page.waitForSelector('#snRaise');
const nestN = +/Set (\d+)/.exec(await page.textContent('#sheetTitle'))[1], nestRaise = +/to (\d+)$/.exec((await page.textContent('#snRaise')).trim())[1];
ok(/Grand/.test(await page.textContent('#sheet .rs-warn')) && nestRaise === nestN + 10 + 20, `the nested plan counts Mid's own cards and Side: Raise Grand to ${nestN} + 10 + 20 = ${nestRaise}`);
await page.click('#snRaise'); await page.waitForFunction(() => !document.getElementById('sheet').open);
ok(await page.evaluate(async () => (await (await import('./js/db.js')).getDeck('Gg')).newPerDay) === nestRaise, 'Raise saves the number on its button');
await run(async () => { const db = await import('./js/db.js'); for (const id of ['Dd', 'Mm', 'Ss', 'Gg']) await db.deleteDeck(id); });
await run(async () => { await (await import('./js/db.js')).deleteDeck('Nx'); });
await page.reload(); await page.waitForSelector('.tdeck');

// Done state
await run(async () => {
  const db = await import('./js/db.js'); const st = await db.getAll('cardStates');
  await db.putMany('cardStates', st.map(s => ({ ...s, due: Date.now() + 3 * 86400000 }))); await db.setSetting('newPerDay', 0);
});
await page.reload(); await page.waitForSelector('.th-done');
ok(/^(All done for today|Nothing due today)$/.test((await page.textContent('.th-big')).trim()) && (await page.textContent('.th-done')).includes('Next due in'), 'done state shows when the next card is due');
// v4.9: the game is only on the Play page, so the done state no longer suggests it; a quiet Custom study link instead
ok(await page.locator('.th-done a[href="#/play"], .th-done [href*="play"]').count() === 0 && await page.locator('#startBtn').count() === 0, 'done state has no Play link');
ok((await page.textContent('.th-done #customLink')).trim() === 'Extra study', 'done state has a calm Extra study button (v4.10, was a Custom study link)');
await page.click('.th-done #customLink'); await page.waitForSelector('#sheet .cs-opt'); await page.keyboard.press('Escape'); await page.waitForSelector('#sheet', { state: 'hidden' });
await sheetSettled(page); await page.reload(); await page.waitForSelector('.th-done');       // a clean page for the keyboard check below
await page.screenshot({ path: SP + '/t-done.png', fullPage: true }); await noHScroll('done');

// Keyboard: Tab reaches Options, then the deck rows; focus ring is visible
await page.keyboard.press('Tab');
const order = [];
for (let i = 0; i < 8; i++) { order.push(await page.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.tagName)); await page.keyboard.press('Tab'); }
ok(order.includes('optBtn'), 'Tab reaches Options: ' + order.join(', '));
await page.focus('#optBtn'); await page.keyboard.press('Enter'); await page.waitForSelector('#deckChips');
ok(await page.locator('#sheet[open] #deckChips').count() === 1, 'Enter opens Options'); await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.getElementById('sheet').open);
ok(await page.evaluate(() => document.activeElement?.id) === 'optBtn', 'closing Options puts focus back on the Options button');

ok(errors.length === 0, 'no console errors ' + errors.join(' | '));
await browser.close();
