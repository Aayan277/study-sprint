import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTest, gradeAnswer, scoreRun, newRun, newState, parseRun } from '../js/mock-exam-logic.js';
import { plainText } from '../js/format.js';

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
