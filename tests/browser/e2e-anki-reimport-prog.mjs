// Re-importing a deck with its history after a first import without it: a matched card with no progress here gets the Anki history,
// a card studied here keeps its own progress, and Undo takes the added progress away again.
import { chromium } from './pw.mjs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const deckData = name => page.evaluate(async n => {
  const db = await import('./js/db.js');
  const d = (await db.getDecks()).find(d => d.name === n), out = {};
  for (const c of await db.getCardsInDeck(d.id)) out[c.front] = { id: c.id, state: await db.get('cardStates', c.id), logs: await db.getCardLogs(c.id) };
  return out;
}, name);
const tallyOf = async () => (await page.locator('#tally li').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
const openImport = async file => {
  await page.goto('http://localhost:8123/#/decks'); await page.reload(); await page.waitForSelector('.deck');          // (a fresh page: no toast left from the step before)
  await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
  await page.setInputFiles('#fileIn', SP + '/files/' + file);
  await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
  await page.waitForSelector('#preview[data-guids]');
};

// 1. first import, progress switched off: everything is new
await openImport('anki-sched-new.apkg');
await page.click('#ankiProg');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Bio'); await page.click('#saveBtn'); await page.waitForSelector('.crow');
let d = await deckData('Bio');
ok(Object.keys(d).length === 5 && Object.values(d).every(x => !x.state && !x.logs.length), 'first import without progress: 5 new cards');

// 2. a card is studied here
await page.evaluate(async id => {
  const db = await import('./js/db.js');
  await db.saveReview({ cardId: id, due: Date.now() + 3 * 86400000, stability: 3, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: Date.now() },
    { cardId: id, timestamp: Date.now(), source: 'review', mode: 'flip', rating: 3, correct: true, state: 0 });
}, d['Mitochondria'].id);
const mitoBefore = (await deckData('Bio'))['Mitochondria'];

// 3. the same file again, with progress on
await openImport('anki-sched-new.apkg');
const deckId = await page.evaluate(async () => (await (await import('./js/db.js')).getDecks()).find(x => x.name === 'Bio').id);
await page.selectOption('#deckSel', deckId);
await page.waitForFunction(() => document.querySelector('#tally')?.textContent.includes('Progress added'));
ok(await page.isChecked('#ankiProg') && await page.isChecked('#updateOld'), 'progress and update switches are on');
const t = await tallyOf();
ok(JSON.stringify(t) === JSON.stringify(['Up to date · 5', 'Progress added · 1', 'Kept progress here · 1']), 'tally: 1 card gets progress, the studied one keeps its own: ' + t);
ok(!(await page.locator('#tally .warn').count()), 'no warnings in the tally');
ok(/Add progress to 2 cards/.test(await page.textContent('#saveBtn')) && !(await page.isDisabled('#saveBtn')), 'the button offers to add progress when nothing else changes: ' + await page.textContent('#saveBtn'));
await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden]) .toast-link');
ok((await page.textContent('#toast')).includes('Anki progress added to 1 card you already had'), 'toast: ' + await page.textContent('#toast'));
d = await deckData('Bio');
ok(d['Mitochondria'].state?.reps === 1 && d['Mitochondria'].logs.length === 1 && d['Mitochondria'].logs[0].source === 'review', 'the card studied here is untouched (1 review, source review)');
ok(!d['Ribosome'].state && d['Ribosome'].logs.length === 4 && d['Ribosome'].logs.every(l => l.source === 'anki'), 'Forget in Anki: history added, still new');
const blank2 = d['DNA is copied into […]'];
ok(blank2.state && blank2.logs.length === 1 && blank2.logs[0].source === 'anki', 'cloze blank 2: schedule and review from Anki');
ok(!d['Nucleus'].state && !d['Nucleus'].logs.length && !d['[…] is copied into RNA'].state, 'cards with no history in the file stay new');
const all = () => page.evaluate(async () => { const db = await import('./js/db.js'); return { cards: (await db.getAll('cards')).length, logs: (await db.getAll('reviewLog')).length }; });
const counts = await all();

// 4. Undo: back to no state, no logs
await page.click('#toast .toast-link'); await page.waitForSelector('.deck');
await page.waitForTimeout(300);
d = await deckData('Bio');
ok(!d['Ribosome'].state && !d['Ribosome'].logs.length && !d['DNA is copied into […]'].state && !d['DNA is copied into […]'].logs.length, 'Undo: the cards are back to no schedule and no logs');
ok(d['Mitochondria'].state?.reps === 1 && d['Mitochondria'].logs.length === mitoBefore.logs.length, 'Undo leaves the card studied here as it was');
ok((await all()).cards === counts.cards, 'Undo added or removed no cards');

// 5. progress already added once is not added again
await openImport('anki-sched-new.apkg');
await page.selectOption('#deckSel', deckId);
await page.waitForFunction(() => document.querySelector('#tally')?.textContent.includes('Progress added'));
await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden])');
await openImport('anki-sched-new.apkg');
await page.selectOption('#deckSel', deckId);
await page.waitForSelector('#tally');
const again = await tallyOf();
ok(JSON.stringify(again) === JSON.stringify(['Up to date · 5', 'Kept progress here · 1']), 'second time: nothing to add, only the studied card differs: ' + again);
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
