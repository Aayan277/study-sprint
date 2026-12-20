# Aggregates the per-screen computed-style dumps into value tables (value -> count, screens, example element).
# usage: python3 -I summarize.py <dumpdir> [section ...]
import json, sys, os, re, collections
d = sys.argv[1]
want = set(sys.argv[2:])
screens = ['today', 'decks', 'deck', 'editor', 'import', 'review', 'answer', 'long', 'finish', 'play', 'stats', 'settings']
data = {s: json.load(open(os.path.join(d, s + '.json'))) for s in screens}

def table(name, keyfn, limit=60):
    if want and name not in want: return
    agg = collections.OrderedDict()
    for s in screens:
        for r in data[s]['rows']:
            for k in keyfn(r):
                if k is None: continue
                e = agg.setdefault(k, [0, set(), None])
                e[0] += 1; e[1].add(s)
                if e[2] is None: e[2] = (r['path'][-90:], r['text'][:30])
    print(f'\n### {name} ({len(agg)} distinct)')
    for k, (n, ss, ex) in sorted(agg.items(), key=lambda x: -x[1][0])[:limit]:
        print(f'{n:5d} | {k} | {len(ss)} screens: {",".join(sorted(ss, key=screens.index)) if len(ss) < 12 else "all"} | e.g. {ex[0]} "{ex[1]}"')

c = lambda r: r['css']
table('text-color', lambda r: [c(r)['color']] if r['text'] else [])
table('background-color', lambda r: [c(r)['background-color']] if c(r)['background-color'] != 'rgba(0, 0, 0, 0)' else [])
table('background-image', lambda r: [c(r)['background-image'][:220]] if c(r)['background-image'] != 'none' and 'url(' not in c(r)['background-image'] else [])
def borders(r):
    out = []
    for side in ('top', 'bottom', 'left'):
        w = c(r)[f'border-{side}-width']
        if w != '0px' and c(r)['border-top-style'] != 'none': out.append(f'{w} {c(r)[f"border-{side}-color"]}')
    return set(out)
table('border', borders)
table('radius', lambda r: [c(r)['border-radius']] if c(r)['border-radius'] != '0px' else [])
table('shadow', lambda r: [c(r)['box-shadow']] if c(r)['box-shadow'] != 'none' else [])
table('type', lambda r: [f"{c(r)['font-size']} / {c(r)['font-weight']} / ls {c(r)['letter-spacing']} / lh {c(r)['line-height']} / {c(r)['text-transform']}"] if r['text'] else [], 80)
table('family', lambda r: [c(r)['font-family']])
table('transition', lambda r: [c(r)['transition']] if c(r)['transition'] not in ('all 0s ease 0s', 'all') else [])
table('animation', lambda r: [c(r)['animation-name'] + ' ' + c(r)['animation-duration']] if c(r)['animation-name'] != 'none' else [])
def ctrl(r):
    t = r['tag']
    if t in ('button', 'input', 'select', 'textarea', 'summary', 'kbd'):
        cls = re.findall(r'^[a-z]+(?:#[\w-]+)?((?:\.[\w-]+)*)', r['path'].split(' > ')[-1])
        return [f"{t}{cls[0] if cls else ''} h={r['box'][3]} w={r['box'][2]} pad={c(r)['padding']} r={c(r)['border-radius']} fs={c(r)['font-size']}/{c(r)['font-weight']}"]
    return []
table('controls', ctrl, 120)
table('gap', lambda r: [f"{c(r)['display']} gap {c(r)['row-gap']}/{c(r)['column-gap']}"] if c(r)['row-gap'] not in ('normal',) or c(r)['column-gap'] != 'normal' else [], 40)
table('opacity', lambda r: [c(r)['opacity']] if c(r)['opacity'] != '1' else [])
table('backdrop', lambda r: [c(r)['backdrop-filter']] if c(r)['backdrop-filter'] != 'none' else [])
table('maxwidth', lambda r: [c(r)['max-width'] + ' ' + r['path'].split(' > ')[-1][:40]] if c(r)['max-width'] != 'none' else [])
