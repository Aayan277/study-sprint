// The "are you a person?" frame on its own address (check.studysprint.ca): the app gets the token, the frame can't reach the app,
// and it stays silent on anyone else's page. Every address here is answered from this folder; nothing goes to the internet.
import fs from 'node:fs';
import { realChromium } from './pw.mjs';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const file = p => fs.readFileSync(new URL('../..' + p, import.meta.url), 'utf8');
// Cloudflare's script, faked: it also tries to reach the page around it, and says how that went in the token.
const fake = `window.turnstile = { render: (sel, o) => setTimeout(() => {
  let reach = 'blocked'; try { reach = parent.document.title === undefined ? 'blocked' : 'reached'; } catch { /* blocked */ }
  let own = 'none'; try { localStorage.setItem('x', '1'); own = location.origin; } catch { /* no address of its own */ }
  console.log('LOOK ' + o.theme + '|' + o.size);
  o.callback([reach, own].join('|')); }, 20) }; window.ssCaptchaReady();`;
const browser = await realChromium.launch();
async function ask(app, frame, theme) {
  const ctx = await browser.newContext();
  await ctx.route(/./, r => {
    const u = new URL(r.request().url());
    if (u.host === 'challenges.cloudflare.com') return r.fulfill({ contentType: 'text/javascript', body: fake });
    const path = u.pathname.replace('/study-sprint/', '/');
    if (path === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title><div id="c"></div>' });
    return r.fulfill({ contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html', body: file(path) });
  });
  const page = await ctx.newPage();
  let look = '';
  page.on('console', m => { if (m.text().startsWith('LOOK ')) look = m.text().slice(5); });
  await page.goto(app);
  const res = await page.evaluate(async ({ frame, theme }) => {
    if (theme) document.documentElement.dataset.theme = theme;
    const { CAPTCHA } = await import('./js/sync-config.js');
    CAPTCHA.siteKey = 'test-site-key-123';
    if (frame !== undefined) CAPTCHA.frame = frame;
    const { askCaptcha } = await import('./js/captcha.js');
    const wait = askCaptcha(document.getElementById('c'), { wait: 1500 }).catch(e => 'error: ' + e.message);
    const sandbox = document.querySelector('iframe').getAttribute('sandbox');
    return { sandbox, answer: await wait };
  }, { frame, theme });
  await ctx.close();
  return { ...res, look };
}
for (const app of ['https://studysprint.ca/', 'https://study-sprint-psi.vercel.app/', 'https://aayan277.github.io/study-sprint/']) {
  const r = await ask(app);
  ok(r.answer === 'blocked|https://check.studysprint.ca', app + ' gets a token; the frame has its own address and cannot reach the app: ' + r.answer);
}
const other = await ask('https://someone-else.example/');
ok(/^error: /.test(other.answer), 'on anyone else’s page the frame stays silent: ' + other.answer);
const same = await ask('https://studysprint.ca/', '');
ok(same.sandbox === 'allow-scripts' && same.answer === 'blocked|none', 'a frame on the app’s own address stays fully locked down: ' + same.sandbox + ', ' + same.answer);
for (const theme of ['light', 'dark']) {
  const r = await ask('https://studysprint.ca/', 'https://check.studysprint.ca/js/captcha-frame.html', theme);
  ok(r.look === `${theme}|flexible`, 'the box follows the app’s ' + theme + ' theme and fills the form: ' + r.look);
}
await browser.close();
