// Practice test only. Build once per direction and reuse across setup changes.
// Alternatives come from real answers in the chosen deck, never generated text.
import { questionFor, isFrontOnly, isCloze, defaultQuestionType } from './game.js';
import { shownOption } from './format.js';
import { acceptedOf } from './accept.js';
import { normTag, tagWords, SEP } from './tag-tree.js';
import { dupKey } from './import.js';

// Plain duplicate matching discards signs and decimal points. Preserve them
// for quantities, and treat 2.50 kg and 2.5kg as the same displayed answer.
const quantity = /^([+−-]?)(\d+)(?:\.(\d+))?\s*([%°\p{L}²³/]{0,10})$/u;
function key(s) {
  const n = quantity.exec(s.trim());
  if (!n) return dupKey(s) || s.trim().toLowerCase();
  const whole = n[2].replace(/^0+(?=\d)/, '');
  const fraction = (n[3] || '').replace(/0+$/, '');
  const sign = (whole !== '0' || fraction) && /[-−]/.test(n[1]) ? '-' : '';
  return 'quantity:' + sign + whole + '.' + fraction + ':' + n[4];
}
const tokens = s => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !/^(the|and|for|which|what|how|who|where|why|are|does|this|that|with|from)$/.test(w)).slice(0, 30));
const overlap = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w) && ++n === 3) break;
  return n;
};
function shape(text) {
  const number = quantity.exec(text);
  if (number) return 'number:' + number[4];
  if (/^[A-Z]{2,8}$/.test(text)) return 'initials';
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'kana';
  if (/\p{Script=Han}/u.test(text)) return 'han';
  if (/\p{Script=Arabic}/u.test(text)) return 'arabic';
  if (/\p{Script=Cyrillic}/u.test(text)) return 'cyrillic';
  if (/\p{Script=Hangul}/u.test(text)) return 'hangul';
  return text.length < 32 ? 'short' : 'phrase';
}

function bucket(map, k, value) {
  if (!map.has(k)) map.set(k, []);
  map.get(k).push(value);
}

function* direction(cards, dir) {
  const rows = new Map(), prompts = new Map(), examples = new Map();
  function register(prompt, answer) {
    if (!prompts.has(prompt)) prompts.set(prompt, answer);
    else if (prompts.get(prompt) !== answer) prompts.set(prompt, null);
  }
  let seen = 0;
  for (const c of cards) {
    if (++seen % 128 === 0) yield;
    const q = questionFor(c, dir);
    if (!q?.answer?.trim() || !(q.prompt?.trim() || q.image || q.occ || q.sounds?.length)) continue;
    const label = shownOption(q.answer, dir).trim();
    if (!label) continue;
    const answer = key(label);
    // Identical text can ask different things when an image or sound is present.
    const prompt = q.occ || q.image || q.sounds?.length ? c : key(q.prompt);
    register(prompt, answer);
    // In reverse, an accepted alternative translation can be another card's prompt.
    const aliases = acceptedOf(c);
    if (typeof prompt === 'string' && q.prompt === c.back) {
      for (const alias of aliases) register(key(alias), answer);
    }
    const row = { c, q, label, answer, prompt,
      aliases: q.answer === c.back ? aliases.map(a => key(shownOption(a, dir))) : [] };
    rows.set(c, row);
    if (!examples.has(answer)) examples.set(answer, row);
  }
  // Sample across the whole deck, including notes at the end of sorted imports.
  const spread = list => list.length <= 256 ? list :
    Array.from({ length: 256 }, (_, i) => list[Math.round(i * (list.length - 1) / 255)]);
  return { rows, prompts, distinct: examples.size, candidates: spread([...examples.values()]),
    repeats: rows.size > examples.size ? spread([...rows.values()]) : [], dir };
}

function allowed(r, o) {
  if (o.prompt === r.prompt || (r.c.noteId && o.c.noteId === r.c.noteId && !r.q.occ)) return false;
  if (o.answer === r.answer || o.answer === r.promptText || r.aliases.includes(o.answer)) return false;
  return !o.aliases.some(a => a === r.answer || a === r.promptText || r.aliases.includes(a));
}

// Keep a couple of legal alternatives for each usable direction. Setup and the
// random sampler can then agree even when most answers are duplicates or siblings.
function checkOptions(d, c) {
  const r = d.rows.get(c);
  if (!r || d.distinct < 4 || d.prompts.get(r.prompt) === null) return 0;
  r.promptText = typeof r.prompt === 'string' ? r.prompt : key(r.q.prompt);
  const found = r.fallback = [];
  for (const o of d.candidates) {
    if (allowed(r, o)) found.push(o);
    if (found.length === 2) return 2;
  }
  // Another occurrence of the same answer may be independent of this note.
  for (const o of d.repeats) {
    if (allowed(r, o) && found[0]?.answer !== o.answer) found.push(o);
    if (found.length === 2) break;
  }
  return found.length;
}

// Keep deck order and count each card once per folder. A card can belong to
// several children of the same folder, including on imported Anki decks.
export function* groupTags(cards) {
  const groups = new Map();
  let seen = 0;
  for (const card of cards) {
    if (++seen % 128 === 0) yield;
    for (const word of tagWords(card.tags)) {
      const path = normTag(word);
      for (let end = path.indexOf(SEP); ; end = path.indexOf(SEP, end + SEP.length)) {
        const tag = end < 0 ? path : path.slice(0, end);
        const list = groups.get(tag);
        if (!list) groups.set(tag, [card]);
        else if (list.at(-1) !== card) list.push(card);
        if (end < 0) break;
      }
    }
  }
  return groups;
}

// Shared by the immediate builder and the setup sheet. The latter can yield
// to touch, paint or cancellation between batches without changing eligibility.
function finish(steps) {
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}
export const testTags = cards => finish(groupTags(cards));
export const prepareTest = cards => finish(prepareSteps(cards));

export function* prepareSteps(cards, groups = null) {
  const first = defaultQuestionType(cards);
  const dirs = [];
  for (const dir of [first, first === 'front' ? 'back' : 'front']) dirs.push(yield* direction(cards, dir));
  const kinds = new Map(), counts = { mc: 0, tf: 0, typing: 0, cloze: 0, self: 0 };
  const front = dirs.find(d => d.dir === 'front');
  let seen = 0;
  for (const c of cards) {
    if (++seen % 128 === 0) yield;
    const available = [];
    const row = front.rows.get(c);
    if (row && !row.q.occ && front.prompts.get(row.prompt) !== null) available.push('self');
    const typed = questionFor(c, 'typing');
    if (typed?.answer?.trim()) {
      const side = dirs.find(d => d.rows.get(c)?.q.prompt === typed.prompt);
      if (side && side.prompts.get(side.rows.get(c).prompt) !== null) available.push(isCloze(c) ? 'cloze' : 'typing');
    }
    let choices = 0;
    for (const d of dirs) {
      choices = Math.max(choices, checkOptions(d, c));
      if (choices === 2) break;
    }
    if (choices === 2) available.push('mc');
    if (choices && !isFrontOnly(c)) available.push('tf');
    kinds.set(c, available);
    for (const k of available) counts[k]++;
  }
  return { cards, dirs, kinds, counts, groups: groups ?? (yield* groupTags(cards)) };
}

// A byte per card is enough for the setup sheet. The large direction
// indexes stay off the main thread for written tests.
const formats = ['self', 'typing', 'cloze', 'mc', 'tf'];
export function packKinds({ cards, kinds }) {
  return Uint8Array.from(cards, card => kinds.get(card).reduce((n, k) => n | (1 << formats.indexOf(k)), 0));
}

export function unpackKinds(cards, bytes, groups) {
  const sets = Array.from({ length: 32 }, (_, mask) => formats.filter((_, i) => mask & (1 << i)));
  const kinds = new Map(), counts = Object.fromEntries(formats.map(k => [k, 0]));
  for (let i = 0; i < cards.length; i++) {
    const list = sets[bytes[i]];
    kinds.set(cards[i], list);
    for (const k of list) counts[k]++;
  }
  return { cards, kinds, counts, groups };
}

// Delay indexing until a multiple choice or true/false question is actually requested.
function index(d) {
  const byDeck = new Map(), byShape = new Map(), byTag = new Map(), byTopic = new Map(), all = [];
  for (const r of d.rows.values()) {
    r.shape = shape(r.label);
    // In an untagged deck a rare shared term can identify a small subject
    // that would almost never occur in a random sample of the whole deck.
    r.topic = tokens(r.q.prompt);
    let added = 0;
    for (const word of r.topic) {
      if (!/\p{L}/u.test(word)) continue;
      bucket(byTopic, word, r);
      if (++added === 8) break;
    }
    r.tags = new Set();
    for (const t of tagWords(r.c.tags).map(normTag)) {
      if (!t || t === 'leech') continue;
      r.tags.add(t);
      const first = t.indexOf(SEP);
      if (first >= 0) r.tags.add(t.slice(0, first));
    }
    bucket(byDeck, r.c.deckId, r);
    bucket(byShape, r.shape, r);
    for (const t of r.tags) bucket(byTag, t, r);
    all.push(r);
  }
  return { byDeck, byShape, byTag, byTopic, all };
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
    const r = d.rows.get(card);
    if (!(r?.fallback?.length >= Math.min(2, count))) continue;
    const { byDeck, byShape, byTag, byTopic, all } = d.index ||= index(d);
    const pool = new Set();
    sample(byShape.get(r.shape), 60, rnd, pool);
    sample(byDeck.get(card.deckId), 48, rnd, pool);
    for (const t of [...r.tags].slice(0, 4)) sample(byTag.get(t), 24, rnd, pool);
    const topics = [...r.topic].map(w => byTopic.get(w)).filter(list => list?.length > 1 && list.length < all.length / 2);
    for (const list of topics.sort((a, b) => a.length - b.length).slice(0, 3)) sample(list, 16, rnd, pool);
    sample(all, 40, rnd, pool);
    const best = new Map();
    const consider = o => {
      if (!allowed(r, o)) return;
      const ratio = Math.min(r.label.length, o.label.length) / Math.max(r.label.length, o.label.length);
      const sameShape = r.shape === o.shape;
      const quantityPair = r.shape.startsWith('number:') || o.shape.startsWith('number:');
      const scriptPair = ['kana', 'han', 'hangul', 'arabic', 'cyrillic'].includes(r.shape);
      const score = (quantityPair ? (sameShape ? 22 : -6) : sameShape ? (scriptPair ? 12 : 4) : 0)
        + (card.deckId === o.c.deckId ? 2 : 0) + 3 * overlap(r.tags, o.tags)
        + 4 * overlap(r.topic, o.topic)
        + 2 * overlap(r.words ||= tokens(r.label), o.words ||= tokens(o.label))
        + 3 * ratio + rnd() * 2;
      if (!best.has(o.answer) || score > best.get(o.answer).score) best.set(o.answer, { label: o.q.answer, id: o.c.id, score });
    };
    for (const o of pool) consider(o);
    if (best.size < count) for (const o of r.fallback) if (!pool.has(o)) consider(o);
    if (best.size >= Math.min(2, count)) return { dir: d.dir, q: r.q, wrong: [...best.values()].sort((a, b) => b.score - a.score).slice(0, count) };
  }
  return null;
}
