import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const browser = await chromium.launch();
try {
  for (const ui of ['modern', 'original']) for (const mode of ['light', 'dark']) {
    const width = mode === 'dark' ? 390 : 1280;
    const p = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width === 390, serviceWorkers: 'block' });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:8123/#/decks');
    await p.waitForSelector('.deck');
    await p.evaluate(async theme => {
      const db = await import('./js/db.js');
      await db.setSetting('theme', theme);
      localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
      for (const id of ['a', 'child', 'b', 'target', 'exam']) {
        await db.addDeckWithCards({ id, name: id, color: '#9680ff', created: Date.now(),
          parentId: id === 'child' ? 'a' : '', examDate: id === 'exam' ? '2099-01-01' : '' },
          [{ id, deckId: id, front: id, back: 'answer', tags: [], created: 1 }]);
      }
    }, { ui, mode, skin: 'violet', oled: false });
    await p.reload();
    await p.waitForSelector('#moveDecks');
    const report = () => p.evaluate(async () => {
      const db = await import('./js/db.js');
      return Object.fromEntries((await db.getDecks()).filter(d => d.id !== 'sample').map(d => [d.id, d.parentId]));
    });
    const original = await report();
    await p.click('#moveDecks');
    const check = id => p.check('.move-list input[value="' + id + '"]');
    await check('child');
    await check('a');
    assert.ok(await p.$eval('#moveParent option[value="child"]', o => o.disabled));
    await p.fill('#moveSearch', 'b');
    await check('b');
    await p.selectOption('#moveParent', 'exam');
    assert.ok(await p.isDisabled('#moveSave'));
    await p.selectOption('#moveParent', 'target');
    assert.equal(await p.textContent('#moveSave'), 'Move 2 decks');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('.sheet-in').scrollWidth <= document.querySelector('.sheet-in').clientWidth + 1));
    await p.click('#moveSave');
    await p.waitForSelector('.toast-link');
    assert.deepEqual(await report(), { ...original, a: 'target', b: 'target' });
    await p.click('.toast-link');
    await p.waitForSelector('#toast:has-text("Move undone")');
    assert.deepEqual(await report(), original);
    await p.click('#moveDecks');
    await check('child');
    assert.ok(await p.isDisabled('#moveSave'));
    await p.selectOption('#moveParent', { index: 1 });
    await p.evaluate(async () => {
      const db = await import('./js/db.js');
      await db.saveDeck({ ...await db.getDeck('child'), name: 'Renamed' });
    });
    await p.click('#moveSave');
    await p.waitForSelector('#toast:has-text("Decks changed")');
    assert.deepEqual(await report(), original);
    // Concurrent opposite moves cannot both commit, even with the same starting tree.
    const results = await p.evaluate(async () => {
      const db = await import('./js/db.js');
      const tree = await db.getDecks();
      return Promise.all([db.moveDeckParents(tree, [{ id: 'a', parentId: 'b' }]),
        db.moveDeckParents(tree, [{ id: 'b', parentId: 'a' }])]);
    });
    assert.equal(results.filter(Boolean).length, 1);
    const final = await report();
    assert.ok(!(final.a === 'b' && final.b === 'a'));
    assert.deepEqual(errors, []);
    console.log('PASS', ui, mode, 'selection, move, search, undo, stale save, exam and cycle guards');
    await p.close();
  }
} finally { await browser.close(); }
