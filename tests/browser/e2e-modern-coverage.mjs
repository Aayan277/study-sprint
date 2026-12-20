// Run with node tests/browser/run.mjs modern-coverage
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  p.setDefaultTimeout(6000);
  await p.route(/supabase\.co/, r => r.abort());
  await p.goto('http://localhost:8123/#/decks');
  await p.waitForSelector('main');
  await p.evaluate(async () => {
    const db = await import('./js/db.js');
    const theme = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    const now = Date.now();
    for (const id of ['parent', 'child']) {
      await db.addDeckWithCards({ id, name: id, parentId: id === 'child' ? 'parent' : null, color: '#46A758', created: now },
        [0, 1].map(i => ({ id: id + i, deckId: id, front: 'Q', back: 'A', tags: [], created: i })));
    }
    await db.putStates([1, 2, 3].map((state, i) => ({
      cardId: ['parent0','child0','child1'][i], state, due: now + 60000,
      lastReview: now - 60000, stability: 3, difficulty: 5, reps: 1, lapses: 0, updatedAt: now
    })));
    await db.putMany('reviewLog', Array.from({ length: 30 }, (_, i) => ({
      cardId: 'child0', timestamp: now - (i === 29 ? 10 * 86400000 : i * 60000),
      source: 'review', mode: 'flip', state: 2, rating: 3, correct: true, applied: true, ms: 3000
    })));
  });
  await p.reload();
  await p.waitForSelector('.md-head');
  assert.match(await p.innerText('.md-head'), /Seen/i);
  assert.equal(await p.innerText('.md-row:has([data-open="parent"]) .md-mast b'), '75%');
  await p.waitForSelector('[aria-label="parent: 3 of 4 cards seen"]');
  await p.goto('http://localhost:8123/#/today');
  await p.waitForSelector('.mt-thead');
  assert.match(await p.innerText('.mt-thead'), /Seen/i);
  assert.equal(await p.innerText('.mt-row [aria-label="parent: 3 of 4 cards seen"] b'), '75%');
  console.log('PASS Today and Decks agree on learning, relearning, young and unseen cards across subdecks');
  await p.goto('http://localhost:8123/#/stats');
  await p.waitForSelector('.pc-ret .big');
  assert.equal(await p.textContent('.pc-ret .big'), '100%');
  await p.click('[data-period="7"]');
  await p.waitForFunction(() => document.querySelector('.pc-ret .big')?.textContent === '29 of 29');
  await p.waitForSelector('#retSplit .rs-row');
  assert.match(await p.innerText('#retSplit'), /29 of 29 remembered/);
  await p.click('.mtile[data-card="child0"]');
  await p.waitForSelector('#mDetail .meta');
  assert.match(await p.innerText('#mDetail'), /Estimated stability under 21 days/);
  for (const width of [1440, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    await p.waitForSelector('.pc-ret');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.pc-ret, .rs-row')].every(e => e.scrollWidth <= e.clientWidth + 1)), 'overflow at ' + width);
  }
  console.log('PASS 29 reviews show counts, 30 show percentage, no Stats overflow at desktop and phone widths');
} finally {
  await browser.close();
}
