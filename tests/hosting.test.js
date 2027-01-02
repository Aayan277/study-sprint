// What Vercel puts on the web (.vercelignore): everything the app loads, and nothing internal.
// .vercelignore follows the same rules as .gitignore, so git itself decides here which files are left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
const hidden = new Set(spawnSync('git', ['-c', 'core.excludesFile=.vercelignore', 'check-ignore', '--no-index', '--stdin'],
  { cwd: ROOT, encoding: 'utf8', input: files.join('\n') }).stdout.trim().split('\n'));
const served = new Set(files.filter(f => !hidden.has(f)));

test('every file the app loads is published', () => {
  const list = readFileSync(new URL('../sw.js', import.meta.url), 'utf8').match(/const CORE = \[([\s\S]*?)\];/)[1];
  const saved = [...list.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(f => f !== './');
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  const pictures = [...manifest.icons, ...manifest.screenshots].map(i => i.src);
  assert.ok(saved.length > 50 && pictures.length > 4);
  assert.deepEqual([...saved, ...pictures, 'sw.js', 'privacy.html', 'terms.html'].filter(f => !served.has(f)), []);
});

test('nothing internal is published', () => {
  const app = /^(js|css|fonts|icons|docs\/screenshots)\/|^(index|privacy|terms|anki-on-iphone|exam-flashcards)\.html$|^(robots\.txt|sitemap\.xml|manifest\.webmanifest|sw\.js|LICENSE|THIRD-PARTY-NOTICES\.md|vercel\.json)$/;
  assert.deepEqual([...served].filter(f => !app.test(f)), []);
});

test('every page in sitemap.xml is published, at the address it says, and links only to pages that exist', () => {
  const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const rewrites = new Map(JSON.parse(read('vercel.json')).rewrites.map(r => [r.source, r.destination.slice(1)]));
  const pages = [...read('sitemap.xml').matchAll(/<loc>https:\/\/studysprint\.ca(\/[^<]*)<\/loc>/g)].map(m => m[1]);
  assert.ok(pages.includes('/') && pages.length >= 5);
  assert.ok(read('robots.txt').includes('Sitemap: https://studysprint.ca/sitemap.xml'));
  for (const p of pages.filter(p => p !== '/')) {
    const file = rewrites.get(p);
    assert.ok(file && served.has(file), p);
    for (const [, href] of read(file).matchAll(/<a [^>]*href="([^":#]+)"/g)) {
      assert.ok(href === './' || rewrites.has('/' + href) || served.has(href), `${file} links to ${href}`);
    }
  }
  for (const p of ['/anki-on-iphone', '/exam-flashcards']) assert.ok(read(rewrites.get(p)).includes(`<link rel="canonical" href="https://studysprint.ca${p}">`), p);
});
