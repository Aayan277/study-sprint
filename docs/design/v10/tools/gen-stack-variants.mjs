// Writes icons/v10/stack-<skin>.svg (ocean, forest, ember, rose) from the Violet reference icons/v10/stack.svg.
// Run from the repo root:  node docs/design/v10/tools/gen-stack-variants.mjs
// An SVG used as a CSS background cannot read the page's variables, so each skin gets its own file. Every colour keeps its lightness
// (so the shading and contrast of the artwork are unchanged) and takes the skin's hue (HERO_TONE in v10-palette.mjs); only chroma is eased.
// The shape, stars, orbits and bolt are copied as they are. The artwork is the project's own (THIRD-PARTY-NOTICES.md).
import fs from 'node:fs';
import { lch, fromLch, HERO_TONE } from './v10-palette.mjs';

const ART_CHROMA = { ocean: 0.8, forest: 0.6, ember: 0.75, rose: 0.9 };
const SRC = new URL('../../../../icons/v10/stack.svg', import.meta.url);
const svg = fs.readFileSync(SRC, 'utf8');
const expand = h => (h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h);
for (const [skin, tone] of Object.entries(HERO_TONE)) {
  const out = svg.replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g, m => { const [L, C] = lch(expand(m).toLowerCase()); return fromLch(L, C * ART_CHROMA[skin], tone.hue); });
  fs.writeFileSync(new URL(`../../../../icons/v10/stack-${skin}.svg`, import.meta.url), out);
  console.log('wrote icons/v10/stack-' + skin + '.svg');
}
