// Marking typed answers after a practice test: which ones are asked about, keys and Previous, what is saved while you mark (answers counting
// as reviews), leaving and coming back, replacing the test, and time running out in the middle of an answer.
import { chromium, sheetSettled } from './pw.mjs';
import assert from 'node:assert/strict';

const URL = 'http://localhost:8123/';
const PAIRS = [['Fear memory?', 'emotional memory, fear'], ['Milk sugar?', 'lactose'], ['Digests milk sugar?', 'lactase'], ['Makes ATP?', 'mitochondria'], ['Capital of France?', 'Paris'], ['Reward chemical?', 'dopamine']];
const browser = await chromium.launch();
try {
  for (const [ui, mode, width] of [['modern', 'light', 1366], ['modern', 'dark', 390], ['original', 'light', 390], ['original', 'dark', 1024]]) {
    const p = await browser.newPage({ viewport: { width, height: 820 }, deviceScaleFactor: 1 });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-state')));
    const run = () => p.evaluate(() => JSON.parse(localStorage.getItem('study-sprint-test-run')));
    const logs = () => p.evaluate(async () => (await (await import('./js/db.js')).getAll('reviewLog')).filter(l => l.source === 'test').map(l => [l.cardId, l.correct]).sort());
    // (Polled from here: the page's own waitForFunction takes an async check for true at once.) Then nothing more may follow.
    const settled = async n => {
      const until = Date.now() + 5000;
      while ((await logs()).length < n && Date.now() < until) await p.waitForTimeout(50);
      await p.waitForTimeout(150);
      assert.equal((await logs()).length, n);
    };
    const title = () => p.innerText('#tMarkTitle');
    const shot = async name => {
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' fits the width');
      await p.screenshot({ path: `${process.argv[2]}/marking-${name}-${ui}-${mode}-${width}.png` });
    };
    // Sit the test: `given` is card id → answer (a blank is skipped), in whatever order the questions come.
    const sit = async given => {
      await p.goto(URL + '#/deck/mk');
      await p.click('#testBtn');
      await p.click('#ptStart');
      if (await p.isVisible('#ptConfirm').catch(() => false)) await p.click('#ptConfirm');
      await p.waitForSelector('#tInput');
      const r = await run();
      for (const q of r.questions) {
        if (given[q.cardId]) await p.fill('#tInput', given[q.cardId]);
        await p.click('#tNext');
      }
      await p.click('#tAskYes');
      return r;
    };
    await p.goto(URL + '#/decks');
    await p.waitForSelector('.deck');
    await p.evaluate(async ({ ui, mode, PAIRS }) => {
      const db = await import('./js/db.js');
      const theme = { ui, skin: 'violet', mode, oled: false };
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      await db.setSetting('theme', theme);
      await db.setSetting('playCountsAsReviews', true);
      await db.addDeckWithCards({ id: 'mk', name: 'Marking', color: '#5C9DFF', created: 1 },
        PAIRS.map(([front, back], i) => ({ front, back, id: 'k' + i, deckId: 'mk', created: i })));
    }, { ui, mode, PAIRS });
    await p.reload();

    // ---------- only the answers the app does not recognise are asked about; the others are saved straight away ----------
    const GIVEN = { k0: 'fear and emotions', k1: 'lactase', k2: 'lactase', k3: 'the cell’s power plant', k4: 'london', k5: '' };
    let r = await sit(GIVEN);
    await p.waitForSelector('#tMarkTitle');
    assert.match(await title(), /3 left/);                                // k0, k3 and k4: not the mix-up (k1), the right one or the blank
    const order = r.questions.map(q => q.cardId).filter(id => ['k0', 'k3', 'k4'].includes(id));
    assert.equal(await p.locator('.t-marks .primary').count(), 0);        // no answer is suggested
    assert.equal(await p.locator('#tUnmark').count(), 0);
    for (const b of await p.locator('.t-marks .btn').all()) assert.ok((await b.boundingBox()).height >= 44);
    await settled(2);
    assert.deepEqual(await logs(), [['k1', false], ['k2', true]]);
    await shot('first');

    // ---------- keys, also after a click elsewhere; Previous takes the last mark back ----------
    await p.locator('.t-mark h2').first().click();
    await p.keyboard.press('1');
    assert.match(await title(), /2 left/);
    await shot('second');
    assert.ok((await p.locator('#tUnmark').boundingBox()).height >= 44);
    await p.keyboard.press('p');
    assert.match(await title(), /3 left/);
    assert.equal(await p.locator('#tUnmark').count(), 0);                 // one step back, not two
    const mark = { k0: '1', k3: '0.5', k4: '0' };
    await p.keyboard.press(String(1 + 2 * mark[order[0]]));
    assert.equal((await logs()).length, 2);                               // the last mark can still change, so it is not saved yet

    // ---------- leaving and coming back keeps the marks, and Previous ----------
    await p.goto(URL + '#/today');
    await p.waitForSelector('#resumeTest');
    assert.match(await p.innerText('#resumeTest'), /Resume marking/);
    await p.click('#resumeTest');
    await p.waitForSelector('#tMarkTitle');
    assert.match(await title(), /2 left/);
    assert.equal(await p.locator('#tUnmark').count(), 1);
    await p.click(`[data-mark="${mark[order[1]]}"]`);
    await settled(3);
    assert.deepEqual((await logs()).find(l => l[0] === order[0]), [order[0], mark[order[0]] === '1']);
    assert.match(await title(), /1 left/);
    await p.click(`[data-mark="${mark[order[2]]}"]`);

    // ---------- the results ----------
    await p.waitForSelector('#tReview');
    assert.equal(await p.textContent('.res-n'), '2.5');                   // k2, k0 and half of k3
    await p.waitForFunction(() => document.querySelector('#tSched')?.textContent.includes('Saved to your schedule'));
    assert.deepEqual(await logs(), [['k0', true], ['k1', false], ['k2', true], ['k3', false], ['k4', false]]);
    const row = id => p.locator('#tReview > li').nth(r.questions.findIndex(q => q.cardId === id));
    assert.equal(await row('k1').locator('.t-compare').count(), 1);       // the mix-up still offers Compare cards
    assert.deepEqual(await p.$$eval('[data-accept]', b => b.map(x => +x.dataset.accept)), [r.questions.findIndex(q => q.cardId === 'k0')]);      // only the one marked Correct
    await shot('results');
    await p.click('[data-accept]');
    await p.waitForFunction(() => !document.querySelector('[data-accept]'));
    assert.equal(await p.textContent('.res-n'), '2.5');
    assert.equal((await logs()).length, 5);

    // ---------- the accepted answer is not asked about again; replacing the test keeps the marks already given ----------
    r = await sit({ k0: 'fear and emotions', k3: 'a power plant', k4: 'london' });
    await p.waitForSelector('#tMarkTitle');
    assert.match(await title(), /2 left/);
    await settled(6);
    await p.keyboard.press('3');
    assert.match(await title(), /1 left/);
    r = await sit({ k0: 'emotional memory, fear', k1: 'lactose', k2: 'lactase', k3: 'mitochondria', k4: 'Paris', k5: 'dopamine' });
    await p.waitForSelector('#tReview');                                  // everything recognised: straight to the results
    assert.equal(await p.textContent('.res-n'), '6');
    await settled(6 + 1 + 6);

    // ---------- time runs out in the middle of typing: the rest of the answer marks nothing ----------
    await p.click('#tDone2');
    await p.click('#testBtn');
    await p.click('#ptStart');
    await p.waitForSelector('#tInput');
    await p.fill('#tInput', 'zzz');
    await p.click('#tNext');
    await p.waitForTimeout(100);
    await p.evaluate(() => {
      const t = JSON.parse(localStorage.getItem('study-sprint-test-run'));
      t.cfg.limit = 0.05;
      localStorage.setItem('study-sprint-test-run', JSON.stringify(t));
    });
    await p.reload();
    await p.waitForSelector('#tInput');
    await p.focus('#tInput');
    const until = Date.now() + 8000;
    while (!await p.locator('#tMarkTitle').count() && Date.now() < until) { await p.keyboard.type('123'); await p.waitForTimeout(40); }
    for (let i = 0; i < 5; i++) { await p.keyboard.type('123'); await p.waitForTimeout(40); }
    assert.ok((await state()).marks.every(m => m === null));
    assert.match(await title(), /2 left/);
    await p.waitForTimeout(1100);
    await p.keyboard.press('1');
    assert.match(await title(), /1 left/);
    await p.keyboard.press('1');
    await p.waitForSelector('#tReview');
    assert.match(await p.textContent('.res-head'), /Time.s up/);

    // ---------- discarding a half-marked test keeps the marks already given, the last one too ----------
    await settled(6 + 1 + 6 + 2);
    let before = (await logs()).length;
    await sit({ k0: 'aaa', k1: 'bbb' });
    await p.waitForSelector('#tMarkTitle');
    await p.keyboard.press('3');
    assert.match(await title(), /1 left/);
    assert.equal((await logs()).length, before);
    await p.goto(URL + '#/deck/mk');
    await p.click('#testBtn');
    // The review log cannot be written: neither Discard nor Replace may lose the marks.
    await p.evaluate(() => {
      const add = IDBObjectStore.prototype.add, put = IDBObjectStore.prototype.put;
      window.repair = () => { IDBObjectStore.prototype.add = add; IDBObjectStore.prototype.put = put; };
      for (const [k, real] of [['add', add], ['put', put]]) IDBObjectStore.prototype[k] = function (...a) {
        if (this.name === 'reviewLog') throw new DOMException('Full', 'QuotaExceededError');
        return real.apply(this, a);
      };
    });
    for (const button of ['#ptStart', '#ptDiscard']) {
      await p.click(button);
      await p.click('#ptConfirm');
      await p.waitForFunction(() => document.body.textContent.includes('so the test is kept'));
      assert.equal((await state()).marking, true);
      assert.equal((await state()).marks.filter(m => m !== null).length, 1);
      await p.waitForFunction(() => { const t = [...document.querySelectorAll('*')].filter(e => !e.children.length && e.textContent.includes('so the test is kept')); t.forEach(e => { e.textContent = ''; }); return !document.getElementById('ptForm').inert; });
    }
    await p.evaluate(() => window.repair());
    await p.click('#ptDiscard');
    assert.match(await p.innerText('.confirm'), /It will get no score/);
    await p.click('#ptConfirm');
    await p.waitForFunction(() => !localStorage.getItem('study-sprint-test-run'));
    assert.equal((await logs()).length, before + 1);
    await p.keyboard.press('Escape');

    // ---------- storage full at Submit, then a reload: the old copy comes back, and nothing is saved twice ----------
    before = (await logs()).length;
    await sheetSettled(p);
    await p.reload();
    await p.goto(URL + '#/deck/mk');
    await p.click('#testBtn');
    await p.click('#ptStart');
    await p.waitForSelector('#tInput');
    const right = Object.fromEntries(PAIRS.map(([, back], i) => ['k' + i, back]));
    const qs = (await run()).questions;
    for (let i = 0; i < qs.length; i++) {
      await p.fill('#tInput', i ? right[qs[i].cardId] : 'something else');
      if (i < qs.length - 1) await p.click('#tNext');
    }
    await p.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'study-sprint-test-state') throw new DOMException('Full', 'QuotaExceededError');
        return write.call(this, k, v);
      };
    });
    await p.click('#tSubmit');
    await p.waitForSelector('#tMarkTitle');
    await p.waitForTimeout(300);
    assert.equal((await logs()).length, before);
    await p.reload();
    await p.waitForSelector('#tInput');
    await p.click('#tSubmit');
    await p.waitForSelector('#tMarkTitle');
    await p.keyboard.press('1');
    await p.waitForSelector('#tReview');
    await settled(before + qs.length);
    assert.deepEqual(errors, []);
    console.log('PASS', ui, mode, width, 'marking: who is asked, keys, Previous, saving, resuming, replacing, accepting and time running out');
    await p.close();
  }
} finally { await browser.close(); }
