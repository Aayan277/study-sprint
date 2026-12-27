// Written formats stay the default. Adaptive remembers misses after Done in this tab.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) {
    const p = await browser.newPage({ viewport: { width: ui === 'modern' ? 360 : 1280, height: 780 } });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:8123/#/decks');
    await p.waitForSelector('.deck');
    await p.evaluate(async ui => {
      const db = await import('./js/db.js');
      const theme = { ui, mode: 'dark', skin: 'violet', oled: false };
      await db.setSetting('theme', theme);
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('playCountsAsReviews', false);
      await db.addDeckWithCards({ id: 'language', name: 'Vocabulary', created: 1, color: '#5C9DFF' },
        ['｜東京《とうきょう》', 'cannot swim', 'hyperglycemia', 'planet', 'oxygen', 'school', 'world'].map((back, i) => ({
          id: 'term' + i, deckId: 'language', created: i, front: 'Term ' + i, back, tags: i === 2 || i === 4 ? ['biology'] : []
        })));
    }, ui);
    await p.reload();
    await p.goto('http://localhost:8123/#/deck/language');
    const run = () => p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')));
    const open = async () => {
      await p.click('#testBtn');
      await p.waitForSelector('#ptForm');
      if (!await p.isVisible('#ptCustomBody')) await p.click('#ptCustomBtn');
      assert.equal(await p.isChecked('input[value=mc]'), false);
    };
    await open();
    assert.equal(await p.isChecked('input[value=random]'), true);
    await p.click('label:has(input[value=adaptive])');
    assert.match(await p.textContent('#ptSummary'), /Adaptive/);
    assert.ok(await p.evaluate(() => document.querySelector('#ptForm').scrollWidth <= document.querySelector('#ptForm').clientWidth + 1));
    await p.evaluate(() => {
      document.querySelector('#ptStart').click();
      document.querySelector('#ptCancel').click();
    });
    await open();
    assert.equal(await run(), null);
    await p.click('label:has(input[value=adaptive])');
    // Check synchronously while Adaptive is still waiting on card states.
    assert.equal(await p.evaluate(() => {
      document.querySelector('#ptStart').click();
      return document.querySelector('#ptForm').inert && !document.querySelector('#ptCancel').closest('[inert]');
    }), true);
    await p.waitForSelector('#tInput');
    const first = await run();
    assert.equal(first.cfg.order, 'adaptive');
    const answers = ['トウキョウ', "can’t swim", 'hypoglycemia', 'plnaet', 'oxygen', 'school', 'world'];
    for (const q of first.questions) {
      assert.equal(q.kind, 'typing');
      await p.fill('#tInput', answers[+q.cardId.slice(4)]);
      await p.click('#tNext');
    }
    await p.click('#tAskYes');
    await p.waitForSelector('#tMarkTitle');                               // hypoglycemia for hyperglycemia: the student says it is wrong
    assert.match(await p.textContent('.t-mark'), /1 left[^]*hypoglycemia[^]*hyperglycemia/);
    await p.click('[data-mark="0"]');
    await p.waitForSelector('#tReview');
    assert.equal(await p.textContent('.res-n'), '6');
    await p.click('#tDone2');
    await open();
    assert.ok(await p.isChecked('input[value=adaptive]'));
    await p.fill('#ptCount', '2');
    await p.click('#ptStart');
    await p.waitForSelector('#tInput');
    const follow = await run();
    assert.deepEqual(follow.questions.map(q => q.cardId), ['term2', 'term4']);
    assert.equal(follow.questions[0].previousMiss, 1);
    await p.reload();
    await p.waitForSelector('#tInput');
    assert.deepEqual((await run()).questions, follow.questions);
    assert.equal(await p.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(r => r.source === 'test').length), 0);
    assert.deepEqual(errors, []);
    console.log('PASS ' + ui + ' written grading, Adaptive after Done, related topic, resume and practice-only logs');
    await p.close();
  }
} finally { await browser.close(); }
