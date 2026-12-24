// Subdecks: a deck can sit inside another (deck.parentId; empty = top level), e.g. "Psych 101 › Unit 1".
// A parent includes everything inside it: its card list, Review, Play, Stats and Export cover its subdecks,
// its limits cap the whole group, and subdecks use its study options, exam date and read-aloud language
// unless they set their own. Pure functions, tested by tests/deck-tree.test.js.

const byId = decks => new Map(decks.map(d => [d.id, d]));

// The deck and the decks it sits inside, nearest first: [deck, parent, grandparent, …].
// (A missing or looping parent is treated as top level, so a broken link can't hang the app.)
export function ancestors(decks, id, map = byId(decks)) {
  const out = [], seen = new Set();
  for (let d = map.get(id); d && !seen.has(d.id); d = map.get(d.parentId)) { seen.add(d.id); out.push(d); }
  return out;
}
// Deck id → the ids of it and its ancestors (for limits that apply up the tree).
export function chainMap(decks) {
  const map = byId(decks);
  return new Map(decks.map(d => [d.id, ancestors(decks, d.id, map).map(a => a.id)]));
}

// Counts for every deck, each including its subdecks, in one pass: a card is looked at once and its numbers are added to its deck
// and every deck above it (chains: see chainMap). Same numbers as summarising each deck's own list of cards, without building those lists.
//   levelOf(card) -> 'new' | 'learning' | 'young' | 'mature'      hiddenOf(card) -> suspended or buried      dueOf(card, level) -> due today
export function summariesByDeck(decks, cards, chains, { levelOf, hiddenOf, dueOf }) {
  const out = new Map(decks.map(d => [d.id, { total: 0, due: 0, new: 0, learning: 0, young: 0, mature: 0, hidden: 0 }]));
  for (const c of cards) {
    const chain = chains.get(c.deckId);
    if (!chain) continue;
    const lvl = levelOf(c), hidden = hiddenOf(c), due = !hidden && lvl !== 'new' && dueOf(c, lvl);
    for (const id of chain) {
      const s = out.get(id);
      s.total++; s[lvl]++;
      if (hidden) s.hidden++; else if (due) s.due++;
    }
  }
  return out;
}

// Coverage follows the current schedule, including learning and relearning.
// Daily limits never shrink the denominator. Reserve 100% for a complete deck.
export function deckCoverage({ total, new: unseen }) {
  const seen = total - unseen;
  const width = total ? seen / total * 100 : 0;
  const percent = seen && width < 1 ? '<1' : String(unseen ? Math.min(99, Math.round(width)) : Math.round(width));
  return { seen, total, width, percent };
}

// The ids of a deck and everything inside it.
export function subtreeIds(decks, id) {
  const chains = chainMap(decks);
  return new Set(decks.filter(d => chains.get(d.id).includes(id)).map(d => d.id));
}

// "Psych 101 › Unit 1"
export const deckPath = (decks, id, sep = ' › ') => ancestors(decks, id).reverse().map(d => d.name).join(sep);

// All decks in tree order (each parent followed by what's inside it), with their depth (0 = top level).
// Siblings stay in the order given (e.g. by creation time).
export function treeOrder(decks) {
  const ids = new Set(decks.map(d => d.id));
  const kids = new Map();
  for (const d of decks) {
    const parent = d.parentId && ids.has(d.parentId) && !ancestors(decks, d.parentId).some(a => a.id === d.id) ? d.parentId : '';
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(d);
  }
  const out = [];
  const walk = (parent, depth) => (kids.get(parent) || []).forEach(d => { out.push({ deck: d, depth }); walk(d.id, depth + 1); });
  walk('', 0);
  return out;
}

// Can deck `id` be put inside `parentId`? Not inside itself or anything inside it.
export const canNest = (decks, id, parentId) => !parentId || !subtreeIds(decks, id).has(parentId);

// A deck with the settings it inherits filled in: its own if set, otherwise the nearest ancestor's.
//   options (study options), examDate, ttsLang, ttsAuto, soundAuto, typeAnswers (Review asks for the answer to be typed)
export function effectiveDeck(decks, id) {
  const chain = ancestors(decks, id);
  if (!chain.length) return null;
  const first = (key, has) => chain.find(d => has(d[key]))?.[key];
  return {
    ...chain[0],
    options: first('options', v => !!v) ?? null,
    examDate: first('examDate', v => !!v) ?? null,
    ttsLang: first('ttsLang', v => !!v) ?? '',
    ttsAuto: first('ttsAuto', v => typeof v === 'boolean') ?? false,
    soundAuto: first('soundAuto', v => typeof v === 'boolean') ?? true,         // sounds play by themselves unless a deck says false
    typeAnswers: first('typeAnswers', v => typeof v === 'boolean') ?? false     // type the answers (cards with their own typeIn aside)
  };
}

// An Anki-style name for a deck: "Psych 101::Unit 1".
export const ankiPath = (decks, id) => deckPath(decks, id, '::');

// Decks to pick from in a list (Move to deck, Import into, …): tree order, each named by its full path.
//   only  optional Set of deck ids to keep
export const deckChoices = (decks, only) =>
  treeOrder(decks).filter(x => !only || only.has(x.deck.id)).map(x => ({ id: x.deck.id, label: deckPath(decks, x.deck.id), depth: x.depth }));

// The rows of a searchable deck tree (the picker in deck-picker.js): [{ id, name, course, depth, context }] in tree order.
// With no search, every deck. With one, only the decks whose name or course code contains it (any case), plus the decks
// they sit inside, marked context: true, so you can see where each match lives.
export function deckTreeRows(decks, query = '') {
  const all = treeOrder(decks);
  const q = String(query).trim().toLowerCase();
  const row = ({ deck, depth }, context = false) => ({ id: deck.id, name: deck.name, course: deck.course || '', depth, context });
  if (!q) return all.map(x => row(x));
  const hit = new Set(all.filter(({ deck }) => `${deck.name} ${deck.course || ''}`.toLowerCase().includes(q)).map(x => x.deck.id));
  const keep = new Set(hit);
  for (const id of hit) for (const a of ancestors(decks, id)) keep.add(a.id);
  return all.filter(x => keep.has(x.deck.id)).map(x => row(x, !hit.has(x.deck.id)));
}

// Move selected branches as units. A checked child stays under a checked parent.
export function deckMove(decks, selected, parentId) {
  const chains = chainMap(decks);
  const blocked = new Set(decks.filter(d => chains.get(d.id).some(id => selected.has(id))).map(d => d.id));
  const roots = decks.filter(d => selected.has(d.id) && !blocked.has(d.parentId));
  const changes = roots.filter(d => (d.parentId || '') !== parentId).map(d => ({ ...d, parentId }));
  const invalid = parentId && (blocked.has(parentId) || !chains.has(parentId));
  // A new inherited exam can bring reviews forward. Only Edit deck handles that.
  const exam = !invalid && parentId && effectiveDeck(decks, parentId).examDate;
  const reschedules = exam && changes.some(d => !d.examDate && effectiveDeck(decks, d.id).examDate !== exam);
  return { blocked, roots, changes: invalid || reschedules ? [] : changes, reschedules: !!reschedules };
}
