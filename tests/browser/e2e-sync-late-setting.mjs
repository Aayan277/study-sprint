// A setting that started to sync in a newer version (fsrsParams7): a device that synced on an older version, which skips the row but moves
// its bookmark past it, asks for it once after the update (LATE_SETTINGS in sync-data.js). Uses the fake Supabase.
// Run with: node tests/browser/run.mjs sync-late
import { chromium, authSubmit } from './pw.mjs';
import { fakeSupabase } from './fake-supabase.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const fake = fakeSupabase();
let direct = 0;              // requests for single settings
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
await ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', route => {
  const u = new URL(route.request().url());
  if (u.pathname === '/rest/v1/sync_items' && u.searchParams.get('store') === 'eq.settings') direct++;
  return fake.handle(route);
});
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(`pageerror ${e.stack}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console ${m.text()}`); });
await page.goto(APP + '#/decks'); await page.waitForSelector('.deck');
const run = (fn, arg) => page.evaluate(fn, arg);
const syncNow = () => run(async () => { const s = await import('./js/sync.js'); await s.syncNow(); return s.lastStatus(); });
const settings = () => run(async () => (await import('./js/db.js')).getSettings());
const settle = async () => { for (let i = 0; i < 6; i++) { const l = await syncNow(); if (l.state === 'done' && !l.sent && !l.applied) return l; } return syncNow(); };

await page.goto(APP + '#/settings'); await page.waitForSelector('#syncBox > :not([hidden])');
await page.fill('#syncEmail', 'me@example.com'); await page.fill('#syncPw', 'secret123'); await authSubmit(page, 'create');
await page.waitForFunction(() => /^Synced/.test(document.querySelector('#syncStatus')?.textContent || ''), null, { timeout: 15000 });
await settle();
ok(direct === 0, 'a device that starts on this version never needs the extra request');

// The other device's FSRS-7 tuning is on the server, and this device's older version has already gone past it.
const uid = fake.userRows('me@example.com')[0].user_id;
const seq = Math.max(...fake.userRows('me@example.com').map(r => r.seq)) + 1;
const tuned = { w: Array(34).fill(0.5), at: Date.now() - 1000, reviews: 900, cards: 90, version: 'fsrs-7' };
fake.rows.set(`${uid}|settings|fsrsParams7`, { user_id: uid, store: 'settings', id: 'fsrsParams7', data: { value: tuned }, deleted: false, updated_at: Date.now() - 1000, seq });
await run(async seq => {
  const db = await import('./js/db.js');
  const { lateSettings, seqLog, ...old } = (await db.getSettings()).syncState;
  await db.setSetting('syncState', { ...old, lastSeq: seq });
}, seq);
ok((await settings()).fsrsParams7 === null, 'before: no FSRS-7 tuning here');
const first = await syncNow();
ok(first.state === 'done' && first.applied === 1, 'the sync that brings it says so, so open screens are drawn again: ' + first.applied);
await settle();
const s = await settings();
ok(JSON.stringify(s.fsrsParams7?.w) === JSON.stringify(tuned.w), 'after the update the tuning arrives, although the bookmark was past it');
ok(direct === 1, 'with one extra request, once: ' + direct);
ok(s.syncState.lastSeq >= seq, 'and the bookmark did not move back');
ok(errors.length === 0, 'no errors: ' + errors.slice(0, 3).join(' | '));
await browser.close();
