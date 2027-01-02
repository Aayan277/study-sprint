// A first visit: the welcome page is in index.html, so it shows (in Modern) before the app's JavaScript arrives, a button tapped early
// works once the app is there, and someone who has been here before never sees it. Also the plain pages people find through a search.
import { realChromium as chromium } from './pw.mjs';
const APP = 'http://localhost:8123/';
const browser = await chromium.launch();
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const errors = [];
const open = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', isMobile: true, hasTouch: true, ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return { ctx, p };
};
// Holds the app's start file back until release() is called, like a slow connection.
const holdApp = async p => {
  let release; const gate = new Promise(r => { release = r; });
  await p.route('**/js/app.js', async r => { await gate; await r.continue(); });
  return release;
};
const html = p => p.evaluate(() => ({ ui: document.documentElement.dataset.ui, first: document.documentElement.hasAttribute('data-first') }));

for (const [name, opts] of [['phone', {}], ['computer', { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false }]]) {
  const { ctx, p } = await open(opts);
  const release = await holdApp(p);
  await p.goto(APP, { waitUntil: 'commit' });
  await p.waitForSelector('#firstView #wlNext');
  ok((await html(p)).ui === 'modern', `${name}: Modern before the app has loaded`);
  ok(!(await p.isVisible('.top')) && !(await p.isVisible('.tabs')), `${name}: no header or tabs over the welcome page`);
  await p.evaluate(() => document.fonts.ready);
  const at = () => p.evaluate(() => ['.welcome.lp h1', '.lp-points', '#wlNext', '#wlTry', '#wlSkip', '#wlSignIn'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }).join(' '));
  const before = await at();
  await p.evaluate(() => { window.looks = []; new MutationObserver(() => window.looks.push(document.documentElement.dataset.ui)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] }); window.h1 = document.querySelector('h1'); });
  release();
  await p.waitForSelector('.view #wlNext'); await p.waitForFunction(() => window.earlyTap === undefined);
  ok(await at() === before, `${name}: nothing moves when the app takes over`);
  ok(await p.evaluate(() => window.h1.isConnected && !window.looks.includes('original')), `${name}: the page is kept, and never turns Classic`);
  ok(await p.locator('#wlNext').count() === 1 && !(await html(p)).first, `${name}: one welcome page, first-visit mark gone`);
  ok(await p.title() === 'Study Sprint: free flashcards with spaced repetition', `${name}: the title says what the site is`);
  await p.click('#wlNext'); await p.waitForSelector('#wlCreate');
  ok(true, `${name}: Get started works`);
  await ctx.close();
}

// A tap before the app is there is done once it is.
for (const [id, want] of [['#wlNext', '#wlCreate'], ['#wlTry', '#flash'], ['#wlSkip', 'main[data-route="today"] .view *'], ['#wlSignIn', '#tabCreate']]) {
  const { ctx, p } = await open();
  const release = await holdApp(p);
  await p.goto(APP, { waitUntil: 'commit' });
  await p.waitForSelector('#firstView ' + id); await p.click(id);
  ok(await p.evaluate(() => location.hash) === '', `${id}: an early tap waits`);
  release();
  await p.waitForSelector(want);
  ok(true, `${id}: then does its job`);
  await ctx.close();
}

// A press that starts on the page from index.html and ends after the app took over still counts.
{
  const { ctx, p } = await open({ isMobile: false, hasTouch: false });
  const release = await holdApp(p);
  await p.goto(APP, { waitUntil: 'commit' }); await p.waitForSelector('#firstView #wlNext');
  await p.hover('#wlNext'); await p.mouse.down();
  release(); await p.waitForSelector('.view #wlNext'); await p.waitForFunction(() => window.earlyTap === undefined);
  await p.mouse.up(); await p.waitForSelector('#wlCreate');
  ok(true, 'a press across the takeover works');
  await ctx.close();
}

// Scrolled and focused before the app is there: both are kept. "Skip to page" stays on the welcome page.
{
  const { ctx, p } = await open({ viewport: { width: 320, height: 480 } });
  const release = await holdApp(p);
  await p.goto(APP, { waitUntil: 'commit' }); await p.waitForSelector('#firstView #wlNext');
  await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
  ok(await p.evaluate(() => location.hash === '' && document.activeElement.id === 'screen'), 'Skip to page before the app has loaded: focus moves, the address does not');
  await p.focus('#wlTry'); await p.evaluate(() => scrollTo(0, 150));
  const y = await p.evaluate(() => scrollY);
  release(); await p.waitForFunction(() => window.earlyTap === undefined); await p.waitForTimeout(300);
  ok(y > 0 && await p.evaluate(() => scrollY) === y && await p.evaluate(() => document.activeElement.id) === 'wlTry', 'the app taking over keeps the scroll position and focus');
  ok(await p.isVisible('.view #wlNext'), 'and the welcome page');
  await ctx.close();
}
// Without JavaScript the welcome text can still be read.
{
  const { ctx, p } = await open({ javaScriptEnabled: false });
  await p.goto(APP); ok(await p.isVisible('#firstView h1'), 'without JavaScript the welcome text shows'); await ctx.close();
}

// Not a first visit: a saved style, a link to another screen.
{
  const { ctx, p } = await open();
  await p.goto(APP); await p.waitForSelector('.view #wlNext'); await p.click('#wlSkip'); await p.waitForSelector('main[data-route="today"] .view *');
  const release = await holdApp(p);
  await p.goto(APP, { waitUntil: 'commit' }); await p.reload({ waitUntil: 'commit' });
  await p.waitForSelector('#firstView', { state: 'attached' });
  ok(!(await p.isVisible('#firstView')) && await p.isVisible('.tabs'), 'a second visit does not show the welcome page');
  release(); await ctx.close();
}
{
  const { ctx, p } = await open();
  const release = await holdApp(p);
  await p.goto(APP + '#/settings/sync', { waitUntil: 'commit' });
  await p.waitForSelector('#firstView', { state: 'attached' });
  ok(!(await p.isVisible('#firstView')), 'a link to another screen does not show the welcome page');
  release(); await p.waitForSelector('#tabCreate'); await ctx.close();
}

// The pages for searches.
for (const file of ['anki-on-iphone.html', 'exam-flashcards.html']) {
  const { ctx, p } = await open({ viewport: { width: 320, height: 700 } });
  for (const theme of [null, { ui: 'modern', mode: 'light' }, { ui: 'original', mode: 'dark' }, { ui: 'original', mode: 'light' }]) {
    await p.goto(APP + file);
    await p.evaluate(t => (t ? localStorage.setItem('study-sprint-theme', JSON.stringify(t)) : localStorage.clear()), theme);
    await p.reload();
    const h = await p.evaluate(() => ({ ui: document.documentElement.dataset.ui || 'original', wide: document.documentElement.scrollWidth > innerWidth, go: document.querySelector('.go').getBoundingClientRect().height }));
    ok(h.ui === (theme?.ui || 'modern') && !h.wide && h.go >= 44, `${file} ${theme ? theme.ui + ' ' + theme.mode : 'first visit'}: right style, fits 320px, 44px button`);
  }
  await p.evaluate(() => localStorage.clear());
  await p.click('.go'); await p.waitForSelector('.view #wlNext');
  ok(true, file + ': the button opens the app');
  await ctx.close();
}
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
