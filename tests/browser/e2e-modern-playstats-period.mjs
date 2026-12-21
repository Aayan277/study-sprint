// Modern, Play grid and Stats period (#117 section 3): explicit grid placement in every Play format at 1440x900 and 1280x720 (Start round
// visible), the 7 / 30 / 90 day switch on Stats (boundary reviews at local day starts, deck + period, empty state) and Original unchanged.
// Run: node tests/browser/run.mjs e2e-modern-playstats-period
import { chromium } from './pw.mjs';
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const near = (a, b, t = 3) => Math.abs(a - b) <= t;
const open = async (ui, size) => {
  const ctx = await browser.newContext({ viewport: size });
  await ctx.addInitScript(u => { try { localStorage.setItem('study-sprint-theme', JSON.stringify({ ui: u, skin: 'violet', mode: 'dark', oled: false })); } catch { /* fine */ } }, ui);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror ' + e.message));
  await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck');
  await page.evaluate(async u => { const db = await import('./js/db.js'); await db.setSetting('theme', { ui: u, skin: 'violet', mode: 'dark', oled: false }); }, ui);
  await page.reload(); await page.waitForSelector('.deck');
  return page;
};
const box = (page, sel) => page.evaluate(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, sel);
const fsBox = (page, inner) => box(page, `.pl-panel fieldset:has(${inner})`);

// ---------- Play grid ----------
for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
  const tag = `${size.width}x${size.height}`;
  const page = await open('modern', size);
  await page.goto('http://localhost:8123/#/play'); await page.waitForSelector('#startBtn');
  for (const fmt of ['classic', 'survival', 'lightning']) {
    await page.$eval(`input[name=fmt][value=${fmt}]`, el => el.click());
    await page.waitForSelector(`input[name=fmt][value=${fmt}]:checked`);
    await page.waitForTimeout(100);
    const deck = await box(page, '.pl-panel > fieldset'), q = await box(page, '#customBody > fieldset');
    const diff = await fsBox(page, 'input[name=diff]'), flash = await fsBox(page, 'input[name=flash]');
    const len = await fsBox(page, 'input[name=len]'), time = await fsBox(page, '#pace');
    ok(near(deck.t, q.t) && near(deck.t, diff.t) && deck.l < q.l && q.l < diff.l && q.w > deck.w * 0.9, `${tag} ${fmt}: row 1 is Deck, Question (wide), Difficulty`);
    ok(flash.t > deck.b - 1 && near(flash.l, deck.l), `${tag} ${fmt}: Flash starts row 2 in column 1`);
    if (fmt === 'classic') {
      ok(near(len.t, flash.t) && near(len.l, q.l) && near(time.t, flash.t) && time.l > len.l + 20 && near(time.r, diff.r), `${tag} classic: Questions in column 2, time and No time limit across 3-4 on the same row`);
    } else if (fmt === 'survival') {
      ok(!len && near(time.t, flash.t) && near(time.l, q.l) && near(time.r, diff.r), `${tag} survival: the time field uses the spare space (columns 2-4)`);
    } else {
      ok(!len && !time, `${tag} lightning: absent controls are gone`);
    }
    const start = await box(page, '#startBtn');
    ok(start.b <= size.height && start.t >= 0, `${tag} ${fmt}: Start round is visible without scrolling (bottom ${Math.round(start.b)})`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag} ${fmt}: no sideways scroll`);
  }
  const art = await box(page, '.mode-ico');
  ok(size.height < 800 ? near(art.h, 76, 1) : near(art.h, 112, 1), `${tag}: art area is ${size.height < 800 ? 76 : 112}px tall (${art.h})`);
  // range: muted track, accent fill
  await page.$eval('input[name=fmt][value=classic]', el => el.click()); await page.waitForSelector('#pace');
  ok(await page.$eval('#pace', el => /px|%/.test(el.style.getPropertyValue('--pct')) && getComputedStyle(el).appearance === 'none'), `${tag}: the time slider has its own muted track and an accent fill`);
  await page.context().close();
}

// ---------- Stats period ----------
const page = await open('modern', { width: 1440, height: 900 });
const seed = await page.evaluate(async () => {
  const db = await import('./js/db.js'), calc = await import('./js/stats-calc.js');
  const cards = (await db.getAll('cards')).sort((a, b) => a.created - b.created);
  const decks = await db.getDecks();
  await db.addDeckWithCards({ id: 'pdeck', name: 'Period deck', color: '#46A758', created: Date.now() + 1 },
    [0, 1, 2].map(i => ({ id: 'pc' + i, deckId: 'pdeck', front: 'PF' + i, back: 'PB' + i, tags: [], created: i })));
  const logs = [];
  const at = (t, id, correct = true) => logs.push({ cardId: id, timestamp: t, source: 'review', mode: 'flip', correct, ms: 60000, rating: correct ? 3 : 1, state: 2, applied: true, reason: 'due' });
  const d = n => calc.daysAgoStart(n);
  // sample deck card: today, and just inside / outside each period start
  const sid = cards.find(c => c.deckId !== 'pdeck').id;
  at(d(0) + 60000, sid);
  at(d(6), sid); at(d(6) - 1, sid, false);
  at(d(29), sid); at(d(29) - 1, sid, false);
  at(d(89), sid); at(d(89) - 1, sid, false);
  // the second deck: one answer today, one 40 days ago
  at(d(0) + 120000, 'pc0', false); at(d(40) + 5000, 'pc1');
  await db.putMany('reviewLog', logs);
  return { sid };
});
await page.goto('http://localhost:8123/#/stats'); await page.waitForSelector('.pgrid .pc-ret');
const press = async n => { await page.click(`.period-btn[data-period="${n}"]`); await page.waitForFunction(n => document.querySelector(`.period-btn[data-period="${n}"]`)?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('.pgrid .pc-ret'), n); await page.waitForTimeout(150); };
const ret = () => page.textContent('.stats-metrics .ret-detail').then(t => t.replace(/\s+/g, ' ').trim());
const perDayTotal = () => page.textContent('section:has(#perDay) .mhead .muted').then(t => t.replace(/\s+/g, ' ').trim());
const sel = () => page.$$eval('.period-btn', bs => bs.map(b => `${b.dataset.period}:${b.getAttribute('aria-pressed')}`).join(' '));
ok(await sel() === '7:false 30:true 90:false', 'the switch has 7 / 30 / 90 days and defaults to 30');
ok(await page.isVisible('.stats-head #sDeckBtn') && await page.isVisible('.stats-head .stats-end #editBtn') && await page.getAttribute('.stats-period', 'aria-label') === 'Time period', 'deck picker by the title, switch and Edit on the right, with a group label');
const hb = await box(page, 'h1'), pb = await box(page, '#sDeckBtn'), sb = await box(page, '.stats-period'), eb = await box(page, '#editBtn');
ok(near(hb.t + hb.h / 2, pb.t + pb.h / 2, 20) && pb.l > hb.r && sb.l > pb.r && eb.l > sb.r && eb.r <= 1440, 'one row: title, deck picker, switch, Edit');
ok((await page.$$eval('.period-btn', bs => bs.every(b => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44))), 'period buttons are at least 44px');
// retention counts the Review answers inside each period (day start boundaries)
ok(/^3 of 5 remembered · 30 days/.test(await ret()), '30 days: the answer at the 30-day start counts, the one a millisecond earlier does not: ' + await ret());
await press(7);
ok(/^2 of 3 remembered · 7 days/.test(await ret()), '7 days: today and the first second of day 7 only: ' + await ret());
ok(await page.textContent('.rs-card .rs-periods') === '7 / 30 / 90 days' && await page.textContent('#rsTitle') === 'Retention vs target', '7 days: the fixed comparison is titled as covering 7 / 30 / 90 days, not "last 90 days"');
ok((await perDayTotal()).includes('in 7 days') && await page.locator('#perDay .col').count() === 7, '7 days: per-day chart has 7 bars and says 7 days: ' + await perDayTotal());
ok((await page.textContent('#btnTitle')).includes('7 days') && (await page.textContent('section:has(#hours) h2')).includes('7 days'), '7 days: answer buttons and time of day are relabelled');
await press(90);
ok(/^5 of 8 remembered · 90 days/.test(await ret()), '90 days: includes the 90-day start, not the second before: ' + await ret());
ok(await page.locator('#perDay .col').count() === 90 && (await perDayTotal()).includes('in 90 days'), '90 days: 90 bars');
const btnN = () => page.$$eval('.btn-row .btn-bar', bs => bs.map(b => b.getAttribute('aria-label')).join('|'));
ok(/Reviews: Again 3, Hard 0, Good 5/.test(await btnN()), '90 days: rating distribution counts all 8 reviews (5 good, 3 again): ' + await btnN());
await press(30);
ok(/^3 of 5 remembered · 30 days/.test(await ret()), 'back to 30 days gives the 30-day numbers again (never rescaled): ' + await ret());
ok(/Reviews: Again 2, Hard 0, Good 3/.test(await btnN()), '30 days: rating distribution matches: ' + await btnN());
// retention vs target keeps its own three labelled periods
await page.waitForSelector('#retSplit .rs-group');
ok(await page.locator('#retSplit .rs-group').count() === 3, 'Retention vs target keeps its own 7 / 30 / 90 comparison');
ok(await page.textContent('.rs-card .rs-periods') === '7 / 30 / 90 days' && await page.textContent('#rsTitle') === 'Retention vs target', 'the comparison title says it covers 7 / 30 / 90 days');
ok(await page.locator('.cal-card').count() === 1 && await page.locator('#forecast .col').count() === 28, 'calendar and four-week forecast stay independent of review period');
// keyboard: arrows move between the buttons, Enter/Space presses
await page.focus('.period-btn[data-period="30"]'); await page.keyboard.press('ArrowRight');
ok(await page.evaluate(() => document.activeElement?.dataset.period) === '90', 'arrow keys move between the period buttons');
await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('.period-btn[data-period="90"]')?.getAttribute('aria-pressed') === 'true');
await page.waitForTimeout(150);
ok(await page.evaluate(() => document.activeElement?.dataset.period) === '90', 'focus stays on the pressed period button after the redraw');
// deck + period
await page.click('#sDeckBtn'); await page.click('.pick-row[data-id="pdeck"]'); await page.waitForSelector('.ready-card');
await page.waitForTimeout(150);
ok(await sel() === '7:false 30:false 90:true', 'the period survives a deck change');
ok(/^1 of 2 remembered · 90 days/.test(await ret()), 'deck + 90 days counts both of the deck\'s answers: ' + await ret());
await press(30);
ok(/^0 of 1 remembered · 30 days/.test(await ret()), 'deck + 30 days leaves out the 40-day-old answer: ' + await ret());
await press(7);
// empty state: a deck with no answers in 7 days
await page.evaluate(async () => { const db = await import('./js/db.js'); const calc = await import('./js/stats-calc.js'); const rows = (await db.getAll('reviewLog')).filter(l => l.cardId === 'pc0'); for (const r of rows) await db.put('reviewLog', { ...r, timestamp: calc.daysAgoStart(20) }); });
await page.goto('http://localhost:8123/#/decks'); await page.waitForSelector('.deck'); await page.goto('http://localhost:8123/#/stats'); await page.waitForSelector('.pgrid .pc-ret');
ok(await page.getAttribute('.period-btn[data-period="7"]', 'aria-pressed') === 'true', 'the period is kept while the app is open');
ok((await ret()) === 'Nothing due in the last 7 days yet.', 'empty state names the period: ' + await ret());
ok(await page.locator('#perDay .cap').count() === 0 && (await perDayTotal()).startsWith('0 answers in 7 days'), 'empty state: no peak label, "0 answers in 7 days"');
// Edit changes layout only
await page.click('#editBtn'); await page.waitForSelector('#edBar');
ok(await page.getAttribute('.period-btn[data-period="7"]', 'aria-pressed') === 'true', 'Edit keeps the period');
await page.context().close();

// ---------- Original unchanged ----------
const orig = await open('original', { width: 1440, height: 900 });
await orig.evaluate(async () => {
  const db = await import('./js/db.js'), calc = await import('./js/stats-calc.js');
  const sid = (await db.getAll('cards'))[0].id;
  const logs = [0, 29, 30, 60].map(n => ({ cardId: sid, timestamp: calc.daysAgoStart(n) + 1000, source: 'review', mode: 'flip', correct: true, ms: 1000, rating: 3, state: 2, applied: true, reason: 'due' }));
  await db.putMany('reviewLog', logs);
});
await orig.goto('http://localhost:8123/#/stats'); await orig.waitForSelector('.pgrid .pc-ret');
ok(await orig.locator('.stats-period, .period-btn, .stats-head').count() === 0, 'Original: no period switch and no new header');
ok(/2 of 2 remembered · 30 days/.test(await orig.textContent('.pc-ret p')), 'Original: still 30 days (reviews 29 days ago counted, 30 days ago not)');
ok(await orig.locator('#perDay .col').count() === 30, 'Original: 30 bars');
await orig.goto('http://localhost:8123/#/play'); await orig.waitForSelector('#startBtn');
ok(!(await orig.getAttribute('#pace', 'style')), 'Original: the slider has no new inline style');
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
