#!/usr/bin/env node
// Net for the V10 feature map: scans index.html and js/*.js for user-facing surfaces and writes
// docs/design/v10/inventory-raw.json. Regex heuristics, not a parser: it over-collects on purpose.
// Run from anywhere: node docs/design/v10/tools/inventory.mjs [--summary]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT = join(ROOT, 'docs', 'design', 'v10', 'inventory-raw.json');
const files = ['index.html', ...readdirSync(join(ROOT, 'js')).filter(f => /\.(js|html)$/.test(f)).sort().map(f => 'js/' + f)];
const testFiles = [
  ...readdirSync(join(ROOT, 'tests')).filter(f => f.endsWith('.test.js')).map(f => 'tests/' + f),
  ...readdirSync(join(ROOT, 'tests', 'browser')).filter(f => /^e2e.*\.mjs$/.test(f)).map(f => 'tests/browser/' + f)
].sort();

const text = s => s
  .replace(/\$\{icon\([^}]*\)\}/g, '').replace(/\$\{keyHint\([^}]*\)\}/g, '')
  .replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<kbd[^>]*>[^<]*<\/kbd>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/\$\{[^}]*\}/g, '…').replace(/&nbsp;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();
const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
const dataAttrs = tag => [...tag.matchAll(/\s(data-[a-z-]+)(?:="([^"]*)")?/g)].map(m => m[2] ? `${m[1]}=${m[2]}` : m[1]);

const out = { generatedAt: new Date().toISOString(), files: files.length, routes: [], hashLinks: {}, sheets: [], headings: [],
  buttons: [], links: [], clicks: [], keydownHandlers: [], keys: {}, settings: { defaults: [], written: {}, localStorage: {} },
  states: [], clinical: [], tests: testFiles };

for (const file of files) {
  const src = readFileSync(join(ROOT, file), 'utf8');
  const lines = src.split('\n');
  const at = i => `${file}:${i + 1}`;
  const lineOf = idx => src.slice(0, idx).split('\n').length - 1;

  // Routes: the ROUTES table in js/app.js.
  if (file === 'js/app.js') {
    const start = lines.findIndex(l => /^const ROUTES = \{/.test(l));
    for (let i = start + 1; i < lines.length && !/^\};/.test(lines[i]); i++) {
      const m = lines[i].match(/^\s+(\w+):/);
      if (m) out.routes.push({ name: m[1], at: at(i) });
    }
  }
  // Settings defaults: DEFAULT_SETTINGS in js/db.js.
  if (file === 'js/db.js') {
    const start = lines.findIndex(l => /^export const DEFAULT_SETTINGS = \{/.test(l));
    for (let i = start + 1; i < lines.length && !/^\};/.test(lines[i]); i++) {
      const m = lines[i].match(/^\s+(\w+):\s*(.+?),?\s*(?:\/\/\s*(.*))?$/);
      if (m) out.settings.defaults.push({ key: m[1], default: m[2].replace(/,\s*$/, '').slice(0, 80), note: (m[3] || '').slice(0, 160), at: at(i) });
    }
  }

  lines.forEach((l, i) => {
    for (const m of l.matchAll(/#\/([a-z]+)(?:\/([a-z-]+))?/g)) (out.hashLinks[m[0]] ??= []).push(at(i));
    for (const m of l.matchAll(/id="sheetTitle"[^>]*>(.*?)<\/h2>/g)) out.sheets.push({ title: text(m[1]), at: at(i) });
    for (const m of l.matchAll(/<(h[1-3]|summary|legend)(\s[^>]*)?>(.*?)<\/\1>/g)) {
      if (!/sheetTitle/.test(m[2] || '')) out.headings.push({ tag: m[1], text: text(m[3]), id: attr(m[2] || '', 'id'), at: at(i) });
    }
    for (const m of l.matchAll(/<button(\s[^>]*)?>(.*?)<\/button>/g)) {
      const tag = m[1] || '';
      out.buttons.push({ label: text(m[2]) || attr(tag, 'aria-label') || attr(tag, 'title') || '', id: attr(tag, 'id'), aria: attr(tag, 'aria-label'),
        data: dataAttrs(tag), keys: attr(tag, 'aria-keyshortcuts'), at: at(i) });
    }
    for (const m of l.matchAll(/<a(\s[^>]*href="(#\/[^"]*)"[^>]*)>(.*?)<\/a>/g)) out.links.push({ href: m[2], label: text(m[3]) || attr(m[1], 'aria-label') || '', at: at(i) });
    if (/addEventListener\('click'|\.onclick\s*=/.test(l)) {
      const tgt = (l.match(/\$\('([^']+)'\)[^;]*?(?:addEventListener\('click'|\.onclick)/) || l.match(/querySelector(?:All)?\('([^']+)'\)/) || l.match(/(\w+)\.(?:addEventListener\('click'|onclick)/) || [])[1];
      const sel = [...l.matchAll(/closest\('([^']+)'\)/g)].map(m => m[1]);
      out.clicks.push({ target: tgt || '?', delegates: sel, at: at(i) });
    }
    if (/addEventListener\('keydown'|onkeydown/.test(l)) out.keydownHandlers.push({ at: at(i), code: l.trim().slice(0, 140) });
    if (/\b(?:e|ev|event)\.(?:key|code)\b|\bk\s*===/.test(l)) {
      const found = [...l.matchAll(/\b(?:key|code|k)\s*(?:===|==|!==)\s*'([^']+)'|\['([^'\]]{1,10})'(?:,\s*'[^']+')*\]\.includes\((?:e|ev)\.key|\/\^\[([^\]]+)\]\$\/\.test\((?:e|ev)\.key|(?:^|[{,]\s*)'?([^\s':,{}]{1,2})'?:\s*'\[data-[^']+'/g)]
        .map(m => m[1] || m[2] || (m[3] && `[${m[3]}]`) || m[4]).filter(k => k && (k.length <= 5 || /^(Enter|Escape|Arrow\w+|Home|End|Tab|Delete|Backspace|Space|Key\w|PageUp|PageDown)$/.test(k)));
      for (const k of found) (out.keys[k] ??= []).includes(at(i)) || out.keys[k].push(at(i));
    }
    for (const m of l.matchAll(/setSetting\('([^']+)'/g)) (out.settings.written[m[1]] ??= []).push(at(i));
    for (const m of l.matchAll(/localStorage\.(?:get|set|remove)Item\('([^']+)'/g)) (out.settings.localStorage[m[1]] ??= []).push(at(i));
    const st = l.match(/class="(?:[^"]*\s)?(empty|err|error|loading|load-fail|offline|warn|notice)(?:\s[^"]*)?"[^>]*>(.{0,140})/);
    if (st) out.states.push({ kind: st[1], text: text(st[2]).slice(0, 100), at: at(i) });
    const ts = l.match(/\btoast\(\s*[`'"]([^`'"]{3,120})/);
    if (ts) out.states.push({ kind: 'toast', text: text(ts[1]), at: at(i) });
    const ld = l.match(/[`'">]((?:Loading|Couldn[’']t|Can[’']t|Something went wrong|Offline|No [a-z]+ yet|Nothing to)[^`'"<]{0,90})/);
    if (ld && !st) out.states.push({ kind: 'message', text: text(ld[1]), at: at(i) });
    if (/clinical/i.test(l)) out.clinical.push({ at: at(i), code: l.trim().slice(0, 180) });
  });
}

// Which test files mention a word: used by the curator to look up behaviour tests.
out.testIndex = Object.fromEntries(testFiles.map(f => [f, readFileSync(join(ROOT, f), 'utf8').length]));
const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v]));
counts.settingsDefaults = out.settings.defaults.length;
out.counts = counts;
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${relative(ROOT, OUT)}`, JSON.stringify(counts));
