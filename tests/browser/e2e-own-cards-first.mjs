// The sample deck makes way for your own cards everywhere the day's cards are counted, and comes back once it has been studied.
// And the numbers after a session that ends half learned: Due tomorrow, the ring and the forecast.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const URL = 'http://localhost:8123/';
const browser = await chromium.launch();
try {
  for (const [ui, mode, width] of [['modern', 'light', 1366], ['modern', 'dark', 390], ['original', 'light', 390], ['original', 'dark', 1024]]) {
    const p = await browser.newPage({ viewport: { width, height: 820 }, deviceScaleFactor: 1 });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const start = async () => +(await p.getAttribute('#startBtn', 'aria-label')).match(/(\d+) cards?/)[1];
    const names = () => p.$$eval('.tdeck', rows => rows.map(r => r.querySelector('.md-title, .td-name').textContent));
    const badge = () => p.$eval('[data-nav-count], .tab[aria-current=page] .count, .sb-count', b => b.textContent).catch(() => null);
    const shot = async name => {
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' fits the width');
      await p.screenshot({ path: `${process.argv[2]}/own-${name}-${ui}-${mode}-${width}.png` });
    };
    await p.goto(URL + '#/decks');
    await p.waitForSelector('.deck');
    await p.evaluate(async ({ ui, mode }) => {
      const db = await import('./js/db.js');
      const theme = { ui, skin: 'violet', mode, oled: false };
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
    }, { ui, mode });
    // ---------- only the sample: it is what there is to study ----------
    await p.goto(URL + '#/today');
    await p.reload();
    await p.waitForSelector('#startBtn');
    assert.equal(await start(), 12);
    // ---------- with own cards, "all decks" is your own ----------
    await p.evaluate(async () => {
      const db = await import('./js/db.js');
      await db.addDeckWithCards({ id: 'mine', name: 'Biology', color: '#46A758', created: Date.now() },
        [1, 2, 3].map(i => ({ id: 'm' + i, deckId: 'mine', front: 'Mine ' + i, back: 'Answer ' + i, tags: [], created: i })));
    });
    await p.reload();
    await p.waitForSelector('#startBtn');
    assert.equal(await start(), 3);
    assert.deepEqual(await names(), ['Biology']);
    if (await badge() !== null) assert.equal(+(await badge()), 3);
    await shot('today');
    await p.goto(URL + '#/decks');
    await p.waitForSelector('.deck, [data-open="sample"]');
    assert.ok((await p.innerText('main')).includes('Sample deck'));           // still in Decks
    // ---------- three new cards answered once: half learned ----------
    await p.goto(URL + '#/today');
    await p.click('#startBtn');
    for (let i = 0; i < 3; i++) {
      await p.click('#showBtn');
      assert.match(await p.innerText('#flash'), /Mine \d/);
      await p.click(i ? '.rate.r3' : '.rate.r1');                             // the first one is forgotten
      if (i < 2) await p.waitForSelector('#showBtn');
    }
    await p.waitForTimeout(300);
    if (await p.isVisible('#endBtn').catch(() => false)) await p.click('#endBtn');
    await p.waitForSelector('.finish-next');
    assert.equal(await p.locator('.stats4 > div').filter({ hasText: 'Due tomorrow' }).locator('.v').textContent(), '3');
    await shot('finish');
    await p.goto(URL + '#/today');
    await p.waitForSelector('#startBtn');
    const [len, circ] = (await p.getAttribute('.today-hero .ring-fg, .mt-progress .ring-fg', 'stroke-dasharray')).split(' ').map(Number);
    assert.ok(Math.abs(len / circ - 1 / 3) < .01, 'two of three cards are half way: ' + len / circ);
    if (ui === 'modern') {
      // The forecast counts each card once, as Stats does.
      assert.deepEqual((await p.$$eval('.mf-n', n => n.map(x => +x.textContent))).slice(0, 2), [3, 0]);
      assert.match(await p.innerText('.mf-sub'), /^3 cards due/);
      await p.waitForFunction(() => document.querySelector('.mt-progress .ring-in b').textContent === '33%');
    }
    await shot('after');
    // ---------- choosing it still works, and someone who has studied it keeps it ----------
    await p.evaluate(async () => { const db = await import('./js/db.js'); await db.setSetting('reviewDecks', ['sample']); });
    await p.reload();
    await p.waitForSelector('#startBtn');
    assert.equal(await start(), 12);
    assert.deepEqual((await names()).sort(), ['Biology', 'Sample deck']);
    await p.evaluate(async () => {
      const db = await import('./js/db.js');
      await db.setSetting('reviewDecks', []);
      await db.putStates([0, 1, 2, 3].map(i => ({ cardId: 'sample-' + i, state: 2, reps: 3, lapses: 0, stability: 3, difficulty: 5, lastReview: Date.now() - 5 * 86400000, due: Date.now() - 86400000 })));
    });
    await p.reload();
    await p.waitForSelector('#startBtn');
    assert.equal(await start(), 15);
    assert.deepEqual((await names()).sort(), ['Biology', 'Sample deck']);
    assert.deepEqual(errors, []);
    console.log('PASS', ui, mode, width, 'own cards first, Due tomorrow, ring and forecast');
    await p.close();
  }
} finally { await browser.close(); }
