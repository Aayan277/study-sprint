# anki-holds-legacy.apkg: anki-sched-legacy.apkg (Biology: Mitochondria, Ribosome, Nucleus and a two-blank cloze) with its cards edited in place
# through sqlite, no Anki library needed. Usage: python3 make_apkg_holds.py <files folder>
#   Nucleus      suspended (queue -1)
#   Ribosome     buried by hand (queue -3)
#   Mitochondria in a filtered deck (did = the filtered deck, odid = Biology), and has Set due date rows and a rescheduled row after its last review
#   cloze blank 2 buried by Anki (queue -2)
import sys, os, json, zipfile, sqlite3, tempfile
out = sys.argv[1]
src = os.path.join(out, 'anki-sched-legacy.apkg')
with zipfile.ZipFile(src) as z: files = {i.filename: z.read(i.filename) for i in z.infolist()}
tmp = tempfile.mkdtemp(); path = os.path.join(tmp, 'c.db')
open(path, 'wb').write(files['collection.anki21'])
c = sqlite3.connect(path)
bio = c.execute("select did from cards limit 1").fetchone()[0]
by = lambda text: [cid for cid, flds, ord_ in c.execute("select c.id, n.flds, c.ord from cards c join notes n on n.id = c.nid") if flds.startswith(text)]
filtered = 1700000000001
decks = json.loads(c.execute('select decks from col').fetchone()[0])
decks[str(filtered)] = {**decks[str(bio)], 'id': filtered, 'name': 'Filtered Cram', 'dyn': 1}
c.execute('update col set decks = ?', (json.dumps(decks),))
(nucleus,), (ribosome,), (mito,) = by('Nucleus'), by('Ribosome'), by('Mitochondria')
c.execute('update cards set queue = -1 where id = ?', (nucleus,))
c.execute('update cards set queue = -3 where id = ?', (ribosome,))
c.execute('update cards set did = ?, odid = ? where id = ?', (filtered, bio, mito))
c.execute("update cards set queue = -2 where ord = 1 and nid in (select id from notes where flds like '%c2::%')")
last = c.execute('select max(id) from revlog where cid = ?', (mito,)).fetchone()[0]
rows = [(last + 3600000, 0, 20, 2500, 4),       # Set due date (a gap and a factor)
        (last + 7200000, 0, 0, 2500, 4),        # Set due date on a card with no gap: still not a Forget (a Forget has no factor)
        (last + 10800000, 0, 30, 2500, 5)]      # rescheduled
for id_, ease, ivl, factor, typ in rows:
    c.execute('insert into revlog (id,cid,usn,ease,ivl,lastIvl,factor,time,type) values (?,?,?,?,?,?,?,?,?)', (id_, mito, -1, ease, ivl, 8, factor, 0, typ))
c.commit(); c.close()
files['collection.anki21'] = open(path, 'rb').read()
with zipfile.ZipFile(os.path.join(out, 'anki-holds-legacy.apkg'), 'w', zipfile.ZIP_DEFLATED) as dst:
    for name, data in files.items(): dst.writestr(name, data)
