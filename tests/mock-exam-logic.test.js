// The Practice test rules: building a test, grading, scores by tag and subdeck, weakest-first order, resume state, history.
// Run with: node --test tests/test-logic.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  elapsedFor, recentMisses, buildTest, askable, reviewIndices, retryQuestions, cleanCfg, defaultKinds, prepareTest, weakOrder, scoreRun, gradeAnswer, isAnswered, givenText, byTag, byDeck, missedIds, tagChoices, narrowByTags,
  newRun, newState, parseRun, timeLeft, retakeRun, addResult, recentResults, cleanHistory, cleanPrefs, clock, UNTAGGED, HISTORY_MAX, RUN_MAX_AGE
} from '../js/mock-exam-logic.js';

// a tiny seeded random, so the tests are repeatable
const seeded = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const card = (i, o = {}) => ({ id: 'c' + i, deckId: 'd', front: `Term ${i}`, back: `Meaning ${i} text`, tags: [i % 2 ? 'odd' : 'even'], ...o });
const cards = n => Array.from({ length: n }, (_, i) => card(i));

test('cleanCfg keeps good choices and repairs bad ones', () => {
  const c = cleanCfg({ count: 9999, kinds: ['mc', 'nope'], limit: -3, order: 'x', counts: 'yes', tags: ['Bio', 5] });
  assert.deepEqual(c, { count: 20, kinds: ['mc'], limit: 0, order: 'random', counts: false, tags: ['bio'] });
  assert.equal(cleanCfg({ counts: true, order: 'weak', count: 'all', limit: 30 }).counts, true);
  assert.deepEqual(cleanCfg(null).kinds, ['typing', 'cloze']);
  assert.deepEqual(cleanCfg({ kinds: ['unknown'] }).kinds, ['typing', 'cloze']);
});

test('buildTest: the number of questions, no card twice, a mix of kinds', () => {
  const { questions, available } = buildTest(cards(30), { count: 10, kinds: ['mc', 'typing', 'cloze', 'tf'] }, { rnd: seeded() });
  assert.equal(questions.length, 10);
  assert.equal(available, 30);
  assert.equal(new Set(questions.map(q => q.cardId)).size, 10);
  const kinds = new Set(questions.map(q => q.kind));
  assert.ok(kinds.has('mc') && kinds.has('typing') && kinds.has('tf'), 'mixed: ' + [...kinds]);
  for (const q of questions) {
    if (q.kind === 'mc') { assert.ok(q.options.length >= 3 && q.options.includes(q.answer)); assert.equal(q.options.length, q.optIds.length); }
    if (q.kind === 'tf') assert.equal(q.truth, q.shown === q.answer);
  }
});

test('buildTest: All asks every card, and a count bigger than the deck asks all of them', () => {
  assert.equal(buildTest(cards(12), { count: 'all' }, { rnd: seeded() }).questions.length, 12);
  assert.equal(buildTest(cards(6), { count: 50 }, { rnd: seeded() }).questions.length, 6);
});

test('buildTest: All stops at 200 questions', () => {
  const { questions, available } = buildTest(cards(260), { count: 'all', kinds: ['typing'] }, { rnd: seeded() });
  assert.equal(questions.length, 200);
  assert.equal(available, 260);
});

test('buildTest: only the chosen kinds are used', () => {
  const { questions } = buildTest(cards(20), { count: 10, kinds: ['typing'] }, { rnd: seeded() });
  assert.ok(questions.length === 10 && questions.every(q => q.kind === 'typing' && q.qtype === 'typing'));
});

test('multiple choice and true or false need 4 different answers; typed questions do not', () => {
  const few = cards(3);
  const { questions } = buildTest(few, { count: 10 }, { rnd: seeded() });
  assert.equal(questions.length, 3);
  assert.ok(questions.every(q => q.kind === 'typing'));
  assert.equal(askable(few, { kinds: ['mc'] }).able.length, 0);
});

test('cloze cards are asked as a blank, and only cloze cards', () => {
  const cl = Array.from({ length: 5 }, (_, i) => card(i, { noteId: 'n' + i, cloze: 1, front: `The […] of ${i}`, back: `answer ${i}` }));
  const mix = [...cl, ...cards(10).map(c => ({ ...c, id: 'p' + c.id }))];
  const { questions } = buildTest(mix, { count: 'all', kinds: ['cloze', 'tf'] }, { rnd: seeded() });
  const blanks = questions.filter(q => q.kind === 'cloze');
  assert.equal(blanks.length, 5);
  assert.ok(blanks.every(q => q.prompt.includes('[…]') && q.cardId.startsWith('c') && q.qtype === 'typing'));
  assert.ok(questions.filter(q => q.kind === 'tf').every(q => q.cardId.startsWith('pc')));
});

test('cloze siblings of one note: one question each when not asking for all', () => {
  const sib = Array.from({ length: 6 }, (_, i) => card(i, { noteId: 'same', cloze: i + 1, front: `[…] ${i}`, back: `a${i}` }));
  const others = cards(8).map(c => ({ ...c, id: 'o' + c.id }));
  const { questions } = buildTest([...sib, ...others], { count: 8, kinds: ['typing', 'cloze'] }, { rnd: seeded() });
  assert.equal(questions.filter(q => q.cardId.startsWith('c')).length, 1);
});

test('narrowing by tags keeps only those cards, folders included', () => {
  const cs = [card(1, { tags: ['bio::cells'] }), card(2, { tags: ['chem'] }), card(3, { tags: [] })];
  assert.deepEqual(narrowByTags(cs, ['bio']).map(c => c.id), ['c1']);
  assert.equal(narrowByTags(cs, []).length, 3);
  assert.deepEqual(tagChoices(cs).map(t => t.tag).sort(), ['bio', 'chem']);
  const { questions } = buildTest(cards(20), { count: 'all', tags: ['odd'] }, { rnd: seeded() });
  assert.equal(questions.length, 10);
  assert.ok(questions.every(q => q.tags.includes('odd')));
});

test('weakOrder: lowest recall first, never studied last, more lapses break a tie', () => {
  const cs = cards(5);
  const r = { c0: 0.9, c1: 0.4, c2: null, c3: 0.4, c4: 0.7 };
  const lapses = { c3: 3 };
  assert.deepEqual(weakOrder(cs, c => r[c.id], c => lapses[c.id] || 0, seeded()).map(c => c.id), ['c3', 'c1', 'c4', 'c0', 'c2']);
});

test('Weakest first: the test takes the weakest cards, weakest first', () => {
  const cs = cards(20);
  const { questions } = buildTest(cs, { count: 5, order: 'weak' }, { recallOf: c => (+c.id.slice(1) + 1) / 100, rnd: seeded() });
  assert.deepEqual(questions.map(q => q.cardId), ['c0', 'c1', 'c2', 'c3', 'c4']);
});

test('grading: multiple choice, true or false, typed with typos and accepted answers, blanks', () => {
  const mc = { kind: 'mc', options: ['x', 'right', 'y'], answer: 'right', tags: [] };
  assert.ok(gradeAnswer(mc, 1) && !gradeAnswer(mc, 0) && !gradeAnswer(mc, null));
  const tf = { kind: 'tf', shown: 'a', answer: 'b', truth: false, tags: [] };
  assert.ok(gradeAnswer(tf, false) && !gradeAnswer(tf, true) && !gradeAnswer(tf, null));
  const ty = { kind: 'typing', answer: 'mitochondria', accept: ['powerhouse'], tags: [] };
  assert.ok(gradeAnswer(ty, 'Mitochondria') && gradeAnswer(ty, 'mitochondra') && gradeAnswer(ty, 'powerhouse'));
  assert.ok(!gradeAnswer(ty, 'nucleus') && !gradeAnswer(ty, '   ') && !gradeAnswer(ty, null));
  assert.equal(isAnswered(ty, '  '), false);
  assert.equal(givenText(mc, 1), 'right');
  assert.equal(givenText(tf, true), 'True');
});

test('scoreRun counts blanks as wrong and rounds the percentage', () => {
  const qs = [0, 1, 2].map(i => ({ kind: 'mc', options: ['a', 'b'], answer: 'a', tags: [], cardId: 'c' + i }));
  const s = scoreRun(qs, [0, 1, null]);
  assert.deepEqual([s.total, s.correct, s.wrong, s.answered, s.unanswered, s.pct], [3, 1, 2, 2, 1, 33]);
  assert.deepEqual(missedIds(qs, s.per), ['c1', 'c2']);
  assert.equal(scoreRun([], []).pct, 0);
});

test('score by tag (a question counts in each of its tags, untagged apart) and by subdeck, weakest first', () => {
  const mk = (id, deckId, tags) => ({ kind: 'mc', options: ['a', 'b'], answer: 'a', tags, cardId: id, deckId });
  const qs = [mk('1', 'd', ['bio', 'cells']), mk('2', 'd', ['bio']), mk('3', 's', ['chem']), mk('4', 's', [])];
  const s = scoreRun(qs, [0, 1, 0, 1]);
  const t = byTag(qs, s.per);
  assert.deepEqual(t.map(g => [g.key, g.correct, g.total, g.pct]), [[UNTAGGED, 0, 1, 0], ['bio', 1, 2, 50], ['cells', 1, 1, 100], ['chem', 1, 1, 100]]);
  const d = byDeck(qs, s.per);
  assert.deepEqual(d.map(g => [g.key, g.pct]), [['d', 50], ['s', 50]]);
});

test('a test in progress: save, resume, damaged and old data, time left', () => {
  const { questions } = buildTest(cards(10), { count: 5, limit: 10 }, { rnd: seeded() });
  const now = 1_000_000;
  const run = newRun({ count: 5, limit: 10 }, questions, 'd', now, 'id1');
  const st = newState(run, now);
  st.answers[0] = questions[0].kind === 'tf' ? true : questions[0].kind === 'mc' ? 1 : 'typed';
  st.i = 2; st.elapsed = 120000; st.flags[1] = true;
  const back = parseRun(JSON.stringify(run), JSON.stringify(st), now + 1000);
  assert.deepEqual(back.state.answers, st.answers);
  assert.equal(back.state.i, 2);
  assert.equal(back.run.questions.length, 5);
  assert.equal(timeLeft(back.run, back.state), 8 * 60000);
  assert.equal(timeLeft(newRun({ limit: 0 }, questions, 'd', now), st), Infinity);
  assert.equal(parseRun('{nope', JSON.stringify(st), now), null);
  assert.equal(parseRun(JSON.stringify(run), JSON.stringify({ ...st, id: 'other' }), now), null);
  assert.equal(parseRun(JSON.stringify(run), JSON.stringify({ ...st, answers: [1] }), now), null);
  assert.equal(parseRun(JSON.stringify(run), JSON.stringify(st), now + RUN_MAX_AGE + 1), null);
  assert.equal(parseRun(null, null, now), null);
  const again = retakeRun(back.run, now + 5);
  assert.deepEqual(again.questions, back.run.questions);
  assert.notEqual(again.id, back.run.id);
});

test('results history: newest last, at most ten, junk dropped, recent ones newest first', () => {
  let h = {};
  for (let i = 0; i < 12; i++) h = addResult(h, 'd', { at: i + 1, pct: i * 5, correct: i, total: 20, secs: 60 });
  assert.equal(h.d.length, HISTORY_MAX);
  assert.equal(h.d.at(-1).at, 12);
  assert.deepEqual(recentResults(h, 'd', 3).map(r => r.at), [12, 11, 10]);
  assert.deepEqual(recentResults(h, 'other'), []);
  assert.deepEqual(cleanHistory({ d: [{ at: 1, pct: 150, correct: 3, total: 4 }, { at: 'x' }, null], e: 'junk' }), { d: [{ at: 1, pct: 100, correct: 3, total: 4, secs: 0 }] });
  assert.deepEqual(cleanPrefs({ d: { count: 30 }, e: 5 }).d.count, 30);
  assert.equal(cleanPrefs({ e: 5 }).e, undefined);
});

test('a result of one test is added only once', () => {
  let h = addResult({}, 'd', { run: 't1', at: 1, pct: 50, correct: 1, total: 2, secs: 5 });
  h = addResult(h, 'd', { run: 't1', at: 2, pct: 50, correct: 1, total: 2, secs: 5 });
  h = addResult(h, 'd', { run: 't2', at: 3, pct: 100, correct: 2, total: 2, secs: 5 });
  assert.deepEqual(h.d.map(r => r.run), ['t1', 't2']);
});

test('clock formats minutes and hours', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65000), '1:05');
  assert.equal(clock(3725000), '1:02:05');
});

test('buildTest: backs that open with the same lead never give two options that look alike, and grading stays right', async () => {
  const { optionText } = await import('../js/format.js');
  const deck = [
    ...Array.from({ length: 4 }, (_, i) => card(i, { back: `Graves disease\n\nExplanation number ${i} of the same answer.` })),
    ...Array.from({ length: 6 }, (_, i) => card(10 + i, { back: `Answer:\n\nThing ${i}` })),
    ...Array.from({ length: 6 }, (_, i) => card(20 + i, { back: `Distinct ${i}\n\nBecause ${i}.` }))
  ];
  for (let s = 1; s < 25; s++) {
    const { questions } = buildTest(deck, { count: 16, kinds: ['mc'] }, { rnd: seeded(s) });
    for (const q of questions.filter(x => x.kind === 'mc' && x.qtype === 'front')) {
      const shown = q.options.map(optionText);
      assert.equal(new Set(shown).size, shown.length, `seed ${s}: ${JSON.stringify(shown)}`);
      assert.equal(q.options.filter((o, j) => gradeAnswer(q, j)).length, 1);
      assert.ok(gradeAnswer(q, q.options.indexOf(q.answer)));
    }
  }
});

test('one tagged question still uses the whole deck for alternatives and prefers matching units', () => {
  const pool = ['10 kg', '40 kg', '50 kg', '20 kg', '55 cm', '42 m', 'blue'].map((back, i) =>
    card(i, { back, tags: i ? [] : ['focus'] }));
  const { questions } = buildTest(pool, { tags: ['focus'], kinds: ['mc'] }, { rnd: seeded() });
  assert.equal(questions.length, 1);
  assert.deepEqual(questions[0].options.sort(), ['10 kg', '20 kg', '40 kg', '50 kg']);
});

test('multiple choice excludes accepted alternatives, siblings and duplicates', () => {
  const pool = ['猫', 'ねこ', '犬', '鳥', '魚', '鳥', '子猫'].map((back, i) =>
    card(i, { back, tags: i ? [] : ['focus'], noteId: i === 6 ? '0' : String(i), acceptAnswers: i ? [] : ['ねこ'] }));
  const { questions } = buildTest(pool, { tags: ['focus'], kinds: ['mc'] }, { rnd: seeded() });
  assert.deepEqual(questions[0].options.sort(), ['猫', '犬', '鳥', '魚'].sort());
});

test('ambiguous written prompts cannot be asked as typed questions', () => {
  const pool = cards(6);
  pool[1].front = pool[0].front;
  const { questions } = buildTest(pool, { kinds: ['typing'] }, { rnd: seeded() });
  assert.equal(questions.length, 4);
  assert.ok(questions.every(q => q.prompt !== pool[0].front));
});

test('setup never promises sibling-only questions that cannot be built', () => {
  const siblings = cards(9).map(c => ({ ...c, noteId: 'same' }));
  for (const kinds of [['mc'], ['tf']]) {
    assert.equal(askable(siblings, { kinds }).able.length, 0);
    assert.equal(buildTest(siblings, { kinds }).questions.length, 0);
  }
  assert.equal(askable(siblings, { kinds: ['typing'] }).able.length, 9);
  const mixed = [...siblings, card(99)];
  assert.equal(askable(mixed, { kinds: ['mc'] }).able.length, 1);
  assert.equal(askable(mixed, { kinds: ['tf'] }).able.length, 10);
});

test('do not reverse a prompt that another card accepts as an alias', () => {
  const pool = cards(8).map((c, i) => ({ ...c, back: 'A definition deliberately longer than forty characters ' + i }));
  pool[0].acceptAnswers = [pool[1].back];
  const q = buildTest(pool, { kinds: ['mc'] }, { rnd: seeded() }).questions.find(x => x.cardId === pool[1].id);
  assert.equal(q.prompt, pool[1].front);
  assert.ok(!q.options.includes(pool[0].back));
});

test('a small test offers options from the same tag folder across subdecks', () => {
  const pool = cards(18).map((c, i) => ({ ...c, deckId: String(i), tags: [i < 4 ? 'Biology::unit' + i : 'History'] }));
  const q = buildTest(pool, { kinds: ['mc'], count: 'all' }, { rnd: seeded() }).questions.find(x => x.cardId === 'c0');
  assert.deepEqual(q.optIds.sort(), ['c0', 'c1', 'c2', 'c3']);
});

test('nested tag search counts each card once and combines folders in deck order', () => {
  const pool = [card(1, { tags: ['Bio::Cells::DNA', 'BIO::Cells::RNA'] }),
    card(2, { tags: ['bio::cells', 'chem'] }), card(3, { tags: ['bio::plants'] })];
  const { ctx } = askable(pool, {});
  const choices = tagChoices(pool, Infinity, ctx.groups, true);
  assert.deepEqual(choices.find(t => t.tag === 'bio::cells'), { tag: 'bio::cells', label: 'bio › cells', n: 2 });
  assert.deepEqual(askable(pool, { tags: ['chem', 'BIO::cells'] }, ctx).able, pool.slice(0, 2));
});

test('rare untagged prompts find related options across a large mixed deck', () => {
  const pool = Array.from({ length: 1500 }, (_, i) => card(i, { tags: [], front: 'Element ' + i, back: 'Metal' + i }));
  const cities = ['Rome', 'Lima', 'Oslo', 'Bern'];
  cities.forEach((back, i) => pool[i * 301] = card(i * 301, {
    front: 'Capital of ' + ['Italy', 'Peru', 'Norway', 'Switzerland'][i], back, tags: i ? [] : ['target']
  }));
  for (const seed of [1, 17, 49]) {
    const [q] = buildTest(pool, { kinds: ['mc'], tags: ['target'] }, { rnd: seeded(seed) }).questions;
    assert.deepEqual(q.options.sort(), [...cities].sort());
  }
});

test('negative values stay distinct and equivalent decimals do not compete', () => {
  const pool = ['2.50 kg', '2.5kg', '-2.5 kg', '−2.50kg', '3 kg', '5 kg', '2.50 m', '2.50 g'].map((back, i) =>
    card(i, { back, tags: i ? [] : ['target'] }));
  const [q] = buildTest(pool, { kinds: ['mc'], tags: ['target'] }, { rnd: seeded() }).questions;
  assert.equal(q.options.length, 4);
  assert.ok(!q.options.includes('2.5kg'));
  assert.ok(q.options.every(v => v.endsWith('kg')));
  assert.equal(q.options.filter(v => /^[-−]/.test(v)).length, 1);
});

test('mixed scripts use options from the same writing system where possible', () => {
  const pool = ['개', '고양이', '새', '물고기', 'dog', 'cat', 'bird', 'fish'].map((back, i) => card(i, { back }));
  const qs = buildTest(pool, { kinds: ['mc'], count: 'all' }, { rnd: seeded() }).questions;
  assert.equal(qs.length, pool.length);
  for (const q of qs.filter(x => /[가-힣]/.test(x.answer))) assert.ok(q.options.every(v => /[가-힣]/.test(v)));
});

test('review groups intersect missed, blank and flagged answers in original order', () => {
  const qs = [{ deckId: 'x', tags: ['red', 'blue'] }, { deckId: 'x', tags: [] }, { deckId: 'y', tags: ['red'] }];
  const per = [{ ok: true, answered: true }, { ok: false, answered: false }, { ok: false, answered: true }];
  const flags = [true, false, true];
  const red = { type: 'tag', key: 'red' };
  assert.deepEqual(reviewIndices(qs, per, flags, red), [0, 2]);
  assert.deepEqual(reviewIndices(qs, per, flags, red, 'wrong'), [2]);
  assert.deepEqual(reviewIndices(qs, per, flags, red, 'blank'), []);
  assert.deepEqual(reviewIndices(qs, per, flags, { type: 'tag', key: UNTAGGED }), [1]);
  assert.deepEqual(reviewIndices(qs, per, flags, { type: 'deck', key: 'x' }, 'flagged'), [0]);
});

test('retry shuffles options together with their source IDs and preserves the original', () => {
  const qs = buildTest(cards(9), { kinds: ['mc'] }, { rnd: seeded() }).questions;
  const before = JSON.stringify(qs);
  const retry = retryQuestions(qs, [2, 6], () => 0);
  assert.deepEqual(retry.map(q => q.cardId), [qs[2].cardId, qs[6].cardId]);
  assert.notDeepEqual(retry[0].options, qs[2].options);
  for (const q of retry) q.options.forEach((v, i) => {
    assert.equal(cards(9).find(c => c.id === q.optIds[i]).back, v);
    assert.equal(gradeAnswer(q, i), q.optIds[i] === q.cardId);
  });
  assert.equal(JSON.stringify(qs), before);
});

test('default practice tests use free recall even when the deck supports every question type', () => {
  const deck = [...cards(8), card(9, { noteId: 'blank', cloze: 1, front: 'The capital of Japan is […].', back: 'Tokyo' })];
  const { questions } = buildTest(deck, undefined, { rnd: seeded() });
  assert.equal(questions.length, 9);
  assert.equal(questions.filter(q => q.kind === 'typing').length, 8);
  assert.equal(questions.filter(q => q.kind === 'cloze').length, 1);
  assert.ok(questions.every(q => !q.options && !q.shown));
  assert.deepEqual(cleanPrefs({ d: { kinds: ['mc'] } }).d.kinds, ['mc']);
});

test('the continuous clock is optional and cannot refund active time', () => {
  const exam = newRun({ limit: 5, continuous: true }, [], 'd', 100);
  assert.equal(elapsedFor(exam, 10, 130), 30);
  assert.equal(elapsedFor(exam, 10, 90), 10);
  assert.equal(elapsedFor(newRun({ limit: 5 }, [], 'd', 100), 10, 130), 10);
  assert.equal(cleanCfg({ limit: 0, continuous: true }).continuous, undefined);
});

test('partial credit changes points, not the number of missed cards', () => {
  const { questions } = buildTest(cards(4), { kinds: ['self'] });
  const score = scoreRun(questions, ['x', 'y', 'z', null], [1, 0.5, 0, 1]);
  assert.equal(score.correct, 1.5);
  assert.equal(score.pct, 38);
  assert.equal(score.wrong, 3);
  assert.equal(score.unanswered, 1);
  assert.equal(byDeck(questions, score.per)[0].pct, 38);
  assert.equal(missedIds(questions, score.per).length, 3);
});

test('weakest first favours repeated misses, then uses memory estimates and respects tags', () => {
  const all = cards(6);
  const { questions } = buildTest(all, { kinds: ['self'] });
  questions.find(q => q.cardId === 'c3').previousMiss = 1;
  const saved = { run: { deckId: 'd', questions }, state: { done: true, answers: questions.map(() => 'text'),
    marks: questions.map(q => ['c1', 'c3'].includes(q.cardId) ? 0 : 1) } };
  assert.equal(recentMisses(saved, 'other').size, 0);
  const recent = recentMisses(saved, 'd');
  const result = buildTest(all, { order: 'weak', tags: ['odd'], count: 3 }, { recent, recallOf: () => 0.5 });
  assert.deepEqual(result.questions.map(q => q.cardId), ['c3', 'c1', 'c5']);
  assert.equal(result.questions[0].previousMiss, 2);
  assert.equal(recentMisses({ ...saved, state: { done: false } }, 'd').size, 0);
});

test('adaptive mixes repeated misses, weak recall, related tags and coverage', () => {
  const deck = cards(15);
  for (const c of deck) c.tags = [];
  deck[0].tags = deck[7].tags = ['related'];
  const cfg = { order: 'adaptive', count: 5 };
  assert.equal(cleanCfg(cfg).order, 'adaptive');
  const opts = { recent: new Map([['c0', 2]]), recallOf: c => c.id === 'c12' ? null :
    c.id === 'c2' ? 0.1 : c.id === 'c4' ? 0.2 : 0.98, rnd: seeded() };
  const { questions } = buildTest(deck, cfg, opts);
  assert.deepEqual(questions.map(q => q.cardId), ['c0', 'c2', 'c4', 'c7', 'c12']);
  assert.equal(questions[0].previousMiss, 2);
  assert.ok(questions.every(q => q.kind === 'typing'));
});

test('adaptive handles cold starts, sibling notes, filters and a whole deck', () => {
  const deck = cards(12);
  deck[1].noteId = deck[3].noteId = 'same';
  const { questions } = buildTest(deck, { order: 'adaptive', count: 5, tags: ['odd'] }, { rnd: seeded() });
  assert.equal(questions.length, 5);
  assert.ok(questions.every(q => q.tags.includes('odd')));
  assert.ok(questions.filter(q => ['c1', 'c3'].includes(q.cardId)).length <= 1);
  const all = buildTest(deck, { order: 'adaptive', count: 'all' }, { recallOf: () => 0.9, lapsesOf: c => c.id === 'c8' ? 3 : 0, rnd: seeded() });
  assert.equal(new Set(all.questions.map(q => q.cardId)).size, 12);
  assert.equal(all.questions[0].cardId, 'c8');
});

test('compact worker eligibility matches the full builder for mixed decks', async () => {
  const { prepareTest, packKinds, unpackKinds } = await import('../js/test-options.js');
  const deck = [...cards(200), card(201, { front: 'x'.repeat(80), back: 'y'.repeat(80) })];
  const full = prepareTest(deck), packed = unpackKinds(deck, packKinds(full), full.groups);
  assert.deepEqual(packed.counts, full.counts);
  assert.deepEqual(packed.kinds, full.kinds);
  const cfg = { order: 'adaptive', tags: ['odd'], count: 20 };
  const build = prepared => buildTest(deck, cfg, { prepared, rnd: seeded() });
  assert.deepEqual(build(packed), build(full));
});

test('adaptive rotates just-correct cards out when other material is available', () => {
  const { questions } = buildTest(cards(6), { count: 3, order: 'adaptive' }, {
    justAnswered: new Set(['c0', 'c2', 'c4']), rnd: seeded()
  });
  assert.deepEqual(questions.map(q => q.cardId).sort(), ['c1', 'c3', 'c5']);
});

test('the default types leave no card out: one too long to type is self-marked, and one that can be typed is typed', () => {
  const long = i => card(i, { front: `A long question ${i} `.repeat(12), back: `A long answer ${i} `.repeat(12) });
  const deck = [...cards(6), ...[6, 7, 8, 9].map(long)];
  const kinds = defaultKinds(prepareTest(deck).kinds);
  assert.deepEqual(kinds, ['typing', 'cloze', 'self']);
  for (let s = 1; s < 10; s++) {
    const { questions } = buildTest(deck, { count: 'all', kinds }, { rnd: seeded(s) });
    assert.equal(questions.length, 10);
    for (const q of questions) assert.equal(q.kind, +q.cardId.slice(1) < 6 ? 'typing' : 'self');
  }
  // a deck that can all be typed stays written only
  assert.deepEqual(defaultKinds(prepareTest(cards(8)).kinds), ['typing', 'cloze']);
  // so does one whose left-out cards can't be asked any other way either (two different answers to one prompt)
  const twins = [card(8, { front: 'Same' }), card(9, { front: 'Same' })];
  assert.deepEqual(defaultKinds(prepareTest([...cards(8), ...twins]).kinds), ['typing', 'cloze']);
});
