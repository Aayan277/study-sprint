// Tests for backup checks (js/db.js). Run with: node tests/backup.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBackup, BACKUP_FORMAT, BACKUP_VERSION, cleanMixedWith, restoredSettings } from '../js/db.js';

const good = { format: BACKUP_FORMAT, version: BACKUP_VERSION, decks: [], cards: [], cardStates: [], reviewLog: [], settings: {} };

test('cloze fields must have the right type', () => {
  const card = extra => ({ id: 'c', front: 'f', back: 'b', ...extra });
  const bad = /invalid cloze fields/;
  assert.equal(checkBackup({ ...good, cards: [card({ noteId: 'N', cloze: 2, noteText: '{{c2::x}}' }), card({ id: 'd' })] }), null);
  assert.match(checkBackup({ ...good, cards: [card({ cloze: '1" onmouseover="alert(1)' })] }), bad);
  for (const cloze of [0, -1, 1.5, null, NaN, '2']) assert.match(checkBackup({ ...good, cards: [card({ cloze })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ noteId: 5 })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ noteText: { a: 1 } })] }), bad);
});

test('image-occlusion fields: a valid card passes; bad numbers, style tricks and a missing noteId are refused', () => {
  const m = extra => ({ id: 'm1', n: 1, shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2, ...extra });
  const card = (occ = {}, extra = {}) => ({ id: 'c', noteId: 'N', front: 'f', back: 'b', occlusion: { n: 1, w: 2048, h: 1365, header: 'Heart', masks: [m()], ...occ }, ...extra });
  const bad = /invalid image-occlusion fields/;
  assert.equal(checkBackup({ ...good, cards: [card(), card({ n: 2, masks: [m({ shape: 'ellipse', label: 'Aorta' }), m({ id: 'm2', n: 2, shape: 'polygon', points: [[0.1, 0.1], [0.3, 0.1], [0.2, 0.3]] })] }), { id: 'plain', front: 'a', back: 'b' }] }), null);
  assert.match(checkBackup({ ...good, cards: [card({ n: 0 })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ n: 1.5 })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ w: 0 })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ masks: [] })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ masks: [m({ x: 1.5 })] })] }), bad);                 // out of range
  assert.match(checkBackup({ ...good, cards: [card({ masks: [m({ x: '0.1;background:url(//evil)' })] })] }), bad);   // style injection
  assert.match(checkBackup({ ...good, cards: [card({ masks: [m({ shape: 'star' })] })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ masks: [m({ label: 5 })] })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({}, { noteId: undefined })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({}, { noteId: 5 })] }), /cloze|image-occlusion/);
  assert.match(checkBackup({ ...good, cards: [card({ header: 5 })] }), bad);
  assert.match(checkBackup({ ...good, cards: [{ id: 'c', front: 'f', back: 'b', occlusion: 'x' }] }), bad);
});

test('a real backup passes the check', () => {
  assert.equal(checkBackup(good), null);
});

test('other files are refused with a clear message', () => {
  assert.match(checkBackup(null), /isn't a Study Sprint backup/);
  assert.match(checkBackup({ hello: 1 }), /isn't a Study Sprint backup/);
  assert.match(checkBackup([1, 2]), /isn't a Study Sprint backup/);
  assert.match(checkBackup({ ...good, version: BACKUP_VERSION + 1 }), /newer version/);
  assert.match(checkBackup({ ...good, cards: undefined }), /damaged \(missing cards\)/);
});

test('a backup with a broken record, bad color or SVG picture is refused', () => {
  assert.match(checkBackup({ ...good, cards: [{ front: 'no id' }] }), /record in cards has no id/);
  assert.match(checkBackup({ ...good, cardStates: [{ id: 'x' }] }), /cardStates has no cardId/);
  assert.match(checkBackup({ ...good, decks: [null] }), /record in decks/);
  assert.match(checkBackup({ ...good, decks: [{ id: 'd', color: 'red;position:fixed' }] }), /invalid color/);
  assert.equal(checkBackup({ ...good, decks: [{ id: 'd', color: '#3E63DD' }], cards: [{ id: 'c' }], cardStates: [{ cardId: 'c' }] }), null);
  assert.match(checkBackup({ ...good, media: [{ id: 'm', type: 'image/svg+xml', data: '' }] }), /not a supported image/);
  assert.equal(checkBackup({ ...good, media: [{ id: 'm', type: 'image/jpeg', data: '' }] }), null);
});

test('the catch-up plan in a backup: a good one (or none) passes, a damaged one is refused', () => {
  const plan = { start: 1_800_000_000_000, days: 3, backlog: 150, pauseNew: true, at: 1_800_000_000_000 };
  const withPlan = rescue => ({ ...good, settings: { rescue } });
  assert.equal(checkBackup(withPlan(plan)), null);
  assert.equal(checkBackup(withPlan(null)), null);
  assert.equal(checkBackup(good), null);
  assert.equal(checkBackup(withPlan({ ...plan, pauseNew: undefined })), null);
  const bad = /catch-up plan/;
  for (const r of [{ ...plan, start: 'x' }, { ...plan, days: 0 }, { ...plan, days: 2.5 }, { ...plan, days: 99 }, { ...plan, backlog: -1 }, { ...plan, backlog: '5' },
    { ...plan, pauseNew: 'yes' }, { ...plan, at: NaN }, '<img src=x>', 7, [plan]]) assert.match(checkBackup(withPlan(r)), bad);
});

test('mixedWith on a log row is accepted by the check, and cleaned to a string of 1 to 200 characters', () => {
  const row = extra => ({ cardId: 'c', timestamp: 1, correct: false, ...extra });
  assert.equal(checkBackup({ ...good, reviewLog: [row({ mixedWith: 'card-b' }), row({ mixedWith: 5 }), row({ mixedWith: '' }), row()] }), null);
  assert.equal(cleanMixedWith(row({ mixedWith: 'card-b' })).mixedWith, 'card-b');
  assert.equal(cleanMixedWith(row({ mixedWith: 'x'.repeat(200) })).mixedWith.length, 200);
  for (const bad of ['', 'x'.repeat(201), 5, null, ['a'], { a: 1 }, true]) {
    const cleaned = cleanMixedWith(row({ mixedWith: bad }));
    assert.ok(!('mixedWith' in cleaned), String(bad).slice(0, 10));
    assert.equal(cleaned.cardId, 'c');
  }
  const plain = row();
  assert.equal(cleanMixedWith(plain), plain);
});

test('dailyGoal (unused since v4.10) is still accepted in a backup, whatever it holds', () => {
  const withGoal = dailyGoal => ({ ...good, settings: { dailyGoal } });
  for (const g of [1, 20, 500, null, undefined, 0, 501, '20']) assert.equal(checkBackup(withGoal(g)), null);      // old backups and synced values must not break
});

test('playCountsAsReviews in a backup: on or off passes, anything else is refused', () => {
  const withSetting = playCountsAsReviews => ({ ...good, settings: { playCountsAsReviews } });
  for (const v of [true, false, null, undefined]) assert.equal(checkBackup(withSetting(v)), null);
  for (const v of ['yes', 1, 0, [], {}]) assert.match(checkBackup(withSetting(v)), /Play setting/);
});

test('glossary terms in a backup: the backup still passes, and bad terms are dropped on restore (cleanGlossary)', async () => {
  const { cleanGlossary } = await import('../js/glossary.js');
  const settings = { 'gloss:a': { term: 'ATP', aliases: ['adenosine triphosphate'], def: 'energy', at: 5 }, 'gloss:b': { nope: 1 }, 'gloss:c': null, dailyGoal: 20 };
  assert.equal(checkBackup({ ...good, settings }), null);
  const out = cleanGlossary(settings);
  assert.deepEqual(out['gloss:a'], settings['gloss:a']);            // a good term round-trips unchanged
  assert.ok(!('gloss:b' in out) && out['gloss:c'] === null && out.dailyGoal === 20);
});

test('backups with sounds: audio types are accepted, version 2 is the newest, and sound fields are checked', () => {
  assert.equal(BACKUP_VERSION, 2);
  const card = extra => ({ id: 'c', front: 'f', back: 'b', ...extra });
  for (const type of ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/flac']) {
    assert.equal(checkBackup({ ...good, version: 2, media: [{ id: 'm', type, data: '', name: 'a.' + type.slice(6) }] }), null, type);
  }
  assert.match(checkBackup({ ...good, media: [{ id: 'm', type: 'audio/x-ms-wma', data: '' }] }), /not a supported image or sound/);
  assert.match(checkBackup({ ...good, media: [{ id: 'm', type: 'text/html', data: '' }] }), /not a supported/);
  assert.match(checkBackup({ ...good, version: 3 }), /newer version/);
  assert.equal(checkBackup({ ...good, version: 1 }), null);                               // older backups still restore
  const bad = /invalid sound fields/;
  assert.equal(checkBackup({ ...good, cards: [card({ frontSounds: ['a'], backSounds: ['a', 'b', 'c', 'd'] }), card({ id: 'd' })] }), null);
  assert.match(checkBackup({ ...good, cards: [card({ frontSounds: ['a', 'b', 'c', 'd', 'e'] })] }), bad);       // at most 4
  assert.match(checkBackup({ ...good, cards: [card({ frontSounds: [] })] }), bad);                                // absent, not empty
  assert.match(checkBackup({ ...good, cards: [card({ backSounds: 'a' })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ backSounds: [{ id: 'a' }] })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ frontSounds: [null] })] }), bad);
});

test('fsrsParams in a backup: a good value, a reset or none passes; a restore keeps the good one and leaves junk out', () => {
  const mine = { w: Array(21).fill(0.5), at: 1, reviews: 450, cards: 90, version: 'fsrs-6' };
  const withParams = fsrsParams => ({ ...good, settings: { fsrsParams } });
  for (const v of [mine, { w: null, at: 2, version: 'fsrs-6' }, null, undefined]) assert.equal(checkBackup(withParams(v)), null);
  assert.equal(checkBackup({ ...good, settings: { fsrsParams: { w: [1], version: 'fsrs-9' } } }), null);       // not fatal: the weights are derived data
  const restore = settings => Object.fromEntries(restoredSettings(settings));
  assert.deepEqual(restore({ fsrsParams: mine, dailyGoal: 30 }), { fsrsParams: mine, dailyGoal: 30 });
  assert.equal(restore({ fsrsParams: null }).fsrsParams, null);
  for (const bad of [{ ...mine, version: 'fsrs-7' }, { ...mine, w: mine.w.slice(1) }, { ...mine, w: Array(21).fill(Infinity) }, 'x', 7, []]) {
    const out = restore({ fsrsParams: bad, dailyGoal: 30 });
    assert.ok(!('fsrsParams' in out), 'a value that does not clean is left out, not stored as null (that could wipe synced weights)');
    assert.equal(out.dailyGoal, 30);                                                                            // the rest of the settings still come back
  }
  // this device's sign-in and sync bookmarks are never restored
  assert.deepEqual(restore({ syncAuth: { a: 1 }, syncState: { b: 2 }, theme: 'x' }), { theme: 'x' });
  assert.deepEqual(restore(undefined), {});
});

// ---- round 3, batch 1b: note fields and reverse cards ----
test('note fields: a short list of { name, text }', () => {
  const card = extra => ({ id: 'c', front: 'f', back: 'b', ...extra });
  const bad = /invalid note fields/;
  assert.equal(checkBackup({ ...good, cards: [card({ noteFields: [{ name: 'First Aid', text: 'p. 12' }] }), card({ id: 'd', noteFields: [] })] }), null);
  for (const noteFields of ['x', {}, [null], [{ name: 'a' }], [{ name: 5, text: 'a' }], [{ name: 'a', text: 5 }], [{ name: 'a'.repeat(61), text: 'x' }], [{ name: 'a', text: 'x'.repeat(20001) }],
    Array.from({ length: 25 }, () => ({ name: 'a', text: 'b' })), ['text']]) {
    assert.match(checkBackup({ ...good, cards: [card({ noteFields })] }), bad, JSON.stringify(noteFields).slice(0, 40));
  }
  assert.equal(checkBackup({ ...good, cards: [card({ noteFields: [{ name: 'a'.repeat(60), text: 'x'.repeat(20000) }, ...Array.from({ length: 23 }, () => ({ name: 'b', text: 'c' }))] })] }), null, 'the limits themselves are fine');
});

test('reverse cards: reverse is true and comes with a noteId', () => {
  const card = extra => ({ id: 'c', front: 'f', back: 'b', ...extra });
  const bad = /invalid reverse card link/;
  assert.equal(checkBackup({ ...good, cards: [card({ noteId: 'N', reverse: true }), card({ id: 'd', noteId: 'N' })] }), null);
  for (const reverse of [false, 1, 'yes', null, {}]) assert.match(checkBackup({ ...good, cards: [card({ noteId: 'N', reverse })] }), bad);
  assert.match(checkBackup({ ...good, cards: [card({ reverse: true })] }), bad, 'no noteId');
  assert.match(checkBackup({ ...good, cards: [card({ noteId: '', reverse: true })] }), bad);
});

// ---- batch 1b review: an over-limit basic note still makes a backup that restores ----
import { notesToImport } from '../js/anki.js';
import { buildCards, basicFieldsCut } from '../js/import.js';
import { fieldReport } from '../js/anki.js';

test('a basic note with 33 other fields, a 77-character name and a 25,000-character text is cut to the limits and round-trips through a backup', () => {
  const names = ['Front', 'Back', ...Array.from({ length: 33 }, (_, i) => (i === 0 ? 'n'.repeat(77) : `Field ${i}`))];
  const fields = ['Q', 'A', ...Array.from({ length: 33 }, (_, i) => (i === 1 ? 'x'.repeat(25000) : `text ${i}`))];
  const r = notesToImport([{ id: 'n1', mid: '9', fields, tags: [], deck: 'D' }], new Map([['9', { name: 'Many', fields: names, cloze: false }]]));
  const [c] = buildCards(r, 0, 1);
  assert.equal(c.noteFields.length, 24);
  assert.equal(c.noteFields[0].name.length, 60);
  assert.equal(c.noteFields[1].text.length, 20000);
  assert.ok(c.noteFields[1].text.endsWith('…'));
  assert.equal(basicFieldsCut(r, 0, 1), 10, '9 fields over the 24 and 1 text over 20,000');
  assert.equal(fieldReport(r).cut, 0, 'fieldReport leaves basic notes to basicFieldsCut');
  const card = { id: 'c1', deckId: 'd', front: c.front, back: c.back, noteFields: c.noteFields };
  assert.equal(checkBackup({ ...good, cards: [card] }), null);
  // the same list, uncleaned, is what a backup refuses
  assert.match(checkBackup({ ...good, cards: [{ ...card, noteFields: fields.slice(2).map((t, i) => ({ name: names[i + 2], text: t })) }] }), /invalid note fields/);
});

test('checkBackup: a card\'s Anki card number (templateOrd) must be a whole number, with or without a noteId', () => {
  const card = extra => ({ id: 'c', front: 'f', back: 'b', ...extra });
  assert.equal(checkBackup({ ...good, cards: [card({ noteId: 'N', templateOrd: 1 }), card({ id: 'd', templateOrd: 0 })] }), null, 'a sibling an older app detached from its note is fine');
  for (const templateOrd of [-1, 1.5, '1', null, NaN]) assert.match(checkBackup({ ...good, cards: [card({ noteId: 'N', templateOrd })] }), /card type number/);
});

test('fsrsParams7 in a backup: a good value or a reset comes back, next to the FSRS-6 ones; junk is left out', () => {
  const six = { w: Array(21).fill(0.5), at: 1, version: 'fsrs-6' }, seven = { w: Array(34).fill(0.5), at: 1, reviews: 450, cards: 90, version: 'fsrs-7' };
  const restore = settings => Object.fromEntries(restoredSettings(settings));
  assert.equal(checkBackup({ ...good, settings: { fsrsParams7: seven } }), null);
  assert.deepEqual(restore({ fsrsParams: six, fsrsParams7: seven }), { fsrsParams: six, fsrsParams7: seven });
  assert.equal(restore({ fsrsParams7: { w: null, at: 2, version: 'fsrs-7' } }).fsrsParams7.w, null);
  assert.equal(restore({ fsrsParams7: null }).fsrsParams7, null);
  for (const bad of [six, { ...seven, w: [1] }, 'x', 7, []]) assert.deepEqual(restore({ fsrsParams7: bad, dailyGoal: 30 }), { dailyGoal: 30 });
});
