import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTest, gradeAnswer, scoreRun, toMark, retryQuestions, newRun, newState, parseRun } from '../js/mock-exam-logic.js';
import { plainText } from '../js/format.js';
import { writtenVerdict } from '../js/mock-exam-written.js';

const typed = (answer, accept) => ({ kind: 'typing', answer, accept });

test('signs, fractions, magnitude and units survive grading', () => {
  for (const [answer, wrong] of [
    ['−10', '10'], ['150 mg', '150 kg'], ['10 mW', '10 MW'], ['12.5', '125'], ['5%', '5'],
    ['1/2', '12'], ['1 / 2', '2'], ['5 km / h', 'h'], ['km/h', 'km'], ['12', '1 2'],
    ['x+y', 'xy'], ['C++', 'C'], ['2³', '23'], ['9007199254740993', '9007199254740992']
  ]) assert.equal(gradeAnswer(typed(answer), wrong), false, answer);
  for (const [answer, right] of [
    ['−10', '-１０'], ['150 mg', '150mg'], ['1 / 2', '1/2'], ['12.50%', '12.5%'],
    ['vitamin B12', 'Vitamin b12'], ['12; twelve', 'twelve'], ['World War 2', 'world war 2']
  ]) assert.equal(gradeAnswer(typed(answer), right), true, answer);
});

test('reading and word both work after resuming a test, including a saved alternative', () => {
  const rawBack = '｜東京《とうきょう》';
  const { questions } = buildTest([{ id: 'c', deckId: 'd', front: 'Capital', back: plainText(rawBack),
    rawBack, acceptAnswers: ['Tokyo'] }], { kinds: ['typing'] });
  const run = newRun({}, questions, 'd', 100, 'abc');
  const [q] = parseRun(JSON.stringify(run), JSON.stringify(newState(run, 100)), 200).run.questions;
  for (const value of ['東京', 'とうきょう', 'tokyo']) assert.ok(gradeAnswer(q, value), value);
  assert.equal(gradeAnswer(q, 'とうぎょう'), false);
  assert.ok(gradeAnswer(typed('とうぎょう'), 'とうき\u3099ょう'));
});

test('spelling feedback distinguishes accepted answers, typos and other terms on the test', () => {
  const qs = [typed('lactose'), typed('lactase'), typed('mitochondria'), typed('coffee / café'), typed('another')];
  const score = scoreRun(qs, ['lactase', 'lactase', 'mitochondra', 'cafe', '']);
  assert.equal(score.correct, 3);
  assert.equal(score.per[0].other, 1);
  assert.equal(score.per[0].ok, false);
  assert.equal(score.per[2].typo, true);
  assert.equal(score.per[3].typo, undefined);
  assert.equal(score.unanswered, 1);
  const ambiguous = scoreRun([...qs, typed('enzyme', ['lactase'])], ['lactase']);
  assert.equal(ambiguous.per[0].other, undefined);
  assert.equal(ambiguous.per[0].ok, false);
  assert.ok(scoreRun([typed('lactose', ['lactase']), qs[1]], ['lactase']).per[0].ok);
});

test('kana readings preserve sound, length, small kana and voicing', () => {
  for (const [a, b] of [['コーヒー', 'こーひー'], ['とうきょう', 'トウキョウ'], ['ぎんこう', 'ｷﾞﾝｺｳ']]) {
    assert.equal(gradeAnswer(typed(a), b), true, a);
    assert.equal(gradeAnswer(typed(b), a), true, b);
  }
  for (const value of ['トウキヨウ', 'トウギョウ', 'トウキョ']) assert.equal(gradeAnswer(typed('とうきょう'), value), false);
});

test('English contractions and swaps get credit without losing meaning', () => {
  for (const [expected, input] of [["can't swim", 'cannot swim'], ['does not move', 'doesn’t move'], ["won't work", 'will not work']]) {
    const [row] = scoreRun([typed(expected)], [input]).per;
    assert.ok(row.ok && !row.typo, input);
  }
  assert.equal(scoreRun([typed('planet')], ['plnaet']).per[0].typo, true);
  assert.equal(scoreRun([typed('planet'), typed('plnaet')], ['plnaet']).per[0].ok, false);
  for (const [expected, wrong] of [['can move', "can't move"], ['does not move', 'does now move'],
    ['aerobic respiration', 'anaerobic respiration'], ['intracellular', 'intercellular'],
    ['hypoglycemia', 'hyperglycemia'], ['increasing', 'decreasing'], ['without oxygen', 'with oxygen']]) {
    assert.equal(gradeAnswer(typed(expected), wrong), false, wrong);
  }
});

test('numeric formatting tolerates leading decimals but keeps operators and unit case', () => {
  assert.ok(gradeAnswer(typed('0.50 mg'), '.5mg'));
  assert.ok(gradeAnswer(typed('-.5'), '−0.50'));
  for (const [expected, input] of [['mW', 'MW'], ['x*y', 'xy'], ['x ≠ y', 'x = y'], ['√x', 'x']]) {
    assert.equal(gradeAnswer(typed(expected), input), false);
  }
});

test('regional spellings count as equivalent while exponents keep their sign and base', () => {
  const score = scoreRun([typed('behaviour'), typed('aluminium'), typed('haemoglobin')], ['behavior', 'aluminum', 'hemoglobin']);
  assert.equal(score.correct, 3);
  assert.ok(score.per.every(x => !x.typo));
  assert.ok(gradeAnswer(typed('5 m²'), '5m^2'));
  assert.ok(gradeAnswer(typed('10⁻³'), '10^-3'));
  assert.equal(gradeAnswer(typed('10⁻³'), '10^3'), false);
  assert.equal(gradeAnswer(typed('x/y'), 'y'), false);
});

test('thousands commas and small digits are typography, not a different value', () => {
  for (const [answer, right] of [['1,000', '1000'], ['1234567', '1,234,567'], ['H₂O', 'H2O']]) assert.ok(gradeAnswer(typed(answer), right), right);
  assert.equal(gradeAnswer(typed('1,5'), '15'), false);
  assert.equal(gradeAnswer(typed('x²'), 'x2'), false);
});

test('charges and a minus written as a dash can be typed with an ordinary hyphen', () => {
  const ok = (answer, typed) => writtenVerdict({ kind: 'typing', answer }, typed).correct;
  assert.ok(ok('Cl⁻', 'Cl-') && ok('Cl⁻', 'Cl') && ok('Na⁺', 'Na+') && ok('–70 mV', '-70 mV') && ok('-70 mV', '–70 mV'));
  assert.ok(!ok('–70 mV', '70 mV') && !ok('10⁻³', '10^3'));
});

test('the student marks typed answers the app does not recognise, but not a mix-up with another card', () => {
  const qs = [typed('emotional memory, fear'), typed('lactose'), typed('lactase'), typed('mitochondria'), typed('Paris'), typed('150 mg')];
  const answers = ['fear and emotions', 'lactase', 'glucose', 'mitochondra', ' ', '150 kg'];
  assert.deepEqual(toMark(qs, answers), [0, 2, 5]);                      // not lactase for lactose, the near miss or the blank
  const before = scoreRun(qs, answers);
  assert.equal(before.correct, 1);                                       // without a mark they count as wrong
  assert.equal(before.per[1].other, 2);
  const score = scoreRun(qs, answers, [1, null, 0.5, null, null, 0]);
  assert.equal(score.correct, 2.5);
  assert.deepEqual([score.per[0].ok, score.per[0].marked, score.per[2].partial, score.per[5].ok], [true, true, true, false]);
  assert.equal(score.per[3].typo, true);
  assert.equal(score.per[1].other, 2);                                   // still offers Compare cards
  // a mark cannot overrule what the app recognises, or fill in a blank
  assert.equal(scoreRun(qs, answers, [null, null, null, 0, 1, null]).correct, 1);
});

test('a mix-up from the last test stays wrong in a retry, and is not up for marking', () => {
  const qs = [typed('lactose'), typed('lactase')], first = scoreRun(qs, ['lactase', 'lactase']);
  const retry = retryQuestions(qs, [0], undefined, first.per);
  assert.deepEqual(toMark(retry, ['LACTASE']), []);
  assert.equal(scoreRun(retry, ['LACTASE'], [1]).per[0].ok, false);
  assert.deepEqual(toMark(retry, ['milk sugar']), [0]);
});

test('accepting an answer for one card never lowers the mark given to another card with the same words', () => {
  const qs = [typed('soma'), typed('perikaryon')], answers = ['cell body', 'cell body'], marks = [1, 1];
  assert.equal(scoreRun(qs, answers, marks).correct, 2);
  const after = scoreRun([typed('soma', ['cell body']), qs[1]], answers, marks);
  assert.equal(after.correct, 2);
  assert.equal(after.per[1].marked, true);
});

test('a submitted test waits for its marks, however long; one never submitted is dropped after two days', () => {
  const run = newRun({}, [{ cardId: 'a', kind: 'typing', prompt: 'p', answer: 'x', tags: [] }], 'd', 1000), late = 1000 + 30 * 86400000;
  const state = { ...newState(run, 1000), answers: ['y'] };
  assert.equal(parseRun(run, state, late), null);
  assert.ok(parseRun(run, { ...state, marking: true, marks: [null] }, late));
  // just marked: its results and unsaved answers are kept for two days from then
  const marked = { ...state, done: true, marks: [1], markedAt: late };
  assert.ok(parseRun(run, marked, late + 86400000));
  assert.equal(parseRun(run, marked, late + 3 * 86400000), null);
});
