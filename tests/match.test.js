// Tests for js/match.js (typed answers). Run with: node tests/match.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAnswer, acceptedAnswers, allowedTypos, editDistance, checkAnswer, canType, answerChoices, closestChoice } from '../js/match.js';
import { diffAgainstBack, hasMarks } from '../js/answer-diff.js';

const ok = (typed, back, opts) => checkAnswer(typed, back, opts).correct;

test('ignores capitals, punctuation and leading articles', () => {
  assert.equal(normalizeAnswer('  The Mitochondria! '), 'mitochondria');
  assert.equal(normalizeAnswer('An apple.'), 'apple');
  assert.equal(normalizeAnswer('Café'), 'cafe');
  assert.ok(ok('mitochondria', 'The mitochondria'));
  assert.ok(ok('self esteem', 'Self-esteem'));
});

test('typo allowance grows with length', () => {
  assert.deepEqual([0, 4, 5, 9, 10, 30].map(allowedTypos), [0, 0, 1, 1, 2, 2]);
  assert.equal(ok('cst', 'cat'), false);              // short answers must be exact
  assert.equal(ok('ribosme', 'ribosome'), true);      // 1 typo in 8 letters
  assert.equal(ok('rbosme', 'ribosome'), false);      // 2 typos in 8 letters is too many
  assert.equal(ok('photosynthsis', 'photosynthesis'), true);
  assert.equal(ok('fotosynthsis', 'photosynthesis'), false);
});

test('alternates separated by ; or / and optional words in brackets', () => {
  assert.deepEqual(acceptedAnswers('red / scarlet'), ['red scarlet', 'red', 'scarlet']);
  assert.ok(ok('scarlet', 'red / scarlet'));
  assert.ok(ok('crimson', 'red; crimson'));
  assert.ok(ok('cell division', 'cell division (mitosis)'));
  assert.ok(ok('cell division mitosis', 'cell division (mitosis)'));
});

test('no typo forgiveness when forgiving is off (Hard mode)', () => {
  assert.equal(ok('ribosme', 'ribosome', { forgiving: false }), false);
  assert.equal(ok('Ribosome.', 'ribosome', { forgiving: false }), true);
});

test('empty answers are wrong, exact answers are flagged as exact', () => {
  assert.equal(ok('', 'anything'), false);
  assert.deepEqual(checkAnswer('ATP', 'atp'), { correct: true, exact: true });
  assert.deepEqual(checkAnswer('ribosme', 'ribosome'), { correct: true, exact: false });
});

test('spaces are ignored, including where brackets were', () => {
  assert.ok(ok('selfesteem', 'self-esteem'));
  assert.ok(ok('ひとつ', 'one; いち / ひと(つ)'));
  assert.ok(ok('ひと', 'one; いち / ひと(つ)'));
  assert.equal(ok('ひとつ', 'one; いち / ひと(つ)', { forgiving: false }), true);
});

test('edit distance', () => {
  assert.equal(editDistance('kitten', 'sitting'), 3);
  assert.equal(editDistance('', 'abc'), 3);
});

test('typing is only offered for backs of 40 characters or less', () => {
  assert.equal(canType('x'.repeat(40)), true);
  assert.equal(canType('x'.repeat(41)), false);
});

test('a back listing alternatives is judged per alternative, split the way answers are checked', () => {
  const part = 'x'.repeat(30);
  assert.equal(canType('red; scarlet; crimson'), true);
  assert.equal(canType(`${part}; ${part}; ${part}`), true, 'long in all, short each');
  assert.equal(canType(`${part} / ${part}`), true);
  assert.equal(canType(`${part}; ${'x'.repeat(41)}`), false, 'one alternative too long');
  assert.equal(canType('1/2' + 'x'.repeat(40)), false, 'a / between digits is not a separator');
  assert.equal(canType('x / y'), true, 'a spaced slash lists alternatives');
  assert.equal(canType('ACE inhibitors and/or ARBs reduce proteinuria in diabetics'), false, 'an incidental slash is not a list');
  assert.equal(canType('https://example.com/some/long/path/to/a/page'), false, 'a URL is not a list');
});

test('answerChoices: pieces, then pieces without brackets, then the whole back, de-duplicated by key', () => {
  assert.deepEqual(answerChoices('red / scarlet (dark red)'),
    [{ display: 'red', key: 'red' }, { display: 'scarlet (dark red)', key: 'scarletdarkred' }, { display: 'scarlet', key: 'scarlet' },
      { display: 'red / scarlet (dark red)', key: 'redscarletdarkred' },
      // v4.2.1: the whole back without its brackets is accepted by checkAnswer, so it is a choice too
      { display: 'red / scarlet', key: 'redscarlet' }]);
  assert.deepEqual(answerChoices('The Mitochondria'), [{ display: 'The Mitochondria', key: 'mitochondria' }]);
  assert.deepEqual(answerChoices('self-esteem; Self Esteem').map(c => c.key), ['selfesteem', 'selfesteemselfesteem']);   // the 2nd piece has the same key as the 1st
  assert.deepEqual(answerChoices(''), []);
  assert.deepEqual(answerChoices(null), []);
});

test('closestChoice: the nearest answer, the earliest on a tie', () => {
  assert.equal(closestChoice('scarlett', 'red / scarlet').display, 'scarlet');
  assert.equal(closestChoice('crimsin', 'red; crimson').display, 'crimson');
  assert.equal(closestChoice('scarlet', 'scarlet (dark red)').display, 'scarlet');      // the bracket-free version is exact
  assert.equal(closestChoice('xx', 'ab; cd').display, 'ab');
  assert.equal(closestChoice('x', ''), null);
});

test('maths: the answer to type is the formula as plain text', async () => {
  const { answerText } = await import('../js/format.js');
  const back = answerText('$x^2$');
  assert.equal(checkAnswer('x^2', back).correct, true);
  assert.equal(checkAnswer('x2', back).correct, true);
  assert.equal(checkAnswer('x3', back).correct, false);
  assert.equal(checkAnswer('a/b', answerText('$\\frac{a}{b}$')).correct, true);
  assert.equal(canType(answerText('$\\frac{a}{b}$')), true);
});


// ---------- v4.2.1 ----------
test('normalizeAnswer keeps marks that change the letter (kana, Devanagari) and folds only Latin accents', () => {
  assert.notEqual(normalizeAnswer('か'), normalizeAnswer('が'));
  assert.notEqual(normalizeAnswer('は'), normalizeAnswer('ぱ'));
  assert.notEqual(normalizeAnswer('は'), normalizeAnswer('ば'));
  assert.notEqual(normalizeAnswer('कताब'), normalizeAnswer('किताब'));
  assert.notEqual(normalizeAnswer('कि'), normalizeAnswer('की'));
  assert.equal(normalizeAnswer('が'), 'が');                       // composed and decomposed forms agree
  assert.equal(normalizeAnswer('が'), 'が');
  assert.equal(normalizeAnswer('Café'), 'cafe');
  assert.equal(normalizeAnswer('Ελλάς'), normalizeAnswer('ΕΛΛΑΣ'));  // Greek tonos folds like any accent
  assert.equal(checkAnswer('か', 'が').correct, false);
  assert.equal(checkAnswer('ぱん', 'はん').correct, false);
  assert.equal(checkAnswer('がっこう', 'がっこう').exact, true);
});

test('normalizeAnswer: a final sigma is a sigma, and an answer made only of symbols can be typed', () => {
  assert.equal(normalizeAnswer('λόγος'), normalizeAnswer('λόγοσ'));
  assert.equal(normalizeAnswer('ΛΌΓΟΣ'), normalizeAnswer('λόγος'));
  for (const sym of ['🧠', '+', '❤️', '?!']) {
    assert.notEqual(normalizeAnswer(sym), '', sym);
    assert.deepEqual(checkAnswer(sym, sym), { correct: true, exact: true });
  }
  assert.equal(checkAnswer('❤', '❤️').exact, true);              // with or without the emoji selector
  assert.equal(checkAnswer('-', '+').correct, false);
  assert.equal(normalizeAnswer('+ '), '+');
});

test('answerChoices is exactly the set acceptedAnswers allows', () => {
  for (const back of ['red / scarlet (dark red)', 'The Mitochondria', 'a (b) / c; d (e) f', 'self-esteem; Self Esteem', '(optional) word', 'ひと(つ)', '+; 🧠', '']) {
    const fromChoices = [...new Set(answerChoices(back).map(c => normalizeAnswer(c.display)))].sort();
    assert.deepEqual(fromChoices, [...acceptedAnswers(back)].sort(), back);
  }
});

test('closestChoice prefers a choice that accepts the answer over a nearer one that does not', () => {
  const back = 'abc; abcde';        // typed 'abcd': 'abc' is 1 away but allows no typos (3 letters); 'abcde' is 1 away and allows 1
  assert.equal(checkAnswer('abcd', back).correct, true);
  assert.equal(closestChoice('abcd', back).display, 'abcde');          // (the earliest nearest choice, 'abc', would not accept it)
  assert.equal(closestChoice('abd', 'abc; xyz').display, 'abc');     // nothing accepts it: the nearest
});

test('a typed answer that is accepted exactly has no marks; one accepted with a typo has marks within its budget (property)', () => {
  let seed = 11;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const words = ['mitochondria', 'photosynthesis', 'scarlet', 'Café au lait', 'the Nile', 'self-esteem', 'neuron', 'ribosome', 'cat', 'Ελλάς'];
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  for (let round = 0; round < 400; round++) {
    const back = [words[rnd(words.length)], words[rnd(words.length)]].join(rnd(2) ? ' / ' : '; ') + (rnd(3) ? '' : ' (extra)');
    const choices = answerChoices(back);
    const base = choices[rnd(choices.length)].display;
    if (checkAnswer(base, back).exact) {
      const d = diffAgainstBack(base, back);
      assert.ok(d && !d.tooDifferent && !hasMarks(d), 'exact has no marks: ' + base + ' | ' + back);
    }
    // up to 3 random edits
    let typed = Array.from(base);
    for (let e = rnd(4); e > 0; e--) {
      const at = rnd(typed.length + 1), op = rnd(3);
      if (op === 0) typed.splice(at, 0, alphabet[rnd(26)]); else if (op === 1) typed.splice(at, 1); else if (at < typed.length) typed[at] = alphabet[rnd(26)];
    }
    typed = typed.join('');
    const r = checkAnswer(typed, back);
    if (!r.correct || r.exact || !typed.trim()) continue;
    const d = diffAgainstBack(typed, back);
    assert.ok(d, typed);
    if (d.tooDifferent) continue;                                   // (two texts shown instead: nothing to bound)
    const marks = d.counts.wrong + d.counts.extra + d.counts.missing;
    const c = closestChoice(typed, back);
    assert.ok(marks <= allowedTypos(c.key.length), `marks ${marks} within budget for "${typed}" vs "${c.display}" (${back})`);
  }
});

// ---------- v4.2.2 ----------
import { checkTyped } from '../js/match.js';
test('checkTyped: an exact wording wins, then one right with typos, else the first wording is the verdict', () => {
  assert.deepEqual(checkTyped('b', ['a', 'b']), { correct: true, exact: true, target: 'b' });
  assert.equal(checkTyped('photosinthesis', ['photosynthesis', 'photosynthesis!']).target, 'photosynthesis');
  const none = checkTyped('zzzz', ['alpha', 'omega']);
  assert.deepEqual([none.correct, none.target], [false, 'alpha']);
  assert.equal(checkTyped('x', []).correct, false);
});

// ---------- "Accept this answer from now on" (js/accept.js) ----------
test('accepted answers count as right, and the diff target is the accepted answer', async () => {
  const { withAccepted, addAccepted } = await import('../js/accept.js');
  const { checkTyped } = await import('../js/match.js');
  const card = { id: 'a', front: 'Heart attack', back: 'Myocardial infarction' };
  const targets = ['Myocardial infarction'];
  assert.equal(checkTyped('MI', withAccepted(targets, card)).correct, false);
  const saved = addAccepted(card, ' MI ');
  assert.deepEqual(saved.acceptAnswers, ['MI']);
  const res = checkTyped('mi', withAccepted(targets, saved));
  assert.deepEqual([res.correct, res.exact, res.target], [true, true, 'MI']);
  const typo = checkTyped('myocardial infarctoin', withAccepted(targets, saved));         // the back's own wording still forgives a typo
  assert.deepEqual([typo.correct, typo.target], [true, 'Myocardial infarction']);
  assert.equal(checkTyped('mx', withAccepted(targets, saved)).correct, false);
});

test('accept: limits, repeats and the editor text', async () => {
  const { canAccept, addAccepted, parseAccepted, acceptedOf, ACCEPT_MAX, ACCEPT_LEN } = await import('../js/accept.js');
  const card = { id: 'a', back: 'x' };
  assert.equal(canAccept(card, ''), false);
  assert.equal(canAccept(card, '   '), false);
  assert.equal(canAccept(card, 'y'.repeat(ACCEPT_LEN)), true);
  assert.equal(canAccept(card, 'y'.repeat(ACCEPT_LEN + 1)), false);
  const one = addAccepted(card, 'The MI!');
  assert.equal(canAccept(one, 'the mi'), false);                      // the same once capitals and punctuation are ignored
  assert.equal(addAccepted(one, 'mi'), one);                          // unchanged card back
  let full = card;
  for (let i = 0; i < ACCEPT_MAX; i++) full = addAccepted(full, 'ans' + i);
  assert.equal(acceptedOf(full).length, ACCEPT_MAX);
  assert.equal(canAccept(full, 'one more'), false);
  assert.deepEqual(parseAccepted(' MI, heart attack ,, mi\nstemi'), ['MI', 'heart attack', 'stemi']);
  assert.deepEqual(parseAccepted(''), []);
  assert.equal(parseAccepted(Array.from({ length: 30 }, (_, i) => 'a' + i).join(',')).length, ACCEPT_MAX);
  assert.deepEqual(acceptedOf({ acceptAnswers: 'nope' }), []);
  const big = acceptedOf({ acceptAnswers: Array.from({ length: 30 }, () => 'z'.repeat(100)) });
  assert.deepEqual([big.length, big[0].length], [ACCEPT_MAX, ACCEPT_LEN]);          // however it was saved, at most 10 of 60
});

test('accept: a backup or another device cannot bring bad data in', async () => {
  const { cleanAccept } = await import('../js/accept.js');
  assert.deepEqual(cleanAccept({ id: 'a', acceptAnswers: ['ok', 5, '', '  x  '] }), { id: 'a', acceptAnswers: ['ok', 'x'] });
  assert.deepEqual(cleanAccept({ id: 'a', acceptAnswers: 'no' }), { id: 'a' });
  assert.deepEqual(cleanAccept({ id: 'a', acceptAnswers: [] }), { id: 'a' });
  assert.equal(cleanAccept({ id: 'a', acceptAnswers: ['y'.repeat(100)] }).acceptAnswers[0].length, 60);
  const plain = { id: 'a', front: 'f' };
  assert.equal(cleanAccept(plain), plain);
});

// A / between digits is part of the number, not a separator: the formula ½ reads "1/2", and typing just "2" or "1" must not pass.
test('a / between digits does not split the answer (1/2 is not "1" or "2")', async () => {
  const { answerTargets } = await import('../js/format.js');
  const targets = answerTargets('$\\frac{1}{2}$');
  assert.equal(checkTyped('2', targets).correct, false);
  assert.equal(checkTyped('1', targets).correct, false);
  assert.equal(checkTyped('1/2', targets).correct, true);
  assert.equal(checkTyped('\\frac{1}{2}', targets).correct, true);
  assert.deepEqual(acceptedAnswers('3/4/2020'), ['3 4 2020']);
  assert.equal(checkAnswer('2020', '3/4/2020').correct, false);
  // ...while a / between words, or beside a number and a space, still separates alternates
  assert.equal(checkAnswer('scarlet', 'red / scarlet').correct, true);
  assert.equal(checkAnswer('b', 'a/b').correct, true);
  assert.equal(checkAnswer('7', '24 / 7').correct, true);
});

// ---------- v4.85: a near miss that is a different answer is not a typo ----------
import { judgeTyped, buildAnswerIndex } from '../js/match.js';
test('a slip that makes a different word is wrong, an ordinary typo is still forgiven', () => {
  for (const [back, wrong] of [['hypertension', 'hypotension'], ['afferent', 'efferent'], ['abduction', 'adduction'], ['encryption', 'decryption'],
    ['intracellular', 'intercellular'], ['symmetric', 'asymmetric'], ['lactose', 'lactase'], ['nitrite', 'nitrate'], ['hermano', 'hermana'], ['compro', 'compra'],
    ['der Hund', 'den Hund'], ['does not move', 'does now move'], ['without oxygen', 'with oxygen'],
    ['1939 to 1945', '1939 to 1946'], ['port 443', 'port 445'], ['おばあさん', 'おばさん'], ['びょういん', 'びよういん'], ['대학교에서', '대학교에게']]) {
    assert.equal(ok(wrong, back), false, `${wrong} for ${back}`);
  }
  for (const [back, typo] of [['hypertension', 'hypertenson'], ['abdomen', 'adbomen'], ['necessary', 'neccessary'], ['planet', 'plnaet'], ['chromosome 21', 'chromosme 21'],
    ['the cell membrane', 'cell membrame'], ['self-esteem', 'selfesteam'], ['restaurante', 'restarante']]) {
    assert.deepEqual(checkAnswer(typo, back), { correct: true, exact: false }, `${typo} for ${back}`);
  }
});

test('a sign or a comparison that changes the value is not just punctuation', () => {
  for (const [back, wrong] of [['-5', '5'], ['5', '-5'], ['≥ 5', '> 5'], ['x = -2', 'x = 2'], ['10⁻³', '10^3']]) assert.equal(ok(wrong, back), false, `${wrong} for ${back}`);
  for (const [back, right] of [['−5', '-5'], ['≥ 5', '>= 5'], ['5-10', '5 – 10'], ['well-known', 'well known'], ['10⁻³', '10^-3']]) assert.equal(checkAnswer(right, back).exact, true, `${right} for ${back}`);
});

test('the same word written another way is exactly right', () => {
  for (const [back, typed] of [['to eat', 'eat'], ['eat', 'to eat'], ['grey', 'gray'], ['behaviour', 'behavior'], ["don't", 'do not'], ['Straße', 'Strasse'],
    ['テレビ', 'てれび'], ['ねこ', 'ネコ'], ['食べる(たべる)', 'たべる'], ['食べる【たべる】', '食べる'], ['食べる【たべる】', 'たべる']]) {
    assert.equal(checkAnswer(typed, back).exact, true, `${typed} for ${back}`);
  }
  assert.equal(ok('あ', 'ア'), false);                    // a card that teaches one kana: the script is the answer
  assert.equal(ok('つ', 'ひと(つ)'), false);
});

test("another card's answer is a mix-up, never a typo", () => {
  const cards = [{ id: 'a', back: 'ileum' }, { id: 'b', back: 'ilium' }, { id: 'c', noteId: 'n', back: 'coloured' }, { id: 'd', noteId: 'n', back: 'colored' }];
  let built = 0;
  const index = () => { built++; return buildAnswerIndex(cards, c => [c.back]); };
  assert.equal(judgeTyped('ileum', ['ileum'], { index, card: cards[0] }).exact, true);
  assert.equal(built, 0);                                   // an exact answer never needs the index
  assert.deepEqual(judgeTyped('ilium', ['ileum'], { index, card: cards[0] }), { correct: false, exact: false, target: 'ileum', mixedWith: 'b' });
  assert.equal(judgeTyped('ilium', ['ileum']).correct, true);      // (nothing to compare with: one letter off)
  assert.equal(judgeTyped('jejunum', ['ileum'], { index, card: cards[0] }).mixedWith, undefined);
});

// ---------- answers as a phone keyboard types them (found in review) ----------
test('charges, dashes and powers can be typed with an ordinary hyphen', () => {
  for (const [typed, back] of [['Cl-', 'Cl⁻'], ['Cl', 'Cl⁻'], ['OH-', 'OH⁻'], ['HCO3-', 'HCO₃⁻'], ['Na+', 'Na⁺'], ['-70 mV', '–70 mV'], ['–70 mV', '-70 mV'], ['-70 mV', '≈ -70 mV'], ['-5', '- 5'], ['10-3', '10⁻³'], ['10^-3', '10⁻³'], ['s-1', 's⁻¹']])
    assert.equal(checkAnswer(typed, back).exact, true, `${typed} for ${back}`);
  for (const [typed, back] of [['70 mV', '–70 mV'], ['103', '10⁻³'], ['10³', '10⁻³'], ['5', '- 5'], ['s1', 's⁻¹']]) assert.equal(checkAnswer(typed, back).correct, false, `${typed} for ${back}`);
});
test('contractions without the apostrophe', () => {
  for (const [typed, back] of [['cant', "can't"], ['dont know', "don't know"], ['isnt', "isn't"], ['wont', "won't"], ['doesnt', "doesn't"], ['do not know', "don't know"], ["don't know", 'dont know']]) assert.equal(checkAnswer(typed, back).exact, true, `${typed} for ${back}`);
  assert.equal(checkAnswer('do', "don't").correct, false);
});
test('a missing plural ending is a slip, not a mix-up with the singular on another card', () => {
  const cs = [{ id: 'a', back: 'neurons' }, { id: 'b', back: 'neuron' }, { id: 'c', back: 'ilium' }], index = buildAnswerIndex(cs, c => [c.back]);
  const res = judgeTyped('neuron', ['neurons'], { index: () => index, card: cs[0] });
  assert.ok(res.correct && !res.mixedWith);
  assert.equal(judgeTyped('ilium', ['ileum'], { index: () => index, card: { id: 'x' } }).mixedWith, 'c');
});

test('oe and ae at the start are a spelling, afferent and efferent are not; a swap that makes another word is no typo', () => {
  for (const [a, b] of [['edema', 'oedema'], ['oedema', 'edema'], ['esophagus', 'oesophagus'], ['etiology', 'aetiology'], ['pulmonary edema', 'pulmonary oedema'], ['odema', 'oedema'], ['asthetic', 'aesthetic'], ['arobic', 'aerobic']]) assert.equal(checkAnswer(a, b).correct, true, `${a} for ${b}`);
  for (const [a, b] of [['efferent', 'afferent'], ['Louis XIV', 'Louis XVI'], ['casual', 'causal'], ['martial law', 'marital law'], ['trail', 'trial'], ['unclear', 'nuclear'], ['aerobic', 'anaerobic']]) assert.equal(checkAnswer(a, b).correct, false, `${a} for ${b}`);
  assert.equal(checkAnswer('plnaet', 'planet').correct, true);
});

test('a letter the keyboard lacks can be typed as two: œ as oe, æ as ae (and the other way round)', () => {
  assert.ok(ok('coeur', 'cœur')); assert.ok(ok('cœur', 'coeur')); assert.ok(ok('Oeuf', 'œuf')); assert.ok(ok('aeble', 'æble'));
});
