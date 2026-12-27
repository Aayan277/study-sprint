// Default written test, input method composition and grading feedback.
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
      const pairs = [
        ['Milk sugar', 'lactose'], ['Enzyme that digests milk sugar', 'lactase'],
        ['Capital of Japan', '｜東京《とうきょう》'], ['Cell organelles that generate ATP', 'mitochondria'],
        ['Five minus fifteen', '−10'], ['Mass of the sample', '150 mg'], ['Coffee in French', 'café']
      ];
      await db.addDeckWithCards({ id: 'written', name: 'Recall', color: '#5C9DFF', created: 1 },
        pairs.map(([front, back], i) => ({ front, back, id: 'q' + i, deckId: 'written', created: i })));
    }, ui);
    await page.reload();
    await page.goto('http://localhost:8123/#/deck/written');
    await page.click('#testBtn');
    await page.click('#ptStart');
    await page.waitForSelector('#tInput');
    const run = await getRun();
    assert.equal(run.questions.length, 7);
    const first = await page.innerText('#tPrompt');
    for (const key of ['Enter', 'Escape']) {
      await page.dispatchEvent('#tInput', 'keydown', { key, isComposing: true, bubbles: true });
      assert.equal(await page.innerText('#tPrompt'), first);
      assert.equal(await page.isVisible('#tAskYes'), false);
    }
    const answers = ['lactase', 'lactase', 'とうきょう', 'mitochondra', '10', '150 kg', 'cafe'];
    for (const [i, q] of run.questions.entries()) {
      assert.equal(q.kind, 'typing');
      assert.equal(await page.getAttribute('#tInput', 'enterkeyhint'), i === 6 ? 'done' : 'next');
      await page.fill('#tInput', answers[Number(q.cardId.slice(1))]);
      await page.press('#tInput', 'Enter');
    }
    await page.click('#tAskYes');
    // The wrong sign and the wrong unit are the student's to mark; the mix-up (lactase for lactose) is not.
    for (const left of [2, 1]) {
      await page.waitForFunction(n => document.querySelector('#tMarkTitle')?.textContent.includes(n + ' left'), left);
      assert.match(await page.textContent('.t-response-text'), /^(10|150 kg)$/);
      await page.click('[data-mark="0"]');
    }
    await page.waitForSelector('#tReview');
    const row = id => page.locator('#tReview > li').nth(run.questions.findIndex(q => q.cardId === id));
    for (let i = 0; i < answers.length; i++) {
      assert.equal(await row('q' + i).getAttribute('data-ok'), [0, 4, 5].includes(i) ? '0' : '1', 'q' + i);
    }
    await row('q0').locator('summary').click();
    assert.match(await row('q0').innerText(), /Enzyme that digests/);
    assert.match(await row('q3').textContent(), /Correct with a typo/i);
    assert.equal(await row('q3').locator('.adiff').count(), 1);
    await row('q3').scrollIntoViewIfNeeded();
    await shot('written');
    await page.setViewportSize({ width: 375, height: 780 });
    await shot('written-phone');
    await page.click('#tWrong');
    assert.equal(await shown(), 3);
    await page.click('#tRetrySet');
    await page.waitForSelector('#tInput');
    const retry = await getRun();
    assert.equal(retry.questions.length, 3);
    for (const q of retry.questions) {
      await page.fill('#tInput', q.cardId === 'q0' ? 'LACTASE' : q.answer);
      await page.press('#tInput', 'Enter');
    }
    await page.click('#tAskYes');
    await page.waitForSelector('#tReview');
    assert.equal(await page.locator('#tReview > li.no').count(), 1);
    assert.match(await page.textContent('#tReview > li.no'), /Milk sugar/);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS written Practice Test');
} finally {
  await browser.close();
}
