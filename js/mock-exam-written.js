// Practice Test grades after submission. Keep its stricter treatment of
// quantities and competing answers local to the test, away from Play/Review.
import { acceptedAnswers, allowedTypos, editDistance, normalizeAnswer } from './match.js';
import { answerTargets } from './format.js';
import { acceptedOf } from './accept.js';

export const isWritten = q => q.kind === 'typing' || q.kind === 'cloze';

// The display copy uses parentheses for furigana. Preserve both the kanji and
// the reading from the original in the existing saved question alternatives.
export function writtenAlternatives(card, answer) {
  const back = answer === card.back;
  const raw = back ? card.rawBack : answer === card.front ? card.rawFront : null;
  const choices = new Set(back ? acceptedOf(card) : []);
  if (raw?.includes('《')) for (const t of answerTargets(raw)) choices.add(t);
  choices.delete(answer);
  return [...choices];
}

const targets = q => [...answerTargets(q.answer), ...(Array.isArray(q.accept)
  ? q.accept.filter(t => typeof t === 'string' && t.trim()).slice(0, 16) : [])];
// These are spelling variants, not guesses about synonyms. Preserve small kana,
// long vowels and voicing. Keep this normalization local to written tests.
const contractions = new Map([
  ["can't", 'can not'], ['cannot', 'can not'], ["won't", 'will not'], ["shan't", 'shall not']
]);
// Treat common regional spellings as exact, without applying blanket
// substitutions such as "-our" to "-or" to an unfamiliar word.
const spellings = new Map([
  ['colour', 'color'], ['colours', 'colors'], ['behaviour', 'behavior'], ['behaviours', 'behaviors'],
  ['centre', 'center'], ['centres', 'centers'], ['fibre', 'fiber'], ['fibres', 'fibers'],
  ['litre', 'liter'], ['litres', 'liters'], ['aluminium', 'aluminum'], ['sulphur', 'sulfur'],
  ['haemoglobin', 'hemoglobin'], ['oestrogen', 'estrogen'], ['analyse', 'analyze'],
  ['organisation', 'organization'], ['organise', 'organize'], ['defence', 'defense']
]);
const wording = s => s.replace(/’/g, "'")
  .replace(/\b[a-z]+\b/gi, word => spellings.get(word.toLowerCase()) || word)
  .replace(/\b(?:cannot|can't|won't|shan't)\b/gi, m => contractions.get(m.toLowerCase()))
  .replace(/\b(is|are|was|were|do|does|did|could|would|should|must|has|have|had|need)n't\b/gi, '$1 not');
const reading = s => s.replace(/[ァ-ヶヽヾ]/g, c => String.fromCodePoint(c.codePointAt(0) - 96));
const words = s => reading(normalizeAnswer(wording(s)));
const textKey = s => words(s).replaceAll(' ', '');
const textTargets = s => acceptedAnswers(wording(s)).map(reading);
const negations = s => (s.match(/\b(?:no|not|never|without|none|neither|nor|less|more|before|after|above|below|only)\b/g) || []).join(' ');
const swapped = (a, b) => {
  if (a.length !== b.length || a.length < 5 || !/^[a-z]+$/.test(a)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
};

function closeSpelling(typed, target) {
  if (negations(typed) !== negations(target)) return false;
  // Opposite scientific terms can be only one character apart.
  const prefix = /\b(?:hyper|hypo|intra|inter|endo|exo|aerobic|anaerobic|anti|non|un|decreas|increas)/g;
  if (String(typed.match(prefix)) !== String(target.match(prefix))) return false;
  const a = typed.replaceAll(' ', ''), b = target.replaceAll(' ', '');
  const limit = allowedTypos(b.length);
  if (!limit || Math.abs(a.length - b.length) > limit || /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(a + b)) return false;
  return swapped(a, b) || editDistance(a, b) <= limit;
}

// Normalize typography, not the value. Never convert to floating point:
// e.g. long integers, unit case, operators and the sign must survive.
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const notation = s => s.normalize('NFC').replace(/[０-９]/g, c => String(c.charCodeAt(0) - 65296))
  .replace(/[−－]/g, '-').replace(/＋/g, '+').replace(/．/g, '.').replace(/[／⁄]/g, '/')
  .replace(/([a-zA-Z0-9)])([⁻⁺]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, base, sign, digits) =>
    base + '^' + (sign === '⁻' ? '-' : sign ? '+' : '') + [...digits].map(d => superscripts.indexOf(d)).join(''))
  .replace(/％/g, '%').trim().replace(/^([+-]?)\.(?=\d)/, (_, sign) => sign + '0.');
const unitRatio = /^(?:km|m|cm|mg|g|kg|µg|μg|ug|ml|l|mmol|mol|kcal|mi|ft|rad|units?)\s*\/\s*(?:h|hr|s|sec|min|kg|g|ml|l|mol|day|m[²³]?)$/i;
const unitOnly = /^(?:Pa|Hz|mol|[munpµμkMG](?:W|V|Pa|A|Hz|J|L|g|mol|m|s|B|b))$/;
const symbolic = s => unitOnly.test(s) || /^[a-zA-Z]\s*\/\s*[a-zA-Z]$/.test(s) || /[\d%°=<>≥≤±×÷^²³+₀-₉≠≈∞√∑*]|-$|^[a-zA-Z]\s*-\s*[a-zA-Z]$/.test(s) || unitRatio.test(s);
// Keep ordinary numbered phrases case-insensitive without folding mW into MW.
const numericKey = s => (/^\p{L}{3,}[\p{L} ]*\s+[a-z]?\d+$/iu.test(s) ? s.toLowerCase() : s)
  .replace(/\s+/g, ' ').replace(/(?<!\d) | (?!\d)/g, '').replace(/^\+(?=\d)/, '')
  .replace(/(^|[^\d.])(\d+)\.(\d+)(?![\d.])/g, (_, pre, whole, decimals) => {
    const f = decimals.replace(/0+$/, '');
    return pre + whole + (f ? '.' + f : '');
  });

function variants(target) {
  const clean = notation(target);
  // Never treat a denominator or a unit as an alternate answer.
  if (!symbolic(clean) || !clean.includes(';')) return [clean];
  return [clean, ...clean.split(';').map(t => t.trim()).filter(Boolean)];
}

export function writtenVerdict(q, value) {
  const typed = notation(value);
  const entered = words(typed), compact = entered.replaceAll(' ', '');
  let near = null;
  for (const raw of targets(q)) {
    for (const target of variants(raw)) {
      if (symbolic(target) || symbolic(typed)) {
        if (numericKey(typed) === numericKey(target)) return { correct: true, exact: true, target };
        continue;
      }
      if (!entered) continue;
      for (const choice of textTargets(target)) {
        if (compact === choice.replaceAll(' ', '')) return { correct: true, exact: true, target };
        if (!near && closeSpelling(entered, choice)) near = { correct: true, exact: false, target };
      }
    }
  }
  if (near && Array.isArray(q.mixups) && q.mixups.some(s => typeof s === 'string' && textKey(s) === textKey(typed))) near = null;
  return near || { correct: false, exact: false, target: q.answer };
}

// A near miss that exactly names another answer (e.g. lactose vs lactase)
// should be reviewed as a mix-up. Never guess if several prompts match.
export function writtenMatches(questions) {
  const index = new Map();
  questions.forEach((q, i) => {
    if (!isWritten(q)) return;
    for (const target of targets(q)) {
      if (symbolic(notation(target))) continue;
      for (const a of textTargets(target)) {
        const key = a.replaceAll(' ', '');
        if (!index.has(key)) index.set(key, i);
        else if (index.get(key) !== i) index.set(key, -1);
      }
    }
  });
  return typed => symbolic(notation(typed)) ? undefined : index.get(textKey(typed));
}
