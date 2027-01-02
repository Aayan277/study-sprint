import { chromium, deckMenu } from './pw.mjs';
import { readFileSync } from 'node:fs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, serviceWorkers: 'block', acceptDownloads: true, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(e.stack));
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
await page.evaluate(async () => {
  const db = await import('./js/db.js');
  await db.addDeckWithCards({ id: 'x', name: 'Bio / Unit 2', color: '#46A758', created: Date.now() }, [
    { id: 'x0', deckId: 'x', front: 'Mitochondria', back: 'Makes ATP, "the powerhouse"', tags: ['cells', 'exam 1'], created: 1 },
    { id: 'x1', deckId: 'x', front: 'Café & <tea>', back: 'Line one\nLine two', tags: [], created: 2 },
    { id: 'x2', deckId: 'x', front: 'Osmosis', back: 'Water, across a membrane', tags: ['cells'], created: 3 }]);
});
await page.goto('http://localhost:8123/#/deck/x'); await deckMenu(page); await page.click('#exportDeck'); await page.waitForSelector('#exCsv');
ok(!(await page.$('#exProgress')), 'nothing studied yet: no progress switch');
await page.screenshot({ path: SP + '/export-sheet.png' });
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exCsv')]);
ok(dl.suggestedFilename() === 'Bio - Unit 2.csv', 'CSV named after the deck: ' + dl.suggestedFilename());
await dl.saveAs(SP + '/exports/deck.csv');
const csv = readFileSync(SP + '/exports/deck.csv', 'utf8');
ok(csv.startsWith('﻿Front,Back,Tags') && csv.includes('Mitochondria,"Makes ATP, ""the powerhouse""","cells, exam 1"'), 'CSV contents');
await deckMenu(page); await page.click('#exportDeck'); await page.waitForSelector('#exApkg');
[dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#exApkg')]);
ok(dl.suggestedFilename() === 'Bio - Unit 2.apkg', 'Anki file named after the deck');
await dl.saveAs(SP + '/exports/deck.apkg');
ok((await page.textContent('#toast')).includes('as an Anki deck'), 'toast');
// round trip: import the Anki file back into Study Sprint
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
await page.setInputFiles('#fileIn', SP + '/exports/deck.apkg');
await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
const fronts = await page.$$eval('.prow textarea[data-side=front]', t => t.map(x => x.value));
const backs = await page.$$eval('.prow textarea[data-side=back]', t => t.map(x => x.value));
ok(fronts.join('|') === 'Mitochondria|Café & <tea>|Osmosis' && backs[1] === 'Line one\nLine two' && backs[0] === 'Makes ATP, "the powerhouse"', 'the Anki file imports back into Study Sprint unchanged');
// ---------- with progress ----------
ok(await page.evaluate(async () => {
  const db = await import('./js/db.js'), DAY = 86400000, now = Date.now();
  await db.addLog({ cardId: 'x0', timestamp: now - 9 * DAY, source: 'review', mode: 'flip', correct: true, ms: 3000, rating: 3, state: 0 });
  await db.saveReview({ cardId: 'x0', state: 2, due: now + 12 * DAY, stability: 14, difficulty: 5, elapsedDays: 5, scheduledDays: 14, learningSteps: 0, reps: 2, lapses: 0, lastReview: now - 2 * DAY },
    { cardId: 'x0', timestamp: now - 2 * DAY, source: 'review', mode: 'flip', correct: true, ms: 3000, rating: 3, state: 2 });
  return (await db.getCardLogs('x0')).length;
}) === 2, 'a card with two reviews');
// What the downloaded file holds, read with the app's own library.
const inside = file => page.evaluate(async b64 => {
  const r = await import('./js/anki-read.js'), { unzipSync } = await import(r.FFLATE_URL), SQL = await r.loadSqlJs();
  const db = new SQL.Database(unzipSync(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))['collection.anki2']);
  const q = sql => db.exec(sql)[0]?.values || [];
  const [[crt]] = q('SELECT crt FROM col');
  return { cards: q('SELECT type, queue, ivl, reps FROM cards ORDER BY nid, ord'), due: q('SELECT due FROM cards WHERE type = 2').map(([n]) => { const d = new Date(crt * 1000); d.setDate(d.getDate() + n); return d.toDateString(); }),
    want: new Date((await (await import('./js/db.js')).getAll('cardStates')).find(s => s.cardId === 'x0').due - 4 * 3600000).toDateString(), log: q('SELECT ease, type FROM revlog ORDER BY id') };
}, readFileSync(file).toString('base64'));
const exportAnki = async (name, on) => {
  await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
  await page.goto('http://localhost:8123/#/deck/x'); await deckMenu(page); await page.click('#exportDeck'); await page.waitForSelector('#exProgress');
  ok(await page.isChecked('#exProgress'), 'the progress switch shows, and is on');
  ok((await page.locator('label:has(#exProgress)').boundingBox()).height >= 44, 'the switch row is at least 44px tall');
  if (!on) await page.click('label:has(#exProgress)');
  else await page.screenshot({ path: SP + '/export-progress.png' });
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#exApkg')]);
  await d.saveAs(SP + '/exports/' + name);
  return [await inside(SP + '/exports/' + name), await page.textContent('#toast')];
};
let [f, said] = await exportAnki('progress.apkg', true);
ok(JSON.stringify(f.cards) === '[[2,2,14,2],[0,0,0,0],[0,0,0,0]]' && JSON.stringify(f.log) === '[[3,0],[3,1]]', 'with progress: the schedule and both reviews: ' + JSON.stringify(f));
ok(f.due[0] === f.want, 'due on the same study day: ' + f.due[0]);
ok(said.includes('with your progress'), 'the message says so');
[f, said] = await exportAnki('plain.apkg', false);
ok(f.cards.every(c => c[0] === 0) && !f.log.length && !said.includes('progress'), 'switched off: new cards only');
// Share never includes progress: the file it really makes, saved here because the share sheet is taken away.
await page.evaluate(() => { navigator.canShare = undefined; navigator.share = undefined; });
await deckMenu(page); await page.click('#shareDeck'); await page.waitForSelector('#shGo');
[dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#shGo')]);
await dl.saveAs(SP + '/exports/shared.apkg');
f = await inside(SP + '/exports/shared.apkg');
ok(f.cards.length === 3 && f.cards.every(c => c[0] === 0) && !f.log.length, 'Share: new cards only, no history');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
