// Keyboard and screen reader: after an action redraws the page the focus stays on something useful (it used to fall back to the top of the
// page), questions and results are read out, and buttons on a phone are big enough. Both styles.
import { chromium } from './pw.mjs';
const URL0 = 'http://localhost:8123/';
const ok = (cond, msg) => { console.log((cond ? 'PASS' : 'FAIL') + ' ' + msg); if (!cond) process.exitCode = 1; };
const b = await chromium.launch();
const errs = [];

for (const [ui, width, height] of [['modern', 390, 844], ['original', 1280, 900]]) {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: width < 800, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000); p.on('pageerror', e => errs.push(e.message));
  const say = (cond, msg) => ok(cond, `${ui}: ${msg}`);
  // Waits until what has the focus matches; on a miss, what has it instead is in the message.
  const focusOn = async (sel, msg) => {
    const got = await p.waitForFunction(s => document.activeElement?.matches(s), sel, { timeout: 5000 }).then(() => true, () => false);
    say(got, msg + (got ? '' : ` (the focus is on ${await p.evaluate(() => document.activeElement.outerHTML.slice(0, 90))})`));
  };
  const press = async sel => { await p.focus(sel); await p.keyboard.press('Enter'); };
  const go = async (hash, sel) => { await p.evaluate(h => { location.hash = h; }, hash); await p.waitForSelector(sel); };
  await p.goto(URL0 + '#/decks'); await p.waitForSelector('.deck, .empty');
  await p.evaluate(async ui => {
    const db = await import('./js/db.js'), now = Date.now(); await db.deleteDeck('sample');
    const cards = (deckId, n) => Array.from({ length: n }, (_, i) => ({ id: deckId + i, deckId, front: `Question ${deckId}${i}`, back: `Answer ${i}`, tags: [], created: now + i }));
    await db.addDeckWithCards({ id: 'd', name: 'Bio', color: '#46A758', created: now }, cards('d', 230));
    await db.addDeckWithCards({ id: 't', name: 'Typing', color: '#46A758', created: now + 1, typeAnswers: true }, cards('t', 3));
    await db.addDeckWithCards({ id: 's', name: 'Sub', parentId: 'd', color: '#46A758', created: now + 2 }, cards('s', 1));
    const theme = { ui, skin: 'violet', mode: 'light', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme)); await db.setSetting('theme', theme);
  }, ui);

  // ---------- studying ----------
  await p.goto(URL0 + '#/review/t'); await p.reload(); await p.waitForSelector('#typeIn');
  say(await p.evaluate(() => /Question t/.test(document.getElementById(document.querySelector('#typeIn').getAttribute('aria-describedby')).textContent)), 'the box for a typed answer is described by the question');
  await p.focus('#typeIn'); await p.click('#speakBtn'); await p.keyboard.type('x');
  say(await p.inputValue('#typeIn') === 'x', 'after Read aloud, typing still goes in the answer box');
  for (let i = 0; i < 3; i++) {
    await p.fill('#typeIn', `Answer ${i}`); await p.keyboard.press('Enter'); await p.waitForSelector('.rate'); await p.keyboard.press('4');
    await p.waitForFunction(() => !document.querySelector('.rate'));
  }
  await focusOn('h1', 'the end of a session puts the focus on its heading');
  await p.goto(URL0 + '#/play/d'); await p.waitForSelector('#startRound, #playStart, .mode'); 
  await p.evaluate(() => [...document.querySelectorAll('#screen button')].find(x => /^Start round/.test(x.textContent.trim())).click());
  await p.waitForSelector('#pCard'); await p.waitForSelector('#answers button, .opt');
  await p.locator('.opt').first().click(); await p.keyboard.press('Escape'); await p.waitForSelector('#endAsk:not([hidden]), #againBtn'); if (!await p.locator('#againBtn').count()) await p.keyboard.press('Escape');
  await focusOn('#againBtn[aria-describedby="resTitle"]', 'Play again is described by the result');
  say(/^Round over\. Grade [SABCD], [01] of 1 right$/.test(await p.textContent('h1#resTitle')), 'the heading of the results says the grade and the score');

  // ---------- the card list and a card ----------
  await go('#/deck/d', '.crow-btn');
  const shown = await p.locator('.crow').count();
  await press('#brMore'); await p.waitForFunction(n => document.querySelectorAll('.crow').length > n, shown);
  say(await p.evaluate(() => [...document.querySelectorAll('.crow-btn')].indexOf(document.activeElement)) === shown, 'Show more goes on at the first new card');
  await p.evaluate(() => document.querySelector('.crow-btn').focus()); await p.keyboard.press('Enter'); await p.waitForSelector('#ceForm');
  const id = await p.evaluate(() => document.querySelector('.crow').dataset.id), next = await p.evaluate(() => document.querySelectorAll('.crow')[1].dataset.id);
  await p.evaluate(() => { for (let d = document.querySelector('[data-act=suspend]'); d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; else if (d.hidden) d.hidden = false; });
  await press('#sheet [data-act="suspend"]'); await p.waitForFunction(() => /Unsuspend/.test(document.querySelector('#sheet [data-act=suspend]')?.textContent));
  await focusOn('#sheet [data-act="suspend"]', 'Suspend keeps the focus');
  await p.evaluate(() => { for (let d = document.querySelector('[data-act=delete]'); d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; else if (d.hidden) d.hidden = false; });
  await press('#sheet [data-act="delete"]');
  await focusOn('[role="alertdialog"] #cfNo', 'Delete puts the focus in its question');
  say(await p.evaluate(() => /Delete this card/.test(document.getElementById(document.querySelector('[role=alertdialog]').getAttribute('aria-labelledby')).textContent)), 'and the question has its text as its name');
  await p.keyboard.press('Enter');
  await focusOn('[data-act="delete"]', 'Cancel goes back to Delete');
  await p.keyboard.press('Enter'); await press('#cfYes');
  await focusOn(`.crow[data-id="${next}"] .crow-btn`, 'after deleting, the next card has the focus');
  await press('#toast .toast-link');
  await focusOn(`.crow[data-id="${id}"] .crow-btn`, 'after Undo, the card that came back');
  // A suspended card you kept forgetting: after Save changes the app still asks whether to put it back.
  await p.evaluate(async id => { const db = await import('./js/db.js'); await db.changeCards([id], c => ({ ...c, tags: ['leech'], suspended: true })); }, id);
  await go('#/decks', '#deckSearch'); await go('#/deck/d', '.crow-btn');
  await p.locator(`.crow[data-id="${id}"] .crow-btn`).click(); await p.waitForSelector('#ceForm'); await p.fill('#ceTags', 'leech, fixed'); await press('#sheet button[type="submit"]');
  await focusOn('[role="alertdialog"] #cfNo', 'saving a suspended card you kept forgetting asks to put it back');
  say(/Put this card back/.test(await p.textContent('#ceConfirm')), 'with that question');
  await p.click('#cfNo'); await p.click('.sheet-x');

  // ---------- other screens ----------
  if (ui === 'modern') {
    const low = await p.evaluate(() => [...document.querySelectorAll('.dw-head .head-actions .btn, .subdeck')].filter(x => x.offsetHeight && x.offsetHeight < 44).map(x => x.textContent.trim()));
    say(!low.length, 'buttons at the top of a deck are 44px high ' + low);
  }
  await go('#/decks', '#deckSearch');
  if (ui === 'modern') {
    const low = await p.evaluate(() => [...document.querySelectorAll('.deck-sort button, .head-actions .btn')].filter(x => x.offsetHeight && x.offsetHeight < 44).map(x => x.textContent.trim()));
    say(!low.length, 'and on Decks ' + low);
  }
  await p.fill('#deckSearch', 'zzzz');
  say(await p.waitForFunction(() => /No decks or cards match/.test(document.querySelector('#deckNoneLive[role=status]').textContent)).then(() => true, () => false), 'a search without results is read out');
  await p.fill('#deckSearch', '');
  await go('#/settings', '#skins button');
  await p.evaluate(() => { for (let d = document.querySelector('#skins'); d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; });
  await p.locator('#skins button').nth(2).focus(); await p.keyboard.press('Enter');
  await focusOn('#skins button[aria-pressed="true"]', 'a colour keeps the focus when it is picked');
  say(await p.$eval('#skins', x => x.querySelector('[aria-pressed="true"]')?.dataset.skin === document.documentElement.dataset.skin), 'and is marked as the chosen one');
  await p.evaluate(() => { for (let d = document.querySelector('.file-btn input'); d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; });
  await p.keyboard.press('Tab'); await p.focus('.file-btn input');
  say(await p.$eval('.file-btn', x => getComputedStyle(x).outlineStyle) === 'solid', 'Import backup shows the focus');
  await go('#/import', '#pasteBox'); await p.fill('#pasteBox', 'one - uno\ntwo - dos\nthree - tres'); await p.waitForSelector('#plist [data-del]');
  await p.evaluate(() => document.querySelectorAll('#plist [data-del]')[1].focus()); await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelectorAll('#plist [data-del]').length === 2);
  say(await p.evaluate(() => [...document.querySelectorAll('#plist [data-del]')].indexOf(document.activeElement)) === 1, 'deleting a row of an import goes on at the next row');
  await ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close();
