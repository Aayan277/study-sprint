import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) {
    const page = await browser.newPage({ viewport: { width: ui === 'modern' ? 375 : 1250, height: 840 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto('http://localhost:8123/#/decks');
    await page.waitForSelector('.deck');
    await page.evaluate(async ui => {
      const db = await import('./js/db.js');
      const { daysAgoStart } = await import('./js/stats-calc.js');
      const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
      const cards = ['River', 'Mountain', 'Road', 'Snow', 'Tree', 'Cloud'].map((front, i) => ({
        id: 'p' + i, deckId: i === 5 ? 'other' : 'words', front, back: ['川','山','道','雪','木','雲'][i],
        created: i, suspended: i === 3, buriedUntil: i === 4 ? Date.now() + 86400000 : 0
      }));
      for (const id of ['words', 'other']) await db.addDeckWithCards({ id, name: id, color: '#46A758', created: 1 }, cards.filter(c => c.deckId === id));
      await db.putMany('reviewLog', cards.flatMap((card, i) =>
        (i === 1 ? [6, 5, 3, 1] : i === 2 ? [12, 10] : [5, 4]).map(d => ({
          cardId: card.id, timestamp: daysAgoStart(d) + 5000, correct: d < 4, state: 2, source: 'review', rating: d < 4 ? 3 : 1
        }))));
    }, ui);
    await page.reload();
    await page.goto('http://localhost:8123/#/stats');
    await page.waitForSelector('#hardList');
    if (await page.isVisible('#sDeckBtn')) {
      await page.click('#sDeckBtn');
      await page.click('.pick-row[data-id="words"]');
    } else await page.selectOption('#sDeck', 'words');
    await page.waitForFunction(() => !document.querySelector('#hardList')?.textContent.includes('Cloud'));
    if (ui === 'modern') {
      await page.click('[data-period="7"]');
      await page.waitForSelector('[data-period="7"][aria-pressed=true]');
    }
    await page.click('[data-pattern=improving]');
    assert.match(await page.textContent('#hardList'), /Mountain/);
    assert.equal(await page.locator('#hardList li').count(), 1);
    assert.equal(await page.isVisible('#drillBtn'), false);
    await page.click('[data-pattern=repeat]');
    const list = await page.textContent('#hardList');
    assert.match(list, /River/);
    assert.doesNotMatch(list, /Snow|Tree|Cloud|Mountain/);
    if (ui === 'modern') assert.doesNotMatch(list, /Road/);
    else assert.match(list, /Road/);
    await page.locator('.stats-hardest').scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: process.argv[2] + '/practice-patterns-' + ui + '.png' });
    await page.click('[data-pattern=all]');
    assert.equal(await page.textContent('#drillBtn'), 'Review these');
    await page.click('[data-pattern=repeat]');
    assert.equal(await page.textContent('#drillBtn'), ui === 'modern' ? 'Review 1' : 'Review 2');
    await page.click('#drillBtn');
    await page.waitForSelector('#flash');
    assert.match(await page.textContent('#flash'), /River/);
    assert.equal(await page.getAttribute('#rvProg', 'aria-valuemax'), ui === 'modern' ? '1' : '2');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS ' + ui + ' repeat misses, improving, deck and period filters, drill and layout');
  }
} finally { await browser.close(); }
