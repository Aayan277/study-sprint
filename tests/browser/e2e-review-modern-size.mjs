// Modern style (Beta), issue #117: automatic review sizing (short, long, short; default and reduced motion; five sizes and the phone) and the finish screen's skin colours.
// (Split from e2e-review-modern.mjs, which is near the runner's 5 minute limit.)
// Original header follows:
//  - layout: no sidebar, 1080px column, Show answer 440x58, four equal rating buttons that never move, the card keeps its height
//  - Good has no default glow; hover waits for a real pointer move after the reveal; keys work in the same instant as the reveal
//  - every card action is reachable (Scratchpad, Edit, card actions, read aloud) with its key (E I - @ D Z)
//  - a long card: side by side on a wide screen with a "More below" cue, stacked on a narrow one, the last line never covered
//  - the finish screen: session time, "Retry difficult cards" through the real launcher
//  - a scripted session in Modern gives the same grades and schedules as in Original
// Run with: node tests/browser/run.mjs review-modern-size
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


// ------------------------------------------------------------------ automatic sizing: short, then long, then short (#117)
{
  const settle = async p => { await p.waitForFunction(() => !document.getElementById('flash').getAnimations({ subtree: true }).some(x => x.playState !== 'finished' && x.effect.getComputedTiming().endTime !== Infinity), null, { timeout: 4000 }); await p.waitForTimeout(300); };
  const state = p => p.evaluate(() => {
    const c = document.getElementById('flash'), b = c.querySelector('.rv-back');
    const panes = [b, ...b.querySelectorAll(':scope > .flash-recap, :scope > .flash-ans')];
    const sc = panes.find(e => e.scrollHeight > e.clientHeight + 1);
    let scrolls = null;
    if (sc) { const was = sc.scrollTop; sc.scrollTop = was + 40; scrolls = sc.scrollTop > was; sc.scrollTop = was; }
    return { split: c.classList.contains('split'), overflow: !!sc, scrolls, w: c.clientWidth, doc: document.documentElement.scrollWidth <= innerWidth };
  });
  const sizes = [['987x914', 987, 914], ['1280x720', 1280, 720], ['1440x900', 1440, 900], ['1920x1080', 1920, 1080], ['800x700 (below the split)', 800, 700], ['390x844 (phone)', 390, 844]];
  for (const motion of ['no-preference', 'reduce']) {
    let p = null;
    for (const [label, width, height] of sizes) {
      const phone = width < 500;
      if (!p || phone) { await p?.context().close(); p = await open('modern', { width, height }, phone, { reducedMotion: motion }); await seedLong(p); }
      else await p.setViewportSize({ width, height });
      let first = true;
      const T = `${label}, ${motion} motion`, wide = width >= 900;
      const reveal = async deck => { if (first) await p.reload(); first = false; await p.goto(APP + '#/review/' + deck); await p.waitForSelector('#showBtn', ); await p.waitForTimeout(150); await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await settle(p); return state(p); };
      for (const [step, deck] of [['short', 'fx'], ['long', 'lg'], ['short again', 'fx']]) {
        const s = await reveal(deck);
        if (deck === 'fx') ok(!s.split && !s.overflow, `${T}: ${step} card stays stacked and fits with nothing to scroll (split ${s.split}, overflow ${s.overflow})`);
        else ok(s.split === wide && s.overflow && s.scrolls && s.doc, `${T}: ${step} card ${wide ? 'splits' : 'stacks'} and a pane really scrolls (split ${s.split}, overflow ${s.overflow}, scrolls ${s.scrolls}, card width ${s.w})`);
      }
    }
    await p.context().close();
  }
}

// ------------------------------------------------------------------ the split is measured again after Undo and after Large card text (#117)
{
  const p = await open('modern', { width: 1280, height: 720 });
  await p.evaluate(async ({ q, a }) => {
    const db = await import('./js/db.js');
    await db.addDeckWithCards({ id: 'u2', name: 'Two long', color: '#46A758', created: 3 }, [0, 1].map(i => ({ id: 'u2' + i, deckId: 'u2', front: q + ' (' + i + ')', back: a, tags: [], created: i })));
  }, { q: LONG_Q, a: LONG_A });
  const flippedOn = pg => pg.evaluate(() => { const c = document.getElementById('flash'); return { split: c.classList.contains('split'), flipped: c.classList.contains('flipped') }; });
  await p.goto(APP + '#/review/u2'); await p.waitForSelector('#showBtn');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(300);
  ok((await flippedOn(p)).split, 'Undo: the first long card is split');
  await p.keyboard.press('3'); await p.waitForFunction(() => document.querySelector('#showBtn')); await p.waitForTimeout(300);
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(300);
  ok((await flippedOn(p)).split, 'Undo: the second long card is split');
  await p.click('#undoBtn'); await p.waitForSelector('#showBtn'); await p.waitForTimeout(300);
  let f = await flippedOn(p);
  ok(!f.split && !f.flipped, 'Undo: the card that comes back is on its question and not split');
  await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.waitForTimeout(300);
  ok((await flippedOn(p)).split, 'Undo: flipping the card that came back splits it again');
  await p.context().close();

  // Large card text: a card that fits stacked at the normal size splits once the text is larger, and stacks again when it is turned off
  const p2 = await open('modern', { width: 1280, height: 720 });
  const fits = async n => {
    await p2.evaluate(async n => {
      const db = await import('./js/db.js');
      for (const d of await db.getDecks()) if (d.id === 'mid') await db.deleteDeck('mid');
      await db.addDeckWithCards({ id: 'mid', name: 'Mid', color: '#46A758', created: 4 }, [{ id: 'mid0', deckId: 'mid', front: 'Which points belong to the list?', back: Array.from({ length: n }, (_, i) => `Point ${i + 1}: a short line of the answer`).join('\n'), tags: [], created: 1 }]);
    }, n);
    await p2.goto(APP + '#/decks'); await p2.waitForSelector('.deck'); await p2.goto(APP + '#/review/mid'); await p2.waitForSelector('#showBtn'); await p2.keyboard.press('Space'); await p2.waitForSelector('.rate'); await p2.waitForTimeout(400);
    return p2.evaluate(() => { const c = document.getElementById('flash'), b = c.querySelector('.rv-back'); return { split: c.classList.contains('split'), over: b.scrollHeight > b.clientHeight + 1 }; });
  };
  let n = 3, s0 = await fits(n);
  while (!s0.split && !s0.over && n < 14) { n++; s0 = await fits(n); }
  // one line fewer than the first size that overflows: it fits stacked at the normal size
  s0 = await fits(n - 1);
  ok(!s0.split && !s0.over, `Large card text: ${n - 1} answer lines fit stacked at the normal size`);
  await p2.evaluate(() => { document.documentElement.dataset.cardText = 'large'; });
  await p2.waitForFunction(() => document.getElementById('flash').classList.contains('split'), null, { timeout: 4000 }).catch(() => {});
  f = await flippedOn(p2);
  ok(f.split, 'Large card text: turning it on while the card is open splits it (measured again)');
  await p2.evaluate(() => { delete document.documentElement.dataset.cardText; });
  await p2.waitForFunction(() => !document.getElementById('flash').classList.contains('split'), null, { timeout: 4000 }).catch(() => {});
  f = await flippedOn(p2);
  ok(!f.split, 'Large card text: turning it off stacks the card again');
  await p2.context().close();
}

// ------------------------------------------------------------------ the finish screen's colours follow the skin (#117)
{
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const hex = rgb => '#' + rgb.match(/\d+/g).slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('');
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  for (const mode of ['dark', 'light']) {
    const p = await open('modern', { width: 1440, height: 900 }, false, { theme: { skin: 'forest', mode } });
    await p.goto(APP + '#/review/fx'); await p.waitForSelector('#showBtn');
    for (const k of ['3', '3']) { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await p.keyboard.press(k); await p.waitForFunction(() => !document.querySelector('.rate')); }
    await p.click('#endBtn'); await p.waitForSelector('.fin'); await p.waitForTimeout(1200);
    const c = await p.evaluate(() => {
      const rs = getComputedStyle(document.documentElement), g = s => getComputedStyle(document.querySelector(s)).color;
      return { ico: g('.fin-ico'), ok: g('.fin-outcome .o-ok .v'), acc: g('.fin .stats4 .v'), accent: rs.getPropertyValue('--accent-text').trim(), neu: rs.getPropertyValue('--m-new').trim(), panel: rs.getPropertyValue('--m-panel-a').trim(),
        inside: document.querySelector('.fin-card .finish-next') !== null, rail: document.querySelector('.fin-counts').getBoundingClientRect(), card: document.querySelector('.fin-card').getBoundingClientRect() };
    });
    ok(hex(c.ico) === c.accent.toLowerCase() && hex(c.ok) === c.accent.toLowerCase(), `Forest ${mode}: the check and Remembered use the skin's accent (${hex(c.ico)}), not the New-card colour (${c.neu})`);
    ok(hex(c.acc) !== c.neu.toLowerCase() && hex(c.acc) !== hex(c.ok), `Forest ${mode}: accuracy is neutral, not New or success (${hex(c.acc)})`);
    ok(ratio(hex(c.ok), c.panel) >= 4.5, `Forest ${mode}: Remembered contrast on the card is ${ratio(hex(c.ok), c.panel).toFixed(2)}`);
    ok(c.inside && c.card.width >= 700 && c.card.width <= 750, `Forest ${mode}: the streak sits inside a ${Math.round(c.card.width)}px card`);
    ok(Math.abs(c.rail.x - c.card.x) <= 2 && Math.abs(c.rail.right - c.card.right) <= 2, `Forest ${mode}: the progress rail lines up with the summary card (${Math.round(c.rail.x)}-${Math.round(c.rail.right)} vs ${Math.round(c.card.x)}-${Math.round(c.card.right)})`);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/finish-forest-${mode}.png` });
    await p.context().close();
  }
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
