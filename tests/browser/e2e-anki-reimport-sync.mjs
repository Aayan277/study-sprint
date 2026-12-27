// Signed in, re-importing a deck with its history: if the sync before the fill can't finish, cards you already had get no Anki history
// (their reviews from another device may not be here yet) and the toast says so. Once sync works, importing again adds it.
import { chromium, authSubmit } from './pw.mjs';
import { fakeSupabase } from './fake-supabase.mjs';
const SP = process.argv[2];
const APP = 'http://localhost:8123/';
const SUPA = 'https://lakxeftzlpvydzulxrbi.supabase.co/**';
const browser = await chromium.launch();
const fake = fakeSupabase();
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await ctx.route(SUPA, fake.handle);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Sync failed|Failed to load resource|ERR_FAILED|TypeError: Failed to fetch/.test(m.text())) errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const deckData = name => page.evaluate(async n => {
  const db = await import('./js/db.js');
  const d = (await db.getDecks()).find(d => d.name === n), out = {};
  for (const c of await db.getCardsInDeck(d.id)) out[c.front] = { state: await db.get('cardStates', c.id), logs: await db.getCardLogs(c.id) };
  return out;
}, name);
const openImport = async file => {
  await page.goto(APP + '#/decks'); await page.reload(); await page.waitForSelector('.deck, .empty');
  await page.goto(APP + '#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
  await page.setInputFiles('#fileIn', SP + '/files/' + file);
  await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
  await page.waitForSelector('#preview[data-guids]');
};
const pickBio = async () => {
  const id = await page.evaluate(async () => (await (await import('./js/db.js')).getDecks()).find(x => x.name === 'Bio').id);
  await page.selectOption('#deckSel', id);
  await page.waitForFunction(() => document.querySelector('#tally')?.textContent.includes('Progress added'));
};

// sign in (fake server)
await page.goto(APP + '#/decks'); await page.waitForSelector('.deck, .empty');
await page.goto(APP + '#/settings'); await page.waitForSelector('#syncBox > :not([hidden])');
await page.fill('#syncEmail', 'me@example.com'); await page.fill('#syncPw', 'secret123'); await authSubmit(page, 'create');
await page.waitForFunction(() => /^Synced/.test(document.querySelector('#syncStatus')?.textContent || ''), null, { timeout: 15000 });
ok(true, 'signed in to the fake server');

// 1. first import without progress
await openImport('anki-sched-new.apkg');
await page.click('#ankiProg');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Bio'); await page.click('#saveBtn'); await page.waitForSelector('.crow');
ok(Object.values(await deckData('Bio')).every(x => !x.state && !x.logs.length), 'first import: all new');

// 2. the server fails: re-import with progress adds none to cards already here, and says so
await ctx.unroute(SUPA, fake.handle);
await ctx.route(SUPA, r => r.abort());
await openImport('anki-sched-new.apkg');
await pickBio();
await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden])', { timeout: 20000 });
const t = await page.textContent('#toast');
ok(/after syncing to add it/.test(t) && /Couldn't sync first, so Anki progress wasn't added to cards you already had/.test(t), 'toast warns: ' + t);
ok(!/Anki progress added to/.test(t), 'toast does not claim progress was added');
let d = await deckData('Bio');
ok(Object.values(d).every(x => !x.state && !x.logs.length), 'no Anki history was written to the cards already here');

// 3. the server works again: importing again adds it, with no warning
await ctx.unroute(SUPA);
await ctx.route(SUPA, fake.handle);
await openImport('anki-sched-new.apkg');
await pickBio();
await page.click('#saveBtn'); await page.waitForSelector('#toast:not([hidden])', { timeout: 20000 });
const t2 = await page.textContent('#toast');
ok(/Anki progress added to/.test(t2) && !/Couldn't sync first/.test(t2), 'synced: progress added, no warning: ' + t2);
d = await deckData('Bio');
ok(d['Ribosome'].logs.length === 4 && d['Ribosome'].logs.every(l => l.source === 'anki'), 'the history is there now');

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
