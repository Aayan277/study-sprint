// Modern style (Beta): short cards stay stacked (every sample-deck card, at laptop sizes).
// Run with: node tests/browser/run.mjs review-modern-short
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const THEME = ui => ({ ui, skin: 'violet', mode: 'dark', oled: false });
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

{
  const settle = async p => { await p.waitForFunction(() => !document.getElementById('flash').getAnimations({ subtree: true }).some(x => x.playState !== 'finished' && x.effect.getComputedTiming().endTime !== Infinity), null, { timeout: 4000 }); await p.waitForTimeout(300); };
  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1380, height: 973 }]) {
    const p = await open('modern', vp);
    const cards = await p.evaluate(async () => {
      const db = await import('./js/db.js'); const { SAMPLE_DECK } = await import('./js/sample.js');
      const list = SAMPLE_DECK.cards.map(([front, back], i) => ({ id: 'sh' + i, deckId: 'sh' + i, front, back, tags: [], created: 1 }));
      for (const c of list) await db.addDeckWithCards({ id: c.deckId, name: c.deckId, color: '#46A758', created: 10 }, [c]);
      return list.map(c => c.deckId);
    });
    const split = [];
    for (const d of cards) {
      await p.goto(APP + '#/review/' + d); await p.waitForSelector('#showBtn'); await p.waitForTimeout(120);
      await p.keyboard.press('Space'); await p.waitForSelector('.rate'); await settle(p);
      if (await p.$eval('#flash', c => c.classList.contains('split'))) split.push(d);
    }
    ok(!split.length, `every short sample card stays stacked at ${vp.width}x${vp.height} (split: ${split.join(', ') || 'none'})`);
    await p.context().close();
  }
}
// line breaks: they only split a card with real length (moved from e2e-review-modern-size, which is near the 5 minute limit)
{
  const p = await open('modern', { width: 1380, height: 973 });
  const cases = [
    ['食べる', 'たべる\nverb (ichidan)\nto eat\n例: ご飯を食べる', false, 'a short Japanese card with helper lines'],
    ['Short question', Array.from({ length: 4 }, (_, i) => `Line ${i + 1}: a longer explanation of the point`).join('\n'), true, 'four answer lines with real length (over 120 characters)'],
    ['A first line of a longer question stem\nand a second line that carries on', 'Answer', true, 'a multiline question over 60 characters'],
  ];
  await p.evaluate(async cases => { const db = await import('./js/db.js'); for (const [i, [front, back]] of cases.entries()) await db.addDeckWithCards({ id: 'lb' + i, name: 'lb' + i, color: '#46A758', created: 10 }, [{ id: 'lb' + i + 'c', deckId: 'lb' + i, front, back, tags: [], created: 1 }]); }, cases);
  for (const [i, [, , want, msg]] of cases.entries()) {
    await p.goto(APP + '#/review/lb' + i); await p.waitForSelector('#showBtn'); await p.waitForTimeout(120);
    await p.keyboard.press('Space'); await p.waitForSelector('.rate');
    await p.waitForFunction(() => !document.getElementById('flash').getAnimations({ subtree: true }).some(x => x.playState !== 'finished' && x.effect.getComputedTiming().endTime !== Infinity), null, { timeout: 4000 }); await p.waitForTimeout(300);
    const got = await p.$eval('#flash', c => c.classList.contains('split'));
    ok(got === want, `${msg} ${want ? 'splits' : 'stays stacked'} (split ${got})`);
  }
  await p.context().close();
}
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
