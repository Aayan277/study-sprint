// Tests for js/fsrs7-fit.js (fitting FSRS-7's 34 weights to your own reviews). Run with: node tests/fsrs7-fit.test.js
// All the histories here are made up by a program from a fixed seed. How it does on real histories: docs/design/fsrs7-optimizer-plan.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { W7_DEFAULT, W7_COUNT, clipWeights7, initState7, nextState7, forgettingCurve7 } from '../js/fsrs7-model.js';
import { lossAndGrad7, recency7, withRecency7, buildBatches7, fit7, fitChecked7, evaluate7, judge7, FIT7_DEFAULTS } from '../js/fsrs7-fit.js';
import { mulberry32, splitHistories, HOLDOUT_MIN } from '../js/fsrs-fit.js';
import { healthFit, classifyFit } from '../js/fit-health.js';
import { MIN_REVIEWS } from '../js/fsrs-data.js';

// Someone whose memory really differs from the standard weights: shorter starts, faster forgetting.
const FORGETFUL = clipWeights7(W7_DEFAULT.map((x, i) => (i < 4 ? x * 0.35 : i === 7 ? x - 0.5 : i === 5 ? x * 1.2 : x)));

// Histories answered by the model itself with the weights `w`: some repeats minutes later, the rest days apart.
function synth(w, n, seed, len = 9) {
  const rng = mulberry32(seed), out = [];
  for (let c = 0; c < n; c++) {
    const day0 = 1000 + Math.floor(rng() * 200);
    const u = rng();
    let g = u < 0.25 ? 1 : u < 0.4 ? 2 : u < 0.9 ? 3 : 4, t = day0 + 0.4 + rng() / 100;
    const deltas = [0], ratings = [g], tFrac = [0], seq = [t];
    let st = initState7(w, g);
    for (let i = 1; i < len; i++) {
      const gap = g === 1 && rng() < 0.6 ? 0.005 + rng() * 0.01 : Math.max(0.6, st.stability * Math.exp((rng() - 0.5) * 1.6));
      const r = forgettingCurve7(w, st, gap);
      g = rng() < r ? (rng() < 0.1 ? 2 : rng() < 0.9 ? 3 : 4) : 1;
      deltas.push(Math.floor(t + gap) - Math.floor(t)); ratings.push(g); tFrac.push(gap);
      t += gap; seq.push(t);
      st = nextState7(w, st, gap, g, r);
    }
    out.push({ cardId: 'c' + c, day0, deltas: Int32Array.from(deltas), ratings: Uint8Array.from(ratings), scored: new Uint8Array(len).fill(1), tFrac: Float64Array.from(tFrac), seq: Float64Array.from(seq) });
  }
  return out;
}
const W6 = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];      // FSRS-6's standard weights
const drain = it => { for (;;) { const r = it.next(); if (r.done) return r.value; } };

// The same error worked out with the app's own model (fsrs7-model.js).
function plainLoss(cards, w) {
  let loss = 0;
  for (const { ratings, tFrac, wt, length } of cards) {
    let st = initState7(w, ratings[0]);
    for (let i = 1; i < length; i++) {
      const r = forgettingCurve7(w, st, tFrac[i]), p = Math.min(Math.max(r, 1e-5), 1 - 1e-5);
      if (wt[i]) loss -= wt[i] * Math.log(ratings[i] > 1 ? p : 1 - p);
      st = nextState7(w, st, tFrac[i], ratings[i], r);
    }
  }
  return loss;
}

test('the error is the one of the model the scheduler uses', () => {
  const train = withRecency7(synth(FORGETFUL, 60, 3));
  for (const w of [W7_DEFAULT, FORGETFUL]) {
    const a = lossAndGrad7(train, w).loss, b = plainLoss(train, w);
    assert.ok(Math.abs(a - b) < 1e-5 * b, `${a} vs ${b}`);
  }
});

test('the 34 slopes match what happens when each weight is moved a little', () => {
  const train = withRecency7(synth(FORGETFUL, 60, 4));
  // (numbers away from the standard ones, so no weight sits exactly where a limit starts)
  const rng = mulberry32(5), w = clipWeights7(FORGETFUL.map(x => x * (1 + 0.1 * (rng() - 0.5))));
  const { grad } = lossAndGrad7(train, w);
  let used = 0;
  for (let k = 0; k < W7_COUNT; k++) {
    const h = 1e-6 * Math.max(1, Math.abs(w[k]));
    const at = x => lossAndGrad7(train, w.map((v, i) => (i === k ? x : v))).loss;
    const slope = (at(w[k] + h) - at(w[k] - h)) / (2 * h);
    assert.ok(Math.abs(grad[k] - slope) < 1e-4 * Math.max(1, Math.abs(slope)), `w${k}: ${grad[k]} vs ${slope}`);
    if (Math.abs(slope) > 1e-6) used++;
  }
  assert.ok(used >= 32, `${used} weights matter for these histories`);
});

test('newer answers count more; replayed Play answers are never predicted; long histories are cut', () => {
  assert.ok(Math.abs(recency7(0) - 0.0667) < 1e-12 && Math.abs(recency7(1) - 1) < 1e-12 && recency7(0.5) < 0.07);
  const cards = synth(W7_DEFAULT, 20, 6);
  cards[0].scored[3] = 0;                                            // a Play answer
  cards[1].scored.fill(0); cards[1].scored[0] = 1;                   // nothing to predict: left out
  const train = withRecency7(cards);
  assert.equal(train.length, 19);
  assert.equal(train[0].wt[0], 0);
  assert.equal(train[0].wt[3], 0);
  assert.equal(train[0].count, 7);
  const all = cards.flatMap((c, k) => (k === 1 ? [] : [...c.seq].slice(1).map((t, i) => [t, train[k ? k - 1 : 0].wt[i + 1]]))).filter(x => x[1]).sort((a, b) => a[0] - b[0]);
  assert.ok(all.every((x, i) => i === 0 || x[1] >= all[i - 1][1]), 'the weight only grows with time, across all cards');
  assert.ok(withRecency7(cards, 4).every(c => c.length <= 4));
});

test('batches hold every card once, about batchSize predictions each', () => {
  const train = withRecency7(synth(W7_DEFAULT, 200, 7));
  const batches = buildBatches7(train, 192);
  assert.equal(new Set(batches.flat()).size, train.length);
  assert.equal(batches.flat().length, train.length);
  for (const b of batches) assert.ok(b.reduce((n, c) => n + c.count, 0) <= 192);
});

test('the fit finds weights that predict better than the standard ones, inside their ranges, the same every time', () => {
  const cards = synth(FORGETFUL, 400, 8), fresh = synth(FORGETFUL, 400, 9);
  const w = drain(fit7(cards));
  assert.equal(w.length, W7_COUNT);
  assert.deepEqual(clipWeights7(w), w);
  assert.deepEqual(drain(fit7(cards)), w);
  const standard = evaluate7(fresh, W7_DEFAULT).logLoss, fitted = evaluate7(fresh, w).logLoss, truth = evaluate7(fresh, FORGETFUL).logLoss;
  // (the pull towards the standard weights keeps it from going all the way with this few answers)
  assert.ok(fitted < standard - 0.4 * (standard - truth), `standard ${standard}, fitted ${fitted}, truth ${truth}`);
});

test('the fit stops at 400 steps however large the history, and with almost nothing keeps the standard weights', () => {
  const it = fit7(synth(W7_DEFAULT, 1500, 10));
  const first = it.next().value;
  assert.deepEqual(first, { done: 1, total: FIT7_DEFAULTS.maxSteps });
  assert.deepEqual(drain(fit7(synth(W7_DEFAULT, 5, 11))), [...W7_DEFAULT]);
  assert.deepEqual(drain(fit7([])), [...W7_DEFAULT]);
});

test('odd histories (answers at the same moment, years apart, a thousand long) give finite weights', () => {
  const odd = synth(W7_DEFAULT, 60, 12);
  odd[0].tFrac.fill(0); odd[1].tFrac.fill(20000, 1); odd[2].ratings.fill(1); odd[3].ratings.fill(4);
  odd.push(...synth(W7_DEFAULT, 1, 13, 1100));
  const w = drain(fit7(odd));
  assert.ok(w.every(Number.isFinite));
  assert.deepEqual(clipWeights7(w), w);
});

test('evaluate7 scores real answers on a later day only', () => {
  const cards = synth(W7_DEFAULT, 50, 14);
  const n = cards.reduce((a, c) => a + c.deltas.filter((d, i) => i && d > 0).length, 0);
  assert.equal(evaluate7(cards, W7_DEFAULT).n, n);
  cards[0].scored.fill(0);
  assert.equal(evaluate7(cards, W7_DEFAULT).n, n - cards[0].deltas.filter(d => d > 0).length);
  const none = evaluate7([], W7_DEFAULT);
  assert.deepEqual([none.logLoss, none.rmse, none.n], [0, 0, 0]);
});

test('the health check can judge FSRS-7 weights: the right ones fit, the standard ones are worse for this person', () => {
  const cards = synth(FORGETFUL, 1500, 20), today = Math.max(...cards.map(c => Math.floor(c.seq.at(-1))));
  const check = w => drain(healthFit({ seven: true, cards, w, today }));
  const right = check(FORGETFUL), standard = check(W7_DEFAULT);
  assert.equal(right.status, 'ok');
  assert.ok(right.logLoss < standard.logLoss && right.rmse < standard.rmse, JSON.stringify([right, standard]));
  assert.equal(classifyFit(right).calibGrade, 'good');
  // the same fields as the FSRS-6 check, worked out the same way
  const e = evaluate7(cards, FORGETFUL);
  assert.deepEqual(Object.keys(right), Object.keys(drain(healthFit({ cards, w: W6, bounds: W6.map(() => [0, 200]), today }))));
  assert.ok(e.meanPred > 0.5 && e.meanPred < 1 && e.noise > 0 && e.noise < 0.05 && e.recalled <= e.n);
});

// ---------- the whole decision ----------
test('fitChecked7: too few reviews; then "better" is a fit on everything, judged on the newest fifth', () => {
  assert.equal(FIT7_DEFAULTS.minReviews, MIN_REVIEWS);               // the sheet and the fit agree on when it is offered
  assert.equal(drain(fitChecked7({ cards: synth(FORGETFUL, 30, 15) })).status, 'not-enough');
  const cards = synth(FORGETFUL, 400, 16);
  const seen = [], it = fitChecked7({ cards });
  let r;
  while (!(r = it.next()).done) seen.push(r.value.progress);
  const v = r.value;
  assert.equal(v.status, 'better');
  assert.ok(v.after.logLoss < v.before.logLoss && v.tested >= HOLDOUT_MIN);
  assert.deepEqual(v.w, drain(fit7(cards)));
  const { head, test: held } = splitHistories(cards, 0.8);
  assert.deepEqual(v.headFitted, drain(fit7(head)), 'the judged weights never saw the newest answers');
  assert.deepEqual(judge7(held, W7_DEFAULT, v.headFitted).after, v.after);
  assert.ok(seen.every((p, i) => p <= 1 && (i === 0 || p >= seen[i - 1])), 'progress only goes up');
});

test('fitChecked7: weights that are already right are kept, and so are any when there is little to judge on', () => {
  const same = drain(fitChecked7({ cards: synth(FORGETFUL, 400, 17), current: FORGETFUL }));
  assert.deepEqual([same.status, same.reason, same.w], ['same', 'no-better', undefined]);
  // (many answers on the first days, hardly any on a later day)
  const short = synth(FORGETFUL, 250, 18, 2);
  for (const c of short.slice(60)) { c.deltas[1] = 0; c.tFrac[1] = 0.01; }
  const little = drain(fitChecked7({ cards: short }));
  assert.deepEqual([little.status, little.reason], ['same', 'little']);
});

test('the split cuts the FSRS-7 lists with the history', () => {
  const cards = synth(W7_DEFAULT, 80, 19);
  const { head, test: held } = splitHistories(cards, 0.8);
  for (const c of head) assert.ok(c.tFrac.length === c.ratings.length && c.seq.length === c.ratings.length);
  held.forEach((c, k) => assert.ok(c.tFrac === cards[k].tFrac && c.seq === cards[k].seq));
});
