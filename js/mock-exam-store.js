// What the Practice test remembers (the rules for it are in mock-exam-logic.js).
//   the test in progress   localStorage, written at every change (it is synchronous, so a reload right after an answer keeps it)
//   last choices per deck, results history   the settings "testPrefs" and "testHistory": kept on this device and in backup
//                          files, but not synced (see CHANGELOG.md, v4.37: two devices would overwrite each other's lists)
// Every storage call is wrapped: private windows and blocked storage must not break the test (it just can't be resumed).

import * as db from './db.js';
import { parseRun, cleanPrefs, cleanHistory, cleanCfg, addResult } from './mock-exam-logic.js';

const RUN = 'study-sprint-test-run', STATE = 'study-sprint-test-state';
export const KEYS = [RUN, STATE];     // for the "storage" event: another tab changed the test

let mem = null;          // used when storage is blocked: the test works but cannot be resumed after a reload
export let persistent = true;
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };

// The saved test { run, state }, or null. A finished one is kept (state.done) until another test starts, so a reload on the results
// screen shows them again.
export const loadSaved = (now = Date.now()) => (mem ? { run: mem.run, state: mem.state } : parseRun(read(RUN), read(STATE), now));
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
export const saveState = state => { if (mem) { mem.state = state; return true; } return write(STATE, JSON.stringify(state)); };
export function clearSaved() { mem = null; try { localStorage.removeItem(RUN); localStorage.removeItem(STATE); } catch { /* nothing to clear */ } }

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
