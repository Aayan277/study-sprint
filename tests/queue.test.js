// Tests for js/queue.js and js/days.js (which cards are due). Run with: node tests/queue.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, queueFrom, splitCards, rescueToday, rescueOffer, RESCUE_MAX_DAYS, takeNext, addWaiting, newStudiedToday, formatInterval, limitSiblings, answeredNotes, NEW, LEARNING, RELEARNING, REVIEW } from '../js/queue.js';
import { dayStart, dayEnd } from '../js/days.js';

const NOW = new Date(2026, 9, 7, 15, 0).getTime();      // 7 Oct 2026, 3pm local time
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const card = id => ({ id, deckId: 'd', front: id, back: id });

test('the study day starts at 4am', () => {
  assert.equal(new Date(dayStart(NOW)).getHours(), 4);
  assert.equal(new Date(dayStart(NOW)).getDate(), 7);
  const lateNight = new Date(2026, 9, 8, 2, 0).getTime();       // 2am on the 8th still counts as the 7th
  assert.equal(new Date(dayStart(lateNight)).getDate(), 7);
  assert.equal(dayEnd(NOW) - dayStart(NOW), DAY);
});

test('due reviews, learning cards and new cards', () => {
  const cards = ['overdue', 'today', 'tomorrow', 'learnNow', 'learnSoon', 'learnLater', 'new1', 'new2', 'new3'].map(card);
  const states = new Map([
    ['overdue', { state: REVIEW, due: NOW - 2 * DAY }],
    ['today', { state: REVIEW, due: NOW + 3 * HOUR }],         // later today still counts as due today
    ['tomorrow', { state: REVIEW, due: NOW + 2 * DAY }],
    ['learnNow', { state: LEARNING, due: NOW - 5 * MIN }],     // its time has come
    ['learnSoon', { state: LEARNING, due: NOW + 5 * MIN }],    // waits its 5 minutes (or until nothing else is left)
    ['learnLater', { state: LEARNING, due: NOW + 2 * HOUR }],  // waits until it's due
    ['new3', { state: NEW, due: NOW }]
  ]);
  const { queue, waiting, newAvailable } = buildQueue(cards, states, 2, NOW);
  const ids = queue.map(q => q.card.id);
  assert.equal(newAvailable, 3);
  assert.deepEqual(ids.filter(id => !id.startsWith('new')), ['overdue', 'learnNow', 'today']);
  assert.deepEqual(ids.filter(id => id.startsWith('new')), ['new1', 'new2']);   // limited to 2, in order
  assert.deepEqual(waiting.map(w => w.card.id), ['learnSoon', 'learnLater']);
  assert.ok(!ids.includes('tomorrow'));
});

test('new card limit of 0 means reviews only', () => {
  const { queue } = buildQueue([card('a')], new Map(), 0, NOW);
  assert.equal(queue.length, 0);
});

test('waiting learning cards come back when due, or early if nothing else is left', () => {
  const queue = [{ card: card('q') }];
  const waiting = [];
  addWaiting(waiting, { card: card('late'), due: NOW + 10 * MIN });
  addWaiting(waiting, { card: card('soon'), due: NOW - MIN });
  assert.deepEqual(waiting.map(w => w.card.id), ['soon', 'late']);
  assert.equal(takeNext(queue, waiting, NOW).card.id, 'soon');
  assert.equal(takeNext(queue, waiting, NOW).card.id, 'q');
  assert.equal(takeNext(queue, waiting, NOW).card.id, 'late');
  assert.equal(takeNext(queue, waiting, NOW), null);
});

test('new cards studied today count toward the daily limit', () => {
  const logs = [
    { cardId: 'a', state: NEW, timestamp: NOW - HOUR },
    { cardId: 'a', state: LEARNING, timestamp: NOW - 50 * MIN },
    { cardId: 'b', state: NEW, timestamp: NOW - 2 * HOUR },
    { cardId: 'c', state: NEW, timestamp: NOW - DAY }          // yesterday: doesn't count
  ];
  assert.equal(newStudiedToday(logs, NOW), 2);
});

test('interval labels', () => {
  assert.deepEqual([30e3, MIN, 10 * MIN, 5 * HOUR, 4 * DAY, 45 * DAY, 400 * DAY].map(formatInterval),
    ['<1m', '1m', '10m', '5h', '4d', '1.5mo', '1.1y']);
});

import { pickNew, newLimits, extraNewToday, aheadQueue, forgottenQueue, reviewLimits } from '../js/queue.js';
const inDeck = (id, deckId) => ({ id, deckId, front: id, back: id });

test('each deck can have its own new card limit, inside the overall one', () => {
  const fresh = [inDeck('a1', 'A'), inDeck('a2', 'A'), inDeck('a3', 'A'), inDeck('b1', 'B'), inDeck('b2', 'B')];
  const ids = l => pickNew(fresh, l).map(c => c.id);
  assert.deepEqual(ids(3), ['a1', 'a2', 'a3']);
  assert.deepEqual(ids({ total: 10, byDeck: new Map([['A', 1]]) }), ['a1', 'b1', 'b2']);
  assert.deepEqual(ids({ total: 2, byDeck: new Map([['A', 1]]) }), ['a1', 'b1']);
  assert.deepEqual(ids({ total: 10, byDeck: new Map([['A', 0], ['B', 0]]) }), []);
});

test('new limits count what was already studied today, plus extras', () => {
  const decks = [{ id: 'A', newPerDay: 3 }, { id: 'B' }];
  const deckOf = new Map([['a1', 'A'], ['a2', 'A'], ['b1', 'B']]);
  const logs = [
    { cardId: 'a1', timestamp: NOW - HOUR, state: NEW }, { cardId: 'a1', timestamp: NOW - 30 * MIN, state: LEARNING },
    { cardId: 'a2', timestamp: NOW - DAY, state: NEW },        // yesterday: doesn't count
    { cardId: 'b1', timestamp: NOW - HOUR, state: NEW }
  ];
  const l = newLimits({ perDay: 20, decks, logs, deckOf, now: NOW });
  assert.equal(l.total, Infinity);                           // no overall total any more: every deck has its own limit
  assert.deepEqual([...l.byDeck], [['A', 2], ['B', 19]]);   // A has its own 3, B uses the preset 20
  const more = newLimits({ perDay: 20, decks, logs, deckOf, extra: 5, now: NOW });
  assert.equal(more.byDeck.get('A'), 7);
  assert.equal(more.byDeck.get('B'), 24);
  // buildQueue takes the same limits
  const { queue } = buildQueue([inDeck('x', 'A'), inDeck('y', 'A'), inDeck('z', 'A'), inDeck('w', 'B')], new Map(), l, NOW);
  assert.deepEqual(queue.map(q => q.card.id), ['x', 'y', 'w']);
});

test('Play answers that were only logged do not use up new cards, applied ones do', () => {
  const decks = [{ id: 'A' }], deckOf = new Map([['p1', 'A'], ['p2', 'A'], ['p3', 'A']]);
  const logs = [
    { cardId: 'p1', timestamp: NOW - HOUR, state: NEW, source: 'play', applied: false, reason: 'new' },
    { cardId: 'p2', timestamp: NOW - HOUR, state: NEW, source: 'play', applied: false, reason: 'new-limit' },
    { cardId: 'p3', timestamp: NOW - HOUR, state: NEW, source: 'play', applied: true, reason: 'first' }
  ];
  assert.equal(newLimits({ perDay: 20, decks, logs, deckOf, now: NOW }).byDeck.get('A'), 19);
});

test('extra new cards only count on the day they were added', () => {
  assert.deepEqual(extraNewToday({ day: dayStart(NOW), n: 10 }, NOW), { all: 10, byDeck: {} });       // an old { day, n }: every deck
  assert.deepEqual(extraNewToday({ day: dayStart(NOW - DAY), n: 10 }, NOW), { all: 0, byDeck: {} });
  assert.deepEqual(extraNewToday({ day: dayStart(NOW - DAY), byDeck: { A: 5 } }, NOW), { all: 0, byDeck: {} });
  assert.deepEqual(extraNewToday(undefined, NOW), { all: 0, byDeck: {} });
});

test('review ahead: review cards due in the next few days, soonest first', () => {
  const cards = ['today', 'in1', 'in3', 'in9', 'learn', 'new'].map(card);
  const states = new Map([
    ['today', { state: REVIEW, due: NOW + HOUR }],
    ['in1', { state: REVIEW, due: NOW + DAY }],
    ['in3', { state: REVIEW, due: NOW + 3 * DAY }],
    ['in9', { state: REVIEW, due: NOW + 9 * DAY }],
    ['learn', { state: LEARNING, due: NOW + DAY }]
  ]);
  assert.deepEqual(aheadQueue(cards, states, 3, NOW).queue.map(q => q.card.id), ['in1', 'in3']);
  assert.deepEqual(aheadQueue(cards, states, 1, NOW).queue.map(q => q.card.id), ['in1']);
});

test('forgotten today: cards rated Again today, once each', () => {
  const cards = ['a', 'b', 'c', 'gone'].map(card);
  const states = new Map([['a', { state: 3, due: NOW }], ['b', { state: REVIEW, due: NOW + DAY }]]);
  const logs = [
    { cardId: 'b', timestamp: NOW - 2 * HOUR, rating: 1 },
    { cardId: 'a', timestamp: NOW - HOUR, rating: 1 },
    { cardId: 'b', timestamp: NOW - 30 * MIN, rating: 1 },
    { cardId: 'c', timestamp: NOW - HOUR, rating: 3 },
    { cardId: 'a', timestamp: NOW - DAY, rating: 1 },
    { cardId: 'deleted', timestamp: NOW - HOUR, rating: 1 }
  ];
  assert.deepEqual(forgottenQueue(cards, states, logs, NOW).queue.map(q => [q.card.id, q.kind]), [['b', 'review'], ['a', 'learn']]);
});


test('daily review limit: overall and per deck, learning cards never held back', () => {
  const cs = [inDeck('r1', 'A'), inDeck('r2', 'A'), inDeck('r3', 'B'), inDeck('r4', 'B'), inDeck('l1', 'A')];
  const states = new Map([
    ['r1', { state: REVIEW, due: NOW - 4 * DAY }], ['r2', { state: REVIEW, due: NOW - 3 * DAY }],
    ['r3', { state: REVIEW, due: NOW - 2 * DAY }], ['r4', { state: REVIEW, due: NOW - DAY }],
    ['l1', { state: LEARNING, due: NOW - 60000 }]
  ]);
  const ids = lim => buildQueue(cs, states, 0, NOW, lim).queue.map(q => q.card.id);
  assert.deepEqual(ids(Infinity), ['r1', 'r2', 'r3', 'r4', 'l1']);
  assert.deepEqual(ids(2), ['r1', 'r2', 'l1']);                                         // most overdue first
  assert.deepEqual(ids({ total: 10, byDeck: new Map([['A', 1]]) }), ['r1', 'r3', 'r4', 'l1']);
  const decks = [{ id: 'A', reviewPerDay: 2 }, { id: 'B' }];
  const deckOf = new Map([['r1', 'A'], ['r3', 'B']]);
  const logs = [
    { cardId: 'r1', timestamp: NOW - HOUR, state: REVIEW, source: 'review' },
    { cardId: 'r3', timestamp: NOW - HOUR, state: REVIEW, source: 'play', applied: true },
    { cardId: 'r3', timestamp: NOW - HOUR, state: REVIEW, source: 'play', applied: false },     // didn't count
    { cardId: 'r1', timestamp: NOW - HOUR, state: LEARNING, source: 'review' },                // not a review
    { cardId: 'r1', timestamp: NOW - DAY, state: REVIEW, source: 'review' }                    // yesterday
  ];
  const l = reviewLimits({ perDay: 10, decks, logs, deckOf, now: NOW });
  assert.equal(l.total, Infinity);
  assert.deepEqual([...l.byDeck], [['A', 1], ['B', 9]]);      // A has its own 2, B the preset 10
  assert.equal(reviewLimits({ perDay: null, decks: [], logs, deckOf, now: NOW }).total, Infinity);
});

test('subdecks: a parent deck\'s limits cap everything inside it', () => {
  // Psych (limit 3 new) › Unit 1 (limit 2) and Unit 2 (no limit of its own); Bio has no limit.
  const decks = [{ id: 'P', newPerDay: 3 }, { id: 'U1', parentId: 'P', newPerDay: 2 }, { id: 'U2', parentId: 'P' }, { id: 'B' }];
  const chains = new Map([['P', ['P']], ['U1', ['U1', 'P']], ['U2', ['U2', 'P']], ['B', ['B']]]);
  const fresh = ['u1a', 'u1b', 'u1c', 'u2a', 'u2b', 'b1'].map(id => inDeck(id, id.startsWith('u1') ? 'U1' : id.startsWith('u2') ? 'U2' : 'B'));
  const studiedToday = [{ cardId: 'old', timestamp: NOW - HOUR, state: NEW }];          // one new card done in Unit 2
  const deckOf = new Map([['old', 'U2']]);
  const l = newLimits({ perDay: 20, decks, logs: studiedToday, deckOf, now: NOW, chains });
  assert.deepEqual([...l.byDeck], [['P', 2], ['U1', 2], ['U2', 19], ['B', 20]]);       // Psych has 2 left (3 − 1 in Unit 2); the others use the preset 20
  assert.deepEqual(pickNew(fresh, l).map(c => c.id), ['u1a', 'u1b', 'b1']);            // Psych's 2 used by Unit 1, so none from Unit 2
  // reviews done in a subdeck count toward the parent
  const r = reviewLimits({ perDay: null, decks: [{ id: 'P', reviewPerDay: 5 }, { id: 'U1', parentId: 'P' }], logs: [{ cardId: 'x', timestamp: NOW - HOUR, state: REVIEW, source: 'review' }], deckOf: new Map([['x', 'U1']]), now: NOW, chains });
  assert.equal(r.byDeck.get('P'), 4);
});

test('newRoomFor / takeNewFor: Play in an exam deck respects the new-card limits', async () => {
  const { newRoomFor, takeNewFor } = await import('../js/queue.js');
  const chains = new Map([['kid', ['kid', 'par']], ['par', ['par']], ['other', ['other']]]);
  const limit = { total: 3, byDeck: new Map([['par', 2]]), chains };
  assert.equal(newRoomFor(limit, 'kid'), true);
  assert.equal(takeNewFor(limit, 'kid'), true);
  assert.equal(takeNewFor(limit, 'kid'), true);
  assert.equal(limit.total, 1);
  assert.equal(newRoomFor(limit, 'kid'), false);          // the parent deck's own limit is used up
  assert.equal(takeNewFor(limit, 'kid'), false);
  assert.equal(takeNewFor(limit, 'other'), true);         // another deck still has the overall limit
  assert.equal(newRoomFor(limit, 'other'), false);        // overall limit now 0
});

test('exam final pass: a card planned for today is due today, and the biggest gains come first', () => {
  const cards = ['planned', 'later', 'big', 'small', 'learnNow'].map(card);
  const states = new Map([
    ['planned', { state: REVIEW, due: NOW + 40 * DAY }],       // saved far away, but the exam plan brings it to today
    ['later', { state: REVIEW, due: NOW + 40 * DAY }],         // not planned: stays where it is
    ['big', { state: REVIEW, due: NOW - DAY }],
    ['small', { state: REVIEW, due: NOW - 5 * DAY }],
    ['learnNow', { state: LEARNING, due: NOW }]
  ]);
  const exam = { caps: new Map([['planned', dayStart(NOW)]]), gain: new Map([['planned', 0.2], ['big', 0.3], ['small', 0.01]]) };
  const { queue } = buildQueue(cards, states, 0, NOW, Infinity, exam);
  assert.deepEqual(queue.map(q => q.card.id), ['learnNow', 'big', 'planned', 'small']);     // 'later' is not due
  // without the exam: the usual order, most overdue first, and the far-off card stays away
  assert.deepEqual(buildQueue(cards, states, 0, NOW).queue.map(q => q.card.id), ['small', 'big', 'learnNow']);
});

test('exam final pass: the review limit keeps the biggest gains', () => {
  const cards = ['a', 'b', 'c'].map(card);
  const states = new Map(cards.map((c, i) => [c.id, { state: REVIEW, due: NOW - (i + 1) * DAY }]));
  const exam = { caps: new Map(), gain: new Map([['a', 0.01], ['b', 0.05], ['c', 0.2]]) };
  assert.deepEqual(buildQueue(cards, states, 0, NOW, 2, exam).queue.map(q => q.card.id), ['c', 'b']);
});

test('review ahead leaves out cards the exam brought to today', () => {
  const states = new Map([['a', { state: REVIEW, due: NOW + 40 * DAY }], ['b', { state: REVIEW, due: NOW + 2 * DAY }]]);
  assert.deepEqual(aheadQueue(['a', 'b'].map(card), states, 3, NOW).queue.map(q => q.card.id), ['b']);
  assert.deepEqual(aheadQueue(['a', 'b'].map(card), states, 3, NOW, new Map([['a', dayEnd(NOW) + HOUR]])).queue.map(q => q.card.id), ['a', 'b']);
});

// ---------- cloze siblings ----------
const sibCard = (id, note) => ({ id, deckId: 'd', front: id, back: id, ...(note ? { noteId: note, cloze: 1 } : {}) });

test('siblings: two due cards of one note show only one, the most overdue', () => {
  const cards = [sibCard('a1', 'A'), sibCard('a2', 'A'), sibCard('plain')];
  const states = new Map([['a1', { state: REVIEW, due: NOW - DAY }], ['a2', { state: REVIEW, due: NOW - 3 * DAY }], ['plain', { state: REVIEW, due: NOW - DAY }]]);
  const { queue } = buildQueue(cards, states, 5, NOW);
  assert.deepEqual(queue.map(q => q.card.id).sort(), ['a2', 'plain']);
});

// Every card Review will show today: the queue, then the learning cards waiting for their time.
const shown = q => [...q.queue, ...q.waiting].map(x => x.card.id);

test('siblings: a learning card comes before a review, a review before a new card', () => {
  let cards = [sibCard('r', 'A'), sibCard('l', 'A'), sibCard('n', 'A')];
  let states = new Map([['r', { state: REVIEW, due: NOW - DAY }], ['l', { state: LEARNING, due: NOW + 5 * MIN }]]);
  assert.deepEqual(shown(buildQueue(cards, states, 5, NOW)), ['l']);
  states = new Map([['r', { state: REVIEW, due: NOW - DAY }]]);
  assert.deepEqual(buildQueue(cards, states, 5, NOW).queue.map(q => q.card.id), ['r']);
  cards = [sibCard('n1', 'A'), sibCard('n2', 'A')];
  assert.deepEqual(buildQueue(cards, new Map(), 5, NOW).queue.map(q => q.card.id), ['n1']);         // new: the first one
  // a learning card due later today still holds its place
  states = new Map([['r', { state: REVIEW, due: NOW - DAY }], ['l', { state: LEARNING, due: NOW + 2 * HOUR }]]);
  const q = buildQueue([sibCard('r', 'A'), sibCard('l', 'A')], states, 5, NOW);
  assert.deepEqual([q.queue.length, q.waiting.map(w => w.card.id)], [0, ['l']]);
});

test('siblings: a card from the note answered today hides the others, but not itself coming back', () => {
  const cards = [sibCard('a1', 'A'), sibCard('a2', 'A'), sibCard('a3', 'A')];
  const logs = [{ cardId: 'a1', timestamp: NOW - HOUR, source: 'review' }, { cardId: 'a3', timestamp: NOW - DAY * 2, source: 'review' }, { cardId: 'a3', timestamp: NOW - HOUR, source: 'play', applied: false }];
  const answered = answeredNotes(logs, cards, NOW);
  assert.deepEqual([...answered.get('A')], ['a1']);
  const states = new Map([['a1', { state: LEARNING, due: NOW + 5 * MIN }], ['a2', { state: REVIEW, due: NOW - DAY }], ['a3', { state: REVIEW, due: NOW - DAY }]]);
  assert.deepEqual(shown(buildQueue(cards, states, 5, NOW, Infinity, null, answered)), ['a1']);
  // the learning card has been done with: only a2 and a3 left, and the note was answered today, so nothing shows
  states.set('a1', { state: REVIEW, due: NOW + 5 * DAY });
  assert.deepEqual(shown(buildQueue(cards, states, 5, NOW, Infinity, null, answered)), []);
});

test('siblings: learning cards are never held back, even when the whole note was answered today', () => {
  const cards = [sibCard('a1', 'A'), sibCard('a2', 'A'), sibCard('a3', 'A')];
  const logs = [{ cardId: 'a1', timestamp: NOW - HOUR, source: 'review' }, { cardId: 'a2', timestamp: NOW - HOUR, source: 'review' }];
  const answered = answeredNotes(logs, cards, NOW);
  const states = new Map([['a1', { state: LEARNING, due: NOW + 5 * MIN }], ['a2', { state: RELEARNING, due: NOW + 6 * MIN }], ['a3', { state: REVIEW, due: NOW - DAY }]]);
  assert.deepEqual(shown(buildQueue(cards, states, 5, NOW, Infinity, null, answered)).sort(), ['a1', 'a2']);   // a3 waits for tomorrow
});

test('siblings: a hidden sibling does not use up a new-card slot, and ordinary cards are untouched', () => {
  const cards = [sibCard('n1', 'A'), sibCard('n2', 'A'), sibCard('p1'), sibCard('p2')];
  const q = buildQueue(cards, new Map(), 2, NOW).queue.map(x => x.card.id);
  assert.deepEqual(q, ['n1', 'p1']);
  assert.deepEqual(limitSiblings([{ card: sibCard('x'), kind: 'review' }, { card: sibCard('y'), kind: 'review' }]).length, 2);
});

test('siblings: the boxes of one picture are one card a day, like cloze blanks', () => {
  const occCard = (id, n) => ({ id, deckId: 'd', noteId: 'PIC', front: id, back: '', backImage: 'm', occlusion: { n, w: 10, h: 10, masks: [{ id: 'a', n: 1, shape: 'rect', x: 0, y: 0, w: 0.1, h: 0.1 }, { id: 'b', n: 2, shape: 'rect', x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, { id: 'c', n: 3, shape: 'rect', x: 0.2, y: 0.5, w: 0.1, h: 0.1 }] } });
  const cards = [occCard('o1', 1), occCard('o2', 2), occCard('o3', 3), sibCard('plain')];
  const states = new Map([['o1', { state: REVIEW, due: NOW - DAY }], ['o2', { state: REVIEW, due: NOW - 3 * DAY }], ['o3', { state: REVIEW, due: NOW - 2 * DAY }], ['plain', { state: REVIEW, due: NOW - DAY }]]);
  assert.deepEqual(buildQueue(cards, states, 5, NOW).queue.map(q => q.card.id).sort(), ['o2', 'plain']);          // the most overdue box
  const answered = answeredNotes([{ cardId: 'o1', timestamp: NOW - HOUR, source: 'review' }], cards, NOW);
  states.set('o1', { state: REVIEW, due: NOW + 5 * DAY });
  assert.deepEqual(buildQueue(cards, states, 5, NOW, Infinity, null, answered).queue.map(q => q.card.id), ['plain']);   // answered today: no other box
});

// ---------- "back from a break" catch-up plan (B1) ----------
// 100 cards overdue by 10 days, plan over 5 days starting today. b99 is the most overdue.
const rescueSetup = (n = 100, deckId = 'd', prefix = 'b') => {
  const cards = [], states = new Map();
  for (let i = 0; i < n; i++) {
    const c = { id: `${prefix}${i}`, deckId, front: 'x', back: 'x' };
    cards.push(c);
    states.set(c.id, { cardId: c.id, state: REVIEW, due: NOW - 10 * DAY - i * MIN });
  }
  return { cards, states };
};
const plan = (over = {}) => ({ start: dayStart(NOW), days: 5, backlog: 100, pauseNew: true, at: NOW, ...over });
const todayQueue = (cards, states, rescue, now = NOW, newLimit = 20, reviewLimit = Infinity) =>
  buildQueue(cards, states, newLimit, now, reviewLimit, null, undefined, rescueToday(rescue, cards, states, new Set(), now));

test('rescue: day 1 of 5 allows a fifth, a done day allows none, a skipped day allows two fifths', () => {
  const { cards, states } = rescueSetup();
  assert.equal(rescueToday(plan(), cards, states, new Set(), NOW).allow, 20);
  assert.equal(todayQueue(cards, states, plan()).queue.length, 20);
  // 20 done today: they are no longer overdue (due in a few days), so 80 remain and none more are allowed
  for (let i = 0; i < 20; i++) states.get(`b${99 - i}`).due = NOW + 4 * DAY;
  // v4.8.1 review fix 2: allow is never below an equal split of what is left (ceil(80 / 5 days) = 16), so a deck made
  // exempt mid-plan cannot starve the rest. It used to be 0 here (a finished day allowed nothing more).
  assert.equal(rescueToday(plan(), cards, states, new Set(), NOW).allow, 16);
  assert.equal(todayQueue(cards, states, plan()).queue.filter(q => q.kind === 'review').length, 16);
  // nothing done on day 1, so on day 2 all 100 remain and floor(100*3/5)=60 may wait: 40 are allowed
  const fresh = rescueSetup();
  assert.equal(rescueToday(plan(), fresh.cards, fresh.states, new Set(), NOW + DAY).allow, 40);
});

test('rescue: the most overdue cards come first, and day N allows everything left', () => {
  const { cards, states } = rescueSetup();
  const q = todayQueue(cards, states, plan(), NOW, 0).queue;
  assert.equal(q[0].card.id, 'b99');
  assert.equal(q.length, 20);
  const last = rescueToday(plan(), cards, states, new Set(), NOW + 4 * DAY);        // day 5
  assert.equal(last.k, 5);
  assert.equal(last.allow, 100);
});

test('rescue: the plan ends after N days or when nothing is left, and is null without a plan', () => {
  const { cards, states } = rescueSetup();
  assert.equal(rescueToday(plan(), cards, states, new Set(), NOW + 5 * DAY), null);       // day 6
  assert.equal(rescueToday(null, cards, states, new Set(), NOW), null);
  assert.equal(rescueToday(plan(), cards, new Map(), new Set(), NOW), null);              // nothing overdue left
  assert.equal(rescueToday(plan(), cards, states, new Set(), NOW - DAY), null);           // before it starts
  assert.equal(todayQueue(cards, states, plan(), NOW + 5 * DAY, 0).queue.length, 100);    // back to normal: everything due
});

test('rescue: cards in exam decks are exempt, and other cards are never capped', () => {
  const a = rescueSetup(60, 'exam', 'e'), b = rescueSetup(60, 'plain', 'p');
  const cards = [...a.cards, ...b.cards], states = new Map([...a.states, ...b.states]);
  cards.push({ id: 'today', deckId: 'plain' }, { id: 'learn', deckId: 'plain' });
  states.set('today', { state: REVIEW, due: NOW + HOUR });       // due today, not overdue before the start
  states.set('learn', { state: LEARNING, due: NOW - MIN });
  const r = rescueToday(plan({ backlog: 60 }), cards, states, new Set(['exam']), NOW);
  assert.equal(r.remaining, 60);
  assert.equal(r.allow, 12);
  const q = buildQueue(cards, states, 0, NOW, Infinity, null, undefined, r).queue;
  assert.equal(q.filter(x => x.card.deckId === 'exam').length, 60);       // exam deck uncapped
  assert.equal(q.filter(x => x.card.id.startsWith('p')).length, 12);
  assert.ok(q.some(x => x.card.id === 'today') && q.some(x => x.card.id === 'learn'));
});

test('rescue: works together with the review limit', () => {
  const { cards, states } = rescueSetup();
  assert.equal(todayQueue(cards, states, plan(), NOW, 0, 15).queue.length, 15);       // allow 20, limit 15
  assert.equal(todayQueue(cards, states, plan(), NOW, 0, 50).queue.length, 20);       // allow 20, limit 50
});

test('rescue: cloze siblings still show once a day inside the plan', () => {
  const cards = [], states = new Map();
  for (let i = 0; i < 50; i++) for (const j of [1, 2]) {
    const c = { id: `n${i}_${j}`, deckId: 'd', noteId: `n${i}` };
    cards.push(c); states.set(c.id, { cardId: c.id, state: REVIEW, due: NOW - 5 * DAY - i * MIN });
  }
  const r = rescueToday(plan({ backlog: 100 }), cards, states, new Set(), NOW);
  const q = buildQueue(cards, states, 0, NOW, Infinity, null, undefined, { ...r, allow: 10 }).queue;
  assert.equal(q.length, 10);
  assert.equal(new Set(q.map(x => x.card.noteId)).size, 10);
});

test('rescue: pauseNew stops new cards in decks without an exam only', () => {
  const { cards, states } = rescueSetup(40);
  cards.push({ id: 'newPlain', deckId: 'd' }, { id: 'newExam', deckId: 'exam' });
  const r = rescueToday(plan({ backlog: 40 }), cards, states, new Set(['exam']), NOW);
  const paused = buildQueue(cards, states, 20, NOW, Infinity, null, undefined, r);
  assert.deepEqual(paused.queue.filter(x => x.kind === 'new').map(x => x.card.id), ['newExam']);
  assert.equal(paused.newAvailable, 2);                                       // how many new cards exist is unchanged
  const free = buildQueue(cards, states, 20, NOW, Infinity, null, undefined, { ...r, pauseNew: false });
  assert.equal(free.queue.filter(x => x.kind === 'new').length, 2);
  assert.equal(buildQueue(cards, states, 20, NOW).queue.filter(x => x.kind === 'new').length, 2);   // no plan: as before
});

test('rescue: day counting survives a daylight-saving change', () => {
  // A plan that starts on 24 Oct 2026 spans the end of daylight saving in Europe (25 Oct) and the US (1 Nov).
  const start = dayStart(new Date(2026, 9, 24, 12).getTime());
  const { cards, states } = rescueSetup(100);
  states.forEach(s => { s.due = start - 3 * DAY; });
  const p = { start, days: 10, backlog: 100, pauseNew: true, at: start };
  for (let k = 1; k <= 10; k++) {
    const day = new Date(2026, 9, 24 + k - 1, 12).getTime();
    assert.equal(rescueToday(p, cards, states, new Set(), day).k, k, `day ${k}`);
  }
  assert.equal(rescueToday(p, cards, states, new Set(), new Date(2026, 9, 24 + 10, 12).getTime()), null);
});

test('rescueOffer: only for a big, unusual pile; N is capped at RESCUE_MAX_DAYS (3, round2-plan section 9)', () => {
  assert.equal(rescueOffer({ backlog: 29, typicalDaily: 5, now: NOW }), null);               // under 30
  assert.equal(rescueOffer({ backlog: 35, typicalDaily: 20, now: NOW }), null);              // under twice a typical day
  const o = rescueOffer({ backlog: 120, typicalDaily: 20, now: NOW });
  assert.equal(RESCUE_MAX_DAYS, 3);
  assert.equal(o.n, 3);                                                                      // ceil(120/20) = 6, capped at 3 (was 5 before the round 2 decision)
  assert.equal(o.perDay, 40);
  assert.equal(rescueOffer({ backlog: 40, typicalDaily: 5, now: NOW }).n, 3);               // at least 3
  assert.equal(rescueOffer({ backlog: 900, typicalDaily: 20, now: NOW }).n, 3);              // at most 3 (was 5)
  assert.equal(rescueOffer({ backlog: 120, now: NOW }).typical, 20);                         // default typical day
  assert.equal(rescueOffer({ backlog: 120, typicalDaily: 20, now: NOW, active: true }), null);
  assert.equal(rescueOffer({ backlog: 120, typicalDaily: 20, now: NOW, dismissedDay: dayStart(NOW) }), null);
  assert.ok(rescueOffer({ backlog: 120, typicalDaily: 20, now: NOW, dismissedDay: dayStart(NOW) - DAY }));
  assert.equal(rescueOffer({ backlog: 120, typicalDaily: 20, now: NOW, lastStudyDay: NOW - 9 * DAY }).awayDays, 9);
});

test('rescue: an exam added mid-plan does not starve the other decks (review fix 2)', () => {
  const x = rescueSetup(90, 'X', 'x'), y = rescueSetup(60, 'Y', 'y');
  const cards = [...x.cards, ...y.cards], states = new Map([...x.states, ...y.states]);
  const p = plan({ days: 3, backlog: 150 });
  assert.equal(rescueToday(p, cards, states, new Set(), NOW).allow, 50);                          // day 1, no exam: 150 / 3
  const r = rescueToday(p, cards, states, new Set(['X']), NOW);                                   // exam on X added on day 1
  assert.equal(r.remaining, 60);
  assert.equal(r.allow, 20);                                                                      // Y gets ~20 a day (it was 0)
  assert.equal(buildQueue(cards, states, 0, NOW, Infinity, null, undefined, r).queue.filter(q => q.card.deckId === 'Y').length, 20);
  assert.equal(rescueToday(p, cards, states, new Set(['X']), NOW + 2 * DAY).allow, 60);          // the last day still allows everything left
});

test('pickedQueue: the given cards in the given order, skipping missing ones', async () => {
  const { pickedQueue } = await import('../js/queue.js');
  const cards = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const states = new Map([['a', { state: REVIEW }], ['b', { state: LEARNING }]]);
  const { queue, waiting } = pickedQueue(cards, states, ['c', 'zzz', 'a', 'c', 'b']);
  assert.deepEqual(queue.map(x => [x.card.id, x.kind]), [['c', 'new'], ['a', 'review'], ['b', 'learn']]);
  assert.deepEqual(waiting, []);
});

// ---- round 3, batch 1b: a card and its reverse card are one card a day, like cloze blanks ----
test('siblings: a card and its reverse card show one a day, each with its own schedule', () => {
  const pairCard = (id, reverse) => ({ id, deckId: 'd', noteId: 'PAIR', front: id, back: id, ...(reverse ? { reverse: true } : {}) });
  const cards = [pairCard('fwd'), pairCard('rev', true), sibCard('plain')];
  // new: only the forward card (it comes first in the order) is introduced today
  assert.deepEqual(buildQueue(cards, new Map(), 5, NOW).queue.map(q => q.card.id), ['fwd', 'plain']);
  // both due for review: the most overdue one shows
  const states = new Map([['fwd', { state: REVIEW, due: NOW - DAY }], ['rev', { state: REVIEW, due: NOW - 3 * DAY }], ['plain', { state: REVIEW, due: NOW - DAY }]]);
  assert.deepEqual(buildQueue(cards, states, 5, NOW).queue.map(q => q.card.id).sort(), ['plain', 'rev']);
  // the forward card answered today: the reverse card waits for tomorrow, though it is overdue
  const answered = answeredNotes([{ cardId: 'fwd', timestamp: NOW - HOUR, source: 'review' }], cards, NOW);
  states.set('fwd', { state: REVIEW, due: NOW + 5 * DAY });
  assert.deepEqual(buildQueue(cards, states, 5, NOW, Infinity, null, answered).queue.map(q => q.card.id), ['plain']);
  // tomorrow the reverse card is the one that shows
  assert.deepEqual(buildQueue(cards, states, 5, NOW + DAY).queue.map(q => q.card.id).sort(), ['plain', 'rev']);
});

test('spreadSiblings: cards of one note are never next to each other when the list allows', async () => {
  const { spreadSiblings } = await import('../js/queue.js');
  const c = (id, noteId) => ({ id, noteId });
  const items = [c('a1', 'A'), c('a2', 'A'), c('a3', 'A'), c('b1', 'B'), c('b2', 'B'), c('s', undefined), c('t', undefined)];
  const out = spreadSiblings(items);
  assert.equal(out.length, items.length);
  assert.deepEqual(out.map(x => x.id).sort(), items.map(x => x.id).sort());
  for (let i = 1; i < out.length; i++) assert.ok(!out[i].noteId || out[i].noteId !== out[i - 1].noteId, `${out[i - 1].id} then ${out[i].id}`);
  assert.equal(out[0].id, 'a1');                                       // the order changes as little as it must
  // nothing else to put between them: they stay together at the end
  assert.deepEqual(spreadSiblings([c('x', 'N'), c('y', 'N')]).map(x => x.id), ['x', 'y']);
  assert.deepEqual(spreadSiblings([]), []);
  // an ordinary list is left alone
  assert.deepEqual(spreadSiblings([c('p'), c('q'), c('r')]).map(x => x.id), ['p', 'q', 'r']);
  assert.deepEqual(spreadSiblings([{ card: { noteId: 'A' }, i: 1 }, { card: { noteId: 'A' }, i: 2 }, { card: { noteId: 'B' }, i: 3 }], x => x.card.noteId).map(x => x.i), [1, 3, 2]);
});

test('pickedQueue: spread keeps the order of the ids apart from separating siblings', async () => {
  const { pickedQueue } = await import('../js/queue.js');
  const cards = [{ id: 'a', noteId: 'N' }, { id: 'b', noteId: 'N' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(pickedQueue(cards, new Map(), ['a', 'b', 'c', 'd']).queue.map(x => x.card.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(pickedQueue(cards, new Map(), ['a', 'b', 'c', 'd'], { spread: true }).queue.map(x => x.card.id), ['a', 'c', 'b', 'd']);
});

// ---------- per-deck daily limits (v4.80): no overall total ----------
import { newPreset, reviewPreset, deckNewLimit, deckReviewLimit, extraFor, addExtraNew, recommendedReviews, limitChains, liftedReviewsToday, addLiftedReviews } from '../js/queue.js';

const range = (prefix, n, deckId) => Array.from({ length: n }, (_, i) => inDeck(`${prefix}${i}`, deckId));

test('limits: three decks each get their own new-card allowance, nothing is shared', () => {
  const decks = [{ id: 'A' }, { id: 'B' }, { id: 'C', newPerDay: 5 }];
  const fresh = [...range('a', 30, 'A'), ...range('b', 30, 'B'), ...range('c', 30, 'C')];
  const l = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), now: NOW });
  assert.equal(l.total, Infinity);
  const picked = pickNew(fresh, l);
  const by = d => picked.filter(c => c.deckId === d).length;
  assert.deepEqual([by('A'), by('B'), by('C')], [20, 20, 5]);
  assert.equal(picked.length, 45);
  // and Start builds the same thing
  assert.equal(buildQueue(fresh, new Map(), l, NOW).queue.filter(q => q.kind === 'new').length, 45);
});

test('limits: ten decks at 20 new each give up to 200 new cards', () => {
  const decks = Array.from({ length: 10 }, (_, i) => ({ id: 'D' + i }));
  const fresh = decks.flatMap(d => range(d.id + '-', 25, d.id));
  const l = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), now: NOW });
  assert.equal(pickNew(fresh, l).length, 200);
});

test('limits: a deck\'s own number replaces the preset, and a changed preset moves every deck on Preset', () => {
  const decks = [{ id: 'A', newPerDay: 7, reviewPerDay: 30 }, { id: 'B', newPerDay: null, reviewPerDay: null }];
  for (const preset of [20, 12]) {
    const l = newLimits({ perDay: preset, decks, logs: [], deckOf: new Map(), now: NOW });
    assert.deepEqual([l.byDeck.get('A'), l.byDeck.get('B')], [7, preset]);
    const r = reviewLimits({ perDay: preset * 10, decks, logs: [], deckOf: new Map(), now: NOW });
    assert.deepEqual([r.byDeck.get('A'), r.byDeck.get('B')], [30, preset * 10]);
  }
  assert.equal(deckNewLimit(decks[0], { newPerDay: 20 }), 7);
  assert.equal(deckNewLimit(decks[1], { newPerDay: 20 }), 20);
  assert.equal(deckReviewLimit(decks[1], { reviewLimit: 90 }), 90);
});

test('limits: parent and child. The parent caps the family, each child keeps its own limit', () => {
  const decks = [{ id: 'P', newPerDay: 6 }, { id: 'K1', parentId: 'P', newPerDay: 4 }, { id: 'K2', parentId: 'P' }];
  const chains = new Map([['P', ['P']], ['K1', ['K1', 'P']], ['K2', ['K2', 'P']]]);
  const fresh = [...range('p', 10, 'P'), ...range('x', 10, 'K1'), ...range('y', 10, 'K2')];
  const l = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), now: NOW, chains });
  const picked = pickNew(fresh, l);
  const by = d => picked.filter(c => c.deckId === d).length;
  assert.equal(picked.length, 6);                              // the parent's 6 covers itself and both children
  assert.deepEqual([by('P'), by('K1'), by('K2')], [6, 0, 0]);   // (the parent's own cards come first in the order)
  const kidsOnly = pickNew([...range('x', 10, 'K1'), ...range('y', 10, 'K2')], l);
  assert.deepEqual([kidsOnly.filter(c => c.deckId === 'K1').length, kidsOnly.filter(c => c.deckId === 'K2').length], [4, 2]);   // K1 stops at its own 4; K2 gets what the parent has left
  // studying only a subdeck: the same limits, so its own limit and its parent's both apply
  assert.equal(pickNew(range('x', 10, 'K1'), newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), now: NOW, chains })).length, 4);
});

test('limits: reviews have no limit by default, and a reviewLimit someone already set carries over as the preset', () => {
  assert.equal(reviewPreset({}), Infinity);
  assert.equal(reviewPreset({ reviewLimit: null }), Infinity);     // as before v4.80: no limit
  assert.equal(reviewPreset({ reviewLimit: 60 }), 60);             // kept as the preset
  assert.equal(newPreset({}), 20);
  assert.equal(newPreset({ newPerDay: 35 }), 35);
  // with no setting at all, 250 due reviews in one deck are all shown
  const cs = range('r', 250, 'A');
  const states = new Map(cs.map((c, i) => [c.id, { state: REVIEW, due: NOW - (i + 1) * HOUR }]));
  const l = reviewLimits({ perDay: reviewPreset({}), decks: [{ id: 'A' }], logs: [], deckOf: new Map(), now: NOW });
  assert.equal(l.byDeck.size, 0);
  assert.equal(buildQueue(cs, states, 0, NOW, l).queue.length, 250);
  assert.equal(recommendedReviews(20), 200);
  assert.equal(recommendedReviews(7), 70);
  assert.equal(recommendedReviews(0), 200);   // a new limit of 0 does not pre-fill a review limit of 1
});

test('limits: each deck\'s review limit is its own too', () => {
  const cs = [...range('a', 5, 'A'), ...range('b', 5, 'B')];
  const states = new Map(cs.map((c, i) => [c.id, { state: REVIEW, due: NOW - (i + 1) * HOUR }]));
  const l = reviewLimits({ perDay: 3, decks: [{ id: 'A' }, { id: 'B', reviewPerDay: 4 }], logs: [], deckOf: new Map(), now: NOW });
  const q = buildQueue(cs, states, 0, NOW, l).queue;
  assert.deepEqual([q.filter(x => x.card.deckId === 'A').length, q.filter(x => x.card.deckId === 'B').length], [3, 4]);
});

test('limits: learning cards are never held back, even when the deck\'s review limit is used up', () => {
  const cs = [inDeck('r1', 'A'), inDeck('l1', 'A'), inDeck('l2', 'A')];
  const states = new Map([['r1', { state: REVIEW, due: NOW - DAY }], ['l1', { state: LEARNING, due: NOW - MIN }], ['l2', { state: LEARNING, due: NOW - 2 * MIN }]]);
  const l = reviewLimits({ perDay: 1, decks: [{ id: 'A' }], logs: [{ cardId: 'r1', timestamp: NOW - HOUR, state: REVIEW, source: 'review' }], deckOf: new Map([['r1', 'A']]), now: NOW });
  assert.equal(l.byDeck.get('A'), 0);
  assert.deepEqual(buildQueue(cs, states, 0, NOW, l).queue.map(q => q.card.id).sort(), ['l1', 'l2']);
});

test('limits: Custom study extra new cards are per deck, and an old { day, n } still means every deck', () => {
  const decks = [{ id: 'A' }, { id: 'B' }, { id: 'K', parentId: 'A' }];
  const day = dayStart(NOW);
  const perDeck = extraNewToday({ day, byDeck: { A: 10 } }, NOW);
  const l = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), extra: perDeck, now: NOW });
  assert.deepEqual([l.byDeck.get('A'), l.byDeck.get('B'), l.byDeck.get('K')], [30, 20, 20]);      // only A is raised
  const legacy = extraNewToday({ day, n: 5 }, NOW);
  const l2 = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), extra: legacy, now: NOW });
  assert.deepEqual([l2.byDeck.get('A'), l2.byDeck.get('B'), l2.byDeck.get('K')], [25, 25, 25]);
  assert.equal(extraFor(legacy, 'B'), 5);
  assert.equal(extraFor(perDeck, 'B'), 0);
  assert.equal(extraFor(3, 'anything'), 3);
  // adding more today stacks, keeps an old all-decks number, and starts fresh on a new day
  const added = addExtraNew({ day, n: 5, byDeck: { A: 10 } }, ['A', 'B'], 10, NOW);
  assert.deepEqual(extraNewToday(added, NOW), { all: 5, byDeck: { A: 20, B: 10 } });
  assert.deepEqual(extraNewToday(addExtraNew({ day: day - DAY, byDeck: { A: 99 } }, ['B'], 4, NOW), NOW), { all: 0, byDeck: { B: 4 } });
});

test('limits: studied-today counts per deck, so one deck being finished does not use up another', () => {
  const decks = [{ id: 'A' }, { id: 'B' }];
  const deckOf = new Map(Array.from({ length: 20 }, (_, i) => ['a' + i, 'A']));
  const logs = [...deckOf.keys()].map(id => ({ cardId: id, timestamp: NOW - HOUR, state: NEW }));
  const l = newLimits({ perDay: 20, decks, logs, deckOf, now: NOW });
  assert.deepEqual([l.byDeck.get('A'), l.byDeck.get('B')], [0, 20]);
  assert.deepEqual(pickNew([...range('a', 3, 'A'), ...range('b', 3, 'B')], l).map(c => c.id), ['b0', 'b1', 'b2']);
});

test('limits: due reviews and learning cards come before new cards (new cards follow)', () => {
  const cs = [inDeck('n1', 'A'), inDeck('r1', 'A'), inDeck('r2', 'A'), inDeck('l1', 'A'), inDeck('n2', 'A')];
  const states = new Map([['r1', { state: REVIEW, due: NOW - 2 * DAY }], ['r2', { state: REVIEW, due: NOW - DAY }], ['l1', { state: LEARNING, due: NOW - MIN }]]);
  for (const order of ['mixed', 'before', 'after']) {
    const q = buildQueue(cs, states, 5, NOW, Infinity, null, undefined, null, order).queue;
    const firstNew = q.findIndex(x => x.kind === 'new');
    const lastReview = q.map(x => x.kind).lastIndexOf('review');
    assert.ok(lastReview < firstNew, `${order}: every review comes before the first new card`);
    if (order !== 'after') assert.ok(q.findIndex(x => x.kind === 'learn') < firstNew, `${order}: learning cards too`);
  }
});

test('limits: a parent on the Preset does not cap its subdecks; a parent with its own limit does', () => {
  const kids = [{ id: 'K1', parentId: 'P' }, { id: 'K2', parentId: 'P' }];
  const chains = new Map([['P', ['P']], ['K1', ['K1', 'P']], ['K2', ['K2', 'P']]]);
  const fresh = [...range('p', 30, 'P'), ...range('x', 30, 'K1'), ...range('y', 30, 'K2')];
  const run = parent => {
    const decks = [parent, ...kids];
    const l = newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), now: NOW, chains });
    const p = pickNew(fresh, l);
    return ['P', 'K1', 'K2'].map(d => p.filter(c => c.deckId === d).length);
  };
  assert.deepEqual(run({ id: 'P' }), [20, 20, 20]);                 // Preset parent: everyone has their own 20
  assert.deepEqual(run({ id: 'P', newPerDay: 25 }), [25, 0, 0]);    // the parent's own 25 covers itself and both children
  // the same for reviews, and a lifted deck has no limit left
  const cs = [...range('a', 5, 'P'), ...range('b', 5, 'K1')];
  const states = new Map(cs.map((c, i) => [c.id, { state: REVIEW, due: NOW - (i + 1) * HOUR }]));
  const rev = (parent, lifted) => buildQueue(cs, states, 0, NOW, reviewLimits({ perDay: 3, decks: [parent, ...kids], logs: [], deckOf: new Map(), now: NOW, chains, lifted })).queue.length;
  assert.equal(rev({ id: 'P' }), 6);                                // P 3 + K1 3
  assert.equal(rev({ id: 'P', reviewPerDay: 4 }), 4);               // the parent's own 4 covers the family
  assert.equal(rev({ id: 'P', reviewPerDay: 4 }, new Set(['P', 'K1', 'K2'])), 10);
  assert.deepEqual([...limitChains([{ id: 'P', newPerDay: 3 }, { id: 'K', parentId: 'P' }], new Map([['P', ['P']], ['K', ['K', 'P']]]), 'newPerDay').get('K')], ['K', 'P']);
  assert.deepEqual([...limitChains([{ id: 'P' }, { id: 'K', parentId: 'P' }], new Map([['P', ['P']], ['K', ['K', 'P']]]), 'newPerDay').get('K')], ['K']);
});

test('limits: Review N more is per deck, per day', () => {
  assert.deepEqual([...liftedReviewsToday({ day: dayStart(NOW), byDeck: { A: true } }, NOW)], ['A']);
  assert.equal(liftedReviewsToday({ day: dayStart(NOW - DAY), byDeck: { A: true } }, NOW).size, 0);      // gone the next day
  assert.equal(liftedReviewsToday(null, NOW).size, 0);
  const v = addLiftedReviews({ day: dayStart(NOW), byDeck: { A: true } }, ['B'], NOW);
  assert.deepEqual(Object.keys(v.byDeck).sort(), ['A', 'B']);
  assert.deepEqual(Object.keys(addLiftedReviews({ day: dayStart(NOW - DAY), byDeck: { A: true } }, ['B'], NOW).byDeck), ['B']);
});

test('limits: Custom study on a subdeck only still gives it new cards when a parent has its own limit', () => {
  // (today.js adds the extra to the picked decks and to parents with their own limit)
  const decks = [{ id: 'P', newPerDay: 5 }, { id: 'K', parentId: 'P', newPerDay: 5 }];
  const chains = new Map([['P', ['P']], ['K', ['K', 'P']]]);
  const fresh = range('x', 30, 'K');
  const count = extra => pickNew(fresh, newLimits({ perDay: 20, decks, logs: [], deckOf: new Map(), extra, now: NOW, chains })).length;
  assert.equal(count(0), 5);
  assert.equal(count(extraNewToday(addExtraNew(null, ['K'], 10, NOW), NOW)), 5);             // only the subdeck raised: the parent still caps it
  assert.equal(count(extraNewToday(addExtraNew(null, ['K', 'P'], 10, NOW), NOW)), 15);       // the parent with its own limit raised too
  // and a parent on the Preset never held it back
  assert.equal(pickNew(fresh, newLimits({ perDay: 20, decks: [{ id: 'P' }, { id: 'K', parentId: 'P', newPerDay: 5 }], logs: [], deckOf: new Map(), extra: extraNewToday(addExtraNew(null, ['K'], 10, NOW), NOW), now: NOW, chains })).length, 15);
});
