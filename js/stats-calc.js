// The numbers behind the Stats tab. Pure functions (no page, no database),
// tested by tests/stats.test.js. Days follow the app's study day, which starts at 4am.

import { chainMap } from './deck-tree.js';
import { isHidden } from './card-checks.js';
import { dayStart, dayEnd, ROLLOVER_HOUR } from './days.js';

const NEW = 0, LEARNING = 1, REVIEW = 2, RELEARNING = 3;

// A short name for a study day, e.g. "2026-10-07". Uses the study day's start, so 2am belongs to the day before.
// Names are worked out once per day: the day's number (counting days of wall-clock time, shifted by the 4am
// rollover) finds it again quickly, which matters when a log has tens of thousands of rows.
const names = new Map();
export function dayKey(time) {
  const n = Math.floor((time - new Date(time).getTimezoneOffset() * 60000 - ROLLOVER_HOUR * 3600000) / 86400000);
  let name = names.get(n);
  if (name === undefined) {
    const d = new Date(dayStart(time));
    name = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    names.set(n, name);
  }
  return name;
}

// The start of the study day `n` days before the one containing `now` (n = 0 is today).
// Steps back through the calendar, so daylight-saving changes don't shift it.
export function daysAgoStart(n, now = Date.now()) {
  const d = new Date(dayStart(now));
  d.setDate(d.getDate() - n);
  return d.getTime();
}

// ---------- day streak ----------
// Any review or Play answer counts as studying that day.
// The streak counts back from today, or from yesterday if you haven't studied yet today.
//
// Streak freeze (worked out from the log, nothing is stored): a missed day is covered ("frozen") when
//   (a) no other day in its week (Monday 4am to Monday 4am) is frozen: one freeze a week, not banked. The freeze
//       stays on the EARLIEST coverable missed day of the week (owner decision, 14 Oct), so a later miss in the
//       same week ends the streak instead of taking the freeze away from the first one;
//   (b) the next newer day was studied, was a day off, or is today: two missed days in a row are never both covered;
//   (c) a studied day exists further back in the run (a freeze with nothing before it is dropped).
// A frozen day keeps the streak alive but does not add to the count. A day off adds 0 and never breaks it.
// A decision looks at newer days and at up to 6 older days of the same week (see `earliestCoverable`), so
// lazyStreak keeps a 7-day margin before it stops reading.
// Days are named by the device's current time zone (dayKey), so moving between zones can move a day.
export const EMPTY_SET = new Set();
const MAX_DAYS = 3650;

// The days off in the settings (`restDays: { 'YYYY-MM-DD': { on, at } }`) as a Set of day keys. Ignores junk.
export function restDaySet(settings) {
  const out = new Set();
  const flags = settings && settings.restDays;
  if (!flags || typeof flags !== 'object') return out;
  for (const [k, v] of Object.entries(flags)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || v.on !== true) continue;
    // A day off is planned before the day: one decided on or after the day itself (it can only arrive through sync,
    // a backup or devtools) is ignored, so it can't rescue a streak after the fact.
    const [y, m, d] = k.split('-').map(Number);
    if (Number.isFinite(v.at) && v.at >= new Date(y, m - 1, d, ROLLOVER_HOUR).getTime()) continue;
    out.add(k);
  }
  return out;
}

// "Nothing due" days: days when nothing was due and nothing was left from earlier, so there was nothing to study. They never
// break the streak or use a freeze (they act like days off, but nobody planned them). The app notes them on this device as it
// finds them (study-data.js idleDaysToMark) in the setting `idleDays: { 'YYYY-MM-DD': true }`. Ignores junk.
export function idleDaySet(settings) {
  const out = new Set();
  const flags = settings && settings.idleDays;
  if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return out;
  for (const [k, v] of Object.entries(flags)) if (v === true && /^\d{4}-\d{2}-\d{2}$/.test(k)) out.add(k);
  return out;
}

// The key of the Monday of a day's week, e.g. weekOf('2026-10-14') is '2026-10-12'.
// Built at noon so a daylight-saving change can't move it to another date.
export function weekOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

// Walk back from today. `all` false stops at the first break (the current streak); true goes on through every
// older run too (for the calendar's best streak). Returns { first, span, runs, frozen }: `first` is the current
// run's length, `span` how many days back the walk got (the day it broke), `runs` every run's length and
// `frozen` the covered days that ended up counting (newest first).
function walk(days, rest, now, freezes, limit, all) {
  let n = 0, pending = [], okNewer = true, first = null, span = limit;
  const frozenWeeks = new Set(), frozen = [], runs = [];
  const close = i => {
    for (const p of pending) frozenWeeks.delete(p.week);     // a freeze with nothing studied before it is not used
    pending = [];
    runs.push(n);
    if (first === null) { first = n; span = i; }
    n = 0;
    okNewer = false;
  };
  const keyAt = i => dayKey(daysAgoStart(i, now));
  // Could a freeze cover day j (missed, the day before it studied / a day off / today, and a studied day further back)?
  const coverable = j => {
    const k = keyAt(j);
    if (days.has(k) || rest.has(k)) return false;
    if (j - 1 > 0 ? !(days.has(keyAt(j - 1)) || rest.has(keyAt(j - 1))) : false) return false;
    let b = j + 1;
    while (b < limit && rest.has(keyAt(b)) && !days.has(keyAt(b))) b++;
    return b < limit && days.has(keyAt(b));
  };
  // The earliest day of day i's week (looking up to 6 days back) that a freeze could cover.
  const earliestCoverable = (i, week) => {
    let best = -1;
    for (let j = i; j <= i + 6 && j < limit; j++) {
      if (j > i && weekOf(keyAt(j)) !== week) break;
      if (coverable(j)) best = j;
    }
    return best;
  };
  for (let i = 0; i < limit; i++) {
    const key = keyAt(i);
    if (days.has(key)) {
      n++;
      for (const p of pending) frozen.push(p.key);
      pending = [];
      okNewer = true;
    } else if (rest.has(key) || i === 0) {
      okNewer = true;                                      // a day off, or today (not over yet): nothing lost
    } else {
      const week = weekOf(key);
      if (freezes && okNewer && !frozenWeeks.has(week) && earliestCoverable(i, week) === i) {
        pending.push({ key, week });
        frozenWeeks.add(week);
        okNewer = false;
      } else {
        close(i);
        if (!all) return { first, span, runs, frozen };
      }
    }
  }
  close(limit);
  return { first, span, runs, frozen };
}

export function dayStreak(logs, now = Date.now(), opts) {
  return streakFromDays(new Set(logs.map(l => dayKey(l.timestamp))), now, opts);
}
// The same, from days already worked out: anything with .has(dayKey), e.g. a Set or the Map from answerDays().
//   rest     a Set of day keys that are days off      freezes  false = no streak freeze (the old rules)
//   idle     a Set of day keys when nothing was due (they never break the streak)
// Returns { days, studiedToday, restToday, idleToday, week: [{ time, on, today, frozen, rest }], frozen: [keys, newest first],
//   freeze: { ready (no freeze used this week), usedOn (key of the one used this week, or null) }, span }.
export function streakFromDays(days, now = Date.now(), { rest: planned = EMPTY_SET, freezes = true, idle = EMPTY_SET } = {}) {
  const todayKey = dayKey(now);
  const studiedToday = days.has(todayKey);
  const rest = idle.size ? new Set([...planned, ...idle]) : planned;          // a nothing-due day is as safe as a day off
  const w = walk(days, rest, now, freezes, MAX_DAYS, false);
  const frozen = new Set(w.frozen);
  const thisWeek = weekOf(todayKey);
  const usedOn = w.frozen.find(k => weekOf(k) === thisWeek) || null;
  // The 7-day dot row: oldest first, ending today.
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const t = daysAgoStart(i, now), k = dayKey(t);
    week.push({ time: t, on: days.has(k), today: i === 0, frozen: frozen.has(k), rest: rest.has(k) && !days.has(k), idle: idle.has(k) && !days.has(k) && !planned.has(k) });
  }
  return { days: w.first, studiedToday, restToday: planned.has(todayKey) && !studiedToday, idleToday: idle.has(todayKey) && !studiedToday && !planned.has(todayKey), week, frozen: w.frozen,
    freeze: { ready: !usedOn, usedOn }, span: w.span };
}

// The wording for a streak (Today, the sidebar and the finish screen all use it): { line, sub }.
// `line` says what to do (first match wins); `sub` is the freeze note, or ''.
// Built on first use: making an Intl formatter costs a few ms, and this file loads on every start.
let weekdayName;
const WEEKDAY_NAME = () => (weekdayName ??= new Intl.DateTimeFormat(undefined, { weekday: 'short' }));
export function streakText(streak, now = Date.now()) {
  const yesterday = dayKey(daysAgoStart(1, now));
  let line;
  if (streak.studiedToday) line = 'Kept for today';
  else if (streak.days && streak.restToday) line = 'Rest day · your streak is safe';
  else if (streak.days && streak.idleToday) line = 'Nothing due today: your streak is safe';
  else if (streak.days && streak.frozen[0] === yesterday) line = 'Freeze used yesterday';
  else line = '';
  let sub = '';
  if (streak.freeze.usedOn) sub = `Freeze used ${WEEKDAY_NAME().format(new Date(`${streak.freeze.usedOn}T12:00:00`))}`;
  else if (streak.days && streak.frozen[0] !== yesterday) sub = '1 freeze ready this week';   // (missing today would break it anyway after a freeze yesterday)
  return { line, sub };
}

// The same streak, without reading the whole log: asks readSince(time) for the answers since a time (an async
// function) and only looks further back while the streak runs right up to the oldest day read.
// `first` is what the first 60 days look like if the caller already has them. Today and the end of a Review
// session use this, so they always agree with Stats.
// readSince may return log rows or just their timestamps (numbers: cheaper to read, see db.getStudyDayTimes).
const LAZY_MARGIN = 8;                 // a freeze decision can look 6 days further back than the break itself
export async function lazyStreak(readSince, now = Date.now(), first = null, days = 60, opts) {
  let logs = first || await readSince(daysAgoStart(days, now));
  for (;;) {
    const times = logs.map(l => (typeof l === 'number' ? l : isAnswerLog(l) ? l.timestamp : NaN)).filter(t => t === t);
    const streak = streakFromDays(new Set(times.map(dayKey)), now, opts);
    if (streak.span < days - LAZY_MARGIN || days >= MAX_DAYS) return streak;      // it ended inside what was read
    days *= 2;
    logs = await readSince(daysAgoStart(days, now));
  }
}

// The same streak again, but asking the database only which days had answers, and only for days it has not been asked about.
// lazyStreak reads everything since a time, so every time it doubles its window it reads the days it already had again;
// this reads each stretch of days once, walking back from today: [0, 60), [60, 120), [120, 240) ... (the same windows, so the
// streak is the one lazyStreak finds) and stops at the first window the streak ends well inside.
// readDays(from, to) is async and says which study days in [from, to) had an answer, as numbers of days back (0 = today,
// 1 = yesterday): the day n back runs from daysAgoStart(n) up to daysAgoStart(n - 1) (db.hasLogsIn answers these in one go).
// `first` (log rows or times of the first `days` days, if the caller has them) saves asking about those days.
export async function lazyStreakBack(readDays, now = Date.now(), first = null, days = 60, opts) {
  const have = new Set();             // day keys with an answer
  let known = 0;                      // days 0 .. known - 1 are in `have`
  if (first) {
    for (const l of first) { const t = typeof l === 'number' ? l : isAnswerLog(l) ? l.timestamp : NaN; if (t === t) have.add(dayKey(t)); }
    known = days;
  }
  for (;;) {
    if (known < days) {
      for (const n of await readDays(known, days)) have.add(dayKey(daysAgoStart(n, now)));
      known = days;
    }
    const streak = streakFromDays(have, now, opts);
    if (streak.span < days - LAZY_MARGIN || days >= MAX_DAYS) return streak;      // it ended inside what was read
    days *= 2;
  }
}

// Every run of days over the whole history, with the same rules: which days were frozen, and the longest run.
// `perDay` is a Map of dayKey -> answers. Returns { frozen: Set of keys, longest }.
export function streakRuns(perDay, now = Date.now(), { rest = EMPTY_SET, freezes = true } = {}) {
  let oldest = null;
  for (const k of perDay.keys()) if (perDay.get(k) > 0 && (oldest === null || k < oldest)) oldest = k;
  if (oldest === null) return { frozen: new Set(), longest: 0 };
  const [y, m, d] = oldest.split('-').map(Number);
  const today = new Date(dayStart(now)); today.setHours(12);
  const back = Math.round((today - new Date(y, m - 1, d, 12)) / 86400000);
  const w = walk(perDay, rest, now, freezes, Math.max(1, back + 1), true);
  return { frozen: new Set(w.frozen), longest: Math.max(0, ...w.runs) };
}

// ---------- study calendar ----------
// A year of study days, like GitHub's contribution chart: one column per week (Monday at the top),
// the newest week on the right. Each day: { time, count (answers), level 0–4 (how dark), future }.
// Also: how many days you studied in that time, and your longest run of days in a row.
export function studyCalendar(logs, now = Date.now(), weeks = 53, opts) {
  const perDay = new Map();
  for (const l of logs) { const k = dayKey(l.timestamp); perDay.set(k, (perDay.get(k) || 0) + 1); }
  return calendarFromDays(perDay, now, weeks, opts);
}
// The same, from answers per day already counted (a Map of dayKey -> count, see answerDays()).
// opts as for streakFromDays: days off (`rest`) and whether freezes count. Each day also says whether a streak
// freeze covered it (`frozen`) or it was a day off (`rest`).
// opts.from (a time): start the grid at the week holding the 1st of that time's month, if that is later than `weeks`
// weeks ago, so a new account does not open on a year of empty squares.
export function calendarFromDays(perDay, now = Date.now(), weeks = 53, opts = {}) {
  const rest = opts.rest || EMPTY_SET;
  // Start on the Monday `weeks - 1` weeks before this week's Monday.
  const todayStart = daysAgoStart(0, now);
  const fromMonday = (new Date(todayStart).getDay() + 6) % 7;      // Mon = 0 … Sun = 6
  if (Number.isFinite(opts.from)) {
    const f = new Date(opts.from); f.setDate(1); f.setHours(12, 0, 0, 0);
    const t = new Date(todayStart); t.setHours(12, 0, 0, 0);
    const firstMonday = new Date(f); firstMonday.setDate(1 - ((f.getDay() + 6) % 7));
    const thisMonday = new Date(t); thisMonday.setDate(t.getDate() - fromMonday);
    const needed = Math.round((thisMonday - firstMonday) / 604800000) + 1;
    weeks = Math.max(1, Math.min(weeks, needed));
  }
  const first = fromMonday + (weeks - 1) * 7;
  const runs = streakRuns(perDay, now, opts);
  const days = [];
  for (let i = first; i >= first - (weeks * 7 - 1); i--) {
    const t = daysAgoStart(i, now), k = dayKey(t);
    const count = i < 0 ? 0 : perDay.get(k) || 0;
    days.push({ time: t, count, future: i < 0, frozen: runs.frozen.has(k), rest: !count && rest.has(k) });
  }
  const max = Math.max(0, ...days.map(d => d.count));
  for (const d of days) d.level = !d.count ? 0 : Math.min(4, Math.max(1, Math.ceil((d.count / max) * 4)));
  const cols = [];
  for (let w = 0; w < weeks; w++) cols.push(days.slice(w * 7, w * 7 + 7));
  const shown = days.filter(d => !d.future);
  return { weeks: cols, max, daysStudied: shown.filter(d => d.count).length, daysShown: shown.length,
    answers: shown.reduce((n, d) => n + d.count, 0), longest: runs.longest };
}

// An answer from Review, Play, or a review history imported from Anki.
export const isAnswerLog = l => l.source === 'review' || l.source === 'play' || l.source === 'test' || l.source === 'anki';

// Answers per study day (a Map of dayKey -> count), counted in one pass over the log.
// `all` counts every deck (for the streak); `picked` only the cards in `cardIds` (the Stats deck filter).
// With no filter they are the same Map.
export function answerDays(logs, cardIds = null) {
  const all = new Map(), picked = cardIds ? new Map() : all;
  for (const l of logs) {
    if (!isAnswerLog(l)) continue;
    const k = dayKey(l.timestamp);
    all.set(k, (all.get(k) || 0) + 1);
    if (cardIds && cardIds.has(l.cardId)) picked.set(k, (picked.get(k) || 0) + 1);
  }
  return { all, picked };
}

// ---------- retention ----------
// Of the due reviews in the last 30 days where you had to recall the answer, how many did you remember?
// A "due review" is a card that had already graduated (Review state) and came due: from the Review
// tab, or a Play answer that counted as the card's review.
export function isDueReview(log) {
  if (log.state !== REVIEW) return false;
  if (log.source === 'review' || log.source === 'anki') return true;     // anki: imported with an Anki deck
  if (log.source === 'play' || log.source === 'test') return log.reason ? log.reason === 'due' : !!log.applied;
  return false;
}
// Retention counts recall only: flipping a card and rating it, typing the answer (in Review or Play) and Anki
// history. A multiple choice answer in Play is left out: with four options you can guess right, so it would
// make you look better than you are.
export const isRecallReview = log => isDueReview(log) && !((log.source === 'play' || log.source === 'test') && log.mode !== 'typing');
export function retention(logs, now = Date.now(), days = 30) {
  const since = daysAgoStart(days - 1, now);
  const due = logs.filter(l => l.timestamp >= since && isRecallReview(l));
  const remembered = due.filter(l => l.correct).length;
  return { total: due.length, remembered, rate: due.length ? remembered / due.length : null };
}

// Match the deck picker: a top-level deck includes its children exactly once.
// Seen and due describe the current collection. Only answer counts use the period.
export function deckComparison(decks, cards, states, logs, now, days) {
  const chains = chainMap(decks);
  const groups = new Map(), byCard = new Map();
  const since = daysAgoStart(days - 1, now), cutoff = dayEnd(now);
  for (const deck of decks) groups.set(deck.id, { deck, cards: 0, seen: 0, due: 0, reviews: 0, recalls: 0, remembered: 0 });
  for (const card of cards) {
    const row = groups.get(chains.get(card.deckId)?.at(-1));
    if (!row) continue;
    byCard.set(card.id, row);
    row.cards++;
    const state = states.get(card.id);
    if (state && state.state !== NEW) {
      row.seen++;
      if (state.due <= cutoff && !isHidden(card, now)) row.due++;
    }
  }
  for (const log of logs) {
    if (log.timestamp < since || log.timestamp >= cutoff || !isAnswerLog(log)) continue;
    const row = byCard.get(log.cardId);
    if (!row) continue;
    row.reviews++;
    if (!isRecallReview(log)) continue;
    row.recalls++;
    if (log.correct) row.remembered++;
  }
  return [...groups.values()].filter(r => r.cards);
}

// Small samples stay visible as counts, outside the percentage ranking.
export function rankedDecks(rows, order) {
  const rate = r => r.recalls >= RET_MIN_N ? r.remembered / r.recalls : Infinity;
  return [...rows].sort((a, b) => {
    if (order === 'reviews') return b.reviews - a.reviews || b.due - a.due;
    if (order === 'due') return b.due - a.due || b.reviews - a.reviews;
    return rate(a) - rate(b) || b.recalls - a.recalls || b.due - a.due;
  });
}

// ---------- true retention, young and mature, against the target ----------
// For each period (7, 30 and 90 days by default): of the due reviews where you had to recall the answer (isRecallReview), how many
// you remembered, split by how long the card had waited since its previous review: under `youngDays` (21) = young, otherwise mature.
// The gap comes from the card's previous answer that changed its schedule (a Review or Anki answer, or a Play answer that was applied),
// so `logs` must reach `youngDays` further back than the longest period: a card with no earlier answer in `logs` last
// had one at least that long ago, so it counts as mature. Pure, tested by tests/retention-sim.test.js.
//   targetOf(cardId)  the target retention that card was scheduled with (optional): the result then has each period's mean target
// Returns { [days]: { days, young: { n, ok }, mature: { n, ok }, all: { n, ok }, target } } (target null when not asked for or no reviews).
export const YOUNG_DAYS = 21;
export function retentionByAge(logs, now = Date.now(), periods = [7, 30, 90], { targetOf = null, youngDays = YOUNG_DAYS } = {}) {
  const DAYMS = 86400000;
  const since = periods.map(d => daysAgoStart(d - 1, now));
  const start = Math.min(...since);
  const out = {};
  const sums = {};
  for (const d of periods) { out[d] = { days: d, young: { n: 0, ok: 0 }, mature: { n: 0, ok: 0 }, all: { n: 0, ok: 0 }, target: null }; sums[d] = 0; }
  const sorted = logs.slice().sort((a, b) => a.timestamp - b.timestamp);
  const last = new Map();                                   // card -> time of its previous schedule-changing answer
  for (const l of sorted) {
    if (l.timestamp >= start && l.timestamp <= now && isRecallReview(l)) {
      const prev = last.get(l.cardId);
      const kind = prev !== undefined && (l.timestamp - prev) / DAYMS < youngDays ? 'young' : 'mature';
      const target = targetOf ? targetOf(l.cardId) : null;
      periods.forEach((d, i) => {
        if (l.timestamp < since[i]) return;
        const o = out[d];
        o[kind].n++; o.all.n++;
        if (l.correct) { o[kind].ok++; o.all.ok++; }
        if (Number.isFinite(target)) sums[d] += target;
      });
    }
    if (l.source === 'review' || l.source === 'anki' || ((l.source === 'play' || l.source === 'test') && l.applied)) last.set(l.cardId, l.timestamp);
  }
  if (targetOf) for (const d of periods) out[d].target = out[d].all.n ? sums[d] / out[d].all.n : null;
  return out;
}

// The one verdict on "how far from the target", shared by Stats and the health check so they never disagree.
//   bucket { n, ok } from retentionByAge (all, young or mature), target 0 to 1
// 'few' (under RET_MIN_N reviews), or 'under' / 'over' / 'on': the gap has to be at least 3 points AND at least 1.64 standard
// errors (a one-sided 95% test), so a handful of reviews cannot cry wolf. gap = remembered share minus target.
// unsure: true with 'on' when the gap is 3 points or more but there are too few reviews to be certain of it: not a warning, and not "on target".
export const RET_MIN_N = 30, RET_MARGIN = 0.03;
export function retentionVerdict(bucket, target) {
  if (!bucket || bucket.n < RET_MIN_N || !Number.isFinite(target)) return { verdict: 'few', gap: null, rate: bucket && bucket.n ? bucket.ok / bucket.n : null };
  const rate = bucket.ok / bucket.n;
  const gap = rate - target;
  const margin = Math.max(RET_MARGIN, 1.64 * Math.sqrt(Math.max(rate * (1 - rate), 0.01) / bucket.n));
  const verdict = gap < -margin ? 'under' : gap > margin ? 'over' : 'on';
  return { verdict, gap, rate, ...(verdict === 'on' && Math.abs(gap) > RET_MARGIN + 1e-9 ? { unsure: true } : {}) };
}

// ---------- reviews per day ----------
// One entry per study day for the last `days` days (oldest first), split by where the answer came from.
export function reviewsPerDay(logs, now = Date.now(), days = 30) {
  const out = [];
  const index = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const t = daysAgoStart(i, now);
    const row = { time: t, review: 0, play: 0, total: 0 };
    index.set(dayKey(t), row);
    out.push(row);
  }
  for (const l of logs) {
    const row = index.get(dayKey(l.timestamp));
    const src = l.source === 'anki' ? 'review' : l.source === 'test' ? 'play' : l.source;    // reviews done in Anki count as reviews; a practice test counts with Play
    if (!row || (src !== 'review' && src !== 'play')) continue;
    row[src]++;
    row.total++;
  }
  return out;
}

// ---------- due forecast ----------
// How many cards come due on each of the next `days` days. Today includes anything overdue.
// The Modern forecast reflects when scheduled cards become available.
// Do not change the cached state objects shared with the review queue.
export function availableForecast(cards, states, now, days) {
  return dueForecast(cards.map(card => {
    const state = states.get(card.id);
    if (!state || card.suspended) return null;
    return card.buriedUntil > now && card.buriedUntil > state.due
      ? { ...state, due: card.buriedUntil } : state;
  }), now, days);
}

export function dueForecast(states, now = Date.now(), days = 7) {
  const out = [], ends = [];
  for (let i = 0; i < days; i++) { out.push({ time: daysAgoStart(-i, now), count: 0 }); ends.push(dayEnd(now, i)); }
  for (const s of states) {
    if (!s || s.state === NEW) continue;
    for (let i = 0; i < days; i++) {
      if (s.due <= ends[i]) { out[i].count++; break; }
    }
  }
  return out;
}

// Still in its learning steps with a step due today: left alone tonight, it is waiting tomorrow too.
export const carriesOver = (s, now = Date.now()) => !!s && (s.state === LEARNING || s.state === RELEARNING) && s.due <= dayEnd(now);

// ---------- hardest cards ----------
// Cards you forget most: most lapses first, then most "Again"s / wrong answers in the last `days` days (30 unless Modern's switch says otherwise).
export function hardestCards(cards, statesById, logs, now = Date.now(), limit = 10, days = 30) {
  const since = daysAgoStart(days - 1, now);
  const misses = new Map();
  for (const l of logs) {
    if (l.timestamp >= since && !l.correct && isAnswerLog(l)) {
      misses.set(l.cardId, (misses.get(l.cardId) || 0) + 1);
    }
  }
  return cards
    .map(c => ({ card: c, lapses: statesById.get(c.id)?.lapses || 0, misses: misses.get(c.id) || 0 }))
    .filter(x => x.lapses > 0 || x.misses > 0)
    .sort((a, b) => b.lapses - a.lapses || b.misses - a.misses)
    .slice(0, limit);
}

// Look for misses on independent study days. Relearning the same card a
// few minutes later is not evidence of durable recall. Logs may be unordered.
export function recallPatterns(cards, logs, now = Date.now(), days = 30) {
  const since = daysAgoStart(days - 1, now);
  const eligible = l => l.timestamp >= since && l.timestamp <= now &&
    typeof l.correct === 'boolean' && isRecallReview(l);
  // Keep per-day detail only for cards with at least two possible misses.
  const misses = new Map();
  for (const l of logs) {
    if (!l.correct && eligible(l)) misses.set(l.cardId, (misses.get(l.cardId) || 0) + 1);
  }
  const candidates = new Map();
  for (const card of cards) {
    if (misses.get(card.id) >= 2) candidates.set(card.id, { card, first: new Map() });
  }
  const repeat = [], improving = [];
  if (!candidates.size) return { repeat, improving };
  for (const l of logs) {
    const row = candidates.get(l.cardId);
    if (!row || !eligible(l)) continue;
    const day = dayKey(l.timestamp), prev = row.first.get(day);
    if (!prev || l.timestamp < prev.timestamp || (l.timestamp === prev.timestamp && !l.correct)) row.first.set(day, l);
  }
  for (const { card, first } of candidates.values()) {
    let missed = 0, lastMiss = 0, latest = 0, sinceMiss = 0;
    for (const l of first.values()) {
      latest = Math.max(latest, l.timestamp);
      if (!l.correct) { missed++; lastMiss = Math.max(lastMiss, l.timestamp); }
    }
    if (missed < 2) continue;
    for (const l of first.values()) if (l.timestamp > lastMiss) sinceMiss++;
    const row = { card, missed, attempts: first.size, lastMiss, latest, sinceMiss };
    (sinceMiss >= 2 ? improving : repeat).push(row);
  }
  repeat.sort((a, b) => a.sinceMiss - b.sinceMiss || b.missed - a.missed || b.lastMiss - a.lastMiss);
  improving.sort((a, b) => b.latest - a.latest || b.sinceMiss - a.sinceMiss);
  return { repeat, improving };
}

// ---------- chart scale ----------
// A clean top for a chart's axis, at or above the biggest value: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times a
// power of ten (so 38 gets 40 and 111 gets 150, not 50 and 200, and the bars use the chart's height).
const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
export function niceMax(max) {
  if (max <= 0) return 5;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of NICE_STEPS) if (step * pow >= max) return Math.round(step * pow * 1e9) / 1e9;   // (rounding hides 0.1 * 3 = 0.30000000000000004)
  return 10 * pow;
}

// ---------- answer buttons ----------
// How often you pressed Again / Hard / Good / Easy in the last `days` days, for cards you were still
// learning and for normal reviews. { learning: [again, hard, good, easy], review: [...] } plus the share of
// reviews you got right (anything but Again).
export function buttonCounts(logs, now = Date.now(), days = 30) {
  const since = daysAgoStart(days - 1, now);
  const out = { learning: [0, 0, 0, 0], review: [0, 0, 0, 0] };
  for (const l of logs) {
    if (l.timestamp < since || !(l.rating >= 1 && l.rating <= 4) || !isAnswerLog(l)) continue;
    out[l.state === REVIEW ? 'review' : 'learning'][l.rating - 1]++;
  }
  const pct = list => { const n = list.reduce((a, b) => a + b, 0); return n ? Math.round(((n - list[0]) / n) * 100) : null; };
  return { ...out, learningRight: pct(out.learning), reviewRight: pct(out.review) };
}

// ---------- time of day ----------
// Answers in each hour of the day (0–23) over the last `days` days, and how many were right.
export function hourly(logs, now = Date.now(), days = 30) {
  const since = daysAgoStart(days - 1, now);
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, total: 0, right: 0 }));
  for (const l of logs) {
    if (l.timestamp < since || !isAnswerLog(l)) continue;
    const h = hours[new Date(l.timestamp).getHours()];
    h.total++;
    if (l.correct) h.right++;
  }
  return hours;
}

// ---------- difficulty ----------
// How many studied cards sit at each FSRS difficulty, in 10 bands from 1 (easiest) to 10 (hardest).
export function difficultyBands(states) {
  const bands = Array.from({ length: 10 }, (_, i) => ({ band: i + 1, count: 0 }));
  for (const s of states) {
    if (!s || s.state === NEW || !(s.difficulty > 0)) continue;
    bands[Math.min(9, Math.max(0, Math.ceil(s.difficulty) - 1))].count++;
  }
  return bands;
}

// The "How sure is this?" note under the readiness number. It is an estimate either way; once the personal FSRS fit
// (settings.fsrsParams, with w, at (when it was fitted) and reviews, as the optimizer saves it) exists, it says the memory model is yours.
export function readyEstimateText(fsrsParams, locale) {
  if (!Array.isArray(fsrsParams?.w)) {
    return 'It’s an estimate. It uses the standard FSRS memory model, not one tuned to you yet, and assumes you stop reviewing now. Treat it as a guide, not a promise.';
  }
  const when = Number.isFinite(fsrsParams.at) ? new Date(fsrsParams.at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '';
  const n = Number.isFinite(fsrsParams.reviews) ? fsrsParams.reviews.toLocaleString(locale || 'en') : '';
  const tuned = when && n ? ` (tuned on ${when} from ${n} reviews)` : when ? ` (tuned on ${when})` : n ? ` (tuned on ${n} reviews)` : '';
  return `It’s an estimate from your own memory model${tuned}, assuming you stop reviewing now.`;
}

// The time of the earliest day in an answers-per-day Map (dayKey -> count) that has answers, or null.
export function firstAnswerTime(perDay) {
  let best = null;
  for (const [k, n] of perDay) {
    if (!n) continue;
    const [y, m, d] = k.split('-').map(Number);
    const t = new Date(y, m - 1, d, 12).getTime();
    if (best === null || t < best) best = t;
  }
  return best;
}

// The history includes a bounded lookback for gaps and the first rolling week.
// Index study days rather than dividing timestamps across daylight-saving changes.
export function learningStats(cards, history, now, days, targetOf = () => null) {
  const byCard = new Map(cards.map(c => [c.id, c.deckId]));
  const bucket = () => ({ n: 0, ok: 0 });
  const gaps = Array.from({ length: 5 }, bucket), times = Array.from({ length: 4 }, bucket);
  const daily = Array.from({ length: days + 6 }, (_, i) => ({
    ...bucket(), time: daysAgoStart(days + 5 - i, now), target: 0, targets: 0, learned: 0
  }));
  const index = new Map(daily.map((r, i) => [dayKey(r.time), i]));
  const last = new Map(), started = new Map(), learned = new Set(), deckMs = new Map();
  const count = (b, l) => { b.n++; if (l.correct) b.ok++; };
  const rows = history.filter(l => l.timestamp <= now && byCard.has(l.cardId) && isAnswerLog(l));
  rows.sort((a, b) => a.timestamp - b.timestamp);
  for (const l of rows) {
    const id = l.cardId, deck = byCard.get(id), key = dayKey(l.timestamp), i = index.get(key);
    const scheduled = l.source === 'review' || l.source === 'anki' || l.applied;
    if (i >= 6 && Number.isFinite(l.ms) && l.ms > 0) deckMs.set(deck, (deckMs.get(deck) || 0) + l.ms);
    if (scheduled && l.state === NEW && !learned.has(id)) started.set(id, key);
    const recall = isRecallReview(l) && typeof l.correct === 'boolean';
    if (recall && l.correct && started.has(id) && started.get(id) !== key) {
      if (i >= 6) daily[i].learned++;
      started.delete(id);
      learned.add(id);
    }
    if (i !== undefined && recall) {
      const row = daily[i], target = targetOf(deck);
      count(row, l);
      if (Number.isFinite(target)) { row.target += target; row.targets++; }
      if (i >= 6) {
        const hour = new Date(l.timestamp).getHours();
        count(times[hour < 6 ? 3 : hour < 12 ? 0 : hour < 18 ? 1 : 2], l);
        if (last.has(id)) {
          const gap = (Date.parse(key) - Date.parse(last.get(id))) / 86400000;
          if (gap > 0) count(gaps[gap <= 3 ? 0 : gap <= 7 ? 1 : gap <= 14 ? 2 : gap <= 30 ? 3 : 4], l);
        }
      }
    }
    if (scheduled) last.set(id, key);
  }
  const trend = daily.slice(6).map(({ time }, i) => {
    const week = daily.slice(i, i + 7);
    const sum = k => week.reduce((n, d) => n + d[k], 0);
    return { time, n: sum('n'), ok: sum('ok'), target: sum('targets') ? sum('target') / sum('targets') : null };
  });
  return { gaps, times, trend, deckMs, learned: daily.slice(6) };
}
