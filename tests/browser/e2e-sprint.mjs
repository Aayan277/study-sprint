// Exercise the actual Today → Review flow with a controlled clock.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) {
    const page = await browser.newPage({ viewport: { width: ui === 'modern' ? 390 : 1240, height: 820 }, timezoneId: 'America/Toronto', serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message); });
    page.setDefaultTimeout(4500);
    const base = Date.parse('2026-12-18T12:00:00-05:00');
    await page.clock.setFixedTime(base);
    await page.goto('http://localhost:8123/#/decks');
    await page.waitForSelector('.deck');
    await page.evaluate(async ui => {
      const db = await import('./js/db.js');
      const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
      await db.setSetting('theme', theme);
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      const cards = Array.from({ length: 40 }, (_, i) => ({ deckId: 'time', id: 's' + i,
        front: 'Term ' + i, back: 'Answer ' + i, created: i, tags: [] }));
      await db.addDeckWithCards({ id: 'time', name: 'Languages', color: '#46A758', created: 1 }, cards);
      await db.putStates(cards.map((c, i) => ({ cardId: c.id, due: Date.now() - (i + 1) * 86400000,
        state: 2, reps: 4, lapses: 0, stability: 12, difficulty: 6, lastReview: Date.now() - 50 * 86400000 })));
      await db.setSetting('reviewDecks', ['time']);
      await db.setSetting('shuffleCards', true);
    }, ui);
    const shot = async name => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: process.argv[2] + '/practice-sprint-' + ui + '-' + name + '.png' });
    };
    await page.reload();
    await page.goto('http://localhost:8123/#/today');
    await page.click('#studyOptsBtn, #optBtn');
    await page.click('#sprintBtn');
    await page.waitForSelector('.sprint-choice');
    assert.equal(await page.locator('.sprint-choice').count(), 3);
    await shot('options');
    await page.click('#sprintBack');
    await page.click('#sprintBtn');
    await page.click('[data-minutes="5"]');
    await page.waitForSelector('#flash');
    assert.match(await page.textContent('#flash'), /Term 39/);
    assert.equal(await page.locator('.sprint-clock:visible').first().textContent(), '5:00');
    await shot('card');
    const rate = async () => {
      await page.click('#showBtn');
      await page.click('[data-rate="3"]');
    };
    await page.clock.setFixedTime(base + 10000);
    await rate();
    await page.click('#undoBtn');
    await page.waitForFunction(() => document.querySelector('#flash')?.textContent.includes('Term 39'));
    await page.goto('http://localhost:8123/#/today');
    await page.waitForSelector('#resumeBtn');
    await page.clock.setFixedTime(base + 290000);
    await page.click('#resumeBtn');
    await page.waitForSelector('#flash');
    assert.equal(await page.locator('.sprint-clock:visible').first().textContent(), '0:10');
    assert.equal(await page.getAttribute('#rvProg', 'aria-valuenow'), '290');
    await page.clock.setFixedTime(base + 310000);
    await rate();
    await page.waitForSelector('#keepBtn');
    assert.match(await page.innerText('main'), /Sprint finished/);
    await shot('finish');
    const logs = () => page.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(l => l.cardId === 's39').length);
    assert.equal(await logs(), 1);
    await page.click('#undoLast');
    await page.waitForSelector('#flash');
    assert.equal(await logs(), 0);
    await rate();
    await page.click('#keepBtn');
    await page.waitForSelector('#flash');
    assert.equal(await page.locator('.sprint-clock').count(), 0);
    assert.equal(await logs(), 1);
    if (ui === 'modern') {
      await page.click('#endBtn');
      await page.waitForSelector('#againBtn');
      await page.evaluate(async () => {
        const db = await import('./js/db.js');
        await db.addDeckWithCards({ id: 'single', name: 'One word', color: '#46A758', created: 2 },
          [{ deckId: 'single', id: 'word', front: 'Tree', back: '木', created: 2, tags: [] }]);
        await db.setSetting('reviewDecks', ['single']);
      });
      await page.click('#againBtn');
      await page.click('#studyOptsBtn');
      await page.click('#sprintBtn');
      await page.click('[data-minutes="10"]');
      await page.waitForSelector('#flash');
      assert.match(await page.textContent('#flash'), /Tree/);
      await page.click('#showBtn');
      await page.click('[data-rate="1"]');
      await page.waitForSelector('#againBtn');
      assert.match(await page.innerText('main'), /Next review due later/);
      assert.equal(await page.locator('#keepBtn').count(), 0);
      await page.click('#againBtn');
      await page.click('#studyOptsBtn');
      await page.click('#sprintBtn');
      await page.waitForSelector('#sprintBack');
      assert.match(await page.innerText('#sheet'), /Next learning step in/);
      assert.equal(await page.locator('.sprint-choice').count(), 0);
      console.log('PASS waiting learning step stays scheduled');
    } else {
      await page.click('#endBtn');
      await page.waitForSelector('#againBtn');
      const near = Date.parse('2026-12-19T03:59:00-05:00');
      await page.clock.setFixedTime(near);
      await page.click('#againBtn');
      await page.click('#optBtn');
      await page.click('#sprintBtn');
      await page.click('[data-minutes="20"]');
      await page.waitForSelector('#flash');
      assert.equal(await page.locator('.sprint-clock:visible').first().textContent(), '1:00');
      await page.clock.setFixedTime(near + 61000);
      await rate();
      await page.waitForSelector('#againBtn');
      assert.match(await page.innerText('main'), /Sprint finished/);
      console.log('PASS sprint stops between cards at 4am');
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS ' + ui + ' sprint ordering, resume, time boundary, undo, continuation and layout');
  }
} finally { await browser.close(); }
