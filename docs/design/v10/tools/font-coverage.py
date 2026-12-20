# Glyph coverage of DM Sans (the V10 font) and the app's Geist subsets, per script range.
# Run: python3 -I docs/design/v10/tools/font-coverage.py <fonttools dir> <dm-sans.woff2> <fonts dir>
# (fontTools and brotli installed with: python3 -m pip install --target <dir> fonttools brotli)
import sys, os, glob, unicodedata, json
sys.path.insert(0, sys.argv[1])
from fontTools.ttLib import TTFont

dm_path, geist_dir = sys.argv[2], sys.argv[3]

def info(path):
    f = TTFont(path)
    cmap = set(f.getBestCmap() or {})
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in f['fvar'].axes] if 'fvar' in f else []
    name = f['name'].getDebugName(4)
    return cmap, axes, name, os.path.getsize(path), f['maxp'].numGlyphs

dm, dm_axes, dm_name, dm_size, dm_glyphs = info(dm_path)
geist, geist_files = set(), []
for p in sorted(glob.glob(os.path.join(geist_dir, 'geist-*.woff2'))):
    c, axes, name, size, n = info(p)
    geist |= c
    geist_files.append((os.path.basename(p), size, len(c), n, axes, name))

def assigned(lo, hi):
    return [c for c in range(lo, hi + 1) if unicodedata.category(chr(c)) not in ('Cn', 'Cs', 'Co', 'Cc')]

VIET = [0x102, 0x103, 0x110, 0x111, 0x128, 0x129, 0x168, 0x169, 0x1A0, 0x1A1, 0x1AF, 0x1B0, 0x300, 0x301, 0x303, 0x309, 0x323, 0x20AB] + list(range(0x1EA0, 0x1EFA))
MATHS = [ord(c) for c in '∑∫√≤≥≠±×÷→⇒∞∂∇αβγ']
CJK = [ord(c) for c in 'あいうえおカタカナ学習日本語中文汉字记忆卡片']
RANGES = [
    ('Basic Latin (printable)', assigned(0x20, 0x7E)),
    ('Latin-1 Supplement', assigned(0xA0, 0xFF)),
    ('Latin Extended-A', assigned(0x100, 0x17F)),
    ('Latin Extended-B', assigned(0x180, 0x24F)),
    ('Latin Extended Additional', assigned(0x1E00, 0x1EFF)),
    ('Vietnamese set', VIET),
    ('IPA Extensions', assigned(0x250, 0x2AF)),
    ('Greek and Coptic', assigned(0x370, 0x3FF)),
    ('Cyrillic', assigned(0x400, 0x4FF)),
    ('General Punctuation', assigned(0x2000, 0x206F)),
    ('Arrows', assigned(0x2190, 0x21FF)),
    ('Mathematical Operators', assigned(0x2200, 0x22FF)),
    ('Maths sample ∑∫√≤≥≠±×÷→⇒∞∂∇αβγ', MATHS),
    ('Japanese/Chinese sample', CJK),
]
rows = []
for name, cps in RANGES:
    d = sum(c in dm for c in cps); g = sum(c in geist for c in cps)
    miss_dm = ''.join(chr(c) for c in cps if c not in dm and name.startswith(('Maths', 'Japanese')))
    miss_g = ''.join(chr(c) for c in cps if c not in geist and name.startswith(('Maths', 'Japanese')))
    rows.append({'range': name, 'total': len(cps), 'dm': d, 'geist': g, 'dm_missing': miss_dm, 'geist_missing': miss_g})

print(json.dumps({
    'dm': {'file': os.path.basename(dm_path), 'name': dm_name, 'bytes': dm_size, 'codepoints': len(dm), 'glyphs': dm_glyphs, 'axes': dm_axes},
    'geist': {'files': [{'file': f, 'bytes': s, 'codepoints': c, 'glyphs': n, 'axes': a, 'name': nm} for f, s, c, n, a, nm in geist_files],
              'bytes': sum(f[1] for f in geist_files), 'codepoints': len(geist)},
    'rows': rows}, ensure_ascii=False, indent=1))
