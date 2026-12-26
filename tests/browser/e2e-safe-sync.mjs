// Nothing may put an old copy of a card back: a correction made on one device stays when another device, holding the card from before the
// sync, suspends, flags, tags, edits or rates it. Also: a backup restored while signed out, and "Delete everywhere" when the send fails.
import { chromium, sheetSettled } from './pw.mjs';
import { fakeSupabase } from './fake-supabase.mjs';
const URL0 = 'http://localhost:8123/';
const ok = (cond, msg) => { console.log((cond ? 'PASS' : 'FAIL') + ' ' + msg); if (!cond) process.exitCode = 1; };
const b = await chromium.launch({ autoAddCards: true }), fake = fakeSupabase();
const wait = ms => new Promise(r => setTimeout(r, ms));
async function device() {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
  await ctx.route('https://*.supabase.co/**', fake.handle);
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(URL0 + '#/decks'); await p.waitForSelector('.deck, .empty');
  return p;
}
async function signIn(p, create = false) {
  await p.goto(URL0 + '#/settings'); await p.waitForSelector('#syncEmail', { state: 'attached' });
  await p.fill('#syncEmail', 'me@example.com'); await p.fill('#syncPw', 'secret123');
  await p.click(create ? '#syncCreate' : '#syncForm button[type=submit]');
  await p.waitForFunction(() => /^Synced/.test(document.querySelector('#syncStatus')?.textContent || ''));
}
const sync = p => p.evaluate(async () => (await import('./js/sync.js')).syncNow());
const card = (p, id) => p.evaluate(async id => (await import('./js/db.js')).get('cards', id), id);
const edit = (p, id, changes) => p.evaluate(async ({ id, changes }) => { const db = await import('./js/db.js'); await db.saveCards([{ ...(await db.get('cards', id)), ...changes }]); }, { id, changes });
const saved = async (p, id, test) => { for (let i = 0; i < 100; i++) { const c = await card(p, id); if (c && test(c)) return; await wait(100); } throw new Error('not saved: ' + id + ' ' + test); };
const current = p => p.evaluate(() => 'c' + document.querySelector('#screen').innerText.match(/Front (\d+)/)[1]);

const A = await device();
await A.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now();
  await db.addDeckWithCards({ id: 'd', name: 'Bio', color: '#46A758', created: now }, Array.from({ length: 12 }, (_, i) => ({ id: 'c' + i, deckId: 'd', front: 'Front ' + i, back: 'Back ' + i, tags: [], created: now + i }))); });
await signIn(A, true);
const B = await device(); await signIn(B);
// A corrects the card, and B gets the correction while its screen still holds the old copy.
const correct = async id => { await edit(A, id, { back: 'CORRECTED' }); await sync(A); await sync(B); if ((await card(B, id)).back !== 'CORRECTED') throw new Error('the correction did not arrive'); };
const everywhere = async (id, test, msg) => { await sync(B); await sync(A); for (const p of [A, B]) { const c = await card(p, id); ok(c.back === 'CORRECTED' && test(c), msg + (p === A ? ' (on the other device)' : ' (here)')); } };

await B.goto(URL0 + '#/review/d'); await B.waitForSelector('#flash');
let id = await current(B); await correct(id);
await B.keyboard.press('@'); await saved(B, id, c => c.suspended === true); await everywhere(id, c => c.suspended, 'suspending with @ keeps the correction');
await B.waitForFunction(id => !document.querySelector('#screen').innerText.includes('Front ' + id.slice(1) + '\n'), id);
id = await current(B); await correct(id);
await B.keyboard.press('-'); await saved(B, id, c => c.buriedUntil > 0); await everywhere(id, c => c.buriedUntil > 0, 'burying with - keeps it');

// The answer that makes a card a leech.
await B.goto(URL0 + '#/today');
await B.evaluate(async () => { const db = await import('./js/db.js'); const now = Date.now();
  await db.setSetting('newPerDay', 0);
  await db.putStates([{ cardId: 'c9', state: 2, due: now - 1000, stability: 1, difficulty: 8, reps: 20, lapses: 7, lastReview: now - 3 * 864e5 }]); });
await B.goto(URL0 + '#/review/d'); await B.waitForSelector('#flash'); ok(await current(B) === 'c9', 'the card that is about to become a leech is on screen');
await correct('c9');
await B.keyboard.press('Space'); await B.waitForSelector('.rate'); await B.keyboard.press('1');
await saved(B, 'c9', c => (c.tags || []).includes("leech")); await everywhere('c9', c => c.suspended, 'becoming a leech keeps it');

// The card's panel and the sheet for several cards, both open while the correction arrives.
const openDeck = async () => { await B.goto(URL0 + '#/today'); await sheetSettled(B); await B.goto(URL0 + '#/deck/d'); await B.waitForSelector('.crow'); };
const openPanel = async i => { await openDeck(); await B.locator('.crow', { hasText: `Front ${i}` }).first().click(); await B.waitForSelector('#ceForm'); };
await openPanel(6); await correct('c6');
await B.evaluate(() => document.querySelector('#sheet [data-flag="1"]').click()); await saved(B, 'c6', c => c.flag === 1); await everywhere('c6', c => c.flag === 1, 'a flag from the open panel keeps it');
await openPanel(7); await correct('c7');
await B.fill('#ceTags', 'mine'); await B.evaluate(() => document.querySelector('#ceForm').requestSubmit());
await saved(B, 'c7', c => c.tags.includes("mine")); await everywhere('c7', c => c.tags.includes("mine"), 'saving the tags in the editor keeps the text it did not touch');
const openBulk = async () => { await openDeck(); await B.click('#brSelect'); await B.click('#brAll'); await B.click('#brActions'); await B.waitForSelector('#btTags'); };
await openBulk(); await correct('c10');
await B.evaluate(() => document.querySelector('#sheet [data-flag="3"]').click()); await saved(B, 'c10', c => c.flag === 3); await everywhere('c10', c => c.flag === 3, 'a flag on many cards keeps it');
await openBulk(); await correct('c11');
await B.fill('#btTags', 'exam'); await B.press('#btTags', 'Enter'); await saved(B, 'c11', c => c.tags.includes("exam")); await everywhere('c11', c => c.tags.includes("exam"), 'a tag on many cards keeps it');
ok((await card(B, 'c8')).back === 'Back 8', 'and the other cards are as they were');

// A backup restored while signed out: signing in again brings back what the account has that is newer.
// (c3 was reset once and studied again since: the reset's delete marker is still on the device.)
const study = days => A.evaluate(async days => { const db = await import('./js/db.js'); const now = Date.now();
  await db.putStates([{ cardId: 'c3', state: 2, due: now + days * 864e5, stability: days, difficulty: 5, reps: 3, lapses: 0, lastReview: now }]); }, days);
const dueIn = p => p.evaluate(async () => Math.round(((await (await import('./js/db.js')).get('cardStates', 'c3')).due - Date.now()) / 864e5));
await study(2); await sync(A); await A.evaluate(async () => (await import('./js/db.js')).clearStates(['c3'])); await wait(20); await study(5); await sync(A);
const [file] = await Promise.all([A.waitForEvent('download'), (async () => { await A.goto(URL0 + '#/settings'); await A.waitForSelector('#exportBtn', { state: 'attached' }); await A.evaluate(() => document.querySelector('#exportBtn').click()); })()]);
const path = await file.path();
await wait(20);
await edit(A, 'c0', { front: 'Written after the backup' }); await study(90);
await A.evaluate(async () => (await import('./js/db.js')).deleteCards(['c5']));          // deleted after the backup: restoring is how you get it back
await A.evaluate(async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'd2', name: 'After', color: '#46A758', created: Date.now() }, [{ id: 'z', deckId: 'd2', front: 'New', back: 'card', tags: [], created: Date.now() }]); });
await sync(A);
// (A sync also looks a few minutes back: move the bookmark on to where it stands after more time than that.)
await A.evaluate(async () => { const db = await import('./js/db.js'); const st = (await db.getSettings()).syncState; const { seqLog, ...rest } = st; await db.setSetting('syncState', { ...rest, seqLog: [{ t: Date.now() - 36e5, seq: st.lastSeq, from: st.lastSeq, to: st.lastSeq, n: 0, ok: true }] }); });
await A.evaluate(async () => (await import('./js/sync.js')).signOut());
const back = await A.evaluate(async text => { const db = await import('./js/db.js'); const data = JSON.parse(text); if (db.checkBackup(data)) throw new Error(db.checkBackup(data)); await db.importAll(data); return (await db.getSettings()).syncState; }, (await import('node:fs')).readFileSync(path, 'utf8'));
ok(back.userId && back.lastSeq === 0 && back.pushedUntil === 0, 'restoring while signed out starts the sync bookmarks again, for the same account');
ok((await card(A, 'c0')).front === 'Front 0' && !(await card(A, 'z')), 'the backup is on the device');
ok((await card(A, 'c5'))?.front === 'Front 5', 'with the card that was deleted since');
ok(await dueIn(A) === 5, 'and the schedules of the backup');
await A.goto(URL0 + '#/today'); await signIn(A); await sync(A);
ok((await card(A, 'c0')).front === 'Written after the backup' && (await card(A, 'z'))?.front === 'New', 'signing in again brings back what was newer in the account');
ok((await card(A, 'c5'))?.front === 'Front 5', 'and does not delete the restored card again');
ok(await dueIn(A) === 90, `a card that was reset long ago and studied since keeps its newest schedule (${await dueIn(A)} days)`);
await sync(B); ok((await card(B, 'c5'))?.front === 'Front 5', 'the other device gets it back too');

// "Delete everywhere" with the connection lost at the wrong moment says so.
await A.context().route('https://*.supabase.co/**', r => (A.cut && r.request().method() === 'POST' && /rest\/v1/.test(r.request().url()) ? r.abort() : r.fallback()));
await A.goto(URL0 + '#/today'); await A.goto(URL0 + '#/settings'); await A.waitForSelector('#resetBtn', { state: 'attached' }); await A.evaluate(() => document.querySelector('#resetBtn').click()); await A.waitForSelector('#rsAll');
A.cut = false;
await A.exposeFunction('cutNow', () => { A.cut = true; });
await A.evaluate(() => { const o = IDBObjectStore.prototype.clear; IDBObjectStore.prototype.clear = function () { window.cutNow(); return o.call(this); }; });
await A.click('#rsAll'); await A.waitForFunction(() => /Deleted on this device|Everything deleted/.test(document.getElementById('toast').textContent), null, { timeout: 30000 });
const said = await A.textContent('#toast');
ok(A.cut ? /^Deleted on this device\. Your account couldn't be reached/.test(said) : false, 'Delete everywhere says when the account was not reached: ' + said);
ok(!A.errs.length && !B.errs.length, 'no page errors ' + [...A.errs, ...B.errs].join(' | '));
await b.close();
