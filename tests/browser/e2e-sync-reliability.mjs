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

await browser.close();
