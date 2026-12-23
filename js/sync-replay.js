// The same card answered on two devices before they synced. Each device worked out its new schedule from its own old one, so the server's
// "newest copy wins" keeps one answer's effect and drops the other. Both answers are in the review log (it is a union of every device's rows),
// so the schedule is rebuilt from the merged history, oldest answer first, with the app's own scheduler (srs.js rate). Only for cards that
// got review-log rows from another device in a pull and whose schedule doesn't add up to their history; normal syncs never get past the check.
//
// A rebuild is only trusted when it first reproduces this device's own schedule from the history this device had before the pull. A card
// whose history can't be replayed that way (imported from Anki, a schedule that was reset or edited by hand, FSRS-7 memory, ...) keeps the
// newest copy, as before.

import * as db from './db.js';
import { rowKind } from './fsrs-data.js';
import { deckSchedulerOptions, usesFsrs7 } from './sched-settings.js';
import { effectiveDeck } from './deck-tree.js';

const close = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) <= 1e-6 * Math.max(1, Math.abs(a ?? 0), Math.abs(b ?? 0));
export const sameMemory = (a, b) => !!a && !!b && a.state === b.state && a.reps === b.reps && a.lapses === b.lapses && close(a.stability, b.stability) && close(a.difficulty, b.difficulty);

// The rows that move a schedule, oldest first. null when the history has something replay can't follow (an Anki import's rows).
export function replayable(logs) {
  if (logs.some(l => l.source === 'anki')) return null;
  return logs.filter(l => rowKind(l) && (l.source === 'review' || ((l.source === 'play' || l.source === 'test') && l.applied === true)))
    .sort((a, b) => a.timestamp - b.timestamp || (a.id || 0) - (b.id || 0));
}
// Does this schedule add up to those answers (as many as it counts, the last one its last review)?
export const addsUp = (state, rows) => !!state && state.reps === rows.length && state.lastReview === rows.at(-1)?.timestamp;
export function replay(rate, cardId, rows, opts) {
  let state = null;
  for (const l of rows) state = rate(cardId, state, l.rating, opts, l.timestamp);
  return state;
}

// cards: db.takeTouchedCards(). Returns how many schedules were rebuilt.
export async function replayConflicts(cards, { rate: given } = {}) {
  if (!cards.length) return 0;
  const settings = await db.getSettings();
  if (usesFsrs7(settings)) return 0;
  let rate = given, decks = null, rebuilt = 0;
  for (const c of cards) {
    try {
      const [logs, current] = await Promise.all([db.getCardLogs(c.cardId), db.get('cardStates', c.cardId)]);
      if (!current || current.replayed === logs.length) continue;           // (nothing to fix, or already rebuilt from exactly this history)
      const rows = replayable(logs);
      if (!rows || !rows.length || addsUp(current, rows)) continue;
      const card = await db.get('cards', c.cardId);
      if (!card) continue;
      rate ||= (await import('./srs.js')).rate;
      decks ||= await db.getDecks();
      const opts = { ...deckSchedulerOptions(settings, effectiveDeck(decks, card.deckId)), fuzz: false };
      // First check: the history this device had before the pull gives back this device's schedule from before it.
      if (!sameMemory(replay(rate, c.cardId, rows.filter(l => !c.remoteLogs.has(l.uid)), opts), c.before)) continue;
      const state = replay(rate, c.cardId, rows, opts);
      if (!state) continue;
      if (await db.saveReplayedState({ ...state, replayed: logs.length }, Math.max(c.remoteAt || 0, current.updatedAt || 0, c.before.updatedAt || 0), current.updatedAt)) rebuilt++;
    } catch (err) { console.error('Could not rebuild a schedule from the history', err); }
  }
  return rebuilt;
}
