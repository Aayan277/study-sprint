// Changing several cards at once can be taken back (flag, suspend, tags, due date, reset, find and replace, a tag rename that merges two
// tags), tags can be added to the selected cards, a fixed card you kept forgetting can go back into reviews, and Decks
// shows the matching cards right under its search box. Phone and computer, both styles.
import { chromium } from './pw.mjs';
const SP = process.env.SP || '/tmp';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };

for (const [ui, scheme, width] of [['modern', 'light', 390], ['original', 'dark', 390], ['modern', 'dark', 1280], ['original', 'light', 1280]]) {
  const tag = `${ui} ${scheme} ${width}`;
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block', colorScheme: scheme, isMobile: width < 600, hasTouch: width < 600 });
  const p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('http://localhost:8123/#/decks'); await p.waitForSelector('.deck, .empty');
  await p.evaluate(async ({ ui, mode }) => {
    const db = await import('./js/db.js'), now = Date.now();
    const theme = { ui, skin: 'violet', mode, oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    await db.addDeckWithCards({ id: 'bu', name: 'Bulk', color: '#46A758', created: now },
      Array.from({ length: 6 }, (_, i) => ({ id: 'bu' + i, deckId: 'bu', front: `Term ${i}`, back: `Meaning ${i}`, tags: i < 3 ? ['anatomy'] : ['bones'], created: i })));
    await db.putStates([0, 1].map(i => ({ cardId: 'bu' + i, state: 2, due: now + 9 * 86400000, stability: 10, difficulty: 5, reps: 4, lapses: 1, lastReview: now - 86400000 })));
    await db.saveCards([{ ...(await db.get('cards', 'bu5')), tags: ['bones', 'leech'], suspended: true }]);
  }, { ui, mode: scheme });
  await p.reload();
  const all = () => p.evaluate(async () => { const db = await import('./js/db.js'); const st = new Map((await db.getAll('cardStates')).map(s => [s.cardId, s]));
    return (await db.getAll('cards')).filter(c => c.deckId === 'bu').map(c => { const s = st.get(c.id); return { id: c.id, front: c.front, back: c.back, tags: c.tags, flag: c.flag || 0, suspended: !!c.suspended, due: s?.due ?? null, reps: s?.reps ?? null }; }); });
  const undo = async () => { await p.click('#toast .toast-link'); await p.waitForFunction(() => /Undone/.test(document.getElementById('toast').textContent)); };
  await p.goto('http://localhost:8123/#/deck/bu'); await p.waitForSelector('.crow');
  const start = JSON.stringify(await all());
  // Select every card, open the sheet, do one thing, check it did something, undo it, check everything is as it was.
  const roundTrip = async (name, act, changed) => {
    if (!(await p.locator('#brActions').isVisible())) await p.click('#brSelect');
    if ((await p.textContent('#brAll')) !== 'Clear') await p.click('#brAll');
    await p.click('#brActions'); await p.waitForSelector('#btTags');
    await act();
    await p.waitForSelector('#toast .toast-link');
    const now = await all();
    ok(changed(now), `${tag}: ${name}`);
    await undo();
    ok(JSON.stringify(await all()) === start, `${tag}: Undo puts it back (${name})`);
  };
  await roundTrip('flag', () => p.click('#sheet [data-flag="3"]'), cs => cs.every(c => c.flag === 3));
  await roundTrip('suspend', () => p.click('#sheet [data-act=suspend]'), cs => cs.every(c => c.suspended));
  await roundTrip('add tags', async () => {
    const box = await p.locator('#btForm button').boundingBox();
    ok(width > 600 || box.height >= 44, `${tag}: the Add button is easy to tap (${Math.round(box.height)}px)`);
    ok(await p.getByLabel('Add tags').count() === 1, `${tag}: the tag box has a name`);
    await p.screenshot({ path: `${SP}/bulk-${ui}-${width}.png` });
    await p.fill('#btTags', 'exam1, anatomy'); await p.press('#btTags', 'Enter');
  }, cs => cs.every(c => c.tags.includes('exam1') && c.tags.filter(t => t === 'anatomy').length === 1));
  await roundTrip('due today', async () => { await p.fill('#ceDue', '0'); await p.click('#ceDueBtn'); }, cs => cs.filter(c => c.due !== null).every(c => c.due <= Date.now()));
  await roundTrip('reset', async () => { await p.click('#sheet [data-act=reset]'); await p.click('#cfYes'); }, cs => cs.every(c => c.due === null));
  await roundTrip('find and replace', async () => { await p.click('#frBox summary'); await p.fill('#frFind', 'Meaning'); await p.fill('#frWith', 'Sense'); await p.click('#frGo'); }, cs => cs.every(c => /^Sense/.test(c.back)));
  await roundTrip('both directions', async () => { await p.click('#sheet [data-act=reverse]'); await p.click('#cfYes'); }, cs => cs.length === 12);
  // On a computer Undo can be tapped with the sheet open again. The sheet closes, or its next change would save the cards as they were before the Undo.
  if (width > 600) {
    await p.click('#brActions'); await p.waitForSelector('#btTags'); await p.click('#sheet [data-flag="3"]'); await p.waitForSelector('#toast .toast-link');
    await p.click('#brActions'); await p.waitForSelector('#btTags');
    await undo();
    ok(!(await p.evaluate(() => document.getElementById('sheet').open)), `${tag}: Undo closes an open sheet`);
    ok(JSON.stringify(await all()) === start, `${tag}: and the cards are as they were`);
  }
  await p.click('#brSelect');

  // ----- a tag renamed onto another one -----
  await p.click('#brTags'); await p.waitForSelector('.tag-list li');
  await p.locator('.tag-list li[data-tag=anatomy] [data-tag-rename]').click(); await p.fill('#tagNew', 'bones'); await p.press('#tagNew', 'Enter');
  await p.waitForSelector('#toast .toast-link');
  ok((await all()).every(c => c.tags.includes('bones') && !c.tags.includes('anatomy')), `${tag}: the two tags are one`);
  await undo();
  ok(JSON.stringify(await all()) === start, `${tag}: Undo separates them again`);

  // ----- a card that was suspended for being forgotten, fixed in the editor -----
  await p.locator('.crow', { hasText: 'Term 5' }).click(); await p.waitForSelector('#ceForm');
  await p.fill('#ceTags', 'bones, leech, fixed');
  await p.locator('#sheet button[type=submit][form=ceForm], #ceForm button[type=submit]').first().click();
  await p.waitForSelector('#cfYes');
  ok(/Put this card back/.test(await p.textContent('#ceConfirm')), `${tag}: saving a fix asks whether the card goes back into reviews`);
  await p.screenshot({ path: `${SP}/fixed-${ui}-${width}.png` });
  await p.click('#cfYes'); await p.waitForFunction(() => /Back in your reviews/.test(document.getElementById('toast').textContent));
  const fixed = (await all()).find(c => c.id === 'bu5');
  ok(!fixed.suspended && fixed.tags.join() === 'bones,fixed', `${tag}: the fixed card is back in reviews without its leech tag`);
  await p.locator('.sheet-x').click();

  // ----- Decks: words in any order, and the matching cards right under the search box -----
  await p.goto('http://localhost:8123/#/decks'); await p.waitForSelector('#deckSearch');
  await p.fill('#deckSearch', 'meaning term'); await p.waitForSelector('#showHits');
  ok(/6 matching cards/.test(await p.textContent('#showHits')), `${tag}: words in any order find the 6 cards`);
  const pos = await p.evaluate(() => ({ hits: document.getElementById('showHits').getBoundingClientRect(), search: document.getElementById('deckSearch').getBoundingClientRect(), grid: document.getElementById('deckGrid').getBoundingClientRect() }));
  ok(pos.hits.top >= pos.search.bottom - 1 && pos.hits.bottom <= pos.grid.top + 1 && pos.hits.height >= 44, `${tag}: the link is between the search box and the decks`);
  await p.screenshot({ path: `${SP}/hits-${ui}-${width}.png` });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: nothing is wider than the screen`);
  ok(errors.length === 0, `${tag}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close();
