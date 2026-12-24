import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('http://localhost:8123/#/decks');
  await p.waitForSelector('.deck');
  await p.evaluate(async () => {
    const db = await import('./js/db.js');
    const { daysAgoStart } = await import('./js/stats-calc.js');
    const theme = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    const states = [], logs = [];
    const names = ['Japanese vocabulary', 'Organic chemistry', 'World history', 'Human anatomy', 'Economics', 'Spanish verbs', 'Neuroscience', 'Music theory', 'Geography', 'Calculus'];
    const colors = ['#9680ff','#fa9564','#55c9a4','#ef839f','#68adff','#f7bb56','#91cf77','#b794f5','#6ed3e5','#e87a75'];
    for (let i = 0; i < names.length; i++) {
      const id = 'd' + i, total = 50 + (i % 4) * 50, seen = total - 10 - i;
      const cards = Array.from({ length: total }, (_, j) => ({
        id: id + '-' + j, deckId: id, created: j, front: names[i] + ' ' + (j + 1), back: 'Answer ' + j, tags: []
      }));
      await db.addDeckWithCards({ id, name: names[i], color: colors[i], created: i + 1 }, cards);
      for (let j = 0; j < seen; j++) {
        const cardId = cards[j].id;
        states.push({ cardId, state: 2, reps: 4, lapses: j % 3, stability: j % 43 + 1, difficulty: 2 + j % 8,
          lastReview: daysAgoStart(2), due: daysAgoStart(j < 5 + i ? 0 : -(1 + j % 19)), updatedAt: Date.now() });
      }
      for (let j = 0; j < (i === 8 ? 4 : i === 9 ? 0 : 80 + i * 12); j++) {
        const correct = j % 20 >= [2,6,1,3,4,2,5,1,3][i];
        logs.push({ cardId: cards[j % seen].id, timestamp: daysAgoStart((j * 7 + i) % 39) + j,
          source: 'review', mode: 'flip', state: 2, correct, rating: correct ? 3 : 1, ms: 8000 + j * 40 });
      }
    }
    await db.putStates(states);
    await db.putMany('reviewLog', logs);
  });
  await p.reload();
  await p.waitForSelector('.md-head');
  await p.goto('http://localhost:8123/#/stats');
  await p.waitForSelector('#deckCompare');
  const measure = () => p.evaluate(() => ({
    height: document.documentElement.scrollHeight, tiles: document.querySelectorAll('.mtile').length,
    trend: Math.round(document.querySelector('.trend-key').getBoundingClientRect().top),
    hardest: Math.round(document.querySelector('#hardTitle').getBoundingClientRect().top),
    compare: document.querySelector('#deckCompare')?.getBoundingClientRect().top
  }));
  console.log('PASS desktop', await measure());
  assert.equal(await p.locator('#forecast').count(), 0);
  assert.equal(await p.locator('#hardList li:visible summary small').count(), 5);
  assert.equal(await p.locator('[data-card=intervals] .insight-row').count(), 5);
  assert.equal(await p.locator('[data-card=progress] .level-line').count(), 4);
  assert.equal(await p.locator('[data-card=trend] tbody tr').count(), 30);
  assert.ok(await p.locator('#hardList').evaluate(list => list.offsetHeight < 300));
  await p.screenshot({ path: process.argv[2] + '/library-desktop.png', fullPage: true });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForSelector('.trend-key');
  console.log('PASS phone', await measure());
  await p.screenshot({ path: process.argv[2] + '/library-phone.png', fullPage: true });
  await p.click('#hardList summary');
  assert.ok(await p.isVisible('#hardList .hard-reveal'));
  await p.click('#hardList summary');
  await p.click('#hardAll');
  assert.equal(await p.locator('#hardList li:visible').count(), 10);
  await p.click('#hardAll');
  const rows = p.locator('[data-compare]');
  assert.equal(await rows.count(), 5);
  assert.equal(await rows.first().getAttribute('data-compare'), 'd1');
  assert.equal(await rows.first().locator('.dc-rate').textContent(), '68%');
  assert.equal((await measure()).tiles, 0);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    await p.waitForSelector('#deckCompare');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.dc-row')].every(row => row.scrollWidth <= row.clientWidth + 1)), 'overflow at ' + width);
  }
  await p.click('#compareMore');
  assert.equal(await rows.count(), 10);
  assert.equal(await rows.last().locator('.dc-rate').textContent(), '–');
  await p.selectOption('#compareSort', 'reviews');
  assert.equal(await rows.first().getAttribute('data-compare'), 'd7');
  await p.selectOption('#compareSort', 'due');
  const dues = await rows.locator('.dc-due').allTextContents();
  assert.deepEqual(dues.map(Number), dues.map(Number).sort((a, b) => b - a));
  await p.click('[data-period="7"]');
  await p.waitForSelector('[data-period="7"][aria-pressed="true"]');
  assert.equal(await p.inputValue('#compareSort'), 'due');
  await p.click('[data-period="30"]');
  await p.waitForSelector('[data-period="30"][aria-pressed="true"]');
  await p.click('#compareMore');
  await p.click('.dc-detail summary');
  await p.waitForSelector('#retSplit .rs-row');
  await p.click('#editBtn');
  for (const id of ['forecast','improved','deckTime','recallTime','learned','mastery']) {
    await p.click('#edAdd');
    await p.click('.aw-item[data-id=' + id + ']');
    await p.waitForSelector('.ed-unit[data-card=' + id + ']');
  }
  await p.click('#edDone');
  await p.waitForSelector('#forecast');
  await p.reload();
  await p.waitForSelector('#forecast');
  for (const id of ['forecast','improved','deckTime','recallTime','learned','mastery']) {
    assert.ok(await p.isVisible('[data-card=' + id + ']'));
  }
  assert.equal(await p.locator('#forecast .col').count(), 28);
  assert.equal(await p.locator('#forecast .col').evaluateAll(cols => cols.reduce((n,c) => n+parseInt(c.dataset.tip,10),0)),1005);
  for (const width of [320,390,768,1024,1440]) {
    await p.setViewportSize({ width, height:900 });
    await p.waitForSelector('#forecast');
    assert.ok(await p.evaluate(() => {
      const range = document.createRange();
      let right = -Infinity;
      return [...document.querySelectorAll('#forecast .chart-x span')].every(label => {
        if (!label.textContent || getComputedStyle(label).visibility === 'hidden') return true;
        range.selectNodeContents(label);
        const rect = range.getBoundingClientRect(), gap = rect.left - right;
        right = rect.right;
        return gap >= 2;
      });
    }), 'forecast label overlap at ' + width);
  }
  await p.click('#showGrid');
  assert.equal(await p.locator('.mtile').count(), 500);
  await p.selectOption('#compareSort', 'retention');
  await p.click('[data-compare="d1"]');
  await p.waitForSelector('.ready-card');
  assert.equal(await p.textContent('.pc-reviews .big'), '72');
  assert.equal(await p.textContent('.pc-ret .big'), '68%');
  assert.equal(await rows.count(), 0);
  assert.equal(await p.locator('.mtile').count(), 0);
  await p.click('#showGrid');
  assert.equal(await p.locator('.mtile').count(), 100);
  await p.click('.mtile');
  await p.waitForSelector('#mDetail .meta');
  console.log('PASS ranked rows, no overflow, drill-down matches the deck, full charts and individual cards remain accessible');
  await p.goto('http://localhost:8123/#/stats');
  await p.click('#editBtn');
  await p.click('#edReset');
  await p.click('[data-act=reset-yes]');
  await p.waitForSelector('.ed-unit[data-card=trend]');
  await p.waitForSelector('.ed-unit[data-card=forecast]', { state:'detached' });
  await p.click('#edDone');
  assert.equal(await p.evaluate(async () => (await (await import('./js/db.js')).getSettings()).statsLayout), null);
  // Five decks in light mode. All rows should fit without an expander.
  await p.evaluate(async () => {
    const db = await import('./js/db.js');
    for (let i = 5; i < 10; i++) await db.deleteDeck('d' + i);
    const theme = { ui: 'modern', skin: 'ocean', mode: 'light', oled: false };
    await db.setSetting('theme', theme);
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
  });
  await p.reload();
  await p.waitForSelector('html[data-theme="light"] #deckCompare');
  assert.equal(await rows.count(), 5);
  assert.equal(await p.locator('#compareMore').count(), 0);
  assert.equal(await rows.first().getAttribute('data-compare'), 'd1');
  await p.screenshot({ path: process.argv[2] + '/library-light.png' });
  await p.setViewportSize({ width: 375, height: 812 });
  await p.waitForSelector('.trend-key');
  assert.equal(await rows.count(), 5);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS five decks in light mode fit without an expander or sideways scroll');
  // Two repeat misses across decks, plus one card with just one miss.
  await p.evaluate(async () => {
    const db = await import('./js/db.js');
    const { daysAgoStart } = await import('./js/stats-calc.js');
    const rows = ['d0-49', 'd1-99', 'd2-149'].flatMap((cardId, i) =>
      (i === 2 ? [1] : [1, 2]).map(day => ({ cardId, timestamp: daysAgoStart(day) + 60000 + i,
        source: 'review', mode: 'flip', state: 2, correct: false, rating: 1, ms: 5000 })));
    await db.putMany('reviewLog', rows);
  });
  await p.reload();
  await p.click('[data-pattern=repeat]');
  const misses = await p.textContent('#hardList');
  assert.match(misses, /Japanese vocabulary 50/);
  assert.match(misses, /Organic chemistry 100/);
  assert.doesNotMatch(misses, /World history 150|undefined/);
  const count = await p.locator('#hardList li').count();
  assert.equal(await p.textContent('#drillBtn'), 'Review ' + count);
  await p.click('#drillBtn');
  await p.waitForSelector('#flash');
  assert.equal(await p.getAttribute('#rvProg', 'aria-valuemax'), String(count));
  console.log('PASS multi-deck repeat misses launch the filtered review');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
