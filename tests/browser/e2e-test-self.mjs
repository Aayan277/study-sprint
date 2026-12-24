import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 0.7 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4500);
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
      await db.setSetting('playCountsAsReviews', ui === 'original');
      localStorage.setItem('study-sprint-fold-test-custom', '0');
      await db.addDeckWithCards({ id: 'long', name: 'Long cards', color: '#5C9DFF', created: Date.now() },
        Array.from({ length: 6 }, (_, i) => ({ id: 'long' + i, deckId: 'long', created: i,
          tags: ['biology'], front: 'A lengthy question '.repeat(16) + i, back: 'Answer ' + i + ' with more words'.repeat(16) })));
    }, ui);
    await page.reload();
    await page.goto('http://localhost:8123/#/deck/long');
    await page.click('#testBtn');
    assert.ok(await page.isChecked('input[name=kind][value=self]'));      // cards too long to type start self-marked
    await page.click('#ptCustomBtn');
    await page.fill('#ptCount', '201');
    assert.ok(await page.isDisabled('#ptStart'));
    await page.fill('#ptCount', '4');
    await page.fill('#ptMinutes', '17');
    await page.check('#ptClock');
    await shot('custom');
    await page.click('#ptStart');
    await page.waitForSelector('textarea#tInput');
    const run = () => page.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')));
    assert.equal((await run()).questions.length, 4);
    assert.equal((await run()).cfg.limit, 17);
    assert.equal((await run()).cfg.continuous, true);
    await page.setViewportSize({ width: 375, height: 760 });
    for (let i = 0; i < 4; i++) {
      await page.fill('#tInput', 'My answer ' + i);
      await page.press('#tInput', 'Enter');
      await page.keyboard.type('Second line');
      assert.equal(await page.inputValue('#tInput'), 'My answer ' + i + '\nSecond line');
      assert.doesNotMatch(await page.innerText('body'), /with more words/);
      await page.click('#tNext');
    }
    await page.click('#tAskYes');
    await page.waitForSelector('#tMarkTitle');
    const logCount = () => page.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(l => l.source === 'test').length);
    assert.equal(await logCount(), 0);
    await shot('mark');
    await page.click('[data-mark="0.5"]');
    await page.reload();
    await page.waitForSelector('#tMarkTitle');
    assert.match(await page.innerText('#tMarkTitle'), /3 left/);
    await page.goto('http://localhost:8123/#/play');
    await page.waitForSelector('#playResumeTest');
    assert.match(await page.textContent('.pt-continue'), /3 left to mark/);
    await page.click('#playResumeTest');
    await page.waitForSelector('#tMarkTitle');
    assert.match(await page.innerText('#tMarkTitle'), /3 left/);
    assert.equal(await logCount(), 0);
    for (const mark of [1, 0, 0]) await page.click('[data-mark="' + mark + '"]');
    await page.waitForSelector('#tReview');
    assert.equal(await page.textContent('.res-n'), '1.5');
    assert.equal(await page.locator('#tReview > li.no').count(), 3);
    await page.reload();
    await page.waitForSelector('#tReview');
    assert.equal(await page.textContent('.res-n'), '1.5');
    if (ui === 'original') await page.waitForFunction(() => document.querySelector('#tSched')?.textContent.includes('Saved to your schedule'));
    assert.equal(await logCount(), ui === 'original' ? 4 : 0);
    await shot('self-results');
    await page.click('#tFocusTopic');
    await page.waitForSelector('textarea#tInput');
    assert.equal((await run()).questions.length, 3);
    // Leave a continuous test long enough to expire, then reopen it.
    await page.evaluate(() => {
      const key = 'study-sprint-test-run';
      const active = JSON.parse(localStorage.getItem(key));
      active.created -= 18 * 60000;
      localStorage.setItem(key, JSON.stringify(active));
    });
    await page.reload();
    await page.waitForSelector('#tRepeat');
    assert.match(await page.textContent('.t-summary'), /Time.s up/);
    await page.click('#tRepeat');
    assert.equal(await page.locator('#tReview > li:not([hidden])').count(), 3);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS ' + ui + ' long answers, custom time and size, delayed marking, partial credit, reload, topic retry and recurring misses');
  }
} finally {
  await browser.close();
}
