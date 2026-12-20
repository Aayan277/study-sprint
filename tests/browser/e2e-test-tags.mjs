import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Toronto' });
  await ctx.clock.setFixedTime(new Date('2026-12-17T03:59:00-05:00'));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.goto('http://localhost:8123/#/decks');
  await page.waitForSelector('.deck');
  await page.evaluate(async () => {
    const db = await import('./js/db.js');
    const theme = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    await db.setSetting('playCountsAsReviews', true);
    await db.setSetting('testPrefs', { tagged: { kinds: ['typing'], count: 'all' } });
    const cards = Array.from({ length: 10000 }, (_, i) => ({
      id: 'term' + i, deckId: 'tagged', front: 'Term ' + i, back: 'Answer ' + i, created: i,
      tags: ['course' + i % 40 + '::chapter' + i]
    }));
    await db.addDeckWithCards({ id: 'tagged', name: 'Tagged course', color: '#5C9DFF', created: Date.now() }, cards);
  });
  await page.reload();
  await page.goto('http://localhost:8123/#/deck/tagged');
  // Cancel in a browser task during preparation, before the finished form replaces the progress sheet.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const stop = document.querySelector('#ptStop');
      if (!stop) return;
      observer.disconnect();
      setTimeout(() => { window.stoppedDuringSetup = stop.isConnected; stop.click(); }, 0);
    });
    observer.observe(document.getElementById('sheet'), { childList: true, subtree: true });
  });
  await page.click('#testBtn');
  await page.waitForFunction(() => window.stoppedDuringSetup !== undefined);
  assert.equal(await page.evaluate(() => window.stoppedDuringSetup), true);
  assert.equal(await page.isVisible('#sheet'), false);
  await page.waitForTimeout(100);
  assert.equal(await page.isVisible('#ptForm'), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('study-sprint-test-run')), null);
  console.log('PASS Cancel during large-deck preparation keeps setup closed and starts no test');
  await page.evaluate(() => {
    window.eligibilityReplies = 0;
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (data, ...args) {
      if (data === null) this.addEventListener('message', e => {
        if (e.data instanceof Uint8Array && e.data.length === 10000) window.eligibilityReplies++;
      }, { once: true });
      return send.call(this, data, ...args);
    };
    const start = performance.now();
    let last = start, longest = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 8);
    window.measureSetup = () => {
      clearInterval(timer);
      return { elapsed: Math.round(performance.now() - start), longest: Math.round(Math.max(longest, performance.now() - last)) };
    };
  });
  await page.click('#testBtn');
  await page.waitForSelector('#ptFindTag');
  console.log('Setup timing (ms)', await page.evaluate(() => window.measureSetup()));
  assert.equal(await page.evaluate(() => window.eligibilityReplies), 1);
  await page.click('#ptCancel');
  const reopen = await page.evaluate(() => performance.now());
  await page.click('#testBtn');
  await page.waitForSelector('#ptFindTag');
  console.log('Reopened (ms)', Math.round(await page.evaluate(() => performance.now()) - reopen));
  assert.equal(await page.evaluate(() => window.eligibilityReplies), 1);
  console.log('PASS Large deck uses a background worker once and reuses unchanged eligibility');
  // Edit a current card without changing the deck size, then force the
  // fallback. Cached questions must not survive the database update.
  await page.click('#ptCancel');
  await page.evaluate(async () => {
    const db = await import('./js/db.js');
    const cards = await db.getAllCached('cards');
    const card = cards.find(c => c.id === 'term9999');
    await db.saveCards([{ ...card, front: 'Updated prompt' }]);
    window.Worker = class {
      constructor() {
        window.workerBlocked = true;
        throw new Error('Worker unavailable');
      }
    };
  });
  await page.click('#testBtn');
  await page.waitForSelector('#ptFindTag');
  assert.equal(await page.evaluate(() => window.workerBlocked), true);
  assert.equal(await page.locator('#ptTags [data-tag]').count(), 12);
  await page.click('#ptMoreTags');
  assert.equal(await page.locator('#ptTags [data-tag]').count(), 36);
  await page.click('[data-tag="course0"]');
  await page.click('#ptClearTags');
  assert.equal(await page.locator('#ptTags [aria-pressed=true]').count(), 0);
  for (const n of [9999, 9998]) {
    await page.fill('#ptFindTag', 'chapter' + n);
    await page.press('#ptFindTag', 'Enter');
    await page.click('[data-tag="course' + n % 40 + '::chapter' + n + '"]');
  }
  await page.fill('#ptFindTag', '');
  assert.equal(await page.locator('#ptTags [aria-pressed=true]').count(), 2);
  assert.equal(await page.textContent('#ptStart'), 'Start test · 2 questions');
  assert.ok(await page.evaluate(() => document.querySelector('#ptForm').scrollWidth <= document.querySelector('#ptForm').clientWidth + 1));
  await page.click('#ptStart');
  await page.waitForSelector('#tInput');
  const run = await page.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')));
  assert.deepEqual(run.questions.map(q => q.cardId).sort(), ['term9998', 'term9999']);
  assert.equal(run.questions.find(q => q.cardId === 'term9999').prompt, 'Updated prompt');
  console.log('PASS A same-size edit invalidates the cache and setup works without a worker');
  console.log('PASS Search across 10,000 nested tags keeps selections, test size and matching cards');
  await page.fill('#tInput', run.questions[0].answer);
  await page.click('#tNext');
  await page.fill('#tInput', run.questions[1].answer);
  await page.click('#tSubmit');
  const saved = () => page.waitForFunction(() => document.querySelector('#tSched')?.textContent.includes('Saved to your schedule'));
  await saved();
  const rows = () => page.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(l => l.source === 'test').map(l => l.id));
  const before = await rows();
  assert.equal(before.length, 2);
  // Simulate a reload after the log was committed but before its checkpoint was saved.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('study-sprint-test-state'));
    s.rec = [0, 0];
    localStorage.setItem('study-sprint-test-state', JSON.stringify(s));
  });
  await ctx.clock.setFixedTime(new Date('2026-12-17T04:01:00-05:00'));
  await page.reload();
  await saved();
  assert.deepEqual(await rows(), before);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-state')).rec), [1, 1]);
  assert.deepEqual(errors, []);
  console.log('PASS Interrupted counted save resumes across 4am without double logging');
} finally { await browser.close(); }
