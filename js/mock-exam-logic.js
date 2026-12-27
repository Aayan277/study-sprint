// The Practice test: a calm mock exam. This file holds the rules (pure functions, no page, no database), tested by tests/mock-exam-logic.test.js.
//   building a test   which cards, how many, which question types, in what order
//   grading           answers are only checked at the end, as in a real exam
//   results           score, score by tag and by subdeck, the list of questions, the cards to drill
//   saved state       the test in progress (so a reload can resume it), the last choices per deck and the results history
// Play is fun timed rounds; the test has no feedback until you submit. It reuses Play's question builder with its own answer index (test-options.js).

import { questionFor, shuffle } from './game.js';
import { prepareTest, alternatives, testTags } from './test-options.js';
export { prepareTest };
import { isWritten, writtenAlternatives, writtenMatches, writtenVerdict } from './mock-exam-written.js';
import { spreadSiblings } from './queue.js';
import { SEP, tagWords, normTag, pieces } from './tag-tree.js';

// ---------- the choices ----------
export const COUNTS = [5, 10, 20, 30, 50, 'all'];
export const MAX_QUESTIONS = 200;                   // "All" stops here: a bigger test is slow to draw and to save, and nobody sits it in one go
export const LIMITS = [0, 10, 20, 30, 45, 60];                     // minutes; 0 = no time limit
export const KINDS = { mc: 'Multiple choice', typing: 'Typed answer', cloze: 'Fill in the blank', tf: 'True or false', self: 'Self-marked' };
export const ORDERS = { random: 'Random', weak: 'Weakest first', adaptive: 'Adaptive' };
export const DEFAULT_CFG = { count: 20, kinds: ['typing', 'cloze'], limit: 0, order: 'random', counts: false, tags: [] };

// The question types a deck starts on. Written ones, plus Self-marked when some cards can't be typed or blanked (a long definition), so
// those cards are asked too instead of being left out. Multiple choice and true or false are never on unless they are picked.
//   kinds  card → the types it can be asked as (prepareTest)
export function defaultKinds(kinds) {
  for (const list of kinds.values()) if (list.includes('self') && !DEFAULT_CFG.kinds.some(k => list.includes(k))) return [...DEFAULT_CFG.kinds, 'self'];
  return [...DEFAULT_CFG.kinds];
}

// Choices from a saved setting or a backup, made safe. (A damaged value falls back to the default for that choice.)
export function cleanCfg(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const kinds = Array.isArray(c.kinds) ? Object.keys(KINDS).filter(k => c.kinds.includes(k)) : [];
  const limit = Number(c.limit);
  return {
    count: c.count === 'all' || (Number.isInteger(c.count) && c.count >= 1 && c.count <= 500) ? c.count : DEFAULT_CFG.count,
    kinds: kinds.length ? kinds : [...DEFAULT_CFG.kinds],
    ...(c.continuous === true && limit > 0 && limit <= 600 ? { continuous: true } : {}),
    limit: Number.isFinite(limit) && limit > 0 && limit <= 600 ? limit : 0,
    order: (c.order === 'weak' || c.order === 'adaptive') ? c.order : 'random',
    counts: c.counts === true,                       // "Count answers as reviews": off unless exactly true
    tags: Array.isArray(c.tags) ? c.tags.filter(t => typeof t === 'string' && normTag(t)).map(normTag).slice(0, 50) : []
  };
}

// Show root tags first. Setup can also request all nested folders for search.
export function tagChoices(cards, max = 24, groups = testTags(cards), nested = false) {
  const choices = [];
  for (const [tag, list] of groups) {
    if (nested || !tag.includes(SEP)) choices.push({ tag, label: tag.replaceAll(SEP, ' › '), n: list.length });
  }
  return choices.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, max);
}

export function narrowByTags(cards, tags, groups) {
  if (!tags?.length) return cards;
  groups ||= testTags(cards);
  if (tags.length === 1) return groups.get(normTag(tags[0])) || [];
  const keep = new Set();
  for (const t of tags) for (const c of groups.get(normTag(t)) || []) keep.add(c);
  return cards.filter(c => keep.has(c));
}

// ---------- weakest first ----------
// How weak a card is: its chance of being remembered now (lower is weaker; recallOf(card) gives it, or null for a card that was never
// studied), then more lapses, then at random. A card never studied has no memory to test, so it goes after the ones you have studied.
export function weakOrder(cards, recallOf, lapsesOf = () => 0, rnd = Math.random, recent = new Map()) {
  const key = cards.map(c => { const r = recallOf(c); return { c, r: Number.isFinite(r) ? r : null, lapses: lapsesOf(c) || 0, tie: rnd() }; });
  key.sort((a, b) => (recent.get(b.c.id) || 0) - (recent.get(a.c.id) || 0) || (a.r === null) - (b.r === null) || (a.r ?? 0) - (b.r ?? 0) || b.lapses - a.lapses || a.tie - b.tie);
  return key.map(k => k.c);
}

// In each five, focus three on risk, one on the same topic and one on
// coverage. Pick before the test so the learner gets no grading clues.
function adaptiveOrder(cards, recallOf, lapsesOf, rnd, recent = new Map(), justAnswered = new Set(), groups) {
  const risk = [], fresh = [], justCorrect = [];
  for (const c of cards) {
    const miss = recent.get(c.id) || 0;
    if (!miss && justAnswered.has(c.id)) { justCorrect.push(c); continue; }
    const recall = recallOf(c);
    if (!miss && !Number.isFinite(recall)) { fresh.push(c); continue; }
    const lapses = Math.min(5, Math.max(0, lapsesOf(c) || 0));
    const forgetting = Number.isFinite(recall) ? 1 - recall : 0.5;
    risk.push({ c, miss, weight: forgetting + 0.04 * lapses, tie: rnd() });
  }
  shuffle(justCorrect, rnd);
  if (!risk.length) return shuffle(fresh, rnd).concat(justCorrect);
  risk.sort((a, b) => b.miss - a.miss || b.weight - a.weight || a.tie - b.tie);
  const focus = risk.map(r => r.c);
  const coverage = shuffle(fresh, rnd).concat(shuffle(focus.slice(), rnd), justCorrect);
  // Reuse the tag index. Never pull a suspended or excluded card back in.
  const eligible = new Set(cards);
  const related = new Map();
  const topic = tag => {
    if (!related.has(tag)) {
      const peers = (groups.get(tag) || []).filter(c => eligible.has(c));
      related.set(tag, shuffle(peers, rnd));
    }
    return related.get(tag);
  };
  const used = new Set(), ordered = [];
  const take = list => {
    while (list?.length) {
      const c = list.pop();
      if (used.has(c)) continue;
      used.add(c);
      ordered.push(c);
      return true;
    }
    return false;
  };
  focus.reverse();
  coverage.reverse();
  while (ordered.length < Math.min(cards.length, MAX_QUESTIONS)) {
    const start = ordered.length;
    for (let i = 0; i < 3; i++) if (!take(focus)) break;
    if (ordered.length === start) break;
    for (const tag of tagsOf(ordered[start])) if (take(topic(tag))) break;
    take(coverage);
  }
  while (take(coverage)) { /* fill from the remaining pool */ }
  return ordered;
}

// Of cards in order, one per note first (a cloze note's other blanks, or a reverse card, give the answer away), then the rest.
const onePerNote = cards => {
  const seen = new Set(), first = [], rest = [];
  for (const c of cards) { if (c.noteId && seen.has(c.noteId)) rest.push(c); else { if (c.noteId) seen.add(c.noteId); first.push(c); } }
  return [...first, ...rest];
};

// ---------- building a test ----------
// What a question carries is plain data, so a test in progress can be saved and a result can be shown later without the cards:
//   { cardId, deckId, tags, kind: 'mc'|'typing'|'cloze'|'tf', qtype ('front'|'back' for multiple choice and true/false, 'typing'),
//     prompt, answer, image?, sounds?, occ?, options? and optIds? (mc: the card each option is the answer of), shown? and truth? (tf),
//     accept? (typed: extra accepted answers) }
const carry = q => ({ prompt: q.prompt, answer: q.answer, ...(q.image ? { image: q.image } : {}), ...(q.sounds ? { sounds: q.sounds } : {}), ...(q.occ ? { occ: true } : {}) });
const tagsOf = card => [...new Set(tagWords(card.tags).map(normTag))].filter(t => t && t !== 'leech');
const hasText = q => !!q && !!String(q.answer ?? '').trim();

// One question for the card, or null when it can't be made (not enough different wrong options).
function makeQuestion(card, kind, ctx, rnd) {
  const base = { cardId: card.id, deckId: card.deckId, tags: tagsOf(card), kind };
  if (kind === 'self') {
    const q = questionFor(card, 'front');
    return hasText(q) ? { ...base, qtype: 'front', ...carry(q) } : null;
  }
  if (kind === 'cloze' || kind === 'typing') {
    const q = questionFor(card, 'typing');
    if (!hasText(q)) return null;
    const accept = writtenAlternatives(card, q.answer);
    return { ...base, qtype: 'typing', ...carry(q), ...(accept.length ? { accept } : {}) };
  }
  const choices = alternatives(ctx, card, kind === 'tf' ? 1 : 3, rnd);
  if (!choices) return null;
  const { dir, q, wrong } = choices;
  if (kind === 'tf') {
    if (!wrong.length) return null;
    const truth = rnd() < 0.5;
    return { ...base, qtype: dir, ...carry(q), shown: truth ? q.answer : wrong[0].label, truth };
  }
  if (wrong.length < 2) return null;                        // a multiple choice question needs at least three options
  // Each option remembers which card it is the answer of, so a wrong pick can be recorded as a mix-up (log.mixedWith).
  const items = shuffle([{ label: q.answer, id: card.id }, ...wrong], rnd);
  return { ...base, qtype: dir, ...carry(q), options: items.map(o => o.label), optIds: items.map(o => o.id) };
}

// Which cards the choices could ask, and how (before the count and the order): the setup sheet shows how many.
//   Multiple choice and true or false need at least four different answers in the deck (Play's rule); typed and blank questions don't.
export function askable(cards, cfg, prepared) {
  cfg = cleanCfg(cfg);
  const ctx = prepared?.cards === cards ? prepared : prepareTest(cards);
  const kinds = cfg.kinds.filter(k => ctx.counts[k]);
  const kindsOf = c => kinds.filter(k => ctx.kinds.get(c).includes(k));
  const narrowed = narrowByTags(cards, cfg.tags, ctx.groups);
  return { cfg, ctx, kinds, kindsOf, narrowed, able: narrowed.filter(c => ctx.kinds.get(c).some(k => kinds.includes(k))) };
}

// Build a test.
//   cards     the cards of the deck and its subdecks that can be asked (plain-text copies, as Play uses; no suspended or buried ones)
//   cfg       the choices (cleanCfg): count, kinds, order, tags
//   recallOf, lapsesOf  for "Weakest first" (see weakOrder)
// Returns { questions, available }: `available` = how many cards the choices could ask (before the count), for the setup sheet.
export function buildTest(cards, cfgIn, { recallOf = () => null, lapsesOf = () => 0, rnd = Math.random, prepared, recent, justAnswered } = {}) {
  const { cfg, ctx, kinds, kindsOf, able } = askable(cards, cfgIn, prepared);
  const all = cfg.count === 'all';
  const want = Math.min(all ? MAX_QUESTIONS : cfg.count, able.length);
  // Which cards, and in what order.
  let ordered;
  if (cfg.order === 'weak') ordered = weakOrder(able, recallOf, lapsesOf, rnd, recent);
  else if (cfg.order === 'adaptive') ordered = adaptiveOrder(able, recallOf, lapsesOf, rnd, recent, justAnswered, ctx.groups);
  else ordered = shuffle(able.slice(), rnd);
  if (!all || able.length > MAX_QUESTIONS) ordered = onePerNote(ordered);
  // Space siblings in the chosen test, not the entire library (splice is quadratic).
  if (cfg.order !== 'weak') ordered = spreadSiblings(ordered.slice(0, want), c => c.noteId).concat(ordered.slice(want));
  // Make the questions, spreading the kinds evenly. A card that can't make a question is skipped and the next one takes its place.
  const used = Object.fromEntries(kinds.map(k => [k, 0]));
  const questions = [];
  for (const card of ordered) {
    if (questions.length >= want) break;
    const options = kindsOf(card);
    // A cloze card is asked as a blank when that is wanted, and a card that can be typed is only self-marked if typing isn't wanted;
    // otherwise the kind used least so far (a tie at random).
    const written = options.includes('typing') || options.includes('cloze');
    shuffle(options, rnd).sort((a, b) => (b === 'cloze') - (a === 'cloze') || (written && (a === 'self') - (b === 'self')) || used[a] - used[b]);
    let q = null;
    for (const k of options) { q = makeQuestion(card, k, ctx, rnd); if (q) { used[k]++; break; } }
    if (q) {
      if (recent?.has(q.cardId)) q.previousMiss = recent.get(q.cardId);
      questions.push(q);
    }
  }
  return { questions, available: able.length };
}

// ---------- grading ----------
// answers[i]: a multiple choice question: the number of the option picked; true or false: true / false; typed: the text. null = not answered.
export function isAnswered(q, a) {
  if (q.kind === 'mc') return Number.isInteger(a) && a >= 0 && a < (q.options?.length || 0);
  if (q.kind === 'tf') return a === true || a === false;
  return typeof a === 'string' && a.trim() !== '';
}
// Is the answer right? A question left blank is wrong. Score the whole run to check for competing answers as well.
export function gradeAnswer(q, a) {
  if (!isAnswered(q, a)) return false;
  if (q.kind === 'self') return false; // Only a submitted mark can award credit.
  if (q.kind === 'mc') return q.options[a] === q.answer;
  if (q.kind === 'tf') return a === q.truth;
  return writtenVerdict(q, a).correct;
}
// What the person answered, as text for the results list ('' when left blank).
export function givenText(q, a) {
  if (!isAnswered(q, a)) return '';
  if (q.kind === 'mc') return q.options[a];
  if (q.kind === 'tf') return a ? 'True' : 'False';
  return a.trim();
}
// The correct answer, as text. A true or false question says what was shown too.
export const correctText = q => (q.kind === 'tf' ? (q.truth ? 'True' : 'False') : q.answer);

// The score. per[i] = { ok, answered, given, … }.
//   byHand  only the student can say if it is right: a self-marked answer, or a typed one the app does not recognise ("fear and
//           emotions" for "emotional memory, fear"). marks[i] (0, ½ or 1) decides; without a mark it counts as wrong.
//           Not an answer the app knows is wrong, because it is exactly another card's answer.
//   marked  it has that mark
export function scoreRun(questions, answers, marks = []) {
  let lookup;
  const per = questions.map((q, i) => {
    const a = answers[i], answered = isAnswered(q, a), given = givenText(q, a);
    const byHand = () => ({ answered, given, byHand: true, marked: marks[i] != null, ok: marks[i] === 1, partial: marks[i] === 0.5 });
    if (answered && q.kind === 'self') return byHand();
    if (!answered || !isWritten(q)) return { ok: gradeAnswer(q, a), answered, given };
    const result = writtenVerdict(q, a);
    if (result.exact) return { ok: true, answered, given };
    lookup ||= writtenMatches(questions);
    const other = lookup(given);
    const conflict = other !== undefined && other !== i;
    // (A mark already given stands, also when Accept has since made the same words another card's answer.)
    if (!result.correct && !result.mixup && (!conflict || marks[i] != null)) return byHand();
    const typo = result.correct && !conflict;
    return { ok: typo, answered, given, typo, target: result.target,
      ...(conflict && result.correct ? { mixup: true } : {}),
      ...(conflict && other >= 0 ? { other } : {}) };
  });
  const total = questions.length, full = per.filter(p => p.ok).length, correct = full + per.filter(p => p.partial).length / 2, answered = per.filter(p => p.answered).length;
  return { total, correct, wrong: total - full, answered, unanswered: total - answered, pct: total ? Math.round(100 * correct / total) : 0, per };
}

// The questions the student has to mark, in test order.
export const toMark = (questions, answers) => scoreRun(questions, answers).per.flatMap((r, i) => (r.byHand ? [i] : []));

// Score by group: keysOf(q) gives the groups a question counts in. Weakest first (lowest percentage, then the most questions).
function groupScores(questions, per, keysOf) {
  const map = new Map();
  questions.forEach((q, i) => {
    for (const key of new Set(keysOf(q))) {
      const g = map.get(key) || map.set(key, { key, total: 0, correct: 0 }).get(key);
      g.total++; if (per[i].ok) g.correct++; else if (per[i].partial) g.correct += 0.5;
    }
  });
  return [...map.values()].map(g => ({ ...g, pct: Math.round(100 * g.correct / g.total) }))
    .sort((a, b) => a.pct - b.pct || b.total - a.total || a.key.localeCompare(b.key));
}
export const UNTAGGED = '(no tag)';
export const byTag = (questions, per) => groupScores(questions, per, q => (q.tags.length ? q.tags : [UNTAGGED]));
// By deck (subdeck): only worth showing when the questions come from more than one.
export const byDeck = (questions, per) => groupScores(questions, per, q => [q.deckId]);
// A tag for people: the last two parts of a folder tag ("step1::biochem::enzymes" is "biochem › enzymes").
export const tagLabel = tag => (tag === UNTAGGED ? tag : pieces(tag).slice(-2).join(' › '));

// The same filter supplies both the visible answer rows and a focused retry.
// Match the exact groups used for the score bars (including untagged questions).
export function reviewIndices(qs, per, flags, group, which = 'all') {
  const indices = [];
  qs.forEach((q, i) => {
    if (group?.type === 'deck' && group.key !== q.deckId) return;
    if (group?.type === 'tag' && !(q.tags.length ? q.tags : [UNTAGGED]).includes(group.key)) return;
    if (which === 'repeat' && (per[i].ok || !q.previousMiss)) return;
    if (which === 'wrong' && per[i].ok) return;
    if (which === 'blank' && per[i].answered) return;
    if (which === 'flagged' && !flags[i]) return;
    indices.push(i);
  });
  return indices;
}

// A focused retry shuffles the choices, keeping log attribution attached to
// the right card. Full retakes and reloads continue to reproduce the test.
export function retryQuestions(questions, indices, rnd = Math.random, per = [], shuffleOptions = true) {
  return indices.map(i => {
    const q = { ...questions[i] };
    if (per[i]?.ok) delete q.previousMiss;
    else if (per[i]) q.previousMiss = missWeight(q, per[i]);
    // Keep a known mix-up wrong even if the competing prompt is left out
    // of this retry. This belongs to the test only, never the deck.
    if (isWritten(q) && (per[i]?.mixup || per[i]?.other !== undefined)) {
      const prior = Array.isArray(q.mixups) ? q.mixups : [];
      return { ...q, mixups: [...new Set([...prior, per[i].given])] };
    }
    if (q.kind !== 'mc' || !shuffleOptions) return q;
    const order = shuffle(q.options.map((_, j) => j), rnd);
    return { ...q, options: order.map(j => q.options[j]),
      ...(q.optIds ? { optIds: order.map(j => q.optIds[j]) } : {}) };
  });
}

// Use the previous local test only. Carry repeated misses through retries
// without adding answer histories to settings, backups or the scheduler.
const missWeight = (q, res) => Math.min(10, (q.previousMiss || 0) + (res.other !== undefined || res.mixup ? 2 : 1));
export function recentMisses(saved, deckId, score) {
  const recent = new Map();
  if (!saved?.state.done || saved.run.deckId !== deckId) return recent;
  const { run, state } = saved;
  const { per } = score || scoreRun(run.questions, state.answers, state.marks);
  run.questions.forEach((q, i) => {
    if (!per[i].ok) recent.set(q.cardId, missWeight(q, per[i]));
  });
  return recent;
}

// The cards that were missed (wrong or left blank), in test order, for "Drill missed".
export const missedIds = (questions, per) => [...new Set(questions.filter((q, i) => !per[i].ok).map(q => q.cardId))];

// How a question shows in the navigator: 'answered' | 'unanswered', and whether it is flagged.
export const navState = (q, a, flagged) => ({ answered: isAnswered(q, a), flagged: !!flagged });

// "12:03" or "1:02:03".
export function clock(ms) {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

// ---------- the test in progress ----------
// Saved in two parts so a reload can resume it: the run (the questions and choices, written once) and the state (answers, flags, the
// place, the time used: small, written at every change). Only time spent on the test counts toward the time limit.
export const RUN_VERSION = 1;
export const RUN_MAX_AGE = 2 * 86400000;             // an unfinished test older than two days is dropped

export function newRun(cfg, questions, deckId, now = Date.now(), id = `t${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`) {
  return { v: RUN_VERSION, id, deckId, cfg: cleanCfg(cfg), questions, created: now };
}
export const newState = (run, now = Date.now()) => ({
  v: RUN_VERSION, id: run.id, i: 0, answers: run.questions.map(() => null), flags: run.questions.map(() => false), spent: run.questions.map(() => 0), elapsed: 0, saved: now
});

const okQuestion = q => q && typeof q === 'object' && typeof q.cardId === 'string' && ['mc', 'typing', 'cloze', 'tf', 'self'].includes(q.kind)
  && typeof q.prompt === 'string' && typeof q.answer === 'string' && Array.isArray(q.tags)
  && (q.kind !== 'mc' || (Array.isArray(q.options) && q.options.length >= 2 && q.options.every(o => typeof o === 'string')))
  && (q.kind !== 'tf' || (typeof q.shown === 'string' && typeof q.truth === 'boolean'));
// A saved run and state back, or null when they are missing, damaged, don't belong together or are too old
// (a submitted test waits for its marks however long it takes, and the two days start again after the last one).
export function parseRun(rawRun, rawState, now = Date.now()) {
  try {
    const run = typeof rawRun === 'string' ? JSON.parse(rawRun) : rawRun, st = typeof rawState === 'string' ? JSON.parse(rawState) : rawState;
    if (!run || !st || run.v !== RUN_VERSION || st.v !== RUN_VERSION || run.id !== st.id) return null;
    if (!Array.isArray(run.questions) || !run.questions.length || !run.questions.every(okQuestion)) return null;
    if (!(st.marking || now - (Number.isFinite(st.markedAt) ? st.markedAt : run.created) < RUN_MAX_AGE) || typeof run.deckId !== 'string') return null;
    const n = run.questions.length;
    if ((st.marking || st.marks !== undefined) && (!Array.isArray(st.marks) || st.marks.length !== n || !st.marks.every(m => [null, 0, 0.5, 1].includes(m)))) return null;
    const arr = (a, ok) => Array.isArray(a) && a.length === n && a.every(ok);
    if (!arr(st.answers, (a, i) => a === null || isAnswered(run.questions[i], a)) || !arr(st.flags, f => typeof f === 'boolean') || !arr(st.spent, s => Number.isFinite(s) && s >= 0)) return null;
    return { run: { ...run, cfg: cleanCfg(run.cfg) }, state: { ...st, i: Number.isInteger(st.i) && st.i >= 0 && st.i < n ? st.i : 0, elapsed: Number.isFinite(st.elapsed) && st.elapsed >= 0 ? st.elapsed : 0 } };
  } catch { return null; }
}
// Time left, in ms (Infinity with no time limit).
// A continuous exam clock survives leaving the page. A clock adjustment
// must never give back time already used in this session.
export const elapsedFor = (run, active, now = Date.now()) =>
  run.cfg.continuous ? Math.max(active, now - run.created) : active;
export const timeLeft = (run, state) => (run.cfg.limit > 0 ? Math.max(0, run.cfg.limit * 60000 - state.elapsed) : Infinity);
// The same questions again, nothing answered.
export const retakeRun = (run, now = Date.now()) => newRun(run.cfg, run.questions, run.deckId, now);

// ---------- what is remembered ----------
// Last choices per deck: { [deckId]: cfg }.
export function cleanPrefs(raw) {
  const out = {};
  if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (typeof k === 'string' && v && typeof v === 'object') out[k] = cleanCfg(v);
  return out;
}
export const HISTORY_MAX = 10;
// Results history per deck, newest last: { [deckId]: [{ at, pct, correct, total, secs }] }.
export function cleanHistory(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const rows = list.filter(r => r && Number.isFinite(r.at) && Number.isFinite(r.pct) && Number.isFinite(r.correct) && Number.isFinite(r.total) && r.total > 0)
      .map(r => ({ at: r.at, pct: Math.min(100, Math.max(0, Math.round(r.pct))), correct: r.correct, total: r.total, secs: Number.isFinite(r.secs) ? Math.max(0, Math.round(r.secs)) : 0, ...(typeof r.run === 'string' ? { run: r.run } : {}) }));
    if (rows.length) out[k] = rows.slice(-HISTORY_MAX);
  }
  return out;
}
export function addResult(history, deckId, result) {
  const h = cleanHistory(history);
  // This test is already in: a reload between saving and noting it, or a corrected answer changed its score.
  if (result.run && (h[deckId] || []).some(r => r.run === result.run)) { h[deckId] = h[deckId].map(r => (r.run === result.run ? { ...result, at: r.at } : r)); return h; }
  h[deckId] = [...(h[deckId] || []), result].slice(-HISTORY_MAX);
  return h;
}
// The last few results of a deck, newest first.
export const recentResults = (history, deckId, n = 5) => (cleanHistory(history)[deckId] || []).slice(-n).reverse();
