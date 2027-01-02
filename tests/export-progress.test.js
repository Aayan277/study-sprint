// Tests for js/export-progress.js (your progress in an exported Anki deck). Run with: node tests/export-progress.test.js
// (The files were also imported into the real Anki 26.11 and 24.6.3 when this was written: every due date came out on the right day.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ankiContents } from '../js/export.js';
import { ankiCardId, ankiProgress, hasProgress, uniqueTimes } from '../js/export-progress.js';
import { replayHistory } from '../js/anki.js';
import { dayStart } from '../js/days.js';
import { reverseOf } from '../js/reverse.js';

const DAY = 86400000, NOW = new Date(2027, 0, 15, 14, 30).getTime();
const card = (id, extra = {}) => ({ id, front: id, back: 'b', tags: [], deckName: 'D', ...extra });
const state = (cardId, extra = {}) => ({ cardId, state: 2, due: NOW + 10 * DAY, scheduledDays: 12, stability: 12.34567, difficulty: 5.5, reps: 3, lapses: 1, learningSteps: 0, lastReview: NOW - 2 * DAY, ...extra });
const log = (cardId, daysAgo, rating, st, extra = {}) => ({ cardId, timestamp: NOW - daysAgo * DAY, source: 'review', rating, state: st, ms: 4000, ...extra });
const make = async (cards, states = [], logs = [], opts = {}) => {
  const p = ankiProgress(cards, new Map(states.map(s => [s.cardId, s])), logs, { now: NOW, ...opts });
  const out = await ankiContents({ id: 'd', name: 'D' }, cards, NOW, p);
  const nid = new Map(out.notes.map(n => [n.flds.split('\x1f')[0], n.id]));
  const one = front => out.cards.find(c => c.nid === nid.get(front));
  return { ...out, one, history: front => out.revlog.filter(r => r.cid === one(front).id) };
};
// The study day an Anki day number means.
const dayOf = (col, n) => { const d = new Date(col.crt * 1000); d.setDate(d.getDate() + n); return dayStart(d.getTime()); };

test('without progress nothing changes: new cards, no history', async () => {
  const out = await ankiContents({ id: 'd', name: 'D' }, [card('a', { suspended: true })], NOW);
  assert.deepEqual(out.revlog, []);
  assert.equal(out.cards[0].type, 0);
  assert.equal(out.cards[0].queue, 0);
  assert.equal(JSON.parse(out.col.conf).schedVer, undefined);
});

test('a review card is due on the same study day, whatever the hour, overdue or years away', async () => {
  const states = [], cards = [];
  for (const d of [-400, -90, -1, 0, 1, 2, 60, 120, 200, 365, 3000]) for (const [h, m] of [[0, 0], [3, 59], [4, 0], [12, 0], [23, 59]]) {
    const t = new Date(NOW); t.setDate(t.getDate() + d); t.setHours(h, m, 0, 0);
    const id = `${d}/${h}`; cards.push(card(id)); states.push(state(id, { due: t.getTime() }));
  }
  const out = await make(cards, states);
  for (const s of states) {
    const c = out.one(s.cardId);
    assert.ok(Number.isInteger(c.due) && c.due >= 0, s.cardId);
    assert.equal(dayOf(out.col, c.due), dayStart(s.due), s.cardId);
    assert.deepEqual([c.type, c.queue, c.ivl, c.reps, c.lapses], [2, 2, 12, 3, 1]);
  }
  assert.equal(JSON.parse(out.col.conf).creationOffset, new Date(out.col.crt * 1000).getTimezoneOffset());
});

test('FSRS memory goes along, with your own decay when you have one', async () => {
  const d = async opts => JSON.parse((await make([card('a')], [state('a')], [], opts)).one('a').data);
  assert.deepEqual(await d(), { s: 12.3457, d: 5.5, decay: 0.154, lrt: Math.floor((NOW - 2 * DAY) / 1000) });
  assert.equal((await d({ w20: 0.3 })).decay, 0.3);
});

test('learning and relearning cards: a time within today, a day number for a longer step', async () => {
  const due = NOW + 600000;
  const out = await make([card('l0'), card('l1'), card('re'), card('long')], [
    state('l0', { state: 1, due }), state('l1', { state: 1, due, learningSteps: 1 }), state('re', { state: 3, due, scheduledDays: 0 }), state('long', { state: 1, due: NOW + 3 * DAY, learningSteps: 1 })]);
  const at = f => { const c = out.one(f); return [c.type, c.queue, c.ivl, c.left]; };
  assert.deepEqual(at('l0'), [1, 1, 0, 2]);
  assert.deepEqual(at('l1'), [1, 1, 0, 1]);
  assert.deepEqual(at('re'), [3, 1, 1, 1]);
  assert.deepEqual(at('long'), [1, 3, 0, 1]);
  assert.equal(out.one('l0').due, Math.floor(due / 1000));
  assert.equal(dayOf(out.col, out.one('long').due), dayStart(NOW + 3 * DAY));
});

test('suspended and buried cards stay so; a bury that is over does not', async () => {
  const out = await make([card('s', { suspended: true }), card('n', { suspended: true }), card('b', { buriedUntil: NOW + 1000 }), card('o', { buriedUntil: NOW - 1000 })], ['s', 'b', 'o'].map(id => state(id)));
  assert.deepEqual(['s', 'n', 'b', 'o'].map(f => [out.one(f).type, out.one(f).queue]), [[2, -1], [0, -1], [2, -3], [2, 2]]);
});

test('a new or damaged schedule goes out as a new card', async () => {
  const out = await make([card('n'), card('x'), card('y')], [state('x', { due: NaN }), state('y', { due: 1e16 })], [log('n', 0, 3, 0, { timestamp: 1e16 })]);
  assert.deepEqual(['n', 'x', 'y'].map(f => [out.one(f).type, out.one(f).queue, out.one(f).data]), [[0, 0, ''], [0, 0, ''], [0, 0, '']]);
  assert.deepEqual(out.revlog, []);
  // Odd numbers in a schedule that can be used never leave an empty column (Anki's tables refuse one).
  const odd = await make([card('o')], [state('o', { state: 1, learningSteps: 'x', reps: undefined, lapses: null, scheduledDays: NaN, stability: NaN, lastReview: null })], [log('o', 2, 3, 0, { ms: undefined })]);
  for (const row of [...odd.cards, ...odd.revlog]) for (const [k, v] of Object.entries(row)) assert.ok(k === 'data' || Number.isFinite(v), `${k}: ${v}`);
});

test('the history: buttons, kinds, gaps and ease', async () => {
  const logs = [log('a', 2, 3, 2), log('a', 30, 3, 0), log('a', 30 - 600 / 86400, 3, 1), log('a', 20, 1, 2), log('a', 20 - 600 / 86400, 3, 3)];      // (any order)
  const out = await make([card('a')], [state('a')], logs);
  const rows = out.history('a');
  assert.deepEqual(rows.map(r => r.ease), [3, 3, 1, 3, 3]);
  assert.deepEqual(rows.map(r => r.type), [0, 0, 1, 2, 1]);
  assert.deepEqual(rows.map(r => r.ivl), [-600, 10, -600, 18, 12]);
  assert.deepEqual(rows.map(r => r.lastIvl), [0, -600, 10, -600, 18]);
  assert.deepEqual(rows.map(r => r.factor), [0, 0, 2300, 2300, 2300]);
  assert.equal(out.one('a').factor, 2300);
  assert.equal(rows[0].id, NOW - 30 * DAY);
});

test('only answers that changed a schedule are written, and the ease never goes under 130%', async () => {
  const logs = [log('a', 50, 3, 0), log('a', 45, 1, 2, { source: 'play' }), log('a', 44, 3, 2, { source: 'play', applied: true }), log('a', 43, 3, 2, { source: 'anki' }),
    ...[40, 39, 38, 37, 36, 35, 34].map(d => log('a', d, 1, 2))];
  const out = await make([card('a')], [state('a')], logs);
  assert.equal(out.history('a').length, 10);
  assert.equal(out.one('a').factor, 1300);
  assert.equal(hasProgress([card('a')], new Map(), [logs[1]]), false);
  assert.equal(hasProgress([card('a')], new Map(), [logs[2]]), true);
  assert.equal(hasProgress([card('a', { suspended: true })], new Map(), []), true);
});

test('a card reset to new gets a Forget row, so old answers do not count', async () => {
  const gone = await make([card('a')], [], [log('a', 9, 4, 0), log('a', 2, 3, 2)]);
  assert.equal(gone.one('a').type, 0);
  const last = gone.history('a').at(-1);
  assert.deepEqual([last.ease, last.type, last.factor, last.ivl], [0, 4, 0, 0]);
  const again = await make([card('a')], [state('a')], [log('a', 9, 4, 0), log('a', 5, 1, 2), log('a', 2, 3, 0)]);
  assert.deepEqual(again.history('a').map(r => r.type), [0, 1, 4, 0]);
  assert.equal(again.one('a').factor, 2500);
});

test('exporting again later gives the same cards and history ids, so Anki ties old history rows to the card again', async () => {
  const cards = [card('a'), card('b')], logs = [log('a', 30, 3, 0), log('a', 20, 3, 2)];
  const one = await make(cards, [state('a')], logs);
  const two = await ankiContents({ id: 'd', name: 'D' }, cards, NOW + 5 * DAY, ankiProgress(cards, new Map([['a', state('a')]]), [...logs, log('a', -1, 3, 2)], { now: NOW + 5 * DAY }));
  assert.deepEqual(two.cards.map(c => c.id), one.cards.map(c => c.id));
  assert.deepEqual(two.revlog.slice(0, 2).map(r => [r.id, r.cid]), one.revlog.map(r => [r.id, r.cid]));
  const taken = new Set(), ids = Array.from({ length: 50000 }, (_, i) => ankiCardId('card-' + i, taken));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => Number.isSafeInteger(id) && id >= 1.2e12 && id < 1.76e12));
  const same = new Set(); assert.equal(ankiCardId('x', same) + 1, ankiCardId('x', same));
});

test("history that came from Anki is 1 ms later than Anki's own rows, which a deleted deck leaves behind", async () => {
  const out = await make([card('a')], [state('a')], [log('a', 30, 3, 0, { source: 'anki' }), log('a', 2, 3, 2)]);
  assert.deepEqual(out.revlog.map(r => r.id), [NOW - 30 * DAY + 1, NOW - 2 * DAY]);
});

test('cloze blanks and occlusion boxes each keep their own progress', async () => {
  const text = 'The {{c1::heart}} pumps {{c2::blood}}';
  const masks = [1, 2].map(n => ({ id: 'm' + n, n, shape: 'rect', x: n / 10, y: 0.1, w: 0.1, h: 0.1 }));
  const k = [1, 2].map(n => card('k' + n, { noteId: 'Z', cloze: n, noteText: text }));
  const o = [1, 2].map(n => card('o' + n, { noteId: 'O', backImageFile: 'p.png', occlusion: { n, w: 10, h: 10, masks } }));
  const out = await make([...k, ...o], [state('k2', { scheduledDays: 7 }), state('o1', { scheduledDays: 9 })], [log('k2', 3, 3, 0), log('o1', 2, 3, 0)]);
  assert.equal(out.notes.length, 2);
  assert.deepEqual(out.cards.map(c => [c.ord, c.type, c.ivl]), [[0, 0, 0], [1, 2, 7], [0, 2, 9], [1, 0, 0]]);
  assert.deepEqual(out.revlog.map(r => r.cid), [out.cards[1].id, out.cards[2].id]);
});

test('no two history rows share a time', () => {
  assert.deepEqual(uniqueTimes([{ at: 5, cid: 1 }, { at: 5, cid: 2 }, { at: 6, cid: 3 }, { at: 9, cid: 4 }]).map(r => r.id), [5, 6, 7, 9]);
});

test('a card and its reverse card each keep their own progress', async () => {
  const f = card('f', { front: 'Q', back: 'A', noteId: 'N', created: 1 }), r = { ...reverseOf(f, 'r'), deckName: 'D' };
  const out = await make([f, r], [state('r', { scheduledDays: 40 })], [log('r', 2, 3, 0)]);
  assert.deepEqual(out.cards.map(c => [c.ord, c.type, c.ivl]), [[0, 0, 0], [1, 2, 40]]);
  assert.deepEqual(out.revlog.map(x => x.cid), [out.cards[1].id]);
});

test('coming back into Study Sprint, the history replays to the same answers', async () => {
  const logs = [log('a', 30, 3, 0), log('a', 20, 1, 2), log('a', 20 - 600 / 86400, 3, 3), log('a', 2, 4, 2)];
  const out = await make([card('a')], [state('a')], logs);
  const entries = out.history('a').map(r => ({ timestamp: r.id, ease: r.ease, ivl: r.ivl, ms: r.time, type: r.type, factor: r.factor }));
  const back = replayHistory(entries, (s, rating, t) => ({ state: 2, lastReview: t }));
  assert.deepEqual(back.logs.map(l => [l.timestamp, l.rating]), logs.map(l => [Math.round(l.timestamp), l.rating]));
  assert.ok(back.state);
});
