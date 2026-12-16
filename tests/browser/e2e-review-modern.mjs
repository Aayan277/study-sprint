// Modern style (Beta): the focused Review screen and its finish screen (V10 screens 06 to 09).
//  - layout: no sidebar, 1080px column, Show answer 440x58, four equal rating buttons that never move, the card keeps its height
//  - Good has no default glow; hover waits for a real pointer move after the reveal; keys work in the same instant as the reveal
//  - every card action is reachable (Scratchpad, Edit, card actions, read aloud) with its key (E I - @ D Z)
//  - a long card: side by side on a wide screen with a "More below" cue, stacked on a narrow one, the last line never covered
//  - the finish screen: session time, "Retry difficult cards" through the real launcher
//  - a scripted session in Modern gives the same grades and schedules as in Original
// Run with: node tests/browser/run.mjs review-modern      Screenshots go to $SHOTS if it is set.
import fs from 'node:fs';
import { chromium } from './pw.mjs';
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const THEME = ui => ({ ui, skin: 'violet', mode: 'dark', oled: false });
const LONG_Q = 'A 6-month-old infant is seen for a routine visit. The parents report that the child has begun to roll over and to reach for objects, and they ask which of the following best explains why the infant cannot yet walk independently?\n\nA. The cerebellum has not formed\nB. Muscle fibres are not yet present\nC. Peripheral nerves lack myelin entirely\nD. Vestibular input is absent in infancy\nE. Cortical motor pathways are still maturing';
const LONG_A = 'E. Cortical motor pathways are still maturing\n\n' + Array.from({ length: 14 }, (_, i) => `Point ${i + 1}: corticospinal myelination and cortical motor pathways mature over the first year, so independent walking waits for them.`).join('\n\n');

async function open(ui, viewport = { width: 1440, height: 900 }, mobile = false, extra = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: 'dark', serviceWorkers: 'block', ...(extra.reducedMotion ? { reducedMotion: extra.reducedMotion } : {}), ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${ui} pageerror ${e.stack}`));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|supabase|Failed to load resource|net::ERR/i.test(m.text())) errors.push(`${ui} console ${m.text()}`); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async theme => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    // twenty new cards, plus one long multiple-choice card in its own deck
    await db.addDeckWithCards({ id: 'fx', name: 'Fixture', color: '#3E63DD', created: 1 }, Array.from({ length: 20 }, (_, i) => ({ id: 'fx' + i, deckId: 'fx', front: `Question ${i + 1}`, back: `Answer ${i + 1}`, tags: [], created: i })));
  }, { ...THEME(ui), ...(extra.theme || {}) });
  await p.reload(); await p.waitForSelector('.deck');
  return p;
}
const seedLong = (p, q = LONG_Q, a = LONG_A) => p.evaluate(async ({ q, a }) => {
  const db = await import('./js/db.js');
  await db.addDeckWithCards({ id: 'lg', name: 'Long', color: '#46A758', created: 2 }, [{ id: 'lg0', deckId: 'lg', front: q, back: a, tags: [], created: 1 }]);
}, { q, a });
const rect = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right }; });
const css = (p, sel, props) => p.$eval(sel, (e, props) => Object.fromEntries(props.map(k => [k, getComputedStyle(e)[k]])), props);
const visible = (p, sel) => p.$eval(sel, e => !!(e.offsetWidth || e.offsetHeight)).catch(() => false);

// ------------------------------------------------------------------ layout (1440x900)
{
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn'); await p.waitForTimeout(300);
  ok(!(await visible(p, '.tabs')) && !(await visible(p, '.top')), 'a round: no sidebar, no top bar');
  const card = await rect(p, '#flash'), show = await rect(p, '#showBtn');
  ok(Math.abs(card.w - 1080) <= 1, `the card column is 1080px wide (${card.w})`);
  ok(Math.abs(show.w - 440) <= 1 && Math.abs(show.h - 58) <= 1, `Show answer is 440x58 (${show.w}x${show.h})`);
  const sc = await css(p, '#showBtn', ['borderRadius', 'color', 'borderTopColor', 'backgroundImage']);
  ok(sc.borderRadius === '13px' && sc.color === 'rgb(245, 243, 255)' && sc.borderTopColor === 'rgb(117, 104, 174)' && sc.backgroundImage.includes('rgb(79, 70, 129)') && sc.backgroundImage.includes('rgb(66, 58, 110)'), 'Show answer is Soft Violet A (radius 13, #4f4681 to #423a6e, edge #7568ae, text #f5f3ff)');
  ok(await p.$eval('#showBtn .key-hint', k => k.textContent.trim()) === 'Space', 'Show answer carries the Space hint');
  const faceBefore = { card: card.h, show: show.y };
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/review-front.png` });

  await p.keyboard.press('Space'); await p.waitForSelector('.rate');
  const after = await rect(p, '#flash');
  ok(Math.abs(after.h - faceBefore.card) <= 1 && Math.abs(after.y - card.y) <= 1, 'the card keeps its size when the answer opens');
  const rs = await p.$$eval('.rate', els => els.map(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { x: r.x, w: r.width, h: r.height, border: c.borderTopColor, shadow: c.boxShadow, bg: c.backgroundImage, label: e.querySelector('b').textContent, ico: !!e.querySelector('.rate-ico svg'), mono: !!e.querySelector('.mono').textContent, key: e.querySelector('.key-hint')?.textContent }; }));
  ok(rs.length === 4 && rs.every(r => Math.abs(r.w - 259.5) <= 1 && r.h >= 68 && r.h <= 84.5), `four ratings of 259.5px, 68 to 84 high (${rs.map(r => Math.round(r.w) + 'x' + Math.round(r.h)).join(', ')})`);
  ok(Math.abs(rs[1].x - rs[0].x - rs[0].w - 14) <= 1, 'the gap between ratings is 14px');
  ok(rs.every(r => r.border === rs[0].border && r.shadow === rs[0].shadow && r.bg === rs[0].bg), 'all four ratings have the same resting look (Good has no default glow or selected state)');
  ok(rs.every(r => r.ico && r.mono) && rs.map(r => r.key).join('') === '1234' && rs.map(r => r.label).join() === 'Again,Hard,Good,Easy', 'each rating has an icon, an interval and its key hint');
  const bar = await rect(p, '#ratebar');
  ok(bar.y >= after.b - 1, 'the ratings sit below the card, never over it');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/review-answer.png` });
  await p.keyboard.press('1');                   // rate: next card (Question 2)
  await p.waitForFunction(() => !document.querySelector('.rate') && document.querySelector('.flash-front')?.textContent.includes('Question 2'));
  const next = await rect(p, '#showBtn');
  ok(Math.abs(next.y - show.y) <= 1, 'Show answer is in the same place on the next card');
  await p.context().close();
}

// ------------------------------------------------------------------ hover waits for a real move; input is instant
{
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  const s = await rect(p, '#showBtn');
  await p.mouse.move(s.x + 100, s.y + 20); await p.mouse.move(s.x + 110, s.y + 22);      // over where the second rating will be
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(250);
  ok(await p.$eval('#ratebar', b => b.classList.contains('waiting')), 'the bar waits for the pointer after the reveal');
  const rest = await p.$$eval('.rate', els => els.map(e => getComputedStyle(e).borderTopColor));
  const hovered = await p.$eval('.rate:hover', e => e.dataset.rate).catch(() => null);
  const under = hovered ? await p.$eval('.rate:hover', e => getComputedStyle(e).borderTopColor) : null;
  ok(!hovered || under === rest[0], `no hover look under a still pointer (hovered: ${hovered}, border ${under} vs ${rest[0]})`);
  await p.mouse.move(s.x + 130, s.y + 30); await p.waitForTimeout(250);
  ok(await p.$eval('#ratebar', b => !b.classList.contains('waiting')), 'a real pointer move ends the wait');
  const lit = await p.$eval('.rate:hover', e => getComputedStyle(e).borderTopColor).catch(() => null);
  ok(lit && lit !== rest[0], 'then the hovered rating lights up');
  // keys in the same instant as the reveal: Space and 3 pressed back to back rate the card
  await p.keyboard.press('3'); await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 2'));
  await p.keyboard.press('Space'); await p.keyboard.press('2');
  await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 3'));
  ok(true, 'Space then 2 pressed with no wait in between rated the card');
  const n = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).length);
  ok(n === 2, `both answers were saved (${n})`);
  // focus is visible on the keyboard
  await p.keyboard.press('Space'); await p.waitForSelector('.rate');
  await p.keyboard.press('Tab');
  const fo = await p.evaluate(() => { const e = document.activeElement; return e && e.matches(':focus-visible') ? getComputedStyle(e).outlineStyle : 'none'; });
  ok(fo !== 'none', 'a button reached by Tab has a visible focus outline');
  await p.context().close();
}

// ------------------------------------------------------------------ card actions
{
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  const names = await p.$$eval('.rv-tools button', bs => bs.map(b => (b.getAttribute('aria-label') || b.textContent).trim()));
  ok(names.some(n => /^Scratchpad/.test(n)) && names.some(n => /^Edit/.test(n)) && names.some(n => /^Card actions/.test(n)) && names.some(n => /read aloud/i.test(n)), `the card header holds Scratchpad, Edit, card actions and read aloud (${names.join(' | ')})`);
  ok(await p.$eval('.rv-deck', d => /Fixture/.test(d.textContent) && /New/.test(d.textContent)), 'the header names the deck and the kind of card');
  await p.click('#editBtn'); await p.waitForSelector('dialog[open]'); ok(true, 'Edit opens the card editor');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.click('#moreBtn'); await p.waitForSelector('dialog[open]');
  const sheet = (await p.textContent('dialog[open]')).toLowerCase();
  ok(/flag/.test(sheet) && /bury/.test(sheet) && /suspend/.test(sheet), 'the card actions sheet has flag, bury and suspend');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.focus('#flash'); await p.keyboard.press('e'); await p.waitForSelector('dialog[open]'); ok(true, 'E opens the editor'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.keyboard.press('i'); await p.waitForSelector('dialog[open], .side-panel, #cardPanel'); ok(true, 'I opens the card info'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.keyboard.press('d'); await p.waitForSelector('canvas.scratch'); ok(await p.$eval('#scratchBtn', b => b.getAttribute('aria-pressed')) === 'true', 'D turns the scratchpad on');
  const tools = await rect(p, '#flash .scratch-tools'), head = await rect(p, '.rv-tools');
  ok(tools.y >= head.b - 1 && await visible(p, '#scratchBtn'), 'the scratchpad tools sit under the card header, which stays reachable');
  await p.click('#scratchBtn'); ok(await p.$eval('#scratchBtn', b => b.getAttribute('aria-pressed')) === 'false', 'the header button turns it off again');
  await p.keyboard.press('-'); await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 2')); ok(true, '- buries the card and shows the next');
  await p.keyboard.press('@'); await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 3')); ok(true, '@ suspends the card and shows the next');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3');
  await p.waitForSelector('#undoBtn'); ok((await p.textContent('#undoBtn')).includes('Undo') && await p.$eval('#undoBtn', b => b.getAttribute('aria-label')) === 'Undo', 'Undo has a word and its name');
  await p.keyboard.press('z'); await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 3')); ok(true, 'Z undoes the answer');
  await p.context().close();
}

// ------------------------------------------------------------------ long cards
for (const [label, vp, mobile] of [['1440x900', { width: 1440, height: 900 }, false], ['1280x720', { width: 1280, height: 720 }, false], ['800x700', { width: 800, height: 700 }, false], ['390x844', { width: 390, height: 844 }, true]]) {
  const p = await open('modern', vp, mobile);
  await seedLong(p);
  await p.goto(APP + '#/review/lg'); await p.waitForSelector('#showBtn'); await p.waitForTimeout(300);
  const T = `long card at ${label}`;
  const front = await p.$eval('.rv-front', e => ({ over: e.scrollHeight > e.clientHeight + 1 }));
  ok(front.over === await visible(p, '.rv-more'), `${T}: "More below" shows exactly when the question runs past the fold (overflow ${front.over})`);
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(350);
  const wide = vp.width >= 900;
  const split = await p.$eval('#flash', c => c.classList.contains('split'));
  ok(split === wide, `${T}: ${wide ? 'question and answer side by side' : 'stacked'} (split: ${split})`);
  const card = await rect(p, '#flash'), bar = await rect(p, '#ratebar');
  ok(bar.y >= card.b - 1 && bar.b <= vp.height + 1, `${T}: the rating bar sits below the card and inside the window`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${T}: no sideways scroll`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/long-${label}.png` });
  if (split) {
    const panes = await p.$$eval('.rv-back > .flash-recap, .rv-back > .flash-ans', ps => ps.map(e => ({ x: e.getBoundingClientRect().x, w: e.getBoundingClientRect().width, ov: getComputedStyle(e).overflowY, over: e.scrollHeight > e.clientHeight + 1 })));
    ok(panes.length === 2 && panes[1].x > panes[0].x && panes.every(x => x.ov === 'auto'), `${T}: two panes that scroll on their own`);
  }
  // scroll every pane that overflows to its end: its last line ends above the card's edge and the ratings, and then the cue goes away
  const last = await p.evaluate(async () => {
    const panes = [...document.querySelectorAll('.rv-back > .flash-ans, .rv-back > .flash-recap, .rv-back')].filter(e => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    if (!panes.length) return { none: true };
    const cue = document.querySelector('.rv-more'), cueBefore = !cue.hidden;
    cue.click();                                         // "More below" scrolls by most of a page
    await new Promise(r => setTimeout(r, 700));
    const moved = panes.some(t => t.scrollTop > 0);
    const bar = document.getElementById('ratebar').getBoundingClientRect();
    let worst = -Infinity, edge = Infinity;
    for (const t of panes) {
      t.scrollTop = t.scrollHeight;
      await new Promise(r => setTimeout(r, 120));
      const walk = document.createTreeWalker(t, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.textContent.trim() && n.parentElement.offsetParent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
      let tail = null; while (walk.nextNode()) tail = walk.currentNode;       // the last line of text in the pane
      const range = document.createRange(); range.selectNodeContents(tail);
      const rects = range.getClientRects(), lr = rects[rects.length - 1], tr = t.getBoundingClientRect();
      worst = Math.max(worst, lr.bottom); edge = Math.min(edge, tr.bottom, bar.top);
    }
    return { cueBefore, moved, cueAfter: !document.querySelector('.rv-more').hidden, panes: panes.length, worst, edge };
  });
  if (!last.none) ok(last.cueBefore && last.moved && !last.cueAfter && last.worst <= last.edge + 1, `${T}: More below scrolls (${last.panes} pane${last.panes > 1 ? 's' : ''}), the last line ends above the card's edge and the ratings (${Math.round(last.worst)} <= ${Math.round(last.edge)}), the cue goes away at the end`);
  else ok(true, `${T}: the answer fits without scrolling`);
  await p.context().close();
}
{
  // measured again when the window changes: wide -> side by side, narrow -> stacked
  const p = await open('modern', { width: 1280, height: 720 });
  await seedLong(p);
  await p.goto(APP + '#/review/lg'); await p.waitForSelector('#showBtn'); await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(300);
  ok(await p.$eval('#flash', c => c.classList.contains('split')), 'resize: side by side at 1280');
  await p.setViewportSize({ width: 820, height: 720 }); await p.waitForTimeout(400);
  ok(await p.$eval('#flash', c => !c.classList.contains('split')), 'resize: stacked at 820');
  await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(400);
  ok(await p.$eval('#flash', c => c.classList.contains('split')), 'resize: side by side again at 1280');
  // Space on a focused scroll pane scrolls it: it does not rate the card
  await p.focus('.rv-back .flash-ans[tabindex="0"]'); await p.keyboard.press('Space'); await p.waitForTimeout(200);
  ok(await p.locator('.rate').count() > 0 && await p.locator('#showBtn').count() === 0 && await p.$eval('.rv-back .flash-ans', e => e.scrollTop > 0), 'Space in a focused answer pane scrolls it and does not rate the card');
  // a short card never splits
  await p.context().close();
  const q = await open('modern');
  await q.goto(APP + '#/review/fx'); await q.waitForSelector('#showBtn'); await q.keyboard.press('Space'); await q.waitForSelector('.rate');
  ok(await q.$eval('#flash', c => !c.classList.contains('split')) && !(await visible(q, '.rv-more')), 'a short card stays stacked, with no "More below"');
  await q.context().close();
}

// ------------------------------------------------------------------ the finish screen
{
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  const ratings = ['1', '2', '3'];                      // Again, Hard, Good: two difficult cards
  for (const k of ratings) { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press(k); await p.waitForFunction(() => !document.querySelector('.rate')); }
  await p.click('#endBtn'); await p.waitForSelector('.fin');
  const txt = await p.textContent('.fin-sub');
  ok(/3 cards studied · (<1 min|\d+m \d+s)/.test(txt), `the finish screen shows the cards and the session time ("${txt.trim()}")`);
  ok(await p.$$eval('.stats4 .l', ls => ls.map(l => l.textContent).join()) === 'Accuracy,Due tomorrow,Answers', 'the real accuracy, due-tomorrow and answer counts are shown in one quiet row');
  const retry = await p.$eval('#retryBtn', b => b.textContent.trim()).catch(() => null);
  ok(retry === 'Retry difficult cards · 2', `a Retry difficult cards action with the real count ("${retry}")`);
  ok(await p.locator('#againBtn').count() === 1 && await p.locator('#finishMore').count() === 1 && await p.locator('.finish-next').count() === 1, 'Back to Today, the extras slot and the streak are all still there');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/finish.png` });
  const asked = await p.evaluate(async () => { const db = await import('./js/db.js'); return (await db.getAll('reviewLog')).map(l => [l.cardId, l.rating]); });
  await p.click('#retryBtn'); await p.waitForSelector('#showBtn');
  const label = await p.$eval('.rv-deck', d => d.textContent);
  ok(/Retry difficult cards/.test(label), 'the retry session says what it is in the card header');
  const seen = [];
  for (let i = 0; i < 6; i++) {
    await p.waitForSelector('.flash-front, .fin');
    if (!(await p.locator('#showBtn').count())) break;
    seen.push(await p.$eval('.flash-front', e => e.textContent.trim()));
    await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3');
    await p.waitForFunction(() => !document.querySelector('.rate'));
  }
  const hard = asked.filter(([, r]) => r <= 2).map(([id]) => id);
  ok(hard.length === 2 && seen.length >= 2 && seen.slice(0, 2).every(t => hard.some(id => t === 'Question ' + (+id.slice(2) + 1))), `the retry session holds just the two difficult cards (${seen.join(', ')})`);
  await p.waitForSelector('.fin');
  ok(await p.locator('#retryBtn').count() === 0, 'after all Good, there is nothing left to retry');
  await p.context().close();
}

// ------------------------------------------------------------------ cards that leave the list of difficult ones
{
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1'); await p.waitForFunction(() => !document.querySelector('.rate'));
  await p.waitForSelector('#undoBtn'); await p.keyboard.press('z'); await p.waitForFunction(() => document.querySelector('.flash-front')?.textContent.includes('Question 1'));
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3'); await p.waitForFunction(() => !document.querySelector('.rate'));
  await p.click('#endBtn'); await p.waitForSelector('.fin');
  ok(await p.locator('#retryBtn').count() === 0, 'Again, then Undo, then Good: there is no Retry difficult cards button');
  await p.context().close();
}
{
  const p = await open('modern');
  await p.evaluate(async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'one', name: 'One', color: '#3E63DD', created: 3 }, [{ id: 'one0', deckId: 'one', front: 'Only card', back: 'Only answer', tags: [], created: 1 }]); });
  await p.goto(APP + '#/review/one'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1'); await p.waitForFunction(() => !document.querySelector('.rate'));
  await p.waitForSelector('#showBtn, .fin');
  if (await p.locator('#showBtn').count()) { await p.focus('#flash'); await p.keyboard.press('@'); }
  await p.waitForSelector('.fin');
  ok(await p.locator('#retryBtn').count() === 0, 'Again, then the card is suspended mid-session: there is no Retry difficult cards button');
  await p.context().close();
}

{
  // a leech that Again suspends mid-session is out of the session: it is not offered for retry
  const p = await open('modern');
  await p.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now();
    await db.addDeckWithCards({ id: 'lc', name: 'Leech', color: '#3E63DD', created: 3 }, [{ id: 'lc0', deckId: 'lc', front: 'Leechy', back: 'Answer', tags: [], created: 1 }]);
    await db.setSetting('leechThreshold', 1); await db.setSetting('leechAction', 'suspend');
    await db.putMany('cardStates', [{ cardId: 'lc0', due: now - 86400000, stability: 5, difficulty: 5, elapsedDays: 3, scheduledDays: 5, learningSteps: 0, reps: 9, lapses: 0, state: 2, lastReview: now - 5 * 86400000 }]); });
  await p.goto(APP + '#/review/lc'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1');
  await p.waitForSelector('.fin');
  ok(await p.locator('#retryBtn').count() === 0, 'Again on a card that becomes a suspended leech: there is no Retry difficult cards button');
  await p.context().close();
}

// ------------------------------------------------------------------ the Retry count is the cards the session will get
{
  const rateKey = async (p, k) => { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press(k); await p.waitForFunction(() => !document.querySelector('.rate')); await p.waitForSelector('#showBtn, .fin'); };
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  await rateKey(p, '1'); await rateKey(p, '2'); await rateKey(p, '3');
  const ids = (await p.evaluate(async () => { const db = await import('./js/db.js'); return (await db.getAll('reviewLog')).sort((a, b) => a.timestamp - b.timestamp).map(l => [l.cardId, l.rating]); }));
  const hard = ids.filter(([, r]) => r <= 2).map(([id]) => id);
  // one of the two difficult cards is suspended, the other is deleted, before the session ends: nothing is left to retry
  await p.evaluate(async ([a]) => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(x => x.id === a); await db.saveCards([{ ...c, suspended: true }]); }, [hard[0]]);
  await p.click('#endBtn'); await p.waitForSelector('.fin');
  const one = await p.$eval('#retryBtn', b => b.textContent.trim()).catch(() => null);
  ok(hard.length === 2 && one === 'Retry difficult cards · 1', `a difficult card suspended meanwhile is not counted ("${one}")`);
  await p.click('#retryBtn'); await p.waitForSelector('#showBtn');
  const left = await p.$eval('.rv-counts', e => e.textContent.replace(/\D+/g, ' ').trim().split(' ').map(Number).reduce((a, b) => a + b, 0));
  ok(left === 1, `and the session holds exactly that one card (${left})`);
  await p.context().close();
}
{
  const rateKey = async (p, k) => { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press(k); await p.waitForFunction(() => !document.querySelector('.rate')); await p.waitForSelector('#showBtn, .fin'); };
  const p = await open('modern');
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  await rateKey(p, '1');
  const id = await p.evaluate(async () => { const db = await import('./js/db.js'); return (await db.getAll('reviewLog'))[0].cardId; });
  await p.evaluate(async id => { const db = await import('./js/db.js'); await db.deleteCards([id]); }, id);
  const gone = await p.evaluate(async id => { const db = await import('./js/db.js'); return !(await db.getAll('cards')).some(c => c.id === id); }, id);
  await p.click('#endBtn'); await p.waitForSelector('.fin');
  ok(gone && await p.locator('#retryBtn').count() === 0, 'the only difficult card was deleted meanwhile: the button is hidden at 0');
  await p.context().close();
}

// ------------------------------------------------------------------ Shuffle cards leaves a close exam in order
{
  const order = async (examDays) => {
    const p = await open('modern');
    await p.evaluate(async days => {
      const db = await import('./js/db.js');
      const d = new Date(); d.setDate(d.getDate() + days);
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const deck = (await db.getDecks()).find(x => x.id === 'fx');
      await db.saveDeck({ ...deck, ...(days === null ? {} : { examDate: ds }) });
      await db.setSetting('shuffleCards', true);
      await db.setSetting('newPerDay', 20);
    }, examDays);
    await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
    const seen = [];
    for (let i = 0; i < 8; i++) { seen.push(+(await p.$eval('.flash-front', e => e.textContent)).replace(/\D/g, '')); await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3'); await p.waitForFunction(() => !document.querySelector('.rate')); await p.waitForSelector('#showBtn, .fin'); }
    await p.context().close();
    return seen;
  };
  const inOrder = a => a.every((v, i) => i === 0 || v > a[i - 1]);
  ok(inOrder(await order(2)), 'an exam in 2 days: Shuffle cards leaves the session in order');
  ok(inOrder(await order(0)), 'an exam today: in order too');
  ok(!inOrder(await order(30)), 'an exam 30 days away: shuffled');
}

// ------------------------------------------------------------------ Undo after a leech suspension restores the earlier ratings
{
  const p = await open('modern');
  await p.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now();
    await db.addDeckWithCards({ id: 'lc', name: 'Leech', color: '#3E63DD', created: 3 }, [{ id: 'lc0', deckId: 'lc', front: 'Leechy', back: 'Answer', tags: [], created: 1 }]);
    await db.setSetting('leechThreshold', 1); await db.setSetting('leechAction', 'suspend');
    await db.putMany('cardStates', [{ cardId: 'lc0', due: now - 86400000, stability: 5, difficulty: 5, elapsedDays: 3, scheduledDays: 5, learningSteps: 0, reps: 9, lapses: 0, state: 2, lastReview: now - 5 * 86400000 }]); });
  await p.goto(APP + '#/review/lc'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1');
  await p.waitForSelector('.fin');
  await p.click('#undoLast'); await p.waitForSelector('#showBtn');
  const card = await p.evaluate(async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(x => x.id === 'lc0'); return { s: !!c.suspended, leech: (c.tags || []).includes('leech') }; });
  ok(!card.s && !card.leech, 'Undo takes back the leech suspension and tag');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('2');   // Hard
  await p.waitForSelector('.fin');
  const retry = await p.$eval('#retryBtn', b => b.textContent.trim()).catch(() => null);
  ok(retry === 'Retry difficult cards · 1', `after Undo the card's ratings are exactly what was given since ("${retry}")`);
  await p.context().close();
}

// ------------------------------------------------------------------ the outcome row, the studied count and Undo agree after a suspension
{
  const stat = async p => ({ n: await p.$eval('.fin-sub', e => +e.textContent.match(/(\d+) card/)[1]), o: await p.$$eval('.fin-outcome .v', els => els.map(e => +e.textContent)) });   // [Remembered, Difficult, Forgotten]
  const seed = (p, threshold) => p.evaluate(async threshold => { const db = await import('./js/db.js'); const now = Date.now();
    await db.addDeckWithCards({ id: 'ob', name: 'Outcome', color: '#3E63DD', created: 3 }, [0, 1].map(i => ({ id: 'ob' + i, deckId: 'ob', front: 'Outcome ' + i, back: 'Answer', tags: [], created: i })));
    await db.setSetting('leechThreshold', threshold); await db.setSetting('leechAction', 'suspend');
    await db.putMany('cardStates', [0, 1].map(i => ({ cardId: 'ob' + i, due: now - 86400000 + i, stability: 5, difficulty: 5, elapsedDays: 3, scheduledDays: 5, learningSteps: 0, reps: 9, lapses: 0, state: 2, lastReview: now - 5 * 86400000 }))); }, threshold);
  // a leech that is suspended counts as studied and forgotten; Undo then takes it back out of both
  let p = await open('modern'); await seed(p, 1);
  await p.goto(APP + '#/review/ob'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1');       // Again: a leech, suspended
  await p.waitForFunction(() => !document.querySelector('.rate')); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3');
  await p.waitForSelector('.fin');
  let r = await stat(p);
  ok(r.n === 2 && r.o.join() === '1,0,1', `a suspended leech is studied and forgotten: ${r.n} cards, outcomes ${r.o}`);
  await p.click('#undoLast'); await p.waitForSelector('#showBtn'); await p.click('#endBtn'); await p.waitForSelector('.fin');
  r = await stat(p);
  ok(r.n === 1 && r.o.join() === '0,0,1', `after Undo of the last answer, the leech still counts: ${r.n} card, outcomes ${r.o}`);
  await p.context().close();
  // an answered card that is suspended by hand keeps its answer in both
  p = await open('modern'); await seed(p, 8);
  await p.goto(APP + '#/review/ob'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('1');       // Again (relearning, comes back)
  await p.waitForFunction(() => !document.querySelector('.rate')); await p.waitForSelector('#showBtn');
  const t = await p.$eval('.flash-front', e => e.textContent.trim());
  if (t === 'Outcome 0') { await p.keyboard.press('@'); } else { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press('3'); await p.waitForSelector('#showBtn, .fin'); if (await p.locator('#showBtn').count()) await p.keyboard.press('@'); }
  await p.waitForSelector('.fin');
  r = await stat(p);
  ok(r.o.reduce((a, b) => a + b, 0) === r.n, `outcomes add up to the cards studied after a manual suspension (${r.n} cards, outcomes ${r.o})`);
  ok(await p.locator('#retryBtn').count() === 0 || !(await p.$eval('#retryBtn', b => b.textContent)).includes('· 2'), 'the retry count leaves out the suspended card');
  await p.context().close();
}

// ------------------------------------------------------------------ the same grades and schedules as Original
async function session(ui) {
  const p = await open(ui);
  await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
  const seen = new Map(), plan = [3, 3, 1, 2, 4];
  for (let i = 0; i < 120; i++) {
    await p.waitForSelector('.flash-front, .fin, .screen-head h1');       // the next card, or the finish screen once it has drawn
    if (!(await p.locator('#showBtn').count())) break;
    const t = await p.$eval('.flash-front', e => e.textContent.trim());
    const n = seen.get(t) || 0; seen.set(t, n + 1);
    const rating = n === 0 ? plan[(+t.replace(/\D/g, '') - 1) % plan.length] : 3;
    await p.keyboard.press('Space'); await p.waitForSelector('.rate');
    const shown = await p.$$eval('.rate .mono', els => els.map(e => e.textContent).join(' '));
    if (n === 0) seen.set(t + '#int', shown);      // (a card's later intervals get a random few-percent fuzz, so only the first look is compared)
    await p.keyboard.press(String(rating));
    await p.waitForFunction(() => !document.querySelector('.rate'), null, { timeout: 4000 });
  }
  const out = await p.evaluate(async () => {
    const db = await import('./js/db.js');
    const logs = (await db.getAll('reviewLog')).sort((a, b) => a.timestamp - b.timestamp).map(l => [l.cardId, l.rating, l.state]);
    const states = (await db.getAll('cardStates')).sort((a, b) => a.cardId.localeCompare(b.cardId)).map(s => [s.cardId, s.state, s.reps, s.lapses, +(s.stability || 0).toFixed(4), +(s.difficulty || 0).toFixed(4), s.scheduledDays, s.learningSteps]);
    return { logs, states };
  });
  await p.context().close();
  return { ...out, seen: [...seen].filter(([k]) => k.includes('#int')) };
}
{
  const a = await session('original'), m = await session('modern');
  ok(a.logs.length >= 20 && JSON.stringify(a.logs) === JSON.stringify(m.logs), `a scripted session of ${a.logs.length} answers has the same cards, grades and states in Modern as in Original`);
  ok(JSON.stringify(a.states) === JSON.stringify(m.states), 'and the same saved schedules (state, reps, lapses, stability, difficulty, interval)');
  const ia = a.seen.map(x => x.join('=')), im = m.seen.map(x => x.join('='));
  ok(JSON.stringify(ia) === JSON.stringify(im), 'and the same next-interval labels on every rating button of a new card' + (JSON.stringify(ia) === JSON.stringify(im) ? '' : ` (${ia.filter((x, i) => x !== im[i]).slice(0, 2)} vs ${im.filter((x, i) => x !== ia[i]).slice(0, 2)})`));
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
