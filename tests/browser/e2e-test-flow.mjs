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
    const words = ['cat', 'dog', 'bird', 'fish', 'rabbit', 'fox'];
    const jp = ['猫', '犬', '鳥', '魚', 'うさぎ', '狐'];
    await db.addDeckWithCards({ id: 'jp', name: 'Japanese animals', color: '#5C9DFF', created: Date.now() },
      words.map((front, i) => ({ id: 'jp' + i, deckId: 'jp', front, back: jp[i], tags: [i ? 'animals' : 'focus'], created: i })));
  });
  await page.reload();
  await page.goto('http://localhost:8123/#/play');
  await page.click('html[data-ui=modern] #playTestBtn');
  await page.selectOption('#ptDeck', 'jp');
  await shot('setup');
  if (await page.getAttribute('#ptCustomBtn', 'aria-expanded') === 'false') await page.click('#ptCustomBtn');
  for (const kind of ['typing', 'tf']) await page.click('label:has(input[name=kind][value=' + kind + '])');
  await page.click('[data-tag=focus]');
  assert.match(await page.textContent('#ptStart'), /Up to 1$/);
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
