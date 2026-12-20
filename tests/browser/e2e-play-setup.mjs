// Exercise a large library through the same form redraws as keyboard and pointer input.
import { chromium } from './pw.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  p.on('pageerror', err => errors.push(err.message));
  await p.goto('http://localhost:8123/#/decks');
  await p.waitForSelector('.deck');
  await p.evaluate(async () => {
    const db = await import('./js/db.js');
    const theme = { ui: 'modern', skin: 'ocean', mode: 'dark', oled: false };
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
    await db.setSetting('theme', theme);
    const top = { id: 'top', name: 'Languages', created: 1, color: '#5c9dff' };
    await db.addDeckWithCards(top, []);
    for (let i = 0; i < 20; i++) {
      const deck = { ...top, id: 'd' + i, name: 'Unit ' + i, parentId: 'top', created: i + 2 };
      await db.addDeckWithCards(deck, Array.from({ length: 500 }, (_, j) => ({
        id: deck.id + '-' + j, deckId: deck.id, front: 'Word ' + i + '-' + j,
        back: 'Meaning ' + i + '-' + j, created: j, tags: []
      })));
    }
  });
  await p.reload();
  await p.goto('http://localhost:8123/#/play');
  await p.selectOption('#pDeck', 'top');
  assert.match(await p.textContent('#pDeck option:checked'), /Languages \(10000\)/);
  const ms = await p.evaluate(() => {
    const times = [];
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      document.querySelector('input[name=fmt]:not(:checked)').click();
      times.push(performance.now() - start);
    }
    return times.sort((a,b) => a-b)[4];
  });
  console.log('PASS 10,000 cards across 20 subdecks, median format change ' + ms.toFixed(1) + 'ms');
  assert.ok(await p.evaluate(() => document.activeElement.matches('input[name=fmt]:checked')));
  await p.selectOption('#pDeck', 'd12');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'pDeck');
  assert.match(await p.textContent('#pDeck option:checked'), /Unit 12 \(500\)/);
  await p.selectOption('#pDeck', 'top');
  assert.match(await p.textContent('#pDeck option:checked'), /Languages \(10000\)/);
  assert.deepEqual(errors, []);
  console.log('PASS Deck switch keeps parent and child counts distinct');
} finally { await browser.close(); }
