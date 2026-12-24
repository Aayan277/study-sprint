import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 0.7 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(4500);
  const shot = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: process.argv[2] + '/practice-' + name + '.png' });
  };
  await page.goto('http://localhost:8123/#/decks');
  await page.waitForSelector('.deck');
  await page.evaluate(async () => {
    const db = await import('./js/db.js');
    const theme = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    localStorage.setItem('study-sprint-fold-test-custom', '0');
    await db.addDeckWithCards({ id: 'long', name: 'Long cards', color: '#5C9DFF', created: Date.now() },
      Array.from({ length: 6 }, (_, i) => ({ id: 'long' + i, deckId: 'long', created: i,
        front: 'A lengthy question '.repeat(16) + i, back: 'Answer ' + i + ' with more words'.repeat(16) })));
    const words = ['cat', 'dog', 'bird', 'fish', 'rabbit', 'fox'];
    const jp = ['猫', '犬', '鳥', '魚', 'うさぎ', '狐'];
    await db.addDeckWithCards({ id: 'jp', name: 'Japanese animals', color: '#5C9DFF', created: Date.now() },
      words.map((front, i) => ({ id: 'jp' + i, deckId: 'jp', front, back: jp[i], tags: [i ? 'animals' : 'focus'], created: i })));
  });
  await page.reload();
  await page.goto('http://localhost:8123/#/play');
  await page.click('html[data-ui=modern] #playTestBtn');
  await page.selectOption('#ptDeck', 'long');
  // Cards too long to type are asked as self-marked ones, so the test is ready to start with every card in it
  assert.equal(await page.textContent('#ptStart'), 'Start test · 6 questions');
  assert.equal(await page.textContent('#ptNote'), '');
  assert.deepEqual(await page.$$eval('input[name=kind]:checked', l => l.map(i => i.value)), ['self']);
  await page.click('#ptCustomBtn');
  await page.click('label:has(input[name=kind][value=mc])');
  assert.ok(await page.isEnabled('#ptStart'));
  await page.click('#ptCustomBtn');       // closed again: the next deck opens with its own state
  console.log('PASS A deck with long text on both sides starts self-marked, and only uses multiple choice when it is picked');
  await page.selectOption('#ptDeck', 'jp');
  assert.equal(await page.getAttribute('#ptCustomBtn', 'aria-expanded'), 'false');
  assert.equal(await page.textContent('#ptStart'), 'Start test · 6 questions');
  await page.click('label:has(input[name=count][value="5"])');
  assert.equal(await page.textContent('#ptStart'), 'Start test · 5 questions');
  await page.click('label:has(input[name=count][value="all"])');
  await shot('setup');
  await page.setViewportSize({ width: 360, height: 720 });
  await shot('setup-phone');
  await page.setViewportSize({ width: 1280, height: 760 });
  if (await page.getAttribute('#ptCustomBtn', 'aria-expanded') === 'false') await page.click('#ptCustomBtn');
  assert.equal(await page.locator('[name=kind]:checked').count(), 1);
  assert.ok(await page.isChecked('[name=kind][value=typing]'));
  for (const kind of ['mc', 'typing']) await page.click('label:has(input[name=kind][value=' + kind + '])');
  await page.click('[data-tag=focus]');
  assert.equal(await page.textContent('#ptStart'), 'Start test · 1 question');
  assert.ok(await page.isEnabled('#ptStart'));
  await page.click('[data-tag=focus]');
  await page.click('#ptStart');
  await page.waitForSelector('#tPrompt');
  await shot('question');
  assert.equal(await page.getAttribute('#tBar', 'aria-valuenow'), '0');
  await page.click('#tFlag');
  const correct = await page.evaluate(() => {
    const q = JSON.parse(localStorage.getItem('study-sprint-test-run')).questions[0];
    return q.options.indexOf(q.answer);
  });
  await page.locator('.t-opt').nth(correct).click();
  assert.equal(await page.getAttribute('#tBar', 'aria-valuenow'), '1');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await page.context().setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#tPrompt');
  assert.equal(await page.getAttribute('#tBar', 'aria-valuenow'), '1');
  assert.equal(await page.getAttribute('#tFlag', 'aria-pressed'), 'true');
  assert.ok(await page.locator('.t-opt input').nth(correct).isChecked());
  await page.context().setOffline(false);
  console.log('PASS Offline reload preserves the selected option, progress and flag');
  await page.click('.t-nav [data-jump=blank]');
  assert.match(await page.textContent('#tProg'), /2 of 6/);
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone');
  await page.click('#tNavBtn');
  await page.click('#sheet [data-jump=flag]');
  assert.match(await page.textContent('#tProg'), /1 of 6/);
  await page.click('#tSubmit');
  await page.click('#tAskYes');
  await page.waitForSelector('#tResTitle');
  await shot('results');
  await page.click('#tBlank');
  assert.equal(await page.locator('#tReview li:not([hidden])').count(), 5);
  await page.click('#tMoreBtn');
  await page.click('#tRepeatMissed');
  await page.waitForSelector('#tPrompt');
  assert.match(await page.textContent('#tProg'), /1 of 5/);
  assert.deepEqual(errors, []);
  console.log('PASS Modern Play to test, filtered choices, progress, phone navigation and results');
} finally { await browser.close(); }
