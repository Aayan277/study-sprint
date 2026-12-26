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
  const app = /^(js|css|fonts|icons|docs\/screenshots)\/|^(index|privacy|terms)\.html$|^(manifest\.webmanifest|sw\.js|LICENSE|THIRD-PARTY-NOTICES\.md|vercel\.json)$/;
  assert.deepEqual([...served].filter(f => !app.test(f)), []);
});
