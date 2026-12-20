// Compares two folders of screenshots, file by file, and prints the largest per-pixel difference for each pair.
//   node docs/design/v10/tools/pixel-diff.mjs <before dir> <after dir> [--glob original-*-1440x900-dark.png]
// "max" is the biggest difference of any channel (0 to 255); "pixels" counts pixels that differ at all; "bbox" is the box around them.
// Files are matched by name. A size mismatch is reported as such. Needs Playwright (the same copy the browser tests use); decoding runs in Chromium.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../../../../tests/browser/pw.mjs';

const [A, B] = process.argv.slice(2, 4).map(d => path.resolve(d));
const gi = process.argv.indexOf('--glob');
const glob = new RegExp('^' + (gi > 0 ? process.argv[gi + 1] : '*.png').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
const names = fs.readdirSync(A).filter(f => glob.test(f) && fs.existsSync(path.join(B, f))).sort();
const browser = await chromium.launch();
const page = await browser.newPage();
let worst = 0;
for (const f of names) {
  const [a, b] = [A, B].map(d => 'data:image/png;base64,' + fs.readFileSync(path.join(d, f)).toString('base64'));
  const r = await page.evaluate(async ([a, b]) => {
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [x, y] = await Promise.all([load(a), load(b)]);
    if (x.width !== y.width || x.height !== y.height) return { size: [x.width, x.height, y.width, y.height] };
    const px = img => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
    const p = px(x), q = px(y); let max = 0, n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let i = 0; i < p.length; i += 4) {
      const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]), Math.abs(p[i + 3] - q[i + 3]));
      if (d) { n++; if (d > max) max = d; const k = i / 4, px_ = k % x.width, py = (k / x.width) | 0; if (px_ < x0) x0 = px_; if (px_ > x1) x1 = px_; if (py < y0) y0 = py; if (py > y1) y1 = py; }
    }
    return { max, n, bbox: n ? [x0, y0, x1, y1] : null };
  }, [a, b]);
  if (r.size) console.log(`${f}: SIZE MISMATCH ${r.size.join(' ')}`); else { worst = Math.max(worst, r.max); console.log(`${f}: max ${r.max}, pixels ${r.n}${r.bbox ? ', bbox ' + r.bbox.join(',') : ''}`); }
}
console.log(`${names.length} pairs compared; largest difference ${worst}`);
await browser.close();
process.exit(worst ? 1 : 0);
