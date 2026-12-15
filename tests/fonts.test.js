// The app's font is served from fonts/ (privacy: Google Fonts would see every visitor's address). Run with: node tests/fonts.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const css = read('css/styles.css'), sw = read('sw.js');

test('every @font-face file exists, is a woff2, and is saved by the service worker', () => {
  const files = [...css.matchAll(/@font-face\{[^}]*url\(\.\.\/(fonts\/[^)]+)\)/g)].map(m => m[1]);
  assert.ok(files.length >= 5);
  for (const f of files) {
    assert.equal(fs.readFileSync(new URL('../' + f, import.meta.url)).subarray(0, 4).toString(), 'wOF2', f);
    assert.ok(sw.includes(`'${f}'`), f + ' is not in CORE in sw.js');
  }
  assert.ok(read('index.html').includes('href="fonts/geist-latin.woff2"'));
});

test('the Modern style\'s font (DM Sans) is one variable woff2 with a weight range, saved by the service worker, preloaded only under Modern', () => {
  const modern = read('css/modern.css');
  const face = modern.match(/@font-face\{[^}]*font-family:"DM Sans"[^}]*\}/)?.[0];
  assert.ok(face, 'no DM Sans @font-face in css/modern.css');
  assert.match(face, /font-weight:100 1000/);
  assert.match(face, /url\(\.\.\/fonts\/dm-sans\.woff2\)/);
  assert.equal(fs.readFileSync(new URL('../fonts/dm-sans.woff2', import.meta.url)).subarray(0, 4).toString(), 'wOF2');
  assert.ok(sw.includes("'fonts/dm-sans.woff2'") && sw.includes("'css/modern.css'") && !sw.includes('clinical'));
  // the stack: DM Sans first, Geist second (it still draws Latin Extended, Vietnamese and Cyrillic)
  assert.match(modern, /--f-ui:"DM Sans","Geist",system-ui,-apple-system,"Segoe UI",sans-serif/);
  const html = read('index.html');
  assert.ok(html.includes('href="fonts/dm-sans.woff2"') && html.includes("ui === 'modern'"));
  assert.ok(!/<link rel="preload"[^>]*geist/.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), 'a static Geist preload would load Geist under Modern too');
});

test('the licences travel with the fonts', () => {
  const ofl = read('fonts/OFL.txt');
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(ofl, /Geist Project Authors/);
  const dm = read('fonts/OFL-dm-sans.txt');
  assert.match(dm, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(dm, /DM Sans Project Authors/);
  assert.match(read('THIRD-PARTY-NOTICES.md'), /DM Sans[^\n]*OFL-dm-sans\.txt/);
});

test('nothing refers to Google Fonts any more', () => {
  for (const f of ['index.html', 'css/styles.css', 'css/modern.css', 'sw.js']) {
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(read(f).replace(/\/\/.*$/gm, '')), f);
  }
});
