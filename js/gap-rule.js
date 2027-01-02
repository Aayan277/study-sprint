// "Time-saving gaps" (Settings → Study → Advanced scheduling, off by default): a different way to turn FSRS-6's memory numbers into the
// next gap. FSRS still works out the memory itself. Pure functions except loadGapTimes(); tested by tests/gap-rule.test.js.
//
// Plain FSRS brings every card back when its chance of being remembered falls to the same target (say 90%). This rule uses two ideas:
//   1. An uneven target. A card that fades fast aims a little lower (fewer repeats), a card that lasts long aims a little higher.
//   2. Answer times. A card that takes you longer than usual waits up to 20% longer; a quick one comes back up to 20% sooner.
// Every target is also lowered a little, so your average recall stays about what plain FSRS would give for the same setting.
// Where the numbers come from: a simulated year on 113 real decks (about 7% less study time at the same average recall at 90%).
// Cards answered on two devices (sync-replay.js) and Anki imports (import-screen.js) keep FSRS's own gaps on purpose: devices must agree on
// the date, and answer times can differ between them. The rule is back at the next answer.

import { getLogsSince } from './db.js';
import { examInfo } from './exam.js';
import { usesFsrs7 } from './sched-settings.js';

const SLOPE = 0.1;                    // how far the target moves (in log odds) each time a memory lasts twice as long
const MIDDLE_DAYS = 30;               // a memory of 30 days gets no uneven shift
const MAX_DAYS = 36500;               // FSRS's own limit, 100 years
const TIMES_DAYS = 365;               // how far back answer times are read
const OVERHEAD_MS = 3000;             // turning the card and rating it, added to every answer time

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// Log odds: a scale on which chances can be moved up or down without ever passing 0% or 100%.
const toOdds = p => Math.log(p / (1 - p));
const toChance = x => 1 / (1 + Math.exp(-x));

// How much lower the overall target must sit for the same average recall as plain FSRS. Measured for settings of 86% to 92%; a setting
// outside that range uses the nearest measured one.
const lowerBy = retention => 0.248 + 0.245 * (toOdds(clamp(retention, 0.86, 0.92)) - toOdds(0.9));

// The chance of remembering at which a card with this stability (days) should come back. retention: your Target retention.
export function unevenTarget(stability, retention) {
  const uneven = clamp(SLOPE * Math.log2(stability / MIDDLE_DAYS), -0.6, 0.6);
  return toChance(clamp(toOdds(retention) - lowerBy(retention) + uneven, -3, 4));
}

const cost = ms => clamp(Math.round(ms), 1000, 60000);
// What one review of a card costs you, from its usual answer time.
const reviewCost = ms => cost(cost(ms) + OVERHEAD_MS);

// The next gap in whole days, at least 1.
//   decay: FSRS's forgetting-curve number (w20)   time: { ms, typical } (gapOptions below); no answer time yet = no adjustment for it
export function gapDays(stability, decay, retention, time = null) {
  // FSRS's forgetting curve, solved for the day the chance falls to the target. (At 90% the day is the stability itself.)
  const target = unevenTarget(stability, retention);
  const ratio = Math.expm1(-Math.log(target) / decay) / Math.expm1(-Math.log(0.9) / decay);
  const days = clamp(Math.round(stability * ratio), 1, MAX_DAYS);
  if (!(time?.ms > 0 && time.typical > 0)) return days;
  const factor = clamp(Math.sqrt(reviewCost(time.ms) / time.typical), 0.8, 1.2);
  // Never more than a quarter away from the gap above (this matters for gaps of a few days, where rounding is coarse).
  return Math.min(MAX_DAYS, Math.floor(days * 1.25), Math.max(Math.ceil(days * 0.75), Math.round(days * factor)));
}

// Hard, Good and Easy must stay in order, each at least a day past the one before, the way FSRS itself orders them.
export function orderGaps({ 2: hard, 3: good, 4: easy }) {
  const h = Math.min(hard, good), g = Math.max(good, h + 1);
  return { 2: h, 3: g, 4: Math.max(easy, g + 1) };
}

// Each card's usual answer time (the middle one of its last 5 reviews) and the average cost over all of them.
// -> { byCard: Map cardId → ms, typical: ms or null }
export function gapTimes(logs) {
  const last = new Map();
  for (const l of [...logs].sort((a, b) => a.timestamp - b.timestamp)) {
    if (l.source !== 'review' || !(Number.isFinite(l.ms) && l.ms > 0)) continue;
    const list = last.get(l.cardId) || [];
    list.push(l.ms);
    last.set(l.cardId, list.slice(-5));
  }
  const byCard = new Map();
  let sum = 0;
  for (const [id, list] of last) {
    const v = list.sort((a, b) => a - b), mid = v.length >> 1;
    const ms = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
    byCard.set(id, ms);
    sum += reviewCost(ms);
  }
  return { byCard, typical: byCard.size ? sum / byCard.size : null };
}

// Is the rule on? It is made for FSRS-6 only.
export const gapRuleOn = settings => settings?.gapRule === true && !usesFsrs7(settings);

// The answer times for a study session, or null when the rule is off (then nothing is read).
export const loadGapTimes = async (settings, now = Date.now()) => (gapRuleOn(settings) ? gapTimes(await getLogsSince(now - TIMES_DAYS * 86400000)) : null);

// The scheduler option for one card: { gap: { ms, typical } }, or {} when plain FSRS should set its gap. A deck with an exam coming up is
// left to the exam's own rules. deck: with what it inherits from its parents.
export function gapOptions(settings, deck, times, cardId, now = Date.now()) {
  if (!gapRuleOn(settings) || examInfo(deck, now)) return {};
  return { gap: { ms: times?.byCard.get(cardId) ?? null, typical: times?.typical ?? null } };
}
