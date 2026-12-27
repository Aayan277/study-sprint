// Recover an attempt through Play, protect previous work, and exercise quota failures mid-answer.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
const base = 'http://localhost:8123/#/';
const errors = [];
try {
  for (const ui of ['modern', 'original']) {
    const ctx = await browser.newContext({ viewport: { width: ui === 'modern' ? 360 : 1200, height: 780 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-state')));
    await page.goto(base + 'decks');
    await page.waitForSelector('.deck');
    await page.evaluate(async ui => {
      const db = await import('./js/db.js');
      const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
      await db.setSetting('playCountsAsReviews', false);
      await db.addDeckWithCards({ id: 'resume', name: 'Japanese & English', color: '#529DFF', created: Date.now() },
        Array.from({ length: 5 }, (_, i) => ({ id: 'r' + i, deckId: 'resume', created: i,
          tags: [], front: 'Word ' + i, back: 'Meaning ' + i })));
    }, ui);
    await page.reload();
    await page.goto(base + 'deck/resume');
    await page.click('#testBtn');
    await page.click('#ptStart');
    await page.fill('#tInput', 'first');
    await page.click('#tFlag');
    await page.waitForTimeout(250);
    await page.click('#tLeave');
    await page.click('#tAskYes');
    await page.waitForSelector('#testBtn');
    const before = await state();
    assert.ok(before.spent[0] >= 200);
    await page.goto(base + 'today');
    await page.reload();
    await page.waitForSelector('#resumeTest');
    assert.match(await page.textContent('.resume'), /Japanese & English.*1 answered/);
    await page.click('#resumeTest');
    assert.equal(await page.inputValue('#tInput'), 'first');
    assert.equal(await page.getAttribute('#tFlag', 'aria-pressed'), 'true');
    await page.click('#tLeave');
    await page.click('#tAskYes');
    await page.waitForSelector('#testBtn');
    await page.goto(base + 'play');
    await page.waitForSelector('#playResumeTest');
    assert.match(await page.textContent('.pt-continue'), /Japanese & English.*1 answered/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: process.argv[2] + '/resume-' + ui + '.png' });
    await page.click('#playResumeTest');
    assert.equal(await page.inputValue('#tInput'), 'first');
    assert.equal(await page.getAttribute('#tFlag', 'aria-pressed'), 'true');
    await page.click('#tLeave');
    await page.click('#tAskYes');
    await page.click('#testBtn');
    await page.fill('#ptCount', '3');
    await page.click('#ptStart');
    await page.waitForSelector('#ptKeep');
    assert.equal((await state()).id, before.id);
    assert.equal(await page.isVisible('#ptStart'), false);
    await page.screenshot({ path: process.argv[2] + '/replace-' + ui + '.png' });
    await page.click('#ptKeep');
    assert.equal(await page.inputValue('#ptCount'), '3');
    await page.click('#ptDiscard');
    await page.click('#ptKeep');
    assert.equal((await state()).answers[0], 'first');
    await page.click('#ptStart');
    await page.click('#ptConfirm');
    await page.waitForSelector('#tInput');
    assert.notEqual((await state()).id, before.id);
    assert.equal((await state()).answers.length, 3);
    console.log('PASS ' + ui + ' resume, spent time, flags, cancellation and replacement');

    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'study-sprint-test-state') throw new DOMException('Full', 'QuotaExceededError');
        return write.call(this, k, v);
      };
    });
    await page.fill('#tInput', 'last answer');
    await page.waitForSelector('#tSaveWarning');
    await page.click('#tLeave');
    assert.match(await page.textContent('#tAsk'), /Keep this tab open/);
    await page.click('#tAskYes');
    await page.click('#testBtn');
    await page.click('#ptResume');
    assert.equal(await page.inputValue('#tInput'), 'last answer');
    await page.click('#tSubmit');
    await page.click('#tAskYes');
    await page.waitForSelector('#tMarkTitle');
    assert.match(await page.textContent('.t-mark'), /last answer/);         // marking works from memory too
    await page.click('[data-mark="0"]');
    await page.waitForSelector('#tReview');
    console.log('PASS ' + ui + ' memory fallback keeps the latest answer through leave and resume');
    assert.equal(await state(), null, 'a submitted memory-only test must not reopen with old answers');
    await ctx.close();
  }
  // An older results tab must not clear or replace a newer attempt.
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const older = await ctx.newPage();
  older.setDefaultTimeout(6000);
  await older.goto(base + 'decks');
  await older.waitForSelector('.deck');
  await older.evaluate(async () => {
    const db = await import('./js/db.js');
    await db.addDeckWithCards({ id: 'two', name: 'Two tabs', created: Date.now() },
      [{ id: 'first', deckId: 'two', front: 'Capital of France', back: 'Paris', created: Date.now() }]);
  });
  await older.goto(base + 'deck/two');
  await older.click('#testBtn');
  await older.click('#ptStart');
  await older.fill('#tInput', 'Paris');
  await older.click('#tSubmit');
  await older.waitForSelector('#tReview');
  const newer = await ctx.newPage();
  newer.setDefaultTimeout(6000);
  await newer.goto(base + 'deck/two');
  await newer.click('#testBtn');
  await newer.click('#ptStart');
  await newer.fill('#tInput', 'new answer');
  const savedAnswer = () => newer.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-state'))?.answers[0]);
  await older.click('#tRetake');
  assert.equal(await savedAnswer(), 'new answer');
  await older.click('#tDone2');
  await older.waitForSelector('#testBtn');
  assert.equal(await savedAnswer(), 'new answer');
  await ctx.close();
  console.log('PASS Retake and Done in stale results leave the newer test untouched');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
