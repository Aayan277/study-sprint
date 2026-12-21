// Modern (Beta), PR 2: the desktop top bar, Today and the Decks list.
//   - the top bar holds everything the sidebar held (Add cards, sync, Help, light/dark, streak, Settings; the collapse button is gone), in the order
//     the tab key follows, at 1440, 1280 and 1024 wide; the deck list lives in Decks
//   - Today: the hero's counts, each deck's Due and New chips and the ring are the queue's own numbers; the Due and New chips start only that part
//   - Decks: a chevron only on a deck that has subdecks, a dash for zero, names with counts, the fold remembered
//   - the 7-day forecast equals Stats' dueForecast, and a day lists its decks
//   - an unfinished session shows Resume
//   - phone: nothing scrolls sideways and the bottom tabs are there; Original keeps its sidebar and its tiles
// Run with: node tests/browser/run.mjs modern-shell
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const URL = 'http://localhost:8123/';
const open = async (w, h, ui = 'modern', mode = 'dark') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/supabase\.co/, r => r.abort());
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, { ui, skin: 'violet', mode, oled: false });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR/i.test(m.text())) errors.push('console ' + m.text()); });
  return p;
};
const box = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const visible = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; }).catch(() => false);
const overflowX = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

// Decks with known counts. bio (exam in 5 days) has 3 due and 3 new of its own and two subdecks; org has only due cards; eco only new ones;
// fut has cards due on later days (for the forecast); lin has no cards.
async function seed(p, theme) {
  await p.evaluate(async theme => {
    const db = await import('./js/db.js'); const now = Date.now(), D = 86400000;
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    const iso = n => { const d = new Date(now - 4 * 3600000); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const cards = (id, n) => Array.from({ length: n }, (_, i) => ({ id: id + i, deckId: id, front: `${id} q${i}`, back: `${id} a${i}`, tags: [], created: i }));
    const defs = [['bio', 'Cell Biology', '#46A758', 6, 5], ['org', 'Organic Chemistry', '#12A594', 4, null], ['eco', 'Microeconomics', '#3E63DD', 3, null], ['fut', 'Future work', '#8E4EC6', 6, null], ['lin', 'Linear Algebra', '#D6409F', 0, null]];
    let k = 0;
    for (const [id, name, color, n, ex] of defs) await db.addDeckWithCards({ id, name, color, created: now + ++k, ...(ex != null ? { examDate: iso(ex) } : {}) }, cards(id, n));
    await db.addDeckWithCards({ id: 'bio1', name: 'Cell division', parentId: 'bio', color: '#46A758', created: now + 20 }, cards('bio1', 2));
    await db.addDeckWithCards({ id: 'bio2', name: 'Membrane transport', parentId: 'bio', color: '#12A594', created: now + 21 }, cards('bio2', 2));
    const st = (cardId, due) => ({ cardId, due, stability: 4, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: now - 4 * D, scheduledDays: 3, elapsedDays: 3, learningSteps: 0 });
    const dueNow = now - D;
    await db.putMany('cardStates', [
      ...cards('bio', 3).map(c => st(c.id, dueNow)), ...cards('bio2', 1).map(c => st(c.id, dueNow)),   // bio: 3 own + 1 in a subdeck due; 3 + 2 + 1 new
      ...cards('org', 4).map(c => st(c.id, dueNow)),
      ...cards('fut', 6).map((c, i) => st(c.id, now + (1 + (i % 3)) * D + 3600000))              // 2 each on the next 3 days
    ]);
    // a day of answers, so the streak and the ring have something to show
    await db.putMany('reviewLog', cards('org', 2).map((c, i) => ({ cardId: c.id, timestamp: now - 1000 * (i + 1), source: 'review', mode: 'flip', correct: true, ms: 3000, rating: 3, state: 2, applied: true, reason: 'due' })));
  }, theme);
}
async function fresh(w, h, ui = 'modern', mode = 'dark') {
  const p = await open(w, h, ui, mode);
  await p.goto(URL); await p.waitForSelector('main');
  await seed(p, { ui, skin: 'violet', mode, oled: false });
  await p.reload(); await p.waitForSelector('main .view');
  return p;
}
const numbers = (p, ids) => p.evaluate(async ids => {
  const { loadAll, countFor } = await import('./js/study-data.js');
  const data = await loadAll(); const c = countFor(data, ids || data.decks.map(d => d.id));
  return { due: c.due, fresh: c.fresh, total: c.total };
}, ids);

// ---------------------------------------------------------------- 1440: the top bar
{
  const p = await fresh(1440, 900);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  ok(await p.evaluate(() => document.documentElement.dataset.ui) === 'modern', 'Modern is on');
  const bar = await box(p, '.top');
  ok(bar.y === 0 && bar.w >= 1439 && bar.h >= 72 && bar.h <= 74, `the top bar is a full-width 72px bar (${bar.w}x${bar.h})`);
  const nav = await box(p, 'nav.tabs');
  ok(nav.x === 0 && nav.w >= 1439 && nav.h <= 74, 'the section links are in the bar, not a sidebar');
  // everything the sidebar held has a home in the bar, in one row, in the order the tab key follows
  const items = ['.tab[data-tab="today"]', '.tab[data-tab="decks"]', '.tab[data-tab="play"]', '.tab[data-tab="stats"]', '#sideSet', '.side-add', '#sideSync'];
  const boxes = [];
  for (const s of items) { boxes.push(await box(p, s)); ok(await visible(p, s), `${s} is visible in the top bar`); }
  ok(boxes.every(b => b.y >= 0 && b.b <= 73), 'all of them sit inside the bar');
  ok(boxes.every((b, i) => i === 0 || b.x >= boxes[i - 1].r - 1), 'they read left to right in the DOM (tab key) order, none over another');
  ok(boxes.at(-1).r <= 1440 - (1440 - 1176) / 2 + 1, `sync ends at the content edge (${Math.round(boxes.at(-1).r)} of ${1440 - (1440 - 1176) / 2})`);
  ok(!(await visible(p, '#sideHelp')) && !(await visible(p, '#sideMode')), 'V10: no ? and no light/dark button in the bar (both are in Settings)');
  ok(!(await visible(p, '#sideCollapse')), 'the collapse button is gone (there is no sidebar to collapse)');
  ok(!(await visible(p, '#sideList')), "the sidebar's deck list is hidden (the decks are on the Decks page)");
  const tabOrder = await p.evaluate(() => [...document.querySelectorAll('nav.tabs a, nav.tabs button')].filter(e => e.getBoundingClientRect().width > 1).map(e => e.id || e.getAttribute('data-tab') || e.className.split(' ')[0]));
  ok(tabOrder.join() === 'today,decks,play,stats,sideSet,side-add,sideSync', `tab order: ${tabOrder.join(' ')}`);
  // names for the icon-only ones
  const names = await p.evaluate(() => ['.side-add', '#sideSync', '#sideSet'].map(s => { const e = document.querySelector(s); return (e.getAttribute('aria-label') || e.textContent).trim(); }));
  ok(names.every(n => n.length > 2), `every control has a name: ${names.join(' | ')}`);
  // the page lines up with the bar
  const h1 = await box(p, 'main h1'), brand = await box(p, '.brand');
  ok(Math.abs(h1.x - brand.x) <= 4, `the page heading and the logo share a left edge (${Math.round(h1.x)} / ${Math.round(brand.x)})`);
  ok((await overflowX(p)) <= 0, 'no sideways scroll at 1440');

  // the actions
  await p.click('.side-add'); await p.click('#addMenu [data-add=import]'); ok((await p.evaluate(() => location.hash)).startsWith('#/import'), 'the + menu\'s Import cards opens the import screen');
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  const before = await p.evaluate(() => document.documentElement.dataset.theme);
  await p.goto(URL + '#/settings'); await p.waitForSelector('#helpTop');
  ok(await visible(p, '#helpTop') && (await p.$$('input[name="mode"], [data-mode], .seg button')).length > 0, 'Help and Light or dark are in Settings');
  await p.click('#helpTop'); ok((await p.evaluate(() => location.hash)).startsWith('#/help'), 'Help opens the help page');
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  await p.click('#sideSync'); ok((await p.evaluate(() => location.hash)).startsWith('#/settings/sync'), 'signed out, the sync item opens the sign-in form');
  await p.waitForFunction(() => document.querySelector('#sideSet')?.getAttribute('aria-label') === 'Close settings', null, { timeout: 5000 }).catch(() => {});
  ok((await p.$eval('#sideSet', e => e.getAttribute('aria-current'))) === 'page' && (await p.$eval('#sideSet', e => e.getAttribute('aria-label'))) === 'Close settings', 'Settings is the current section and its name says it closes');
  await p.click('#sideSet'); await p.waitForTimeout(300);
  ok((await p.evaluate(() => location.hash)).startsWith('#/today'), 'Settings again goes back to where you were (Today)');
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  ok(!(await visible(p, '#sideStreak')), 'Modern: no duplicate streak in the top bar');
  await p.click('.tab[data-tab="stats"]');
  await p.waitForSelector('.stats-metrics .pc-streak');
  ok(!(await visible(p, '#sideStreak')) && /^\d+ days?$/.test((await p.textContent('.stats-metrics .pc-streak .big')).trim()), 'Modern: the streak is in Stats');
  await p.evaluate(async () => { (await import('./js/themes.js')).applyTheme({ ui: 'original', skin: 'violet', mode: 'dark', oled: false }); });
  await p.waitForFunction(() => /-day streak/.test(document.querySelector('#sideStreak .side-st b')?.textContent || ''), null, { timeout: 3000 }).catch(() => {});
  ok(/-day streak/.test(await p.$eval('#sideStreak .side-st b', e => e.textContent)), 'switching to Original shows "N-day streak" at once');
  await p.evaluate(async () => { (await import('./js/themes.js')).applyTheme({ ui: 'modern', skin: 'violet', mode: 'dark', oled: false }); });
  await p.waitForTimeout(300);
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks');
  ok((await p.$eval('.tab[data-tab="decks"]', e => e.getAttribute('aria-current'))) === 'page', 'Decks is the current section on the Decks page');
  await p.context().close();
}

// ---------------------------------------------------------------- Today
{
  const p = await fresh(1440, 900);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  const all = await numbers(p);
  const hero = await p.evaluate(() => ({ due: +document.querySelector('[data-count="due"]').textContent.replace(/,/g, ''), fresh: +document.querySelector('[data-count="new"]').textContent.replace(/,/g, ''), text: document.querySelector('.mt-hero').textContent }));
  ok(hero.due === all.due && hero.fresh === all.fresh, `the hero's counts are the queue's (${hero.due} due, ${hero.fresh} new; queue ${all.due}/${all.fresh})`);
  ok(/Study queue/.test(hero.text) && new RegExp(`${all.total} cards? to study`).test(hero.text), 'the hero says how many cards to study');
  ok(await visible(p, '#startBtn') && /Start/.test(await p.$eval('#startBtn', e => e.textContent)), 'Start leads');
  const ring = await p.evaluate(() => { const t = document.querySelector('.mt-progress .ring-in').textContent.replace(/\s+/g, ''), n = document.querySelector('.mt-prog-text b.mono')?.textContent.replace(/\s+/g, ''); return `${n}|${t}`; });
  const tr = await p.evaluate(async () => { const s = await import('./js/study-data.js'); const d = await s.loadAll({ history: true }); const c = s.countFor(d, d.decks.map(x => x.id)); const r = s.todayRing(d, [], c); return `${r.done}/${r.total}|${Math.round(r.frac * 100)}%`; });
  ok(ring === tr, `the ring is today's real work (${ring} = ${tr}), not a goal`);
  // each course row: chips equal the queue numbers for that deck, zero is a dash, names carry the deck and the count
  const rows = await p.$$eval('.mt-row', rs => rs.map(r => ({ name: r.querySelector('.md-title').textContent.trim(), due: r.querySelector('.md-chip.due, .md-due-c .md-zero, .md-cell:nth-of-type(2) > *')?.textContent.trim() })));
  ok(rows.length === 5, `five courses are listed (${rows.map(r => r.name).join(', ')})`);
  for (const [id, name] of [['bio', 'Cell Biology'], ['org', 'Organic Chemistry'], ['eco', 'Microeconomics']]) {
    const n = await numbers(p, [id]);
    const sel = `.mt-row:has(.md-name[href="#/deck/${id}"])`;
    const due = await p.$eval(`${sel} .md-cell:nth-of-type(1)`, e => e.textContent.trim()), fresh = await p.$eval(`${sel} .md-cell:nth-of-type(2)`, e => e.textContent.trim());
    ok(due === (n.due ? String(n.due) : '–') && fresh === (n.fresh ? String(n.fresh) : '–'), `${name}: Due ${due} and New ${fresh} equal the queue (${n.due}/${n.fresh})`);
  }
  ok(await p.$eval('.mt-row:has(.md-name[href="#/deck/eco"]) .md-cell:nth-of-type(1) .md-zero', e => e.getAttribute('aria-label')) === 'Microeconomics: no due cards', 'zero is a dash with a name');
  const chipName = await p.$eval('.mt-row:has(.md-name[href="#/deck/org"]) .md-chip.due', e => e.getAttribute('aria-label'));
  ok(chipName === 'Study Organic Chemistry: 4 due cards', `a chip's name says the deck and the count ("${chipName}")`);
  ok(/Exam in \d+ days/.test(await p.$eval('.mt-side', e => e.textContent)), 'the exam countdown is in the exams card');
  ok(await visible(p, '.mt-row:has(.md-name[href="#/deck/lin"]) a[href="#/import/lin"]'), 'a course with no cards offers Add cards');
  // Upcoming exams keep their place (side column)
  ok(await visible(p, '.mt-side .exam-row'), 'upcoming exams are in the side column');

  // the Due chip studies only what is due, the New chip only what is new (checked on the queue Review shows)
  const queueCounts = () => p.evaluate(() => ({ n: +document.querySelector('.rv-counts .c-new')?.textContent, l: +document.querySelector('.rv-counts .c-learn')?.textContent, r: +document.querySelector('.rv-counts .c-rev')?.textContent }));
  const nb = await numbers(p, ['bio']);
  await p.click('.mt-row:has(.md-name[href="#/deck/bio"]) .md-chip.due'); await p.waitForSelector('#flash');
  let q = await queueCounts();
  ok(q.n === 0 && q.l + q.r === nb.due && nb.due > 0, `Due on Cell Biology starts only its due cards (${q.l + q.r} of ${nb.due}, new ${q.n})`);
  ok((await p.evaluate(() => location.hash)) === '#/review/bio', 'it is the deck\'s own session (#/review/bio)');
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  ok(await visible(p, '.resume #resumeBtn'), 'leaving a session half-way shows Resume on Today');
  await p.click('#resumeBtn'); await p.waitForSelector('#flash');
  q = await queueCounts();
  ok(q.n === 0 && q.l + q.r === nb.due, 'Resume carries on the same Due session');
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  await p.click('.mt-row:has(.md-name[href="#/deck/bio"]) .md-chip.new');       // a different session: asks before replacing
  await p.waitForSelector('dialog[open] #soNew'); await p.click('#soNew'); await p.waitForSelector('#flash');
  q = await queueCounts();
  ok(q.l === 0 && q.r === 0 && q.n === nb.fresh && nb.fresh > 0, `New on Cell Biology starts only its new cards (${q.n} of ${nb.fresh}, others ${q.l + q.r})`);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  await p.click('.mt-row:has(.md-name[href="#/deck/bio"]) .md-play'); await p.waitForSelector('dialog[open] #soNew'); await p.click('#soNew'); await p.waitForSelector('#flash');
  q = await queueCounts();
  ok(q.n + q.l + q.r === nb.total, `the round button studies both (${q.n + q.l + q.r} of ${nb.total})`);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mt-grid');
  await p.click('#startBtn'); await p.waitForSelector('dialog[open] #soNew'); await p.click('#soNew'); await p.waitForSelector('#flash');
  q = await queueCounts();
  ok(q.n + q.l + q.r === all.total, `Start studies the whole queue (${q.n + q.l + q.r} of ${all.total})`);
  await p.context().close();
}

// ---------------------------------------------------------------- the forecast
{
  const p = await fresh(1440, 900);
  await p.goto(URL + '#/today'); await p.waitForSelector('.mf-chart');
  const exp = await p.evaluate(async () => { const s = await import('./js/study-data.js'), c = await import('./js/stats-calc.js'); const d = await s.loadAll(); return c.dueForecast(d.cards.map(x => d.statesById.get(x.id))).map(x => x.count); });
  const shown = await p.$$eval('.mf-day', bs => bs.map(b => +b.querySelector('.mf-n').textContent));
  ok(shown.length === 7 && shown.join() === exp.join(), `the 7 bars are Stats' dueForecast (${shown.join(' ')})`);
  ok(/\d+ cards? due over the next 7 days/.test(await p.$eval('.mf-sub', e => e.textContent)) && exp.reduce((a, b) => a + b) === +(await p.$eval('.mf-sub', e => e.textContent)).match(/\d+/)[0], 'the total above the chart adds up');
  const label = await p.$eval('.mf-day:nth-child(3)', e => e.getAttribute('aria-label'));
  ok(new RegExp(`: ${exp[2]} cards? due$`).test(label), `a bar's name has its day and count ("${label}")`);
  ok(/Tomorrow/.test(await p.$eval('#mfDetail', e => e.textContent)), 'with no day picked, the line under the chart is tomorrow');
  await p.click('.mf-day:nth-child(3)');
  ok(await p.$eval('.mf-day:nth-child(3)', e => e.getAttribute('aria-pressed')) === 'true', 'the picked day is pressed');
  const rows = await p.$$eval('#mfDetail .mf-decks li', ls => ls.map(l => ({ name: l.querySelector('a').textContent, n: +l.querySelector('b').textContent })));
  ok(rows.length >= 1 && rows.reduce((a, r) => a + r.n, 0) === exp[2], `the picked day lists its decks and they add up (${rows.map(r => r.name + ' ' + r.n).join(', ')})`);
  await p.click('.mf-day:nth-child(3)');
  ok(!(await p.$('#mfDetail .mf-decks')), 'picking it again goes back to tomorrow');
  // by keyboard
  await p.focus('.mf-day:nth-child(4)'); await p.keyboard.press('Enter');
  ok(await p.$eval('.mf-day:nth-child(4)', e => e.getAttribute('aria-pressed')) === 'true', 'a day can be picked with the keyboard');
  await p.context().close();
}

// ---------------------------------------------------------------- Decks
{
  const p = await fresh(1440, 900);
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks .md-row');
  ok((await p.$$('.md-tw')).length === 1, 'only the deck with subdecks has a chevron (1 of 5 courses)');
  ok(await p.$eval('.md-node:has([data-open="org"]) .md-row', e => !e.querySelector('.md-tw')), 'a deck with no subdecks has no chevron');
  ok(await p.$eval('.md-tw', e => e.getAttribute('aria-expanded') === 'false' && /Show subdecks of Cell Biology/.test(e.getAttribute('aria-label'))), 'the chevron says what it does and starts folded');
  ok(!(await visible(p, '[data-open="bio1"]')), 'the subdecks are folded');
  await p.click('.md-tw');
  ok(await visible(p, '[data-open="bio1"]') && await visible(p, '[data-open="bio2"]'), 'the chevron opens the subdecks');
  ok(await p.$$eval('[data-open="bio1"], [data-open="bio2"]', els => els.every(e => !e.closest('.md-row').querySelector('.md-tw'))), 'subdecks with no subdecks have no chevron either');
  await p.reload(); await p.waitForSelector('.mdecks .md-row');
  ok(await visible(p, '[data-open="bio1"]'), 'the open fold is remembered');
  // names and counts
  const bio = await numbers(p, ['bio']);
  ok(await p.$eval('.md-node:has([data-open="bio"]) .md-row .md-chip.due', e => e.getAttribute('aria-label')) === `Study Cell Biology: ${bio.due} due ${bio.due === 1 ? 'card' : 'cards'}`, 'the Due chip is named with deck and count');
  ok(await p.$eval('.md-node:has([data-open="org"]) .md-row .md-new-c .md-zero', e => e.getAttribute('aria-label')) === 'Organic Chemistry: no new cards', 'zero New is a named dash');
  ok(await p.$eval('.md-node:has([data-open="lin"]) .md-row', r => !r.querySelector('.md-chip') && !!r.querySelector('a[href="#/import/lin"]')), 'a deck with no cards shows no counts and offers Add cards');
  // the chips start that subset; the play button studies the deck; the name opens it; edit and add are on the row
  await p.focus('.md-node:has([data-open="org"]) .md-chip.due'); await p.keyboard.press('Enter'); await p.waitForSelector('#flash');
  ok((await p.evaluate(() => location.hash)) === '#/review/org', 'Due, by keyboard, starts the deck (#/review/org)');
  const q = await p.evaluate(() => ({ n: +document.querySelector('.rv-counts .c-new').textContent, rest: +document.querySelector('.rv-counts .c-learn').textContent + +document.querySelector('.rv-counts .c-rev').textContent }));
  ok(q.n === 0 && q.rest === 4, `only its 4 due cards (${q.rest}, new ${q.n})`);
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks .md-row');
  await p.click('[data-open="eco"]'); await p.waitForSelector('main[data-route="deck"]');
  ok((await p.evaluate(() => location.hash)) === '#/deck/eco', 'the name opens the deck');
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks .md-row');
  await p.click('[data-edit="eco"]'); await p.waitForSelector('dialog[open]');
  ok(await visible(p, 'dialog[open] #deckName, dialog[open] input'), 'the ⋯ button opens Edit deck');
  await p.keyboard.press('Escape');
  await p.click('a[href="#/import/eco"]'); ok((await p.evaluate(() => location.hash)).startsWith('#/import/eco'), '+ adds cards to that deck');
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks .md-row');
  // search, sort and the links
  await p.fill('#deckSearch', 'membrane'); await p.waitForTimeout(400);
  ok(await visible(p, '[data-open="bio2"]') && !(await visible(p, '[data-open="org"]')), 'search finds a subdeck and opens its course (not remembered)');
  await p.fill('#deckSearch', ''); await p.waitForTimeout(300);
  await p.click('[data-sort="az"]');
  ok((await p.$$eval('#deckGrid > .md-node > .md-row [data-open]', els => els.map(e => e.dataset.open))).slice(0, 2).join() === 'bio,fut', 'A to Z sorts the courses');
  ok(await visible(p, '.md-links a[href="#/browse"]'), 'Browse cards is in the toolbar');
  ok(/7 decks · \d+ cards/.test(await p.$eval('.sh-sub', e => e.textContent)), 'the heading says how many decks and cards');
  ok((await overflowX(p)) <= 0, 'no sideways scroll');
  await p.context().close();
}

// ---------------------------------------------------------------- narrower desktops and a phone
for (const [w, h] of [[1280, 800], [1024, 768]]) {
  const p = await fresh(w, h);
  for (const route of ['today', 'decks']) {
    await p.goto(URL + '#/' + route); await p.waitForSelector(route === 'today' ? '.mt-grid' : '.mdecks .md-row');
    ok((await overflowX(p)) <= 0, `${route} at ${w}: no sideways scroll`);
    const names = ['.tab[data-tab="today"]', '.tab[data-tab="decks"]', '.tab[data-tab="play"]', '.tab[data-tab="stats"]', '#sideSet', '.side-add', '#sideSync'];
    const bs = [];
    for (const s of names) bs.push(await box(p, s));
    ok(bs.every((b, i) => b.r <= w && b.b <= 73 && (i === 0 || b.x >= bs[i - 1].r - 1)), `${route} at ${w}: every top-bar item fits on one row without overlap`);
  }
  await p.context().close();
}
{
  const p = await fresh(390, 844);
  for (const route of ['today', 'decks']) {
    await p.goto(URL + '#/' + route); await p.waitForSelector(route === 'today' ? '.mt-grid' : '.mdecks .md-row'); await p.waitForTimeout(200);
    ok((await overflowX(p)) <= 0, `${route} on a phone: no sideways scroll`);
    ok(await visible(p, 'nav.tabs .tab[data-tab="decks"]') && (await box(p, 'nav.tabs')).b >= 843, `${route} on a phone: the bottom tabs are there`);
  }
  await p.goto(URL + '#/decks'); await p.waitForSelector('.mdecks .md-row');
  const small = await p.$$eval('.md-row .md-chip, .md-row .md-play, .md-row .md-ib', els => els.map(e => { const r = e.getBoundingClientRect(); return [e.className, Math.round(r.width), Math.round(r.height)]; }).filter(x => x[1] > 0 && (x[1] < 36 || x[2] < 33)));
  ok(small.length === 0, `on a phone the row buttons are big enough to press${small.length ? ' (too small: ' + JSON.stringify(small.slice(0, 3)) + ')' : ''}`);
  await p.context().close();
}

// ---------------------------------------------------------------- Original keeps its sidebar and its tiles
{
  const p = await fresh(1440, 900, 'original');
  await p.goto(URL + '#/today'); await p.waitForSelector('.tdeck');
  const nav = await box(p, 'nav.tabs');
  ok(nav.x === 0 && nav.w < 300 && nav.h > 600, `Original: the sidebar is still a sidebar (${Math.round(nav.w)}px wide)`);
  ok(!(await p.$('.mt-grid')) && !!(await p.$('.today-hero .ring')) && await visible(p, '#sideCollapse'), 'Original: Today and the collapse button are unchanged');
  const order = await p.evaluate(() => [...document.querySelector('#sideFoot').children].map(e => e.id || e.className.split(' ')[0]).join());
  ok(order === 'sideStreak,sideSync,undefined' || /sideStreak,sideSync,side-tools/.test(order), `Original: the sidebar footer keeps its order (${order})`);
  await p.goto(URL + '#/decks'); await p.waitForSelector('.decks .deck');
  ok(!(await p.$('.mdecks')) && !!(await p.$('.deck-open')), 'Original: Decks keeps its tiles');
  await p.context().close();
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
