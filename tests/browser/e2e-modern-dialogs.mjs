// Modern (Beta), #117: Decks rows, the top + menu, Import's steady width, and the dialogs (New deck, Add card, Edit deck, Study options, Custom study, Practice test).
//   - the + opens a small menu (Add card, New deck, Import cards): arrow keys, Escape and focus return, an outside click closes it, Add card prefers the deck on screen,
//     and with no decks it goes to Import; Original keeps the plain link
//   - Decks: header and rows share columns, rows are 60 to 68px with 44px targets, an empty deck shows Add cards
//   - Add card at 1280x720 (expanded): only the body scrolls and Save stays visible, the footer is its own band, the new fields are scrolled into view
//   - Edit deck at 720 high: Save is pinned and Delete is reachable; the dialogs also fit a 200% zoom (640x360)
//   - Import is the same width before and after the preview
// Run with: node tests/browser/run.mjs modern-dialogs
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const APP = 'http://localhost:8123/';

async function open(w, h, ui = 'modern', { seed = true } = {}) {
  const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/supabase\.co/, r => r.abort());
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, theme);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.stack));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('main');
  await p.evaluate(async ({ theme, seed }) => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    if (!seed) return;
    const cards = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `Q ${id} ${i}?`, back: `A ${id} ${i}`, tags: [], created: i + 1 }));
    await db.addDeckWithCards({ id: 'bio', name: 'Biology', course: 'BIO 101', color: '#3E63DD', created: 100 }, cards('bio', 12));
    await db.addDeckWithCards({ id: 'sub', name: 'Cells', color: '#46A758', parentId: 'bio', created: 101 }, cards('sub', 3));
    await db.addDeckWithCards({ id: 'chem', name: 'Chemistry', course: 'CHM 210', color: '#8E4EC6', created: 200 }, cards('chem', 4));
    await db.addDeckWithCards({ id: 'none', name: 'Nothing yet', color: '#E5484D', created: 300 }, []);
  }, { theme, seed });
  await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(300);
  return p;
}
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const focusId = p => p.evaluate(() => document.activeElement?.dataset?.add || document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName);
const menuOpen = p => p.evaluate(() => !!document.getElementById('addMenu'));
const cardCount = (p, deck) => p.evaluate(async d => (await (await import('./js/db.js')).getAll('cards')).filter(c => c.deckId === d).length, deck);

// ---------------------------------------------------------------- the + menu
{
  const p = await open(1440, 900);
  await p.goto(APP + '#/deck/chem'); await p.waitForSelector('.dw-side');
  const plus = p.locator('.side-add');
  ok(await plus.getAttribute('aria-label') === 'Add' && await plus.getAttribute('aria-haspopup') === 'menu' && await plus.getAttribute('aria-expanded') === 'false', 'the + has an accessible name and says it opens a menu');
  await plus.click();
  ok(await menuOpen(p) && await plus.getAttribute('aria-expanded') === 'true', 'a click opens the menu');
  const names = await p.$$eval('#addMenu [role=menuitem]', els => els.map(e => e.textContent.trim()));
  ok(names.join() === 'Add card,New deck,Import cards', `the menu holds Add card, New deck and Import cards (${names})`);
  ok(await focusId(p) === 'card', 'focus starts on the first item');
  const mb = await box(p, '#addMenu'), pb = await box(p, '.side-add');
  ok(mb.y >= pb.b && mb.y - pb.b < 16 && Math.abs(mb.r - pb.r) < 4, 'the menu is anchored under the button');
  ok((await p.$$eval('#addMenu [role=menuitem]', els => els.every(e => e.getBoundingClientRect().height >= 44))), 'each item is 44px high');
  await p.keyboard.press('ArrowDown'); ok(await focusId(p) === 'deck', 'ArrowDown moves to New deck');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); ok(await focusId(p) === 'card', 'ArrowDown wraps around');
  await p.keyboard.press('ArrowUp'); ok(await focusId(p) === 'import', 'ArrowUp wraps back');
  await p.keyboard.press('Escape');
  ok(!(await menuOpen(p)) && await p.evaluate(() => document.activeElement.classList.contains('side-add')), 'Escape closes the menu and returns focus to the +');
  await p.keyboard.press('ArrowDown'); ok(await menuOpen(p), 'ArrowDown on the + opens the menu');
  await p.mouse.click(960, 36); ok(!(await menuOpen(p)), 'a click outside closes it');
  await p.focus('.side-add'); await p.keyboard.press('Space'); ok(await menuOpen(p), 'Space on the + opens it'); await p.keyboard.press('Escape');

  // Add card prefers the deck on screen and refreshes after saving
  await plus.click(); await p.click('#addMenu [data-add=card]');
  await p.waitForSelector('#sheet[open] #acDeck');
  ok(await p.inputValue('#acDeck') === 'chem', 'Add card opens on the deck that is open (Chemistry)');
  await p.click('#acFront'); await p.keyboard.type('Menu front'); await p.click('#acBack'); await p.keyboard.type('Menu back');
  const before = await cardCount(p, 'chem');
  await p.click('#acSave'); await p.waitForFunction(() => !document.getElementById('sheet').open);
  ok(await cardCount(p, 'chem') === before + 1, 'the card was saved in that deck');
  ok(await p.evaluate(() => document.activeElement?.classList.contains('side-add')), 'focus returns to the + after the dialog closes');
  await p.waitForTimeout(400);
  ok((await p.textContent('.dw-study .deck-counts, .dw-meta') || '').length > 0 && await p.locator('.crow').count() === before + 1, 'the deck page is drawn again with the new card');

  // from Decks (no deck open): the last-used or first deck; the list is redrawn
  await p.goto(APP + '#/decks'); await p.waitForSelector('.md-row');
  const bioBefore = await cardCount(p, 'bio');
  await plus.click(); await p.click('#addMenu [data-add=card]'); await p.waitForSelector('#sheet[open] #acDeck');
  await p.selectOption('#acDeck', 'bio');
  await p.click('#acFront'); await p.keyboard.type('From decks'); await p.click('#acBack'); await p.keyboard.type('x');
  await p.click('#acSave'); await p.waitForFunction(() => !document.getElementById('sheet').open); await p.waitForTimeout(500);
  const meta = await p.textContent('.md-row[style*="--depth:0"] .md-meta >> nth=0');
  ok(await cardCount(p, 'bio') === bioBefore + 1 && meta.includes(`${bioBefore + 1 + 3} cards`), `Decks shows the new count after saving (${meta.trim().slice(0, 40)})`);

  // New deck and Import reuse the existing screens
  await plus.click(); await p.click('#addMenu [data-add=deck]');
  await p.waitForSelector('#sheet[open] #deckName');
  ok(await p.evaluate(() => document.querySelector('#sheet h2').textContent) === 'New deck', 'New deck opens the existing New deck dialog');
  await p.evaluate(() => document.getElementById('sheet').close());
  await p.goto(APP + '#/deck/chem'); await p.waitForSelector('.dw-side');
  await plus.click(); await p.click('#addMenu [data-add=import]');
  await p.waitForSelector('main[data-route="import"]');
  ok(/#\/import(\/chem)?$/.test(await p.evaluate(() => location.hash)), 'Import cards goes to the Import route');
  await p.context().close();
}
{
  // no decks: Add card goes to Import, as the phone + does
  const p = await open(1440, 900, 'modern', { seed: false });
  await p.evaluate(async () => { const db = await import('./js/db.js'); for (const d of await db.getDecks()) await db.deleteDeck(d.id); });
  await p.goto(APP + '#/today'); await p.waitForTimeout(300);
  await p.click('.side-add'); await p.click('#addMenu [data-add=card]');
  await p.waitForFunction(() => location.hash.startsWith('#/import'));
  ok(true, 'with no decks, Add card goes to the Import screen');
  await p.context().close();
}
{
  const p = await open(1440, 900, 'original');
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  ok(await p.getAttribute('.side-add', 'href') === '#/import' && !(await p.getAttribute('.side-add', 'aria-haspopup')), 'Original: the + keeps its plain link');
  await p.click('.side-add'); await p.waitForFunction(() => location.hash.startsWith('#/import'));
  ok(!(await menuOpen(p)), 'Original: the + goes straight to Import, with no menu');
  await p.context().close();
}

// ---------------------------------------------------------------- Decks
{
  const p = await open(1440, 900);
  await p.goto(APP + '#/decks'); await p.waitForSelector('.md-row');
  const tools = await box(p, '.mdecks-panel .deck-tools'), links = await box(p, '.md-links'), search = await box(p, '.deck-search'), sort = await box(p, '.deck-sort'), panel = await box(p, '.mdecks-panel');
  ok(search.x - links.r < 40 && search.x > links.x, `Browse and search sit together on the left (gap ${Math.round(search.x - links.r)}px)`);
  ok(panel.r - sort.r < 30 && sort.x > search.r + 200, 'the sort is on the right');
  const heads = await p.$$eval('.md-head > span', els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.right)]; }));
  const chem = await p.$eval('.md-node:has([data-open="chem"]) > .md-row', row => {
    const q = s => row.querySelector(s).getBoundingClientRect();
    const t = document.createRange(); t.selectNodeContents(row.querySelector('.md-title')); const tr = t.getClientRects();
    return { name: q('.md-title').x, titleLeft: tr[0].x, due: q('.md-due-c').x + q('.md-due-c').width / 2, mast: q('.md-mast').x, row: row.getBoundingClientRect().height };
  });
  const headRects = await p.$$eval('.md-head > span', els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, c: r.x + r.width / 2 }; }));
  ok(Math.abs(headRects[1].x + 19 - chem.name - 19) < 24 && Math.abs(headRects[1].x + 19 - chem.titleLeft) < 8, `the Deck header lines up with the names (${Math.round(headRects[1].x + 19)} vs ${Math.round(chem.titleLeft)})`);
  ok(Math.abs(headRects[4].x - chem.mast) < 2, 'the Mastery header lines up with the bars');
  ok(Math.abs(headRects[2].c - chem.due) < 3, 'the Due header is centred over the Due column');
  const rows = await p.$$eval('.md-node:not(:has(.md-kids)) > .md-row, .md-node > .md-row', els => els.map(r => [r.querySelector('.md-title').textContent, Math.round(r.getBoundingClientRect().height)]).filter(x => x[1] > 0));
  ok(rows.every(([, h]) => h >= 60 && h <= 68), `rows are 60 to 68px (${rows.map(r => r.join(':')).join(', ')})`);
  const small = await p.$$eval('.md-row .md-ib, .md-row .md-play, .md-row .md-addcards, .md-row .md-name', els => els.map(e => { const r = e.getBoundingClientRect(); return [e.className, Math.round(r.width), Math.round(r.height)]; }).filter(x => x[1] > 0 && (x[1] < 44 || x[2] < 44)));
  ok(small.length === 0, `row actions are 44px (${JSON.stringify(small)})`);
  // a deck without subdecks has no empty indent: its name starts no further right than the chevron column allows
  const plain = await p.$eval('.md-node:has([data-open="chem"]) > .md-row .md-name', e => e.getBoundingClientRect().x - e.closest('.mdecks-panel').getBoundingClientRect().x);
  ok(plain <= 56, `a deck with no subdecks starts ${Math.round(plain)}px from the edge`);
  // an empty deck shows the existing Add cards action instead of a blank number area
  const add = p.locator('.md-node:has([data-open="none"]) .md-addcards');
  ok(await add.isVisible() && await add.getAttribute('href') === '#/import/none' && (await add.textContent()).includes('Add cards'), 'an empty deck shows Add cards, linking to Import for that deck');
  ok(await p.locator('.md-node:has([data-open="none"]) .md-chip').count() === 0, 'the empty row has no blank number cells');
  ok(await p.locator('.md-node:has([data-open="none"]) [data-edit]').count() === 1, 'its Edit action is still there');
  // mastery, exam, search and subdecks are kept
  ok(await p.locator('.md-bar').count() >= 2 && await p.locator('[data-mfold="bio"]').count() === 1 && await p.locator('#deckSearch').count() === 1, 'mastery, subdecks and search are kept');
  // a deck with no subdecks everywhere: the chevron column is gone too
  await p.fill('#deckSearch', 'chem'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.md-row')).gridTemplateColumns.split(' ').length) === 5, 'with no subdecks on screen the row has no chevron column');
  await p.context().close();
}

// ---------------------------------------------------------------- Add card, expanded, at 1280x720
{
  const p = await open(1280, 720);
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('#brAdd');
  await p.click('#brAdd'); await p.waitForSelector('#sheet[open] #acFront');
  const geo = () => p.evaluate(() => { const d = document.getElementById('sheet'), r = e => e.getBoundingClientRect(), si = d.querySelector('.sheet-in'), f = d.querySelector('.sheet-foot'), h = d.querySelector('.sheet-head');
    return { dlgB: r(d).bottom, dlgT: r(d).top, footT: r(f).top, footB: r(f).bottom, bodyB: r(si).bottom, sc: si.scrollHeight, ch: si.clientHeight, need: r(h).height + si.scrollHeight + r(f).height, border: getComputedStyle(f).borderTopWidth, dsc: d.scrollHeight - d.clientHeight }; });
  let g = await geo();
  ok(g.dlgB <= 720 && g.footB <= 720 && g.footT >= g.bodyB - 1, `1280x720: the dialog fits and the footer sits under the body (${Math.round(g.dlgB)})`);
  ok(g.sc > g.ch && g.dsc <= 1, 'expanded: only the body scrolls (the dialog itself does not)');
  ok(g.border === '1px', 'the footer is separated by a rule');
  ok(await p.isVisible('#acSave') && await p.isVisible('#acAnother'), 'Save card and Save & add another are visible without scrolling');
  // natural height: about 40px or more is given back against a tall screen
  const tall = await open(1440, 900); await tall.goto(APP + '#/deck/bio'); await tall.waitForSelector('#brAdd'); await tall.click('#brAdd'); await tall.waitForSelector('#sheet[open] #acFront');
  const gt = await tall.evaluate(() => { const d = document.getElementById('sheet'); return d.querySelector('.sheet-head').getBoundingClientRect().height + d.querySelector('.sheet-in').scrollHeight + d.querySelector('.sheet-foot').getBoundingClientRect().height; });
  ok(gt - g.need >= 40, `short screens recover 40px or more (${Math.round(gt - g.need)}px)`);
  await tall.context().close();
  // collapse, then expand again: the revealed fields are scrolled into view
  await p.click('#acMoreBtn'); await p.click('#acMoreBtn'); await p.waitForTimeout(150);
  const view = await p.evaluate(() => { const si = document.querySelector('#sheet .sheet-in'), r = si.getBoundingClientRect(), t = document.getElementById('acMoreBtn').getBoundingClientRect(), m = document.getElementById('acMore').firstElementChild.getBoundingClientRect(); return { btnTop: t.top - r.top, firstB: m.bottom, bodyB: r.bottom, st: si.scrollTop }; });
  ok(view.st > 0 && view.btnTop < 120 && view.firstB <= view.bodyB + 2, `expanding scrolls the new fields into view (button ${Math.round(view.btnTop)}px from the top)`);
  ok(await p.isVisible('#acSave'), 'Save stays visible after expanding');
  // errors: Save with nothing typed says why, and the footer is still there
  await p.evaluate(() => document.getElementById('acSave').click()); await p.waitForTimeout(200);
  g = await geo(); ok(g.footB <= 720 && await p.isVisible('#acSave') && (await p.textContent('#acWhy')).length > 0, 'the reason Save is off is shown in the footer');
  // Cloze and Image occlusion keep the same frame
  for (const kind of ['Cloze', 'Image occlusion']) {
    await p.click(`#sheet .kind-switch .chip:has-text("${kind}")`); await p.waitForTimeout(200);
    g = await geo(); ok(g.dlgB <= 720 && g.footB <= 720 && g.dsc <= 1 && await p.isVisible('#acSave'), `${kind}: the footer stays in view and only the body scrolls`);
  }
  // keyboard: Tab goes round inside the dialog and reaches Save
  await p.click(`#sheet .kind-switch .chip:has-text("Basic")`);
  await p.focus('#acDeck');
  const seen = new Set(); let inside = true;
  for (let i = 0; i < 60; i++) { await p.keyboard.press('Tab'); const s = await p.evaluate(() => ({ id: document.activeElement.id, in: document.activeElement === document.body || !!document.activeElement.closest('#sheet') })); seen.add(s.id); if (!s.in) inside = false; }
  ok(inside && seen.has('acSave') && seen.has('acAnother'), `Tab (${[...seen].join()}) stays inside the dialog and reaches both Save buttons`);
  const sv = await p.evaluate(() => { document.getElementById('acSave').focus(); const r = document.getElementById('acSave').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; });
  ok(sv, 'the focused Save button is on screen');
  await p.context().close();
}

// ---------------------------------------------------------------- Add card: the close button never lands on the Deck picker or the title (short desktops)
{
  const check = async (w, h, twoDecks) => {
    const p = await open(w, h);
    if (!twoDecks) await p.evaluate(async () => { const db = await import('./js/db.js'); for (const id of ['sub', 'chem', 'none']) await db.deleteDeck(id); });
    await p.goto(APP + '#/decks'); await p.waitForSelector('.md-row');
    await p.evaluate(async () => { const db = await import('./js/db.js'); (await import('./js/browse.js')).openAddCard({ decks: await db.getDecks(), defaultDeck: 'bio', refresh() {} }); });
    await p.waitForSelector('#sheet[open] #acDeck'); await p.waitForTimeout(300);
    const g = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
      return { x: r('#sheet .sheet-x'), pick: r('#acForm label.field:has(#acDeck)'), title: r('#sheet .sheet-head h2'), dlg: r('#sheet') }; });
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    ok(!hit(g.x, g.pick) && !hit(g.x, g.title) && !hit(g.pick, g.title), `${w}x${h}${twoDecks ? ' two decks' : ''}: the close button, the Deck picker and the title do not overlap`);
    ok(g.x.w >= 44 && g.x.h >= 44 && g.dlg.r - g.x.r < 40, `${w}x${h}: the close button keeps its 44px target at the right edge (${Math.round(g.dlg.r - g.x.r)}px in)`);
    await p.context().close();
  };
  for (const w of [640, 800, 1024, 1280]) await check(w, 720, true);
  await check(1280, 760, true);
}

// ---------------------------------------------------------------- Edit deck, New deck and 200% zoom
{
  const p = await open(1280, 720);
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('#editDeck'); await p.click('#editDeck'); await p.waitForSelector('#deckName');
  const edit = () => p.evaluate(() => { const d = document.getElementById('sheet'), r = e => e.getBoundingClientRect(), si = d.querySelector('.sheet-in'), f = d.querySelector('.sheet-foot'), del = document.getElementById('deckDelete');
    return { dlgB: r(d).bottom, footT: r(f).top, bodyB: r(si).bottom, bodyT: r(si).top, delT: r(del).top, delB: r(del).bottom, sc: si.scrollHeight - si.clientHeight, st: si.scrollTop,
      sw: [...d.querySelectorAll('.deck-group .switch')].map(s => { const b = r(s); return b.left >= r(d).left && b.right <= r(d).right && b.width > 20; }) }; });
  let g = await edit();
  ok(g.dlgB <= 720 && g.sc > 0, `Edit deck at 720 high: the dialog fits and the body scrolls (${g.sc}px)`);
  ok(await p.isVisible('#sheet .sheet-foot button[type=submit]') && await p.isVisible('#deckCancel') || await p.isVisible('#sheet .sheet-foot .btn.ghost'), 'Save and Cancel are pinned in the footer');
  await p.evaluate(() => { const si = document.querySelector('#sheet .sheet-in'); si.scrollTop = si.scrollHeight; });
  g = await edit();
  ok(g.delT >= g.bodyT && g.delB <= g.bodyB && g.delB <= g.footT + 1, 'scrolled to the end, Delete deck is fully visible above the footer');
  ok(g.sw.length === 3 && g.sw.every(Boolean), 'the three switches are whole, inside the dialog');
  ok(await p.locator('#sheet .deck-group #deckTts, #sheet .deck-group #deckTypeIn').count() === 2 && await p.locator('#sheet #deckForm > #deckOpts').count() === 1, 'study options and the sound settings are two groups');
  await p.click('#deckOpts summary'); await p.evaluate(() => { const si = document.querySelector('#sheet .sheet-in'); si.scrollTop = si.scrollHeight; });
  g = await edit(); ok(g.delB <= g.footT + 1, 'with Study options open, Delete is still reachable');
  await p.evaluate(() => document.getElementById('sheet').close());
  // New deck: the chosen colour has an explicit check
  await p.goto(APP + '#/decks'); await p.waitForSelector('#newDeck'); await p.click('#newDeck'); await p.waitForSelector('#deckName');
  const mark = await p.$$eval('#deckForm .swatch', els => els.map(e => [e.getAttribute('aria-pressed'), getComputedStyle(e, '::after').content]));
  ok(mark.filter(m => m[0] === 'true').length === 1 && mark.filter(m => m[1] !== 'none' && m[1] !== 'normal').length === 1 && mark.find(m => m[0] === 'true')[1] !== 'none', 'New deck: exactly the chosen colour carries a check');
  const other = await p.$$('#deckForm .swatch'); await other[1].click();
  ok(await p.$$eval('#deckForm .swatch', els => els.map(e => e.getAttribute('aria-pressed') === 'true' && getComputedStyle(e, '::after').content !== 'none').indexOf(true)) === 1, 'the check moves with the choice');
  await p.evaluate(() => document.getElementById('sheet').close());
  await p.context().close();
}
{
  // 200% zoom of a 1280x720 window is a 640x360 page: the footer stays on screen and the body scrolls
  const p = await open(640, 360);
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('#editDeck');
  for (const [name, openIt, wait] of [['Edit deck', () => p.click('#editDeck'), '#deckName'], ['Add card', () => p.click('#brAdd'), '#acFront'], ['Practice test', () => p.click('#testBtn'), '#ptForm']]) {
    await openIt(); await p.waitForSelector(wait);
    const g = await p.evaluate(() => { const d = document.getElementById('sheet'), r = d.getBoundingClientRect(), f = d.querySelector('.sheet-foot')?.getBoundingClientRect(), x = d.querySelector('.sheet-x').getBoundingClientRect(); return { b: r.bottom, t: r.top, fb: f?.bottom, x: [x.width, x.height], sx: document.documentElement.scrollWidth - innerWidth }; });
    ok(g.b <= 360 && g.t >= 0 && (g.fb == null || g.fb <= 360) && g.x[0] >= 44 && g.x[1] >= 44 && g.sx <= 0, `200% zoom: ${name} fits the page, its close button is 44px (${Math.round(g.b)})`);
    await p.evaluate(() => document.getElementById('sheet').close());
  }
  await p.context().close();
}

// ---------------------------------------------------------------- Study options, Custom study, Practice test
{
  const p = await open(1280, 720);
  await p.goto(APP + '#/today'); await p.waitForSelector('#studyOptsBtn'); await p.click('#studyOptsBtn'); await p.waitForSelector('#sheet[open] #optDone');
  let g = await p.evaluate(() => { const d = document.getElementById('sheet'), r = d.getBoundingClientRect(); return { w: r.width, b: r.bottom, gap: d.querySelector('.sheet-foot').getBoundingClientRect().top - d.querySelector('.sheet-in > .section:last-of-type, .sheet-in > :last-child').getBoundingClientRect().bottom }; });
  ok(Math.round(g.w) === 460 && g.b <= 720 && g.gap < 40, `Study options keeps its 460px width and has no big empty gap (${Math.round(g.gap)}px)`);
  await p.click('#customBtn'); await p.waitForSelector('#sheet .cs-opt');
  const btns = await p.$$eval('#sheet .cs-opt .btn, #sheet .cs-opt .stepper button', els => els.map(e => Math.round(e.getBoundingClientRect().height)));
  ok(btns.length >= 3 && btns.every(h => h >= 44), `Custom study: every section action is 44px (${btns})`);
  ok(await p.$$eval('#sheet .cs-opt .btn:disabled', els => els.length) >= 1, 'Custom study keeps its disabled states');
  ok(await p.$$eval('#sheet .cs-opt .btn.primary', els => els.every(e => getComputedStyle(e).color !== 'rgb(255, 255, 255)')), 'Custom study: the section actions are quiet outlined buttons, not solid primaries');
  ok(await p.$$eval('#sheet .cs-opt .btn:disabled', els => els.every(e => getComputedStyle(e).backgroundImage === 'none')), 'Custom study: an unavailable action is flat and muted, with no gradient');
  ok(await p.$eval('#sheet .sheet-foot #csDone', e => !!e), 'Custom study has the standard footer with Done');
  await p.evaluate(() => document.getElementById('sheet').close());
  // item 13: the Study options list scrolls inside itself and Custom study stays above the footer
  await p.goto(APP + '#/today'); await p.waitForSelector('#studyOptsBtn'); await p.click('#studyOptsBtn'); await p.waitForSelector('#deckPick'); await p.click('#deckPick'); await p.waitForTimeout(300);
  const dd = await p.evaluate(() => { const d = document.getElementById('sheet'); return { row: document.getElementById('customBtn').getBoundingClientRect().bottom, foot: d.querySelector('.sheet-foot').getBoundingClientRect().top, b: d.getBoundingClientRect().bottom }; });
  ok(dd.row <= dd.foot && dd.b <= 720, `Study options with the list open at 720 high: Custom study stays visible above the footer (${Math.round(dd.row)} to ${Math.round(dd.foot)})`);
  await p.evaluate(() => document.getElementById('sheet').close());
  await p.goto(APP + '#/today'); await p.click('#studyOptsBtn'); await p.waitForSelector('#customBtn'); await p.click('#customBtn'); await p.waitForSelector('#sheet .cs-opt');
  await p.evaluate(() => document.getElementById('sheet').close());
  await p.goto(APP + '#/deck/bio'); await p.waitForSelector('#testBtn'); await p.click('#testBtn'); await p.waitForSelector('#ptForm');
  const pt = await p.evaluate(() => { const d = document.getElementById('sheet'), r = d.getBoundingClientRect(); return { w: r.width, b: r.bottom, foot: d.querySelector('.sheet-foot').getBoundingClientRect().bottom }; });
  ok(Math.round(pt.w) === 560 && pt.b <= 720 && pt.foot <= 720, 'Practice test keeps its 560px width, with Start in view at 720 high');
  await p.context().close();
}

// ---------------------------------------------------------------- Add card is one editor, from the + menu and from the deck page; Decks rows (one-line names, 44px chevron, same slot for the empty row's menu)
{
  const sizes = [];
  for (const [w, h] of [[1440, 900], [1280, 720]]) {
    const p = await open(w, h);
    await p.goto(APP + '#/decks'); await p.waitForSelector('.side-add'); await p.click('.side-add'); await p.click('#addMenu [data-add=card]'); await p.waitForSelector('#acForm'); await p.waitForTimeout(300);
    const a = await p.evaluate(() => { const r = document.getElementById('sheet').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    await p.evaluate(() => document.getElementById('sheet').close());
    await p.goto(APP + '#/deck/bio'); await p.waitForSelector('#brAdd'); await p.click('#brAdd'); await p.waitForSelector('#acForm'); await p.waitForTimeout(300);
    const b = await p.evaluate(() => { const r = document.getElementById('sheet').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    ok(a.join('x') === b.join('x'), `${w}x${h}: Add card is the same size from the + menu (${a.join('x')}) and from the deck page (${b.join('x')})`);
    sizes.push(a[0]);
    await p.context().close();
  }
  const p = await open(1440, 900);
  await p.goto(APP + '#/decks'); await p.waitForSelector('.md-row'); await p.waitForTimeout(300);
  await p.evaluate(async () => { const db = await import('./js/db.js'); await db.addDeckWithCards({ id: 'longname', name: 'Introduction to the Neurodevelopmental Disorders of Early Childhood and Adolescence and Their Treatment', color: '#F76B15', created: 400 }, [{ id: 'l0', deckId: 'longname', front: 'q', back: 'a', tags: [], created: 1 }]); });
  await p.reload(); await p.waitForSelector('.md-row'); await p.waitForTimeout(300);
  const rows = await p.$$eval('.md-row', els => els.filter(e => e.offsetHeight).map(e => ({ h: Math.round(e.getBoundingClientRect().height), one: (t => !t || t.getBoundingClientRect().height < 30)(e.querySelector('.md-title')), title: e.querySelector('.md-name')?.title || '' })));
  ok(rows.every(r => r.h <= 68) && rows.every(r => r.one) && rows.some(r => r.title.length > 60), `Decks: every row is one line and at most 68px, long names keep a title tooltip (${rows.map(r => r.h)})`);
  const tw = await p.$eval('.md-tw', e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  ok(tw[0] >= 44 && tw[1] >= 44, `Decks: the subdeck toggle is a 44px target (${tw})`);
  const mx = await p.$$eval('.md-row', els => els.filter(e => e.offsetHeight).map(e => Math.round(e.querySelector('.md-ib[data-edit]').getBoundingClientRect().x)));
  ok(new Set(mx).size === 1, `Decks: the more button is in the same column on every row, empty deck included (${[...new Set(mx)]})`);
  await p.context().close();
}

// ---------------------------------------------------------------- Import: the same width with and without the preview
{
  const p = await open(1440, 900);
  await p.goto(APP + '#/import'); await p.waitForSelector('#pasteBox');
  const a = await box(p, 'main[data-route="import"] > .view'), left = await box(p, '#deckSection');
  await p.fill('#pasteBox', 'Diffusion\tMovement down a gradient\nOsmosis\tWater through a membrane'); await p.waitForSelector('#preview:not([hidden])'); await p.waitForTimeout(400);
  const b = await box(p, 'main[data-route="import"] > .view'), left2 = await box(p, '#deckSection');
  ok(Math.abs(a.w - b.w) < 1 && Math.abs(a.x - b.x) < 1, `the Import panel keeps its width (${Math.round(a.w)} to ${Math.round(b.w)}px)`);
  ok(Math.abs(left.x - left2.x) < 1 && Math.abs(left.w - left2.w) < 1 && Math.abs(left.y - left2.y) < 1, 'the editor does not move when the preview appears');
  const pv = await box(p, '#preview'), rows = await p.$$eval('#plist .prow', els => els.map(e => e.getBoundingClientRect().bottom)), bar = await box(p, '#savebar');
  const h1y = await p.$eval('main[data-route="import"] h1', e => e.getBoundingClientRect().y);
  ok(Math.abs(pv.y - h1y) < 6 && await p.$eval('main[data-route="import"] h1', e => e.textContent.trim()) === 'Import cards', `the preview heading is on the title line (${Math.round(pv.y - h1y)}px) and the title says Import cards`);
  ok(rows.length === 2 && bar.y - rows[1] < 90, `the Add button follows the two cards closely (${Math.round(bar.y - rows[1])}px below)`);
  ok(Math.abs(bar.x - pv.x) < 2, 'the button is aligned with the preview column');
  ok(await p.evaluate(() => !!document.querySelector('#preview > #savebar')) && await p.isVisible('#savebar'), 'the savebar is inside the preview and visible');
  for (const t of ['File', 'Google Sheets']) ok(await p.locator(`.seg button:has-text("${t}")`).count() === 1, `Import keeps ${t}`);
  ok(await p.locator('button:has-text("Paste")').count() >= 1 && await p.locator('#suggestBtn').count() === 1, 'Import keeps Paste and the AI actions');
  await p.context().close();
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
