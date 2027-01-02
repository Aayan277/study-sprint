// Your study progress in an exported Anki deck: each card's schedule and its review history, written the way Anki stores them.
// Used by export.js when "Include my progress" is on. Pure functions (no page, no database), tested by tests/export-progress.test.js.
//
// The one thing that must be right is the due day. Anki saves a review card's due date as a day number, counted from the day its
// collection was made (col.crt), and a new day starts at 4am there, the same as here (days.js). So the file gets a starting day
// that is earlier than every due date in it, and each due date is counted in study days from there.

import { dayStart, ROLLOVER_HOUR } from './days.js';
import { rowKind } from './fsrs-data.js';
import { DEFAULT_W20 } from './exam.js';

const DAY = 86400000;
const LEARNING = 1, REVIEW = 2, RELEARNING = 3;      // a saved schedule's state (0 = new)
const MAX_DAYS = 36500;                              // the longest gap Anki allows (100 years)
const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
const num = v => typeof v === 'number' && Number.isFinite(v);

const isTime = t => num(t) && t > 0 && t < 8.64e15;      // (8.64e15 is the last moment a Date can hold)

// Is this saved schedule one that can be written? (A new card has none; a damaged one goes out as a new card.)
const usable = s => !!s && [LEARNING, REVIEW, RELEARNING].includes(s.state) && isTime(s.due);
// Only answers that changed a schedule are written: reviews, imported Anki reviews, and Play or test answers that counted (the optimizer's rule).
const counts = l => !!rowKind(l) && isTime(l.timestamp);

// Study days from one time to another. (Rounded, because a day is 23 or 25 hours long when the clocks change.)
const daysBetween = (from, to) => Math.round((dayStart(to) - dayStart(from)) / DAY);

// Is there anything to include: a schedule, an answer that counts, or a card you suspended or buried?
export const hasProgress = (cards, states, logs, now = Date.now()) => cards.some(c => usable(states.get(c.id)) || c.suspended || c.buriedUntil > now) || logs.some(counts);

// Everything the export needs to know about the cards' progress.
//   cards   the exported cards        states  Map card id → its saved schedule        logs  the cards' review-log rows, any order
//   w20     your own forgetting-curve decay (personalW20 in sched-settings.js), or undefined for the standard one
export function ankiProgress(cards, states, logs, { w20, now = Date.now() } = {}) {
  const rowsOf = new Map();
  for (const l of logs) if (counts(l)) (rowsOf.get(l.cardId) || rowsOf.set(l.cardId, []).get(l.cardId)).push(l);
  for (const rows of rowsOf.values()) rows.sort((a, b) => a.timestamp - b.timestamp || (a.id ?? 0) - (b.id ?? 0));
  const dues = cards.map(c => states.get(c.id)).filter(usable).map(s => s.due);
  const start = dayStart(dues.reduce((a, b) => Math.min(a, b), now));
  return { states, rowsOf, start, now, decay: num(w20) ? w20 : DEFAULT_W20 };
}

// The collection's starting day, and the settings that make Anki count days from it by the calendar (so a clock change can't move a card).
export const progressCol = p => ({ crt: Math.floor(p.start / 1000) });
export const progressConf = p => ({ schedVer: 2, sched2021: true, rollover: ROLLOVER_HOUR, creationOffset: new Date(p.start).getTimezoneOffset() });

// Anki's ease (2500 = 250%), worked out from the answers by Anki's own rule: reviews start at 250%, then Again -20, Hard -15, Easy +15,
// never under 130%. Anki uses it only when FSRS is off there.
const START_EASE = 2500, MIN_EASE = 1300;
const EASE_STEP = { 1: -200, 2: -150, 3: 0, 4: 150 };

// Anki knows a history row by its time and skips one whose time it already has. Deleting a deck in Anki leaves its history rows behind, tied to
// the deleted cards, so someone who deletes the deck there and imports this file would lose that part of the history. Two things prevent it:
//   - answers that came from Anki are written 1 ms later than Anki's own rows, so both can be there;
//   - a card has the same Anki id in every export (ankiCardId), so the rows an earlier export left behind belong to the card again.
const timeOf = l => l.timestamp + (l.source === 'anki' ? 1 : 0);

// A card's id in Anki, made from its id here. Anki's ids are times in milliseconds, so this is a number that looks like one from 2008 to 2025.
// taken: the ids already used in the file (two cards can, very rarely, get the same number: the second moves on by 1).
export function ankiCardId(cardId, taken) {
  let a = 0x811c9dc5, b = 0x1000193;
  for (const ch of String(cardId)) { const n = ch.codePointAt(0); a = Math.imul(a ^ n, 0x01000193) >>> 0; b = Math.imul(b ^ n, 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0; }
  let id = 1.2e12 + (a % 2 ** 20) * 2 ** 19 + (b % 2 ** 19);
  while (taken.has(id)) id++;
  taken.add(id);
  return id;
}

// A card's review history as rows of Anki's revlog table (without the card id, and with `at` for the time: see uniqueTimes).
// Study Sprint doesn't save the gap each answer gave, so a row's gap is the time until the next answer; the last row's is the real one.
// Returns { rows, ease }.
function historyOf(log, state) {
  const rows = [];
  let ease = START_EASE, lastIvl = 0;
  // "Forget": Anki's row for a card set back to new, so that it doesn't count the answers before it.
  const forget = at => { rows.push({ at, ease: 0, ivl: 0, lastIvl, factor: 0, time: 0, type: 4 }); ease = START_EASE; lastIvl = 0; };
  log.forEach((l, i) => {
    const before = num(l.state) ? l.state : i ? REVIEW : 0;            // (very old rows don't say what the card was)
    if (i && before === 0) forget(timeOf(l) - 1);
    const next = log[i + 1];
    let ivl;                                                          // days, or seconds as a negative number
    if (!next && state?.state === REVIEW) ivl = clamp(Math.round(state.scheduledDays) || 1, 1, MAX_DAYS);
    else {
      const until = next ? next.timestamp : state ? state.due : l.timestamp;
      const days = daysBetween(l.timestamp, until);
      ivl = days >= 1 ? Math.min(days, MAX_DAYS) : -Math.max(1, Math.round((until - l.timestamp) / 1000));
    }
    if (before === REVIEW) ease = Math.max(MIN_EASE, ease + EASE_STEP[l.rating]);
    rows.push({ at: timeOf(l), ease: l.rating, ivl, lastIvl, factor: before === REVIEW || before === RELEARNING ? ease : 0,
      time: clamp(Math.round(l.ms) || 0, 0, 60000), type: before === REVIEW ? 1 : before === RELEARNING ? 2 : 0 });
    lastIvl = ivl;
  });
  if (log.length && !state) forget(timeOf(log.at(-1)) + 1);           // reset to new here, and not studied since
  return { rows, ease };
}

// One card's progress: the columns of its row in Anki's cards table that differ from a new card's, and its history.
//   type / queue   0 new, 1 learning, 2 review, 3 relearning (type) or learning with a due day (queue); queue -1 suspended, -3 buried
//   due            a day number for a review card, a time in seconds for a card in its learning steps
//   data           FSRS's memory of the card, so Anki with FSRS on carries on from here: s stability, d difficulty, lrt last review
export function cardProgress(card, p) {
  const saved = p.states.get(card.id), state = usable(saved) ? saved : null;
  const { rows, ease } = historyOf(p.rowsOf.get(card.id) || [], state);
  const row = {};
  if (state) {
    const inSteps = state.state !== REVIEW;
    const laterDay = inSteps && daysBetween(p.now, state.due) >= 1;      // a step of a day or more is due on a day, not at a time
    row.type = state.state;
    row.queue = !inSteps ? 2 : laterDay ? 3 : 1;
    row.due = inSteps && !laterDay ? Math.floor(state.due / 1000) : daysBetween(p.start, state.due);
    row.ivl = state.state === LEARNING ? 0 : clamp(Math.round(state.scheduledDays) || 1, 1, MAX_DAYS);
    row.factor = state.state === LEARNING ? 0 : ease;
    row.reps = Math.max(0, Math.round(state.reps) || 0);
    row.lapses = Math.max(0, Math.round(state.lapses) || 0);
    // Steps left, for Anki's standard steps (two for a new card, one after a lapse): the steps themselves are a setting, not progress.
    row.left = state.state === LEARNING ? Math.max(1, 2 - (num(state.learningSteps) ? Math.round(state.learningSteps) : 0)) : inSteps ? 1 : 0;
    if (state.stability > 0 && num(state.stability) && num(state.difficulty)) {
      row.data = JSON.stringify({ s: +clamp(state.stability, 0.001, MAX_DAYS).toFixed(4), d: +clamp(state.difficulty, 1, 10).toFixed(3),
        decay: +p.decay.toFixed(3), ...(isTime(state.lastReview) ? { lrt: Math.floor(state.lastReview / 1000) } : {}) });
    }
  }
  if (card.suspended) row.queue = -1;
  else if (card.buriedUntil > p.now) row.queue = -3;
  return { row, rows };
}

// Anki's revlog rows are known by their time in milliseconds, so no two in the file may share one: a repeated time moves on by 1 ms.
//   list  [{ at, cid, ... }]
export function uniqueTimes(list) {
  let last = 0;
  return [...list].sort((a, b) => a.at - b.at).map(({ at, ...r }) => { last = Math.max(Math.round(at), last + 1); return { id: last, ...r, usn: -1 }; });
}
