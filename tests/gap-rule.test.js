// Tests for "Time-saving gaps" (js/gap-rule.js) and how the scheduler uses it. Run with: node tests/gap-rule.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unevenTarget, gapDays, orderGaps, gapTimes, gapRuleOn, gapOptions, loadGapTimes } from '../js/gap-rule.js';
import { trustEligible } from '../js/own-trust.js';
import { acceptSetting, SYNCED_SETTINGS } from '../js/sync-data.js';
import { DEFAULT_SETTINGS, restoredSettings } from '../js/db.js';
import { schedulerOptions, deckSchedulerOptions } from '../js/sched-settings.js';

const DAY = 86400000, NOW = Date.UTC(2027, 0, 5, 10), W20 = 0.1542;
const near = (a, b, e = 0.002) => assert.ok(Math.abs(a - b) < e, `${a} is not near ${b}`);

test('target: lower for cards that fade fast, higher for cards that last, and lower overall', () => {
  near(unevenTarget(30, 0.9), 0.8754);              // the setting that matched plain 90% in the test on real decks
  near(unevenTarget(4, 0.9), 0.8401);
  near(unevenTarget(120, 0.9), 0.8957);
  let last = 0;
  for (const s of [0.01, 1, 4, 10, 30, 100, 400, 1000]) { const t = unevenTarget(s, 0.9); assert.ok(t >= last && t < 1); last = t; }
  for (const s of [0.001, 30, 36500]) for (const r of [0.75, 0.86, 0.9, 0.92, 0.97]) { const t = unevenTarget(s, r); assert.ok(t > 0.5 && t < 0.99, `${s} ${r} ${t}`); }
  for (const s of [3, 30, 300]) assert.ok(unevenTarget(s, 0.8) < unevenTarget(s, 0.9) && unevenTarget(s, 0.9) < unevenTarget(s, 0.97));       // the Target retention setting still counts
});

test('gap: whole days from 1 to 36,500, longer for a longer memory', () => {
  let last = 0;
  for (const s of [0.01, 0.5, 1, 3, 10, 30, 100, 1000, 36500]) { const d = gapDays(s, W20, 0.9); assert.ok(Number.isInteger(d) && d >= 1 && d <= 36500 && d >= last); last = d; }
  assert.ok(gapDays(4, W20, 0.9) > 4 * 1.5);        // plain FSRS at 90% gives the stability itself
});

test('gap: slow cards wait up to 20% longer, quick ones up to 20% less, no answer time changes nothing', () => {
  const plain = gapDays(100, W20, 0.9), typical = 11000;
  assert.equal(gapDays(100, W20, 0.9, { ms: 8000, typical }), plain);          // 8 s + 3 s is the typical cost
  assert.equal(gapDays(100, W20, 0.9, { ms: 60000, typical }), Math.round(plain * 1.2));
  assert.equal(gapDays(100, W20, 0.9, { ms: 1, typical }), Math.round(plain * 0.8));
  for (const t of [null, undefined, {}, { ms: null, typical }, { ms: 5000, typical: null }, { ms: NaN, typical }]) assert.equal(gapDays(100, W20, 0.9, t), plain);
});

test('order: Hard < Good < Easy', () => {
  assert.deepEqual(orderGaps({ 2: 5, 3: 9, 4: 20 }), { 2: 5, 3: 9, 4: 20 });
  assert.deepEqual(orderGaps({ 2: 1, 3: 1, 4: 1 }), { 2: 1, 3: 2, 4: 3 });
  assert.deepEqual(orderGaps({ 2: 9, 3: 7, 4: 8 }), { 2: 7, 3: 8, 4: 9 });
});

test('answer times: the middle of the last 5 reviews; practice and missing times are left out', () => {
  const row = (cardId, ms, t, source = 'review') => ({ cardId, ms, timestamp: t, source });
  const { byCard, typical } = gapTimes([row('a', 90000, 1), ...[5, 1, 4, 2, 3].map((s, i) => row('a', s * 1000, 10 + i)), row('b', 4000, 3), row('b', 6000, 2), row('c', 9000, 1, 'play'), row('d', undefined, 1), row('d', 0, 2)]);
  assert.deepEqual([...byCard], [['a', 3000], ['b', 5000]]);
  assert.equal(typical, (6000 + 8000) / 2);
  assert.equal(gapTimes([]).typical, null);
});

test('setting: off unless exactly true, FSRS-6 only, the same for every deck, and never part of plain scheduler options', async () => {
  assert.equal(DEFAULT_SETTINGS.gapRule, false);
  assert.ok(gapRuleOn({ gapRule: true }) && !gapRuleOn({}) && !gapRuleOn(null) && !gapRuleOn({ gapRule: 'yes' }) && !gapRuleOn({ gapRule: true, fsrsVersion: 7 }));
  const times = { byCard: new Map([['a', 5000]]), typical: 9000 };
  assert.deepEqual(gapOptions({ gapRule: true }, null, times, 'a', NOW), { gap: { ms: 5000, typical: 9000 } });
  assert.deepEqual(gapOptions({ gapRule: true }, null, times, 'z', NOW), { gap: { ms: null, typical: 9000 } });
  assert.deepEqual(gapOptions({ gapRule: false }, { options: { gapRule: true } }, times, 'a', NOW), {});
  assert.deepEqual(gapOptions({ gapRule: true }, { examDate: '2027-01-20' }, times, 'a', NOW), {});          // an exam coming up: left to the exam's rules
  assert.deepEqual(schedulerOptions({ gapRule: true }), schedulerOptions({}));
  assert.deepEqual(deckSchedulerOptions({ gapRule: true }, { options: { fuzz: false } }), deckSchedulerOptions({}, { options: { fuzz: false } }));
  assert.equal(await loadGapTimes({ gapRule: false }), null);          // off: the review log is not read (there is no database here)
});

test('setting: syncs; junk from the server or a backup is ignored', () => {
  assert.ok(SYNCED_SETTINGS.includes('gapRule'));
  for (const v of [true, false]) { assert.deepEqual(acceptSetting('gapRule', v), { ok: true, value: v }); assert.deepEqual(restoredSettings({ gapRule: v }), [['gapRule', v]]); }
  for (const v of [null, undefined, 1, 'true', {}]) { assert.deepEqual(acceptSetting('gapRule', v), { ok: false }); assert.deepEqual(restoredSettings({ gapRule: v }), []); }
});

test('the trust test leaves cards out while the rule is on (its FSRS half must be plain FSRS-6)', () => {
  assert.equal(trustEligible({ targetRetention: 0.9 }, null, NOW), true);
  assert.equal(trustEligible({ targetRetention: 0.9, gapRule: true }, null, NOW), false);
});

// ---------- in the scheduler (the real srs.js, with the local copy of ts-fsrs) ----------
const lib = fileURLToPath(new URL('../node_modules/ts-fsrs/package.json', import.meta.url));
if (!existsSync(lib)) test('SKIPPED: the scheduler tests need ts-fsrs (npm install)', { skip: true }, () => {});
else {
  register('./sim/loader.mjs', import.meta.url);
  const { rate, previewIntervals, useOwnPlan } = await import('../js/srs.js');
  const ownTools = await import('../js/own-plan.js');
  const base = { ...schedulerOptions({}), fuzz: false }, gap = { ms: 8000, typical: 11000 };
  const review = (stability, over = {}) => ({ cardId: 'c', due: NOW, stability, difficulty: 5, elapsedDays: 0, scheduledDays: Math.round(stability), learningSteps: 0, reps: 5, lapses: 0, state: 2, lastReview: NOW - Math.round(stability) * DAY, ...over });
  const strip = ({ due, scheduledDays, ...memory }) => memory;

  test('scheduler: the gap is the rule\'s, the memory stays FSRS\'s, and the due date matches the gap', () => {
    for (const s of [2, 10, 60, 400]) for (const r of [2, 3, 4]) {
      const plain = rate('c', review(s), r, base, NOW), on = rate('c', review(s), r, { ...base, gap }, NOW);
      assert.deepEqual(strip(on), strip(plain));
      assert.equal(on.due, NOW + on.scheduledDays * DAY);
      if (r === 3 && s >= 10) assert.equal(on.scheduledDays, gapDays(on.stability, W20, 0.9, gap));
    }
  });

  test('scheduler: Again, new, learning and relearning cards, FSRS-7 and no option are exactly as before', () => {
    const opts = { ...base, gap };
    assert.deepEqual(rate('c', review(20), 1, opts, NOW), rate('c', review(20), 1, base, NOW));
    for (const st of [null, review(3, { state: 1, reps: 1 }), review(3, { state: 3, lapses: 1 })]) for (const r of [1, 2, 3, 4]) assert.deepEqual(rate('c', st, r, opts, NOW), rate('c', st, r, base, NOW));
    const seven = { ...base, fsrsVersion: 7 };
    assert.deepEqual(rate('c', review(20), 3, { ...seven, gap }, NOW), rate('c', review(20), 3, seven, NOW));
  });

  test('scheduler: the buttons show the gap that is saved, in order, with and without evening out', () => {
    for (const s of [1, 2, 5, 30, 200]) for (const balance of [null, { load: new Map() }]) {
      const opts = { ...base, gap, ...(balance ? { fuzz: true, balance } : {}) };
      const shown = previewIntervals(review(s), opts, NOW);
      for (const r of [2, 3, 4]) assert.equal(rate('c', review(s), r, { ...opts, ...(balance ? { balance: { load: new Map() } } : {}) }, NOW).due - NOW, shown[r]);
      if (!balance) assert.ok(shown[2] < shown[3] && shown[3] < shown[4]);
    }
  });

  test('scheduler: a plan from the Own model wins over the rule', () => {
    useOwnPlan(ownTools);                            // (Review hands these over when an Own session starts)
    const st = review(20), ownPlan = { cardId: 'c', lastReview: st.lastReview, at: NOW, days: { 2: 3, 3: 50, 4: 90 } };
    const plain = rate('c', st, 3, { ...base, ownPlan }, NOW);
    assert.equal(plain.scheduledDays, 50);
    assert.deepEqual(rate('c', st, 3, { ...base, ownPlan, gap }, NOW), plain);
    useOwnPlan(null);
  });

  test('scheduler: the maximum interval and random fuzz still apply', () => {
    for (const r of [2, 3, 4]) assert.ok(rate('c', review(300), r, { ...base, gap, maxInterval: 30 }, NOW).scheduledDays <= 30);
    const exact = rate('c', review(60), 3, { ...base, gap }, NOW).scheduledDays;
    for (let i = 0; i < 20; i++) near(rate('c', review(60, { reps: 5 + i }), 3, { ...base, gap, fuzz: true }, NOW + i).scheduledDays / exact, 1, 0.12);
  });
}
