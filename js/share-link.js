// A deck shared with a link: the pure parts, tested by tests/share-link.test.js.
//   packDeck    the deck and its subdecks → the plain copy that goes to the server (text only, no progress)
//   readShared  that copy → new decks and cards for the person who opened the link
// The copy comes from someone else, so readShared trusts nothing in it: it picks the fields it knows and checks each one.
//
// The copy: { v: 1, name, decks: [{ name, color, parent, typed }], cards: [{ d, front, back, … }] }
//   decks[0] is the shared deck; parent is a place in the list; d is the card's deck. Cards of one note share a number, `note`.
// Pictures and sounds are not in version 1. A later version that adds them must raise v, so older apps say "update" and don't show half a card.

import { isPair, loneIds, unpaired } from './reverse.js';
import { cleanAccept } from './card-checks.js';
import { cleanFields } from './note-fields.js';
import { effectiveDeck } from './deck-tree.js';

export const VERSION = 1;
export const MAX_CARDS = 5000;            // both limits are also in supabase/share.sql (which allows a little more: it counts the spaces too)
export const MAX_BYTES = 1000000;
const MAX_TEXT = 60000, MAX_NAME = 120, MAX_DECKS = 500;
const MAX_CARD_BYTES = 60000;             // as MAX_ROW_BYTES in quota.js: a bigger card could never sync

// ---------- the link ----------
const ID = /^[0-9a-f]{32}$/;
export const isLinkId = id => ID.test(String(id || ''));
// Always the app's own address, also when the link is made in a copy of the app somewhere else (the tests run on localhost).
export const linkFor = (id, loc = location) =>
  `${/^(localhost|127\.0\.0\.1)$/.test(loc.hostname) ? loc.origin + loc.pathname : 'https://studysprint.ca/'}#/shared/${id}`;

// ---------- making the copy ----------
const text = v => (typeof v === 'string' ? v : '');
// The server refuses text holding half an emoji (what a cut in the middle of one leaves) or a NUL character, and one such card
// would stop everything from syncing. So both are taken out of every text, also inside lists and objects.
const clean = v => (typeof v === 'string' ? v.replace(/[\uD800-\uDFFF]/gu, '').replaceAll('\0', '')      // (with the u flag only a half on its own matches)
  : Array.isArray(v) ? v.map(clean)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);
const bytesOf = v => new TextEncoder().encode(JSON.stringify(v)).length;

// Can this card be learned without its pictures and sounds? Not one made from a picture or with a picture in the question,
// nor one with a side that has no words.
export const worksAsText = c => !c.occlusion && !c.frontImage && !!text(c.front).trim() && !!text(c.back).trim();

// Returns { data, count, left, stripped, tooBig }: left = cards left out, stripped = did any card that is in lose a picture or sound?
//   decks  every deck     cards  the cards of `deck` and its subdecks
export function packDeck(deck, decks, cards) {
  // The shared deck first, then what is inside it, each after its parent.
  const order = [deck], place = new Map([[deck.id, 0]]);
  for (let i = 0; i < order.length; i++) {
    for (const d of decks) if (d.parentId === order[i].id && !place.has(d.id)) { place.set(d.id, order.length); order.push(d); }
  }
  let kept = cards.filter(c => place.has(c.deckId) && worksAsText(c)).sort((a, b) => a.created - b.created);
  const lone = loneIds(kept);                       // one of a two-way pair was left out: the other is an ordinary card
  kept = kept.map(c => (lone.has(c.id) ? unpaired(c) : c));
  const notes = new Map();
  const noteNumber = id => { if (!notes.has(id)) notes.set(id, notes.size); return notes.get(id); };
  const out = kept.map(c => {
    const o = { d: place.get(c.deckId), front: c.front, back: c.back };
    const tags = (c.tags || []).filter(t => t !== 'leech');
    if (tags.length) o.tags = tags;
    if (c.noteExtra) o.noteExtra = c.noteExtra;
    if (c.acceptAnswers?.length) o.acceptAnswers = c.acceptAnswers;
    if (typeof c.typeIn === 'boolean') o.typeIn = c.typeIn;
    if (c.noteFields?.length) o.noteFields = c.noteFields.map(f => ({ name: f.name, text: f.text }));
    if (c.noteId) {
      o.note = noteNumber(c.noteId);
      if (c.noteText !== undefined) o.noteText = c.noteText;
      if (c.cloze !== undefined) o.cloze = c.cloze;
      if (c.reverse) o.reverse = true;
      if (c.templateOrd !== undefined) o.templateOrd = c.templateOrd;
    }
    return o;
  });
  // Typing mode can come from a deck above the shared one, which isn't in the copy: the shared deck gets it itself.
  const typed = d => (d === deck && effectiveDeck(decks, d.id)?.typeAnswers ? true : d.typeAnswers);
  const data = clean({
    v: VERSION, name: deck.name,
    decks: order.map((d, i) => ({ name: d.name, color: d.color, ...(i ? { parent: place.get(d.parentId) } : {}), ...(typeof typed(d) === 'boolean' ? { typed: typed(d) } : {}) })),
    cards: out
  });
  return {
    data, count: out.length, left: cards.length - out.length,
    stripped: kept.some(c => c.backImage || c.frontSounds?.length || c.backSounds?.length),
    tooBig: out.length > MAX_CARDS || order.length > MAX_DECKS || bytesOf(data) > MAX_BYTES
  };
}

// ---------- opening one ----------
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = v => text(v).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
const count = v => Number.isInteger(v) && v >= 0;

// Returns { name, decks, cards } ready for db.addImport (new ids, so a second copy never mixes with the first), { newer: true }
// when a newer version of the app made it, or null when it isn't a deck.
export function readShared(data, newId, now = Date.now()) {
  if (!plain(data)) return null;
  if (count(data.v) && data.v > VERSION) return { newer: true };
  if (data.v !== VERSION || !Array.isArray(data.cards) || !Array.isArray(data.decks) || !plain(data.decks[0])) return null;
  const decks = data.decks.slice(0, MAX_DECKS).map((d, i, all) => ({
    id: newId(), name: nameOf(d?.name) || 'Shared deck', course: '',
    color: /^#[0-9a-f]{6}$/i.test(d?.color) ? d.color : '#3E63DD',       // (it goes into a style attribute)
    parentId: '', created: now + i,
    ...(typeof d?.typed === 'boolean' ? { typeAnswers: d.typed } : {}),
    parent: i ? (count(d?.parent) && d.parent < i && d.parent < all.length ? d.parent : 0) : null      // (only ever an earlier deck, so no loops)
  }));
  for (const d of decks) { if (d.parent !== null) d.parentId = decks[d.parent].id; delete d.parent; }

  const notes = new Map();
  let cards = [];
  for (const c of data.cards.slice(0, MAX_CARDS)) {
    if (!plain(c) || !worksAsText(c) || c.front.length > MAX_TEXT || c.back.length > MAX_TEXT) continue;
    let card = {
      id: newId(), deckId: (decks[count(c.d) ? c.d : 0] || decks[0]).id, front: c.front, back: c.back,
      tags: [...new Set((Array.isArray(c.tags) ? c.tags : []).map(t => text(t).trim()).filter(Boolean))],      // (never cut: two long tags could become one)
      created: now + cards.length
    };
    if (text(c.noteExtra)) card.noteExtra = c.noteExtra;
    if (typeof c.typeIn === 'boolean') card.typeIn = c.typeIn;
    if (Array.isArray(c.acceptAnswers)) card = cleanAccept({ ...card, acceptAnswers: c.acceptAnswers });
    const { fields } = cleanFields((Array.isArray(c.noteFields) ? c.noteFields : []).filter(f => plain(f) && typeof f.text === 'string' && typeof f.name === 'string'));
    if (fields.length) card.noteFields = fields;
    if (count(c.note)) {
      if (!notes.has(c.note)) notes.set(c.note, newId());
      const noteId = notes.get(c.note);
      if (text(c.noteText) && count(c.cloze) && c.cloze > 0) Object.assign(card, { noteId, noteText: c.noteText, cloze: c.cloze });
      else if (count(c.templateOrd)) Object.assign(card, { noteId, templateOrd: c.templateOrd });
      else Object.assign(card, { noteId, ...(c.reverse === true ? { reverse: true } : {}) });
    }
    if (bytesOf(card) <= MAX_CARD_BYTES) cards.push(card);
  }
  const lone = loneIds(cards);                      // a pair that isn't one card and its reverse
  cards = cards.map(c => (isPair(c) && lone.has(c.id) ? unpaired(c) : c));
  return cards.length ? clean({ name: decks[0].name, decks, cards }) : null;
}

// ---------- wording ----------
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// What a link leaves out, said before it is made. '' when nothing is.
export function leftOutText({ left, stripped }) {
  if (!left && !stripped) return '';
  return `Pictures and sounds aren't included.${left ? ` ${plural(left, 'card')} can't work as text alone, so ${left === 1 ? 'it is' : 'they are'} left out.` : ''}`;
}
// The server client's own messages talk about syncing ("will sync when it's back"), which is not what the person is doing here.
export function shareError(err, online = true) {
  const known = {
    share_too_big: 'This deck is too big for a link. Share it as a file instead.',
    share_limit: 'You have as many links as your account can hold. Remove one in Settings → Sync → Shared links.',
    share_full: "There's no room for new links right now. Share it as a file instead.",
    share_bad: "This deck can't be shared with a link. Share it as a file instead.",
    PGRST202: "Links aren't available right now. Share it as a file instead.",
    timeout: 'The server took too long to answer. Try again.'
  };
  if (known[err?.code]) return known[err.code];
  if (!online) return "You're offline. Connect to the internet and try again.";
  if (err?.code === 'network') return "Couldn't reach the server. Try again.";
  if (err?.status === 401 || err?.code === 'signed-out') return 'Sign in again in Settings → Sync, then try again.';
  return 'Something went wrong. Try again.';
}
