// What a saved style value the app does not know does, in a real browser. Run once per copy of the app:
//   node docs/design/v10/tools/clinical-exp.mjs --root <copy of the app> --ui clinical      (the value to plant)
// Scenarios, each in a fresh window:
//   saved    the theme in the database and the device copy (localStorage) say ui:<value>; reload
//   touch    then the light/dark choice is changed in Settings: is the planted value kept or overwritten?
//   backup   a backup file whose settings.theme says ui:<value> is restored through Settings → Import backup
//   synced   a settings row "theme" with ui:<value> arrives from the sync server (db.applyRemote), next to a real synced row
// Prints one JSON object of observations. No sync server is contacted.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { serve, REPO } from './serve.mjs';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const ROOT = path.resolve(arg('root', REPO));
const UI = arg('ui', 'clinical');
const { chromium, close } = await serve(ROOT);
const APP = 'http://localhost:8123/';
const browser = await chromium.launch();
const planted = { ui: UI, skin: 'ocean', mode: 'dark', oled: false };

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co/, r => r.abort());
  const p = await ctx.newPage();
  const errors = [], requests = [];
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/supabase|Failed to load resource|net::ERR|katex|jsdelivr/i.test(m.text())) errors.push('console ' + m.text()); });
  p.on('requestfailed', r => { if (!/supabase/.test(r.url())) requests.push('failed ' + r.url().replace(/^.*8123\//, '')); });
  p.on('response', r => { if (r.status() >= 400) requests.push(r.status() + ' ' + r.url().replace(/^.*8123\//, '')); });
  await p.goto(APP + '#/decks'); await p.waitForSelector('.deck');
  return { ctx, p, errors, requests };
}
// What the page shows and what is stored, after the app has started.
const look = p => p.evaluate(async () => {
  const db = await import('./js/db.js');
  const r = document.documentElement;
  const checked = document.querySelector('#uiChips input[name=ui]:checked');
  return {
    dataUi: r.dataset.ui, skin: r.dataset.skin, theme: r.dataset.theme,
    clinicalCssLink: !!document.getElementById('clinicalCss'),
    storedTheme: await db.get('settings', 'theme'),
    deviceCopy: JSON.parse(localStorage.getItem('study-sprint-theme') || 'null'),
    styleChips: document.querySelector('#uiChips') ? [...document.querySelectorAll('#uiChips input[name=ui]')].map(i => i.value + (i.checked ? '*' : '')) : null,
    noChipChecked: document.querySelector('#uiChips') ? !checked : null
  };
});
// data-ui as the head script sets it, before any of the app's own scripts run (first paint)
async function firstPaint(ctx) {
  const p = await ctx.newPage();
  await p.route('**/js/**', r => r.abort());
  await p.goto(APP + '#/today', { waitUntil: 'domcontentloaded' });
  const v = await p.evaluate(() => ({ dataUi: document.documentElement.dataset.ui, clinicalCssLink: !!document.getElementById('clinicalCss') }));
  await p.close();
  return v;
}

const out = { root: ROOT, planted };

// ---- saved, then touch
{
  const { ctx, p, errors, requests } = await open();
  await p.evaluate(async t => { const db = await import('./js/db.js'); await db.setSetting('theme', t); localStorage.setItem('study-sprint-theme', JSON.stringify(t)); }, planted);
  const paint = await firstPaint(ctx);
  await p.goto(APP + '#/settings'); await p.reload(); await p.waitForSelector('#skins'); await p.waitForTimeout(300);
  out.saved = { firstPaint: paint, afterStart: await look(p), errors: [...errors], requests: [...requests] };
  await p.locator('input[name=mode][value=light]').check({ force: true }); await p.waitForTimeout(300);
  out.touch = { afterChangingLightDark: await look(p), errors: [...errors] };
  await p.reload(); await p.waitForSelector('#skins'); await p.waitForTimeout(300);
  out.touch.afterReload = await look(p);
  await ctx.close();
}

// ---- backup
{
  const { ctx, p, errors, requests } = await open();
  await p.evaluate(async () => { const db = await import('./js/db.js'); const t = { ui: 'original', skin: 'violet', mode: 'light', oled: false }; await db.setSetting('theme', t); localStorage.setItem('study-sprint-theme', JSON.stringify(t)); });
  const data = await p.evaluate(async () => (await import('./js/db.js')).exportAll());
  data.settings.theme = planted;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clin-exp-')), 'backup.json');
  fs.writeFileSync(file, JSON.stringify(data));
  await p.goto(APP + '#/settings'); await p.reload(); await p.waitForSelector('#importIn', { state: 'attached' });
  const before = await look(p);
  await p.setInputFiles('#importIn', file);
  await p.waitForSelector('#rbYes'); await p.click('#rbYes');
  await p.waitForFunction(() => location.hash === '#/decks', null, { timeout: 15000 }); await p.waitForTimeout(500);
  const afterRestore = await look(p);
  await p.goto(APP + '#/settings'); await p.waitForSelector('#skins'); await p.waitForTimeout(200);
  const settingsScreen = await look(p);
  await p.reload(); await p.waitForSelector('#skins'); await p.waitForTimeout(300);
  out.backup = { before: { dataUi: before.dataUi, storedTheme: before.storedTheme }, afterRestore, settingsScreen, afterReload: await look(p), firstPaintAfterReload: await firstPaint(ctx), errors: [...errors], requests: [...requests] };
  await ctx.close();
}

// ---- synced
{
  const { ctx, p, errors } = await open();
  const r = await p.evaluate(async t => {
    const db = await import('./js/db.js');
    const mine = { ui: 'original', skin: 'violet', mode: 'light', oled: false };
    await db.setSetting('theme', mine);
    const at = Date.now() + 60000;
    const applied = await db.applyRemote([
      { store: 'settings', id: 'theme', data: { value: t }, updated_at: at, seq: 1 },
      { store: 'settings', id: 'newPerDay', data: { value: 7 }, updated_at: at, seq: 2 }       // control: a setting that does sync
    ]);
    const s = await db.getSettings();
    // and the other direction: is the theme ever offered to the server?
    const outgoing = (await db.localChangesSince(0)).settings.map(x => x.key);
    return { applied, storedTheme: await db.get('settings', 'theme'), newPerDay: s.newPerDay, themeOffered: outgoing.includes('theme'), outgoingSettingKeys: outgoing };
  }, planted);
  out.synced = { ...r, dataUi: await p.evaluate(() => document.documentElement.dataset.ui), errors: [...errors] };
  await ctx.close();
}

await browser.close(); close();
console.log(JSON.stringify(out, null, 1));
