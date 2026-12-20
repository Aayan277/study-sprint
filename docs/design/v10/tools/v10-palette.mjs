// Throwaway. V10 tokens, skin derivation (OKLCH hue swap), WCAG contrast checks and an L-solver for fixes.
// Shared by the page (browser) and measure.mjs (node).

export const V10_DARK = {
  bg:'#0c101a', nav:'#131926', panelA:'#1b2333', panelB:'#161d2c', edge:'#303a50', line:'#293346',
  text:'#f6f7ff', text2:'#a0acc2', text3:'#9eaac1', muted:'#647189',
  accent:'#b4a6ff', new:'#57dbb7',
  dueText:'#d1c5ff', dueChip:'#9272ff@0.161', newText:'#85e4ca', newChip:'#43d6af@0.11',
  primaryA:'#8d7bff', primaryB:'#7058ed', primaryEdge:'#9b8bff@0.53', primaryShadow:'#4934aa', onPrimary:'#ffffff',
  outlineA:'#222b3d', outlineB:'#1b2332', outlineEdge:'#364156', outlineText:'#e3e8f4',
  heroA:'#302960', heroB:'#3e3490', heroC:'#292959', heroGlow:'#503da1', heroEdge:'#7566c3',
  heroText:'#ffffff', heroMeta:'#dddafc', eyebrow:'#d1caff', bright:'#faf9ff', brightText:'#372f78', brightShadow:'#b9b0f7',
  heroSecText:'#ffffff', heroSecBg:'#ffffff@0.055',
  navActive:'#c5baff', navActiveBg:'#8a77ff@0.125', navText:'#a5b1c7',
  barA:'#a397ff', barB:'#7057e4', weekNow:'#8875ff', ringFg:'#57dbb7', ringTrack:'#253044', weekDone:'#21443f', weekDoneFg:'#62ecc4',
  reader:'#1b2436', readerEdge:'#45506a', answerText:'#93efd5', tag:'#7fd8c4',
  flipA:'#4f4681', flipB:'#423a6e', flipEdge:'#7568ae', flipText:'#f5f3ff',
  gradeBg:'#1a2233', gradeEdge:'#3a435a', gradeLabel:'#f0f3fb', gradeSmall:'#a8b5cd',
  again:'#ff9099', hard:'#ffc475', good:'#69e4b8', easy:'#9fbaff', goodIconBg:'#70e1b9', goodIconFg:'#112f2b',
  focus:'#b4a6ff', heroFocus:'#b4a6ff', exam:'#eec080', quick:'#293249', quickFg:'#c2caff',
};

// nine.css ".black": pure black page, flat #0e1119 panels, flat #292350 hero.
export const OLED = {
  bg:'#000000', nav:'#000000', panelA:'#0e1119', panelB:'#0e1119', reader:'#0e1119', gradeBg:'#0e1119',
  heroA:'#292350', heroB:'#292350', heroC:'#292350', heroGlow:'#292350',
};

// Light A: mirrored tokens. Same structure, light surfaces, accent darkened for AA. Hero becomes a light tint.
export const LIGHT_A = {
  ...V10_DARK,
  bg:'#f6f7fb', nav:'#ffffff', panelA:'#ffffff', panelB:'#f9fafd', edge:'#dfe3ec', line:'#e7eaf1',
  text:'#111527', text2:'#535d73', text3:'#5d677d', muted:'#8a93a6',
  accent:'#5b46d9', new:'#0b7d5e',
  dueText:'#4a36c4', dueChip:'#6d5bf0@0.12', newText:'#0a6f53', newChip:'#1fb88a@0.13',
  primaryA:'#6f5bf0', primaryB:'#5b46d9', primaryEdge:'#4a36c4@0.5', primaryShadow:'#3f2fb0',
  outlineA:'#ffffff', outlineB:'#f6f7fb', outlineEdge:'#d4d9e4', outlineText:'#111527',
  heroA:'#f1eeff', heroB:'#e6e0ff', heroC:'#efecff', heroGlow:'#dcd3ff', heroEdge:'#c9bff3',
  heroText:'#1a1640', heroMeta:'#4b4575', eyebrow:'#5340cf', bright:'#5b46d9', brightText:'#ffffff', brightShadow:'#3f2fb0',
  heroSecText:'#3e2fb0', heroSecBg:'#ffffff@0.7',
  navActive:'#4a36c4', navActiveBg:'#6d5bf0@0.1', navText:'#535d73',
  barA:'#8c7bff', barB:'#6a55ec', weekNow:'#6d5bf0', ringFg:'#12a07a', ringTrack:'#e6e9f0', weekDone:'#dcf3ea', weekDoneFg:'#0a7a58',
  reader:'#ffffff', readerEdge:'#d8dde8', answerText:'#087556', tag:'#087556',
  flipA:'#ece8ff', flipB:'#e1dbff', flipEdge:'#b9adf2', flipText:'#2e2480',
  gradeBg:'#ffffff', gradeEdge:'#dadfea', gradeLabel:'#111527', gradeSmall:'#535d73',
  again:'#c0264a', hard:'#94570a', good:'#0a7a58', easy:'#2a5fc4', goodIconBg:'#0f8a64', goodIconFg:'#ffffff',
  focus:'#5b46d9', heroFocus:'#5b46d9', exam:'#8f5300', quick:'#eeebff', quickFg:'#4a36c4',
};

// Light B: "lavender dusk". Lavender-tinted surfaces; keeps V10's dark violet hero and the Soft Violet A reveal button.
export const LIGHT_B = {
  ...LIGHT_A,
  bg:'#ece9f6', nav:'#f7f5fd', panelA:'#fcfbff', panelB:'#f4f1fd', edge:'#d6cfee', line:'#e2ddf2',
  text:'#17132e', text2:'#57506f', text3:'#5f5878', muted:'#8d87a3',
  accent:'#5a43d4', dueText:'#4630c2', dueChip:'#7b62f5@0.14', newChip:'#1fb88a@0.14',
  outlineA:'#fcfbff', outlineB:'#f1eefb', outlineEdge:'#d3cbec', outlineText:'#17132e',
  heroA:V10_DARK.heroA, heroB:V10_DARK.heroB, heroC:V10_DARK.heroC, heroGlow:V10_DARK.heroGlow, heroEdge:'#5b4db0',
  heroText:'#ffffff', heroMeta:'#dddafc', eyebrow:'#d1caff', bright:'#faf9ff', brightText:'#372f78', brightShadow:'#b9b0f7',
  heroSecText:'#ffffff', heroSecBg:'#ffffff@0.055',
  navActive:'#4630c2', navActiveBg:'#7b62f5@0.12', navText:'#57506f',
  barA:'#9a88ff', barB:'#6a52e6', weekNow:'#7b62f5', ringTrack:'#e2ddf2',
  reader:'#fdfcff', readerEdge:'#d3cbee',
  flipA:V10_DARK.flipA, flipB:V10_DARK.flipB, flipEdge:V10_DARK.flipEdge, flipText:V10_DARK.flipText,
  gradeBg:'#fdfcff', gradeEdge:'#d6cfee', gradeLabel:'#17132e', gradeSmall:'#57506f',
  focus:'#5a43d4', heroFocus:'#5a43d4', quick:'#ece7ff', quickFg:'#4630c2',
};

// The app's skins (css/styles.css dark --accent). neon/onyx/kuro are legacy names: js/themes.js maps them to
// violet + dark (+ OLED for onyx/kuro), so they are covered by "violet dark" and "violet oled".
export const SKINS = { violet:'#8F80FF', ocean:'#22C4E0', forest:'#69D16F', ember:'#FF8A3D', rose:'#EE6AC4' };
export const MODES = ['dark', 'oled', 'lightA', 'lightB'];

// Tokens that carry the accent. Everything else (surfaces, text, mint New, ratings) is kept from V10.
export const ACCENT_KEYS = ['accent','dueText','dueChip','primaryA','primaryB','primaryEdge','primaryShadow',
  'heroA','heroB','heroC','heroGlow','heroEdge','heroMeta','eyebrow','bright','brightText','brightShadow','heroSecText',
  'navActive','navActiveBg','barA','barB','weekNow','flipA','flipB','flipEdge','flipText','focus','heroFocus','quickFg','quick'];

// ---------- colour math ----------
const toLin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.sign(c) * Math.abs(c) ** (1 / 2.4) - 0.055);
export const parse = v => { const [h, a] = v.split('@'); return { rgb: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), a: a ? +a : 1 }; };
const hex = rgb => '#' + rgb.map(c => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
function oklab(rgb) {
  const [r, g, b] = rgb.map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function fromOklab([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(fromLin);
}
export const lch = h => { const [L, a, b] = oklab(parse(h).rgb); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360]; };
const inGamut = rgb => rgb.every(c => c >= -0.0005 && c <= 1.0005);
export function fromLch(L, C, H) {
  const at = c => fromOklab([L, c * Math.cos(H * Math.PI / 180), c * Math.sin(H * Math.PI / 180)]);
  if (inGamut(at(C))) return hex(at(C));
  let lo = 0, hi = C;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid; }
  return hex(at(lo));
}
const withAlpha = (h, a) => (a < 1 ? `${h}@${a}` : h);
function rotate(v, dh) { const { a } = parse(v); const [L, C, H] = lch(v.split('@')[0]); return withAlpha(fromLch(L, C, (H + dh + 360) % 360), a); }
function setL(v, L) { const { a } = parse(v); const [, C, H] = lch(v.split('@')[0]); return withAlpha(fromLch(L, C, H), a); }

export const lum = h => { const [r, g, b] = parse(h).rgb.map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (f, b) => { const [x, y] = [lum(f), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export function over(top, base) { const t = parse(top), b = parse(base); return hex(t.rgb.map((c, i) => c * t.a + b.rgb[i] * (1 - t.a))); }
export const css = v => { const { rgb, a } = parse(v); return a < 1 ? `rgb(${rgb.map(c => Math.round(c * 255)).join(' ')} / ${a})` : v.split('@')[0]; };
export const hueGap = (x, y) => { const d = Math.abs(lch(x)[2] - lch(y)[2]) % 360; return Math.min(d, 360 - d); };

// ---------- derivation ----------
const BASE = { dark: V10_DARK, oled: { ...V10_DARK, ...OLED }, lightA: LIGHT_A, lightB: LIGHT_B };
// Hero and "Show answer" surfaces per skin: a deep, calmer tone instead of the accent hue at violet's chroma.
// hue = OKLCH hue of the surface (Ocean deep navy, Forest dark pine, Ember burnt umber, Rose deep plum); c = chroma multiplier
// (Forest is the lowest: a big green block shouts). Lightness is kept, so contrast stays as designed. Violet is the reference and is untouched.
// l = lightness multiplier for the hero surfaces only (Ocean's hero was a bright azure block: deep navy is darker; the lettering keeps its lightness).
export const HERO_TONE = { ocean: { hue: 250, c: 0.62, l: 0.74 }, forest: { hue: 160, c: 0.36, l: 0.86 }, ember: { hue: 50, c: 0.56, l: 0.88 }, rose: { hue: 350, c: 0.72, l: 1 } };
// The solid accent (primary button, forecast bars, rail, week mark, link accent) is eased too: a kelly green or an electric cyan on every control is loud.
// Lightness is kept, so every contrast check is unchanged; c = chroma multiplier, hue (optional) = where it moves (Forest toward sage and mint).
// Violet and Rose are the references and are untouched.
export const SOLID_TONE = { ocean: { c: 0.78 }, forest: { c: 0.5, hue: 152 }, ember: { c: 0.72 } };
export const SOLID_KEYS = ['accent','primaryA','primaryB','primaryEdge','primaryShadow','barA','barB','weekNow'];
// Surfaces take the tone's hue and reduced chroma; the lettering and edges keep their lightness and take the hue only.
export const HERO_SURFACE_KEYS = ['heroA','heroB','heroC','heroGlow','heroEdge','flipA','flipB','flipEdge'];
export const HERO_INK_KEYS = ['heroMeta','eyebrow','bright','brightText','brightShadow','heroSecText','flipText'];
function retone(v, hue, cMul, lMul = 1) { const { a } = parse(v); const [L, C] = lch(v.split('@')[0]); return withAlpha(fromLch(L * lMul, C * cMul, hue), a); }
export function derive(skin, mode) {
  const dh = lch(SKINS[skin])[2] - lch(SKINS.violet)[2];
  const t = { ...BASE[mode] };
  if (skin !== 'violet') {
    for (const k of ACCENT_KEYS) t[k] = rotate(t[k], dh);
    const h = HERO_TONE[skin];
    // OLED hero is the flat #292350; light mode's Show answer button is the same dark violet, so every mode gets the tone
    for (const k of HERO_SURFACE_KEYS) t[k] = retone(BASE[mode][k], h.hue, h.c, h.l);
    for (const k of HERO_INK_KEYS) t[k] = retone(BASE[mode][k], h.hue, 1);
    const sol = SOLID_TONE[skin];
    if (sol) for (const k of SOLID_KEYS) { const [, , H] = lch(t[k].split('@')[0]); t[k] = retone(t[k], sol.hue ?? H, sol.c); }
  }
  return t;
}

// ---------- checks ----------
// fg/bg are token keys; bg lists every stop the fg can sit on (worst case wins). bgOver composites a translucent chip.
// fix = which token the solver may move (along lightness only, hue and chroma kept).
export const CHECKS = [
  { id: 'body', label: 'Body text on canvas/panel', fg: 'text', bg: ['bg', 'panelA', 'panelB'], min: 4.5, fix: 'text' },
  { id: 'text2', label: 'Secondary text on canvas/panel', fg: 'text2', bg: ['bg', 'panelA', 'panelB'], min: 4.5, fix: 'text2' },
  { id: 'accentText', label: 'Accent text (link) on panel', fg: 'accent', bg: ['panelA', 'panelB'], min: 4.5, fix: 'accent' },
  { id: 'due', label: 'Due count on its chip', fg: 'dueText', bg: ['panelA', 'panelB'], chip: 'dueChip', min: 4.5, fix: 'dueText' },
  { id: 'new', label: 'New count on its chip', fg: 'newText', bg: ['panelA', 'panelB'], chip: 'newChip', min: 4.5, fix: 'newText' },
  { id: 'primary', label: 'Primary button text', fg: 'onPrimary', bg: ['primaryA', 'primaryB'], min: 4.5, fix: ['primaryA', 'primaryB'] },
  { id: 'heroTitle', label: 'Hero meta text on hero', fg: 'heroMeta', bg: ['heroA', 'heroB', 'heroC', 'heroGlow'], min: 4.5, fix: 'heroMeta' },
  { id: 'eyebrow', label: 'Hero eyebrow (12px) on hero', fg: 'eyebrow', bg: ['heroA', 'heroB', 'heroC', 'heroGlow'], min: 4.5, fix: 'eyebrow' },
  { id: 'bright', label: 'Hero CTA text (Review now)', fg: 'brightText', bg: ['bright'], min: 4.5, fix: 'brightText' },
  { id: 'heroSec', label: 'Hero secondary (Learn new)', fg: 'heroSecText', bg: ['heroA', 'heroB', 'heroC', 'heroGlow'], chip: 'heroSecBg', min: 4.5, fix: 'heroSecText' },
  { id: 'flip', label: 'Show answer text', fg: 'flipText', bg: ['flipA', 'flipB'], min: 4.5, fix: 'flipText' },
  { id: 'gradeLabel', label: 'Rating label on rating button', fg: 'gradeLabel', bg: ['gradeBg'], min: 4.5, fix: 'gradeLabel' },
  { id: 'gradeSmall', label: 'Rating interval on rating button', fg: 'gradeSmall', bg: ['gradeBg'], min: 4.5, fix: 'gradeSmall' },
  { id: 'gradeTone', label: 'Rating icon (Again/Hard/Easy) vs button', fg: ['again', 'hard', 'easy'], bg: ['gradeBg'], min: 3, fix: null, ui: true },
  { id: 'navActive', label: 'Active nav label', fg: 'navActive', bg: ['nav'], chip: 'navActiveBg', min: 4.5, fix: 'navActive' },
  { id: 'focusBg', label: 'Focus ring vs canvas/panel', fg: 'focus', bg: ['bg', 'panelA', 'panelB'], min: 3, fix: 'focus', ui: true },
  { id: 'focusHero', label: 'Focus ring vs hero', fg: 'heroFocus', bg: ['heroA', 'heroB', 'heroC'], min: 3, fix: 'heroFocus', ui: true },
  { id: 'bars', label: 'Forecast bar vs panel', fg: ['barA', 'barB'], bg: ['panelA', 'panelB'], min: 3, fix: ['barA', 'barB'], ui: true },
];

export function runCheck(t, c) {
  const fgs = [].concat(c.fg), bgs = c.bg.map(k => (c.chip ? over(t[c.chip], t[k]) : t[k]));
  let worst = Infinity, at = '';
  for (const f of fgs) for (let i = 0; i < bgs.length; i++) { const r = ratio(t[f], bgs[i]); if (r < worst) { worst = r; at = `${f} on ${c.bg[i]}`; } }
  return { id: c.id, label: c.label, ratio: worst, at, min: c.min, pass: worst >= c.min - 1e-9, ui: !!c.ui };
}
export const measure = t => CHECKS.map(c => runCheck(t, c));

// Distinctness (not WCAG): Due vs New chips, accent vs rating tones.
export function distinct(t) {
  return {
    dueVsNew: hueGap(t.dueText, t.newText),
    accentVsAgain: hueGap(t.accent, t.again), accentVsHard: hueGap(t.accent, t.hard),
    accentVsGood: hueGap(t.accent, t.good), accentVsEasy: hueGap(t.accent, t.easy),
  };
}

// L-solver: for each failing check, move its fix token(s) along OKLCH lightness, the smallest step that passes (+0.1 headroom).
export function fix(t0) {
  const t = { ...t0 }, changes = [];
  for (const c of CHECKS) {
    if (!c.fix || runCheck(t, c).pass) continue;
    const keys = [].concat(c.fix);
    const base = keys.map(k => lch(t[k].split('@')[0])[0]);
    // which way: if fg is the token we move, go away from the bg; if bg tokens move, go away from fg.
    const movingFg = [].concat(c.fg).some(f => keys.includes(f));
    const ref = movingFg ? (c.chip ? over(t[c.chip], t[c.bg[0]]) : t[c.bg[0]]) : t[[].concat(c.fg)[0]];
    const refL = lch(ref)[0];
    const dir = base[0] >= refL ? 1 : -1;
    let ok = null;
    for (let step = 0.005; step <= 0.6; step += 0.005) {
      const trial = { ...t };
      keys.forEach((k, i) => { trial[k] = setL(t[k], Math.min(0.99, Math.max(0.05, base[i] + dir * step))); });
      const r = runCheck(trial, c).ratio;
      if (r >= c.min + 0.1) { ok = trial; break; }
    }
    if (ok) { keys.forEach(k => changes.push({ check: c.id, key: k, from: t[k], to: ok[k] })); Object.assign(t, ok); }
    else changes.push({ check: c.id, key: keys.join('+'), from: '-', to: 'UNSOLVED' });
  }
  return { tokens: t, changes };
}

// Structural fix for hue collisions, decided per skin (same in every mode): if the skin's accent hue is within
// 45 deg of V10's mint, Due (accent) and New (mint) read as one colour, so New takes V10 violet instead.
export const MINT = '#57dbb7';
export const newCollides = skin => hueGap(SKINS[skin], MINT) < 45;
export function fixHues(t, mode, skin) {
  const out = { ...t }, changes = [];
  if (!newCollides(skin)) return { tokens: out, changes };
  const v = derive('violet', mode);
  for (const [k, from] of [['newText', 'dueText'], ['newChip', 'dueChip'], ['new', 'accent']]) { changes.push({ check: 'dueVsNew', key: k, from: t[k], to: v[from] }); out[k] = v[from]; }
  return { tokens: out, changes };
}

export function palette(skin, mode, fixed) {
  let t = derive(skin, mode), changes = [];
  if (fixed) { const h = fixHues(t, mode, skin); const f = fix(h.tokens); t = f.tokens; changes = [...h.changes, ...f.changes]; }
  return { skin, mode, tokens: t, changes };
}

export function cssVars(t) { return Object.entries(t).map(([k, v]) => `--${k}:${css(v)}`).join(';'); }
