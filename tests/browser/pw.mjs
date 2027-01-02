// Finds Playwright (the tool that drives a real browser): installed in this project
// (npm install --no-save playwright), or the copy that comes with Claude Code's cloud computers.
let pw;
try { pw = await import('playwright'); } catch {
  pw = await import('/opt/node22/lib/node_modules/playwright/index.mjs');
}
// Under run.mjs the app is served on a free port (APP_PORT), not 8123: every browser maps localhost:8123 to it,
// so tests keep their http://localhost:8123 addresses and parallel runs never clash. Run alone, it is 8123 as before.
const PORT_MAP = process.env.APP_PORT ? [`--host-resolver-rules=MAP localhost:8123 127.0.0.1:${process.env.APP_PORT}`] : [];
const withPortMap = (opts = {}) => ({ ...opts, args: [...(opts.args || []), ...PORT_MAP] });
// Requests made from Node (page.request / context.request) don't go through the browser's address map, so they are
// pointed at the run's port here.
const toPort = url => (process.env.APP_PORT && typeof url === 'string') ? url.replace(/^http:\/\/localhost:8123\b/, `http://127.0.0.1:${process.env.APP_PORT}`) : url;
function mapRequests(ctx) {
  const r = ctx.request;
  for (const m of ['fetch', 'get', 'post', 'put', 'patch', 'delete', 'head']) { const f = r[m].bind(r); r[m] = (url, ...a) => f(toPort(url), ...a); }
  return ctx;
}
// Content-Security-Policy violations (index.html): every browser window in every test file watches for them. A page that is blocked from
// loading or running something prints a FAIL line (run.mjs counts it as a problem) and the file exits non-zero, so a feature the policy
// breaks cannot pass quietly. `securitypolicyviolation` events are caught in every page and frame; the browser's own "Refused to..." console
// messages also catch workers. A test that triggers one on purpose sets `ctx.expectCspViolations = true` (e2e-csp.mjs).
const CSP_TEXT = /^CSP-VIOLATION|Content[ -]Security[ -]Policy|Refused to (load|connect|execute|apply|create|frame|run|evaluate|start)/i;
function watchCsp(ctx) {
  // Settings keeps its "More settings" folds closed for a new visitor and remembers what you opened. Most tests are about the
  // controls inside them, so every window starts with those folds open (set NO_OPEN_FOLDS=1 to see the real first visit).
  if (!process.env.NO_OPEN_FOLDS) ctx.addInitScript(() => {
    try { for (const k of ['settings-moreAppear', 'settings-moreStudy', 'settings-moreData', 'settings-moreSync', 'import-anki']) if (localStorage.getItem('study-sprint-fold-' + k) === null) localStorage.setItem('study-sprint-fold-' + k, '1'); } catch { /* no storage */ }
  }).catch(() => {});
  ctx.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => console.error(`CSP-VIOLATION ${e.violatedDirective} blocked ${e.blockedURI} at ${e.sourceFile || document.URL}:${e.lineNumber}`));
  }).catch(() => {});
  ctx.on('console', m => {
    const text = m.text();
    if (!CSP_TEXT.test(text) || ctx.expectCspViolations) return;
    console.log('FAIL Content-Security-Policy violation: ' + text.slice(0, 300));
    process.exitCode = 1;
  });
  return ctx;
}
async function launchMapped(opts, ...rest) {
  const browser = await pw.chromium.launch(withPortMap(opts), ...rest);
  const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser);
  browser.newContext = async (...a) => watchCsp(mapRequests(await newContext(...a)));
  browser.newPage = async (...a) => { const page = await newPage(...a); watchCsp(mapRequests(page.context())); return page; };
  return browser;
}
// CPU_THROTTLE=4 slows every page's main thread 4x (CDP Emulation.setCPUThrottlingRate) to reproduce a loaded machine.
// Workers are not slowed by it, which is also how a real busy main thread looks.
const THROTTLE = Number(process.env.CPU_THROTTLE) || 1;
function cpuThrottle(ctx) {
  if (THROTTLE <= 1) return;
  ctx.on('page', async page => {
    try { await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THROTTLE }); } catch { /* page already closed */ }
  });
}
export const realChromium = { launch: launchMapped };

// A brand-new install opens on the first-run start (js/onboarding.js) instead of the sample deck.
// Almost every test wants the old behaviour (the sample deck is there on first load), so `chromium` here
// gives every new browser window the "skip onboarding" flag in localStorage (the app also accepts
// ?skipOnboarding in the address). e2e-onboarding.mjs uses `realChromium` to see the real first run.
const SKIP = () => { try { localStorage.setItem('study-sprint-skip-onboarding', '1'); localStorage.setItem('study-sprint-skip-whatsnew', '1');
  // "More options" (Add a card, card editor) and "Customise" (Practice test) start open here, unless a test saved its own choice: most tests are about
  // the controls inside them. e2e-addprac.mjs removes these to test the folds themselves.
  for (const k of ['study-sprint-fold-card-more', 'study-sprint-fold-test-custom']) if (localStorage.getItem(k) === null) localStorage.setItem(k, '1'); } catch { /* fine */ } };
// Signing in on a device that has cards of its own asks first ("Add these N cards to your account" / "Start fresh" / "Cancel"), and a
// test that meets that question unexpectedly should fail, not have it tapped away. A test that builds a device with cards and then
// signs in on purpose to merge them opts in: `chromium.launch({ autoAddCards: true })` (all its windows) or
// `browser.newContext({ autoAddCards: true })` (one). Then "Add these cards" is tapped when the question appears.
// e2e-devices.mjs tests the question itself and never opts in.
const ADD_WHEN_ASKED = () => {
  const tap = () => document.getElementById('devAdd')?.click();
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(tap).observe(document.documentElement, { childList: true, subtree: true }));
};
// The first time a window opens the app, start-up adds the sample deck and saves the theme, and only then draws a screen. <main> is in the
// page from the start, so a test that only waited for it could save its own decks and theme first and have start-up write over them.
// So the first goto() of each page also waits for that first screen. (A page that never draws one carries on after 10 seconds.)
function waitForFirstScreen(page) {
  const goto = page.goto.bind(page);
  let first = true;
  page.goto = async (...a) => {
    const res = await goto(...a);
    if (first) { first = false; await page.waitForFunction(() => { const s = document.getElementById('screen'); return !s || [...s.children].some(c => c.id !== 'firstView'); }, null, { timeout: 10000 }).catch(() => {}); }
    return res;
  };
}
export const chromium = {
  launch: async (opts = {}, ...rest) => {
    const { autoAddCards: allAuto = false, ...launchOpts } = opts || {};
    const browser = await realChromium.launch(launchOpts, ...rest);
    const newContext = browser.newContext.bind(browser);
    // Reduced motion is on by default in the tests (the motion code skips its effects, so screens, sheets and counts settle at
    // once and the checks are deterministic). e2e-motion.mjs asks for 'no-preference' to test the effects themselves.
    browser.newContext = async (opts = {}, ...rest) => {
      const { autoAddCards = allAuto, ...ctxOpts } = opts || {};
      const ctx = await newContext({ reducedMotion: 'reduce', ...ctxOpts }, ...rest);
      await ctx.addInitScript(SKIP);
      if (autoAddCards) await ctx.addInitScript(ADD_WHEN_ASKED);
      cpuThrottle(ctx);
      ctx.on('page', waitForFirstScreen);
      return ctx;
    };
    return browser;
  }
};

// A deck page keeps Edit deck, Add subdeck and Export in its ⋯ menu (#deckMore). Opens it (safe to call when it is already open).
// Modern's deck page has no ⋯ menu: Edit deck is in the header and Add subdeck, Import, Export and Share sit in the Organise panel, always visible.
export async function deckMenu(page) {
  await page.waitForSelector('#deckMore, .dw-side');
  if (await page.evaluate(() => document.documentElement.dataset.ui === 'modern')) return;
  if (!(await page.isVisible('#deckMenu'))) await page.click('#deckMore');
  await page.waitForSelector('#deckMenu:not([hidden])');
}

// After a sheet closes, nav takes its history entry off with history.go(-1), which lands a moment later. A raw reload() or
// goto(hash) in that moment is aborted (net::ERR_ABORTED) or lands on the wrong entry, so tests wait for the entry to go first.
export const sheetSettled = (page, timeout = 8000) => page.waitForFunction(() => history.state?.k !== 'ov', null, { timeout });

// The sign-in form (Settings → Sync): picks the job ('in', 'create' or 'forgot') the way a person does, then sends the form.
// The email and password are filled in before or after; switching keeps them.
export async function authSubmit(page, job) {
  if (await page.isVisible('#authBack') && job !== 'forgot') await page.click('#authBack');
  if (job === 'forgot') { if (!(await page.isVisible('#authBack'))) { if (!(await page.isVisible('#forgotBtn'))) await page.click('#tabIn'); await page.click('#forgotBtn'); } }
  else await page.click(job === 'create' ? '#tabCreate' : '#tabIn');
  await page.click('#authGo');
}
