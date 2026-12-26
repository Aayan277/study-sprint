// Sync reliability (v4.81): a clock that moves backwards, signing out during a sync, Reset with unsent changes, a clock far ahead,
// the same card answered on two devices, a card added to a deleted deck, and "fresh" syncs. Uses the fake server only (fake-supabase.mjs).
import { chromium } from './pw.mjs';
import { fakeSupabase } from './fake-supabase.mjs';
import { fileURLToPath } from 'node:url';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const APP = 'http://localhost:8123/';
const fake = fakeSupabase();
const HOUR = 3600e3, DAY = 24 * HOUR;
const TS_FSRS = fileURLToPath(new URL('../../node_modules/ts-fsrs/dist/index.mjs', import.meta.url));
let gets = 0;

async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { const real = Date.now; globalThis.__skew = 0; Date.now = () => real() + globalThis.__skew; });
  await ctx.route('https://cdn.jsdelivr.net/npm/ts-fsrs@5.4.2/dist/index.mjs', r => r.fulfill({ path: TS_FSRS, contentType: 'text/javascript' }));
  await ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', route => {
    if (route.request().method() === 'GET' && route.request().url().includes('/rest/v1/sync_items')) gets++;
    return fake.handle(route);
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`ERRLOG ${name} pageerror ${e.message}`));
  await page.goto(APP + '#/decks'); await page.waitForSelector('.deck');
  page.ctx = ctx;
  return page;
}
const ev = (p, fn, arg) => p.evaluate(fn, arg);
const skew = (p, ms) => ev(p, ms => { globalThis.__skew = ms; }, ms);
const sync = p => ev(p, async () => (await import('./js/sync.js')).syncNow());
const signUp = (p, email) => ev(p, async email => (await import('./js/sync.js')).createAccount(email, 'secret123'), email);
const signIn = (p, email) => ev(p, async email => (await import('./js/sync.js')).signIn(email, 'secret123', undefined, { onConflict: async () => 'go' }), email);
const review = (p, cardId, rating = 3, dueDays = 3) => ev(p, async ({ cardId, rating, dueDays }) => {
  const db = await import('./js/db.js');
  return db.saveReview({ cardId, due: Date.now() + dueDays * 864e5, stability: dueDays, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: Date.now() },
    { cardId, timestamp: Date.now(), source: 'review', rating, correct: rating > 1, state: 0, ms: 1000 });
}, { cardId, rating, dueDays });
// An answer scheduled by the app's own FSRS, like Review does.
const realReview = (p, cardId, rating) => ev(p, async ({ cardId, rating }) => {
  const db = await import('./js/db.js'), { rate } = await import('./js/srs.js'), { deckSchedulerOptions } = await import('./js/sched-settings.js');
  const prev = (await db.getAll('cardStates')).find(s => s.cardId === cardId) || null;
  const now = Date.now();
  const next = rate(cardId, prev, rating, deckSchedulerOptions(await db.getSettings(), null), now);
  await db.saveReview(next, { cardId, timestamp: now, source: 'review', mode: 'flip', correct: rating > 1, ms: 1000, rating, state: prev ? prev.state : 0 });
}, { cardId, rating });
const local = (p, store) => ev(p, async store => (await import('./js/db.js')).getAll(store), store);
const pending = p => ev(p, async () => (await import('./js/sync.js')).pendingChanges());
const serverRows = (email, store) => fake.userRows(email).filter(r => r.store === store && !r.deleted);
const section = async (name, fn) => { fake.setDown(false); try { await fn(); } catch (e) { ok(false, `${name}: crashed: ${String(e.message).split('\n')[0]}`); } };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ===== 1. The clock moves backwards after a sync: later changes still go up =====
await section('1. The clock moves backwards after a sync: later changes still go up', async () => {
  const A = await device('A1');
  await skew(A, 2 * HOUR);
  await signUp(A, 'p1@example.com');
  ok((await sync(A)).ok, 'clock back: first sync ok');
  await skew(A, 0);                                   // the clock is corrected
  await review(A, 'sample-0'); await review(A, 'sample-1');
  ok((await pending(A)) > 0, `clock back: the two reviews count as unsent changes (${await pending(A)})`);
  ok((await sync(A)).ok, 'clock back: sync ok');
  ok(serverRows('p1@example.com', 'reviewLog').length === 2 && serverRows('p1@example.com', 'cardStates').length >= 2, 'clock back: both reviews and their schedules reached the server');
  ok((await pending(A)) === 0, 'clock back: nothing is left unsent afterwards');
  await sync(A);
  ok((await pending(A)) === 0, 'clock back: still nothing unsent after another sync (no endless re-sending)');
  const B = await device('B1');
  await signIn(B, 'p1@example.com');
  ok((await local(B, 'reviewLog')).length === 2, 'clock back: a second device gets both reviews');
  // A bookmark an older version left ahead of the clock is healed: everything is sent again once.
  const C = await device('C1');
  await signUp(C, 'p1b@example.com'); await sync(C);
  await review(C, 'sample-2');
  await ev(C, async () => { const db = await import('./js/db.js'); const s = (await db.getSettings()).syncState; const { mono, ...old } = s; await db.setSetting('syncState', { ...old, pushedUntil: Date.now() + 5 * 3600e3 }); });
  ok((await pending(C)) > 0, 'clock back: an old bookmark ahead of the clock still shows the unsent review');
  await sync(C);
  ok(serverRows('p1b@example.com', 'reviewLog').length === 1, 'clock back: an old bookmark ahead of the clock is healed by the next sync');
});

// ===== 2. Signing out (and wiping) while a sync is running =====
await section('2. Signing out (and wiping) while a sync is running', async () => {
  const A = await device('A2');
  await signUp(A, 'p2@example.com');
  await ev(A, async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'k9', name: 'K9', color: '#46A758', created: Date.now() }, Array.from({ length: 5 }, (_, i) => ({ id: 'k9-' + i, deckId: 'k9', front: 'q' + i, back: 'a', tags: [], created: Date.now() }))); });
  await sync(A);
  await skew(A, 5 * 60e3); await sync(A); await skew(A, 10 * 60e3); await sync(A);
  await A.ctx.unroute('https://lakxeftzlpvydzulxrbi.supabase.co/**');
  let slow = true;
  await A.ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', async route => {
    if (slow && route.request().method() === 'GET' && route.request().url().includes('/rest/v1/sync_items')) await wait(1500);
    return fake.handle(route);
  });
  const st = await ev(A, async () => {
    const sync = await import('./js/sync.js'), db = await import('./js/db.js');
    const p = sync.syncNow();
    await new Promise(r => setTimeout(r, 200));
    await sync.signOut({ forget: true });
    await db.resetAll();
    const r = await p;
    const s = await db.getSettings();
    return { ran: r, syncState: s.syncState || null, auth: !!s.syncAuth, cards: (await db.getAll('cards')).length };
  });
  slow = false;
  ok(!st.syncState && !st.auth && st.cards === 0, `sign out mid-sync: nothing of the account is written back (syncState=${JSON.stringify(st.syncState)}, signedIn=${st.auth}, cards=${st.cards})`);
  await signIn(A, 'p2@example.com');
  await sync(A);
  ok((await local(A, 'cards')).filter(c => c.deckId === 'k9').length === 5, 'sign out mid-sync: signing back in downloads everything again');
  // A bookmark from another account is never used.
  await ev(A, async () => { const db = await import('./js/db.js'); await db.setSetting('syncState', { userId: 'someone-else', lastSeq: 1e9, pushedUntil: 0, lastSync: 0 }); });
  await sync(A);
  const s2 = await ev(A, async () => (await (await import('./js/db.js')).getSettings()).syncState);
  ok(s2.userId !== 'someone-else' && s2.lastSeq < 1e9, 'bookmarks of another account are not used');
});

// ===== 3. Reset all data → Just this device, with changes not sent yet =====
await section('3. Reset all data → Just this device, with changes not sent yet', async () => {
  const A = await device('A3');
  await signUp(A, 'p3@example.com');
  fake.setDown(true);
  await review(A, 'sample-0'); await review(A, 'sample-1');
  await A.goto(APP + '#/settings'); await A.waitForSelector('#resetBtn', { state: 'attached' });
  await A.evaluate(() => { document.getElementById('dangerZone').open = true; });
  await A.click('#resetBtn');
  await A.waitForSelector('#sheet[open] #rsHere');
  await A.click('#rsHere');
  await A.waitForSelector('#sheet[open] .warn', { timeout: 15000 });
  const text = await A.textContent('#sheet');
  ok(/haven.t synced yet and would be lost/.test(text), 'reset: warns that unsent changes would be lost');
  ok((await local(A, 'reviewLog')).length === 2, 'reset: nothing was wiped by the first tap');
  fake.setDown(false);
  await A.click('#rsHere');
  await A.waitForSelector('#sheet:not([open])', { state: 'attached' });
  ok((await local(A, 'reviewLog')).length === 0, 'reset: the second tap clears the device');
  // With everything sent, one tap is enough.
  const B = await device('B3');
  await signUp(B, 'p3b@example.com'); await review(B, 'sample-0');
  await B.goto(APP + '#/settings'); await B.waitForSelector('#resetBtn', { state: 'attached' });
  await B.evaluate(() => { document.getElementById('dangerZone').open = true; });
  await B.click('#resetBtn');
  await B.waitForSelector('#sheet[open] #rsHere');
  await B.click('#rsHere');
  await B.waitForSelector('#sheet:not([open])', { state: 'attached' });
  ok((await local(B, 'reviewLog')).length === 0 && serverRows('p3b@example.com', 'reviewLog').length === 1, 'reset: when everything was sent, one tap clears the device and the account keeps the review');
});

// ===== 4. A clock more than a day ahead: devices still agree =====
await section('4. A clock more than a day ahead: devices still agree', async () => {
  const A = await device('A4'), B = await device('B4');
  await signUp(A, 'p4@example.com'); await signIn(B, 'p4@example.com');
  await skew(A, 3 * DAY);
  await ev(A, async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-0'); await db.saveCards([{ ...c, front: 'EDIT-A' }]); });
  await sync(A);
  await skew(B, 2 * DAY);
  await sync(B);
  await ev(B, async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-0'); await db.saveCards([{ ...c, front: 'EDIT-B' }]); });
  await sync(B); await sync(A); await sync(B);
  const front = async p => (await local(p, 'cards')).find(c => c.id === 'sample-0').front;
  const srv = fake.userRows('p4@example.com').find(r => r.store === 'cards' && r.id === 'sample-0').data.front;
  ok(await front(A) === srv && await front(B) === srv, `clock ahead: both devices end with the server's text (A="${await front(A)}", B="${await front(B)}", server="${srv}")`);
});

// ===== 5. The same card answered on two devices while offline =====
await section('5. The same card answered on two devices while offline', async () => {
  const A = await device('A5'), B = await device('B5');
  await signUp(A, 'p5@example.com'); await signIn(B, 'p5@example.com');
  for (const p of [A, B]) await ev(p, async () => { await import('./js/srs.js'); });          // (the scheduler is loaded before the devices go offline)
  await A.ctx.setOffline(true); await B.ctx.setOffline(true);
  await realReview(B, 'sample-0', 3);
  await wait(60);
  await realReview(A, 'sample-0', 1);
  await A.ctx.setOffline(false); await B.ctx.setOffline(false);
  await sync(A); await sync(B); await sync(A); await sync(B);
  const st = async p => (await local(p, 'cardStates')).find(s => s.cardId === 'sample-0');
  const [sa, sb] = [await st(A), await st(B)];
  const srv = fake.userRows('p5@example.com').find(r => r.store === 'cardStates' && r.id === 'sample-0').data;
  const expected = await ev(A, async () => {
    const db = await import('./js/db.js'), { rate } = await import('./js/srs.js'), { deckSchedulerOptions } = await import('./js/sched-settings.js');
    const opts = { ...deckSchedulerOptions(await db.getSettings(), null), fuzz: false };
    let state = null;
    for (const l of (await db.getCardLogs('sample-0'))) state = rate('sample-0', state, l.rating, opts, l.timestamp);
    return state;
  });
  ok(sa.reps === 2 && sb.reps === 2 && sa.stability === expected.stability && sb.stability === expected.stability, `same card on two devices: both answers count, in order (A reps=${sa.reps}, B reps=${sb.reps}, stability ${sa.stability} / ${sb.stability}, expected ${expected.stability})`);
  ok(sa.stability === sb.stability && sa.stability === srv.stability && sa.due === sb.due, 'same card on two devices: both devices and the server hold the same schedule');
  ok((await local(A, 'reviewLog')).length === 2 && serverRows('p5@example.com', 'reviewLog').length === 2, 'same card on two devices: each answer is stored once');
  const before = serverRows('p5@example.com', 'cardStates').length;
  await sync(A); await sync(B);
  ok((await pending(A)) === 0 && (await pending(B)) === 0 && serverRows('p5@example.com', 'cardStates').length === before, 'same card on two devices: it settles (nothing keeps re-sending)');
});

// ===== 6. A card added offline to a deck another device deleted =====
await section('6. A card added offline to a deck another device deleted', async () => {
  const A = await device('A6'), B = await device('B6');
  await signUp(A, 'p6@example.com');
  await ev(A, async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'dk', name: 'DK', color: '#46A758', created: Date.now() }, [{ id: 'dk-0', deckId: 'dk', front: 'q', back: 'a', tags: [], created: Date.now() }]); });
  await sync(A);
  await signIn(B, 'p6@example.com');
  await B.ctx.setOffline(true);
  await ev(A, async () => { await (await import('./js/db.js')).deleteDeck('dk'); });
  await sync(A);
  await wait(30);
  await ev(B, async () => { await (await import('./js/db.js')).saveCards([{ id: 'dk-new', deckId: 'dk', front: 'new q', back: 'a', tags: [], created: Date.now() }]); });
  await review(B, 'dk-0');
  await B.ctx.setOffline(false);
  await sync(B); await sync(A); await sync(B); await sync(A);
  const view = async p => ev(p, async () => { const db = await import('./js/db.js'); const decks = await db.getAll('decks'), cards = await db.getAll('cards'), states = await db.getAll('cardStates'); return { decks, cards, states }; });
  for (const [name, p] of [['A', A], ['B', B]]) {
    const v = await view(p);
    const rec = v.decks.find(d => d.name === 'Recovered');
    const card = v.cards.find(c => c.id === 'dk-new');
    ok(rec && card && card.deckId === rec.id && !v.decks.some(d => d.id === 'dk'), `deleted deck: ${name} keeps the new card in a Recovered deck`);
    ok(v.cards.every(c => v.decks.some(d => d.id === c.deckId)) && v.states.every(s => v.cards.some(c => c.id === s.cardId)), `deleted deck: ${name} has no card without a deck or schedule without a card`);
  }
  const n = fake.userRows('p6@example.com').length;
  await sync(A); await sync(B); await sync(A);
  ok(fake.userRows('p6@example.com').length === n && (await pending(A)) === 0 && (await pending(B)) === 0, 'deleted deck: syncing again changes nothing (no loop)');
});

// ===== 7. Fresh syncs wait for the running one and then run a new one =====
await section('7. Fresh syncs wait for the running one and then run a new one', async () => {
  const A = await device('A7');
  await signUp(A, 'p7@example.com');
  await A.ctx.unroute('https://lakxeftzlpvydzulxrbi.supabase.co/**');
  await A.ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', async route => {
    if (route.request().method() === 'GET' && route.request().url().includes('/rest/v1/sync_items')) { gets++; await wait(600); }
    return fake.handle(route);
  });
  gets = 0;
  const seen = await ev(A, async () => {
    const sync = await import('./js/sync.js');
    const first = sync.syncNow();
    await new Promise(r => setTimeout(r, 150));
    await sync.syncNow({ fresh: true });
    return await new Promise(r => setTimeout(() => r(true), 0));
  });
  ok(seen && gets >= 2, `fresh sync: a second full sync ran before it returned (${gets} reads of the server)`);
});

// ===== 8. Cleaning up cards without a deck never deletes progress that lacks a delete marker =====
await section('8. Orphan cleanup is careful', async () => {
  const A = await device('A8');
  const r = await ev(A, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    const put = (name, v) => new Promise((res, rej) => { const tx = idb.transaction(name, 'readwrite'); tx.objectStore(name).put(v); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    const now = Date.now();
    const base = { due: now, stability: 1, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: now, updatedAt: now };
    await put('cardStates', { cardId: 'never-arrived', ...base });         // its card never reached this device, and nothing says it was deleted
    await put('cardStates', { cardId: 'was-deleted', ...base });
    await put('deleted', { key: 'cards:was-deleted', store: 'cards', id: 'was-deleted', deletedAt: now, synced: true });
    // A card older than its deck's delete stays (it would have been deleted with the deck); a newer one is kept in Recovered.
    await put('deleted', { key: 'decks:zz', store: 'decks', id: 'zz', deletedAt: 5000, synced: true });
    await put('cards', { id: 'old-in-zz', deckId: 'zz', front: 'o', back: 'o', tags: [], created: 1, updatedAt: 1, syncedAt: 1 });
    await put('cards', { id: 'new-in-zz', deckId: 'zz', front: 'n', back: 'n', tags: [], created: 1, updatedAt: 9000 });
    // A subdeck whose parent was deleted goes to the top level.
    await put('deleted', { key: 'decks:pp', store: 'decks', id: 'pp', deletedAt: 5000, synced: true });
    await put('decks', { id: 'kid', name: 'Kid', color: '#46A758', created: 1, parentId: 'pp', updatedAt: 9000 });
    const out = await db.recoverOrphans();
    return { out, states: (await db.getAll('cardStates')).map(x => x.cardId), cards: Object.fromEntries((await db.getAll('cards')).map(c => [c.id, c.deckId])), kid: (await db.getAll('decks')).find(d => d.id === 'kid').parentId };
  });
  ok(r.states.includes('never-arrived') && !r.states.includes('was-deleted'), `orphans: a schedule is deleted only when its card has a delete marker (${r.states.filter(x => !x.startsWith('sample')).join(',')})`);
  ok(r.cards['new-in-zz'] === 'recovered' && r.cards['old-in-zz'] === 'zz', 'orphans: only a card changed after its deck was deleted is recovered');
  ok(r.kid === '', 'orphans: a subdeck whose parent was deleted goes to the top level');
});

// ===== 9. A clock that was far ahead once does not drag change times along =====
await section('9. A clock far ahead once', async () => {
  const A = await device('A9'), B = await device('B9');
  await signUp(A, 'p9@example.com'); await signIn(B, 'p9@example.com');
  await skew(A, 365 * DAY);
  await review(A, 'sample-0');
  await sync(A);
  await skew(A, 0);
  await review(A, 'sample-1');
  await sync(A); await sync(A);
  const top = await ev(A, async () => { const db = await import('./js/db.js'); let m = 0; for (const n of ['decks', 'cards', 'cardStates', 'reviewLog']) for (const r of await db.getAll(n)) m = Math.max(m, r.updatedAt); const st = (await db.getSettings()).syncState; return { m, pu: st.pushedUntil, next: db.stampTime(), now: Date.now() }; });
  ok(top.m <= top.now + DAY + 60e3 && top.pu <= top.now + DAY + 60e3 && top.next <= top.now + DAY + 60e3, `far-ahead clock: nothing stays more than a day ahead (newest record ${top.m - top.now - DAY}ms, bookmark ${top.pu - top.now - DAY}ms, next stamp ${top.next - top.now - DAY}ms over a day)`);
  await ev(A, async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-2'); await db.saveCards([{ ...c, front: 'A-EDIT' }]); });
  await sync(A);
  await skew(B, 2 * DAY);          // (B's clock is wrong too, so its edit is newer than A's copy, which the server kept at most a day ahead)
  await ev(B, async () => { const db = await import('./js/db.js'); await (await import('./js/sync.js')).syncNow(); const c = (await db.getAll('cards')).find(c => c.id === 'sample-2'); await db.saveCards([{ ...c, front: 'B-EDIT' }]); });
  await sync(B); await sync(A);
  ok((await local(A, 'cards')).find(c => c.id === 'sample-2').front === 'B-EDIT' && (await local(B, 'cards')).find(c => c.id === 'sample-2').front === 'B-EDIT', `far-ahead clock: after it is corrected, a later edit from another device wins everywhere (this device stamps by the clock again; A=${(await local(A, 'cards')).find(c => c.id === 'sample-2').front} B=${(await local(B, 'cards')).find(c => c.id === 'sample-2').front} server=${serverRows('p9@example.com', 'cards').find(r => r.id === 'sample-2').data.front})`);
  ok((await local(A, 'reviewLog')).length === 2 && serverRows('p9@example.com', 'reviewLog').length === 2 || console.log('DBG', (await local(A, 'reviewLog')).length, serverRows('p9@example.com', 'reviewLog').length), 'far-ahead clock: both reviews reached the server');
});

// ===== 10. The one-time re-send of an old bookmark skips what it already covered =====
await section('10. Old bookmark re-send', async () => {
  const C = await device('C10');
  await signUp(C, 'p10@example.com'); await sync(C);
  await ev(C, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    const put = (name, v) => new Promise((res, rej) => { const tx = idb.transaction(name, 'readwrite'); tx.objectStore(name).put(v); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    const now = Date.now();
    await put('cards', { id: 'lost-one', deckId: 'sample', front: 'lost', back: 'x', tags: [], created: 1, updatedAt: now - 60e3 });          // made after the clock went back: never sent
    await put('cards', { id: 'fast-one', deckId: 'sample', front: 'fast', back: 'x', tags: [], created: 1, updatedAt: now + 2 * 3600e3 });   // stamped by the fast clock, covered by the old bookmark
    const { mono, ...st } = (await db.getSettings()).syncState;
    await db.setSetting('syncState', { ...st, pushedUntil: now + 5 * 3600e3 });
  });
  await sync(C);
  const ids = serverRows('p10@example.com', 'cards').map(r => r.id);
  ok(ids.includes('lost-one') && !ids.includes('fast-one'), `old bookmark: the lost change is sent, what the bookmark covered is not re-sent (server has lost-one=${ids.includes('lost-one')}, fast-one=${ids.includes('fast-one')})`);
  ok((await pending(C)) === 0, 'old bookmark: nothing is left unsent afterwards');
});

// ===== 11. Two tabs share the change-time floor =====
await section('11. Two tabs', async () => {
  const A = await device('A11');
  const A2 = await A.ctx.newPage(); await A2.goto(APP + '#/decks'); await A2.waitForSelector('.deck');
  const mark = Date.now() + 3 * HOUR;
  await ev(A, async mark => { const db = await import('./js/db.js'); await db.setSetting('syncState', { userId: 'u', lastSeq: 0, pushedUntil: mark, lastSync: 0, mono: true }); }, mark);
  await wait(300);
  const next = await ev(A2, async () => (await import('./js/db.js')).stampTime());
  ok(next > mark, 'two tabs: the other tab never stamps a change before the bookmark');
});

// ===== 12. A sync in another window stops when this one signs out =====
await section('12. Sign out in another window', async () => {
  const A = await device('A12');
  await signUp(A, 'p12@example.com');
  await skew(A, 5 * 60e3); await sync(A); await skew(A, 10 * 60e3); await sync(A);
  const A2 = await A.ctx.newPage(); await A2.goto(APP + '#/decks'); await A2.waitForSelector('.deck');
  await A.ctx.unroute('https://lakxeftzlpvydzulxrbi.supabase.co/**');
  // The sync's download is held until the other window has begun to sign out, so a busy computer can't let the sync finish first.
  const gen = () => ev(A2, async () => (await import('./js/db.js')).syncGeneration());
  const before = await gen(); let downloading = false;
  await A.ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', async route => {
    if (route.request().method() === 'GET' && route.request().url().includes('/rest/v1/sync_items')) {
      downloading = true;
      for (let i = 0; i < 200 && (await gen()) === before; i++) await wait(50);
    }
    return fake.handle(route);
  });
  const slow = ev(A, async () => (await import('./js/sync.js')).syncNow());
  for (let i = 0; i < 200 && !downloading; i++) await wait(50);
  ok(downloading, 'sign out in another window: a sync is in the middle of its download');
  await ev(A2, async () => { await (await import('./js/sync.js')).signOut({ forget: true }); });
  const r = await slow;
  const st = await ev(A, async () => { const s = await (await import('./js/db.js')).getSettings(); return { state: s.syncState || null, auth: !!s.syncAuth }; });
  const shown = await ev(A, async () => (await import('./js/sync.js')).lastStatus().state);
  ok(shown !== 'syncing', `sign out in another window: the stopped window no longer says syncing (${shown})`);
  ok(!r.ok && !st.state && !st.auth, `sign out in another window: the running sync stops and writes nothing back (${JSON.stringify(r)}, state=${JSON.stringify(st.state)})`);
});

// ===== 13. A rebuilt schedule is not saved over an answer given meanwhile =====
await section('13. Rebuilt schedule guard', async () => {
  const A = await device('A13');
  const r = await ev(A, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    const now = Date.now();
    await db.saveReview({ cardId: 'sample-0', due: now, stability: 1, difficulty: 5, reps: 1, lapses: 0, state: 2, lastReview: now }, { cardId: 'sample-0', timestamp: now, source: 'review', rating: 3, correct: true, state: 0, ms: 1 });
    const cur = (await db.getAll('cardStates')).find(x => x.cardId === 'sample-0');
    const stale = await db.saveReplayedState({ ...cur, stability: 99 }, 0, cur.updatedAt - 5);
    const fresh = await db.saveReplayedState({ ...cur, stability: 77 }, 0, cur.updatedAt);
    return { stale, fresh, now: (await db.getAll('cardStates')).find(x => x.cardId === 'sample-0').stability };
  });
  ok(!r.stale && r.fresh && r.now === 77, 'rebuilt schedule: skipped when the schedule changed meanwhile, saved when it did not');
});

// ===== 14. A card added offline before another device deleted its deck =====
await section('14. Card made before the deck was deleted', async () => {
  const A = await device('A14'), B = await device('B14');
  await signUp(A, 'p14@example.com');
  await ev(A, async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'dk', name: 'DK', color: '#46A758', created: Date.now() }, [{ id: 'dk-0', deckId: 'dk', front: 'q', back: 'a', tags: [], created: Date.now() }]); });
  await sync(A); await signIn(B, 'p14@example.com');
  await B.ctx.setOffline(true);
  await skew(B, -2 * DAY);                                         // Monday: B adds a card while offline
  await ev(B, async () => { await (await import('./js/db.js')).saveCards([{ id: 'dk-mon', deckId: 'dk', front: 'monday', back: 'a', tags: [], created: 1 }]); });
  await skew(B, 0);
  await ev(A, async () => { await (await import('./js/db.js')).deleteDeck('dk'); });       // Tuesday: A deletes the deck
  await sync(A);
  await B.ctx.setOffline(false);                                    // Wednesday: B syncs
  await sync(B); await sync(A); await sync(B);
  for (const [name, p] of [['A', A], ['B', B]]) {
    const v = await ev(p, async () => { const db = await import('./js/db.js'); return { decks: await db.getAll('decks'), cards: await db.getAll('cards') }; });
    const rec = v.decks.find(d => d.name === 'Recovered');
    ok(rec && v.cards.find(c => c.id === 'dk-mon')?.deckId === rec.id, `old card, deleted deck: ${name} keeps the card from before the delete in Recovered`);
  }
});

// ===== 15. Reset keeps the sync generation moving =====
await section('15. Reset race', async () => {
  const A = await device('A15');
  const r = await ev(A, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    await new Promise(res => { const tx = idb.transaction('settings', 'readwrite'); tx.objectStore('settings').put(5, 'syncGen'); tx.oncomplete = res; });
    await db.resetAll();
    return db.syncGeneration();
  });
  ok(r === 6, `reset: the sync generation moves on instead of going back to 0 (${r})`);
});

// ===== 16. Editing something that was sent with a fast clock, after the clock is corrected =====
for (const [label, fastMs, legacy] of [['2 minutes fast, old bookmark', 2 * 60e3, true], ['3 days fast', 3 * DAY, false]]) {
  await section('16. ' + label, async () => {
    const A = await device('A16'), B = await device('B16');
    const email = `p16-${fastMs}@example.com`;
    await signUp(A, email); await signIn(B, email);
    await skew(A, fastMs);
    await ev(A, async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-0'); await db.saveCards([{ ...c, front: 'FAST' }]); });
    await sync(A);
    if (legacy) await ev(A, async () => { const db = await import('./js/db.js'); const { mono, ...st } = (await db.getSettings()).syncState; await db.setSetting('syncState', st); });
    await skew(A, 0);
    await sync(A);                                        // (the corrected clock is noticed)
    await ev(A, async () => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-0'); await db.saveCards([{ ...c, front: 'FIXED' }]); });
    await sync(A); await sync(B);
    const srv = fake.userRows(email).find(r => r.store === 'cards' && r.id === 'sample-0').data.front;
    ok(srv === 'FIXED' && (await local(B, 'cards')).find(c => c.id === 'sample-0').front === 'FIXED', `fast clock then corrected (${label}): an edit of what was sent reaches the server and the other device (server="${srv}")`);
  });
}

// ===== 17. A change made with a fast clock that was not sent before the clock was corrected =====
await section('17. Unsent fast-clock change', async () => {
  const A = await device('A17'), B = await device('B17');
  const email = 'p17@example.com';
  const edit = (id, front) => ev(A, async ({ id, front }) => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === id); await db.saveCards([{ ...c, front }]); }, { id, front });
  const front = async (p, id) => (await local(p, 'cards')).find(c => c.id === id).front;
  const onServer = id => fake.userRows(email).find(r => r.store === 'cards' && r.id === id)?.data.front;
  await signUp(A, email); await signIn(B, email); await sync(A);
  await skew(A, 3 * DAY); await edit('sample-0', 'FAST');       // not synced yet
  await skew(A, 0);
  await sync(A);
  ok(onServer('sample-0') === 'FAST', `unsent fast change: it reaches the server after the clock is corrected (server="${onServer('sample-0')}")`);
  await edit('sample-1', 'NEW EDIT');                            // a card the server already has
  await review(A, 'sample-2');
  ok((await pending(A)) > 0, 'unsent fast change: changes made after that sync count as not sent yet');
  await sync(A); await sync(A); await sync(B);
  ok(onServer('sample-1') === 'NEW EDIT' && await front(A, 'sample-1') === 'NEW EDIT' && await front(B, 'sample-1') === 'NEW EDIT', `unsent fast change: a later edit is kept here, on the server and on the other device (A="${await front(A, 'sample-1')}" server="${onServer('sample-1')}" B="${await front(B, 'sample-1')}")`);
  ok(serverRows(email, 'reviewLog').length === 1 && (await local(B, 'reviewLog')).length === 1, 'unsent fast change: a later review reaches the server and the other device');
  await edit('sample-0', 'AFTER'); await sync(A); await sync(B);
  ok(onServer('sample-0') === 'AFTER' && await front(B, 'sample-0') === 'AFTER', `unsent fast change: an edit of that same card also gets through (server="${onServer('sample-0')}")`);
  ok((await pending(A)) === 0, 'unsent fast change: nothing is left unsent at the end');
});

// ===== 18. A day off added right after a fast clock was corrected, before the next sync =====
for (const [label, fastMs, legacy] of [['3 days fast', 3 * DAY, false], ['3 days fast, old bookmark', 3 * DAY, true]]) {
  await section('18. ' + label, async () => {
    const A = await device('A18'), B = await device('B18');
    const email = `p18-${legacy ? 'old' : 'new'}@example.com`;
    const setDays = days => ev(A, async days => { const db = await import('./js/db.js'); await db.setSetting('restDays', Object.fromEntries(days.map((d, i) => [d, { on: true, at: i + 1 }]))); }, days);
    await signUp(A, email); await signIn(B, email);
    await skew(A, fastMs);
    await setDays(['2026-12-20']); await sync(A);
    for (let i = 1; i <= 3; i++) { await skew(A, fastMs + i * 10 * 60e3); await sync(A); }       // (past the few minutes of changes that every sync reads again, which would hide the loss)
    if (legacy) await ev(A, async () => { const db = await import('./js/db.js'); const { mono, ...st } = (await db.getSettings()).syncState; await db.setSetting('syncState', { ...st, pushedUntil: Date.now() }); });
    await skew(A, 0);
    await setDays(['2026-12-20', '2026-12-21']);
    await sync(A); await sync(A); await sync(B);
    const srv = Object.keys(fake.userRows(email).find(r => r.store === 'settings' && r.id === 'restDays').data.value).sort().join();
    const there = await ev(B, async () => Object.keys((await (await import('./js/db.js')).getSettings()).restDays).sort().join());
    ok(srv === '2026-12-20,2026-12-21' && there === srv, `day off after a corrected clock (${label}): it reaches the server and the other device (server=${srv} B=${there})`);
    ok((await pending(A)) === 0, `day off after a corrected clock (${label}): nothing is left unsent`);
  });
}

// ===== 19. Two windows, a clock less than a day fast that was corrected: the other window's changes go up too =====
await section('19. Two windows after a corrected clock', async () => {
  const A = await device('A19'), B = await device('B19');
  const email = 'p19@example.com';
  const edit = (p, id, front) => ev(p, async ({ id, front }) => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === id); await db.saveCards([{ ...c, front }]); }, { id, front });
  const onServer = id => fake.userRows(email).find(r => r.store === 'cards' && r.id === id)?.data.front;
  await signUp(A, email); await signIn(B, email); await sync(A);
  const A2 = await A.ctx.newPage(); await A2.goto(APP + '#/decks'); await A2.waitForSelector('.deck');
  await ev(A2, async () => { await (await import('./js/db.js')).getSettings(); });
  await skew(A, 2 * HOUR); await edit(A, 'sample-0', 'FAST'); await skew(A, 0);       // (not synced before the correction)
  await sync(A); await wait(300);
  await edit(A2, 'sample-1', 'OTHER WINDOW');
  ok((await pending(A)) > 0, 'two windows: a change made in the other window counts as not sent yet');
  await sync(A); await sync(B);
  const [here, there] = [(await local(A, 'cards')).find(c => c.id === 'sample-1').front, (await local(B, 'cards')).find(c => c.id === 'sample-1').front];
  ok(onServer('sample-1') === 'OTHER WINDOW' && here === 'OTHER WINDOW' && there === 'OTHER WINDOW', `two windows: the other window's edit is kept, sent and reaches the other device (server="${onServer('sample-1')}" here="${here}" there="${there}")`);
});

// (The same, step by step: a sync in one window reads a change stamped 2 hours ahead and saves its bookmark there. The other window must hear of it.)
await section('19b. The other window hears of the bookmark', async () => {
  const A = await device('A19b');
  const A2 = await A.ctx.newPage(); await A2.goto(APP + '#/decks'); await A2.waitForSelector('.deck');
  await ev(A2, async () => { await (await import('./js/db.js')).getSettings(); });
  const mark = await ev(A, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    await new Promise(res => { const tx = idb.transaction('cards', 'readwrite'); tx.objectStore('cards').put({ id: 'ahead', deckId: 'sample', front: 'x', back: 'x', tags: [], created: 1, updatedAt: Date.now() + 2 * 3600e3 }); tx.oncomplete = res; });
    const { latest } = await db.localChangesSince(0);
    await db.saveSyncState({ userId: 'u', lastSeq: 0, pushedUntil: latest, lastSync: 0, mono: true }, await db.syncGeneration());
    return latest;
  });
  await wait(300);
  const next = await ev(A2, async () => (await import('./js/db.js')).stampTime());
  ok(next > mark, `two windows: the other window stamps its changes after the new bookmark (${Math.round((next - mark) / 1000)} s after it)`);
});

// (A window opened after this one already knew of the later time, but before the bookmark was saved, must still hear of it.)
await section('19c. A window opened in between', async () => {
  const A = await device('A19c');
  const mark = await ev(A, async () => { const db = await import('./js/db.js'); await db.getSettings(); const m = Date.now() + 5 * 3600e3; db.raiseStampFloor(m); return m; });
  const A2 = await A.ctx.newPage(); await A2.goto(APP + '#/decks'); await A2.waitForSelector('.deck');
  await ev(A2, async () => { await (await import('./js/db.js')).getSettings(); });
  await ev(A, async mark => { const db = await import('./js/db.js'); await db.saveSyncState({ userId: 'u', lastSeq: 0, pushedUntil: mark, lastSync: 0, mono: true }, await db.syncGeneration()); }, mark);
  await wait(300);
  const next = await ev(A2, async () => (await import('./js/db.js')).stampTime());
  ok(next > mark, `two windows: a window opened in between also stamps after the bookmark (${Math.round((next - mark) / 1000)} s after it)`);
});

// ===== 19d. Counting what is not sent yet does not move the change times =====
await section('19d. Counting unsent changes', async () => {
  const A = await device('A19d');
  // (Before the first sync heals an old bookmark, a change stamped after a counted fast-clock one would be taken for sent.)
  const ahead = await ev(A, async () => {
    const db = await import('./js/db.js'), { pendingChanges } = await import('./js/sync.js'), idb = await db.openDB();
    await new Promise(res => { const tx = idb.transaction('cards', 'readwrite'); tx.objectStore('cards').put({ id: 'fast', deckId: 'sample', front: 'x', back: 'x', tags: [], created: 1, updatedAt: Date.now() + 5 * 3600e3 }); tx.oncomplete = res; });
    await pendingChanges();
    return db.stampTime() - Date.now();
  });
  ok(ahead < 60e3, `counting unsent changes: the next change is still stamped by the clock (${Math.round(ahead / 1000)} s ahead)`);
});

// ===== 20. The app is reopened after a fast clock was corrected, then the same card is edited again =====
await section('20. Reopened after a corrected clock', async () => {
  const A = await device('A20');
  const email = 'p20@example.com';
  const edit = front => ev(A, async front => { const db = await import('./js/db.js'); const c = (await db.getAll('cards')).find(c => c.id === 'sample-0'); await db.saveCards([{ ...c, front }]); }, front);
  await signUp(A, email); await sync(A);
  await skew(A, 3 * DAY); await edit('FAST'); await skew(A, 0);
  await sync(A);
  await A.reload(); await A.waitForSelector('.deck');
  await edit('AFTER REOPEN'); await sync(A); await sync(A);
  const srv = fake.userRows(email).find(r => r.store === 'cards' && r.id === 'sample-0').data.front, here = (await local(A, 'cards')).find(c => c.id === 'sample-0').front;
  ok(srv === 'AFTER REOPEN' && here === 'AFTER REOPEN', `reopened after a corrected clock: the new edit is kept and sent (server="${srv}" here="${here}")`);
  ok((await pending(A)) === 0, 'reopened after a corrected clock: nothing is left unsent');
});

// ===== 21. A change stamped far ahead does not make the app forget a bookmark that is a little ahead =====
await section('21. Far-ahead change and a bookmark ahead', async () => {
  const A = await device('A21');
  const r = await ev(A, async () => {
    const db = await import('./js/db.js'), idb = await db.openDB();
    const mark = Date.now() + 12 * 3600e3;
    await db.setSetting('syncState', { userId: 'u', lastSeq: 0, pushedUntil: mark, lastSync: 0, mono: true });
    await new Promise(res => { const tx = idb.transaction('cards', 'readwrite'); tx.objectStore('cards').put({ id: 'far', deckId: 'sample', front: 'far', back: 'x', tags: [], created: 1, updatedAt: Date.now() + 3 * 864e5 }); tx.oncomplete = res; });
    await db.localChangesSince(mark);
    return { next: db.stampTime(), mark, now: Date.now() };
  });
  ok(r.next > r.mark && r.next < r.now + DAY, `far-ahead change: new changes are still stamped just after the bookmark (${Math.round((r.next - r.mark) / 1000)} s after it)`);
});

await browser.close();
