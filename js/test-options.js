// Practice test only. Build once per direction and reuse across setup changes.
// Alternatives come from real answers in the chosen deck, never generated text.
import { questionFor, isFrontOnly, isCloze, defaultQuestionType } from './game.js';
import { shownOption } from './format.js';
import { acceptedOf } from './accept.js';
import { dupKey } from './import.js';

const key = s => dupKey(s) || s.trim().toLowerCase();
const tokens = s => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !/^(the|and|for|which|what|how|who|where|why|are|does|this|that|with|from)$/.test(w)).slice(0, 30));
const overlap = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w) && ++n === 3) break;
  return n;
};
function shape(text) {
  const number = text.match(/^[+-]?[\d,.]+\s*([%°\p{L}²³/]{0,10})$/u);
  if (number) return 'number:' + number[1].toLowerCase();
  if (/^[A-Z]{2,8}$/.test(text)) return 'initials';
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'kana';
  if (/\p{Script=Han}/u.test(text)) return 'han';
  return text.length < 32 ? 'short' : 'phrase';
}

function bucket(map, k, value) {
  if (!map.has(k)) map.set(k, []);
  map.get(k).push(value);
}

function direction(cards, dir) {
  const rows = new Map(), prompts = new Map(), distinct = new Set();
  for (const c of cards) {
    const q = questionFor(c, dir);
    if (!q?.answer?.trim() || !(q.prompt?.trim() || q.image || q.occ || q.sounds?.length)) continue;
    const label = shownOption(q.answer, dir).trim();
    if (!label) continue;
    const answer = key(label);
    // Identical text can ask different things when an image or sound is present.
    const prompt = q.occ || q.image || q.sounds?.length ? c : key(q.prompt);
    if (!prompts.has(prompt)) prompts.set(prompt, answer);
    else if (prompts.get(prompt) !== answer) prompts.set(prompt, null);
    distinct.add(answer);
    rows.set(c, { c, q, label, answer, prompt });
  }
  return { rows, prompts, distinct, dir };
}

export function prepareTest(cards) {
  const first = defaultQuestionType(cards);
  const dirs = [first, first === 'front' ? 'back' : 'front'].map(d => direction(cards, d));
  const kinds = new Map(), counts = { mc: 0, tf: 0, typing: 0, cloze: 0 };
  for (const c of cards) {
    const available = [];
    const typed = questionFor(c, 'typing');
    if (typed?.answer?.trim()) {
      const side = dirs.find(d => d.rows.get(c)?.q.prompt === typed.prompt);
      if (side && side.prompts.get(side.rows.get(c).prompt) !== null) available.push(isCloze(c) ? 'cloze' : 'typing');
    }
    if (dirs.some(d => validDirection(d, c))) {
      available.push('mc');
      if (!isFrontOnly(c)) available.push('tf');
    }
    kinds.set(c, available);
    for (const k of available) counts[k]++;
  }
  return { cards, dirs, kinds, counts };
}

const validDirection = (d, c) => d.distinct.size >= 4 && d.rows.has(c) && d.prompts.get(d.rows.get(c).prompt) !== null;

// Delay indexing until a multiple choice or true/false question is actually requested.
function index(d) {
  const byDeck = new Map(), byShape = new Map(), byTag = new Map(), all = [], examples = new Map();
  for (const r of d.rows.values()) {
    r.shape = shape(r.label);
    r.tags = new Set(r.c.tags || []);
    bucket(byDeck, r.c.deckId, r);
    bucket(byShape, r.shape, r);
    for (const t of r.tags) bucket(byTag, t, r);
    all.push(r);
    if (!examples.has(r.answer)) examples.set(r.answer, r);
  }
  return { byDeck, byShape, byTag, all, examples };
}

// Bounded samples from multiple buckets keep rare units and subjects in contention
// even when a library contains thousands of unrelated cards.
function sample(list, n, rnd, out) {
  if (!list?.length) return;
  if (list.length <= n) { for (const r of list) out.add(r); return; }
  for (let i = 0; i < n; i++) out.add(list[Math.floor((i + rnd()) * list.length / n)]);
}

export function alternatives(ctx, card, count, rnd) {
  for (const d of ctx.dirs) {
    if (!validDirection(d, card)) continue;
    const { byDeck, byShape, byTag, all, examples } = d.index ||= index(d);
    const r = d.rows.get(card), pool = new Set();
    sample(byShape.get(r.shape), 60, rnd, pool);
    sample(byDeck.get(card.deckId), 48, rnd, pool);
    for (const t of [...r.tags].slice(0, 4)) sample(byTag.get(t), 24, rnd, pool);
    sample(all, 40, rnd, pool);
    const blocked = new Set([r.answer, key(r.q.prompt)]);
    if (r.q.answer === card.back) for (const alias of acceptedOf(card)) blocked.add(key(shownOption(alias, d.dir)));
    const best = new Map();
    const consider = o => {
      if (blocked.has(o.answer) || o.prompt === r.prompt || (card.noteId && o.c.noteId === card.noteId && !r.q.occ)) return;
      if (o.q.answer === o.c.back && acceptedOf(o.c).some(a => blocked.has(key(shownOption(a, d.dir))))) return;
      const ratio = Math.min(r.label.length, o.label.length) / Math.max(r.label.length, o.label.length);
      const score = (r.shape === o.shape ? (r.shape.startsWith('number:') ? 18 : 4) : 0)
        + (card.deckId === o.c.deckId ? 2 : 0) + 3 * overlap(r.tags, o.tags)
        + 3 * overlap(r.topic ||= tokens(r.q.prompt), o.topic ||= tokens(o.q.prompt))
        + 2 * overlap(r.words ||= tokens(r.label), o.words ||= tokens(o.label))
        + 3 * ratio + rnd() * 2;
      if (!best.has(o.answer) || score > best.get(o.answer).score) best.set(o.answer, { label: o.q.answer, id: o.c.id, score });
    };
    for (const o of pool) consider(o);
    if (best.size < count && pool.size < all.length) {
      // Try rare answers even in a mostly identical deck. Bound the fallback for
      // very large sibling groups where no legal option may exist.
      let tried = 0;
      for (const o of examples.values()) {
        if (!pool.has(o)) consider(o);
        if (best.size >= count || ++tried >= 256) break;
      }
    }
    if (best.size >= Math.min(2, count)) return { dir: d.dir, q: r.q, wrong: [...best.values()].sort((a, b) => b.score - a.score).slice(0, count) };
  }
  return null;
}
