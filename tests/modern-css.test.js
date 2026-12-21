// css/modern.css must never change the Original style: every selector in it has to name data-ui="modern". It also checks the
// colour tokens it carries (one block per accent skin and mode, from the fixed V10 palette): contrast of the text, the accents and the
// ratings on every surface, and that styles.css's Original-only rules now exclude Modern (the old Clinical guard is gone).
// Run with: node --test tests/modern-css.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('css/modern.css'));

// Splits "a, b:is(c, d)" at the commas that are not inside brackets.
const splitSelectors = text => {
  const out = []; let depth = 0, cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
// Every style rule with its selector list, looking inside @media, @container and @supports blocks.
function rules(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 1, j = open + 1, quote = '';
    for (; j < text.length && depth; j++) {      // find the matching close brace (braces inside quotes, like data: URLs, do not count)
      const c = text[j];
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
    }
    const body = text.slice(open + 1, j - 1);
    if (/^@(media|supports|layer|container)/.test(head)) found.push(...rules(body));
    else if (head.startsWith('@')) found.push({ at: head });
    else found.push({ selectors: splitSelectors(head) });
    i = j;
  }
  return found;
}


const all = rules(css);

test('the stylesheet was read (a parser that finds nothing would pass everything)', () => {
  assert.ok(all.filter(r => r.selectors).length > 60, 'rules found: ' + all.length);
});

test('every selector is scoped to data-ui="modern"', () => {
  const loose = all.filter(r => r.selectors).flatMap(r => r.selectors).filter(sel => !/\[data-ui="modern"\]/.test(sel));
  assert.deepEqual(loose, [], 'selectors that would also hit Original:\n' + loose.join('\n'));
});

test('no at-rules that act outside the scope: the DM Sans @font-face (the family is only used under Modern) and rv- keyframes (only Modern rules name them)', () => {
  const ats = all.filter(r => r.at).map(r => r.at);
  assert.deepEqual(ats.filter(a => !/^@keyframes rv-[\w-]+$/.test(a)), ['@font-face']);
  for (const a of ats.filter(a => a.startsWith('@keyframes'))) {
    const name = a.split(' ')[1];
    assert.ok(new RegExp(`html\\[data-ui="modern"\\][^{]*\\{[^}]*animation[^;}]*\\b${name}\\b`).test(css), name + ' is used only by Modern rules');
  }
  assert.match(css, /@font-face\{font-family:"DM Sans"/);
});

test('motion: nothing moves with reduced motion on, and the transitions are about 120ms', () => {
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^]*transition:none!important/);
  assert.match(css, /--t-fast:120ms/);
  assert.ok(!/transition[^;}]*\b(0?\.[3-9]\d*|[1-9]\d*(\.\d+)?)s\b/.test(css), 'a transition of 300ms or more');
});

// ---------- colour tokens
const SKINS = [...read('js/themes.js').matchAll(/^  (\w+):\s*\{ name:/gm)].map(m => m[1]);
const MODES = { dark: ':not([data-theme="light"]):not([data-oled="on"])', oled: '[data-oled="on"]:not([data-theme="light"])', light: '[data-theme="light"]' };
const blocks = {};
for (const r of all) for (const sel of r.selectors || []) {
  const m = sel.match(/^html\[data-ui="modern"\]\[data-skin="(\w+)"\](.+)$/);
  if (m) blocks[m[1] + '|' + m[2]] = r;
}
// the declarations of one block, read straight from the source text
const declsOf = (skin, mode) => {
  const at = css.indexOf(`html[data-ui="modern"][data-skin="${skin}"]${MODES[mode]},`);
  assert.ok(at >= 0, `no ${skin} ${mode} block`);
  const open = css.indexOf('{', at), close = css.indexOf('}', open);
  return Object.fromEntries(css.slice(open + 1, close).split(';').filter(Boolean).map(d => { const i = d.indexOf(':'); return [d.slice(0, i).trim(), d.slice(i + 1).trim()]; }));
};
const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isHex = v => /^#[0-9a-f]{6}$/i.test(v);

test('there is one token block per accent skin and mode (dark, OLED, light), each with every colour role', () => {
  assert.deepEqual(SKINS, ['violet', 'ocean', 'forest', 'ember', 'rose']);
  const roles = ['--bg', '--surface-1', '--surface-2', '--surface-3', '--surface-sunken', '--text', '--text-2', '--text-3', '--control', '--line', '--line-strong',
    '--accent', '--accent-text', '--accent-hover', '--on-accent', '--acc', '--again', '--hard', '--good', '--easy', '--exam', '--e-1', '--e-2', '--e-3', '--scrim', '--hero',
    '--m-nav', '--m-primary-a', '--m-primary-b', '--m-due-text', '--m-due-chip', '--m-new-text', '--m-new-chip', '--m-focus', '--m-hero-focus', '--m-flip-a', '--m-grade-bg'];
  for (const skin of SKINS) for (const mode of Object.keys(MODES)) {
    const d = declsOf(skin, mode);
    for (const k of roles) assert.ok(d[k], `${skin} ${mode} is missing ${k}`);
  }
  // the Settings theme previews (.pv) follow the same blocks
  assert.ok(css.includes('html[data-ui="modern"] .pv[data-skin="ocean"][data-theme="light"]'));
});

test('text passes AA on every surface, in every skin and mode; accents and ratings too; UI edges pass 3:1', () => {
  const bad = [];
  const need = (what, fg, bg, min) => { const r = ratio(fg, bg); if (r < min) bad.push(`${what}: ${fg} on ${bg} = ${r.toFixed(2)}`); };
  for (const skin of SKINS) for (const mode of Object.keys(MODES)) {
    const d = declsOf(skin, mode), tag = `${skin} ${mode}`;
    for (const k of ['--bg', '--surface-1', '--surface-2', '--surface-3']) {
      for (const f of ['--text', '--text-2', '--text-3', '--accent-text', '--again', '--hard', '--good', '--easy', '--exam']) need(`${tag} ${f} on ${k}`, d[f], d[k], 4.5);
    }
    for (const k of ['--surface-sunken', '--surface-1']) need(`${tag} control edge on ${k}`, d['--control'], d[k], 3);
    need(`${tag} text on a text box`, d['--text'], d['--surface-sunken'], 4.5);
    need(`${tag} white on the primary button (light stop)`, '#ffffff', d['--m-primary-a'], 4.5);
    need(`${tag} white on the primary button (dark stop)`, '#ffffff', d['--m-primary-b'], 4.5);
    need(`${tag} white on --accent`, d['--on-accent'], d['--accent'], 4.5);
    need(`${tag} white on --accent-hover`, d['--on-accent'], d['--accent-hover'], 4.5);
    need(`${tag} Show answer text`, d['--m-flip-text'], d['--m-flip-a'], 4.5);
    need(`${tag} rating label`, d['--m-grade-label'], d['--m-grade-bg'], 4.5);
    need(`${tag} Review now text`, d['--m-bright-text'], d['--m-bright'], 4.5);
    for (const k of ['--m-focus']) { need(`${tag} focus ring on the page`, d[k], d['--bg'], 3); need(`${tag} focus ring on a panel`, d[k], d['--surface-1'], 3); }
    need(`${tag} focus ring on the hero`, d['--m-hero-focus'], d['--m-hero-edge'], 1.5);
    for (const k of Object.keys(d)) if (/^--(text|bg|surface|accent|again|hard|good|easy|exam|control)/.test(k) && !/tint|line|hover$/.test(k) && k !== '--acc' && k !== '--accent-hover') assert.ok(isHex(d[k]), `${tag} ${k} is ${d[k]}`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('forest and ocean keep Due and New apart (New uses violet); the other skins keep the mint New', () => {
  const mint = skin => declsOf(skin, 'dark')['--m-new-text'];
  assert.equal(mint('violet'), '#85e4ca');
  assert.equal(mint('ember'), '#85e4ca');
  assert.equal(mint('rose'), '#85e4ca');
  assert.equal(mint('forest'), declsOf('violet', 'dark')['--m-due-text']);
  assert.equal(mint('ocean'), declsOf('violet', 'dark')['--m-due-text']);
});

test('the primary button is the darker violet gradient (#7560e1 to #5a3bcf) in violet dark', () => {
  const d = declsOf('violet', 'dark');
  assert.equal(d['--m-primary-a'], '#7560e1');
  assert.equal(d['--m-primary-b'], '#5a3bcf');
});

// ---------- the other files that carry the switch
test('styles.css: no Clinical guard is left; its Original-only rules now exclude Modern', () => {
  const styles = read('css/styles.css');
  assert.ok(!/\[data-ui="clinical"\]/.test(styles), 'a [data-ui="clinical"] selector is left in css/styles.css');
  assert.ok((styles.match(/:not\(\[data-ui="modern"\]\)/g) || []).length > 200, 'the Original-only guards are gone');
  assert.ok(!fs.existsSync(new URL('../css/clinical.css', import.meta.url)), 'css/clinical.css is still there');
});

test('index.html reads a saved clinical as modern, and loads modern.css only when Modern is on', () => {
  const html = read('index.html');
  assert.match(html, /t\.ui === 'modern' \|\| t\.ui === 'clinical' \? 'modern' : 'original'/);
  assert.match(html, /getAttribute\('data-ui'\) === 'modern'\) document\.write\('<link rel="stylesheet" href="css\/modern\.css" id="modernCss">'\)/);
  assert.ok(!/clinical\.css/.test(html) && !/clinical\.css/.test(read('sw.js')));
});
