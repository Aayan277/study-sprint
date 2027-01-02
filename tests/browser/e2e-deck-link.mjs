// A deck shared with a link, from both ends: making, updating and removing the link (Share sheet, Settings → Sync → Shared links), and
// opening it as a brand-new visitor. Then how the three screens fit, in both styles, light and dark, on a phone and a computer.
import { chromium, realChromium, deckMenu, authSubmit, sheetSettled } from './pw.mjs';
import { fakeSupabase } from './fake-supabase.mjs';
const OUT = process.argv[2];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const APP = 'http://localhost:8123/';
const errors = [];
const fake = fakeSupabase();
const browser = await chromium.launch({ autoAddCards: true }), fresh = await realChromium.launch();
const open = async (b, opts = {}) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  await ctx.route('https://lakxeftzlpvydzulxrbi.supabase.co/**', fake.handle);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.stack));
  return page;
};
const has = async (page, sel) => (await page.locator(sel).count()) > 0;
const openShare = async page => { await page.goto(APP + '#/decks'); await page.waitForSelector('.deck, .md-row'); await page.goto(APP + '#/deck/x'); await deckMenu(page); await page.click('#shareDeck'); await page.waitForSelector('#shLink button, #shLink .note'); };

// ---------- making a link ----------
const page = await open(browser);
await page.goto(APP + '#/decks'); await page.waitForSelector('.deck');
await page.evaluate(async () => {
  const db = await import('./js/db.js');
  const now = Date.now();
  await db.addDeckWithCards({ id: 'x', name: 'Bio <b>1</b>', color: '#46A758', created: now }, [
    { id: 'x0', deckId: 'x', front: 'Mitochondria <img src=x onerror=alert(1)>', back: '**Makes** ATP', tags: ['cells'], noteExtra: 'power', created: 1 },
    { id: 'x1', deckId: 'x', front: 'What is this?', back: 'A nucleus', frontImage: 'm1', tags: [], created: 2 }]);
  await db.addDeckWithCards({ id: 'y', name: 'Unit 2', color: '#3E63DD', parentId: 'x', created: now + 1 },
    Array.from({ length: 24 }, (_, i) => ({ id: 'y' + i, deckId: 'y', front: 'Term ' + i, back: 'Meaning ' + i, tags: [], created: 10 + i })));
});
await openShare(page);
ok(await has(page, '#lkSignIn') && await has(page, '#shGo'), 'signed out: a way to sign in, and the file still works');
await page.click('#lkSignIn'); await page.waitForSelector('#syncEmail');
await page.fill('#syncEmail', 'me@example.com'); await page.fill('#syncPw', 'secret123'); await authSubmit(page, 'create');
await page.waitForFunction(() => /^Synced/.test(document.querySelector('#syncStatus')?.textContent || ''), null, { timeout: 15000 });

fake.setShareSql(false);
await openShare(page); await page.click('#lkMake'); await page.waitForSelector('#lkErr:not([hidden])');
ok(/aren't available/.test(await page.textContent('#lkErr')) && await has(page, '#lkMake'), 'server not ready: says so, nothing breaks');
fake.setShareSql(true);
fake.setShareRefusal('share_full'); await page.click('#lkMake'); await page.waitForFunction(() => /no room/.test(document.querySelector('#lkErr')?.textContent));
ok(true, 'server full: says so'); fake.setShareRefusal('');
ok(/1 card can't work as text alone/.test(await page.textContent('#shLink')), 'says what is left out before the link is made');
await page.click('#lkMake'); await page.waitForSelector('#lkUrl');
const url = await page.inputValue('#lkUrl'), id = url.split('/').pop();
ok(/^http:\/\/localhost:8123\/#\/shared\/[0-9a-f]{32}$/.test(url) && fake.shares.size === 1, 'a link: ' + url);
ok(await page.evaluate(() => document.activeElement.id) === 'lkCopy', 'focus moves to Copy link');
await page.click('#lkCopy'); await page.waitForFunction(() => /Link copied/.test(document.querySelector('#toast')?.textContent));
ok(await page.evaluate(() => navigator.clipboard.readText()) === url, 'Copy link copies it');
ok(!/example\.com|m1|updatedAt/.test(JSON.stringify(fake.shares.get(id).data)), 'no email, picture id or times in the copy');
const small = await page.evaluate(() => [...document.querySelectorAll('#shLink button')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.id));
ok(!small.length, 'buttons are at least 44px tall ' + small);

// ---------- opening it: a brand-new visitor, no account ----------
const friend = await open(fresh);
await friend.goto(url); await friend.waitForSelector('#sdAdd');
ok(await friend.textContent('h1') === 'Bio <b>1</b>' && /25 cards in 2 decks/.test(await friend.textContent('.lede')), 'the deck, its name as plain text and the number of cards');
ok(!await has(friend, '.shared-cards img') && await has(friend, '.shared-cards b, .shared-cards strong'), 'card text is shown as text, with its formatting');
ok(await friend.locator('.shared-cards li').count() === 21 && /5 more cards/.test(await friend.textContent('.sc-more')), 'the first 20 cards, then how many more');
ok(decodeURIComponent(await friend.getAttribute('.shared-report', 'href')).includes('/#/shared/' + id), 'Report this deck carries the link');
const count = p => p.evaluate(async () => { const db = await import('./js/db.js'); return [(await db.getDecks()).length, (await db.getAll('cards')).length]; });
ok((await count(friend)).join() === '0,0', 'nothing is saved before the button');
await friend.click('#sdAdd'); await friend.waitForFunction(() => location.hash.startsWith('#/deck/'));
ok((await count(friend)).join() === '2,25', 'Add to my decks adds the deck, its subdeck and the cards');
ok(await friend.evaluate(async () => { const c = (await (await import('./js/db.js')).getAll('cards')).find(c => c.front.startsWith('Mito')); return c.tags[0] === 'cells' && c.noteExtra === 'power' && c.id !== 'x0'; }), 'with tags and memory hooks, and ids of its own');
await friend.reload(); await friend.waitForSelector('h1');
ok(await friend.evaluate(() => !document.body.classList.contains('welcome')), 'and the app opens normally afterwards');
await friend.goto(APP + '#/review/' + (await friend.evaluate(() => location.hash.split('/').pop()))); await friend.waitForFunction(() => /Mitochondria/.test(document.querySelector('#screen')?.textContent), null, { timeout: 20000 });
ok(true, 'its cards can be reviewed');

const pc = await open(fresh, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
await pc.goto(url); await pc.click('#sdAdd'); await pc.waitForFunction(() => location.hash.startsWith('#/deck/'));
await pc.waitForFunction(() => /Bio <b>1/.test(document.querySelector('#sideList')?.textContent), null, { timeout: 5000 });
ok(true, "on a computer the sidebar lists the new deck at once");

// ---------- updating, offline, removing ----------
await page.evaluate(async () => { const db = await import('./js/db.js'); const d = await db.getDeck('x'); await db.saveDeck({ ...d, name: 'Bio two' }); });
await openShare(page); await page.waitForSelector('#lkUpdate');
ok(await page.inputValue('#lkUrl') === url, 'the Share sheet finds the link the deck already has');
ok(fake.shares.get(id).data.name.startsWith('Bio <b>'), 'an edit does not change the shared copy');
await page.click('#lkUpdate'); await page.waitForFunction(() => /Link updated/.test(document.querySelector('#toast')?.textContent));
ok(fake.shares.size === 1 && fake.shares.get(id).data.name === 'Bio two', 'Update link replaces it, same link');
fake.setDown(true);
const late = await open(fresh); await late.goto(url); await late.waitForSelector('#sdRetry');
ok(/Couldn't reach/.test(await late.textContent('#screen')), 'no connection: says so');
fake.setDown(false); await late.click('#sdRetry'); await late.waitForSelector('#sdAdd'); ok(true, 'and Try again works');
ok(await late.evaluate(() => document.activeElement.tagName === 'H1' && document.title.startsWith('Bio two')), 'focus and the page title move to the deck');
await page.click('#lkRemove'); ok(fake.shares.size === 1 && /again/.test(await page.textContent('#lkRemove')), 'one tap does not remove it');
await page.click('#lkRemove'); await page.waitForSelector('#lkMake');
ok(fake.shares.size === 0, 'the second does');
await late.reload(); await late.waitForFunction(() => /doesn't work/.test(document.querySelector('h1')?.textContent)); ok(true, 'a removed link says so');
await late.goto(APP + '#/shared/nonsense%3Cb%3E'); await late.waitForFunction(() => /doesn't work/.test(document.querySelector('h1')?.textContent)); ok(true, 'so does a broken one');
fake.shares.set('f'.repeat(32), { uid: 'u', deck: 'd', data: { v: 2 } });
await late.goto(APP + '#/shared/' + 'f'.repeat(32)); await late.waitForFunction(() => /Update Study Sprint/.test(document.querySelector('h1')?.textContent)); ok(true, 'a copy from a newer version asks for an update');
fake.shares.clear();

// ---------- Settings → Sync → Shared links ----------
await page.click('#lkMake'); await page.waitForSelector('#lkUrl');
await page.keyboard.press('Escape'); await sheetSettled(page);
await page.goto(APP + '#/settings'); await page.click('#linksBtn'); await page.waitForSelector('.lk-list');
ok(/Bio two/.test(await page.textContent('.lk-list')), 'Settings lists the link');
ok(await page.getAttribute('[data-remove]', 'aria-label') === 'Remove the link to Bio two', 'Remove link says which deck');
await page.click('[data-remove]');
ok(await page.getAttribute('[data-remove]', 'aria-label') === 'Tap again to remove the link to Bio two', 'and the second step is read out too');
await page.click('[data-remove]'); await page.waitForFunction(() => /No shared links/.test(document.querySelector('#lkList')?.textContent));
ok(fake.shares.size === 0, 'and removes it');
ok(await page.evaluate(() => document.activeElement.id) === 'sheetTitle', 'focus goes to the heading when the list is empty');
await page.keyboard.press('Escape'); await sheetSettled(page);

// ---------- how it looks: a long name, both styles, light and dark, phone and computer ----------
await openShare(page); await page.click('#lkMake'); await page.waitForSelector('#lkUrl');
const link = await page.inputValue('#lkUrl');
fake.shares.get(link.split('/').pop()).data.name = 'Introduction to Cell Biology and Genetics: Midterm 2 (Winter)';
await page.keyboard.press('Escape'); await sheetSettled(page);
for (const [w, size] of [['phone', { width: 390, height: 780 }], ['pc', { width: 1280, height: 800 }]]) {
  await page.setViewportSize(size);
  for (const ui of ['modern', 'original']) for (const mode of ['light', 'dark']) {
    const name = `${w}-${ui}-${mode}`;
    await page.evaluate(async ([ui, mode]) => { const db = await import('./js/db.js'); await db.setSetting('theme', { ...(await db.getSettings()).theme, ui, mode }); }, [ui, mode]);
    const check = async what => {
      const wide = await page.evaluate(() => { const s = document.querySelector('dialog.sheet[open]'); return document.documentElement.scrollWidth > innerWidth || (s && [...s.querySelectorAll('*')].some(e => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1)); });
      ok(!wide, `${name}: ${what} fits`);
      await page.screenshot({ path: `${OUT}/link-${what}-${name}.png` });
    };
    await page.goto(link); await page.reload(); await page.waitForSelector('#sdAdd');
    ok(await page.evaluate(ui => document.documentElement.dataset.ui === ui || (ui === 'original' && document.documentElement.dataset.ui !== 'modern'), ui), name + ': the style is on');
    await check('opened');
    await page.goto(APP + '#/deck/x'); await deckMenu(page); await page.click('#shareDeck'); await page.waitForSelector('#lkUrl'); await check('share');
    await page.keyboard.press('Escape'); await sheetSettled(page);
    await page.goto(APP + '#/settings'); await page.click('#linksBtn'); await page.waitForSelector('.lk-list'); await check('list');
    await page.keyboard.press('Escape'); await sheetSettled(page);
  }
}

// ---------- Delete my synced data takes the links along ----------
ok(fake.shares.size === 1, 'there is a link');
fake.files.set([...fake.shares.values()][0].uid + '/pic1', { type: 'image/png', data: Buffer.from('x') }); fake.setMediaStuck(true);
const refused = await page.evaluate(async () => (await import('./js/sync.js')).deleteServerData().then(() => '', e => e.message));
ok(/Nothing was deleted/.test(refused) && fake.shares.size === 1, 'pictures that can\'t be removed stop it before the links go: ' + refused);
fake.setMediaStuck(false);
await page.evaluate(async () => (await import('./js/sync.js')).deleteServerData());
ok(fake.shares.size === 0, 'Delete my synced data removes the links');

ok(!errors.length, 'no page errors ' + errors.join('\n'));
await browser.close(); await fresh.close();
