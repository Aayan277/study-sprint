// Writes the colour-token section of css/modern.css from the V10 palette (tools/v10-palette.mjs: the fixed values in
// experiments-design.md, including the darker primary gradient, heroFocus, and violet "New" for forest and ocean).
// Run from the repo root:  node docs/design/v10/tools/gen-modern-tokens.mjs
// It replaces what is between the two GENERATED markers in css/modern.css and prints every contrast check it makes.
import fs from 'node:fs';
import { palette, parse, ratio, over, measure } from './v10-palette.mjs';

const SKINS = ['violet', 'ocean', 'forest', 'ember', 'rose'];
const MODES = { dark: 'dark', oled: 'oled', light: 'lightB' };
const hexOf = v => v.split('@')[0];
const rgb = v => parse(v).rgb.map(c => Math.round(c * 255));
const trip = v => rgb(v).join(' ');
const rgba = (v, a) => `rgb(${trip(v)} / ${a})`;
const cssv = v => { const { a } = parse(v); return a < 1 ? `rgb(${trip(v)} / ${+a.toFixed(3)})` : hexOf(v); };
const mix = (a, b, t) => '#' + [0, 1, 2].map(i => Math.round(rgb(a)[i] * (1 - t) + rgb(b)[i] * t).toString(16).padStart(2, '0')).join('');

// Fixed surfaces per mode (the same for every skin: V10 keeps its navy, only the accents turn)
const SURF = {
  dark:  { hair: '#303a4e', track: '#303c52', grid: '#344056', s2: '#222b3d', s3: '#2c3750', sunk: '#101624', control: '#707d99', lineStrong: '#364156', scrim: 'rgb(5 8 20 / .68)',
           hi: 'rgb(255 255 255 / .04)', onRole: '#0A0C12', pat: 'rgb(255 255 255 / .3)', tint: .16, line: .36, rt: .13, rl: .36,
           e1: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #303a50,0 2px 3px rgb(0 0 0 / .2)',
           e2: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #303a50,0 8px 20px rgb(0 0 0 / .133),0 2px 3px rgb(0 0 0 / .2)',
           e3: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #303a50,0 18px 44px -14px rgb(0 0 0 / .6)' },
  oled:  { hair: '#262e40', track: '#2a3345', grid: '#2a3345', s1: '#0e1119', s2: '#171b26', s3: '#222838', sunk: '#06080d', control: '#6c7893', lineStrong: '#2c3548', scrim: 'rgb(0 0 0 / .78)',
           hi: 'rgb(255 255 255 / .04)', onRole: '#0A0C12', pat: 'rgb(255 255 255 / .3)', tint: .16, line: .36, rt: .13, rl: .36,
           e1: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #262e40',
           e2: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #262e40,0 8px 20px rgb(0 0 0 / .4)',
           e3: 'inset 0 1px 0 rgb(255 255 255 / .03),0 0 0 1px #262e40,0 18px 44px -14px rgb(0 0 0 / .8)' },
  light: { hair: '#ddd7ef', track: '#d9d3ee', grid: '#e2ddf2', s2: '#f1eefb', s3: '#ebe7f8', sunk: '#efecf9', control: '#7a7496', lineStrong: '#d3cbec', scrim: 'rgb(23 19 46 / .45)',
           hi: 'rgb(255 255 255 / .7)', onRole: '#FFFFFF', pat: 'rgb(0 0 0 / .22)', tint: .10, line: .35, rt: .08, rl: .34,
           e1: '0 1px 2px rgb(23 19 46 / .05),0 0 0 1px #d6cfee',
           e2: '0 6px 16px -4px rgb(23 19 46 / .10),0 0 0 1px #d6cfee',
           e3: '0 18px 48px -10px rgb(23 19 46 / .20),0 0 0 1px #d6cfee' }
};

const failures = [];
const need = (name, fg, bg, min) => { const r = ratio(fg, bg); if (r < min) failures.push(`${name}: ${fg} on ${bg} = ${r.toFixed(2)} (< ${min})`); };

function block(skin, mode) {
  const t = palette(skin, MODES[mode], true).tokens, S = SURF[mode];
  const s1 = S.s1 || mix(t.panelA, t.panelB, .5);
  const hero = `radial-gradient(at 84% 95%, ${hexOf(t.heroGlow)}, transparent 54%), linear-gradient(117deg, ${hexOf(t.heroA)}, ${hexOf(t.heroB)} 60%, ${hexOf(t.heroC)})`;
  const accTrip = trip(t.dueChip);
  // light mode: Good is a little darker than the prototype's #0a7a58 so it stays 4.5:1 on the lavender page and on raised surfaces
  // links and small accent text: in light mode the darker Due-chip violet, so it also reads on its own tint (an accent pill on a raised row)
  const accentText = hexOf(mode === 'light' ? t.dueText : t.accent);
  const roles = { again: mode === 'light' ? '#b81f43' : t.again, hard: mode === 'light' ? '#8c5200' : t.hard, good: mode === 'light' ? '#086b4d' : t.good, easy: mode === 'light' ? '#2557b8' : t.easy };
  const v = [];
  const add = (k, val) => v.push(`${k}:${val}`);
  // --- the app's colour roles (css/styles.css reads only these)
  add('--bg', t.bg); add('--surface-1', s1); add('--surface-2', S.s2); add('--surface-3', S.s3); add('--surface-sunken', S.sunk);
  add('--text', t.text); add('--text-2', t.text2); add('--text-3', t.text3); add('--control', S.control);
  add('--line', hexOf(t.line)); add('--line-strong', S.lineStrong); add('--hi', S.hi);
  add('--accent', hexOf(t.primaryA)); add('--accent-text', accentText); add('--accent-hover', hexOf(t.primaryB)); add('--on-accent', '#ffffff');
  add('--acc', accTrip); add('--a-tint', S.tint); add('--a-line', S.line);
  for (const [k, c] of Object.entries(roles)) { add('--' + k, hexOf(c)); add(`--${k}-tint`, rgba(c, S.rt)); add(`--${k}-line`, rgba(c, S.rl)); }
  add('--on-role', S.onRole); add('--pattern', S.pat);
  add('--exam', hexOf(t.exam)); add('--exam-tint', rgba(t.exam, S.rt)); add('--exam-line', rgba(t.exam, S.rl));
  add('--e-1', S.e1); add('--e-2', S.e2); add('--e-3', S.e3); add('--scrim', S.scrim);
  add('--hero', hero);
  add('--lv-young', `color-mix(in srgb,var(--accent-text) 80%,var(--surface-1))`);
  // --- V10 tokens used by the component rules below (--m-*)
  const m = {
    canvas: mode === 'oled' ? '#000000' : t.bg, glow: mode === 'light' ? 'transparent' : mode === 'oled' ? 'transparent' : '#18203766',
    nav: t.nav, 'panel-a': hexOf(t.panelA), 'panel-b': hexOf(t.panelB), edge: hexOf(t.edge),
    'reader': hexOf(t.reader), 'reader-edge': hexOf(t.readerEdge),
    'hero-edge': hexOf(t.heroEdge), 'hero-text': t.heroText, 'hero-meta': hexOf(t.heroMeta), 'hero-eyebrow': hexOf(t.eyebrow),
    'hero-sec': cssv(t.heroSecBg), 'hero-focus': hexOf(t.heroFocus),
    bright: hexOf(t.bright), 'bright-text': hexOf(t.brightText), 'bright-shadow': hexOf(t.brightShadow),
    'primary-a': hexOf(t.primaryA), 'primary-b': hexOf(t.primaryB), 'primary-edge': cssv(t.primaryEdge), 'primary-shadow': hexOf(t.primaryShadow),
    'outline-a': hexOf(t.outlineA), 'outline-b': hexOf(t.outlineB), 'outline-edge': hexOf(t.outlineEdge), 'outline-text': hexOf(t.outlineText),
    'flip-a': hexOf(t.flipA), 'flip-b': hexOf(t.flipB), 'flip-edge': hexOf(t.flipEdge), 'flip-text': hexOf(t.flipText),
    'grade-bg': hexOf(t.gradeBg), 'grade-edge': hexOf(t.gradeEdge), 'grade-label': hexOf(t.gradeLabel), 'grade-small': hexOf(t.gradeSmall),
    'due-text': hexOf(t.dueText), 'due-chip': cssv(t.dueChip), 'new-text': hexOf(t.newText), 'new-chip': cssv(t.newChip), new: hexOf(t.new),
    'nav-active': hexOf(t.navActive), 'nav-active-bg': cssv(t.navActiveBg), 'nav-text': hexOf(t.navText),
    'bar-a': hexOf(t.barA), 'bar-b': hexOf(t.barB), 'ring-fg': hexOf(t.ringFg), 'ring-track': hexOf(t.ringTrack),
    'answer-text': hexOf(t.answerText), tag: hexOf(t.tag), focus: hexOf(t.focus),
    hair: S.hair, track: S.track, grid: S.grid, 'shadow-panel': S.e2,
    exam: hexOf(t.exam), streak: mode === 'light' ? '#8f5300' : '#ffd197'
  };
  for (const [k, val] of Object.entries(m)) add('--m-' + k, val);
  // --- the palette's own checks: hero text, CTA, Show answer, rating labels, nav, focus ring and forecast bars (text 4.5:1, UI 3:1)
  for (const r of measure(t)) if (!r.pass) failures.push(`${skin}/${mode} ${r.label}: ${r.at} = ${r.ratio.toFixed(2)} (< ${r.min})`);
  // --- checks (text 4.5:1, UI 3:1) on every surface the role can sit on
  for (const bg of [t.bg, s1, S.s2, S.s3]) {
    need(`${skin}/${mode} text`, t.text, bg, 4.5); need(`${skin}/${mode} text-2`, t.text2, bg, 4.5); need(`${skin}/${mode} text-3`, t.text3, bg, 4.5);
    need(`${skin}/${mode} accent-text`, accentText, bg, 4.5);
    need(`${skin}/${mode} accent-text on the accent tint over ${bg}`, accentText, over(`${trip(t.dueChip).split(' ').length ? '#' + rgb(t.dueChip).map(x => x.toString(16).padStart(2, '0')).join('') : ''}@${S.tint}`, bg), 4.5);
    for (const [k, c] of Object.entries(roles)) need(`${skin}/${mode} ${k}`, c, bg, 4.5);
    need(`${skin}/${mode} exam`, t.exam, bg, 4.5);
    // a status pill: the colour on its own tint over the surface (pills sit on the page, panels and raised rows, not on the pill-grey surface-3)
    if (bg !== S.s3) for (const [k, c] of Object.entries(roles)) need(`${skin}/${mode} ${k} on its tint over ${bg}`, c, over(`${hexOf(c)}@${S.rt}`, bg), 4.5);
    if (bg !== S.s3) need(`${skin}/${mode} due text on the Due chip over ${bg}`, t.dueText, over(t.dueChip, bg), 4.5);
  }
  for (const bg of [S.sunk, s1]) need(`${skin}/${mode} control edge`, S.control, bg, 3);
  need(`${skin}/${mode} on-accent`, '#ffffff', t.primaryA, 4.5); need(`${skin}/${mode} on-accent hover`, '#ffffff', t.primaryB, 4.5);
  return v.join(';');
}

// Selectors: the page itself and the little theme previews in Settings (.pv carries its own data-skin / data-theme / data-oled)
const sel = (skin, mode) => {
  const guard = mode === 'dark' ? ':not([data-theme="light"]):not([data-oled="on"])' : mode === 'oled' ? '[data-oled="on"]:not([data-theme="light"])' : '[data-theme="light"]';
  return [`html[data-ui="modern"][data-skin="${skin}"]${guard}`, `html[data-ui="modern"] .pv[data-skin="${skin}"]${guard}`].join(',\n');
};

let out = '/* GENERATED by docs/design/v10/tools/gen-modern-tokens.mjs: do not edit by hand. Values: experiments-design.md (fixed palette). */\n';
for (const mode of ['dark', 'oled', 'light'])
  for (const skin of SKINS) out += `/* ${skin} ${mode} */\n${sel(skin, mode)}{${block(skin, mode)}}\n`;

const FILE = new URL('../../../../css/modern.css', import.meta.url);
let css = fs.readFileSync(FILE, 'utf8');
const A = '/* GENERATED:start */', B = '/* GENERATED:end */';
const i = css.indexOf(A), j = css.indexOf(B);
if (i < 0 || j < 0) throw new Error('markers missing in css/modern.css');
fs.writeFileSync(FILE, css.slice(0, i + A.length) + '\n' + out + css.slice(j));
console.log(failures.length ? 'CONTRAST FAILURES:\n' + failures.join('\n') : 'all contrast checks pass');
console.log(`${SKINS.length * 3} skin/mode combinations checked`);
console.log(`wrote ${15} token blocks`);
