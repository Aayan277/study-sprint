// Tests for Shuffle cards (Settings → Study, Modern style): js/queue.js shuffleQueue. Run with: node tests/shuffle.test.js
// The promise is "only the order changes": the same cards come back, learning cards keep the front or back when asked, cloze siblings stay apart.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffleQueue, buildQueue, NEW, REVIEW } from '../js/queue.js';

const NOW = new Date(2026, 9, 7, 15, 0).getTime();
const DAY = 86400000;
const item = (id, kind, extra = {}) => ({ card: { id, deckId: 'd', ...extra }, kind });
const ids = q => q.map(x => x.card.id);
const seeded = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

test('Shuffle keeps exactly the same cards, whatever the order', () => {
  const q = Array.from({ length: 30 }, (_, i) => item('c' + i, i % 3 ? 'review' : 'new'));
  const out = shuffleQueue(q, 'mixed', seeded(7));
  assert.deepEqual(ids(out).sort(), ids(q).sort());
  assert.notDeepEqual(ids(out), ids(q), 'the order changed');
  assert.equal(q.length, 30, 'the input list is not touched');
});

test('Shuffle does not touch the queue the scheduler read: the same cards stay due', () => {
  const cards = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, deckId: 'd' }));
  const states = new Map(cards.map((c, i) => [c.id, i < 6 ? { state: NEW } : { state: REVIEW, due: NOW - DAY, stability: 5, difficulty: 5 }]));
  const { queue } = buildQueue(cards, states, 3, NOW);
  const out = shuffleQueue(queue, 'mixed', seeded(3));
  assert.deepEqual(out.map(x => x.card.id).sort(), queue.map(x => x.card.id).sort());
  assert.deepEqual(new Set(out.map(x => x.kind)), new Set(queue.map(x => x.kind)));
});

test('learning cards stay at the front or the back when "before" or "after" is chosen', () => {
  const q = [item('l1', 'learn'), item('l2', 'learn'), ...Array.from({ length: 10 }, (_, i) => item('r' + i, 'review'))];
  for (const rnd of [seeded(1), seeded(2), seeded(3)]) {
    assert.deepEqual(ids(shuffleQueue(q, 'before', rnd)).slice(0, 2), ['l1', 'l2']);
    assert.deepEqual(ids(shuffleQueue(q, 'after', rnd)).slice(-2), ['l1', 'l2']);
  }
});

test('cloze siblings are not shown one after the other when something else can come between them', () => {
  const q = [item('a1', 'review', { noteId: 'n1' }), item('a2', 'review', { noteId: 'n1' }), ...Array.from({ length: 6 }, (_, i) => item('r' + i, 'review'))];
  for (let s = 1; s < 20; s++) {
    const out = shuffleQueue(q, 'mixed', seeded(s));
    const at = out.findIndex(x => x.card.id === 'a1'), at2 = out.findIndex(x => x.card.id === 'a2');
    if (Math.min(at, at2) >= out.length - 2) continue;        // (siblings that cannot be separated stay together at the end, as in spreadSiblings)
    assert.ok(Math.abs(at - at2) > 1, `seed ${s}: ${ids(out)}`);
  }
});

test('an empty or one-card queue is fine', () => {
  assert.deepEqual(shuffleQueue([], 'mixed'), []);
  assert.deepEqual(ids(shuffleQueue([item('x', 'new')], 'after')), ['x']);
});

test('Shuffle keeps due reviews before new cards, in every learning order (v4.80)', () => {
  const q = [item('l1', 'learn'), ...Array.from({ length: 12 }, (_, i) => item('r' + i, 'review')), ...Array.from({ length: 6 }, (_, i) => item('n' + i, 'new'))];
  for (const order of ['mixed', 'before', 'after']) for (const rnd of [seeded(1), seeded(5), seeded(9)]) {
    const kinds = shuffleQueue(q, order, rnd).filter(x => x.kind !== 'learn').map(x => x.kind);
    assert.equal(kinds.indexOf('new'), 12, `${order}: the 12 reviews come first, then the new cards`);
    assert.equal(kinds.lastIndexOf('review'), 11);
  }
});
