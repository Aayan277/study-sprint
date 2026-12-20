// Modern (Beta), PR 4: Import is only drawn differently. Every fixture in tests/browser/files (Anki, Excel, text, PDF, slides) and the error
// paths (a scanned PDF, a file that is not a PDF, a broken Anki file) give the same preview, counts and messages in Modern as in Original,
// and saving adds the same cards. Duplicate and incomplete rows are flagged the same way.
// Run with: node tests/browser/run.mjs modern-import
import fs from 'node:fs';
import { chromium } from './pw.mjs';
const SP = process.argv[2] || '/tmp';
const APP = 'http://localhost:8123/';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const FILES = ['anki-new.apkg', 'anki-legacy.apkg', 'anki-reversed-new.apkg', 'anki-typein-new.apkg', 'anki-sound-new.apkg', 'chem.xlsx', 'quizlet.txt', 'doc-text.pdf', 'doc-slides.pptx', 'doc-scanned.pdf', 'broken.apkg'];
const JUNK = { name: 'junk.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a pdf') };
const PASTE = 'Diffusion\tMovement down a gradient\nOsmosis\tWater through a membrane\nDiffusion\tDuplicate\nLonely front\t';

async function open(ui) {
  const theme = { ui, skin: 'violet', mode: 'dark', oled: false };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript(t => { try { localStorage.setItem('study-sprint-theme', JSON.stringify(t)); } catch { /* fine */ } }, theme);
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${ui} pageerror ${e.stack}`));
  p.on('console', m => { if (m.type() === 'error' && !/katex|jsdelivr|Failed to load resource|net::ERR|InvalidPDFException/i.test(m.text())) errors.push(`${ui} console ${m.text()}`); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('main');
  await p.evaluate(async theme => {
    const db = await import('./js/db.js');
    await db.setSetting('theme', theme);
    await db.addDeckWithCards({ id: 'bio', name: 'Biology', color: '#3E63DD', created: 100 }, [{ id: 'b0', deckId: 'bio', front: 'Osmosis', back: 'old', tags: [], created: 1 }]);
  }, theme);
  await p.reload(); await p.waitForSelector('main');
  ok(await p.evaluate(() => document.documentElement.dataset.ui) === ui, `${ui}: the page is drawn in ${ui}`);
  return p;
}
// What the screen says: the counts, the messages, and every row of the preview.
const signature = p => p.evaluate(() => {
  const vis = sel => { const e = document.querySelector(sel); return e && !e.hidden && e.offsetParent !== null ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  return JSON.stringify({
    found: vis('#found'), err: vis('#loadErr'), status: vis('#docStatus'), info: vis('#docInfo'), anki: vis('#ankiSumText'), save: vis('#saveBtn'), note: vis('#sugNote'),
    rows: [...document.querySelectorAll('#plist .prow')].slice(0, 60).map(r => [...r.querySelectorAll('textarea')].map(t => t.value).join(' | ') + ' ~' + [...r.querySelectorAll('.badge, .note')].map(b => b.textContent.trim()).join('/') + (r.className.match(/dup|incomplete/g) || []).join('')),
    count: document.querySelectorAll('#plist .prow').length
  });
});
const settled = async p => {
  let last = '', same = 0;
  for (let i = 0; i < 40 && same < 3; i++) { await p.waitForTimeout(350); const s = await signature(p); same = s === last ? same + 1 : 0; last = s; }
  return last;
};
async function read(p, file) {
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck'); await p.goto(APP + '#/import/bio'); await p.waitForSelector('#tab-file');
  await p.click('#tab-file');
  await p.setInputFiles('#fileIn', file === 'junk' ? JUNK : `${SP}/files/${file}`);
  return settled(p);
}

const results = {};
for (const ui of ['original', 'modern']) {
  const p = await open(ui);
  results[ui] = {};
  for (const f of [...FILES, 'junk']) results[ui][f] = await read(p, f);
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck'); await p.goto(APP + '#/import/bio'); await p.waitForSelector('#pasteBox', { state: 'visible' }); await p.fill('#pasteBox', PASTE);
  results[ui].paste = await settled(p);
  const before = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).length);
  await p.click('#saveBtn'); await p.waitForTimeout(1200);
  results[ui].saved = (await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).map(c => c.front + '|' + c.back).sort())).length - before;
  await p.context().close();
}
for (const f of [...FILES, 'junk', 'paste']) {
  const a = JSON.parse(results.original[f]), b = JSON.parse(results.modern[f]);
  ok(results.original[f] === results.modern[f], `${f}: the same preview and messages in both styles (${a.count} rows${a.err ? ', error "' + a.err.slice(0, 40) + '"' : ''}${a.status ? ', status "' + a.status.slice(0, 40) + '"' : ''})`);
  if (results.original[f] !== results.modern[f]) console.log('  original:', results.original[f].slice(0, 400), '\n  modern:  ', results.modern[f].slice(0, 400), b.count);
}
ok(results.original.saved > 0 && results.original.saved === results.modern.saved, `saving a pasted list adds the same number of cards in both styles (${results.original.saved})`);
ok(FILES.filter(f => JSON.parse(results.modern[f]).count > 0 || JSON.parse(results.modern[f]).err || JSON.parse(results.modern[f]).status).length === FILES.length, 'every fixture gave either a preview or a message (nothing silent)');
// The empty right column (1440 wide): "Preview" and "No cards yet" until something parses, then the real preview takes the same place; Clear brings it back.
// Paste, File and Google Sheets, an existing and a new deck, and the keyboard. (Only markup and CSS are new: parsing and saving are untouched.)
{
  const pe = await open('modern');
  const empty = () => pe.evaluate(() => { const e = document.querySelector('.pv-empty'), v = document.getElementById('preview'), vis = x => !!x && x.offsetParent !== null; return { empty: vis(e), text: e?.textContent.replace(/\s+/g, ' ').trim(), prev: vis(v), bar: vis(document.getElementById('savebar')), x: (e && vis(e) ? e : v).getBoundingClientRect().x, y: (e && vis(e) ? e : v).getBoundingClientRect().y }; });
  const h = () => pe.evaluate(() => ['deckSel', 'newName'].map(i => document.getElementById(i)).filter(e => e.offsetParent).map(e => e.getBoundingClientRect().height));
  const ctl = async (deck) => { await pe.goto(APP + '#/decks'); await pe.waitForSelector('.deck'); await pe.goto(APP + '#/import' + (deck ? '/bio' : '')); await pe.waitForSelector('#pasteBox'); await pe.waitForTimeout(200); };
  await pe.route(/docs\.google\.com\/spreadsheets/, r => r.fulfill({ status: 200, contentType: 'text/csv', body: 'Mitosis,Cell division\nMeiosis,Four gametes' }));
  for (const [label, deck] of [['existing deck', true], ['new deck', false]]) {
    await ctl(deck);
    let e = await empty();
    ok(e.empty && !e.prev && !e.bar && /^Preview\s*No cards yet$/.test(e.text), `${label}: blank shows the Preview heading and "No cards yet" (${e.text})`);
    const hs = await h(); ok(hs.every(x => Math.abs(x - hs[0]) < 0.5) && Math.round(hs[0]) === 48, `${label}: the deck selector and name field are the same height (${hs.map(Math.round)})`);
    const ey = e.y, ex = e.x;
    // Paste, then Clear with the keyboard
    await pe.fill('#pasteBox', PASTE); await pe.waitForSelector('#preview:not([hidden])'); await pe.waitForTimeout(300);
    e = await empty(); ok(!e.empty && e.prev && e.bar && Math.abs(e.x - ex) < 1 && Math.abs(e.y - ey) < 1, `${label}: Paste fills the preview in the same place`);
    ok(await pe.evaluate(() => document.getElementById('found').getAttribute('aria-live') === 'polite' && document.getElementById('saveBtn').offsetParent !== null), `${label}: the live region and the Add button are there`);
    await pe.focus('#pasteBox'); for (let i = 0; i < 6 && await pe.evaluate(() => document.activeElement.id) !== 'clearBtn'; i++) await pe.keyboard.press('Tab');
    ok(await pe.evaluate(() => document.activeElement.id) === 'clearBtn', `${label}: Tab reaches Clear`);
    await pe.keyboard.press('Enter'); await pe.waitForTimeout(300);
    e = await empty(); ok(e.empty && !e.prev && !e.bar, `${label}: Clear brings the empty state back`);
    // File
    await pe.click('#tab-file'); await pe.setInputFiles('#fileIn', `${SP}/files/quizlet.txt`); await pe.waitForSelector('#preview:not([hidden])'); await pe.waitForTimeout(400);
    e = await empty(); ok(!e.empty && e.prev && e.bar, `${label}: File fills the preview`);
    await pe.click('#tab-paste'); await pe.click('#clearBtn'); await pe.waitForTimeout(300);
    e = await empty(); ok(e.empty && !e.prev, `${label}: after a File, Clear brings the empty state back`);
    // Google Sheets
    await pe.click('#tab-sheet'); await pe.fill('#sheetUrl', 'https://docs.google.com/spreadsheets/d/abc123/edit'); await pe.keyboard.press('Enter'); await pe.waitForSelector('#preview:not([hidden])'); await pe.waitForTimeout(400);
    e = await empty(); ok(!e.empty && e.prev && e.bar, `${label}: Google Sheets fills the preview`);
    await pe.click('#tab-paste'); await pe.click('#clearBtn'); await pe.waitForTimeout(300);
    e = await empty(); ok(e.empty && !e.prev, `${label}: after Google Sheets, Clear brings the empty state back`);
  }
  // below the two-column width the empty state is not drawn (the page stays one column)
  await pe.setViewportSize({ width: 900, height: 900 }); await pe.waitForTimeout(150);
  ok(!(await empty()).empty, 'a narrow window does not draw the empty column');
  await pe.context().close();
}
if (errors.length) { for (const e of errors) console.log('FAIL ' + e); process.exitCode = 1; }
await browser.close();
