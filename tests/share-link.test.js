// A deck shared with a link (js/share-link.js). Run with: node --test tests/share-link.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packDeck, readShared, isLinkId, linkFor, leftOutText, shareError, MAX_CARDS } from '../js/share-link.js';

const mkId = () => { let n = 0; return () => 'n' + ++n; };
const decks = [
  { id: 'p', name: 'Bio', color: '#46A758', created: 1, examDate: '2027-02-01', typeAnswers: true },
  { id: 'k', name: 'Cells', color: '#3E63DD', created: 2, parentId: 'p' },
  { id: 'other', name: 'Private', color: '#3E63DD', created: 3 }
];
const card = (id, more = {}) => ({ id, deckId: 'p', front: 'F' + id, back: 'B' + id, created: 1, tags: [], ...more });
const trip = cards => readShared(JSON.parse(JSON.stringify(packDeck(decks[0], decks, cards).data)), mkId(), 1000);

test('the copy holds the deck, its subdecks and the cards, and nothing private', () => {
  const p = packDeck(decks[0], decks, [
    card('a', { tags: ['x', 'leech'], noteExtra: 'hook', flag: 2, suspended: true, ankiGuid: 'g', uid: 'u', updatedAt: 5, acceptAnswers: ['alt'], typeIn: false }),
    card('b', { deckId: 'k', created: 2, noteFields: [{ name: 'More', text: 't' }] }),
    card('z', { deckId: 'other' })
  ]);
  assert.deepEqual(p.data, {
    v: 1, name: 'Bio',
    decks: [{ name: 'Bio', color: '#46A758', typed: true }, { name: 'Cells', color: '#3E63DD', parent: 0 }],
    cards: [{ d: 0, front: 'Fa', back: 'Ba', tags: ['x'], noteExtra: 'hook', acceptAnswers: ['alt'], typeIn: false },
      { d: 1, front: 'Fb', back: 'Bb', noteFields: [{ name: 'More', text: 't' }] }]
  });
  assert.equal(p.count, 2);
});

test('cards that need a picture or sound are left out; others lose theirs, and both are said', () => {
  const p = packDeck(decks[0], decks, [card('a', { frontImage: 'm' }), card('b', { front: '', frontSounds: ['s'] }), card('c', { occlusion: {} }), card('d', { backImage: 'm' }), card('e')]);
  assert.deepEqual(p.data.cards.map(c => c.front), ['Fd', 'Fe']);
  assert.equal(p.left, 3); assert.equal(p.stripped, true);
  assert.ok(!JSON.stringify(p.data).includes('Image'));
  assert.equal(leftOutText(p), "Pictures and sounds aren't included. 3 cards can't work as text alone, so they are left out.");
  assert.equal(leftOutText({ left: 0, stripped: false }), '');
});

test('opened, it makes new decks and cards with new ids', () => {
  const r = trip([card('a'), card('b', { deckId: 'k', created: 2 })]);
  assert.deepEqual(r.decks, [
    { id: 'n1', name: 'Bio', course: '', color: '#46A758', parentId: '', created: 1000, typeAnswers: true },
    { id: 'n2', name: 'Cells', course: '', color: '#3E63DD', parentId: 'n1', created: 1001 }]);
  assert.deepEqual(r.cards, [
    { id: 'n3', deckId: 'n1', front: 'Fa', back: 'Ba', tags: [], created: 1000 },
    { id: 'n4', deckId: 'n2', front: 'Fb', back: 'Bb', tags: [], created: 1001 }]);
});

test('cloze notes, two-way pairs and Anki card types stay together', () => {
  const r = trip([
    card('c1', { noteId: 'N', noteText: '{{c1::a}} {{c2::b}}', cloze: 1 }), card('c2', { noteId: 'N', noteText: '{{c1::a}} {{c2::b}}', cloze: 2, created: 2 }),
    card('f', { noteId: 'P', created: 3 }), card('r', { noteId: 'P', reverse: true, created: 3.5 }),
    card('t', { noteId: 'T', templateOrd: 0, created: 4 })]);
  const [a, b, f, rev, t] = r.cards;
  assert.ok(a.noteId === b.noteId && a.cloze === 1 && b.cloze === 2 && a.noteText === '{{c1::a}} {{c2::b}}');
  assert.ok(f.noteId === rev.noteId && rev.reverse === true && f.reverse === undefined && f.noteId !== a.noteId);
  assert.equal(t.templateOrd, 0);
});

test('a pair that loses one card to its picture becomes an ordinary card', () => {
  const r = trip([card('f', { noteId: 'P', backImage: 'm' }), card('r', { noteId: 'P', reverse: true, frontImage: 'm', created: 1.5 })]);
  assert.equal(r.cards.length, 1);
  assert.ok(!('noteId' in r.cards[0]) && !('reverse' in r.cards[0]));
});

test('a copy made by someone hostile is cleaned or refused', () => {
  const id = mkId();
  for (const bad of [null, 'x', [], {}, { v: 1 }, { v: 1, decks: [], cards: [] }, { v: 1, decks: [{}], cards: [] }, { v: 1, decks: [{}], cards: [null, 5, { front: 1, back: 2 }] }, { v: 0, decks: [{}], cards: [{ front: 'a', back: 'b' }] }]) assert.equal(readShared(bad, id), null);
  assert.deepEqual(readShared({ v: 2 }, id), { newer: true });
  const r = readShared({
    v: 1, decks: [{ name: '  ', color: 'red;background:url(//x)' }, { name: 'n'.repeat(999), parent: 1 }, { name: 'c', parent: 2 }, null, { name: 'e', parent: -1 }],
    cards: [
      { d: 99, front: 'a', back: 'b', id: 'mine', suspended: true, frontImage: null, tags: ['ok', 3, ' '], acceptAnswers: [{}], typeIn: 'yes', noteFields: [{ name: {}, text: 'x' }, null], evil: 1 },
      { front: 'x'.repeat(70000), back: 'b' }, { front: 'big', back: 'é'.repeat(40000) },
      { front: 'p', back: 'q', note: 0 }, { front: 'p', back: 'q', note: 0 }, { front: 'p', back: 'q', note: 0, reverse: true }]
  }, id);
  assert.equal(r.decks[0].name, 'Shared deck'); assert.equal(r.decks[0].color, '#3E63DD');
  assert.equal(r.decks[1].name.length, 120);
  assert.ok(r.decks.slice(1).every(d => d.parentId === r.decks[0].id));      // nothing points at itself or ahead
  assert.deepEqual(Object.keys(r.cards[0]).sort(), ['back', 'created', 'deckId', 'front', 'id', 'tags']);
  assert.deepEqual(r.cards[0].tags, ['ok']); assert.equal(r.cards[0].deckId, r.decks[0].id);
  assert.equal(r.cards.length, 4);                                            // the two that are too long are left out
  assert.ok(r.cards.every(c => !c.noteId));                                   // three cards are not a pair
});

test('no text is left with half an emoji or a NUL: the server would refuse it, and then nothing would sync', () => {
  const bad = /[\uD800-\uDFFF]|\0/u;
  const edge = n => 'a'.repeat(n - 1) + '😀';                     // the cut falls in the middle of the emoji
  const r = readShared({ v: 1, decks: [{ name: edge(120) }], cards: [{ d: 0, front: 'ok 😀 \ud83d', back: 'b\0', tags: ['t\ude00'], noteExtra: '\ud83d',
    acceptAnswers: [edge(60), edge(200)], noteFields: [{ name: edge(60), text: edge(60000) }, { name: edge(100), text: 'x' }] }] }, mkId());
  assert.doesNotMatch(JSON.stringify(r).replace(/\\ud[89a-f]/gi, '\0'), bad);
  assert.equal(r.cards[0].front, 'ok 😀 '); assert.equal(r.cards[0].back, 'b'); assert.equal(r.decks[0].name, 'a'.repeat(119));
  const p = packDeck({ ...decks[0], name: 'Bio \ud83d' }, decks, [card('a', { front: 'x\0 😀', back: 'y\ude00', tags: ['t\ud83d'] })]);
  assert.deepEqual([p.data.name, p.data.cards[0]], ['Bio ', { d: 0, front: 'x 😀', back: 'y', tags: ['t'] }]);
});

test('long tags arrive whole', () => {
  const long = '#AK_Step1_v12::' + 'Cardiology::'.repeat(12) + 'Left_heart_failure';
  const many = Array.from({ length: 80 }, (_, i) => 'tag' + i);
  assert.deepEqual(trip([card('a', { tags: [long, long + '::Edema', long, ...many] })]).cards[0].tags, [long, long + '::Edema', ...many]);
});

test('typing mode set on the deck above the shared one comes along', () => {
  const p = packDeck(decks[1], decks, [card('a', { deckId: 'k' })]);
  assert.equal(p.data.decks[0].typed, true);
  const off = decks.map(d => (d.id === 'k' ? { ...d, typeAnswers: false } : d));
  assert.equal(packDeck(off[1], off, [card('a', { deckId: 'k' })]).data.decks[0].typed, false);
});

test('the size limits', () => {
  const many = n => Array.from({ length: n }, (_, i) => card('c' + i));
  assert.equal(packDeck(decks[0], decks, many(MAX_CARDS)).tooBig, false);
  assert.equal(packDeck(decks[0], decks, many(MAX_CARDS + 1)).tooBig, true);
  assert.equal(packDeck(decks[0], decks, [card('a', { back: 'é'.repeat(500001) })]).tooBig, true);
});

test('the link and its id', () => {
  const id = 'a1'.repeat(16);
  assert.ok(isLinkId(id)); for (const x of ['', null, 'a', id + 'a', id.toUpperCase(), id.slice(1) + '/']) assert.ok(!isLinkId(x), String(x));
  assert.equal(linkFor(id, { hostname: 'localhost', origin: 'http://localhost:8123', pathname: '/' }), 'http://localhost:8123/#/shared/' + id);
  assert.equal(linkFor(id, { hostname: 'aayan277.github.io', origin: 'https://aayan277.github.io', pathname: '/study-sprint/' }), 'https://studysprint.ca/#/shared/' + id);
});

test('errors never talk about syncing', () => {
  for (const e of [{ code: 'share_full' }, { code: 'share_limit' }, { code: 'PGRST202' }, { code: 'network' }, { code: 'timeout' }, { status: 401 }, { status: 500, message: 'will sync later' }]) assert.doesNotMatch(shareError(e), /will sync|safe on this device/);
  assert.match(shareError({ code: 'network' }, false), /offline/);
});
