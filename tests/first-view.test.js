// index.html holds a copy of the welcome page (js/welcome-html.js) so a first visit shows it before the app has loaded.
// The two must be the same. To copy the page into index.html after changing it: npm run first-view
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });      // js/ui.js asks for it as it loads
globalThis.document ??= { addEventListener() {} };
globalThis.addEventListener ??= () => {};
const { pitchHTML } = await import('../js/welcome-html.js');

const FILE = new URL('../index.html', import.meta.url);
const COPY = /(<div id="firstView">)([\s\S]*?)(<\/div><\/main>)/;
const page = readFileSync(FILE, 'utf8');

if (process.argv.includes('--write')) writeFileSync(FILE, page.replace(COPY, (_, a, old, z) => a + pitchHTML() + '\n' + z));
else {
  test('the welcome page in index.html is the one the app draws', () => {
    assert.equal(page.match(COPY)?.[2].trim(), pitchHTML().trim());
  });
}
