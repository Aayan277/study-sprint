// Tests for js/import.js. Run with: node tests/import.test.js
// Each test pastes some text and checks the cards that come out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalize, stripMarker, parseDelimited, parseText, parseRows, buildCards, isComplete,
  findDuplicates, dupKey, sheetsCsvUrl, claudePrompt, CLAUDE_PROMPT, isHeaderRow
} from '../js/import.js';

// Parse text and return just [front, back] pairs, to keep the tests short.
const cards = text => buildCards(parseText(text)).map(c => [c.front, c.back]);
const formatOf = text => parseText(text).format;

// ---------- rule 1: line endings, trimming, empty lines ----------
test('rule 1: Windows line endings and extra blank lines', () => {
  const text = '\r\n\r\nMitosis - cell division\r\n\r\n\r\nMeiosis - makes gametes\r\n   \r\n';
  assert.deepEqual(cards(text), [['Mitosis', 'cell division'], ['Meiosis', 'makes gametes']]);
});
test('rule 1: old Mac line endings, byte-order mark and non-breaking spaces', () => {
  assert.equal(normalize('﻿a\rb c '), 'a\nb c');
});

// ---------- rule 2: list markers ----------
test('rule 2: strips numbers, dashes, stars and bullets', () => {
  assert.equal(stripMarker('1. Term'), 'Term');
  assert.equal(stripMarker('12) Term'), 'Term');
  assert.equal(stripMarker('- Term'), 'Term');
  assert.equal(stripMarker('* Term'), 'Term');
  assert.equal(stripMarker('• Term'), 'Term');
  assert.equal(stripMarker('**Bold** stays'), '**Bold** stays');
  assert.equal(stripMarker('-5 degrees'), '-5 degrees');
  assert.equal(stripMarker('1.5 litres'), '1.5 litres');
});
test('rule 2: mixed bullets in one list', () => {
  const text = '1. Osmosis: water moving across a membrane\n- Diffusion: particles spreading out\n• Active transport: uses ATP\n* Endocytosis: cell swallows material';
  assert.deepEqual(cards(text), [
    ['Osmosis', 'water moving across a membrane'],
    ['Diffusion', 'particles spreading out'],
    ['Active transport', 'uses ATP'],
    ['Endocytosis', 'cell swallows material']
  ]);
});

// ---------- rule 3: separators ----------
test('rule 3: each separator is detected', () => {
  const pairs = [['Tab', 'a\tb'], ['pipe', 'a | b'], ['dash', 'a - b'], ['en dash', 'a – b'], ['em dash', 'a — b'], ['colon', 'a: b'], ['equals', 'a = b'], ['comma', 'a,b']];
  for (const [name, line] of pairs) {
    const text = [line, line.replace('a', 'c').replace('b', 'd')].join('\n');
    assert.deepEqual(cards(text), [['a', 'b'], ['c', 'd']], name);
  }
});
test('rule 3: splits at the FIRST separator only', () => {
  assert.deepEqual(cards('Ratio - part - to - whole\nRate - change over time'), [['Ratio', 'part - to - whole'], ['Rate', 'change over time']]);
});
test('rule 3: definitions containing colons', () => {
  const text = 'Supply - amount offered at a price: more at higher prices\nDemand - amount wanted: falls as price rises';
  assert.deepEqual(cards(text), [
    ['Supply', 'amount offered at a price: more at higher prices'],
    ['Demand', 'amount wanted: falls as price rises']
  ]);
});
test('rule 3: "Term: definition - more" splits at the colon (shorter fronts win)', () => {
  const text = 'GDP: total output - measured yearly\nCPI: price index - tracks inflation';
  assert.deepEqual(cards(text), [['GDP', 'total output - measured yearly'], ['CPI', 'price index - tracks inflation']]);
});
test('rule 3: definitions containing commas use the dash, not the comma', () => {
  const text = 'Paris, France - capital city\nCatalyst - speeds up a reaction, without being used up';
  assert.deepEqual(cards(text), [['Paris, France', 'capital city'], ['Catalyst', 'speeds up a reaction, without being used up']]);
});
test('rule 3: needs 70% of lines to fit', () => {
  // Only 1 of 4 lines has a dash, so it is not treated as dash-separated.
  const f = formatOf('Alpha - first\nBeta\nGamma\nDelta');
  assert.notEqual(f.sep, ' - ');
  // 3 of 4 lines (75%) is enough.
  assert.equal(formatOf('A - 1\nB - 2\nC - 3\nD').sep, ' - ');
});
test('rule 3: hyphenated words are not separators', () => {
  assert.deepEqual(cards('Self-esteem - how you value yourself\nWell-being - overall health'), [
    ['Self-esteem', 'how you value yourself'], ['Well-being', 'overall health']
  ]);
});
test('rule 3: says which separator it found', () => {
  assert.equal(formatOf('a - b\nc - d').label, "separated by '-'");
  assert.equal(formatOf('a\tb\nc\td').label, 'separated by tabs');
});

// ---------- rule 4: quoted CSV fields ----------
test('rule 4: quoted fields with commas, quotes and line breaks', () => {
  const rows = parseDelimited('"Paris, France",capital\n"He said ""hi""",greeting\n"two\nlines",x', ',');
  assert.deepEqual(rows, [['Paris, France', 'capital'], ['He said "hi"', 'greeting'], ['two\nlines', 'x']]);
});
test('rule 4: CSV with commas inside quoted definitions', () => {
  const text = 'Mitochondria,"Powerhouse of the cell, makes ATP"\nRibosome,"Builds proteins, reads mRNA"';
  assert.deepEqual(cards(text), [['Mitochondria', 'Powerhouse of the cell, makes ATP'], ['Ribosome', 'Builds proteins, reads mRNA']]);
});
test('rule 4: unquoted comma lines keep extra commas in the back', () => {
  const text = 'Inflation,prices rising, money buys less\nDeflation,prices falling';
  assert.deepEqual(cards(text), [['Inflation', 'prices rising, money buys less'], ['Deflation', 'prices falling']]);
});
test('rule 4: a stray quote mark does not swallow the rest', () => {
  const rows = parseDelimited('"Quote,thing\nnext,line', ',');
  assert.equal(rows.length, 2);
});
test('rule 4: spreadsheet CSV with 3 columns keeps all 3', () => {
  const r = parseText('Term,Definition,Chapter\nAtom,Smallest unit,1\nIon,Charged atom,2');
  assert.deepEqual(r.columns, ['Term', 'Definition', 'Chapter']);
  assert.deepEqual(r.rows, [['Atom', 'Smallest unit', '1'], ['Ion', 'Charged atom', '2']]);
  assert.deepEqual(buildCards(r, 0, 2, { keepFields: false }), [{ front: 'Atom', back: '1' }, { front: 'Ion', back: '2' }]);
  // (v4.85: the column that is neither side is kept under its own name, as an Anki note's other fields are)
  assert.deepEqual(buildCards(r)[0], { front: 'Atom', back: 'Smallest unit', noteFields: [{ name: 'Chapter', text: '1' }] });
});

// ---------- rule 5: header rows ----------
test('rule 5: skips common header rows', () => {
  for (const h of ['term, definition', 'Front,Back', 'Question - Answer', 'TERM\tDEFINITION', 'Word: Meaning']) {
    const sep = h.match(/, ?|\t| - |: /)[0];
    const r = parseText(`${h}\nx${sep}y\nz${sep}w`);
    assert.equal(r.headerSkipped, true, h);
    assert.equal(r.rows.length, 2, h);
  }
});
test('rule 5: a normal first card is not mistaken for a header', () => {
  assert.equal(isHeaderRow(['Mitosis', 'cell division']), false);
  assert.equal(parseText('Mitosis - division\nMeiosis - gametes').headerSkipped, false);
});

// ---------- rule 6: markdown and Notion tables ----------
test('rule 6: markdown table with header and divider', () => {
  const text = '| Term | Definition |\n| --- | --- |\n| Atom | Smallest unit |\n| Ion | Charged atom |';
  const r = parseText(text);
  assert.equal(r.format.id, 'table');
  assert.deepEqual(r.columns, ['Term', 'Definition']);
  assert.deepEqual(r.rows, [['Atom', 'Smallest unit'], ['Ion', 'Charged atom']]);
});
test('rule 6: Notion-style table with alignment colons and an escaped pipe', () => {
  const text = '|Concept|Meaning|\n|:---|---:|\n|OR|a \\| b|\n|AND|a & b|';
  assert.deepEqual(parseText(text).rows, [['OR', 'a | b'], ['AND', 'a & b']]);
});

// ---------- notes that mix separators ----------
test('mixed separators: each line splits at its own one', () => {
  const text = 'Mitosis - two identical cells\nMeiosis - four gametes\nATP: energy molecule\nVelocity = distance / time';
  const want = [['Mitosis', 'two identical cells'], ['Meiosis', 'four gametes'], ['ATP', 'energy molecule'], ['Velocity', 'distance / time']];
  assert.deepEqual(cards(text), want);
  assert.equal(formatOf(text).label, "separated by '-' or ':' or '='");
  // a blank line between the groups changes nothing, and a line without a separator is left to fill in
  assert.deepEqual(cards(text.replace('\nATP', '\n\nATP')), want);
  assert.deepEqual(cards(text + '\nA line on its own'), [...want, ['A line on its own', '']]);
});
test('mixed separators: the first one in the line wins, and commas in definitions are left alone', () => {
  assert.deepEqual(cards('ATP: energy - fast, small\nMitosis - two cells: identical, diploid\nDNA: code, double\nRNA - copy, single\nRibosome: makes protein, large\nLipid = fat, oil'),
    [['ATP', 'energy - fast, small'], ['Mitosis', 'two cells: identical, diploid'], ['DNA', 'code, double'], ['RNA', 'copy, single'], ['Ribosome', 'makes protein, large'], ['Lipid', 'fat, oil']]);
});
test('mixed separators: the odd line out in a list with one separator splits too', () => {
  assert.deepEqual(cards('A - one\nB - two\nC - three\nD: four'), [['A', 'one'], ['B', 'two'], ['C', 'three'], ['D', 'four']]);
});
test('mixed separators: one question or one repeated term does not spoil a long list', () => {
  const list = ['Mitosis - two cells', 'Meiosis - four gametes', 'ATP: energy', 'DNA: genetic code', 'RNA = copy', 'Ribosome - makes protein', 'Lysosome: digests waste', 'Golgi - packages', 'Nucleus: holds DNA', 'Osmosis = water moves', 'Enzyme - speeds reactions'];
  for (const odd of ['Null hypothesis: is there no effect?', 'ATP - made in mitochondria']) {
    const got = cards([...list, odd].join('\n'));
    assert.equal(got.length, 12);
    assert.deepEqual([got[0], got[2], got[4]], [['Mitosis', 'two cells'], ['ATP', 'energy'], ['RNA', 'copy']]);
  }
  // commas without spaces inside the definitions: not a spreadsheet, since the rows have different numbers of cells
  assert.deepEqual(cards('Lipids: fats,oils,waxes\nCarbs: sugars,starch,fibre\nProteins - enzymes,hormones\nWater - solvent,polar\nSalts: ions,minerals')[0], ['Lipids', 'fats,oils,waxes']);
});
test('mixed separators: blocks, alternating lines, comma lists and sentences are read as before', () => {
  assert.deepEqual(cards('What is ATP - in short?\nEnergy\n\nWhat is DNA: in short?\nGenetic code'), [['What is ATP - in short?', 'Energy'], ['What is DNA: in short?', 'Genetic code']]);
  assert.deepEqual(cards('Mitosis\nDivision: two cells\nMeiosis\nFour cells - gametes'), [['Mitosis', 'Division: two cells'], ['Meiosis', 'Four cells - gametes']]);
  assert.deepEqual(cards('cell, unit: smallest\natp, energy - fast\ndna, code\nrna, copy: single'), [['cell', 'unit: smallest'], ['atp', 'energy - fast'], ['dna', 'code'], ['rna', 'copy: single']]);
  // a spreadsheet without a header row keeps its columns, whatever is inside the cells
  assert.deepEqual(cards('"Photosynthesis: where?","Chloroplast, in plants"\n"Respiration - where?","Mitochondria, in all cells"\n"Glycolysis: where?","Cytoplasm"\n"Krebs - where?","Matrix, inner"'),
    [['Photosynthesis: where?', 'Chloroplast, in plants'], ['Respiration - where?', 'Mitochondria, in all cells'], ['Glycolysis: where?', 'Cytoplasm'], ['Krebs - where?', 'Matrix, inner']]);
  assert.equal(parseText('Bio: Mitosis,two cells,ch1\nBio - Meiosis,four cells,ch2\nChem: Acid,donor,ch3\nChem - Base,acceptor,ch3').columns.length, 3);
  // question and answer lines that happen to have separators in them
  assert.deepEqual(cards('1. Which is right - a or b?\nAnswer is b: always\n2. Which is wrong - c or d?\nAnswer is c: never'),
    [['Which is right - a or b?', 'Answer is b: always'], ['Which is wrong - c or d?', 'Answer is c: never']]);
  assert.deepEqual(cards('Case 1: chest pain\nMyocardial infarction - STEMI\n\nCase 2: leg swelling\nDVT - give heparin'),
    [['Case 1: chest pain', 'Myocardial infarction - STEMI'], ['Case 2: leg swelling', 'DVT - give heparin']]);
  assert.equal(cards('Mitosis - overview\nDefinition: two cells\nStages: four\n\nMeiosis - overview\nDefinition: four cells\nStages: eight').length, 2);
  // a title above the list is left for the person to delete, not made into a card
  assert.deepEqual(cards('Chapter 3: Cells\nA - one\nB - two\nC - three')[0], ['Chapter 3: Cells', '']);
  const long = 'a very long sentence that goes on for some time before anything like a separator turns up in it';
  assert.equal(formatOf(`${long} - x\n${long}: y\n${long} = z`).id, 'none');
});

// ---------- rule 7: blocks and alternating lines ----------
test('rule 7: blocks separated by blank lines', () => {
  const text = 'Photosynthesis\nPlants turn light into sugar\nHappens in chloroplasts\n\nRespiration\nCells break down sugar for energy';
  const r = parseText(text);
  assert.equal(r.format.id, 'blocks');
  assert.deepEqual(cards(text), [
    ['Photosynthesis', 'Plants turn light into sugar\nHappens in chloroplasts'],
    ['Respiration', 'Cells break down sugar for energy']
  ]);
});
test('rule 7: alternating lines when there is no separator', () => {
  const text = 'Photosynthesis\nPlants make sugar from light\nRespiration\nCells release energy from sugar';
  assert.equal(formatOf(text).id, 'alternating');
  assert.deepEqual(cards(text), [['Photosynthesis', 'Plants make sugar from light'], ['Respiration', 'Cells release energy from sugar']]);
});
test('rule 7: odd number of plain lines gives fronts to fill in', () => {
  const r = parseText('One\nTwo\nThree');
  assert.equal(r.format.id, 'none');
  assert.equal(buildCards(r).filter(isComplete).length, 0);
  assert.equal(r.rows.length, 3);
});

// ---------- rule 8: bold terms ----------
test('rule 8: **Term** definition and **Term**: definition', () => {
  const text = '**Osmosis** water crossing a membrane\n**Diffusion**: spreading from high to low\n**Turgor:** pressure in plant cells\n- **Plasmolysis** - cell shrinks';
  assert.equal(formatOf(text).id, 'bold');
  assert.deepEqual(cards(text), [
    ['Osmosis', 'water crossing a membrane'],
    ['Diffusion', 'spreading from high to low'],
    ['Turgor', 'pressure in plant cells'],
    ['Plasmolysis', 'cell shrinks']
  ]);
});

// ---------- rule 9: Quizlet ----------
test('rule 9: Quizlet default export (tab between term and definition, new line between cards)', () => {
  const text = 'mitochondria\tpowerhouse of the cell, makes ATP\nribosome\tsite of protein synthesis: reads mRNA\nnucleus\tholds DNA - the control center';
  const r = parseText(text);
  assert.equal(r.format.sep, '\t');
  assert.deepEqual(cards(text), [
    ['mitochondria', 'powerhouse of the cell, makes ATP'],
    ['ribosome', 'site of protein synthesis: reads mRNA'],
    ['nucleus', 'holds DNA - the control center']
  ]);
});
test('rule 9: Quizlet export with a definition that starts with a quote mark', () => {
  const text = 'Hamlet\t"To be or not to be" speaker\nOthello\tJealous general';
  assert.deepEqual(cards(text)[1], ['Othello', 'Jealous general']);
  assert.equal(cards(text).length, 2);
});

// ---------- messy real-world paste ----------
test('messy: lecture notes pasted from a doc', () => {
  const text = '\r\n  1. Opportunity cost – the next best thing you give up\r\n\r\n  2. Sunk cost – money already spent, can\'t be recovered\r\n  3. Marginal cost – cost of one more unit: rises with output\r\n\r\n';
  assert.deepEqual(cards(text), [
    ['Opportunity cost', 'the next best thing you give up'],
    ['Sunk cost', "money already spent, can't be recovered"],
    ['Marginal cost', 'cost of one more unit: rises with output']
  ]);
});
test('messy: Claude output in "front | back" format', () => {
  const text = 'Mitosis | Division into two identical cells\nMeiosis | Division into four gametes, half the chromosomes';
  assert.deepEqual(cards(text), [['Mitosis', 'Division into two identical cells'], ['Meiosis', 'Division into four gametes, half the chromosomes']]);
});
test('messy: empty or whitespace input', () => {
  assert.equal(parseText('').rows.length, 0);
  assert.equal(parseText('   \n\n  ').rows.length, 0);
});
test('messy: a single card', () => {
  assert.deepEqual(cards('Entropy = disorder'), [['Entropy', 'disorder']]);
});

// ---------- spreadsheets (.xlsx) ----------
test('xlsx rows: numbers become text, empty rows and columns are dropped, header skipped', () => {
  const r = parseRows([['Term', null, 'Definition'], [], ['Pi', null, 3.14], ['Year', undefined, 1066]]);
  assert.deepEqual(r.rows, [['Pi', '3.14'], ['Year', '1066']]);
  assert.equal(r.headerSkipped, true);
});

// ---------- duplicates ----------
test('duplicates: inside the import and already in the deck', () => {
  const list = [{ front: 'Mitosis' }, { front: 'mitosis!' }, { front: 'Meiosis' }, { front: 'Osmosis' }];
  assert.deepEqual(findDuplicates(list, ['OSMOSIS']), [null, 'import', null, 'deck']);
  assert.equal(dupKey('  Café  Au-Lait '), 'cafe au lait');
});
test('duplicates: image-occlusion cards without a heading are not flagged for sharing the front "Diagram"', () => {
  const result = { rows: [['Diagram', ''], ['Diagram', ''], ['Heart', '']], pictures: [{ front: null, back: 'a.png' }, { front: null, back: 'b.png' }, { front: null, back: 'c.png' }], occluded: [true, true, true] };
  assert.deepEqual(findDuplicates(buildCards(result), ['Diagram']), [null, null, null]);
  assert.deepEqual(findDuplicates(buildCards({ ...result, occluded: [false, false, false] })), [null, 'import', null]);   // plain cards still are
});

// ---------- Google Sheets links ----------
test('Google Sheets: normal and published links become CSV links', () => {
  assert.equal(sheetsCsvUrl('https://docs.google.com/spreadsheets/d/abc123/edit#gid=456'),
    'https://docs.google.com/spreadsheets/d/abc123/gviz/tq?tqx=out%3Acsv&gid=456');
  assert.equal(sheetsCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pubhtml'),
    'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?output=csv');
  assert.equal(sheetsCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?gid=7&single=true&output=csv'),
    'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?output=csv&gid=7');
  assert.equal(sheetsCsvUrl('https://example.com/sheet'), null);
  assert.equal(sheetsCsvUrl('not a link'), null);
});

// ---------- Claude prompt ----------
test('Claude prompt: the plan\'s prompt followed by the material', () => {
  assert.ok(CLAUDE_PROMPT.startsWith('Turn the study material below into flashcards for an exam.'));
  assert.ok(claudePrompt('  my notes \r\n').endsWith('Material:\nmy notes'));
});

test('a side can be just a picture (Anki imports)', () => {
  assert.equal(isComplete({ front: '', back: 'Heart', pictures: { front: 'heart.png', back: null } }), true);
  assert.equal(isComplete({ front: '', back: 'Heart', pictures: { front: null, back: null } }), false);
  assert.equal(isComplete({ front: '', back: 'Heart' }), false);
});

test('image-occlusion rows: buildCards passes the box data, isComplete accepts an empty label, duplicates are skipped', () => {
  const occ = { noteKey: '5', n: 1, header: '', shapes: [], pixels: false, image: 'a.png' };
  const result = { rows: [['Diagram: hidden part 1 of 2', ''], ['Diagram: hidden part 1 of 2', ''], ['Plain', 'Card']],
    pictures: [{ front: null, back: 'a.png' }, { front: null, back: 'a.png' }, { front: null, back: null }],
    occlusions: [occ, { ...occ, noteKey: '6' }, null] };
  const built = buildCards(result);
  assert.deepEqual(built[0].occlusion, occ);
  assert.equal(built[2].occlusion, undefined);
  assert.deepEqual(built.map(isComplete), [true, true, true]);
  assert.equal(isComplete({ front: 'Diagram: hidden part 1 of 1', back: '', pictures: { front: null, back: null } }), false);
  assert.deepEqual(findDuplicates(built, ['Diagram: hidden part 1 of 2']), [null, null, null]);
});

test('cloze fields and the Anki guid come through buildCards', () => {
  const result = { columns: ['a', 'b'], rows: [['A […]', 'x'], ['plain', 'y']], clozes: [{ noteKey: 'n', n: 1, text: 'A {{c1::x}}' }, null], noteExtras: ['more', ''], guids: ['g1', 'g2'] };
  assert.deepEqual(buildCards(result), [
    { front: 'A […]', back: 'x', cloze: { noteKey: 'n', n: 1, text: 'A {{c1::x}}' }, noteExtra: 'more', ankiGuid: 'g1' },
    { front: 'plain', back: 'y', ankiGuid: 'g2' }]);
});

test('maths: a separator inside a formula does not split the line', () => {
  assert.deepEqual(cards('Energy - $E = mc^2$'), [['Energy', '$E = mc^2$']]);
  assert.deepEqual(cards('Gap - $a - b$\nSum - $a + b$'), [['Gap', '$a - b$'], ['Sum', '$a + b$']]);
  assert.deepEqual(cards('$a - b$ - the gap'), [['$a - b$', 'the gap']]);
});


// ---------- v4.2.1: dupKey agrees with the typed-answer check ----------
test('dupKey keeps kana and Devanagari marks, folds Latin accents, and keeps symbol-only text', () => {
  assert.equal(new Set(['か', 'が', 'は', 'ば', 'ぱ'].map(dupKey)).size, 5);
  assert.notEqual(dupKey('कि'), dupKey('की'));
  assert.equal(dupKey('Café'), dupKey('CAFE'));
  assert.equal(dupKey('λόγος'), dupKey('ΛΌΓΟΣ'));
  for (const s of ['🧠', '+', '?!', '❤️']) assert.notEqual(dupKey(s), '', s);
  assert.notEqual(dupKey('+'), dupKey('-'));
  assert.equal(dupKey(' '), '');
  assert.deepEqual(findDuplicates([{ front: 'か', back: '1' }, { front: 'が', back: '2' }, { front: 'は', back: '3' }, { front: 'ぱ', back: '4' }, { front: 'ば', back: '5' }]).map(x => x), [null, null, null, null, null]);
});

// ---------- v4.2.2: commas inside formulas (docs/design/katex-review.md, should-fix 4) ----------
test('comma-separated lines: a comma inside a formula does not split', () => {
  assert.deepEqual(cards('Point, $f(a,b)$\nLine, $g(x,y,z)$'), [['Point', '$f(a,b)$'], ['Line', '$g(x,y,z)$']]);
  assert.equal(formatOf('Point, $f(a,b)$\nLine, $g(x,y,z)$').sep, ',');
  // a quoted field and an adjacent pair of formulas keep working
  assert.deepEqual(cards('"One, two", $a,b$\\(c,d\\)\nx, y'), [['One, two', '$a,b$\\(c,d\\)'], ['x', 'y']]);
  // no formulas: as before
  assert.deepEqual(cards('Paris, France\nRome, Italy'), [['Paris', 'France'], ['Rome', 'Italy']]);
});

// ---------- Q: / A: labelled pairs (QA item 5) ----------
test('labelled: Q:/A: pairs with blank lines become one card per pair', () => {
  const text = 'Q: What is mitosis?\nA: Cell division\n\nQ: What is meiosis?\nA: Makes gametes';
  assert.deepEqual(cards(text), [['What is mitosis?', 'Cell division'], ['What is meiosis?', 'Makes gametes']]);
  assert.equal(formatOf(text).id, 'labelled');
});
test('labelled: no blank lines, and a lower-case q:/a:', () => {
  assert.deepEqual(cards('q: one?\na: 1\nq: two?\na: 2'), [['one?', '1'], ['two?', '2']]);
});
test('labelled: Question:/Answer: and Front:/Back:, any case, bullets', () => {
  assert.deepEqual(cards('QUESTION: Capital of France?\nANSWER: Paris\n\nQuestion: Capital of Peru?\nAnswer: Lima'), [['Capital of France?', 'Paris'], ['Capital of Peru?', 'Lima']]);
  assert.deepEqual(cards('Front: cat\nBack: gato\n\nFront: dog\nBack: perro'), [['cat', 'gato'], ['dog', 'perro']]);
  assert.deepEqual(cards('- Q: a?\n- A: b\n- Q: c?\n- A: d'), [['a?', 'b'], ['c?', 'd']]);
});
test('labelled: colons inside the text stay, and an answer can run over several lines', () => {
  const text = 'Q: Ratio: what is it?\nA: A comparison: a to b\nsecond line of the answer\n\nQ: Next?\nA: Yes';
  assert.deepEqual(cards(text), [['Ratio: what is it?', 'A comparison: a to b\nsecond line of the answer'], ['Next?', 'Yes']]);
});
test('labelled: a single pair is one card, not two', () => {
  assert.deepEqual(cards('Q: Only one?\nA: Yes'), [['Only one?', 'Yes']]);
});
test('labelled: not triggered by ordinary term: definition lists or unanswered questions', () => {
  assert.deepEqual(cards('Quartz: a mineral\nAmber: fossil resin'), [['Quartz', 'a mineral'], ['Amber', 'fossil resin']]);
  assert.deepEqual(cards('Mitosis: cell division\nMeiosis: makes gametes'), [['Mitosis', 'cell division'], ['Meiosis', 'makes gametes']]);
  assert.notEqual(formatOf('Q: lonely question\nQ: another').id, 'labelled');
});
test('labelled: tab-separated Quizlet and dash lists still work', () => {
  assert.deepEqual(cards('apple\tmanzana\nbread\tpan'), [['apple', 'manzana'], ['bread', 'pan']]);
  assert.deepEqual(cards('a - b\nc - d'), [['a', 'b'], ['c', 'd']]);
});

// ---------- review fix 9: labelled pairs, false positives, leading titles, Ans: ----------
test('labelled: a list of term: definition lines that start with Front: and Back: stays four cards', () => {
  const text = 'Front: anterior surface\nBack: posterior surface\nSide: lateral\nTop: superior';
  assert.deepEqual(cards(text), [['Front', 'anterior surface'], ['Back', 'posterior surface'], ['Side', 'lateral'], ['Top', 'superior']]);
  assert.notEqual(formatOf(text).id, 'labelled');
});
test('labelled: answers that run on into as many "Word: text" lines as there are pairs are not Q/A', () => {
  const text = 'Q: First?\nA: one\nNote: see page 3\nQ: Second?\nA: two\nSee: page 4';
  assert.notEqual(formatOf(text).id, 'labelled');
});
test('labelled: up to 2 title lines before the first Q: are skipped', () => {
  assert.deepEqual(cards('Quiz 1\nHere are your flashcards:\nQ: a?\nA: b\nQ: c?\nA: d'), [['a?', 'b'], ['c?', 'd']]);
  assert.deepEqual(cards('Quiz 1\nQ: a?\nA: b'), [['a?', 'b']]);
  assert.notEqual(formatOf('One\nTwo\nThree\nQ: a?\nA: b\nQ: c?\nA: d').id, 'labelled', 'three is too many');
});
test('labelled: Ans: is an answer label', () => {
  assert.deepEqual(cards('Q1: What is ATP?\nAns: Energy currency\nQ2: What is DNA?\nAns: Genetic material'), [['What is ATP?', 'Energy currency'], ['What is DNA?', 'Genetic material']]);
});

test('labelled: one "Note:" line inside an answer of a 3-pair paste stays Q/A', () => {
  const text = 'Q: A?\nA: one\nNote: see page 3\nQ: B?\nA: two\nQ: C?\nA: three';
  assert.equal(formatOf(text).id, 'labelled');
  assert.deepEqual(cards(text), [['A?', 'one\nNote: see page 3'], ['B?', 'two'], ['C?', 'three']]);
});
test('labelled: the anatomy list (one Front/Back pair, then terms) still goes to the separator rules', () => {
  assert.equal(formatOf('Front: anterior surface\nBack: posterior surface\nSide: lateral\nTop: superior').id !== 'labelled', true);
  assert.equal(formatOf('Q: First?\nA: one\nNote: see page 3\nQ: Second?\nA: two').id, 'labelled', 'one note among two pairs stays Q/A');
});

// ---------- v4.85: notes as students really paste them ----------
test('wrapped: a definition broken over two or three lines is one card', () => {
  const text = `Operant conditioning – learning in which behaviour is strengthened or weakened by
its consequences (Skinner)
Classical conditioning – learning to associate a neutral stimulus with an unconditioned
stimulus so that it elicits a response, in the same way that the unconditioned
stimulus does
Self-efficacy – a person's belief in their own ability to succeed`;
  assert.deepEqual(cards(text), [
    ['Operant conditioning', 'learning in which behaviour is strengthened or weakened by its consequences (Skinner)'],
    ['Classical conditioning', 'learning to associate a neutral stimulus with an unconditioned stimulus so that it elicits a response, in the same way that the unconditioned stimulus does'],
    ['Self-efficacy', "a person's belief in their own ability to succeed"]
  ]);
});
test('wrapped: lower-case cards, short lines and finished sentences are not joined', () => {
  assert.equal(parseText('gato - cat\nperro - dog\npez - fish\nave').rows.length, 4);
  const long = 'mitosis - division of a somatic cell into two identical cells\nmeiosis - division of a germ cell into four different cells';
  assert.deepEqual(cards(long).map(c => c[0]), ['mitosis', 'meiosis']);
  assert.equal(parseText('Osmosis - movement of water across a semipermeable membrane.\nmore about water\nDiffusion - movement of particles\nActive transport - uses ATP').rows.length, 4);
});
test('Quizlet: a definition with several lines stays with its card', () => {
  assert.deepEqual(cards('palabra\tword\n(ejemplo) la palabra\ngato\tcat\nperro\tdog\nun perro\n- grande'),
    [['palabra', 'word\n(ejemplo) la palabra'], ['gato', 'cat'], ['perro', 'dog\nun perro\n- grande']]);
  assert.deepEqual(cards('gato\tcat\nUnit 2\nperro\tdog'), [['gato', 'cat'], ['Unit 2', ''], ['perro', 'dog']]);      // a title is not part of the card above
});
test('outline: outer bullets are fronts and the bullets under them their backs', () => {
  const spaces = 'Lecture 4: Memory\n\n• Working memory\n  • Limited capacity\n  • About 4 chunks\n• Long-term memory\n  • Episodic, semantic\n• Hippocampus = consolidation';
  const want = [['Working memory', '- Limited capacity\n- About 4 chunks'], ['Long-term memory', 'Episodic, semantic'], ['Hippocampus', 'consolidation']];
  assert.equal(parseText(spaces).format.id, 'outline');
  assert.deepEqual(cards(spaces), want);
  // copied from Word: every line has a mark and a tab, and only the mark tells the levels apart
  assert.deepEqual(cards('•\tWorking memory\no\tLimited capacity\no\tAbout 4 chunks\n•\tLong-term memory\no\tEpisodic, semantic\n•\tHippocampus = consolidation'), want);
});
test('outline: a plain line with bullets under it is a front, and a title over those is not a card', () => {
  assert.deepEqual(cards('## Photosynthesis\nLight reactions\n- Occur in the thylakoid\n- Produce ATP and NADPH\n\nCalvin cycle\n- Occurs in the stroma\n- Fixes CO2'),
    [['Light reactions', '- Occur in the thylakoid\n- Produce ATP and NADPH'], ['Calvin cycle', '- Occurs in the stroma\n- Fixes CO2']]);
  assert.deepEqual(cards('Mitosis\n1. Prophase\n2. Metaphase\nMeiosis\n1. Prophase I\n2. Metaphase I'), [['Mitosis', '1. Prophase\n2. Metaphase'], ['Meiosis', '1. Prophase I\n2. Metaphase I']]);
});
test('outline: lists with a separator, numbered questions and symbol cards are read as before', () => {
  assert.deepEqual(cards('Unit 1\n- Osmosis: water\n- Diffusion: particles\nUnit 2\n- Mitosis: two cells\n- Meiosis: four cells\n- Prophase: first\n- Anaphase: third').filter(c => c[1]).length, 6);
  assert.deepEqual(cards('1. Capital of France?\nParis\n2. Capital of Spain?\nMadrid'), [['Capital of France?', 'Paris'], ['Capital of Spain?', 'Madrid']]);
  assert.deepEqual(cards('-\tdash\n*\tasterisk\n•\tbullet\no\tletter o'), [['-', 'dash'], ['*', 'asterisk'], ['•', 'bullet'], ['o', 'letter o']]);
});
test('other bullets, Markdown headings and arrows', () => {
  assert.deepEqual(cards('● Osmosis - water\n○ Diffusion - particles\n➢ Endocytosis - taking in'), [['Osmosis', 'water'], ['Diffusion', 'particles'], ['Endocytosis', 'taking in']]);
  assert.deepEqual(cards('## Osmosis - water\n# - number sign'), [['Osmosis', 'water'], ['#', 'number sign']]);
  assert.deepEqual(cards('Dopamine → reward\nSerotonin → mood'), [['Dopamine', 'reward'], ['Serotonin', 'mood']]);
  assert.deepEqual(cards('Dopamine -> reward\nSerotonin -> mood'), [['Dopamine', 'reward'], ['Serotonin', 'mood']]);
  assert.deepEqual(cards('Glucose → pyruvate: glycolysis\nPyruvate → acetyl-CoA: link reaction')[0], ['Glucose → pyruvate', 'glycolysis']);
});
test('a table with more than two columns keeps the others by name, and its header row is not a card', () => {
  const r = parseText('Drug\tMechanism\tSide effects\nAspirin\tCOX inhibitor\tGI bleeding\nMetformin\tLowers glucose output\tLactic acidosis');
  assert.equal(r.headerSkipped, true);
  assert.deepEqual(buildCards(r)[0], { front: 'Aspirin', back: 'COX inhibitor', noteFields: [{ name: 'Side effects', text: 'GI bleeding' }] });
  const v = parseText('食べる\tたべる\tto eat\n飲む\tのむ\tto drink\n見る\tみる\tto see');
  assert.equal(v.headerSkipped, false);
  assert.deepEqual(buildCards(v)[0], { front: '食べる', back: 'たべる', noteFields: [{ name: 'Column 3', text: 'to eat' }] });
});

// ---------- pastes the new reading must leave alone (found in review) ----------
test('wrapped: lines that are cards or terms of their own are never glued to the card above', () => {
  const fronts = t => parseText(t).rows.map(r => r[0]);
  assert.deepEqual(fronts('osmosis | water moves: from low solute to high solute regions in every one of the cells\ndiffusion | particles spread out from high to low'), ['osmosis', 'diffusion']);
  assert.equal(parseText('mitosis,cell division: one cell makes two identical cells\nmeiosis,cell division that makes four different cells\ncytokinesis,the cytoplasm splits in two\nprophase,the first phase: chromosomes condense and show\nanaphase,the chromatids are pulled apart').rows.length, 5);
  assert.deepEqual(fronts('well-being, a state of health - physical and mental\nstress, a response to demand'), ['well-being', 'stress']);
  assert.deepEqual(cards('what is the main job of the heart: name one\npump blood\nwhat is the main job of the lungs: name one\nswap gases'), [['what is the main job of the heart: name one', 'pump blood'], ['what is the main job of the lungs: name one', 'swap gases']]);
  assert.deepEqual(cards('abate - to become less intense or widespread over a long period of time\naberrant\nabhor - to hate\nabide - to accept')[1], ['aberrant', '']);
  assert.ok(fronts('laufen: to run, to go, to walk quickly somewhere, or to be working as it should\ngehen, to go\nkommen: to come\nsehen: to see').some(f => /^gehen/.test(f)));
  assert.equal(parseText('photosynthesis - the process plants use to make food from the light of the sun\nthe chloroplast is the part of the plant cell where photosynthesis takes place each day\nfermentation - making energy without oxygen\nglycolysis - splitting glucose').rows.length, 4);
});
test('a long paste with no pattern is read quickly', () => {
  const lines = ['today we talk about cells: the basic unit of life and how they work together']; for (let i = 0; i < 20000; i++) lines.push('and then we go on to talk about the next thing in the line ' + i);
  const t0 = Date.now(); const r = parseText(lines.join('\n'));
  assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  assert.ok(r.rows.length > 10000);
});
test('a first row with one word that could name a column is a card', () => {
  for (const t of ['answer\tAntwort\tdie\nbook\tBuch\tdas\ntree\tBaum\tder', 'notes,Notizen,plural\nbook,Buch,neuter\ntree,Baum,masculine', 'example\tejemplo\tnoun\nrun\tcorrer\tverb\nbig\tgrande\tadjective']) {
    const r = parseText(t);
    assert.equal(r.headerSkipped, false); assert.equal(r.rows.length, 3);
  }
  for (const t of ['kanji,reading,meaning\n猫,ねこ,cat\n犬,いぬ,dog', 'Drug,Mechanism,Side effects\nAspirin,COX inhibitor,GI bleeding\nMetformin,AMPK,Lactic acidosis']) assert.equal(parseText(t).headerSkipped, true);
});
test('tabs: a line without one does not spoil the others', () => {
  assert.deepEqual(cards('greet\t"He said ""hi"""\nbye\t"She said ""bye"""\nExtra words\nyes\tsí\nno\tno')[0], ['greet', 'He said "hi"']);
  assert.deepEqual(cards('ant\thormiga\nbee\nzebra\tcebra\nlion\tleón\ncat\tgato'), [['ant', 'hormiga'], ['bee', ''], ['zebra', 'cebra'], ['lion', 'león'], ['cat', 'gato']]);
  const prose = 'Name\tvalue\n' + 'This is a paragraph of ordinary text that says something about the course.\n'.repeat(3) + 'last\tthing';
  assert.ok(!cards(prose).some(c => /ordinary text/.test(c[1]) && c[0] === 'Name'));
  assert.ok(!cards('•\tWorking memory\nLimited capacity\nAbout 4 chunks\n•\tLong-term memory\nUnlimited capacity').some(c => c[0] === '•'));
});
test('outline: word pairs under headings stay cards, and no line is dropped', () => {
  const list = 'Animals\n- dog, perro\n- cat, gato\n- bird, pájaro\n- fish, pez\nFood\n- apple, manzana\n- bread, pan\n- milk, leche\n- egg, huevo';
  assert.equal(cards(list).filter(c => c[1]).length, 8);
  const plain = 'Mitosis\n- one division\n- two cells\nCytokinesis\n- splits the cell\nMeiosis\nMost likely on the exam\n- two divisions\n- four cells';
  assert.ok(cards(plain).some(c => c[0] === 'Meiosis' && c[1] === ''));
  assert.ok(cards('• Working memory\n  • Limited capacity\nAsk about this in class\n• Long-term memory\n  • Episodic').some(c => /Ask about/.test(c[0]) && c[1] === ''));
});
test('a "#" or a bullet that is the front itself stays', () => {
  assert.deepEqual(cards('# of protons: atomic number\n# of nucleons: mass number'), [['# of protons', 'atomic number'], ['# of nucleons', 'mass number']]);
  assert.deepEqual(cards('○ - circle\n● - filled circle\n■ - square'), [['○', 'circle'], ['●', 'filled circle'], ['■', 'square']]);
  assert.deepEqual(cards('# ATP made in glycolysis - 2\n# NADH made - 2').map(c => c[0]), ['# ATP made in glycolysis', '# NADH made']);
  assert.deepEqual(cards('# Cell biology\nOsmosis - water\nDiffusion - particles\nMitosis - division')[0][0], 'Cell biology');
});

test('a question with one bullet under it: the answer has no bullet of its own', () => {
  const want = [['Chromosomes in a human cell?', '46'], ['Chromosomes in a sperm?', '23'], ['Resting potential?', '-70 mV']];
  assert.deepEqual(cards('Chromosomes in a human cell?\n- 46\nChromosomes in a sperm?\n- 23\nResting potential?\n- -70 mV'), want);
  assert.deepEqual(cards('Chromosomes in a human cell?\n1. 46\n\nChromosomes in a sperm?\n1. 23\n\nResting potential?\n1. -70 mV'), want);
});
test('a long question with ": " in it and its answer on the next line are not joined', () => {
  const qa = ['Case: a 54 year old man has crushing chest pain that spreads to his left arm', 'blockage of the coronary artery', 'Case: a 20 year old woman has a stiff neck, fever and a rash that does not fade', 'infection of the meninges'];
  const want = [[qa[0], qa[1]], [qa[2], qa[3]]];
  assert.deepEqual(cards(qa.join('\n')), want);
  assert.deepEqual(cards(`${qa[0]}\n${qa[1]}\n\n${qa[2]}\n${qa[3]}`), want);
  const terms = 'photosynthesis - the process that plants use to make their food from the light of the sun\nlight dependent reactions\ncalvin cycle - fixes carbon dioxide\nglycolysis - splits glucose';
  assert.deepEqual(cards(terms)[1], ['light dependent reactions', '']);
});
test('comma lists under headings stay cards; points with some commas stay points', () => {
  const verbs = cards('Verbs\n- go, went, gone\n- see, saw, seen\n- eat, ate, eaten\nMore\n- be, was, been\n- do, did, done');
  assert.equal(verbs.filter(c => c[1]).length, 5);
  assert.equal(cards('Arm\n- humerus, the bone of the upper arm\n- ulna, the inner bone of the forearm\nLeg\n- femur, the bone of the thigh\n- tibia, the shin bone\n- fibula, the thin outer bone').filter(c => c[1]).length, 5);
  assert.equal(parseText('Working memory\n- limited capacity, about 4 chunks\n- lasts seconds\nLong-term memory\n- no known limit\n- can last a lifetime').format.id, 'outline');
});
test('tabs: a line of words in a list with tabs is its own row', () => {
  assert.deepEqual(cards('perro\tdog\ngato\tcat\nFood and drink words\npan\tbread\nagua\twater')[1], ['gato', 'cat']);
});

test('a lower-case question after a long bullet is a card of its own', () => {
  assert.deepEqual(cards('well-being\n- lets ions pass through the membrane when it opens: voltage-gated or ligand-gated\nmitosis\n- house\nx-axis\n- the energy currency of the cell').map(c => c[0]), ['well-being', 'mitosis', 'x-axis']);
});
