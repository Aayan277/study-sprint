// Modern style (Beta): short cards stay stacked. The owner saw a deck of short cards open side by side (the overflow check measured each
// half of the card, which can be a few px over while the whole card fits). Every sample-deck card, at laptop sizes.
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
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
