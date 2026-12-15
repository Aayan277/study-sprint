// Visual baseline: screenshots every key screen of one or more app styles, so a restyle (V10) can be compared with what was there.
// Copies the approach of tests/browser/e2e-clinical.mjs (seed data in the page, then visit each screen) without changing it.
//
//   node docs/design/v10/tools/baseline.mjs                       Original at 1440x900, 1280x720, 390x844 in light and dark,
//                                                                 plus Clinical at 1440x900 dark, into docs/design/v10/before/
//   node docs/design/v10/tools/baseline.mjs --runs v10@1440x900,1280x720,390x844@light,dark --out docs/design/v10/after
//   SCENES=today,review-answer node docs/design/v10/tools/baseline.mjs     only some screens
//
// --runs is a ;-separated list of style@sizes@modes. --skin picks the accent (default violet). --root serves another copy of the app.
// Files are <out>/<style>-<screen>-<size>-<mode>.png; <out>/README.md is rewritten from what is in the folder.
// A style the app does not know falls back to Original: the script checks <html data-ui> and prints FAIL instead of shooting the wrong look.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, REPO } from './serve.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const ROOT = path.resolve(arg('root', REPO));
const OUT = path.resolve(arg('out', path.join(HERE, '../before')));
const SKIN = arg('skin', 'violet');
const RUNS = arg('runs', 'original@1440x900,1280x720,390x844@light,dark;clinical@1440x900@dark').split(';').flatMap(r => {
  const [style, sizes, modes] = r.split('@');
  return sizes.split(',').flatMap(size => modes.split(',').map(mode => ({ style, size, mode })));
});
const wantScene = process.env.SCENES ? new Set(process.env.SCENES.split(',')) : null;
fs.mkdirSync(OUT, { recursive: true });

const { chromium, realChromium, close } = await serve(ROOT);          // pw.mjs maps localhost:8123 to this copy
const APP = 'http://localhost:8123/';

let shots = 0, fails = 0;
const fail = msg => { console.log('FAIL ' + msg); fails++; };
const errors = [];
const watch = (p, tag) => {
  p.on('pageerror', e => errors.push(`${tag} pageerror ${e.message}`));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|supabase|Failed to load resource|net::ERR/i.test(m.text())) errors.push(`${tag} console ${m.text()}`); });
};
// No sync server is contacted: every request to Supabase is refused (the app treats that as offline).
const offline = ctx => ctx.route(/supabase\.co/, r => r.abort());

// ---------------------------------------------------------------- the data (fictional, from e2e-clinical.mjs)
const PHARM = [['Mechanism of action of metformin', 'Decreases hepatic gluconeogenesis; increases peripheral insulin sensitivity (AMPK activation)'], ['First-line treatment for anaphylaxis', 'IM adrenaline 0.5 mg (1:1000) into the anterolateral thigh; repeat after 5 min if needed'], ['Antidote for warfarin overdose', 'Vitamin K (phytomenadione); prothrombin complex concentrate if major bleeding']];
const ANAT = [['Brachial plexus roots', 'C5 to T1 ventral rami'], ['Nerve damaged in wrist drop', 'Radial nerve'], ['Contents of the carpal tunnel', 'Median nerve and nine flexor tendons (FDS x4, FDP x4, FPL)'], ['Rotator cuff muscles', 'Supraspinatus, infraspinatus, teres minor, subscapularis']];
const PATHO = [['Virchow\'s triad', 'Stasis, endothelial injury, hypercoagulability'], ['Reed-Sternberg cells', 'Hodgkin lymphoma'], ['Caseating granulomas', 'Tuberculosis'], ['Most common site of colorectal cancer', 'Rectum and sigmoid colon']];
const MICRO = [['Gram-positive cocci in clusters', 'Staphylococcus'], ['Causative organism of syphilis', 'Treponema pallidum'], ['Rice-water stools', 'Vibrio cholerae'], ['Owl\'s eye inclusions', 'Cytomegalovirus']];
// A long multiple-choice card (from e2e-flip-long.mjs)
const LONG_Q = 'A 6-month-old infant is seen for a routine visit. The parents report that the child has begun to roll over and to reach for objects, and they ask which of the following best explains why the infant cannot yet walk independently?\n\nA. The cerebellum has not formed\nB. Muscle fibres are not yet present\nC. Peripheral nerves lack myelin entirely\nD. Vestibular input is absent in infancy\nE. Cortical motor pathways are still maturing';
const LONG_A = 'E. Cortical motor pathways are still maturing\n\nCorticospinal myelination and cortical motor pathways mature over the first year, so independent walking waits for them. The cerebellum, muscle fibres and peripheral nerves are all present at birth; what is missing is the speed and coordination that myelinated descending tracts give.';

async function seed(page, theme) {
  await page.evaluate(async ({ PHARM, ANAT, PATHO, MICRO, LONG_Q, LONG_A, theme }) => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    for (const d of await db.getDecks()) await db.deleteDeck(d.id);
    const DAY = 86400000, now = Date.now();
    const iso = d => { const x = new Date(now + d * DAY); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const grow = (rows, n) => Array.from({ length: n }, (_, i) => rows[i % rows.length].map((s, k) => k === 0 && i >= rows.length ? `${s} (${Math.floor(i / rows.length) + 1})` : s));
    const mk = (deckId, rows) => rows.map(([f, b], i) => ({ id: deckId + i, deckId, front: f, back: b, tags: i % 3 ? [] : ['block-b'], created: i }));
    const decks = [
      [{ id: 'pharm', name: 'Pharmacology', course: 'MED 2 · Block B', color: '#3E63DD', created: now + 1, examDate: iso(9) }, mk('pharm', grow(PHARM, 64))],
      [{ id: 'anat', name: 'Upper & Lower Limb', course: 'Anatomy', color: '#46A758', created: now + 2 }, mk('anat', grow(ANAT, 48))],
      [{ id: 'path', name: 'General Pathology', course: 'MED 2 · Block B', color: '#E5484D', created: now + 3, examDate: iso(23) }, mk('path', grow(PATHO, 40))],
      [{ id: 'micro', name: 'Microbiology', course: 'MED 2', color: '#8E4EC6', created: now + 4 }, mk('micro', grow(MICRO, 36))]
    ];
    for (const [d, c] of decks) await db.addDeckWithCards(d, c);
    const cs = await db.getAll('cards');
    const states = cs.filter((_, i) => i % 5 !== 4).map((c, i) => ({ cardId: c.id, due: now + ((i % 9) - 3) * DAY, stability: [1, 4, 12, 30, 60, 90][i % 6], difficulty: 3 + (i % 6), elapsedDays: 1, scheduledDays: 3, learningSteps: 0, reps: 3 + i % 4, lapses: i % 3, state: i % 11 === 0 ? 1 : 2, lastReview: now - DAY }));
    await db.putMany('cardStates', states);
    const logs = [];
    for (let d = 1; d < 60; d++) {
      if (d >= 3 && d % 5 === 0) continue;
      const n = 8 + ((d * 7) % 31);
      for (let i = 0; i < n; i++) {
        const c = cs[(d * 3 + i) % cs.length];
        logs.push({ cardId: c.id, timestamp: now - d * DAY - i * 70000 - 3600000 * (d % 9) - 3600000, source: i % 4 === 0 ? 'play' : 'review', mode: 'flip', correct: (d + i) % 6 !== 0, ms: 3000 + (i % 5) * 1500, rating: [3, 3, 1, 2, 4, 3, 3][i % 7], state: 2, applied: true, reason: 'due' });
      }
    }
    await db.putMany('reviewLog', logs);
    // two small decks reached by address: a long card, and a one-card deck to reach the finish screen
    await db.addDeckWithCards({ id: 'long', name: 'Neurodevelopment', course: 'Paediatrics', color: '#F76B15', created: now + 5 }, [{ id: 'long1', deckId: 'long', front: LONG_Q, back: LONG_A, tags: [], created: 1 }]);
    await db.addDeckWithCards({ id: 'fin', name: 'Quick check', course: 'Paediatrics', color: '#12A594', created: now + 6 }, [{ id: 'fin1', deckId: 'fin', front: 'Normal resting heart rate in a newborn', back: '120 to 160 beats per minute', tags: [], created: 1 }]);
  }, { PHARM, ANAT, PATHO, MICRO, LONG_Q, LONG_A, theme });
}

// ---------------------------------------------------------------- the screens
const flip = async p => { await p.keyboard.press('Space'); await p.waitForSelector('.rate'); };
const toSection = id => async p => { await p.goto(APP + '#/settings'); await p.waitForSelector('#skins'); await p.evaluate(i => document.getElementById(i).scrollIntoView({ block: 'start' }), id); await p.waitForTimeout(200); };
const SCENES = [
  { n: 'today', run: async p => { await p.goto(APP + '#/today'); await p.waitForSelector('.tdeck'); } },
  { n: 'decks', run: async p => { await p.goto(APP + '#/decks'); await p.waitForSelector('.deck'); } },
  { n: 'deck', run: async p => { await p.goto(APP + '#/deck/pharm'); await p.waitForSelector('.crow'); await p.waitForTimeout(300); } },
  { n: 'card-editor', run: async p => { await p.goto(APP + '#/deck/pharm'); await p.waitForSelector('.crow'); await p.locator('.crow').first().click(); await p.waitForSelector('#ceFront'); await p.waitForTimeout(250); }, after: p => p.keyboard.press('Escape') },
  { n: 'import', run: async p => { await p.goto(APP + '#/import'); await p.waitForSelector('#pasteBox'); await p.fill('#pasteBox', 'Question one\tAnswer one\nQuestion two\tAnswer two'); await p.waitForTimeout(400); } },
  { n: 'review-question', run: async p => { await p.goto(APP + '#/today'); await p.waitForSelector('#startBtn'); await p.click('#startBtn'); await p.waitForSelector('#flash'); await p.waitForTimeout(250); }, after: p => p.goto(APP + '#/today') },
  { n: 'review-answer', run: async p => { await p.goto(APP + '#/today'); await p.waitForSelector('#startBtn'); await p.click('#startBtn'); await p.waitForSelector('#flash'); await flip(p); await p.waitForTimeout(250); }, after: p => p.goto(APP + '#/today') },
  { n: 'long-question', run: async p => { await p.goto(APP + '#/review/long'); await p.waitForSelector('#flash'); await p.waitForTimeout(250); }, after: p => p.goto(APP + '#/today') },
  { n: 'long-answer', run: async p => { await p.goto(APP + '#/review/long'); await p.waitForSelector('#flash'); await flip(p); await p.waitForTimeout(250); }, after: p => p.goto(APP + '#/today') },
  { n: 'finish', run: async p => { await p.goto(APP + '#/review/fin'); await p.waitForSelector('#flash'); await flip(p); await p.click('.rate.r4'); await p.waitForSelector('.finish-next'); await p.waitForTimeout(400); }, after: p => p.goto(APP + '#/today') },
  { n: 'play', run: async p => { await p.goto(APP + '#/play'); await p.waitForSelector('#startBtn'); } },
  { n: 'play-round', run: async p => { await p.goto(APP + '#/play'); await p.waitForSelector('#startBtn'); await p.click('#startBtn'); await p.waitForSelector('#pCard'); await p.waitForTimeout(250); }, after: p => p.goto(APP + '#/today') },
  { n: 'stats', run: async p => { await p.goto(APP + '#/stats'); await p.waitForSelector('main h1'); await p.waitForTimeout(800); } },
  { n: 'settings', run: async p => { await p.goto(APP + '#/settings'); await p.waitForSelector('#skins'); } },
  { n: 'settings-study', run: toSection('studyTitle') },
  { n: 'settings-advanced', run: async p => { await toSection('advanced')(p); await p.evaluate(() => { document.getElementById('advanced').open = true; document.getElementById('advanced').scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(150); } },
  { n: 'settings-data', run: toSection('dataTitle') },
  { n: 'signin', run: async p => { await p.goto(APP + '#/settings/sync'); await p.waitForSelector('#syncEmail'); await p.waitForTimeout(300); } },
];

// The empty account and the first-run welcome need their own fresh windows.
async function emptyAndWelcome(browser, style, size, mode, viewport) {
  const theme = { ui: style, skin: SKIN, mode, oled: false };
  if (!wantScene || wantScene.has('empty-today') || wantScene.has('empty-decks')) {
    const ctx = await browser.newContext(viewport); await offline(ctx);
    await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); localStorage.setItem('study-sprint-rail', '0'); } catch { /* fine */ } }, theme);
    const p = await ctx.newPage(); watch(p, `${style} empty ${size} ${mode}`);
    await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
    await p.evaluate(async t => { const db = await import('./js/db.js'); await db.setSetting('theme', t); for (const d of await db.getDecks()) await db.deleteDeck(d.id); }, theme);
    await p.reload(); await p.waitForSelector('main .view');
    for (const [n, route] of [['empty-today', 'today'], ['empty-decks', 'decks']]) {
      if (wantScene && !wantScene.has(n)) continue;
      await p.goto(APP + '#/' + route); await p.waitForTimeout(500);
      await shoot(p, style, n, size, mode);
    }
    await ctx.close();
  }
  if (!wantScene || wantScene.has('welcome')) {
    const rb = await realChromium.launch();
    const ctx = await rb.newContext({ ...viewport, reducedMotion: 'reduce' }); await offline(ctx);
    await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, theme);
    const p = await ctx.newPage(); watch(p, `${style} welcome ${size} ${mode}`);
    await p.goto(APP); await p.waitForSelector('#wlNext');
    await p.evaluate(async t => { const db = await import('./js/db.js'); await db.setSetting('theme', t); }, theme);
    await p.reload(); await p.waitForSelector('#wlNext'); await p.waitForTimeout(250);
    await shoot(p, style, 'welcome', size, mode);
    await rb.close();
  }
}

async function shoot(p, style, scene, size, mode) {
  const ui = await p.evaluate(() => document.documentElement.dataset.ui);
  if (ui !== style) { fail(`${style}-${scene}-${size}-${mode}: the page is drawn in "${ui}", not "${style}" (not saved)`); return; }
  await p.mouse.move(1, 1);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(150);
  await p.screenshot({ path: path.join(OUT, `${style}-${scene}-${size}-${mode}.png`) });
  shots++;
}

// ---------------------------------------------------------------- run
const browser = await chromium.launch();
for (const { style, size, mode } of RUNS) {
  const [w, h] = size.split('x').map(Number), phone = w < 800;
  const viewport = { viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' };
  const theme = { ui: style, skin: SKIN, mode, oled: false };
  const ctx = await browser.newContext(viewport); await offline(ctx);
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); localStorage.setItem('study-sprint-rail', '0'); } catch { /* fine */ } }, theme);
  const page = await ctx.newPage(); watch(page, `${style} ${size} ${mode}`);
  await page.goto(APP); await page.waitForSelector('.today-hero');
  await seed(page, theme); await page.reload(); await page.waitForSelector('.tdeck', { state: 'attached' });
  for (const sc of SCENES) {
    if (wantScene && !wantScene.has(sc.n)) continue;
    try { await sc.run(page); } catch (e) { fail(`${style}-${sc.n}-${size}-${mode}: could not be set up (${e.message.split('\n')[0]})`); await page.goto(APP + '#/today').catch(() => {}); continue; }
    await shoot(page, style, sc.n, size, mode);
    if (sc.after) await sc.after(page);
    await page.waitForTimeout(100);
  }
  await ctx.close();
  await emptyAndWelcome(browser, style, size, mode, viewport);
  console.log(`done ${style} ${size} ${mode}`);
}
await browser.close();
close();

// ---------------------------------------------------------------- README index, rebuilt from the folder
const files = fs.readdirSync(OUT).filter(f => f.endsWith('.png')).sort();
const rows = new Map();
for (const f of files) {
  const m = f.match(/^([a-z0-9]+)-(.+)-(\d+x\d+)-(light|dark)\.png$/); if (!m) continue;
  const [, style, scene] = m;
  const key = scene; if (!rows.has(key)) rows.set(key, []);
  rows.get(key).push(`[${style} ${m[3]} ${m[4]}](${f})`);
}
const order = [...SCENES.map(s => s.n), 'empty-today', 'empty-decks', 'welcome'];
const md = [`# Screenshots (${files.length})`, '',
  `Made by \`node docs/design/v10/tools/baseline.mjs${process.argv.slice(2).length ? ' ' + process.argv.slice(2).join(' ') : ''}\`. Skin: ${SKIN}. Names are \`<style>-<screen>-<size>-<mode>.png\`.`,
  'Phone (390x844) shots are at 2x pixel density; desktop shots at 1x. Data is the fictional seed in the script.', '',
  '| Screen | Files |', '| --- | --- |',
  ...[...rows.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map(k => `| ${k} | ${rows.get(k).join(' · ')} |`), ''];
fs.writeFileSync(path.join(OUT, 'README.md'), md.join('\n'));
console.log(`${shots} screenshots this run, ${files.length} in ${OUT}; ${fails} failed`);
if (errors.length) console.log('page errors: ' + [...new Set(errors)].slice(0, 8).join(' | '));
process.exit(fails ? 1 : 0);
