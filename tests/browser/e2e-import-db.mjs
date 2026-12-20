// db.addImport (onlyIfNoProgress) and db.undoImport (trashed, edited, studied paths), against the real IndexedDB:
//   - a filled schedule is stamped just after the last push (so a real schedule from another device wins the merge) and is still pushed
//   - a card that has progress, or is gone, is not filled
//   - Undo: an added card studied or edited since goes to the trash snapshot together with the rest of its note; others are removed
//   - Undo: only cards this import filled count as "studied" (not any card reviewed since); an updated card edited since is left alone
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ctx = await browser.newContext({ serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');

const r = await page.evaluate(async () => {
  const db = await import('./js/db.js');
  const wait = () => new Promise(res => setTimeout(res, 15));
  const state = (cardId, extra = {}) => ({ cardId, due: Date.now() + 86400000, stability: 3, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: Date.now(), ...extra });
  const log = (cardId, source = 'review') => ({ cardId, timestamp: Date.now(), source, mode: 'flip', rating: 3, correct: true, state: 0 });
  const card = (id, extra = {}) => ({ id, deckId: 'sample', front: id, back: 'b', tags: [], created: 1, ...extra });
  const out = {};
  // ---- onlyIfNoProgress ----
  await db.setSetting('syncState', { userId: 'u', lastSeq: 0, pushedUntil: 5000, lastSync: 1 });
  await db.putMany('cards', ['fa', 'fb', 'fc'].map(id => card(id)));
  await db.saveReview(state('fb'), log('fb'));                       // fb has progress here (a schedule and a review)
  const same = cur => ({ kind: 'same', row: null });
  const res = await db.addImport({ cards: [], cardStates: ['fa', 'fb', 'fc', 'fgone'].map(id => state(id)), reviewLog: ['fa', 'fb', 'fgone'].map(id => log(id, 'anki')),
    updates: ['fa', 'fb', 'fgone'].map(id => ({ id, apply: same })), onlyIfNoProgress: ['fa', 'fb', 'fgone'] });
  out.skipped = [...res.skipped].sort();
  out.fa = await db.get('cardStates', 'fa');
  out.fbLogs = (await db.getCardLogs('fb')).length;
  out.fgone = await db.get('cardStates', 'fgone');
  out.faLogs = (await db.getCardLogs('fa')).length;
  const changes = await db.localChangesSince(5000);
  out.pushed = changes.records.cardStates.some(s => s.cardId === 'fa');
  out.filled = res.undo.filled;
  await db.setSetting('syncState', { userId: 'u', lastSeq: 0, pushedUntil: 0, lastSync: 0 });
  // ---- undo ----
  await db.putMany('cards', ['ua', 'ub', 'uc', 'ud'].map(id => card(id, { back: 'old ' + id })));         // updated by the import: ua, ub; filled: uc, ud
  await db.putMany('decks', [{ id: 'nd', name: 'New deck', course: '', color: '#000', parentId: '', created: 1 }]);
  const added = [card('n1', { deckId: 'nd', noteId: 'N' }), card('n2', { deckId: 'nd', noteId: 'N' }), card('n3', { deckId: 'nd' }), card('n4', { deckId: 'nd' }), card('n5', { deckId: 'nd' })];
  await wait();
  const imp = await db.addImport({ decks: [], cards: added, cardStates: [state('n3'), state('uc'), state('ud')], reviewLog: [log('n3', 'anki'), log('uc', 'anki'), log('ud', 'anki')],
    updates: ['ua', 'ub'].map(id => ({ id, apply: cur => ({ kind: 'updated', row: { ...cur, back: 'new ' + id } }) })), onlyIfNoProgress: ['uc', 'ud'] });
  await wait();
  await db.saveReview(state('n1'), log('n1'));                       // studied: n1 (its note mate n2 comes along)
  const n4 = await db.get('cards', 'n4'); await db.put('cards', { ...n4, back: 'edited later' });          // edited: n4 (never studied)
  await db.put('cards', { ...(await db.get('cards', 'ua')), back: 'my edit' });                           // an updated card edited since
  await db.saveReview(state('uc'), log('uc'));                       // a filled card studied since
  await db.saveReview(state('fc'), log('fc'));                       // a card that is not in the import, studied since
  const u = await db.undoImport(imp.undo);
  out.u = { removed: u.removed, edited: u.edited, studied: u.studied, trashed: u.trashed && u.trashed.cards.map(c => c.id).sort(), trashedLogs: u.trashed && u.trashed.reviewLog.length,
    trashedDecks: u.trashed && u.trashed.decks.map(d => d.id) };
  out.left = (await db.getAll('cards')).filter(c => /^n/.test(c.id)).map(c => c.id);
  out.ua = (await db.get('cards', 'ua')).back; out.ub = (await db.get('cards', 'ub')).back;
  out.uc = { state: !!(await db.get('cardStates', 'uc')), logs: (await db.getCardLogs('uc')).length };
  out.ud = { state: !!(await db.get('cardStates', 'ud')), logs: (await db.getCardLogs('ud')).length };
  out.n3 = { state: !!(await db.get('cardStates', 'n3')), logs: (await db.getCardLogs('n3')).length };
  out.tombs = (await db.getAll('deleted')).filter(t => t.store === 'cards' && /^n/.test(t.id)).map(t => t.id).sort();
  return out;
});
ok(JSON.stringify(r.skipped) === JSON.stringify(['fb', 'fgone']), 'onlyIfNoProgress leaves out a card with progress and a card that is gone: ' + r.skipped);
ok(r.fbLogs === 1 && r.faLogs === 1 && !r.fgone, 'its logs and schedule are not written for them; the card with no progress gets its history');
ok(r.fa?.updatedAt === 5001, 'a filled schedule is stamped just after the last push: ' + r.fa?.updatedAt);
ok(r.pushed, 'and it is still in the next push (localChangesSince)');
ok(JSON.stringify(r.filled) === JSON.stringify(['fa']), 'the import records which cards it filled');
ok(JSON.stringify(r.u.trashed) === JSON.stringify(['n1', 'n2', 'n4']), 'studied n1, its note mate n2 and the edited n4 go to Recently deleted: ' + r.u.trashed);
ok(r.u.trashedLogs === 1, 'the studied card\'s review comes with it into the snapshot');
ok(JSON.stringify(r.left) === '[]', 'every added card is gone from the cards');
ok(!r.n3.state && !r.n3.logs, 'an added card that was left alone is removed with its history');
ok(JSON.stringify(r.tombs) === JSON.stringify(['n1', 'n2', 'n3', 'n4', 'n5']), 'each removed card left a delete marker: ' + r.tombs);
ok(r.u.studied === 1 && r.uc.state && r.uc.logs === 2, 'only the filled card studied since keeps its progress (not the unrelated studied card): ' + r.u.studied);
ok(!r.ud.state && r.ud.logs === 0, 'a filled card nobody studied goes back to no schedule and no logs');
ok(r.u.edited === 1 && r.ua === 'my edit' && r.ub === 'old ub', 'an updated card edited since stays, the other goes back');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
