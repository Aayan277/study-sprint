# anki-media-missing.apkg: anki-media-legacy.apkg with two of its pictures taken out of the package ("heart diagram.png" and "extra.png"),
# so the cards still point at them. Plain zip work, no Anki library needed. Usage: python3 make_apkg_media_missing.py <files folder>
import sys, os, json, zipfile
out = sys.argv[1]
drop = {'heart diagram.png', 'extra.png'}
with zipfile.ZipFile(os.path.join(out, 'anki-media-legacy.apkg')) as src, zipfile.ZipFile(os.path.join(out, 'anki-media-missing.apkg'), 'w', zipfile.ZIP_DEFLATED) as dst:
    names = json.loads(src.read('media'))
    gone = {m for m, n in names.items() if n in drop}
    for item in src.infolist():
        if item.filename in gone: continue
        data = src.read(item.filename)
        if item.filename == 'media': data = json.dumps({m: n for m, n in names.items() if m not in gone}).encode()
        dst.writestr(item.filename, data)
