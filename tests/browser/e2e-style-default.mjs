// The style a device opens in: a brand-new install starts in Modern; an install that already has cards moves to Modern once (v4.76),
// and a style picked afterwards (or before the first run is finished) is kept. Settings lists Modern first, then Classic, with no Beta tag.
import { realChromium as chromium } from './pw.mjs';
const APP = 'http://localhost:8123/';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const fresh = async () => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block', isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return { ctx, p };
};
const ui = p => p.getAttribute('html', 'data-ui');
const savedUi = p => p.evaluate(async () => (await (await import('./js/db.js')).get('settings', 'theme'))?.ui);

// 1. a brand-new install
{
  const { ctx, p } = await fresh();
  await p.goto(APP); await p.waitForSelector('#wlNext');
  await p.waitForFunction(() => document.documentElement.dataset.ui === 'modern');
  ok(await savedUi(p) === 'modern', 'a new install starts in Modern, and saves it');
  // a style picked before finishing the first run is kept when the app reopens
  await p.evaluate(async () => { const t = await import('./js/themes.js'); const db = await import('./js/db.js'); await db.setSetting('theme', t.applyTheme({ ...(await db.getSettings()).theme, ui: 'original' })); });
  await p.reload(); await p.waitForSelector('#wlNext'); await p.waitForTimeout(300);
  ok(await ui(p) === 'original' && await savedUi(p) === 'original', 'Classic picked on the welcome screen is kept after reopening');
  await ctx.close();
}
// 2. an install from before (cards, no saved theme): stays Classic
{
  const { ctx, p } = await fresh();
  await p.goto(APP + '?skipOnboarding'); await p.waitForSelector('#screen .view *');
  await p.evaluate(async () => {
    const db = await import('./js/db.js'); const d = await db.openDB();
    await new Promise(r => { const tx = d.transaction('settings', 'readwrite'); tx.objectStore('settings').delete('theme'); tx.objectStore('settings').delete('onboarded'); tx.oncomplete = r; });
    localStorage.clear();
  });
  await p.goto(APP); await p.waitForSelector('#screen .view *'); await p.waitForTimeout(300);
  ok(!(await p.$('#wlNext')), 'an install with cards does not see the first run');
  await p.waitForFunction(() => document.documentElement.dataset.ui === 'modern');
  ok(await savedUi(p) === 'modern', 'an install that already has cards moves to Modern (v4.76), and saves it');
  // Settings: Modern first, then Classic, no Beta
  await p.goto(APP + '#/settings'); await p.waitForSelector('#uiChips');
  const chips = (await p.locator('#uiChips label').allInnerTexts()).map(t => t.trim());
  ok(JSON.stringify(chips) === JSON.stringify(['Modern', 'Classic']), 'Settings lists Modern, then Classic: ' + chips);
  ok(await p.isChecked('#uiChips input[value=modern]'), 'Modern is the one picked');
  // choosing Classic after the move is kept
  await p.locator('#uiChips .chip', { hasText: 'Classic' }).click();
  await p.waitForFunction(() => document.documentElement.dataset.ui === 'original');
  await p.reload(); await p.waitForSelector('#screen .view *'); await p.waitForTimeout(300);
  ok(await ui(p) === 'original' && await savedUi(p) === 'original', 'Classic picked after the move stays Classic after reopening');
  // Reset all data keeps the theme, and does not move this device to Modern again
  await p.goto(APP + '#/settings'); await p.waitForSelector('#resetBtn', { state: 'attached' });
  await p.click('#dangerZone > summary'); await p.click('#resetBtn'); await p.waitForSelector('#rsYes'); await p.click('#rsYes');
  await p.waitForFunction(() => /All data reset/.test(document.querySelector('#toast')?.textContent || ''));
  await p.waitForFunction(() => location.hash === '#/decks' && document.querySelector('main[data-route="decks"] .deck, main[data-route="decks"] .mt-row'));
  await p.reload(); await p.waitForSelector('#screen .view *'); await p.waitForTimeout(300);
  ok(await ui(p) === 'original' && await savedUi(p) === 'original', 'after Reset all data, Classic is still Classic');
  await ctx.close();
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
