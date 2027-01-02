// Fit FSRS-7's 34 weights to a person's own review history, in plain JavaScript (no network). The FSRS-7 partner of fsrs-fit.js.
// Design and reasons: docs/design/fsrs7-optimizer-plan.md. Tested by tests/fsrs7-fit.test.js.
//
// The recipe follows the official optimizer, fsrs-rs (training.rs and analytic_v7.rs on its main branch, read in January 2027; the
// release on npm then still used an older, slower recipe, and docs/design/fsrs7-optimizer-plan.md has the comparison):
//   - start from the standard weights, and be pulled gently back towards them
//   - every review after a card's first is predicted, same-day repeats too; newer reviews count more (recency7)
//   - small batches of cards (about 192 predictions) and at most 400 steps, so a huge collection takes no longer than a middling one
// Like fitChecked in fsrs-fit.js, the new weights are kept only if they predict the newest 20% of reviews better.
//
// A history (fsrs-data.js) is used here with two extra lists: tFrac[i] = days since the answer before, with fractions (0.5 = twelve
// hours), and seq[i] = when the answer happened (any increasing number).

import { W7_COUNT, W7_DEFAULT, BOUNDS7, clipWeights7, initState7, nextState7, forgettingCurve7 } from './fsrs7-model.js';
import { mulberry32, splitHistories, isBetter, HOLDOUT_SHARE, HOLDOUT_MIN } from './fsrs-fit.js';

export const FIT7_DEFAULTS = {
  maxSteps: 400,        // steps in total, at most
  epochs: 9,            // passes over the data, at most (small collections run out of passes before steps)
  batchSize: 192,       // predictions per step, about
  lr: 0.024,            // step size at the start (it falls to 0 by the end)
  pull: 8e-4,           // strength of the pull back towards the standard weights
  seed: 2023,           // the shuffle: the same seed and data give the same weights
  maxLength: 1024,      // only a card's first 1024 answers are trained on
  minReviews: 400       // fewer real reviews than this: no fit
};
const MIN_PREDICTIONS = 64;                       // fewer than this: the standard weights stay as they are
const BETA1 = 0.7, BETA2 = 0.98, EPS = 1e-8;      // the momentum numbers of the optimizer (NAdam)
// How much each weight usually differs between people (fsrs-rs PARAMS_STDDEV): a weight that varies little is pulled back harder.
// 9999 = the four start stabilities are not pulled at all.
const SPREAD = [
  9999, 9999, 9999, 9999, 0.523, 0.2528, 0.4329, 0.2966, 0.2139, 0.2889, 0.1862, 0.175, 0.3812, 0.3013, 0.9104, 0.3234, 0.2448,
  0.3273, 0.1842, 0.1735, 0.4608, 0.311, 0.864, 0.0418, 0.2596, 0.0798, 0.0682, 0.1282, 0.1397, 0.1407, 0.1489, 0.2, 0.15, 0.15
];

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// ---------- recording a calculation, to get its slopes ----------
// To improve 34 weights we need the slope of the error for each of them. Every sum below is written down in a list (the "tape"):
// its value, the one or two numbers it came from, and how much it moves when they move. Going through the list backwards then
// gives all 34 slopes at once. A number is its place in the list; places 0 to 33 are the weights.
const TAPE = 1 << 17;                             // room for 1024 answers at about 90 entries each
let V, SLOPE, FROM_A, FROM_B, BY_A, BY_B, top = 0;
function openTape(w) {
  if (!V) {
    V = new Float64Array(TAPE); SLOPE = new Float64Array(TAPE);
    FROM_A = new Int32Array(TAPE); FROM_B = new Int32Array(TAPE);
    BY_A = new Float64Array(TAPE); BY_B = new Float64Array(TAPE);
  }
  for (let i = 0; i < W7_COUNT; i++) V[i] = w[i];
  top = W7_COUNT;
}
function put(v, a, byA, b, byB) {                 // (a or b = -1: nothing)
  if (top >= TAPE) throw new Error('fsrs7-fit: the tape is too small');
  V[top] = v; FROM_A[top] = a; BY_A[top] = byA; FROM_B[top] = b; BY_B[top] = byB;
  return top++;
}
const fixed = v => put(v, -1, 0, -1, 0);
const add = (a, b) => put(V[a] + V[b], a, 1, b, 1);
const mul = (a, b) => put(V[a] * V[b], a, V[b], b, V[a]);
const div = (a, b) => put(V[a] / V[b], a, 1 / V[b], b, -V[a] / (V[b] * V[b]));
const line = (a, k, c) => put(V[a] * k + c, a, k, -1, 0);                  // a·k + c
const exp = a => { const v = Math.exp(V[a]); return put(v, a, v, -1, 0); };
const log = a => put(Math.log(V[a]), a, 1 / V[a], -1, 0);
const pow = (a, b) => { const v = Math.pow(V[a], V[b]); return put(v, a, v * V[b] / V[a], b, v * Math.log(V[a])); };
const limit = (a, lo, hi) => (V[a] < lo ? fixed(lo) : V[a] > hi ? fixed(hi) : a);       // outside its range a number no longer moves

// ---------- the FSRS-7 model on the tape ----------
// The same maths as fsrs7-model.js, without its rounding to 8 decimals. Kept in the same order, so the two can be read side by side.
const { sMin, sMax, dMin, dMax } = BOUNDS7;       // (the fast trace has the same limits as the slow one)
const startD = g => limitD(line(add(4, line(exp(line(5, g - 1, 0)), -1, 0)), 1, 1));
const limitS = a => limit(a, sMin, sMax);
const limitD = a => limit(a, dMin, dMax);

// The parts that depend on the weights alone (worked out once per card).
function sharedParts() {
  const decay = line(limit(24, 0.01, 0.95), -1, 0);
  return {
    decay,
    factor: line(pow(26, div(fixed(1), decay)), 1, -1),
    byDTime: line(32, 1, -0.3), byDWeight: line(31, 1, -0.5), fastPower: line(33, 1, -0.3), minusW29: line(29, -1, 0), logW25: log(25),
    easyD: line(add(4, line(exp(line(5, 3, 0)), -1, 0)), 0.01, 0.01),                      // 0.01 × the start difficulty of Easy
    grow: [7, 15].map(start => exp(line(start, 1, -1.5))), minusPower: [8, 16].map(i => line(i, -1, 0))
  };
}
// The chance of remembering after t days, and the fast trace's own part of it.
function recall(c, s, sf, d, t) {
  const fastDecay = line(limit(mul(23, pow(sf, c.fastPower)), 0.01, 0.95), -1, 0);
  const x = div(c.logW25, fastDecay);
  const fastFactor = line(exp(V[x] > 60 ? fixed(60) : x), 1, -1);
  const fast = pow(line(div(fastFactor, sf), t, 1), fastDecay);
  const d5 = line(d, 1, -5);
  const slow = pow(line(div(mul(c.factor, exp(mul(d5, c.byDTime))), s), t, 1), c.decay);
  const weight1 = mul(27, pow(sf, c.minusW29));
  const weight2 = mul(mul(28, pow(s, 30)), exp(mul(d5, c.byDWeight)));
  return { fast, r: line(div(add(mul(weight1, fast), mul(weight2, slow)), add(weight1, weight2)), 0.99998, 1e-5) };
}
// The new stability of one trace (start = 7 the slow one, 15 the fast one).
function newStability(c, s, d, r, g, start) {
  const k = start === 7 ? 0 : 1, missed = line(r, -1, 1);
  const fail = mul(mul(start + 3, line(pow(line(s, 1, 1), start + 4), 1, -1)), exp(mul(missed, start + 5)));
  const capped = V[s] > V[fail] ? fail : s;
  if (g === 1) return capped;
  let grow = mul(mul(c.grow[k], line(d, -1, 11)), mul(pow(s, c.minusPower[k]), line(exp(mul(missed, start + 2)), 1, -1)));
  if (g === 2) grow = mul(grow, start + 6);
  if (g === 4) grow = mul(grow, start + 7);
  const success = mul(s, line(grow, 1, 1));
  return V[capped] < V[success] ? success : capped;
}

// The error (log loss) summed over some histories, and its slope for each of the 34 weights.
// Each history needs `wt` (withRecency7): how much each answer counts, 0 for one that is not predicted.
// Returns { loss (a sum), grad: Float64Array(34) }.
export function lossAndGrad7(cards, w) {
  const grad = new Float64Array(W7_COUNT);
  let loss = 0;
  for (const { ratings, tFrac, wt, length } of cards) {
    openTape(w);
    const c = sharedParts();
    let g = ratings[0];
    let s = limitS(g - 1), sf = limitS(line(g - 1, 0.8, 0)), d = startD(g);
    for (let i = 1; i < length; i++) {
      g = ratings[i];
      const { r, fast } = recall(c, s, sf, d, tFrac[i]);
      if (wt[i]) {
        const p = clamp(V[r], 1e-5, 1 - 1e-5), y = g > 1;
        loss -= wt[i] * Math.log(y ? p : 1 - p);
        SLOPE[r] += wt[i] * (y ? -1 / p : 1 / (1 - p));
      }
      if (i === length - 1) break;                // nothing is predicted after this one
      const slow = newStability(c, s, d, r, g, 7);
      let quick = newStability(c, sf, d, fast, g, 15);
      if (g === 1) { const most = line(slow, 0.8, 0); if (V[quick] > V[most]) quick = most; }
      let change = line(6, 3 - g, 0);
      if (g === 1) change = mul(change, line(r, 1, 0.1));
      d = limitD(add(c.easyD, line(add(d, mul(line(d, -1, 10), line(change, 1 / 9, 0))), 0.99, 0)));
      s = limitS(slow); sf = limitS(quick);
    }
    for (let k = top - 1; k >= W7_COUNT; k--) {   // backwards through the tape
      const slope = SLOPE[k];
      SLOPE[k] = 0;
      if (!slope) continue;                       // (0, or not a number)
      if (FROM_A[k] >= 0) SLOPE[FROM_A[k]] += slope * BY_A[k];
      if (FROM_B[k] >= 0) SLOPE[FROM_B[k]] += slope * BY_B[k];
    }
    for (let k = 0; k < W7_COUNT; k++) { grad[k] += SLOPE[k]; SLOPE[k] = 0; }
  }
  for (let k = 0; k < W7_COUNT; k++) if (!Number.isFinite(grad[k])) grad[k] = 0;
  return { loss, grad };
}

// ---------- which answers count, and how much ----------
// x = an answer's place in time among all the predicted ones (0 = the oldest, towards 1 = the newest). Nearly flat, then a steep rise
// at the very end: the newest answers count up to 15 times as much as old ones.
export const recency7 = x => 0.0667 + 0.9333 * Math.pow(x, 11.25);

// Histories ready to train on: with `wt` (see lossAndGrad7), `length` (answers up to the last predicted one) and `count` (predictions).
// Replayed Play answers (scored = 0) move the memory but are never predicted. Cards with nothing to predict are left out.
export function withRecency7(cards, maxLength = FIT7_DEFAULTS.maxLength) {
  let n = 0;
  for (const c of cards) for (let i = 1; i < c.ratings.length; i++) if (c.scored[i]) n++;
  const times = new Float64Array(n);
  n = 0;
  for (const c of cards) for (let i = 1; i < c.ratings.length; i++) if (c.scored[i]) times[n++] = c.seq[i];
  times.sort();
  const place = t => { let lo = 0, hi = n; while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] < t) lo = mid + 1; else hi = mid; } return lo; };
  const out = [];
  for (const c of cards) {
    const most = Math.min(c.ratings.length, maxLength), wt = new Float64Array(most);
    let length = 0, count = 0;
    for (let i = 1; i < most; i++) if (c.scored[i]) { wt[i] = recency7(place(c.seq[i]) / n); length = i + 1; count++; }
    if (count) out.push({ ratings: c.ratings, tFrac: c.tFrac, wt, length, count });
  }
  return out;
}

// Cards of about the same length together, about `size` predictions per batch.
export function buildBatches7(cards, size = FIT7_DEFAULTS.batchSize) {
  const sorted = cards.map((c, i) => [c, i]).sort((a, b) => a[0].length - b[0].length || a[1] - b[1]).map(x => x[0]);
  const batches = [];
  let batch = [], n = 0;
  for (const c of sorted) {
    if (batch.length && n + c.count > size) { batches.push(batch); batch = []; n = 0; }
    batch.push(c); n += c.count;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

// ---------- the fit ----------
// A generator, like fit() in fsrs-fit.js: each `yield` is { done, total }, the result is what it returns: the 34 weights.
export function* fit7(cards, config) {
  const cfg = { ...FIT7_DEFAULTS, ...config };
  const train = withRecency7(cards, cfg.maxLength);
  if (train.reduce((n, c) => n + c.count, 0) < MIN_PREDICTIONS) return [...W7_DEFAULT];
  const batches = buildBatches7(train, cfg.batchSize);
  const steps = Math.min(cfg.maxSteps, batches.length * cfg.epochs);
  const rng = mulberry32(cfg.seed);
  const order = batches.map((_, i) => i);
  const m = new Float64Array(W7_COUNT), v = new Float64Array(W7_COUNT);
  let w = [...W7_DEFAULT];
  for (let step = 0; step < steps; step++) {
    const at = step % order.length;
    if (at === 0) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const { grad } = lossAndGrad7(batches[order[at]], w);
    const lr = cfg.lr * (1 + Math.cos(Math.PI * step / steps)) / 2;
    const fix1 = 1 - BETA1 ** (step + 1), fix1Next = 1 - BETA1 ** (step + 2), fix2 = 1 - BETA2 ** (step + 1);
    for (let k = 0; k < W7_COUNT; k++) {
      const g = grad[k];
      m[k] = BETA1 * m[k] + (1 - BETA1) * g;
      v[k] = BETA2 * v[k] + (1 - BETA2) * g * g;
      const momentum = BETA1 * m[k] / fix1Next + (1 - BETA1) * g / fix1;
      const pull = cfg.pull / (SPREAD[k] * SPREAD[k]) * (w[k] - W7_DEFAULT[k]);
      w[k] -= lr * (momentum / (Math.sqrt(v[k] / fix2) + EPS) + pull);
    }
    w = clipWeights7(w);
    yield { done: step + 1, total: steps };
  }
  return clipWeights7(w.map(x => Math.round(x * 1e6) / 1e6));
}

// ---------- the keep rule ----------
// How well weights predict the scored reviews on a later day than the answer before (the same reviews, numbers and rule as
// evaluate() and isBetter() in fsrs-fit.js, so the FSRS-6 and FSRS-7 sheets mean the same thing), with the same fields.
export function evaluate7(cards, w) {
  const BINS = 20, count = new Float64Array(BINS), pred = new Float64Array(BINS), seen = new Float64Array(BINS);
  let n = 0, loss = 0, recalled = 0;
  for (const { ratings, scored, deltas, tFrac } of cards) {
    let last = ratings.length - 1;
    while (last > 0 && !(scored[last] && deltas[last] > 0)) last--;
    if (!last) continue;
    let st = initState7(w, ratings[0]);
    for (let i = 1; i <= last; i++) {
      const r = forgettingCurve7(w, st, tFrac[i]);
      if (scored[i] && deltas[i] > 0) {
        const p = clamp(r, 1e-6, 1 - 1e-6), y = ratings[i] > 1 ? 1 : 0, b = Math.min(BINS - 1, Math.floor(p * BINS));
        loss -= Math.log(y ? p : 1 - p);
        count[b]++; pred[b] += p; seen[b] += y; recalled += y; n++;
      }
      st = nextState7(w, st, tFrac[i], ratings[i], r);
    }
  }
  let sq = 0, noise = 0, sumPred = 0;
  for (let b = 0; b < BINS; b++) if (count[b]) { sq += (pred[b] - seen[b]) ** 2 / count[b]; noise += pred[b] / count[b] * (1 - pred[b] / count[b]); sumPred += pred[b]; }
  const mean = x => (n ? x / n : 0);
  return { logLoss: mean(loss), rmse: Math.sqrt(mean(sq)), n, recalled, meanPred: mean(sumPred), noise: Math.sqrt(mean(noise)) };
}
export function judge7(cards, current, fitted) {
  const before = evaluate7(cards, current), after = evaluate7(cards, fitted);
  return { before, after, better: isBetter(before, after) };
}

// The whole decision, as the Optimize sheet makes it: fit on the first 80% of the days, judge on the last 20%, and only if the new
// weights win there, fit again on everything. The same steps and the same kind of result as fitChecked() in fsrs-fit.js.
//   input = { cards (fsrs-data.js histories), current (the 34 weights in use; default the standard ones), config }
export function* fitChecked7(input) {
  const { cards, config } = input;
  const current = clipWeights7(input.current || W7_DEFAULT);
  const needed = config?.minReviews ?? FIT7_DEFAULTS.minReviews;
  let reviews = 0, longTerm = 0, usable = 0;
  for (const c of cards) {
    let any = false;
    for (let i = 0; i < c.scored.length; i++) if (c.scored[i]) { reviews++; any = true; if (i > 0 && c.deltas[i] > 0) longTerm++; }
    if (any) usable++;
  }
  if (reviews < needed || longTerm === 0) return { status: 'not-enough', reviews, needed };
  const totals = { reviews, cards: usable, longTerm };
  const inner = function* (list, from, to) {
    const it = fit7(list, config);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
      yield { phase: 'finding', progress: from + (to - from) * r.value.done / r.value.total };
    }
  };
  const { head, test } = splitHistories(cards, HOLDOUT_SHARE);
  const headFitted = yield* inner(head, 0, 0.45);
  yield { phase: 'check', progress: 0.47 };
  const { before, after, better } = judge7(test, current, headFitted);
  yield { phase: 'check', progress: 0.5 };
  if (before.n < HOLDOUT_MIN) return { status: 'same', reason: 'little', before, after, ...totals };
  if (!better) return { status: 'same', reason: 'no-better', before, after, ...totals };
  const w = yield* inner(cards, 0.5, 1);
  return { status: 'better', w, headFitted, current, before, after, tested: before.n, ...totals };
}
