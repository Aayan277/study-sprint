// Practice Test grades after submission. Keep its stricter treatment of
// quantities and competing answers local to the test, away from Play/Review.
import { acceptedAnswers, checkAnswer, normalizeAnswer } from './match.js';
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
const textKey = s => normalizeAnswer(s).replaceAll(' ', '');

// Normalize typography, not the value. Never convert to floating point:
// e.g. long integers, unit case, operators and the sign must survive.
const notation = s => s.normalize('NFC').replace(/[０-９]/g, c => String(c.charCodeAt(0) - 65296))
  .replace(/[−－]/g, '-').replace(/＋/g, '+').replace(/．/g, '.').replace(/[／⁄]/g, '/')
  .replace(/％/g, '%').trim();
const unitRatio = /^(?:km|m|cm|mg|g|kg|µg|μg|ug|ml|l|mmol|mol|kcal|mi|ft|rad|units?)\s*\/\s*(?:h|hr|s|sec|min|kg|g|ml|l|mol|day|m[²³]?)$/i;
const symbolic = s => /[\d%°=<>≥≤±×÷^²³+₀-₉]|-$|^[a-zA-Z]\s*-\s*[a-zA-Z]$/.test(s) || unitRatio.test(s);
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
  let near = null;
  for (const raw of targets(q)) {
    for (const target of variants(raw)) {
      if (symbolic(target) || symbolic(typed)) {
        if (numericKey(typed) === numericKey(target)) return { correct: true, exact: true, target };
        continue;
      }
      // One kana can change the word, including a voicing mark.
      const forgiving = !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(target);
      const result = checkAnswer(typed, target, { forgiving });
      if (result.exact) return { ...result, target };
      if (result.correct) near ??= { ...result, target };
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
      for (const a of acceptedAnswers(target)) {
        const key = a.replaceAll(' ', '');
        if (!index.has(key)) index.set(key, i);
        else if (index.get(key) !== i) index.set(key, -1);
      }
    }
  });
  return typed => symbolic(notation(typed)) ? undefined : index.get(textKey(typed));
}
