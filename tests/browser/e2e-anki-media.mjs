import { chromium, deckMenu } from './pw.mjs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, serviceWorkers: 'block', acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(e.stack));
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
for (const [file, deckName] of [['anki-media-new.apkg', 'Anatomy new'], ['anki-media-legacy.apkg', 'Anatomy old']]) {
  await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
  await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
  await page.setInputFiles('#fileIn', SP + '/files/' + file);
  await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
  await page.waitForSelector('#preview[data-guids]'); if (await page.isVisible('#updRow')) await page.click('#updateOld');          // (this file imports the same notes twice on purpose: as new cards each time)
  const found = await page.textContent('#found');
  const tally = async () => (await page.locator('#tally li').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
ok(found.includes('Found 4 cards') && !found.includes('come along too'), `${file}: ${found}`);
ok(JSON.stringify(await tally()) === JSON.stringify(['Add · 4']), `${file}: tally says only "Add · 4": ${await tally()}`);
  await page.selectOption('#deckSel', '__new'); await page.fill('#newName', deckName); await page.click('#saveBtn'); await page.waitForSelector('.crow', { timeout: 30000 });
  const cards = await page.evaluate(async n => {
    const db = await import('./js/db.js'); const d = (await db.getDecks()).find(x => x.name === n);
    const cs = await db.getCardsInDeck(d.id);
    return Promise.all(cs.map(async c => ({ front: c.front, back: c.back, fi: c.frontImage ? (await db.getMedia(c.frontImage))?.type : null, bi: c.backImage ? (await db.getMedia(c.backImage))?.type : null })));
  }, deckName);
  const by = f => cards.find(c => c.front === f);
  console.log('   ', JSON.stringify(cards));
  ok(by('Heart')?.fi === 'image/jpeg', `${file}: "Heart" got its picture (name with a space)`);
  ok(by('')?.fi === 'image/jpeg' && by('')?.back === 'Lungs', `${file}: picture-only front kept`);
  ok(by('Brain') && !by('Brain').fi && !by('Brain').bi, `${file}: no picture where there was none`);
}
// a package that is missing two of the pictures its cards use, and one that is missing a sound: the tally says so before anything is saved
const openFile = async file => {
  await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
  await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
  await page.setInputFiles('#fileIn', SP + '/files/' + file);
  await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
  await page.waitForSelector('#preview[data-guids]'); if (await page.isVisible('#updRow')) await page.click('#updateOld');
  return (await page.locator('#tally li').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
};
let t = await openFile('anki-media-missing.apkg');
ok(JSON.stringify(t) === JSON.stringify(['Add · 4', 'Missing pictures · 2']), 'missing pictures: tally says 2 are not in the file: ' + t);
ok(await page.locator('#tally li.warn', { hasText: 'Missing pictures' }).count() === 1, 'missing pictures use the warning style');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Anatomy gaps'); await page.click('#saveBtn'); await page.waitForSelector('.crow', { timeout: 30000 });
const gaps = await page.evaluate(async () => { const db = await import('./js/db.js'); const d = (await db.getDecks()).find(x => x.name === 'Anatomy gaps'); return (await db.getCardsInDeck(d.id)).map(c => ({ front: c.front, fi: !!c.frontImage, bi: !!c.backImage })); });
ok(gaps.length === 4 && gaps.find(c => c.front === 'Heart') && !gaps.find(c => c.front === 'Heart').fi && gaps.find(c => c.front === '').fi, 'the cards were still added; the missing pictures were left off, the one in the file kept: ' + JSON.stringify(gaps));
t = await openFile('anki-sound-new.apkg');
ok(t.some(x => /^Missing sounds · 1$/.test(x)) && await page.locator('#tally li.warn', { hasText: 'Missing sounds' }).count() === 1, 'missing sounds: tally counts the sound that is not in the file: ' + t);
ok(!(await page.textContent('#found')).includes("isn't in the file"), 'and the Found line no longer says it a second time');
await page.click('#ankiSounds');
ok(!(await page.locator('#tally li', { hasText: 'Missing sounds' }).count()), 'sounds switched off: nothing is missing from the import');
// export a deck with a picture and check it with real Anki (next step)
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
const deckId = await page.evaluate(async () => (await (await import('./js/db.js')).getDecks()).find(d => d.name === 'Anatomy new').id);
await page.goto('http://localhost:8123/#/deck/' + deckId); await deckMenu(page); await page.click('#exportDeck'); await page.waitForSelector('#exApkg');
ok((await page.textContent('#sheet')).includes('Pictures go in the Anki deck'), 'export explains where pictures go');
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#exApkg')]);
await dl.saveAs(SP + '/exports/with-pics.apkg');
ok(true, 'exported a deck with pictures');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
