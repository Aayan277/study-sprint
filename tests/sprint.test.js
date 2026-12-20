import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, addWaiting, REVIEW, LEARNING } from '../js/queue.js';
import { dayEnd } from '../js/days.js';
import { examSchedule } from '../js/exam.js';
import { startSprint, nextSprintCard, ratedSprint, sprintEstimate } from '../js/sprint.js';

const now = new Date(2026, 9, 7, 14).getTime(), day = 86400000;
const card = id => ({ id, deckId: 'd' });
const review = (id, due = now, stability = 5, difficulty = 5) =>
  ({ id, state: REVIEW, due, stability, difficulty, lastReview: now - 5 * day });
const many = n => Array.from({ length: n }, (_, i) => review(String(i)));
const logs = gap => Array.from({ length: 10 }, (_, i) => ({ source: 'review', timestamp: now - i * gap }));
const ids = xs => xs.map(x => x.card.id);

function setup(states, { minutes = 5, history = [], settings = {}, decks = [{ id: 'd' }],
  fresh = [], exam, rescue, limit = Infinity, cards = states.map(s => card(s.id)).concat(fresh) } = {}) {
  const statesById = new Map(states.map(st => [st.id, st]));
  const built = buildQueue(cards, statesById, Infinity, now, limit, exam, undefined, rescue, settings.learnOrder);
  const args = { ...built, minutes, data: { history, decks, settings, statesById }, exam, now };
  const before = structuredClone(args);
  const session = startSprint(args);
  assert.deepEqual(args, before);
  return { session, args };
}

test('5/10/20 minute estimates use real review gaps and ignore game and imported answers', () => {
  for (const minutes of [5, 10, 20]) {
    const history = [...logs(10000), ...logs(3000).map(l => ({ ...l, source: 'play' })),
      ...logs(4000).map(l => ({ ...l, source: 'anki' }))];
    const { session } = setup(many(150), { history, minutes });
    assert.deepEqual(sprintEstimate(session, now), { cards: minutes * 6, fresh: 0 });
    assert.equal(session.queue.length, 150);
  }
  assert.equal(sprintEstimate(setup(many(100)).session, now).cards, 37);
  for (const minutes of [0, NaN, Infinity, '5', -10]) assert.throws(() => setup([], { minutes }), RangeError);
});

test('due cards before new, oldest overdue day first, then recall and difficulty', () => {
  const { session } = setup([review('strong', now, 20), review('weak', now, 1),
    review('old', now - 2 * day, 30), review('hard', now, 1, 9)], { fresh: [card('n'), card('m')] });
  assert.deepEqual(ids(session.queue), ['old', 'hard', 'weak', 'strong', 'n', 'm']);
});

test('a real exam final pass keeps gain order and pulled-forward cards ahead of the backlog', () => {
  const states = [review('old', now - day), review('low'), review('high', now + 4 * day)];
  const cards = [card('old'), ...['low','high'].map(id => ({ id, deckId: 'exam' }))];
  const decks = [{ id: 'd' }, { id: 'exam', examDate: '2026-10-08' }];
  const exam = examSchedule(decks, cards, new Map(states.map(s => [s.id, s])), now,
    st => st.id === 'high' ? 0.8 : 0.2, new Map([['high', now]]));
  const { session } = setup(states, { cards, decks, exam });
  assert.deepEqual(ids(session.queue), ['high', 'low', 'old']);
});

test('no back door around sibling exclusions, catch-up, daily limits or a paused new queue', () => {
  const states = many(6).map(s => ({ ...s, due: now - day }));
  const cards = states.map((s, i) => ({ ...card(s.id), noteId: i < 2 ? 'same' : s.id })).concat(card('new'));
  const rescue = { cutoff: now, allow: 2, pauseNew: true };
  for (const limit of [1, 5]) {
    const { session } = setup(states, { rescue, limit, cards });
    assert.deepEqual(ids(session.queue), ['0', '2'].slice(0, limit));
  }
});

test('new cards budget inherited learning steps without blocking a later real repeat', () => {
  const decks = [{ id: 'parent', options: { learningSteps: '1m 1d' } }, { id: 'd', parentId: 'parent' }];
  const { session } = setup([], { decks, fresh: many(30).map(s => card(s.id)), history: logs(10000) });
  assert.deepEqual(sprintEstimate(session, now), { cards: 15, fresh: 15 });
  const { item } = nextSprintCard(session, now);
  addWaiting(session.waiting, { ...item, kind: 'learn', due: now + 60000 });
  assert.equal(nextSprintCard(session, now + 60000).item.card.id, item.card.id);
  assert.equal(nextSprintCard(session, now + 285000).stop, 'time');
  assert.equal(session.queue.length, 29);
});

test('never pulls future learning steps early, even when they are all that remain', () => {
  for (const learnOrder of ['mixed', 'before', 'after']) {
    const { session } = setup([{ id: 'later', state: LEARNING, due: now + 60000 }], { settings: { learnOrder } });
    assert.equal(nextSprintCard(session, now).stop, 'waiting');
    assert.equal(nextSprintCard(session, now + 60000).item.card.id, 'later');
    assert.equal(nextSprintCard(session, now + 70000).stop, 'complete');
  }
});

test('respects learning after reviews, including cards requeued during the sprint', () => {
  const { session } = setup(many(2), { settings: { learnOrder: 'after' } });
  const { item } = nextSprintCard(session, now);
  addWaiting(session.waiting, { ...item, kind: 'learn', due: now + 30000 });
  assert.equal(nextSprintCard(session, now + 30000).item.card.id, '1');
  assert.equal(nextSprintCard(session, now + 40000).item.card.id, '0');
});

test('faster and slower ratings adapt estimates, idle time and taps do not poison pace', () => {
  const { session } = setup(many(100));
  const initial = session.sprint;
  for (const ms of [NaN, 0, 100, 46000]) assert.equal(ratedSprint(initial, ms), initial);
  session.sprint = ratedSprint(initial, 24000);
  assert.equal(sprintEstimate(session, now + 24000).cards, 23);
  session.sprint = ratedSprint(initial, 4000);
  assert.equal(sprintEstimate(session, now + 4000).cards, 42);
  assert.equal(initial.cardMs, 8000);
});

test('stopping preserves every remaining card and the original review queue, with no ratings or schedule changes', () => {
  const { session, args } = setup(many(80));
  const original = structuredClone(args);
  const shown = [];
  for (let t = now; ; t += 8000) {
    const result = nextSprintCard(session, t);
    if (result.stop) { assert.equal(result.stop, 'time'); break; }
    shown.push(result.item);
  }
  assert.equal(shown.length, 37);
  assert.deepEqual(shown.concat(session.queue), original.queue);
  assert.deepEqual(args, original);
  assert.equal(nextSprintCard(session, now + 301000).stop, 'time');
  assert.equal(session.queue.length, 43);
});

test('a sprint cannot continue past the study day rollover', () => {
  const { args } = setup(many(2));
  const end = dayEnd(now);
  const session = startSprint({ ...args, now: end - 9000 });
  assert.ok(nextSprintCard(session, end - 9000).item);
  assert.equal(nextSprintCard(session, end).stop, 'time');
});

test('a due learning step still fits when a new card would run over budget', () => {
  for (const learnOrder of ['before', 'mixed', 'after']) {
    const { session } = setup([{ id: 'repeat', state: LEARNING, due: now }], {
      settings: { learnOrder }, fresh: [card('new')]
    });
    const t = session.sprint.endsAt - 9000;
    assert.equal(nextSprintCard(session, t).item.card.id, 'repeat');
    assert.equal(nextSprintCard(session, t + 8000).stop, 'time');
    assert.deepEqual(ids(session.queue), ['new']);
  }
});

test('FSRS-6 and FSRS-7 do not change eligibility or write memory during planning', () => {
  for (const settings of [{ fsrsVersion: 7 }, { fsrsVersion: 6 }]) {
    const { session, args } = setup(many(10), { settings });
    const before = structuredClone(args);
    assert.equal(sprintEstimate(session, now).cards, 10);
    assert.deepEqual(args, before);
  }
});
