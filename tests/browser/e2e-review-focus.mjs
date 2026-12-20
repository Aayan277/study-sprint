// Review "Focus" layout: on a computer the sidebar steps away while a round is open and comes back when it closes;
// the End button still leaves the round; nothing hidden can take keyboard focus; Modern does the same (its own focused Review); Play and phones are not changed by it.
// Run with: node tests/browser/run.mjs review-focus
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const URL = 'http://localhost:8123/';
const DESK = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const open = async (vp, ui = 'original') => {
  const ctx = await browser.newContext({ ...vp, colorScheme: 'dark', serviceWorkers: 'block', reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  await p.goto(URL + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async ui => {
    const t = await import('./js/themes.js'); const db = await import('./js/db.js');
    await db.setSetting('theme', t.applyTheme({ ui, skin: 'violet', mode: 'dark', oled: false })); await db.setSetting('whatsNewSeen', '999');
  }, ui);
  if (ui === 'modern') await p.waitForFunction(() => document.documentElement.getAttribute('data-ui') === 'modern' && document.getElementById('modernCss')?.sheet);
  await p.goto(URL + '#/review'); await p.reload(); await p.waitForSelector('#startBtn');
  return p;
};
const shown = (p, sel) => p.$eval(sel, e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).catch(() => false);

// Computer, Original style
{
  const p = await open(DESK);
  ok(await shown(p, '.tabs') && await shown(p, '.top'), 'desktop: the sidebar is there before the round starts');
  await p.click('#startBtn'); await p.waitForSelector('#showBtn');
  ok(!(await shown(p, '.tabs')) && !(await shown(p, '.top')), 'desktop: the sidebar is hidden while a round is open');
  const left = await p.$eval('main', m => m.getBoundingClientRect().left);
  ok(left < 100, `desktop: the card area uses the freed width (main starts at ${left}px)`);
  const hiddenFocusable = await p.evaluate(() => [...document.querySelectorAll('.tabs a, .tabs button, .top a, .top button')].filter(e => e.offsetParent !== null).length);
  ok(hiddenFocusable === 0, 'desktop: nothing in the hidden sidebar can take keyboard focus');
  for (let i = 0; i < 12; i++) await p.keyboard.press('Tab');
  const inSidebar = await p.evaluate(() => !!document.activeElement?.closest('.tabs,.top'));
  ok(!inSidebar, 'desktop: Tab never lands in the hidden sidebar');
  const endName = await p.$eval('#endBtn', b => b.textContent.trim()).catch(() => null);
  ok(endName === 'End', 'desktop: the End button is in the round header');
  await p.click('#endBtn');
  await p.waitForFunction(() => !document.body.classList.contains('focus') || document.querySelector('.modal,dialog[open]') || location.hash !== '#/review');
  const dlg = await p.$('dialog[open] .btn.primary, dialog[open] .btn.danger');
  if (dlg) { await dlg.click().catch(() => {}); }
  await p.waitForFunction(() => !document.body.classList.contains('focus'), null, { timeout: 5000 }).catch(() => {});
  ok(await shown(p, '.tabs') && await shown(p, '.top'), 'desktop: the sidebar is back once the round has ended');
}
// Computer, Modern: the sidebar steps away during a round too (its focused Review), and is back when the round ends
{
  const p = await open(DESK, 'modern');
  await p.click('#startBtn'); await p.waitForSelector('#showBtn');
  ok(!(await shown(p, '.tabs')) && !(await shown(p, '.top')), 'Modern desktop: the sidebar steps away during a round');
  ok(await p.$eval('#endBtn', b => b.textContent.trim()) === 'End', 'Modern desktop: the End button is in the round header');
  await p.click('#endBtn'); await p.waitForFunction(() => !document.body.classList.contains('focus'), null, { timeout: 5000 });
  ok(!(await shown(p, '.tabs')) && !(await shown(p, '.top')) && await shown(p, '#finExit'), 'Modern desktop: the finish screen is focused too (no main navigation), with Exit');
  await p.click('#finExit'); await p.waitForFunction(() => location.hash === '#/today');
  ok(await shown(p, '.tabs') && await shown(p, '.top'), 'Modern desktop: the navigation is back after Exit');
}
// Phone: the tab bar is hidden during a round as before, and the cards are not smaller
{
  const p = await open(PHONE);
  await p.click('#startBtn'); await p.waitForSelector('#showBtn');
  ok(!(await shown(p, '.tabs')), 'phone: the tab bar is hidden during a round');
  const h = await p.$eval('#showBtn', b => b.getBoundingClientRect().height);
  ok(h >= 64, `phone: Show answer is at least 64px tall (${h})`);
}
// A tall card (long front, long back with the recap): the deck label never sits on the first line of content
for (const [name, vp] of [['phone', PHONE], ['desktop', DESK]]) {
  const p = await open(vp);
  await p.evaluate(async () => {
    const db = await import('./js/db.js'); const w = n => Array.from({ length: n }, (_, i) => 'word' + i).join(' ');
    await db.saveCards((await db.getAll('cards')).map(c => ({ ...c, front: w(110), back: w(160) })));
  });
  await p.reload(); await p.waitForSelector('#startBtn'); await p.click('#startBtn'); await p.waitForSelector('#showBtn');
  const clear = (face, first) => p.evaluate(([f, s]) => {
    const r = a => document.querySelector(f + ' ' + a).getBoundingClientRect(), d = r('.flash-deck'), c = r(s);
    return d.bottom <= c.top + 0.5 || d.right <= c.left || c.right <= d.left;
  }, [face, first]);
  ok(await clear('.rv-front', '.flash-front'), name + ': tall front: the deck label does not overlap the first line');
  await p.click('#showBtn'); await p.waitForSelector('.rv-back:not([hidden]) .flash-recap');
  ok(await clear('.rv-back', '.flash-recap'), name + ': tall back: the deck label does not overlap the recap');
}
// Short cards stay centred: a short front, and a cloze back with no recap (the space above and below the answer matches)
for (const [name, vp] of [['phone', PHONE], ['desktop', DESK]]) {
  const p = await open(vp);
  await p.evaluate(async () => {
    const db = await import('./js/db.js'), cz = await import('./js/cloze.js');
    await db.addDeckWithCards({ id: 'd-short', name: 'Short', color: '#3E63DD', created: 1 }, [{ id: 'sh1', deckId: 'd-short', front: 'Q', back: 'A', tags: [], created: 1 }]);
    await db.saveDeck({ id: 'd-cz', name: 'Cz', color: '#3E63DD', created: 2 });
    await db.saveNote(cz.planNoteSave([], 'The {{c1::mitochondria}} makes ATP'), { deckId: 'd-cz', noteId: 'n-cz', tags: [] });
  });
  const go = async id => { await p.goto(URL + '#/review/' + id); await p.waitForSelector('#flash'); await p.waitForTimeout(450); };
  const gap = (face, sel) => p.evaluate(([f, s]) => {
    const fr = document.querySelector(f).getBoundingClientRect(), cs = getComputedStyle(document.querySelector(f)), c = document.querySelector(f + ' ' + s).getBoundingClientRect();
    return [c.top - fr.top - parseFloat(cs.paddingTop), fr.bottom - c.bottom - parseFloat(cs.paddingBottom)];
  }, [face, sel]);
  await go('d-short');
  const [fa, fb] = await gap('.rv-front', '.flash-front');
  // (round 3: the question sits a little above the middle, where it stays when the answer shows)
  ok(fa > 20 && fa < fb, `${name}: a short front sits a little above the middle (above ${fa.toFixed(0)}px, below ${fb.toFixed(0)}px of free space)`);
  await go('d-cz'); await p.keyboard.press('Space'); await p.waitForSelector('.rv-back:not([inert])'); await p.waitForTimeout(450);
  const [a, b] = await gap('.rv-back', '.flash-ans');
  ok(a > 20 && a < b, `${name}: a cloze back with no recap starts where the question did, a little above the middle (above ${a.toFixed(0)}px, below ${b.toFixed(0)}px)`);
}
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
await browser.close();
