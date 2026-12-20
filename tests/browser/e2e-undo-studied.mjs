// Undo of an import after studying (the toast is still there):
//   - an added card that was studied since goes to Recently deleted with its reviews, and restoring it brings the review back
//   - an updated card that was edited since is left as it is (and the toast says so); the other updated cards go back
import { chromium } from './pw.mjs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const fresh = async () => { await page.goto('http://localhost:8123/#/decks'); await page.reload(); await page.waitForSelector('.deck'); };
const openImport = async file => {
  await fresh();
  await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
  await page.setInputFiles('#fileIn', SP + '/files/' + file);
  await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
  await page.waitForSelector('#preview[data-guids]');
};
const study = id => page.evaluate(async id => {
  const db = await import('./js/db.js');
  await db.saveReview({ cardId: id, due: Date.now() + 2 * 86400000, stability: 2, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: Date.now() },
    { cardId: id, timestamp: Date.now(), source: 'review', mode: 'flip', rating: 3, correct: true, state: 0 });
}, id);
const cardByFront = front => page.evaluate(async f => (await (await import('./js/db.js')).getAll('cards')).find(c => c.front === f) || null, front);
const trashEntries = () => page.evaluate(async () => (await import('./js/trash-db.js')).listEntries());

// ---------- an added card that was studied ----------
await openImport('anki-sched-new.apkg');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Fresh'); await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden]) .toast-link');
const nucleus = await cardByFront('Nucleus'), mito = await cardByFront('Mitochondria');
await study(nucleus.id);
await page.click('#toast .toast-link');
await page.waitForFunction(async () => !(await (await import('./js/db.js')).getAll('cards')).some(c => c.front === 'Mitochondria'));
const msg = await page.textContent('#toast');
ok(msg.includes('Import undone') && msg.includes('1 card you studied or changed since is in Recently deleted'), 'toast says what happened: ' + msg);
ok(!(await cardByFront('Mitochondria')) && !(await cardByFront('Nucleus')), 'the added cards are gone from the deck');
ok(!(await page.evaluate(async () => (await (await import('./js/db.js')).getDecks()).some(d => d.name === 'Fresh'))), 'the new deck is gone while it is empty');
await page.waitForFunction(async () => (await (await import('./js/trash-db.js')).listEntries()).length > 0);
const entries = await trashEntries();
ok(entries.length === 1 && entries[0].counts?.cards === 1, 'one Recently deleted entry with 1 card: ' + JSON.stringify(entries[0]?.counts));
const tombs = await page.evaluate(async () => (await (await import('./js/db.js')).getAll('deleted')).filter(t => t.store === 'cards').length);
ok(tombs >= 5, 'every removed card left a delete marker, so sync sends the delete: ' + tombs);
const restored = await page.evaluate(async id => {
  const trash = await import('./js/trash.js'), db = await import('./js/db.js');
  const [entry] = await trash.list();
  const out = await trash.restoreEntry(entry.id);
  return { out, card: await db.get('cards', id), state: await db.get('cardStates', id), logs: await db.getCardLogs(id), deck: (await db.getDecks()).map(d => d.name), after: (await trash.list()).length };
}, nucleus.id);
ok(restored.card?.front === 'Nucleus' && restored.state?.reps === 1 && restored.logs.length === 1 && restored.logs[0].source === 'review', 'restoring brings the card back with its review and schedule');
ok(restored.deck.includes('Fresh'), 'the deck it was in comes back too: ' + restored.deck);
ok(restored.after === 0, 'the entry is used up after restoring');

// ---------- an updated card that was edited since ----------
await openImport('anki-update-v1.apkg');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Upd'); await page.click('#saveBtn'); await page.waitForSelector('.crow');
const before = await page.evaluate(async () => Object.fromEntries((await (await import('./js/db.js')).getAll('cards')).filter(c => c.ankiGuid).map(c => [c.id, c.back])));
const deckId = await page.evaluate(async () => (await (await import('./js/db.js')).getDecks()).find(d => d.name === 'Upd').id);
await openImport('anki-update-v2.apkg');
await page.selectOption('#deckSel', deckId);
await page.waitForSelector('#updRow:not([hidden])');
await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden]) .toast-link');
const after = await page.evaluate(async () => Object.fromEntries((await (await import('./js/db.js')).getAll('cards')).filter(c => c.ankiGuid).map(c => [c.id, c.back])));
const changed = Object.keys(after).filter(id => before[id] !== undefined && before[id] !== after[id]);
ok(changed.length >= 2, `the second import changed ${changed.length} cards`);
const [edited, other] = changed;
await page.evaluate(async id => { const db = await import('./js/db.js'); await db.put('cards', { ...(await db.get('cards', id)), back: 'edited after the import' }); }, edited);
await page.click('#toast .toast-link');
await page.waitForFunction(() => /Import undone/.test(document.querySelector('#toast')?.textContent || ''));
const now = await page.evaluate(async ids => { const db = await import('./js/db.js'); return Object.fromEntries(await Promise.all(ids.map(async id => [id, (await db.get('cards', id)).back]))); }, [edited, other]);
ok(now[edited] === 'edited after the import', 'the card edited since keeps its edit');
ok(now[other] === before[other], 'another updated card went back to what it was');
const msg2 = await page.textContent('#toast');
ok(msg2.includes('1 card you changed since was left as it is'), 'the toast counts it: ' + msg2);
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
