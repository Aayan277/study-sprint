// The "Catch-up plan" sheet (opened from Today; loaded when first needed, it is in the service worker's CORE list).
// Two ways in:
//   openRescueSheet({ offer: { n, ... } })   confirm a new plan spread over n days
//   openRescueSheet({ plan })                 look after the running plan: pause new cards on or off, or show everything now
// The plan itself is the synced setting `rescue` = { start, days, backlog, pauseNew, at } (queue.js rescueToday does the arithmetic).

import * as db from './db.js';
import { dayStart } from './days.js';
import { helpLink } from './help.js';
import { rescueBacklog, treeCapacity, REVIEW } from './queue.js';
import { subtreeIds } from './deck-tree.js';
import { dismissRescueToday } from './study-data.js';
import { openSheet, closeSheet, esc, plural, toast, $ } from './ui.js';

// The warning text when review limits are lower than the plan needs ('' when it is fine, or when nothing binds).
// Each top-level deck (with the decks inside it) is checked on its own: it gets its share of the plan's overdue cards a day
// (its share of the backlog) on top of its share of your usual reviews, and that must fit what its limits allow (treeCapacity).
//   trees  [{ name, cap, by, backlog }] from reviewTrees   quota  overdue cards a day the plan asks for   usual  your usual reviews a day
export function limitWarning(trees, quota, usual) {
  const all = trees.reduce((n, t) => n + t.backlog, 0);
  if (!all) return '';
  for (const t of trees) {
    if (!Number.isFinite(t.cap) || !t.backlog) continue;
    const need = Math.ceil((quota + usual) * t.backlog / all);
    // Name a deck only when its own number is the cap; otherwise the limits of the whole tree add up to it.
    if (t.cap < need) return (t.by && t.by.reviewPerDay === t.cap
      ? `The review limit for ${t.by.name} (${plural(t.cap, 'review')} a day)`
      : `The review limits in ${t.name} allow ${plural(t.cap, 'review')} a day`) + ` ${t.by && t.by.reviewPerDay === t.cap ? 'is' : 'in all, which is'} lower than the ${need} this plan needs there, so it will take longer. Raise ${t.by && t.by.reviewPerDay === t.cap ? 'it' : 'them'} in Edit deck or "Reviews per day" in Settings.`;
  }
  return '';
}
// The trees for limitWarning: each top-level deck, what its review limits allow in a day, and how many overdue cards (before `cutoff`) it holds.
export function reviewTrees(data, cutoff) {
  const direct = new Map();                      // deck id → overdue cards sitting directly in it
  for (const c of data.cards) {
    const st = data.statesById.get(c.id);
    if (st && st.state === REVIEW && st.due < cutoff && !data.exempt?.has(c.deckId)) direct.set(c.deckId, (direct.get(c.deckId) || 0) + 1);
  }
  return data.decks.filter(d => !d.parentId).map(d => {
    const ids = subtreeIds(data.decks, d.id);
    const { cap, by } = treeCapacity(data.decks, d.id, 'reviewPerDay', data.settings, id => direct.has(id));
    return { name: d.name, cap, by, backlog: [...ids].reduce((n, id) => n + (direct.get(id) || 0), 0) };
  });
}

// The plan a new "Start" saves. The backlog is counted again now: Today may have been open past the new day's start,
// and the plan counts cards due before its own start.
export function newPlan(data, days, pauseNew, now = Date.now()) {
  const start = dayStart(now);
  return { start, days, backlog: rescueBacklog(data.cards, data.statesById, data.exempt, start), pauseNew, at: now };
}

// data: from loadAll (needs data.settings, data.rescue). state: { backlog, typical } from rescueState.
// onChange runs after the plan is started, changed or cancelled (the caller redraws).
export function openRescueSheet({ data, state, offer = null, onChange = () => {}, returnFocus = '' }) {
  const saved = data.settings.rescue;
  const running = !offer && saved ? { ...saved } : null;
  const days = offer ? offer.n : running.days;
  let pauseNew = running ? running.pauseNew !== false : true;
  const quota = offer ? Math.ceil(state.backlog / days) : Math.ceil((data.rescue?.remaining ?? 0) / Math.max(1, days - (data.rescue?.k ?? 1) + 1));
  const warn = limitWarning(reviewTrees(data, offer ? dayStart() : running.start), quota, state.typical);
  openSheet(`
    <h2 id="sheetTitle">${offer ? 'Catch up over ' + days + ' days' : 'Catch-up plan'}</h2>
    ${offer
      ? `<p>You have <b>${plural(state.backlog, 'overdue card')}</b>. Instead of all at once, you get about <b>${quota} overdue</b> cards a day, most overdue first, on top of your usual ${state.typical} or so. Cards for an exam are never held back.</p>`
      : `<p>Day <b>${data.rescue?.k ?? '?'} of ${days}</b>${data.rescue ? ` · ${plural(data.rescue.remaining, 'overdue card')} left` : ''}. Cards you skip are not lost: a missed day just means more the next day.</p>`}
    <label class="adv-row switch-row"><span><b>Pause new cards until caught up</b> ${helpLink('catch-up', '?', 'About pausing new cards')}</span>
      <input id="rsPause" type="checkbox" class="switch" ${pauseNew ? 'checked' : ''}></label>
    <p class="rs-warn" id="rsWarn" role="status" ${warn ? '' : 'hidden'}>${esc(warn)}</p>
    <div class="sheet-actions ${offer ? '' : 'stack'}">
      ${offer ? '<button class="btn ghost" type="button" id="rsCancel">Cancel</button><button class="btn primary" type="button" id="rsStart">Start the plan</button>'
        : '<button class="btn primary" type="button" id="rsDone">Done</button><button class="btn ghost" type="button" id="rsAll">Show everything now</button>'}
    </div>`);
  const sheet = $('sheet');
  if (returnFocus) sheet.addEventListener('close', () => $(returnFocus)?.focus(), { once: true });
  $('rsPause').addEventListener('change', async e => {
    pauseNew = e.target.checked;
    if (!running) return;                                              // a new plan reads the switch when it starts
    await db.setSetting('rescue', { ...running, pauseNew, at: Date.now() });
    onChange();
  });
  $('rsCancel')?.addEventListener('click', closeSheet);
  $('rsDone')?.addEventListener('click', closeSheet);
  $('rsStart')?.addEventListener('click', async () => {
    await db.setSetting('rescue', newPlan(data, days, pauseNew));
    closeSheet();
    toast(`Catch-up plan started: ${days} days`);
    onChange();
  });
  $('rsAll')?.addEventListener('click', async () => {
    await db.setSetting('rescue', null);
    dismissRescueToday();                                                // or the banner would offer a new plan straight away
    closeSheet();
    toast('Catch-up plan stopped. Everything is back.');
    onChange();
  });
}
