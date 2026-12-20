// Modern Today study controls (#117 priority 1):
//   - no Options button in the Today header; "Study options" sits beside Start studying in the hero (Original keeps its Options button)
//   - caught up or nothing due: next-due text, "Custom study" (opens Custom study directly) and Study options, so the decks can be switched back to All
//   - the dialog: 440-480px wide, close button, right-aligned Done, a searchable multi-select combobox for decks, a Flip cards / Type answers
//     segmented control, and a full-width Custom study row
//   - keyboard (arrows, Space, Enter, Escape, focus return), outside click, labels and 44px targets; one deck, 24 decks, long names
//   - Today deck rows: neutral 44px play button, the course under the name
// Run with: node tests/browser/run.mjs modern-today-options
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const URL = 'http://localhost:8123/';
const open = async (w, h, ui = 'modern', mode = 'dark') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/supabase\.co/, r => r.abort());
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, { ui, skin: 'violet', mode, oled: false });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  return p;
};
// decks: [{ id, name, course?, n (cards), due (how many of them are due now; the rest are due in 3 days) }]. keepSample leaves the Sample deck.
async function fresh(w, h, ui, decks, { keepSample = false, chosen = null, mode = 'dark' } = {}) {
  const p = await open(w, h, ui, mode);
  await p.goto(URL); await p.waitForSelector('main');
  await p.evaluate(async ({ theme, decks, keepSample, chosen }) => {
    const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
    await db.setSetting('theme', theme);
    if (!keepSample) for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    let k = 0; const states = [];
    for (const d of decks) {
      const cards = Array.from({ length: d.n }, (_, i) => ({ id: d.id + '_' + i, deckId: d.id, front: d.id + ' q' + i, back: 'a', tags: [], created: i }));
      await db.addDeckWithCards({ id: d.id, name: d.name, color: '#46A758', created: now + ++k, ...(d.course ? { course: d.course } : {}) }, cards);
      cards.forEach((c, i) => states.push({ cardId: c.id, due: i < d.due ? now - D : now + 3 * D, stability: 4, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: now - 4 * D, scheduledDays: 3, elapsedDays: 3, learningSteps: 0 }));
    }
    if (states.length) await db.putMany('cardStates', states);
    if (chosen) await db.setSetting('reviewDecks', chosen);
  }, { theme: { ui, skin: 'violet', mode, oled: false }, decks, keepSample, chosen });
  await p.reload(); await p.waitForSelector('main .view');
  return p;
}
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const visible = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; }).catch(() => false);
const focusId = p => p.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName);
const setting = (p, k) => p.evaluate(async k => (await (await import('./js/db.js')).getSettings())[k], k);
const focusIs = async (p, id) => { await p.waitForFunction(i => document.activeElement?.id === i, id, { timeout: 1500 }).catch(() => {}); return (await focusId(p)) === id; };
const dialogOpen = p => p.evaluate(() => document.getElementById('sheet').open);
const popOpen = p => p.$eval('#soPop', e => !e.hidden).catch(() => false);
const openDialog = async p => { await p.click('#studyOptsBtn'); await p.waitForSelector('#sheet[open] #deckPick'); };
const mk = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: 'd' + String(i).padStart(2, '0'), name: `Course ${String(i).padStart(2, '0')}`, n: 3, due: i % 3 === 0 ? 2 : 0, ...extra }));
const A = { id: 'a', name: 'Alpha', course: 'ALP 1', n: 4, due: 2 };

// ---------------------------------------------------------------- one deck (the Sample deck): the hero, the header, the dialog
{
  const p = await fresh(1440, 900, 'modern', [], { keepSample: true });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  ok(!(await p.$('#optBtn')) && !(await p.$('.screen-head .head-actions')), 'Modern: the Today header has no Options button');
  const s = await box(p, '#startBtn'), o = await box(p, '#studyOptsBtn');
  ok(await visible(p, '#studyOptsBtn') && Math.abs(s.y - o.y) < 3 && o.x > s.r, `Study options sits beside Start studying (${Math.round(s.r)} then ${Math.round(o.x)})`);
  ok((await p.textContent('#studyOptsBtn')).trim() === 'Study options', 'the button says Study options');
  await openDialog(p);
  const d = await box(p, '#sheet');
  ok(d.w >= 440 && d.w <= 480, `the dialog is ${Math.round(d.w)}px wide (440-480)`);
  ok(d.h < 520, `its height follows the content (${Math.round(d.h)}px)`);
  ok(!(await p.$('#deckChips')), 'the wall of deck chips is gone');
  ok(await visible(p, '#sheet .sheet-x') && await p.getAttribute('#sheet .sheet-x', 'aria-label') === 'Close', 'there is a Close button');
  const done = await box(p, '#optDone'), foot = await box(p, '#sheet .sheet-foot');
  ok(done.r >= foot.r - 40 && done.x > foot.x + foot.w / 2, 'Done is right-aligned');
  ok((await p.$$eval('#modeChips button', b => b.map(x => x.textContent.trim()).join('|'))) === 'Flip cards|Type answers', 'Answer mode is a Flip cards / Type answers control');
  const row = await box(p, '#customBtn'), seg = await box(p, '#modeChips');
  ok(row.y > seg.b && Math.abs(row.w - seg.w) < 30 && row.w > d.w - 80, `Custom study is a full-width row below a divider (${Math.round(row.w)}px)`);
  ok((await p.textContent('#customBtn')).trim() === 'Custom study' && (await box(p, '.so-rule')).h >= 1, 'the row says Custom study, with a divider above it');
  // answer mode is saved
  await p.click('#modeChips [data-typing="1"]');
  ok(await setting(p, 'reviewTyping') === true && await p.getAttribute('#modeChips [data-typing="1"]', 'aria-pressed') === 'true', 'Type answers is saved and pressed');
  await p.click('#modeChips [data-typing="0"]');
  ok(await setting(p, 'reviewTyping') === false, 'Flip cards is saved');
  // Custom study opens the existing sheet
  await p.click('#customBtn'); await p.waitForSelector('#csNewBtn');
  ok(await p.evaluate(() => document.querySelector('#sheetTitle').textContent) === 'Custom study' && !!(await p.$('#csAheadBtn')) && !!(await p.$('#csPostBtn')) && !!(await p.$('#csForgotBtn')), 'Custom study keeps more new cards, review ahead, postpone and forgotten cards');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok(await focusIs(p, 'studyOptsBtn'), 'closing returns focus to Study options');
  // Start still works, the deck row's play button still starts
  await p.click('#startBtn'); await p.waitForSelector('#flash, .flash');
  ok(true, 'Start studying still launches the session');
  await p.context().close();
}

// ---------------------------------------------------------------- 24 decks, keyboard, search, saving, Escape, focus
{
  const p = await fresh(1440, 900, 'modern', mk(24));
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  await openDialog(p);
  ok(await p.getAttribute('#deckPick', 'role') === 'combobox' && await p.getAttribute('#deckPick', 'aria-expanded') === 'false', 'the deck picker is a combobox, closed');
  ok((await p.textContent('#soVal')).trim() === 'All decks', 'it starts on All decks');
  await p.focus('#deckPick'); await p.keyboard.press('ArrowDown');
  ok(await popOpen(p) && await p.getAttribute('#deckPick', 'aria-expanded') === 'true' && await focusId(p) === 'deckFind', 'ArrowDown opens the list and focuses the search');
  ok(await p.$$eval('#deckList [role=option]', o => o.length) === 25 && await p.getAttribute('#deckList', 'aria-multiselectable') === 'true', '24 decks plus All decks are options in a multi-select listbox');
  const hs = await p.$$eval('#deckList [role=option]', o => o.map(x => x.getBoundingClientRect().height));
  ok(hs.every(h => h >= 44), `every option is at least 44px tall (min ${Math.min(...hs)})`);
  ok(await p.$eval('#deckList', e => e.scrollHeight > e.clientHeight + 10 && e.clientHeight <= 270), 'a long list scrolls inside the dropdown');
  ok(await p.$eval('#deckList [aria-selected=true]', e => e.hasAttribute('data-all')), 'All decks is the selected option');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');           // Course 01 (index 2)
  ok(await p.getAttribute('#deckFind', 'aria-activedescendant') === 'soOpt2', 'arrow keys move the active option');
  await p.keyboard.press('Space');
  ok((await setting(p, 'reviewDecks')).join() === 'd01' && (await p.textContent('#soVal')).trim() === 'Course 01', 'Space toggles a deck and saves it');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  ok((await setting(p, 'reviewDecks')).join() === 'd01,d02' && (await p.textContent('#soVal')).trim() === '2 decks', 'Enter toggles another: two decks are saved (multiple selection)');
  ok(await popOpen(p), 'the list stays open while choosing');
  ok(await p.$eval('#deckList [data-all]', e => e.getAttribute('aria-selected')) === 'false', 'All decks is no longer selected');
  ok(!!(await p.$('.mt-hero #studyOptsBtn')) && /Nothing due|All done/.test(await p.textContent('.mt-hero .th-big')), 'Today behind the dialog follows the choice (those decks have nothing due) and keeps Study options');
  await p.keyboard.press('Enter');
  ok((await setting(p, 'reviewDecks')).join() === 'd01' , 'Enter on a selected deck removes it');
  // search
  await p.fill('#deckFind', 'course 1');
  const names = await p.$$eval('#deckList .so-name', n => n.map(x => x.textContent));
  ok(names.length === 10 && names.every(n => /Course 1/.test(n)), `search narrows the list (${names.length} match)`);
  await p.fill('#deckFind', 'zzz'); ok(await visible(p, '#soNone'), 'no match says so');
  await p.fill('#deckFind', '');
  // Escape closes the list only, focus goes to the picker, the dialog stays
  await p.keyboard.press('Escape');
  ok(!(await popOpen(p)) && await dialogOpen(p) && await focusId(p) === 'deckPick', 'Escape closes the list, keeps the dialog and returns focus to the picker');
  // outside click
  await p.click('#deckPick'); ok(await popOpen(p), 'click opens the list');
  await p.click('#sheet .so-label >> nth=1');
  ok(!(await popOpen(p)) && await dialogOpen(p), 'a click outside the list closes it');
  // All decks again with the mouse
  await p.click('#deckPick'); await p.click('#deckList [data-all]');
  ok((await setting(p, 'reviewDecks')).length === 0 && (await p.textContent('#soVal')).trim() === 'All decks', 'choosing All decks clears the selection');
  await p.keyboard.press('Escape'); ok(!(await popOpen(p)), 'Escape closes the list again');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok(await focusIs(p, 'studyOptsBtn'), 'Escape on the closed list closes the dialog and focus returns to Study options');
  // targets and labels
  await openDialog(p); await p.click('#deckPick');
  const small = await p.evaluate(() => ['#studyOptsBtn', '#deckPick', '#deckFind', '#modeChips button', '#customBtn', '#optDone', '#sheet .sheet-x', '#soPop [role=option]'].flatMap(s => [...document.querySelectorAll(s)].map(e => [s, e.getBoundingClientRect().height, e.getBoundingClientRect().width])).filter(([, h, w]) => w > 1 && h < 43.5));
  ok(small.length === 0, 'dialog controls are at least 44px tall' + (small.length ? ': ' + JSON.stringify(small.slice(0, 3)) : ''));
  const unnamed = await p.evaluate(() => [...document.querySelectorAll('#sheet button, #sheet input, #sheet [role=combobox], #sheet [role=listbox]')].filter(e => e.getBoundingClientRect().width > 1 && !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.textContent.trim())).map(e => e.id || e.className));
  ok(unnamed.length === 0, 'every control in the dialog has a name' + (unnamed.length ? ': ' + unnamed.join() : ''));
  ok(await p.getAttribute('#deckFind', 'aria-label') === 'Search decks' && await p.getAttribute('#deckList', 'aria-label') === 'Decks' && await p.getAttribute('#modeChips', 'aria-labelledby') === 'soModeLbl', 'search, list and Answer mode are labelled');
  ok((await p.getAttribute('#deckList [role=option] >> nth=1', 'aria-label')).includes('due'), 'an option is announced with its due and new counts');
  const dd = await box(p, '#sheet');
  ok(dd.b <= 900 && dd.y >= 0, `the open dropdown fits the 900px window (${Math.round(dd.h)}px tall)`);
  await p.context().close();
}

// the same at 1280x720, light
{
  const p = await fresh(1280, 720, 'modern', mk(24), { mode: 'light' });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  await openDialog(p); await p.click('#deckPick');
  const dd = await box(p, '#sheet');
  ok(dd.b <= 720 && dd.y >= 0, `1280x720: the open dropdown fits (${Math.round(dd.h)}px tall)`);
  ok(await visible(p, '#optDone') && (await box(p, '#optDone')).b <= 720, '1280x720: Done stays visible');
  await p.context().close();
}

// ---------------------------------------------------------------- long names
{
  const long = 'Introduction to Comparative Neuroanatomy and the Evolution of the Vertebrate Central Nervous System, Part Two: Advanced Topics';
  const p = await fresh(1440, 900, 'modern', [{ ...A, name: long }, { id: 'b', name: 'Beta', n: 3, due: 1 }], { chosen: ['a'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  await openDialog(p);
  ok(await p.$eval('#sheet', e => e.scrollWidth <= e.clientWidth), 'a long deck name does not make the dialog scroll sideways');
  const t = await box(p, '#deckPick'), d = await box(p, '#sheet');
  ok(t.r <= d.r && t.h <= 60, `the picker keeps one line (${Math.round(t.h)}px) with the long name selected`);
  await p.click('#deckPick');
  ok(await p.$$eval('#deckList [role=option]', os => os.every(o => o.scrollWidth <= o.clientWidth + 1 && o.getBoundingClientRect().height < 70)), 'long names in the list are cut with an ellipsis, rows stay one line');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on Today with a long name');
  await p.context().close();
}

// ---------------------------------------------------------------- the deck rows: neutral play button, course under the name
{
  const p = await fresh(1440, 900, 'modern', [A, { id: 'b', name: 'Beta', n: 3, due: 0 }]);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-row');
  const row = '.mt-row:has(.md-name[href="#/deck/a"])';
  const title = (await p.textContent(`${row} .md-title`)).trim(), meta = (await p.textContent(`${row} .md-meta`)).trim();
  ok(title === 'Alpha' && meta === '4 cards · ALP 1', `the course is under the name ("${title}" / "${meta}")`);
  ok(await p.$eval(`${row} .md-meta`, e => e.getBoundingClientRect().top >= e.parentElement.querySelector('.md-title').getBoundingClientRect().bottom - 1), 'the meta line sits below the name');
  const b = await box(p, `${row} .md-play`);
  ok(b.w >= 44 && b.h >= 44, `the play button keeps a 44px target (${Math.round(b.w)}x${Math.round(b.h)})`);
  const c = await p.$eval(`${row} .md-play`, e => { const s = getComputedStyle(e), acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); return { bg: getComputedStyle(e, '::after').backgroundColor !== 'rgba(0, 0, 0, 0)' ? getComputedStyle(e, '::after').backgroundColor : s.backgroundColor, fg: s.color, acc }; });
  const probe = await p.evaluate(v => { const e = document.createElement('i'); e.style.color = v; document.body.appendChild(e); const r = getComputedStyle(e).color; e.remove(); return r; }, c.acc);
  ok(c.bg !== probe && c.fg !== c.bg, `the play circle is a neutral fill, not the accent (${c.bg} vs accent ${probe}), icon ${c.fg}`);
  ok(await p.getAttribute(`${row} .md-play`, 'aria-label') === 'Study Alpha: 2 cards', 'the play button keeps its aria-label');
  // the streak: one pill in the header, the Progress card has no repeated chip but the details stay reachable
  ok(!(await p.$('.mt-progress .streak')) && !((await p.textContent('.mt-progress')).includes('day streak')), 'the Progress card no longer repeats the day streak chip');
  ok(await p.getAttribute('#streakBtn', 'aria-label') === '0 day streak. Open streak details' && (await box(p, '#streakBtn')).h >= 44, 'the streak details stay reachable: a labelled 44px week-strip button');
  await p.click('#streakBtn'); await p.waitForSelector('#sheet[open] h2');
  ok((await p.textContent('#sheetTitle')).includes('streak'), 'it opens Your streak');
  await p.context().close();
}

// ---------------------------------------------------------------- a filtered deck set with nothing due while another deck has work
{
  const p = await fresh(1440, 900, 'modern', [A, { id: 'b', name: 'Beta', n: 3, due: 0 }], { chosen: ['b'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
  ok(!(await p.$('#startBtn')) && await visible(p, '#studyOptsBtn') && await visible(p, '#customLink'), 'only Beta chosen, nothing due: no Start, but Study options and Custom study are shown');
  ok((await p.textContent('#customLink')).trim() === 'Custom study' && !(await p.textContent('.mt-hero')).includes('Extra study'), 'it says Custom study, not Extra study');
  ok(/Next due/i.test(await p.textContent('.mt-hero .th-done p')), 'the next-due line is kept');
  await openDialog(p);
  ok(await p.$eval('#soVal', e => e.textContent.trim()) === 'Beta', 'the dialog shows the chosen deck');
  await p.click('#deckPick'); await p.click('#deckList [data-all]');
  ok((await setting(p, 'reviewDecks')).length === 0, 'All decks can be chosen again');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok(await visible(p, '#startBtn') && await focusIs(p, 'studyOptsBtn'), 'back on All decks Today has work to start, and focus is on Study options');
  ok(!(await p.$('.filtered')), 'the "Showing 1 of 2 decks" note is gone');
  await p.context().close();
}

// ---------------------------------------------------------------- the filter is named in the hero (#117 follow-up)
{
  const scopeOf = p => p.evaluate(() => ({ scope: document.querySelector('.mt-hero .mt-scope')?.textContent.trim() || '', title: document.querySelector('.mt-hero .mt-scope')?.title || '', h: document.querySelector('.mt-hero .th-big').textContent.trim() }));
  const decks3 = [A, { id: 'b', name: 'Beta', n: 3, due: 0 }, { id: 'c', name: 'Gamma', n: 3, due: 0 }];
  // filtered zero while another deck has work: scoped wording, Show all in the hero, no completed claim
  let p = await fresh(1440, 900, 'modern', decks3, { chosen: ['b'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
  let sc = await scopeOf(p);
  ok(sc.scope === 'Beta' && sc.title === 'Beta' && sc.h === 'Nothing due in this deck', `one deck, zero due: "${sc.h}" with "${sc.scope}" beside Study queue`);
  ok(!(await p.textContent('.mt-hero')).match(/Nothing due today|All done for today/) && !(await p.$('.filtered')), 'the hero makes no completed claim and the old note below is gone');
  ok(await p.$eval('.mt-hero #allDecksBtn', e => e.textContent.trim() === 'Show all' && e.getAttribute('aria-label') === 'Show all decks') && (await box(p, '#allDecksBtn')).h >= 44, 'Show all is in the hero, labelled, 44px');
  ok(await visible(p, '#studyOptsBtn') && await visible(p, '#customLink'), 'Study options and Custom study stay reachable');
  ok(await p.$$eval('.mt-allscope', e => e.map(x => x.textContent.trim()).join()) === 'All decks' && await p.$eval('.mt-forecast .mt-allscope', e => true) && (await p.textContent('.mt-decks .mt-card-head')).match(/All decks/g).length === 1, 'the forecast is tagged "All decks"; the table header already names it once (its link)');
  { const sa = await box(p, '#allDecksBtn');
    ok(sa.h >= 44, `Show all keeps a 44px target (${Math.round(sa.h)}px)`); }
  ok(await p.$eval('.mt-row:has([href="#/deck/a"]) .md-chip.due b', e => e.textContent) === '2', 'the table still counts the other deck (2 due)');
  ok(await p.evaluate(() => { const g = e => getComputedStyle(document.querySelector(e)); return document.querySelector('#customLink').classList.contains('primary') && !document.querySelector('#studyOptsBtn').classList.contains('primary') && document.querySelector('#studyOptsBtn').classList.contains('ghost') && g('#customLink').backgroundColor !== g('#studyOptsBtn').backgroundColor; }), 'filtered: Custom study is the primary button and Study options is ghost');
  await p.click('#allDecksBtn'); await p.waitForSelector('#startBtn');
  sc = await scopeOf(p);
  ok(sc.scope === '' && /2 cards to study/.test(sc.h) && (await setting(p, 'reviewDecks')).length === 0, 'Show all restores the counts (2 cards to study) and clears the filter');
  ok(!(await p.$('#allDecksBtn')) && !(await p.$('.mt-allscope')) && await visible(p, '#studyOptsBtn'), 'unfiltered: no Show all, no All decks labels, Study options stays');
  await p.context().close();
  // one deck with work
  p = await fresh(1440, 900, 'modern', decks3, { chosen: ['a'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  sc = await scopeOf(p);
  ok(sc.scope === 'Alpha' && /2 cards to study/.test(sc.h) && await visible(p, '#allDecksBtn'), 'one deck with work: the name beside Study queue, the count, Show all');
  ok(Math.abs(await p.$eval('.mt-hero .mt-scope', e => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2) - await p.$eval('#allDecksBtn', e => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)) < 6, 'Show all sits beside the deck chip');
  ok((await box(p, '.mt-hero')).h <= 295, 'the filtered hero stays about as tall as the unfiltered one');
  await p.context().close();
  // several decks
  p = await fresh(1440, 900, 'modern', decks3, { chosen: ['b', 'c'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
  sc = await scopeOf(p);
  ok(sc.scope === '2 decks selected' && sc.title === 'Beta, Gamma' && sc.h === 'Nothing due in selected decks', `several: "${sc.h}" with "${sc.scope}" (title "${sc.title}")`);
  await p.context().close();
  // a long name: ellipsis, title, nothing sideways, at both sizes
  const long = 'Introduction to Comparative Neuroanatomy and the Evolution of the Vertebrate Central Nervous System, Part Two: Advanced Topics';
  for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]]) {
    p = await fresh(w, h, 'modern', [A, { id: 'b', name: long, n: 3, due: 0 }], { chosen: ['b'] });
    await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
    sc = await scopeOf(p);
    const sb = await box(p, '.mt-hero .mt-scope'), hb = await box(p, '.mt-hero');
    ok(sc.title === long && await p.$eval('.mt-hero .mt-scope', e => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === 'ellipsis') && sb.r <= hb.r && sb.h < 40, `${w}px: a long name is cut with an ellipsis and a title (${Math.round(sb.w)}px wide)`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}px: no sideways scroll with a long name`);
    await p.context().close();
  }
  // contrast of the hero scope parts in every skin, dark and light (white on the lightest hero colour, with the light pill laid over it)
  p = await fresh(1440, 900, 'modern', decks3, { chosen: ['b'] });
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
  const lum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const worst = [];
  for (const skin of ['violet', 'ocean', 'forest', 'ember', 'rose']) for (const mode of ['dark', 'light']) {
    const stops = await p.evaluate(({ skin, mode }) => { const r = document.documentElement; r.dataset.skin = skin; r.dataset.theme = mode; return (getComputedStyle(r).getPropertyValue('--hero').match(/#[0-9a-f]{6}/gi) || []); }, { skin, mode });
    for (const hex of stops) {
      const base = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
      const lit = base.map(v => v + (255 - v) * .22);                // the most the Custom study fill adds
      const L = lum(lit), cr = 1.05 / (L + .05);
      if (cr < 4.5) worst.push(`${skin} ${mode} ${hex} ${cr.toFixed(2)}`);
    }
    if (!stops.length) worst.push(`${skin} ${mode}: no hero colours found`);
  }
  ok(worst.length === 0, 'hero scope pill, Show all and Custom study keep 4.5:1 white text in all 5 skins, dark and light' + (worst.length ? ': ' + worst.slice(0, 4).join(' | ') : ''));
  await p.context().close();
}

// ---------------------------------------------------------------- all caught up
{
  const p = await fresh(1440, 900, 'modern', [{ ...A, due: 0 }, { id: 'b', name: 'Beta', n: 3, due: 0 }]);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero');
  ok(/All done|Nothing due/.test(await p.textContent('.mt-hero .th-big')) && !(await p.$('#startBtn')), 'caught up: no Start');
  ok(/Next due in/.test(await p.textContent('.mt-hero .th-done p')), 'caught up: the next due time is shown');
  ok(!(await p.$('.mt-scope')) && !(await p.$('#allDecksBtn')) && !(await p.$('.mt-allscope')) && /^(All done for today|Nothing due today)$/.test((await p.textContent('.mt-hero .th-big')).trim()), 'caught up on all decks: the plain wording, no scope, no Show all');
  ok(await p.evaluate(() => { const g = e => getComputedStyle(document.querySelector(e)); const a = g('#customLink'), b = g('#studyOptsBtn'); return a.backgroundColor !== b.backgroundColor && a.borderColor !== b.borderColor; }), 'caught up: Custom study has slightly more emphasis than Study options');
  await p.click('#customLink'); await p.waitForSelector('#sheet[open] #csNewBtn');
  ok(!(await p.$('#deckPick')) && (await p.textContent('#sheetTitle')) === 'Custom study', 'Custom study opens directly (not Study options first)');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  await openDialog(p);
  ok(true, 'Study options is reachable when caught up');
  await p.click('#customBtn'); await p.waitForSelector('#csNewBtn');
  ok(await p.$eval('#csNewBtn', e => e.disabled === true) && await p.$eval('#csForgotBtn', e => e.disabled), 'the Custom study row opens the same options, with the same disabled states (nothing new, nothing forgotten)');
  await p.context().close();
}

// ---------------------------------------------------------------- no decks: onboarding is kept
{
  const p = await fresh(1440, 900, 'modern', []);
  await p.goto(URL + '#/today'); await p.waitForSelector('main .view');
  ok(!(await p.$('#studyOptsBtn')) && !(await p.$('#optBtn')) && !(await p.$('.mt-hero')), 'no decks: no study controls');
  ok(!!(await p.$('.empty-start, [data-empty-start], .es-actions, .es')) || (await p.textContent('main')).trim().length > 40, 'no decks: the onboarding start is still shown');
  await p.context().close();
}

// ---------------------------------------------------------------- narrow: actions wrap, nothing sideways, art not covered
{
  const p = await fresh(390, 844, 'modern', [A, { id: 'b', name: 'Beta', n: 3, due: 1 }]);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-hero #startBtn');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '390px: no sideways scroll');
  const h = await box(p, '.mt-hero'), a = await box(p, '.mt-hero-acts'), s = await box(p, '#studyOptsBtn');
  ok(a.r <= h.x + h.w * 0.68 && s.r <= h.r, `390px: the actions stay in the text column (${Math.round(a.r)} of ${Math.round(h.r)})`);
  ok(s.h >= 44 && (await box(p, '#startBtn')).h >= 44, '390px: both buttons keep 44px');
  await p.context().close();
  const q = await fresh(1024, 768, 'modern', [A, { id: 'b', name: 'Beta', n: 3, due: 1 }]);
  await q.goto(URL + '#/today'); await q.waitForSelector('.mt-hero #startBtn');
  const h2 = await box(q, '.mt-hero'), a2 = await box(q, '.mt-hero-acts');
  ok(a2.r <= h2.x + h2.w * 0.56 + 2 || a2.h > 60, `1024px: the actions wrap rather than reach the artwork (${Math.round(a2.r)} of ${Math.round(h2.r)})`);
  await q.context().close();
}

// ---------------------------------------------------------------- Original is unchanged
{
  const p = await fresh(1440, 900, 'original', [A, { id: 'b', name: 'Beta', n: 3, due: 0 }]);
  await p.goto(URL + '#/today'); await p.waitForSelector('.today-hero');
  ok(await visible(p, '#optBtn') && !(await p.$('#studyOptsBtn')), 'Original: the header Options button is still there, and there is no Study options button');
  await p.click('#optBtn'); await p.waitForSelector('#deckChips');
  ok(!!(await p.$('#modeChips [data-typing]')) && !(await p.$('#deckPick')) && await visible(p, '#customBtn'), 'Original: the chips sheet is unchanged');
  await p.click('#optDone'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  await p.close();
  const q = await fresh(1440, 900, 'original', [{ ...A, due: 0 }]);
  await q.goto(URL + '#/today'); await q.waitForSelector('.today-hero');
  ok((await q.textContent('#customLink')).trim() === 'Extra study', 'Original: Extra study is still there when caught up');
  ok(await q.$eval('.tdeck', e => !!e.querySelector('.deck-code')), 'Original: the deck rows keep the course code above the name');
  await q.context().close();
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
