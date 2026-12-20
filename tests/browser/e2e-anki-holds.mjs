// Anki cards that are suspended, buried or in a filtered deck, and history rows made by "Set due date" / rescheduling.
// Uses anki-holds-legacy.apkg (make-files/make_apkg_holds.py): Nucleus suspended, Ribosome buried by hand, cloze blank 2 buried by Anki,
// Mitochondria in a filtered deck with Set due date rows after its five reviews.
import { chromium } from './pw.mjs';
const SP = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };

await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
await page.goto('http://localhost:8123/#/import'); await page.waitForSelector('#tab-file'); await page.click('#tab-file');
await page.setInputFiles('#fileIn', SP + '/files/anki-holds-legacy.apkg');
await page.waitForFunction(() => document.querySelector('#found')?.textContent.includes('Anki'), null, { timeout: 30000 });
await page.waitForSelector('#preview[data-guids]');
const tally = (await page.locator('#tally li').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
ok(tally.includes('Suspended · 1') && !tally.some(t => /Suspended · [02-9]/.test(t)), 'tally: 1 suspended card (buried ones are not counted): ' + tally);
ok(!(await page.locator('#tally .warn', { hasText: 'Suspended' }).count()), 'Suspended is a plain count, not a warning');
ok(!(await page.isVisible('#subRow')), 'the filtered deck does not make a second deck: every card is in Biology');
await page.selectOption('#deckSel', '__new'); await page.fill('#newName', 'Holds'); await page.click('#saveBtn'); await page.waitForSelector('.crow');

const data = await page.evaluate(async () => {
  const db = await import('./js/db.js');
  const decks = await db.getDecks(), deck = decks.find(d => d.name === 'Holds');
  const out = { decks: decks.map(d => d.name), cards: {}, dayEnd: (await import('./js/days.js')).dayEnd(Date.now()) };
  for (const c of await db.getCardsInDeck(deck.id)) out.cards[c.front] = { c, state: await db.get('cardStates', c.id), logs: await db.getCardLogs(c.id), deck: c.deckId === deck.id };
  return out;
});
const by = k => data.cards[k];
ok(!data.decks.some(n => /Filtered/.test(n)), 'no deck is made for the filtered deck');
ok(by('Nucleus').c.suspended === true && !by('Nucleus').c.buriedUntil, 'queue -1: comes in suspended');
ok(by('Ribosome').c.buriedUntil === data.dayEnd && !by('Ribosome').c.suspended, 'queue -3: comes in buried until the next day starts');
const blank2 = Object.values(data.cards).find(x => x.c.cloze === 2);
ok(blank2 && blank2.c.buriedUntil === data.dayEnd, 'queue -2: buried too');
const mito = by('Mitochondria');
ok(mito && mito.deck && !mito.c.suspended && !mito.c.buriedUntil, 'a card in a filtered deck is in its own deck, not hidden');
ok(mito.logs.length === 5 && mito.state?.reps === 5, `Set due date and rescheduled rows do not wipe the history: ${mito.logs.length} reviews, ${mito.state?.reps} reps`);
ok(Object.values(data.cards).filter(x => x.c.suspended).length === 1 && Object.values(data.cards).filter(x => x.c.buriedUntil).length === 2, 'only the suspended and buried cards are held back');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
