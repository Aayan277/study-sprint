// Per-deck limits, second round (v4.80): lifting one subdeck, treeCapacity and the catch-up warning built on it.
// Run with: node --test tests/deck-limits.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} });      // ui.js (imported by the sheet) asks for it at load
const { limitWarning, reviewTrees } = await import('../js/rescue-sheet.js');
import { splitCards, queueFrom, reviewLimits, treeCapacity, REVIEW } from '../js/queue.js';

const NOW = Date.now(), HOUR = 3600000;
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
