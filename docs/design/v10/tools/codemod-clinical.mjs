// Moves css/styles.css from the removed Clinical style to Modern:
//   :root:not([data-ui="clinical"])  ->  :root:not([data-ui="modern"])   (the Original-only guards)
//   :root[data-ui="clinical"] .x     ->  :root[data-ui="modern"] .x       (the few "not Original" companion rules)
// Both are the one attribute test [data-ui="clinical"], so it is one replacement; the two counts are reported separately.
// Run from the repo root:  node docs/design/v10/tools/codemod-clinical.mjs [--check]
// With --check nothing is written; it prints what is left and exits 1 if any [data-ui="clinical"] remains.
import fs from 'node:fs';
const FILE = new URL('../../../../css/styles.css', import.meta.url);
const css = fs.readFileSync(FILE, 'utf8');
const NOT = /:not\(\[data-ui="clinical"\]\)/g, ANY = /\[data-ui="clinical"\]/g;
const count = (re, s) => (s.match(re) || []).length;
const lines = (re, s) => s.split('\n').filter(l => count(re, l)).length;
const before = { all: count(ANY, css), not: count(NOT, css), notLines: lines(NOT, css) };
if (process.argv.includes('--check')) { console.log(`[data-ui="clinical"] left: ${before.all}`); process.exit(before.all ? 1 : 0); }
const out = css.replace(ANY, '[data-ui="modern"]');
fs.writeFileSync(FILE, out);
console.log(`changed ${before.all} selectors: ${before.not} ":not(...)" guards on ${before.notLines} lines, ${before.all - before.not} plain companion rules`);
console.log(`left: ${count(ANY, out)} clinical, ${count(/\[data-ui="modern"\]/g, out)} modern in total`);
