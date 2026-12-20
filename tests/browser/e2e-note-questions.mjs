// node tests/browser/run.mjs note-questions
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  p.setDefaultTimeout(6500);
  await p.route(/supabase\.co/, r => r.abort());
  await p.goto('http://localhost:8123/#/decks');
  await p.waitForSelector('main');
  await p.evaluate(async () => {
    const theme = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };
    await (await import('./js/db.js')).setSetting('theme', theme);
    localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
  });
  await p.reload();
  await p.goto('http://localhost:8123/#/import');
  const text = 'Mitosis produces two genetically identical daughter cells. Meiosis produces four haploid cells.\nOsmosis is the movement of water across a selectively permeable membrane.';
  const extra = 'These claims need <b>more evidence</b> before publication.';
  await p.fill('#pasteBox', text + '\n' + extra);
  await p.click('#suggestBtn');
  await p.waitForSelector('.prow.sug');
  assert.equal(await p.locator('.prow.sug').count(), 3);
  assert.equal(await p.locator('.prow.sug .pick:checked').count(), 1);
  await p.click('#sugMissed summary');
  assert.equal(await p.innerText('#sugMissed li'), extra);
  assert.equal(await p.locator('#sugMissed li b').count(), 0);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS suggestions with unticked questions and safe missed text at phone width');
  await p.click('#sugExit');
  assert.ok(await p.isHidden('#sugMissed'));
  await p.fill('#pasteBox', text);
  await p.click('#suggestBtn');
  await p.waitForSelector('.prow.sug');
  assert.ok(await p.isHidden('#sugMissed'));
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.selectOption('#sugKind', 'question');
  assert.equal(await p.locator('.prow.sug:visible').count(), 2);
  const first = p.locator('.prow.sug[data-kind="question"]').first();
  await first.locator('.pick').check();
  await first.locator('[data-side="front"]').fill('What does mitosis produce?');
  await p.selectOption('#deckSel', '__new');
  await p.fill('#newName', 'Cell division');
  await p.click('#saveBtn');
  await p.waitForSelector('.crow');
  const saved = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards'))
    .filter(c => c.deckId === location.hash.split('/')[2]).map(c => c.front).sort());
  assert.deepEqual(saved, ['Osmosis', 'What does mitosis produce?']);
  console.log('PASS switching import modes, filtering, editing and saving only selected cards');
} finally {
  await browser.close();
}
