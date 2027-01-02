// Optimize parameters with FSRS-7 (beta) on: the run fits FSRS-7's own 34 weights, saves them as `fsrsParams7`, Review uses them, Reset
// goes back, and the FSRS-6 tuning is never touched. The sheet itself (Cancel, no Worker) is the same code for both
// schedulers and is covered by e2e-optimize.mjs. Run with: node tests/browser/run.mjs optimize7
import { chromium } from './pw.mjs';
const SP = process.argv[2];
const URL = 'http://localhost:8123/';
const browser = await chromium.launch();
const errors = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };

const SIX = { w: [0.2, 1.2, 2.2, 8.2, 6.4, 0.8, 3.0, 0.001, 1.8, 0.16, 0.8, 1.5, 0.06, 0.26, 1.6, 0.6, 1.9, 0.5, 0.09, 0.07, 0.2], at: 1, reviews: 500, cards: 100, version: 'fsrs-6' };
const setting = (p, key) => p.evaluate(async k => (await (await import('./js/db.js')).getSettings())[k], key);

// 500 cards answered by someone who forgets much faster than FSRS-7's standard weights say, made by the model itself from a fixed seed.
const seed = p => p.evaluate(async six => {
  const db = await import('./js/db.js');
  const { W7_DEFAULT, clipWeights7, initState7, nextState7, forgettingCurve7 } = await import('./js/fsrs7-model.js');
  const { mulberry32 } = await import('./js/fsrs-fit.js');
  const W = clipWeights7(W7_DEFAULT.map((x, i) => (i < 4 ? x * 0.15 : i === 7 ? x - 0.8 : i === 5 ? x * 1.2 : x)));
  const DAY = 86400000, rng = mulberry32(21), now = Date.now(), cards = [], reviewLog = [];
  for (let c = 0; c < 500; c++) {
    const cardId = `T-${c}`;
    cards.push({ id: cardId, deckId: 'T', front: 'Q ' + cardId, back: 'A', tags: [], created: 1 });
    let t = now - (400 - rng() * 150) * DAY, st = null, g = rng() < 0.3 ? 1 : 3;
    for (let i = 0; i < 9 && t < now - DAY; i++) {
      reviewLog.push({ cardId, timestamp: Math.round(t), source: 'review', mode: 'flip', correct: g > 1, ms: 3000, rating: g, state: i ? 2 : 0 });
      st = i ? nextState7(W, st, st.gap, g) : initState7(W, g);
      const gap = g === 1 && rng() < 0.6 ? 0.01 : Math.max(0.7, st.stability * Math.exp((rng() - 0.5) * 1.6));
      g = rng() < forgettingCurve7(W, st, gap) ? 3 : 1;
      st.gap = gap; t += gap * DAY;
    }
  }
  // one card to look at in Review, with a history, due now
  cards.push({ id: 'pv', deckId: 'PV', front: 'Preview card', back: 'x', tags: [], created: 1 });
  const times = [60, 50, 20].map(d => now - d * DAY);
  times.forEach((timestamp, i) => reviewLog.push({ cardId: 'pv', timestamp, source: 'review', mode: 'flip', correct: true, ms: 3000, rating: 3, state: i ? 2 : 0 }));
  await db.addImport({ decks: [{ id: 'T', name: 'T', color: '#5B48E8', created: 1 }, { id: 'PV', name: 'Preview', color: '#5B48E8', created: 1 }], cards, reviewLog,
    cardStates: [{ cardId: 'pv', due: now - 3600000, stability: 20, difficulty: 5, reps: 3, lapses: 0, state: 2, lastReview: times[2], elapsedDays: 20, scheduledDays: 20, learningSteps: 0 }] });
  await db.setSetting('fuzz', false);
  await db.setSetting('fsrsParams', six);
  await db.setSetting('fsrsVersion', 7);
}, SIX);
const settingsPage = async p => {
  await p.goto(URL + '#/decks'); await p.waitForSelector('.deck');                // (leave first, so Settings is drawn fresh)
  await p.goto(URL + '#/settings'); await p.waitForSelector('#advanced');
  await p.evaluate(() => { document.getElementById('advanced').open = true; });
  await p.waitForSelector('#optOpen');
};
const buttons = async p => {
  await p.goto(URL + '#/decks'); await p.waitForSelector('.deck');
  await p.goto(URL + '#/review/PV'); await p.waitForSelector('#showBtn, .rate[data-rate="3"]');
  if (await p.locator('#showBtn').count()) await p.click('#showBtn');
  await p.waitForSelector('.rate[data-rate="3"]');
  return (await p.$$eval('.rate .mono', l => l.map(e => e.textContent.trim()))).join(' / ');
};
const fits = async (p, tag) => {
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no sideways scroll`);
  ok(await p.evaluate(() => { const s = document.getElementById('sheet'); return !s.open || s.scrollWidth <= s.clientWidth + 1; }), `${tag}: the sheet fits`);
};

for (const [w, h, scheme, ui] of [[390, 800, 'light', 'modern'], [390, 800, 'dark', 'original'], [1280, 900, 'dark', 'modern'], [1280, 900, 'light', 'original']]) {
  const tag = `${w} ${ui} ${scheme}`, shot = name => p.screenshot({ path: `${SP}/opt7-${w}-${ui}-${scheme}-${name}.png` });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, serviceWorkers: 'block', isMobile: w < 500, hasTouch: w < 500 });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
  await p.goto(URL + '#/decks'); await p.waitForSelector('.deck');
  await p.evaluate(async v => (await import('./js/db.js')).setSetting('theme', { ui: v, skin: 'violet', mode: 'auto', oled: false }), ui);
  await seed(p);
  await p.reload(); await p.waitForSelector('.deck');
  ok((await p.evaluate(() => document.documentElement.dataset.ui || 'original')) === ui, `${tag}: the style is on`);
  const standard = await buttons(p);
  await settingsPage(p);
  ok((await p.textContent('#optStatus')) === '' && !(await p.isDisabled('#optOpen')), `${tag}: Optimize… is on, and the FSRS-6 tuning is not shown as in use`);

  // ---------- optimize ----------
  await p.click('#optOpen'); await p.waitForSelector('#sheet[open] #optGo');
  await p.click('#optGo'); await p.waitForSelector('#optDone', { timeout: 150000 });
  ok((await p.textContent('#optDone')).includes("Done. Your new settings predict your answers better, so they're now in use."), `${tag}: the run ends with better settings: ` + (await p.textContent('#optDone')).replace(/\s+/g, ' ').slice(0, 260));
  const mine = await setting(p, 'fsrsParams7');
  ok(mine?.w?.length === 34 && mine.version === 'fsrs-7' && mine.logLoss.after < mine.logLoss.before, `${tag}: 34 numbers are saved for FSRS-7, with a smaller error (${mine?.logLoss?.before?.toFixed(3)} → ${mine?.logLoss?.after?.toFixed(3)})`);
  ok(JSON.stringify(await setting(p, 'fsrsParams')) === JSON.stringify(SIX), `${tag}: the FSRS-6 tuning is untouched`);
  await p.click('.opt-fold summary');
  ok((await p.textContent('#optW')).split(',').length === 34, `${tag}: Details lists the 34 numbers`);
  await fits(p, `${tag} done`); await shot('done');
  await p.click('#optClose');
  await p.waitForFunction(() => /^Using your own settings, from [\d,]+ reviews/.test(document.getElementById('optStatus')?.textContent || ''));
  ok(true, `${tag}: Settings says so: ` + await p.textContent('#optStatus'));
  await p.locator('#optRow').scrollIntoViewIfNeeded(); await fits(p, `${tag} row`); await shot('row');
  const tuned = await buttons(p);
  ok(tuned !== standard, `${tag}: the Review buttons follow the new weights (${standard} → ${tuned})`);

  // ---------- things that change during a run (once is enough: the code is the same in every style) ----------
  if (w === 390 && ui === 'modern') {
    // `act` runs on the page as soon as the fit has started; the result's text comes back.
    const during = async (act, arg) => {
      await settingsPage(p);
      await p.click('#optOpen'); await p.waitForSelector('#sheet[open] [data-opt]');
      if (await p.locator('#optAgain').count()) await p.click('#optAgain');
      await p.evaluate(({ act, arg }) => {
        new MutationObserver((_, o) => {
          if (!/^Finding your settings/.test(document.getElementById('optLive')?.textContent || '')) return;
          o.disconnect();
          import('./js/db.js').then(db => db.setSetting(act, arg));
        }).observe(document.getElementById('sheet'), { subtree: true, childList: true, characterData: true });
      }, { act, arg });
      await p.click('#optGo'); await p.waitForSelector('#optDone', { timeout: 150000 });
      const text = await p.textContent('#optDone');
      await p.click('#optClose');
      return text;
    };
    const put = (key, value) => p.evaluate(async ([k, v]) => (await import('./js/db.js')).setSetting(k, v), [key, value]);
    const none = { w: null, at: 2, version: 'fsrs-7' };
    await put('fsrsParams7', none);
    ok((await during('fsrsParams7', { ...mine, at: Date.now() + 1 })).includes('Your other device already updated your parameters'), `${tag}: equally good FSRS-7 weights that sync in during the run are kept`);
    ok(JSON.stringify((await setting(p, 'fsrsParams7')).w) === JSON.stringify(mine.w), `${tag}: unchanged`);
    await put('fsrsParams7', none);
    ok((await during('fsrsParams7', { w: null, at: Date.now() + 60000, version: 'fsrs-7' })).includes('You reset your parameters while this was running'), `${tag}: a reset during the run stands`);
    ok((await setting(p, 'fsrsParams7')).w === null, `${tag}: no weights were saved`);
    ok((await during('fsrsVersion', 6)).includes('You changed the scheduler while this was running, so nothing changed.'), `${tag}: switching to FSRS-6 during the run stops it from claiming new settings`);
    ok((await setting(p, 'fsrsParams7')).w === null && JSON.stringify(await setting(p, 'fsrsParams')) === JSON.stringify(SIX), `${tag}: nothing was saved for either`);
    await put('fsrsVersion', 7); await put('fsrsParams7', mine);
  }

  // ---------- Reset to default, and the other scheduler ----------
  await settingsPage(p);
  await p.click('#optReset'); await p.click('#optYes');
  await p.waitForFunction(() => document.getElementById('optStatus')?.textContent === '');
  const reset = await setting(p, 'fsrsParams7');
  ok(reset.w === null && reset.version === 'fsrs-7' && JSON.stringify(await setting(p, 'fsrsParams')) === JSON.stringify(SIX), `${tag}: Reset clears only the FSRS-7 tuning`);
  ok((await buttons(p)) === standard, `${tag}: and the Review buttons are back (${standard})`);
  await settingsPage(p);
  await p.click('#fsrsChips label:has(input[value="6"])');
  await p.waitForFunction(() => /^Using your own settings, from 500 reviews/.test(document.getElementById('optStatus')?.textContent || ''));
  ok(true, `${tag}: back on FSRS-6, its own tuning is in use again`);
  await ctx.close();
}

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
