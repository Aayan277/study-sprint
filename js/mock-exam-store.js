// What the Practice test remembers (the rules for it are in mock-exam-logic.js).
//   the test in progress   localStorage, written at every change (it is synchronous, so a reload right after an answer keeps it)
//   last choices per deck, results history   the settings "testPrefs" and "testHistory": kept on this device and in backup
//                          files, but not synced (see CHANGELOG.md, v4.37: two devices would overwrite each other's lists)
// Every storage call is wrapped: private windows and blocked storage must not break the test (it just can't be resumed).

import * as db from './db.js';
import { recentMisses, parseRun, cleanPrefs, cleanHistory, cleanCfg, addResult } from './mock-exam-logic.js';

const RUN = 'study-sprint-test-run', STATE = 'study-sprint-test-state';
const MISSED = 'study-sprint-test-missed';      // (today.js reads it by name, so it need not load this file)
export const KEYS = [RUN, STATE];     // for the "storage" event: another tab changed the test

let mem = null;          // used when storage is blocked: the test works but cannot be resumed after a reload
export let persistent = true;
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };

// The saved test { run, state }, or null. A finished one is kept (state.done) until another test starts, so a reload on the results
// screen shows them again.
const snapshots = new WeakMap();
// A memory-only attempt must never shadow another tab's newer test.
if (typeof window !== 'undefined') window.addEventListener('storage', e => {
  if (mem && (KEYS.includes(e.key) || e.key === null)) {
    mem = null;
    persistent = true;
  }
});
export function loadSaved(now = Date.now()) {
  if (mem) return { run: mem.run, state: mem.state };
  const raw = read(STATE);
  const saved = parseRun(read(RUN), raw, now);
  if (saved) snapshots.set(saved.state, raw);
  return saved;
}
// Compare the exact last checkpoint without parsing every answer on every keystroke.
// Storage events may arrive after the user has already typed in a second tab.
export const currentCopy = state => mem ? mem.state === state : snapshots.get(state) === read(STATE);
// A test that is still being taken for this deck (not one that is finished).
export const inProgress = (deckId, now = Date.now()) => { const s = loadSaved(now); return s && !s.state.done && (!deckId || s.run.deckId === deckId) ? s : null; };
export function saveRun(run, state) {
  mem = null;
  persistent = write(RUN, JSON.stringify(run)) && write(STATE, JSON.stringify(state));
  // Blocked storage: keep it in memory (a quiet note says it cannot be resumed), and clear any
  // half-written old test so a reload can't bring it back.
  if (!persistent) { mem = { run, state }; try { localStorage.removeItem(RUN); localStorage.removeItem(STATE); } catch { /* blocked anyway */ } }
  return true;
}
// Check ownership during a batch save without parsing every question again.
export function canMark(id, i) {
  try {
    const state = mem?.state ?? JSON.parse(read(STATE));
    return state?.id === id && state.marking && state.marks[i] === null;
  } catch { return false; }
}
export function savedRunId() {
  try { return mem?.run.id ?? JSON.parse(read(STATE))?.id; } catch { return null; }
}
export function saveState(state) {
  if (mem) { mem.state = state; return true; }
  const raw = JSON.stringify(state);
  if (!write(STATE, raw)) return false;
  snapshots.set(state, raw);
  return true;
}
export function clearSaved() { mem = null; persistent = true; try { localStorage.removeItem(RUN); localStorage.removeItem(STATE); } catch { /* nothing to clear */ } }

// The questions missed in this deck's tests, for "Drill missed" on Today: { deckId, missed: { card id: when } }. It outlives the test itself
// (Done clears that). Today leaves out the ones reviewed since, and the ones older than 3 days. A test of the same deck keeps what it did not
// ask, so getting 1 of 10 right in a retest leaves the other 9; a test of another deck starts over. No typed answers are kept.
export function keepMissed(run, state, ids) {
  try {
    const before = JSON.parse(localStorage.getItem(MISSED));
    const missed = before?.deckId === run.deckId && before.missed ? before.missed : {};
    for (const q of run.questions) delete missed[q.cardId];
    for (const id of ids) missed[id] = state.finished;
    if (Object.keys(missed).length) localStorage.setItem(MISSED, JSON.stringify({ deckId: run.deckId, missed }));
    else localStorage.removeItem(MISSED);
  } catch { /* storage unavailable: Today just doesn't offer them */ }
}

// A quota can be reached *after* setup as answers grow. Keep the current
// copy available on navigation in this tab, without losing the last good disk copy.
export function checkpoint(run, state) {
  if (!saveState(state)) {
    mem = { run, state };
    persistent = false;
  }
  // A submitted test must not reopen as an unsubmitted attempt after reload.
  if (!persistent && state.done) {
    try {
      if (JSON.parse(read(STATE))?.id === run.id) {
        localStorage.removeItem(STATE);
        localStorage.removeItem(RUN);
      }
    } catch { /* storage unavailable */ }
  }
  return persistent;
}

export function progressLabel({ run, state }) {
  if (state.marking) {
    const left = run.questions.filter((q, i) => q.kind === 'self' && state.answers[i] !== null && state.marks[i] === null).length;
    return `${left} left to mark`;
  }
  const n = run.questions.length;
  return `question ${state.i + 1} of ${n} · ${state.answers.filter(a => a !== null).length} answered`;
}

// Keep only card IDs and error weights after Done. Never add typed
// answers to history, backups or synced data.
let lastTest;
function signals(run, state, score) {
  const recent = recentMisses({ run, state }, run.deckId, score);
  const justAnswered = new Set(run.questions.map(q => q.cardId).filter(id => !recent.has(id)));
  return { recent, justAnswered };
}
export function rememberTest(run, state, score) {
  lastTest = { id: run.id, deckId: run.deckId, data: signals(run, state, score) };
}
export function adaptiveSignals(deckId) {
  const saved = loadSaved();
  if (saved?.state.done && saved.run.deckId === deckId && saved.run.id !== lastTest?.id) {
    return signals(saved.run, saved.state);
  }
  return lastTest?.deckId === deckId ? lastTest.data : {};
}

// Last choices for a deck (the default choices when it has none yet).
export async function prefsFor(deckId) {
  const all = cleanPrefs((await db.getSettings()).testPrefs);
  return cleanCfg(all[deckId]);
}
export async function savePrefs(deckId, cfg) {
  const all = cleanPrefs((await db.getSettings()).testPrefs);
  all[deckId] = cleanCfg(cfg);
  await db.setSetting('testPrefs', all);
}
export async function getHistory() { return cleanHistory((await db.getSettings()).testHistory); }
export async function saveResult(deckId, result) { await db.setSetting('testHistory', addResult((await db.getSettings()).testHistory, deckId, result)); }
