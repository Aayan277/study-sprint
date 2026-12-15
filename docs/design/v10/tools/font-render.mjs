// Renders one sample card per font stack at 390 and 1440 wide, and asks Chromium which real font drew each line
// (DevTools CSS.getPlatformFontsForNode), so a range a web font lacks shows what it falls back to.
//   node docs/design/v10/tools/font-render.mjs <dm-sans.woff2>      → docs/design/v10/font/<stack>-<width>.png and font-fallback.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const OUT = path.resolve(HERE, '../font');
const DM = path.resolve(process.argv[2] || '/Users/aayansiddiqui/Downloads/design-reference/prototype/font.woff2');
fs.mkdirSync(OUT, { recursive: true });

// The app's Geist faces exactly as css/styles.css declares them (same unicode-range per subset).
const geistFaces = fs.readFileSync(path.join(REPO, 'css/styles.css'), 'utf8').match(/@font-face\{font-family:"Geist"[^}]+\}/g).map(r => r.replace('../fonts/', '/fonts/')).join('\n');
const SYS = 'system-ui,-apple-system,"Segoe UI",sans-serif';
const STACKS = {
  geist: `"Geist",${SYS}`,                         // the app today (--f-ui)
  dmsans: `"DM Sans",${SYS}`,                      // DM Sans alone, as in the prototype
  'dmsans-geist': `"DM Sans","Geist",${SYS}`,      // candidate: Geist's subsets fill what DM Sans lacks
};
const LINES = [
  ['Basic Latin', 'Mechanism of action of metformin? 0123456789 (AMPK) & 50%'],
  ['Latin-1 / Ext-A', 'Café naïve Ångström Ærø Œuvre Łódź Dvořák Şişli Ğ ő ű'],
  ['Vietnamese', 'Tiếng Việt: Hà Nội, Đà Nẵng, người được học'],
  ['Cyrillic', 'Кириллица: Привет, мир. Щука, ёж, Ґ є'],
  ['Greek', 'Ελληνικά: λόγος, Αθήνα, ΑΒΓΔ'],
  ['IPA', 'IPA: /ˈfəʊnɛtɪks/ ʃ ʒ θ ð ŋ ɹ ɐ'],
  ['Maths', '∑∫√≤≥≠±×÷→⇒∞∂∇αβγ'],
  ['Arrows', '← ↑ → ↓ ↔ ⇐ ⇒ ⇔ ↺ ↻'],
  ['Japanese', '日本語: 学習 ひらがな カタカナ'],
  ['Chinese', '中文: 记忆卡片 汉字 學習'],
];
const page = stack => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"DM Sans";font-style:normal;font-weight:100 1000;font-display:block;src:url(/dm.woff2) format("woff2")}
${geistFaces.replace(/font-display:swap/g, 'font-display:block')}
body{margin:0;background:#0b0d12;color:#eef0f6;font-family:${stack};font-size:17px;line-height:1.5}
.card{max-width:720px;margin:24px auto;padding:24px;border:1px solid #2a2f3a;border-radius:16px;background:#141821}
.h{font-size:12px;color:#9aa3b5;letter-spacing:.02em}.l{margin:2px 0 10px}
.w span{margin-right:14px}
</style><div class="card"><div class="h">${stack.replace(/"/g, '')}</div>
${LINES.map(([k, t], i) => `<div class="h">${k}</div><div class="l" id="l${i}">${t}</div>`).join('')}
<div class="h">Weights 400 / 500 / 600 / 700</div><div class="l w"><span style="font-weight:400">Study Sprint</span><span style="font-weight:500">Study Sprint</span><span style="font-weight:600">Study Sprint</span><span style="font-weight:700">Study Sprint</span></div>
</div>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/dm.woff2') { res.writeHead(200, { 'content-type': 'font/woff2' }); return fs.createReadStream(DM).pipe(res); }
  if (u.pathname.startsWith('/fonts/')) { const f = path.join(REPO, u.pathname); if (f.startsWith(path.join(REPO, 'fonts')) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'font/woff2' }); return fs.createReadStream(f).pipe(res); } }
  if (u.pathname === '/ascii') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(STACKS[u.searchParams.get('s')]).replace(/<div class="card">[\s\S]*$/, '<p>Mechanism of action of metformin? 0123456789</p>')); }
  const s = STACKS[u.searchParams.get('s')];
  if (!s) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(s));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const report = {};
for (const [name] of Object.entries(STACKS)) for (const w of [390, 1440]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: w < 800 ? 2 : 1 });
  const p = await ctx.newPage();
  await p.goto(base + '?s=' + name); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(OUT, `${name}-${w}.png`), fullPage: true });
  if (w === 1440) {
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    report[name] = {};
    for (let i = 0; i < LINES.length; i++) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#l' + i });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      report[name][LINES[i][0]] = fonts.map(f => `${f.familyName}${f.isCustomFont ? ' (web font)' : ''}: ${f.glyphCount}`).join(', ');
    }
  }
  await ctx.close();
}
// Which font files a page with only plain English text downloads, per stack (a fallback face is fetched only when needed)
report.downloadsForPlainText = {};
for (const name of Object.keys(STACKS)) {
  const ctx = await browser.newContext(); const p = await ctx.newPage(); const got = [];
  p.on('request', r => { if (/woff2/.test(r.url())) got.push(r.url().replace(/^.*\//, '')); });
  await p.goto(base + 'ascii?s=' + name); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(200);
  report.downloadsForPlainText[name] = got; await ctx.close();
}
await browser.close(); server.close();
fs.writeFileSync(path.join(OUT, 'font-fallback.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
