// From result breakdown to a targeted retry, with real deck records and a reload.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 0.75 });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const getRun = () => page.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')));
    const shown = () => page.locator('#tReview > li:not([hidden])').count();
    const shot = async name => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (ui === 'modern') await page.screenshot({ path: process.argv[2] + '/practice-' + name + '.png' });
    };
    await page.goto('http://localhost:8123/#/decks');
    await page.waitForSelector('.deck');
    await page.evaluate(async ui => {
      const db = await import('./js/db.js');
      const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
      await db.setSetting('testPrefs', { geo: { kinds: ['mc'], count: 'all', limit: 0 } });
      const countries = ['France', 'Italy', 'Norway', 'Sweden', 'Peru', 'Brazil', 'Chile', 'Argentina', 'Japan', 'China', 'India', 'Thailand'];
      const cities = ['Paris', 'Rome', 'Oslo', 'Stockholm', 'Lima', 'Brasília', 'Santiago', 'Buenos Aires', 'Tokyo', 'Beijing', 'New Delhi', 'Bangkok'];
      const cards = countries.map((name, i) => ({
        id: 'city' + i, deckId: i >= 4 && i < 8 ? 'south' : 'geo', front: 'What is the capital of ' + name + '?',
        back: cities[i], tags: [i < 4 ? 'europe' : i < 8 ? 'south-america' : 'asia', 'unit' + i], created: i
      }));
      await db.addDeckWithCards({ id: 'geo', name: 'World capitals', color: '#5C9DFF', created: 1 }, cards.filter(c => c.deckId === 'geo'));
      await db.addDeckWithCards({ id: 'south', parentId: 'geo', name: 'South America', color: '#FF9933', created: 2 }, cards.filter(c => c.deckId === 'south'));
    }, ui);
    await page.reload();
    await page.goto('http://localhost:8123/#/deck/geo');
    await page.click('#testBtn');
    await page.click('#ptStart');
    await page.waitForSelector('#tPrompt');
    const run = await getRun();
    assert.equal(run.questions.length, 12);
    let chosen;
    for (const [i, q] of run.questions.entries()) {
      if (q.cardId === 'city0') {
        await page.click('#tFlag');
        chosen = q.optIds.findIndex(id => id !== q.cardId);
        await page.locator('.t-opt').nth(chosen).click();
      } else if (q.cardId !== 'city2') {
        await page.locator('.t-opt').nth(q.options.indexOf(q.answer)).click();
      }
      if (i < run.questions.length - 1) await page.click('#tNext');
    }
    await page.click('#tNext');
    await page.click('#tAskYes');
    await page.waitForSelector('#tReview');
    await shot('review-desktop');
    await page.click('[data-group=deck][data-key=south]');
    assert.equal(await shown(), 4);
    await page.click('#tWrong');
    assert.equal(await shown(), 0);
    assert.equal(await page.isVisible('#tRetrySet'), false);
    await page.click('#tGroupClear');
    assert.equal(await shown(), 12);
    assert.equal(await page.locator('[data-group=tag]').count(), 4);
    assert.ok(await page.locator('#tReviewTitle').evaluate(h => h.getBoundingClientRect().bottom < innerHeight));
    await page.click('[data-rest=tag] summary');
    await page.waitForSelector('[data-rest=tag] .t-bar-row');
    assert.equal(await page.locator('[data-group=tag]').count(), 15);
    await page.locator('[data-rest=tag] .t-bar-row').last().click();
    assert.equal(await shown(), 1);
    await page.click('#tGroupClear');
    await page.click('[data-rest=tag] summary');
    await page.fill('#tFindAnswer', 'brasilia');
    assert.equal(await shown(), 1);
    await page.click('#tWrong');
    assert.equal(await shown(), 0);
    await page.fill('#tFindAnswer', 'Norway');
    assert.equal(await shown(), 1);
    await page.fill('#tFindAnswer', '');
    assert.equal(await shown(), 2);
    console.log('PASS ' + ui + ' search matches accented answers and intersects missed filter, and extra groups load on demand');
    await page.click('[data-group=tag][data-key=europe]');
    await page.click('#tFlagged');
    assert.equal(await shown(), 1);
    await page.click('.t-compare summary');
    const sourceId = run.questions.find(q => q.cardId === 'city0').optIds[chosen];
    const source = run.questions.find(q => q.cardId === sourceId);
    assert.ok((await page.textContent('.t-compare')).includes(source.prompt));
    assert.ok((await page.textContent('.t-compare')).includes(source.answer));
    console.log('PASS ' + ui + ' subdeck and tag scores filter review rows, including empty groups, and reveal matching prompt');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.click('#tWrong');
    assert.equal(await shown(), 2);
    await page.evaluate(() => document.querySelector('#tReviewTitle').scrollIntoView());
    await shot('review-phone');
    await page.setViewportSize({ width: 320, height: 640 });
    await shot('review-small');
    // Changing the source must not attribute the old answer to unrelated material.
    await page.evaluate(async id => {
      const db = await import('./js/db.js');
      const card = (await db.getAll('cards')).find(c => c.id === id);
      await db.saveCards([{ ...card, front: 'Different prompt', back: 'Different answer' }]);
    }, sourceId);
    await page.reload();
    await page.waitForSelector('#tReview');
    assert.equal(await page.locator('.t-compare').count(), 0);
    await page.evaluate(async id => {
      const db = await import('./js/db.js');
      await db.deleteCards([id]);
    }, sourceId);
    await page.reload();
    await page.waitForSelector('#tReview');
    assert.equal(await page.locator('.t-compare').count(), 0);
    await page.click('[data-group=tag][data-key=europe]');
    await page.click('#tWrong');
    await page.click('#tRetrySet');
    await page.waitForSelector('#tPrompt');
    const retry = await getRun();
    assert.deepEqual(retry.questions.map(q => q.cardId).sort(), ['city0', 'city2']);
    assert.equal(retry.cfg.counts, false);
    assert.equal(await page.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).length), 0);
    assert.deepEqual(errors, []);
    console.log('PASS ' + ui + ' stale and deleted source cards omitted, selected retry runs only the two missed cards without review writes');
    await page.close();
  }
} finally { await browser.close(); }
