// Modern (Beta), PR 4: the deck workspace, Browse, the card editor and Import. Every action the Original deck page had is still on the page
// (the ⋯ menu became the Organise panel and Edit deck sits in the header), card sheets are centred dialogs, "Save & add another" and
// "Save card" work, and a selection survives a filter and says how many cards it hides. No sideways scroll on a phone.
// Run with: node tests/browser/run.mjs modern-deck
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';
const THEME = { ui: 'modern', skin: 'violet', mode: 'dark', oled: false };

async function open(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, THEME);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.stack));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async theme => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    const DAY = 86400000, now = Date.now(), iso = d => new Date(now + d * DAY).toISOString().slice(0, 10);
    const cards = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `Q ${id} ${i}?`, back: `A ${id} ${i}`, tags: i % 2 ? ['odd'] : ['even'], created: i + 1 }));
    await db.addDeckWithCards({ id: 'bio', name: 'Biology', color: '#3E63DD', created: 100, examDate: iso(5) }, cards('bio', 12));
    await db.addDeckWithCards({ id: 'sub', name: 'Cells', color: '#46A758', parentId: 'bio', created: 101 }, cards('sub', 3));
    await db.addDeckWithCards({ id: 'chem', name: 'Chemistry', color: '#3E63DD', created: 200 }, cards('chem', 4));
    await db.addDeckWithCards({ id: 'none', name: 'Nothing yet', color: '#E5484D', created: 300 }, []);
  }, THEME);
  await p.reload(); await p.waitForSelector('.deck');
  return p;
}
const sheetOpen = p => p.waitForSelector('#sheet[open]');
const closeSheet = p => p.evaluate(() => { const s = document.getElementById('sheet'); if (s?.open) s.close(); });
const cardCount = (p, deck) => p.evaluate(async d => (await (await import('./js/db.js')).getAll('cards')).filter(c => c.deckId === d).length, deck);

// ---------------------------------------------------------------- desktop
{
  const p = await open({ width: 1440, height: 900 });
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('.dw-side'); await p.waitForSelector('.crow');
  const box = async sel => p.locator(sel).first().boundingBox();
  const [list, side, head] = [await box('#browser'), await box('.dw-side'), await box('.dw-head')];
  ok(list.x < side.x && Math.abs(list.y - side.y) < 4 && head.y < list.y, 'desktop: the cards are on the left, the panels on the right, the header above both');
  ok(await p.evaluate(() => !document.querySelector('#deckMore, #deckMenu')), 'the ⋯ menu is gone: its items are on the page');
  for (const [id, where] of [['editDeck', '.dw-head'], ['brAdd', '.dw-head'], ['reviewBtn', '.dw-study'], ['testBtn', '.dw-study'], ['mockBtn', '.dw-exam'], ['prepBtn', '.dw-exam'],
    ['addSub', '.dw-org'], ['importHere', '.dw-org'], ['exportDeck', '.dw-org'], ['shareDeck', '.dw-org'], ['brTags', '#browser'], ['brSelect', '#browser']]) {
    ok(await p.locator(`${where} #${id}`).count() === 1 && await p.locator(`#${id}`).isVisible(), `${id} is in ${where} and visible`);
  }
  ok(await p.locator('.dw-side .subdecks-page [data-open="sub"]').count() === 1, 'the subdeck is in the Subdecks panel');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  ok((await p.textContent('.dw-study .deck-counts')).includes('due today'), 'Study this deck shows the real due count');

  // on a narrower window Study this deck is above the card list (Review is never at the end of a long deck), and it goes back when it widens
  const order = () => p.evaluate(() => [...document.querySelectorAll('.dw-head, .dw-study, #browser, .dw-side')].map(e => e.id || e.classList[e.classList.length - 1]));
  for (const width of [390, 1100]) {
    await p.setViewportSize({ width, height: 844 });
    await p.waitForFunction(() => document.querySelector('.dw-head + .dw-study'));
    const [study, cards] = [await box('.dw-study'), await box('#browser')];
    ok(study.y + study.height <= cards.y && (await box('#reviewBtn')).y < 844, `${width}px: Review is above the card list, on the first screen`);
    ok((await order()).join() === 'dw-head,dw-study,browser,dw-side', `${width}px: Tab follows what is drawn`);
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForFunction(() => document.querySelector('.dw-side .subdecks-page + .dw-study'));
  ok(true, 'a wide window has it back under Subdecks in the right column');

  // each action does what it did
  await p.click('#editDeck'); await sheetOpen(p);
  ok(await p.isVisible('#deckName') && await p.evaluate(() => !document.getElementById('sheet').classList.contains('side')), 'Edit deck opens as a centred dialog');
  await closeSheet(p);
  await p.click('#addSub'); await p.waitForSelector('#deckName'); ok(await p.inputValue('#deckParent') === 'bio', 'Add subdeck opens with this deck as the parent'); await closeSheet(p);
  await p.click('#exportDeck'); await p.waitForSelector('#exCsv'); ok(true, 'Export opens its sheet'); await closeSheet(p);
  await p.click('#shareDeck'); await sheetOpen(p); ok(true, 'Share opens its sheet'); await closeSheet(p);
  await p.click('#testBtn'); await p.waitForSelector('#ptForm'); ok(true, 'Practice test opens its sheet'); await closeSheet(p);
  await p.click('#mockBtn'); await sheetOpen(p); ok(true, 'Take a mock exam opens its sheet'); await closeSheet(p);
  ok((await p.getAttribute('#reviewBtn', 'href')) === '#/review/bio', 'Review links to this deck');
  await p.click('#importHere'); await p.waitForFunction(() => location.hash === '#/import/bio'); ok(true, 'Import goes to the Import screen for this deck');
  await p.goto(APP + '#/deck/chem'); await p.waitForSelector('#addExam'); await p.click('#addExam'); await sheetOpen(p); ok(await p.locator('.dw-exam #addExam').count() === 1, 'Add exam date is in Exam prep and opens its sheet'); await closeSheet(p);
  await p.goto(APP + '#/deck/none'); await p.waitForSelector('#brAddFirst');
  ok(await p.evaluate(() => document.querySelector('.dw-study')?.offsetParent === null) && await p.locator('.dw-org a#importHere, .dw-org a.dw-link').count() === 1, 'an empty deck hides Study this deck and keeps Import in Organise');

  // the way back, the crumbs and the deck tree (shown while the sidebar is collapsed to its rail) are still there
  await p.goto(APP + '#/deck/sub'); await p.waitForSelector('.dw-head .crumbs a');
  ok(await p.locator('.dw-head .crumbs a[href="#/deck/bio"]').count() === 1 && (await p.textContent('#back')).includes('Biology'), 'a subdeck shows its parent in the crumbs and on the back button');
  await p.click('#back'); await p.waitForFunction(() => location.hash === '#/deck/bio'); ok(true, 'Back goes up to the parent deck');
  await p.evaluate(() => localStorage.setItem('study-sprint-rail', '1')); await p.reload(); await p.waitForSelector('.dw-side');
  // Modern has a top bar and no rail, so a saved rail setting changes nothing: no deck tree, and the Subdecks panel and crumbs are the way around
  ok(!(await p.isVisible('.deck-tree')) && await p.isVisible('.subdecks-page [data-open]'), 'with a saved rail setting the deck page keeps its Subdecks panel, and shows no deck tree');
  await p.evaluate(() => localStorage.setItem('study-sprint-rail', '0')); await p.reload(); await p.waitForSelector('.dw-side');

  // the card editor
  await p.goto(APP + '#/deck/chem'); await p.waitForSelector('.crow');
  await p.locator('.crow-btn').first().click(); await sheetOpen(p);
  ok(await p.evaluate(() => document.getElementById('sheet').classList.contains('side')) && await p.isVisible('#panelResizer') && await p.evaluate(() => document.querySelector('.dw-side').offsetParent === null),
    'a card opens in the panel docked beside the list (with its divider), and the right-hand panels step aside');
  await closeSheet(p);
  // Save & add another / Save card
  const before = await cardCount(p, 'chem');
  await p.click('#brAdd'); await p.waitForSelector('#acForm');
  ok(await p.evaluate(() => { const s = document.getElementById('sheet'), r = s.getBoundingClientRect(); return !s.classList.contains('side') && r.left > 200 && r.right < innerWidth - 200; }), 'Add card opens as a centred dialog');
  ok(await p.locator('#acAnother').count() === 1 && await p.locator('#acSave').count() === 1 && await p.locator('#acDone').count() === 0, 'Add card has "Save & add another" and "Save card"');
  const metaN = async () => parseInt((await p.textContent('.dw-meta')).trim(), 10);
  const metaBefore = await metaN();
  await p.fill('#acTags', 'keepme');
  await p.click('#acFront'); await p.keyboard.type('Front one'); await p.click('#acBack'); await p.keyboard.type('Back one');
  await p.click('#acAnother'); await p.waitForTimeout(500);
  ok(await cardCount(p, 'chem') === before + 1, 'Save & add another saved the card');
  ok(await p.isVisible('#acForm') && (await p.evaluate(() => document.getElementById('acFront').textContent.trim())) === '' && await p.inputValue('#acTags') === 'keepme' && await p.evaluate(() => document.querySelector('input[name=acKind]:checked')?.value) === 'basic',
    'the dialog stays open with the fields cleared and the tags and type kept');
  await p.waitForFunction(n => parseInt(document.querySelector('.dw-meta').textContent, 10) === n + 1, metaBefore, { timeout: 5000 }).catch(() => {});
  ok(await metaN() === metaBefore + 1, `the header card count goes up after Save & add another (${metaBefore} to ${await metaN()})`);
  await p.click('#acFront'); await p.keyboard.type('Front two'); await p.click('#acBack'); await p.keyboard.type('Back two');
  await p.click('#acSave'); await p.waitForTimeout(500);
  ok(await cardCount(p, 'chem') === before + 2 && await p.evaluate(() => !document.getElementById('sheet').open), 'Save card saved the second card and closed the dialog');
  const saved = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).filter(c => c.front === 'Front one').map(c => [c.back, c.tags.join()]));
  ok(JSON.stringify(saved) === JSON.stringify([['Back one', 'keepme']]), 'the saved card has its text and tag');
  await p.click('#brAdd'); await p.waitForSelector('#acForm'); await p.locator('#acSave').click({ force: true });
  ok(await p.isVisible('#acForm') && await p.isVisible('#acWhy'), 'saving an empty card does nothing and the dialog says what is missing');
  await closeSheet(p);

  // Browse: a selection survives a filter and says how many cards it hides
  await p.goto(APP + '#/browse'); await p.waitForSelector('.crow'); await p.click('#brSelect');
  await p.locator('.crow-btn').nth(0).click(); await p.locator('.crow-btn').nth(1).click();
  ok((await p.textContent('#brSel')).trim() === '2 selected' && await p.isVisible('#brBulk'), 'two cards are selected and the bar shows the count');
  await p.fill('#brQuery', 'zzz no such card'); await p.waitForTimeout(500);
  ok((await p.textContent('#brSel')).includes('2 selected') && (await p.textContent('#brSel')).includes('2 hidden by search or filter') && await p.isVisible('#brBulk'), 'a filter that hides them keeps the bar and says "2 hidden by search or filter"');
  await p.fill('#brQuery', ''); await p.waitForTimeout(500);
  ok((await p.textContent('#brSel')).trim() === '2 selected', 'clearing the filter brings the plain count back');
  const total = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).length);
  await p.click('#brActions'); await sheetOpen(p);
  ok((await p.textContent('#sheetTitle')).includes('2 cards selected') && await p.isVisible('[data-act="delete"]'), 'Actions… opens for the two cards and lists Delete');
  await p.click('[data-act="delete"]'); await p.waitForSelector('#cfYes');
  ok(true, 'Delete asks first'); await p.click('#cfNo'); await p.waitForTimeout(200);
  ok(await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).length) === total, 'Cancel at the question keeps both cards');
  await closeSheet(p);
  // every filter and sort still works
  await p.click('#brSelect');
  const filters = await p.$$eval('#brFilter option', o => o.map(x => x.value));
  for (const f of filters) { await p.selectOption('#brFilter', f); await p.waitForTimeout(60); }
  ok(filters.length >= 12 && await p.isVisible('#brList'), `all ${filters.length} filters can be chosen`);
  await p.selectOption('#brFilter', 'all');
  for (const o of await p.$$eval('#brSort option', o => o.map(x => x.value))) { await p.selectOption('#brSort', o); await p.waitForTimeout(60); }
  ok(await p.locator('.crow').count() > 0, 'every sort order shows cards');
  await p.click('#brTags'); await sheetOpen(p);
  ok(await p.isVisible('#toolTagStudy') && await p.isVisible('#toolAutoTag'), 'Tools has Find by tag and Suggest tags'); await closeSheet(p);
  await p.context().close();
}

// ---------------------------------------------------------------- Import screen
{
  const p = await open({ width: 1440, height: 900 });
  await p.goto(APP + '#/import/chem'); await p.waitForSelector('#pasteBox');
  await p.fill('#pasteBox', 'Diffusion\tMovement down a gradient\nOsmosis\tWater through a membrane\nDiffusion\tDuplicate\nLonely front\t'); await p.waitForTimeout(700);
  ok(await p.isVisible('#preview') && await p.evaluate(() => { const r = document.getElementById('preview').getBoundingClientRect(), l = document.getElementById('pasteBox').getBoundingClientRect(); return r.left > l.right; }), 'the preview sits beside the paste box');
  ok(/Duplicate/i.test(await p.textContent('#plist')) && /Missing a side/i.test(await p.textContent('#plist')), 'the duplicate and the incomplete row are flagged');
  const before = await cardCount(p, 'chem'), promised = Number((await p.textContent('#saveBtn')).match(/\d+/)?.[0]);
  await p.click('#saveBtn'); await p.waitForTimeout(900);
  ok(promised === 3 && await cardCount(p, 'chem') === before + promised, 'importing saves exactly the cards the button promised (the row with no back is skipped)');
  await p.context().close();
}

// ---------------------------------------------------------------- phone
{
  const p = await open({ width: 390, height: 844 }, true);
  for (const hash of ['#/deck/bio', '#/deck/none', '#/browse', '#/import/bio']) {
    await p.goto(APP + hash); await p.waitForTimeout(600);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `phone: ${hash} has no sideways scroll`);
  }
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('.crow');
  for (const id of ['editDeck', 'brAdd', 'reviewBtn', 'testBtn', 'addSub', 'importHere', 'exportDeck', 'shareDeck']) {
    await p.locator('#' + id).scrollIntoViewIfNeeded();
    const b = await p.locator('#' + id).boundingBox();
    ok(!!b && b.x >= 0 && b.x + b.width <= 391, `phone: ${id} is on screen`);
  }
  await p.context().close();
}

if (errors.length) { for (const e of errors) console.log('FAIL ' + e); process.exitCode = 1; }
await browser.close();
