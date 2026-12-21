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
    await db.putMany('reviewLog', [{ cardId: 'parent0', timestamp: now - 45 * 86400000,
      source: 'anki', state: 2, rating: 3, correct: true, ms: 60000 }]);
    await db.putMany('reviewLog', Array.from({ length: 30 }, (_, i) => ({
      cardId: 'child0', timestamp: now - (i === 29 ? 10 * 86400000 : i * 60000),
      source: 'review', mode: 'flip', state: 2, rating: 3, correct: true, applied: true, ms: i === 29 ? 60000 : 3000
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
  const metrics = p.locator('.stats-metrics .metric');
  assert.deepEqual(await metrics.locator('h2').allTextContents(), ['Reviews', 'Retention', 'Study time', 'Current streak']);
  assert.deepEqual((await metrics.locator('.big').allTextContents()).slice(0, 3), ['30', '100%', '2m']);
  const streak = await p.textContent('.pc-streak .big');
  assert.equal(await p.isVisible('#sideStreak'), false);
  assert.equal(await p.locator('.stats-metrics > *').count(), 4);
  assert.equal(await p.locator('.stats-metrics .week, #planRest, .metric-details').count(), 0);
  assert.ok(await p.locator('.ret-detail').evaluate(e => e.classList.contains('sr-only')));
  await p.screenshot({ path: process.argv[2] + '/stats-tiles.png' });
  await p.click('[data-period="90"]');
  await p.waitForFunction(() => document.querySelector('.pc-reviews .big')?.textContent === '31');
  assert.equal(await p.textContent('.pc-time .big'), '3m');
  await p.click('#sDeckBtn');
  await p.click('.pick-row[data-id="child"]');
  await p.waitForFunction(() => document.querySelector('.pc-reviews .big')?.textContent === '30');
  assert.equal(await p.textContent('.pc-time .big'), '2m');
  assert.equal(await p.textContent('.pc-streak .big'), streak);
  await p.click('#sDeckBtn');
  await p.click('.pick-row[data-id=""]');
  await p.waitForFunction(() => document.querySelector('.pc-reviews .big')?.textContent === '31');
  await p.click('[data-period="7"]');
  await p.waitForFunction(() => document.querySelector('.pc-ret .big')?.textContent === '29 of 29');
  assert.equal(await p.textContent('.pc-reviews .big'), '29');
  assert.equal(await p.textContent('.pc-time .big'), '1m');
  assert.equal(await p.textContent('.pc-streak .big'), streak);
  await p.waitForSelector('#retSplit .rs-row');
  assert.match(await p.innerText('#retSplit'), /29 of 29 remembered/);
  await p.click('.mtile[data-card="child0"]');
  await p.waitForSelector('#mDetail .meta');
  assert.match(await p.innerText('#mDetail'), /Estimated stability under 21 days/);
  for (const width of [1440, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    await p.waitForSelector('.pc-ret');
    assert.equal(await metrics.evaluateAll(cards => new Set(cards.map(c => c.offsetLeft)).size), width >= 1024 ? 4 : 2);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.screenshot({ path: process.argv[2] + '/stats-' + width + '.png' });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.pc-ret, .rs-row, .stats-metrics .metric')].every(e => e.scrollWidth <= e.clientWidth + 1)), 'overflow at ' + width);
  }
  console.log('PASS 29 reviews show counts, 30 show percentage, no Stats overflow at desktop and phone widths');
} finally {
  await browser.close();
}
