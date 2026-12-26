// Per-deck limits, second round (v4.80): lifting one subdeck, treeCapacity and the catch-up warning built on it.
// Run with: node --test tests/deck-limits.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} });      // ui.js (imported by the sheet) asks for it at load
const { limitWarning, reviewTrees } = await import('../js/rescue-sheet.js');
import { splitCards, queueFrom, reviewLimits, treeCapacity, liftedReviewTimes, addLiftedReviews, REVIEW } from '../js/queue.js';

const NOW = new Date().setHours(12, 0, 0, 0), HOUR = 3600000;
const chainsOf = decks => { const by = new Map(decks.map(d => [d.id, d])); return new Map(decks.map(d => { const c = []; for (let x = d; x; x = by.get(x.parentId)) c.push(x.id); return [d.id, c]; })); };

test('lifting one subdeck of a parent with its own limit leaves the parent\'s cap on its sibling and its own cards', () => {
  const decks = [{ id: 'P', reviewPerDay: 5 }, { id: 'A', parentId: 'P' }, { id: 'B', parentId: 'P' }];
  const chains = chainsOf(decks);
  const cards = []; for (const d of ['P', 'A', 'B']) for (let i = 0; i < 10; i++) cards.push({ id: d + i, deckId: d });
  const st = new Map(cards.map(c => [c.id, { cardId: c.id, state: REVIEW, due: NOW - HOUR }]));
  const split = splitCards(cards, st, NOW);
  const count = lifted => {
    const rl = reviewLimits({ perDay: Infinity, decks, logs: [], deckOf: new Map(), now: NOW, chains, lifted });
    const q = queueFrom(split, 0, rl).queue;
    return ['P', 'A', 'B'].map(d => q.filter(x => x.card.deckId === d).length);
  };
  assert.equal(count(new Set()).reduce((a, b) => a + b), 5);            // the parent's 5 cover the family
  const before = count(new Set()), after = count(new Set(['A']));         // lift A only (liftReviewLimit stores A and what is inside it)
  assert.equal(after[1], 10, 'A has no limit left');
  assert.equal(after[0] + after[2], before[0] + before[2], 'the parent and its sibling keep what they had');
  assert.ok(after[0] + after[2] <= 5);
});

test('treeCapacity: a Preset parent caps only its own cards; a deck with its own number caps its whole tree', () => {
  const settings = { newPerDay: 20 };
  const decks = [{ id: 'Med' }, ...[1, 2, 3, 4].map(i => ({ id: 'M' + i, parentId: 'Med' }))];
  const all = () => true;
  assert.equal(treeCapacity(decks, 'Med', 'newPerDay', settings, id => id !== 'Med').cap, 80);        // four subdecks with cards, none in Med itself
  assert.equal(treeCapacity(decks, 'Med', 'newPerDay', settings, all).cap, 100);
  const own = [{ id: 'Med', newPerDay: 30 }, ...decks.slice(1)];
  assert.deepEqual([treeCapacity(own, 'Med', 'newPerDay', settings, all).cap, treeCapacity(own, 'Med', 'newPerDay', settings, all).by.id], [30, 'Med']);
  // unlimited top with a subdeck of its own 20: the tree is bound at 20 when only that subdeck holds cards
  const rev = [{ id: 'Top' }, { id: 'Sub', parentId: 'Top', reviewPerDay: 20 }];
  const r = treeCapacity(rev, 'Top', 'reviewPerDay', {}, id => id === 'Sub');
  assert.deepEqual([r.cap, r.by.id], [20, 'Sub']);
  assert.equal(treeCapacity(rev, 'Top', 'reviewPerDay', {}, all).cap, Infinity);
});

const world = (decks, perDeck, settings = {}) => {
  const cards = [], states = new Map();
  for (const [deckId, n] of Object.entries(perDeck)) for (let i = 0; i < n; i++) { const c = { id: deckId + i, deckId }; cards.push(c); states.set(c.id, { cardId: c.id, state: REVIEW, due: NOW - 5 * 86400000 }); }
  return { decks, cards, statesById: states, settings, exempt: new Set() };
};

test('catch-up warning: no false warning for a Preset parent with four subdecks', () => {
  const decks = [{ id: 'Med', name: 'Med' }, ...[1, 2, 3, 4].map(i => ({ id: 'M' + i, name: 'M' + i, parentId: 'Med' }))];
  const trees = reviewTrees(world(decks, { M1: 50, M2: 50, M3: 50, M4: 50 }, { reviewLimit: 60 }), NOW);
  assert.equal(trees[0].cap, 240);                                       // 4 subdecks × the Preset 60, not 60 for the whole tree
  assert.equal(limitWarning(trees, 50, 100), '');                         // needs 150 a day: fits
});

test('catch-up warning: a subdeck\'s own limit under an unlimited top deck is found, and named', () => {
  const decks = [{ id: 'Top', name: 'Top' }, { id: 'Sub', name: 'Sub', parentId: 'Top', reviewPerDay: 20 }];
  const trees = reviewTrees(world(decks, { Sub: 100 }), NOW);
  const w = limitWarning(trees, 50, 30);
  assert.match(w, /Sub/);
  assert.match(w, /20 reviews a day/);
  assert.equal(limitWarning(reviewTrees(world([{ id: 'Top', name: 'Top' }], { Top: 100 }), NOW), 50, 30), '');     // nothing limited: no warning
});

test('reviews done in a lifted subdeck after the lift are not charged to the parent; those before the lift are', () => {
  const decks = [{ id: 'P', reviewPerDay: 5 }, { id: 'A', parentId: 'P' }, { id: 'B', parentId: 'P' }];
  const chains = chainsOf(decks), deckOf = new Map();
  const logs = [], log = (id, at) => { logs.push({ cardId: id, timestamp: at, state: REVIEW, source: 'review' }); deckOf.set(id, 'A'); };
  for (let i = 0; i < 2; i++) log('before' + i, NOW - 3 * HOUR);          // 2 done before the lift: they used 2 of the parent's 5
  for (let i = 0; i < 10; i++) log('after' + i, NOW - HOUR);              // 10 done after lifting A
  const lifted = liftedReviewTimes(addLiftedReviews(null, ['A'], NOW - 2 * HOUR), NOW);
  const rl = reviewLimits({ perDay: Infinity, decks, logs, deckOf, now: NOW, chains, lifted });
  assert.equal(rl.byDeck.get('P'), 3, 'the parent keeps 5 - 2 for its other decks');
  assert.equal(rl.byDeck.has('A'), false, 'A has no limit left');
  assert.equal(liftedReviewTimes(addLiftedReviews({ day: addLiftedReviews(null, ['A'], NOW).day, byDeck: { A: true } }, ['B'], NOW), NOW).get('A'), 0, 'an old `true` still reads');
});

test('catch-up warning names a deck only when its own number is the cap', () => {
  // Preset parent, preset 60 for the deck itself: the limits of the tree add up to the cap
  const t1 = reviewTrees(world([{ id: 'Top', name: 'Top' }], { Top: 100 }, { reviewLimit: 60 }), NOW);
  assert.match(limitWarning(t1, 50, 30), /The review limits in Top allow 60 reviews a day in all/);
  // a subdeck with its own number: that deck is named
  const t2 = reviewTrees(world([{ id: 'Top', name: 'Top' }, { id: 'Sub', name: 'Sub', parentId: 'Top', reviewPerDay: 20 }], { Sub: 100 }), NOW);
  assert.match(limitWarning(t2, 50, 30), /The review limit for Sub \(20 reviews a day\) is lower/);
});
