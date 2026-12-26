import assert from 'node:assert/strict';
import { realChromium } from './pw.mjs';

const browser = await realChromium.launch();
const url = 'http://localhost:8123/';
try {
  for (const ui of ['modern', 'original']) for (const mode of ['light', 'dark']) {
    const width = mode === 'light' ? 390 : 1280;
    const p = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width === 390, serviceWorkers: 'block' });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', err => errors.push(err.message));
    await p.goto(url);
    await p.waitForSelector('#wlTry');
    await p.evaluate(async theme => {
      const db = await import('./js/db.js');
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
    }, { ui, mode, skin: 'violet', oled: false });
    await p.reload();
    await p.waitForSelector('#wlTry');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('#wlTry');
    await p.waitForSelector('.guide #showBtn');
    await p.evaluate(async () => {
      const db = await import('./js/db.js');
      const { dayEnd } = await import('./js/days.js');
      const examDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      await db.saveDeck({ ...await db.getDeck('sample'), examDate });
      await db.addDeckWithCards({ id: 'words', name: 'French', color: '#9680ff', created: Date.now() },
        [1, 2, 3, 4].map(i => ({ id: 'w' + i, deckId: 'words', front: 'Word ' + i, back: 'Answer ' + i, tags: [], created: i })));
      await db.putStates([1, 2, 3].map(i => ({ cardId: 'w' + i, state: 2, reps: 3, lapses: 0, stability: 3, difficulty: 5,
        lastReview: Date.now() - 5 * 86400000, due: i === 3 ? dayEnd() + 60000 : Date.now() - i * 86400000 })));
    });
    await p.goto(url + '#/decks');
    await p.fill('#deckSearch', 'french');
    await p.press('#deckSearch', 'Enter');
    await p.waitForSelector('#playDeck');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('#playDeck');
    await p.waitForSelector('#pDeck');
    assert.equal(await p.inputValue('#pDeck'), 'words');
    await p.goto(url + '#/deck/words');
    await p.click('#reviewBtn');
    await p.waitForSelector('#showBtn');
    await p.keyboard.down('Enter');
    await p.waitForSelector('.rate');
    await p.keyboard.down('Enter');
    await p.keyboard.up('Enter');
    await p.waitForTimeout(250);
    assert.ok(await p.isVisible('.rate'));
    await p.click('.rate.r4');
    await p.waitForSelector('#showBtn');
    await p.click('#endBtn');
    await p.waitForSelector('.finish-next');
    // The card scheduled for tomorrow, and the review left undone today, which will be waiting too.
    assert.equal(await p.locator('.stats4 > div').filter({ hasText: 'Due tomorrow' }).locator('.v').textContent(), '2');
    assert.deepEqual(errors, []);
    console.log('PASS', ui, mode, width, 'sample, exact search, deck game, held Enter and tomorrow count');
    await p.close();
  }
} finally { await browser.close(); }
