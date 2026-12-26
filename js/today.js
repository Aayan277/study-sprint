// The Today screen: the app's home. What to study right now, in one tap.
//   - today ring (done out of today's work), day streak, and one big Start button for everything due
//   - a row per course (top-level deck) with its due and new cards, and one tap to study just that deck
//   - upcoming exams
//   - Options (a sheet; Modern: the Study options button in the queue): which decks, how to answer (flip or type) and Custom study. Nothing from the old
//     Review setup screen was removed; it all lives there now.
// Starting a session hands over to review.js through setLaunch() (see study-data.js).

import * as db from './db.js';
import { deckSchedulerOptions } from './sched-settings.js';
import { dayStart } from './days.js';
import { loadAll, countFor, studyDeckIds, nextDueText, typicalCardMs, sameDayStep, loadStreak, todayRing, minutesText, launchStudy, scopeKey, customQueue, live, rescueState, rescueClearAt, RESCUE_DISMISS, dismissRescueToday, withSubdecks, liftReviewLimit } from './study-data.js';
import { lastStatus } from './sync-state.js';
import { examInfo, countdown, badgeClass, newPerDayToFinish, MOCK_DAYS } from './exam.js';
import { buildQueue, cleanLearnOrder, extraFor, addExtraNew, deckNewLimit, newPreset, NEW } from './queue.js';
import { chainMap, summariesByDeck, deckCoverage, subtreeIds, ancestors, deckPath, effectiveDeck } from './deck-tree.js';
import { $, esc, plural, toast, openSheet, closeSheet, icon, ring, streakHTML, weekDotsHTML, focusIfLost } from './ui.js';
import { dueForecast, carriesOver } from './stats-calc.js';
import { emptyStartHTML, wireEmptyStart, createFirstDeck } from './empty-state.js';
import { drawCard as drawInstallCard } from './install.js';
import { drawWhatsNew } from './whats-new.js';
import { drawPrompt as drawRemindPrompt, stepAside as stepAsideRemind } from './reminders.js';
import { openExamSheet } from './exam-sheet.js';
import * as fx from './fx.js';
import { drawSidebar } from './sidebar.js';
import { go as navGo } from './nav.js';

// Start a study session (see launchStudy in study-data.js), with two things first:
//   - if a session is in progress, Start carries on with it when it covers the same decks, and otherwise asks,
//     because a new session replaces it (its answers are saved, but they could no longer be undone)
//   - Review's code is loaded before leaving this screen, so a failed load (offline on a first visit) shows a message here
//     instead of a broken screen
// Also used by the Decks screen and deck pages.
export async function startStudy(spec = {}) {
  try { await import('./review.js'); } catch {
    toast("Couldn't open Review. Check your connection and try again.");
    return;
  }
  const r = live.resume;
  const going = r && r.day === dayStart() && r.version === db.scheduleVersion() ? r : null;
  if (!going) return launchStudy(spec);
  if (going.scope === scopeKey(spec.deckIds, spec.kind, spec.days, spec.cardIds, spec.subset, spec.minutes)) { navGo(`#/review${going.deckId ? '/' + encodeURIComponent(going.deckId) : ''}`); return; }
  openSheet(`
    <h2 id="sheetTitle">Start over?</h2>
    <p>You have a session in progress (${plural(going.left, 'card')} left). Starting a new one replaces it: your answers so far are saved, but you'll lose this session's undo.</p>
    <div class="sheet-actions">
      <button class="btn ghost" type="button" id="soKeep">Keep going</button>
      <button class="btn primary" type="button" id="soNew">Start over</button>
    </div>`);
  $('soKeep').addEventListener('click', () => { closeSheet(); navGo(`#/review${going.deckId ? '/' + encodeURIComponent(going.deckId) : ''}`); });
  $('soNew').addEventListener('click', () => { closeSheet(); launchStudy(spec); });
}
const launch = startStudy;
const dismissedDay = () => { try { return Number(localStorage.getItem(RESCUE_DISMISS)) || null; } catch { return null; } };

export async function renderToday(el) {
  const data = await loadAll({ history: true });        // with the last 60 days of the log, not all of it
  const streak = await loadStreak(data.history, data);
  if (!el.isConnected) return;
  // "Back from a break": a finished plan is cleared here (loadAll never writes), then the banner or the plan line is worked out.
  let rescue = rescueState(data, Date.now(), dismissedDay());
  // Not while the first sync is running: a fresh sign-in has no cards yet and would see the plan as finished.
  // The clear carries the plan's own time, so a newer plan from another device still wins.
  if (rescue.finished && lastStatus().state !== 'syncing') { const at = rescueClearAt(data.settings.rescue); data.settings.rescue = null; db.setSetting('rescue', null, { at }); rescue = rescueState(data, Date.now(), dismissedDay()); }
  let rescueDays = rescue.offer?.n;
  const cardMs = typicalCardMs(data.history);
  // Keep test generation out of the initial download for people without a saved test.
  let savedTest = false;
  try { savedTest = !!localStorage.getItem('study-sprint-test-state'); } catch { /* storage unavailable */ }
  const store = savedTest ? await import('./mock-exam-store.js').catch(() => null) : null;
  if (!el.isConnected) return;
  const test = store?.inProgress();
  const testId = test?.run.deckId;
  const testHTML = testId && data.decks.some(d => d.id === testId) ? `
    <div class="resume">
      <span><b>${esc(deckPath(data.decks, testId))}</b> · ${esc(store.progressLabel(test))}</span>
      <a class="btn small ghost" id="resumeTest" href="#/test/${encodeURIComponent(testId)}">${test.state.marking ? 'Resume marking' : 'Resume test'}</a>
    </div>` : '';
  // The questions missed in a finished test, until they are reviewed or 3 days old (kept by mock-exam-store.js keepMissed).
  let missedTest = null;
  try { missedTest = JSON.parse(localStorage.getItem('study-sprint-test-missed')); } catch { /* storage unavailable, or not readable */ }
  let missedIds = [];
  if (!testHTML && missedTest?.missed && data.decks.some(d => d.id === missedTest.deckId)) {
    const missed = missedTest.missed, here = new Set(data.cards.map(c => c.id));
    const since = new Set(data.history.filter(l => l.timestamp > missed[l.cardId] && l.source !== 'test').map(l => l.cardId));
    missedIds = Object.keys(missed).filter(id => here.has(id) && !since.has(id) && dayStart() - dayStart(missed[id]) < 3 * 864e5);
  }
  const missedHTML = missedIds.length ? `
    <div class="resume">
      <span><b>${esc(deckPath(data.decks, missedTest.deckId))}</b> · ${plural(missedIds.length, 'question')} missed in your test</span>
      <button class="btn small ghost" type="button" id="missedBtn">Drill missed</button>
    </div>` : '';
  // Learning steps a new card in this queue goes through (only the ones under a day count: a "1d" step is another day's
  // review, not more time today). Each new card counts with the options of the deck it is in (a subdeck may have its own).
  const learnSteps = cards => {
    const fresh = cards.filter(x => { const st = data.statesById.get(x.id); return !st || st.state === NEW; });
    if (!fresh.length) return deckSchedulerOptions(data.settings).learningSteps.filter(sameDayStep).length;
    const byDeck = new Map(data.decks.map(d => [d.id, d]));
    const stepsOf = new Map();       // (once per deck, not once per card)
    const total = fresh.reduce((n, x) => {
      let k = stepsOf.get(x.deckId);
      if (k === undefined) stepsOf.set(x.deckId, k = deckSchedulerOptions(data.settings, byDeck.get(x.deckId)).learningSteps.filter(sameDayStep).length);
      return n + k;
    }, 0);
    return total / fresh.length;
  };
  const allIds = data.decks.map(d => d.id);
  const studyIds = studyDeckIds(data);                               // what "All decks" studies
  let chosen = data.settings.reviewDecks.filter(id => allIds.includes(id));
  let typing = data.settings.reviewTyping;
  const top = data.decks.filter(d => !data.depth.get(d.id));       // courses: decks not inside another deck
  const ownDecks = top.filter(d => d.id !== 'sample');
  const firstDeckId = ownDecks.length === 1 ? ownDecks[0].id : '';
  const modern = document.documentElement.dataset.ui === 'modern';  // Modern (Beta) lays Today out in two columns: queue and decks, then progress, forecast and exams
  // Share Decks' levels and parent rollup. Due/New still come from the limited study queue.
  let summaries;
  if (modern) {
    const { cardLevel } = await import('./decks.js');
    if (!el.isConnected) return;
    summaries = summariesByDeck(data.decks, data.allCards, chainMap(data.decks), {
      levelOf: card => cardLevel(data.statesById.get(card.id)),
      hiddenOf: () => false, dueOf: () => false  // unused for coverage
    });
  }
  let fc = null, fcSel = null;                                      // Modern's 7-day forecast (drawn by draw), and the day whose decks are listed

  // ----- the screen -----
  const draw = () => {
    const ids = chosen.length ? chosen : studyIds;
    const c = countFor(data, ids);
    // Reviews held back by a daily review limit (only worked out when some limit exists): "N reviews left over your limit" + Review N more.
    const over = data.reviewLeft.byDeck.size ? c.heldByLimit : 0;
    const overHTML = over > 0 ? `<p class="over-limit"><span><b>${over.toLocaleString('en')}</b> ${over === 1 ? 'review' : 'reviews'} left over your limit</span> <button class="btn ghost small" type="button" id="moreRevBtn">Review ${over.toLocaleString('en')} more</button></p>` : '';
    drawSidebar({ data, streak, chosen });          // the sidebar shows the same count as Start, from the data loaded here
    const tr = todayRing(data, chosen, c);                 // the same decks as the cards still to go
    const resume = live.resume && live.resume.day === dayStart() && live.resume.version === db.scheduleVersion() ? live.resume : null;
    const exams = data.decks.map(deck => ({ deck, info: examInfo(deck) })).filter(e => e.info).sort((a, b) => a.info.daysLeft - b.info.daysLeft).slice(0, 3);
    const noExam = coursesWithoutExam();
    const source = resume?.deckId ? deckPath(data.decks, resume.deckId) : '';
    const session = [source, resume?.label].filter(Boolean).join(' · ') || 'Session in progress';
    const resumeHTML = resume ? `<div class="resume">
        <span>${icon('clock')} <b>${esc(session)}</b> · ${plural(resume.left, 'card')} left</span>
        <a class="btn small primary" id="resumeBtn" href="#/review${resume.deckId ? '/' + encodeURIComponent(resume.deckId) : ''}">Resume</a></div>` : '';
    const examsHTML = exams.length ? `
      <section class="section" aria-labelledby="exTitle">
        <h2 id="exTitle">Upcoming exams</h2>
        <div class="exams">${exams.map(({ deck, info }) => `
          <div class="exam-row" style="--deck:${esc(deck.color)}">
            <div class="exam-link"><span class="exam-name">${esc(deckPath(data.decks, deck.id))}</span><span class="${badgeClass(info)}${info.daysLeft > 3 && info.daysLeft <= 14 ? ' near' : ''}">${esc(countdown(info))}</span></div>
            <button class="btn ghost small" type="button" data-prep="${esc(deck.id)}" aria-label="Exam prep for ${esc(deckPath(data.decks, deck.id))}" title="${esc(deckPath(data.decks, deck.id))}"></button>
            ${newPlanHTML(deck, info, info.daysLeft <= MOCK_DAYS ? `<button class="btn ghost small" type="button" data-mock="${esc(deck.id)}">Take a mock exam</button>` : '')}
          </div>`).join('')}</div>
      </section>` : '';
    const addExamHTML = noExam.length ? `
      <div class="exam-add"><button type="button" class="exam-chip" id="addExamBtn" aria-haspopup="dialog">${icon('calendar')} Add exam date</button></div>` : '';
    // ----- Modern: the queue leads, the decks table under it; progress, forecast and exams in the side column -----
    const modernBody = () => {
      const pickedDecks = (chosen.length ? data.decks.filter(d => chosen.includes(d.id)) : top.filter(d => studyIds.includes(d.id))).filter(d => countFor(data, [d.id]).total);
      const optsBtn = `<button class="btn ghost big mt-opts" type="button" id="studyOptsBtn" aria-haspopup="dialog">${icon('sliders')} Study options</button>`;
      // Filtered: the hero says which decks it counts (Modern only; the queue and the counts are unchanged)
      const scoped = chosen.length > 0;
      const picked = data.decks.filter(d => chosen.includes(d.id)).map(d => d.name);
      const scopeText = !scoped ? '' : chosen.length === 1 ? (picked[0] || '1 deck selected') : `${chosen.length} decks selected`;
      const showAllBtn = scoped ? `<button class="btn ghost big mt-showall" type="button" id="allDecksBtn" aria-label="Show all decks">Show all</button>` : '';
      const eyebrow = `<div class="mt-eyebrow-row"><span class="eyebrow">${icon('v10Layers')}Study queue</span>${scoped ? `<span class="mt-scope" title="${esc(picked.join(', ') || scopeText)}">${esc(scopeText)}</span>` : ''}${showAllBtn}</div>`;
      const where = chosen.length === 1 ? 'this deck' : 'selected decks';
      const mins = tr.state === 'todo' ? minutesText(c.total, cardMs, c.fresh, learnSteps(c.cards)) : '';
      const hero = tr.state === 'todo' ? `
          ${eyebrow}
          <h2 class="th-big">${plural(c.total, 'card')} to study</h2>
          <span class="th-sub"><b data-count="due">${c.due.toLocaleString('en')}</b> due · <b data-count="new">${c.fresh.toLocaleString('en')}</b> new</span>
          <span class="th-time">${icon('clock')} ${esc(mins.replace(/^about/, 'About'))} · ${plural(pickedDecks.length, 'deck')}</span>
          <div class="mt-hero-acts"><button class="btn primary big" type="button" id="startBtn" aria-label="Start studying ${plural(c.total, 'card')}">Start studying ${icon('arrowright')}</button>${optsBtn}</div>`
        : `
          ${eyebrow}
          <h2 class="th-big">${scoped ? `${tr.state === 'done' ? 'All done in' : 'Nothing due in'} ${where}` : tr.state === 'done' ? 'All done for today' : 'Nothing due today'}</h2>
          <div class="th-done">
            <p>${[nextDueText(data, c.cards), data.hiddenCount ? `${data.hiddenCount.toLocaleString('en')} hidden` : ''].filter(Boolean).join(' · ')}</p>
            <div class="mt-hero-acts"><button class="btn primary big th-extra" type="button" id="customLink">Custom study</button>${optsBtn}</div></div>`;
      const progress = `
        <section class="card mt-progress" aria-labelledby="mtProgT">
          <div class="mt-card-head"><h2 id="mtProgT">Progress</h2><a class="mt-icon-link" href="#/stats" aria-label="Open Stats">${icon('chevron')}</a></div>
          <div class="mt-prog-main">
            ${ring(tr.frac, 96, 9, tr.state === 'nothing' ? icon('check', 'ring-check') : `<b class="mono">${Math.round(tr.frac * 100)}%</b>`)}
            <div class="mt-prog-text">${tr.total ? `<b class="mono" aria-label="${tr.done} of ${tr.total} cards done">${tr.done}<span> / ${tr.total}</span></b>` : '<span class="sr-only">Nothing due today</span>'}</div>
          </div>
          <button type="button" class="mt-week-btn" id="streakBtn" aria-haspopup="dialog" aria-label="${streak.days} day streak. Open streak details">${weekDotsHTML(streak.week)}</button>
        </section>`;
      const deckTable = `
        <section class="card mt-decks" aria-labelledby="tdTitle">
          <div class="mt-card-head"><h2 id="tdTitle">Your decks</h2><a class="link" href="#/decks">All decks <span aria-hidden="true">→</span></a></div>
          <div class="mt-thead" aria-hidden="true"><span>Deck</span><span>Due</span><span>New</span><span>Seen</span><span></span></div>
          ${top.map(mDeckRow).join('')}
        </section>`;
      return `
      ${resumeHTML}${testHTML}${missedHTML}
      <div class="mt-grid">
        <section class="today-hero mt-hero" aria-label="Today's work">${hero}${overHTML}</section>
        ${rescueHTML()}
        ${progress}
        <div class="mt-main">
          <div id="whatsNewSlot"></div>
          <div id="ownNoticeSlot"></div>
          <div id="installSlot"></div>
          <div id="remindSlot"></div>
          ${deckTable}
        </div>
        <aside class="mt-side" aria-label="Forecast and exams">
          ${forecastHTML()}
          ${exams.length || noExam.length ? `<div class="today-side">${examsHTML}${addExamHTML}</div>` : ''}
        </aside>
      </div>`;
    };

    el.innerHTML = `
      <div class="screen-head">
        <div><h1>Today</h1>${modern ? `<span class="sh-sub">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</span>` : ''}</div>
        ${data.decks.length && !modern ? `<div class="head-actions"><button class="btn ghost small" type="button" id="optBtn">${icon('sliders')} Options</button></div>` : ''}
      </div>
      ${!data.cards.length && !data.hiddenCount ? emptyStartHTML({ courseId: firstDeckId, manual: ownDecks.length ? 'card' : 'deck' })
      : modern ? modernBody() : `
      ${resumeHTML}${testHTML}${missedHTML}
      <section class="today-hero" aria-label="Today's work">
        <div class="th-main">
          ${ring(tr.frac, 84, 8, tr.state !== 'todo' ? icon('check', 'ring-check') : `<b class="mono">${tr.done}</b><small class="mono">/${tr.total}</small>`)}
          <div class="th-text">
            <b class="th-big${tr.state === 'todo' ? ' sr-only' : ''}">${tr.state === 'todo' ? `${c.total.toLocaleString('en')} to go` : tr.state === 'done' ? 'All done for today' : 'Nothing due today'}</b>
            ${tr.state === 'nothing' ? '' : `<span class="th-sub"><b data-count="due">${c.due.toLocaleString('en')}</b> due · <b data-count="new">${c.fresh.toLocaleString('en')}</b> new</span>`}
            ${tr.state === 'nothing' ? '' : `<span class="goal"><span class="goal-t"><b>${tr.done}</b> done today</span><span class="goal-bar" aria-hidden="true"><i style="width:${Math.round(tr.frac * 100)}%"></i></span></span>`}
          </div>
        </div>
        ${streakHTML(streak, { button: true })}
        ${tr.state === 'todo'
          ? (mins => `<button class="btn primary wide big" type="button" id="startBtn" aria-label="Start · ${mins} · ${plural(c.total, 'card')}">${icon('play')} Start · ${mins}</button>`)(minutesText(c.total, cardMs, c.fresh, learnSteps(c.cards)))
          : `<div class="th-done">
              <p>Nothing is due right now. ${[nextDueText(data, c.cards), data.hiddenCount ? `${data.hiddenCount.toLocaleString('en')} hidden` : ''].filter(Boolean).join(' · ')}</p>
              <button class="btn ghost th-extra" type="button" id="customLink">Extra study</button></div>`}
        ${overHTML}
      </section>
      ${rescueHTML()}
      <div id="whatsNewSlot"></div>
      <div id="ownNoticeSlot"></div>
      <div id="installSlot"></div>
      <div id="remindSlot"></div>
      ${chosen.length ? `<p class="note filtered">Showing ${chosen.length} of ${plural(allIds.length, 'deck')}. <button class="link" type="button" id="allDecksBtn">Show all</button></p>` : ''}
      ${exams.length || noExam.length ? '<div class="today-side">' : ''}${examsHTML}
      ${addExamHTML}${exams.length || noExam.length ? '</div>' : ''}
      <section class="section" aria-labelledby="tdTitle">
        <div class="sec-head"><h2 id="tdTitle">Your decks</h2><a class="link" href="#/decks">All decks <span aria-hidden="true">→</span></a></div>
        <div class="tdecks">${top.map(d => deckRow(d, new Set(exams.map(e => e.deck.id)))).join('')}</div>
      </section>`}`;
    wire(c);
    if (tr.state === 'nothing') el.querySelector('.today-hero .ring, .mt-progress .ring')?.classList.add('is-full');    // calm, no "you did it" pop when there was nothing to do
    else fx.goalRing(el, tr.n, tr.of);
    // One card at a time: what's new (once after an update) goes first, the install and reminder cards wait for the next visit.
    // (Own's note about the scheduler is next in line: it is not drawn, or marked as seen, on a visit that shows what's new.)
    drawWhatsNew($('whatsNewSlot')).then(async shown => {
      if (!shown && el.isConnected) shown = await import('./today-own.js').then(m => m.drawOwnNotice($('ownNoticeSlot'))).catch(() => false);
      if (shown || !el.isConnected) return;
      drawInstallCard($('installSlot'));      // only after a finished Review session, see install.js
      drawRemindPrompt($('remindSlot'));      // also after the first finished session, and never beside the install card (reminders.js)
    });
  };

  // "Back from a break": a banner offering to spread the overdue cards over a few days, or the line for the running plan.
  const rescueHTML = () => {
    const o = rescue.offer, r = data.rescue;
    if (r && rescue.active) {
      return `<div class="rescue-line" role="group" aria-label="Catch-up plan">
        <span>${icon('clock')} <b>Catch-up plan:</b> day ${r.k} of ${r.days} · ${r.remaining} left</span>
        <button class="btn ghost small" type="button" id="rescueManage">Details</button></div>`;
    }
    if (!o) return '';
    const choices = [2, 3];
    const per = Math.ceil(o.backlog / rescueDays);
    return `<section class="rescue-banner" aria-labelledby="rbTitle">
      <p class="rb-title" id="rbTitle"><b>${plural(o.backlog, 'overdue card')}</b> piled up. Spread them over
        <span class="chips rb-chips" role="group" aria-label="Number of days">${choices.map(n => `<button type="button" class="tchip" data-rdays="${n}" aria-pressed="${n === rescueDays}">${n} days</button>`).join('')}</span>?</p>
      <p class="rb-pre mono" id="rbPre">~${per} overdue + ${o.typical} usual a day</p>
      <div class="rb-actions">
        <button class="btn ghost small" type="button" id="rescueNo">Not today</button>
        <button class="btn primary small" type="button" id="rescueGo">Spread them out</button>
      </div></section>`;
  };
  const openRescue = async opts => {
    try {
      const { openRescueSheet } = await import('./rescue-sheet.js');
      openRescueSheet({ data, state: rescue, onChange: () => renderToday(el), returnFocus: opts.focus, ...opts });
    } catch { toast("Couldn't open the catch-up plan. Check your connection and try again."); }
  };

  // Courses (top-level decks with cards) that have no exam coming up, the biggest first. The sample deck is left out.
  const coursesWithoutExam = () => {
    const size = new Map();
    for (const c of data.cards) size.set(c.deckId, (size.get(c.deckId) || 0) + 1);
    const cardsIn = d => [...subtreeIds(data.decks, d.id)].reduce((n, id) => n + (size.get(id) || 0), 0);
    return top.filter(d => d.id !== 'sample' && !examInfo(d)).map(d => [d, cardsIn(d)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  };
  // "24 new a day to finish by 6 Nov", with a button to set the deck's limit to that (it asks first).
  // Cards not started yet are counted in the deck and its subdecks. Nothing shows when there are none left.
  const newPlan = (deck, info) => {
    const inside = subtreeIds(data.decks, deck.id);
    const unstarted = data.cards.filter(c => inside.has(c.deckId) && !(data.statesById.get(c.id)?.state > NEW)).length;
    const n = newPerDayToFinish(unstarted, info.daysLeft);
    // What a day allows: the lowest of the limits that apply (each deck's own, else the Preset), each raised by that deck's Custom study extra.
    // Limits other than the deck's own are listed in `others`; the deck's own limit is the one the button sets.
    const own = d => deckNewLimit(d, data.settings) + extraFor(data.extra, d.id);
    const left = new Map();                                 // deck id → unstarted cards sitting directly in it
    for (const c of data.cards) if (!(data.statesById.get(c.id)?.state > NEW)) left.set(c.deckId, (left.get(c.deckId) || 0) + 1);
    // How many new cards a day a deck and its subdecks can start: its own limit, or what its cards and subdecks allow.
    // (A parent only caps what is inside it when it has a limit of its own set; on the Preset it caps just its own cards.)
    const explicit = d => Number.isFinite(d.newPerDay);
    const startable = (d, ownToo = true) => {
      const direct = left.get(d.id) || 0, kids = data.decks.filter(k => k.parentId === d.id).reduce((t, k) => t + startable(k), 0);
      if (!ownToo) return direct + kids;
      return explicit(d) ? Math.min(own(d), direct + kids) : Math.min(own(d), direct) + kids;
    };
    // Parents with a limit of their own that is below what this deck needs: the sheet explains it and offers to raise them.
    // `need` is what a parent must allow for this deck to really get n: n plus what the rest of the parent's family can start.
    const anc = ancestors(data.decks, deck.id), path = new Set(anc.map(a => a.id));   // this deck first, then its parent, up to the top
    const parents = anc.slice(1).map((d, i) => ({ d, i })).filter(({ d }) => explicit(d)).map(({ d, i }) => {
      // what the rest of the parent's family can start: for every deck from this deck's parent up to the parent, its own cards
      // (up to its limit) and each direct subdeck that is not on the way down to this deck
      let others = 0;
      for (const a of anc.slice(1, i + 2)) others += Math.min(own(a), left.get(a.id) || 0) + data.decks.filter(k => k.parentId === a.id && !path.has(k.id)).reduce((t, k) => t + startable(k), 0);
      return { deck: d, limit: own(d), need: n + others };
    });
    const sub = { limit: startable(deck, false), text: 'A subdeck\'s limit holds it back' };
    const lowestParent = parents.reduce((a, b) => (b.limit < a.limit ? b : a), { limit: Infinity });
    const lowest = lowestParent.limit < sub.limit ? lowestParent : sub;
    return { unstarted, n, now: Math.min(explicit(deck) ? own(deck) : startable(deck), lowest.limit), blocked: sub.limit < n ? sub.text : '', parents: parents.filter(p => p.limit < p.need) };
  };
  const newPlanHTML = (deck, info, mock = '') => {
    const { unstarted, n, now, blocked, parents } = newPlan(deck, info);
    const inside = subtreeIds(data.decks, deck.id);
    const total = data.cards.filter(c => inside.has(c.deckId)).length, started = total - unstarted;
    // (not with 10 or more reviews left over from earlier days: a deck that is behind is not on track, however many cards were started)
    const today = dayStart(), behind = data.cards.filter(c => inside.has(c.deckId) && data.statesById.get(c.id)?.state > NEW && data.statesById.get(c.id).due < today).length >= 10;
    const paceOk = !!unstarted && info.daysLeft >= 1 && now >= n && !parents.length, ok = paceOk && !behind;
    const by = new Date(info.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    // A button only when setting this deck's limit is enough; otherwise say which limit holds it back.
    const plan = !unstarted || info.daysLeft < 1 ? '' : `<p class="exam-new" data-newplan="${esc(deck.id)}">
      <span><b>${n} new a day</b> · by ${esc(by)}</span>
      ${paceOk ? '' : blocked ? `<span class="small" data-blocked>${esc(blocked)}</span>`
        : `<button class="btn ghost small" type="button" data-setnew="${esc(deck.id)}">Set to ${n} a day</button>`}</p>`;
    // One bar per exam: the cards started out of all the cards in the deck and its subdecks, with "On track" beside it.
    const bar = !total ? '' : `<div class="exam-prog"><span class="exam-bar" role="progressbar" aria-label="Cards started" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${started}" aria-valuetext="${started} of ${total} cards started"><i style="width:${Math.round(started / total * 100)}%"></i></span>${ok ? `<span class="on-track small">${icon('check')} On track</span>` : ''}</div>`;
    return plan + mock + bar;
  };
  // The confirm is a sheet in the page (not the browser's confirm box).
  const askSetNew = deckId => {
    const deck = data.decks.find(d => d.id === deckId);
    const info = examInfo(deck);
    if (!deck || !info) return;
    const { n, now, parents } = newPlan(deck, info);
    // A parent deck with its own limit below ${n} would still cut this deck short: say so, and offer to raise it too.
    const top = parents.reduce((a, b) => (b.limit < a.limit ? b : a), parents[0] || null);
    // The deck's own limit may already be enough: then only the parents need raising and there is nothing else to set.
    const deckOk = Number.isFinite(deck.newPerDay) && deck.newPerDay + extraFor(data.extra, deck.id) >= n;
    // Every parent that would cut this deck short is raised to what it needs (today's extra is not part of the saved number).
    const raised = new Map(parents.map(p => [p.deck.id, Math.max(p.deck.newPerDay, p.need - extraFor(data.extra, p.deck.id))]));
    openSheet(`
      <h2 id="sheetTitle">Set ${n} new cards a day?</h2>
      ${top ? `<p class="rs-warn" role="status"><b>${esc(top.deck.name)}</b> allows ${top.limit} a day, so ${esc(deck.name)} would still get fewer than ${n}.</p>` : ''}
      <p><b>${esc(deck.name)}</b> will give you up to ${n} new cards a day, enough to start every card with ${info.daysLeft === 1 ? '1 day' : info.daysLeft + ' days'} to go. Now it allows ${Number.isFinite(deck.newPerDay) ? deck.newPerDay : data.decks.some(d => d.parentId === deck.id) ? now : 'the Preset of ' + newPreset(data.settings)}. You can change it any time in Edit deck.</p>
      <div class="sheet-actions">
        <button class="btn ghost" type="button" id="snNo">Cancel</button>
        ${top ? `<button class="btn ${deckOk ? 'primary' : 'ghost'}" type="button" id="snRaise">Raise ${esc(top.deck.name)} to ${raised.get(top.deck.id)}</button>` : ''}
        ${top && deckOk ? '' : `<button class="btn primary" type="button" id="snYes">Set ${n} a day</button>`}
      </div>`);
    $('snNo').addEventListener('click', closeSheet);
    $('snRaise')?.addEventListener('click', async () => {
      for (const p of parents) await db.saveDeck({ ...p.deck, newPerDay: raised.get(p.deck.id) });
      if (!deckOk) await db.saveDeck({ ...deck, newPerDay: n });
      closeSheet();
      toast(`${top.deck.name}: ${raised.get(top.deck.id)} new cards a day${deckOk ? '' : `, ${deck.name}: ${n}`}`);
      renderToday(el);
    });
    $('snYes')?.addEventListener('click', async () => {
      await db.saveDeck({ ...deck, newPerDay: n });
      closeSheet();
      toast(`${deck.name}: ${n} new cards a day`);
      renderToday(el);
    });
  };

  // One course: counts for the deck and its subdecks. A tap starts it (or opens it, when nothing is due).
  const deckRow = (deck, shownExams = new Set()) => {
    const c = countFor(data, [deck.id]);
    const info = shownExams.has(deck.id) ? null : examInfo(deck);   // (the countdown is said once: in Upcoming exams when the deck is listed there)
    // A course with no cards at all is not "done": it says so and offers Add cards (instead of a green tick).
    const inside = subtreeIds(data.decks, deck.id);
    const empty = !c.total && ![...data.deckOf.values()].some(id => inside.has(id));
    if (empty) return `<a class="tdeck fr-emptydeck" href="#/import/${esc(deck.id)}" style="--deck:${esc(deck.color)}" aria-label="${esc(deck.name)}: no cards yet. Add cards">
      <span class="td-main">
        ${deck.course ? `<span class="deck-code">${esc(deck.course)}</span>` : ''}
        <span class="td-name">${esc(deck.name)}</span>
        <span class="td-counts"><span>No cards yet</span>${info ? ` <span class="${badgeClass(info)}">${esc(countdown(info))}</span>` : ''}</span>
      </span>
      <span class="td-go"><span class="fr-add">${icon('plus')} Add cards</span></span></a>`;
    const inner = `
      <span class="td-main">
        ${deck.course ? `<span class="deck-code">${esc(deck.course)}</span>` : ''}
        <span class="td-name">${esc(deck.name)}</span>
        <span class="td-counts"><span class="due${c.due ? "" : " zero"}"><b>${c.due}</b> due</span> <span><b>${c.fresh}</b> new</span>
          ${data.reviewLeft.byDeck.size && c.heldByLimit > 0 ? `<span class="over-limit"><b>${c.heldByLimit}</b> over limit</span>` : ''}
          ${info ? `<span class="${badgeClass(info)}">${esc(countdown(info))}</span>` : ''}</span>
      </span>
      <span class="td-go">${c.total ? icon('play') : icon('check')}</span>`;
    return c.total
      ? `<button class="tdeck" type="button" data-start="${esc(deck.id)}" style="--deck:${esc(deck.color)}" aria-label="Study ${esc(deck.name)}: ${plural(c.total, 'card')}">${inner}</button>`
      : `<a class="tdeck done" href="#/deck/${esc(deck.id)}" style="--deck:${esc(deck.color)}" aria-label="${esc(deck.name)}: all done. Open deck">${inner}</a>`;
  };

  // Modern: one course as a table row. The name opens the deck; the Due and New chips start just that part of the deck's session
  // (the same cards the counts say); the round button studies the lot. A course with no cards offers Add cards.
  const mDeckRow = deck => {
    const c = countFor(data, [deck.id]);
    const { seen, total: size, width, percent } = deckCoverage(summaries.get(deck.id));
    const chip = (kind, n) => n
      ? `<button class="md-chip ${kind}" type="button" data-start="${esc(deck.id)}" data-subset="${kind}" aria-label="Study ${esc(deck.name)}: ${n.toLocaleString('en')} ${kind === 'due' ? 'due' : 'new'} ${n === 1 ? 'card' : 'cards'}"><b>${n.toLocaleString('en')}</b></button>`
      : `<span class="md-zero" role="img" aria-label="${esc(deck.name)}: no ${kind === 'due' ? 'due' : 'new'} cards">–</span>`;
    const name = `<a class="md-name" href="#/deck/${esc(deck.id)}"><span class="md-title">${esc(deck.name)}</span>
      <span class="md-meta">${esc([size ? plural(size, 'card') : 'No cards yet', deck.course].filter(Boolean).join(' · '))}</span></a>`;
    if (!size) return `<div class="mt-row tdeck empty" style="--deck:${esc(deck.color)}">${name}
      <span class="mt-act"><a class="btn ghost small" href="#/import/${esc(deck.id)}" aria-label="Add cards to ${esc(deck.name)}">${icon('plus')} Add cards</a></span></div>`;
    return `<div class="mt-row tdeck${c.total ? '' : ' done'}" style="--deck:${esc(deck.color)}">${name}
      <span class="md-cell">${data.reviewLeft.byDeck.size && c.heldByLimit > 0 ? `<span class="md-due">${chip('due', c.due)}<span class="md-over" role="img" aria-label="${c.heldByLimit} more over the review limit" title="${c.heldByLimit} over the limit">+${c.heldByLimit}</span></span>` : chip('due', c.due)}</span><span class="md-cell">${chip('new', c.fresh)}</span>
      <span class="md-cell md-mast" role="img" aria-label="${esc(deck.name)}: ${seen} of ${size} cards seen" title="${seen} of ${size} cards seen">
        <span class="md-bar"><i style="width:${width}%"></i></span><b>${esc(percent)}%</b>
      </span>
      <span class="mt-act">${c.total
        ? `<button class="md-play" type="button" data-start="${esc(deck.id)}" aria-label="Study ${esc(deck.name)}: ${plural(c.total, 'card')}" title="Study ${plural(c.total, 'card')}">${icon('play')}</button>`
        : `<span class="md-play done" role="img" aria-label="${esc(deck.name)}: done for today" title="Done for today">${icon('check')}</span>`}</span></div>`;
  };

  // Modern: cards due on each of the next 7 days (the same dueForecast as Stats: today includes anything overdue, before daily limits),
  // and per course (a course counts its subdecks) for the day that is clicked.
  const forecastHTML = () => {
    const now = Date.now();
    const byId = new Map(data.decks.map(d => [d.id, d]));
    const rootOf = id => ancestors(data.decks, id, byId).pop()?.id;
    const statesBy = new Map();
    for (const card of data.cards) {
      const st = data.statesById.get(card.id), root = rootOf(card.deckId);
      if (st && root) (statesBy.get(root) || statesBy.set(root, []).get(root)).push(st);
    }
    const days = dueForecast([].concat(...statesBy.values()), now);
    const perDeck = top.map(d => ({ deck: d, days: dueForecast(statesBy.get(d.id) || [], now) }));
    const total = days.reduce((n, d) => n + d.count, 0);          // each card once, so before the next line
    // Half-learned cards are due today, and tomorrow as well if you stop now.
    for (const row of [{ days, states: [].concat(...statesBy.values()) }, ...perDeck.map(p => ({ days: p.days, states: statesBy.get(p.deck.id) || [] }))]) {
      row.days[1].count += row.states.filter(s => carriesOver(s, now)).length;
    }
    fc = { days, perDeck, cardMs };
    const max = Math.max(1, ...days.map(d => d.count));
    const label = i => i === 0 ? 'Today' : new Date(days[i].time).toLocaleDateString(undefined, { weekday: 'short' });
    const full = i => i === 0 ? 'Today' : new Date(days[i].time).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    fc.full = full;
    return `
        <section class="card mt-forecast${total ? '' : ' is-empty'}" aria-labelledby="mtFcT">
          <div class="mt-card-head"><h2 id="mtFcT">Review forecast</h2>${chosen.length ? '<span class="mt-allscope">All decks</span>' : ''}</div>
          <p class="mf-sub">${total ? `${plural(total, 'card')} due over the next 7 days` : 'Nothing due in the next 7 days'}</p>
          <div class="mf-chart" role="group" aria-label="Cards due on each of the next 7 days. Pick a day to see its decks.">
            ${days.map((d, i) => `<button class="mf-day" type="button" data-fday="${i}" aria-pressed="false" aria-label="${esc(full(i))}: ${plural(d.count, 'card')} due">
              <span class="mf-n" aria-hidden="true">${d.count}</span><span class="mf-col" aria-hidden="true" style="--h:${(d.count / max).toFixed(3)}"></span><span class="mf-l" aria-hidden="true">${esc(label(i))}</span></button>`).join('')}
          </div>
          <div class="mf-detail" id="mfDetail"></div>
        </section>`;
  };
  // The line under the chart: tomorrow, or the picked day with its decks.
  const drawForecastDetail = () => {
    const box = $('mfDetail');
    if (!box || !fc) return;
    const i = fcSel ?? 1, d = fc.days[i];
    el.querySelectorAll('[data-fday]').forEach(b => b.setAttribute('aria-pressed', String(fcSel !== null && +b.dataset.fday === fcSel)));
    const when = fcSel === null ? 'Tomorrow' : fc.full(i);
    const time = d.count ? ` · ${esc(minutesText(d.count, fc.cardMs))}` : '';
    const rows = fcSel === null ? [] : fc.perDeck.map(x => ({ deck: x.deck, n: x.days[i].count })).filter(x => x.n);
    box.innerHTML = `<div class="mf-line">${icon('clock')}<span>${esc(when)}</span><b>${plural(d.count, 'card')}${time}</b></div>
      ${fcSel === null ? '' : rows.length ? `<ul class="mf-decks">${rows.sort((a, b) => b.n - a.n).map(x => `<li style="--deck:${esc(x.deck.color)}"><a href="#/deck/${esc(x.deck.id)}">${esc(x.deck.name)}</a><b>${x.n.toLocaleString('en')}</b></li>`).join('')}</ul>` : '<p class="mf-none">No decks have cards due that day.</p>'}`;
  };

  const wire = c => {
    wireEmptyStart(el);
    $('firstManual')?.addEventListener('click', async e => {
      const button = e.currentTarget;
      if (!ownDecks.length) return createFirstDeck(button, navGo);
      button.disabled = true;
      try {
        const { openAddCard } = await import('./browse.js');
        if (button.isConnected) openAddCard({
          decks: data.decks, defaultDeck: firstDeckId || ownDecks[0].id,
          refresh: () => { if (el.isConnected) renderToday(el); }
        });
      } catch { toast('Could not open the card editor. Try again.'); }
      finally { button.disabled = false; }
    });
    $('customLink')?.addEventListener('click', () => openCustomStudy());
    $('rescueManage')?.addEventListener('click', () => openRescue({ focus: 'rescueManage' }));
    $('rescueGo')?.addEventListener('click', () => openRescue({ offer: { ...rescue.offer, n: rescueDays }, focus: 'rescueGo' }));
    $('rescueNo')?.addEventListener('click', () => {
      dismissRescueToday();
      rescue = { ...rescue, offer: null };
      draw();
    });
    el.querySelectorAll('[data-rdays]').forEach(b => b.addEventListener('click', () => {
      rescueDays = +b.dataset.rdays;
      el.querySelectorAll('[data-rdays]').forEach(x => x.setAttribute('aria-pressed', x === b));
      $('rbPre').textContent = `~${Math.ceil(rescue.offer.backlog / rescueDays)} overdue + ${rescue.offer.typical} usual a day`;
    }));
    $('startBtn')?.addEventListener('click', () => launch({ deckIds: chosen }));
    $('missedBtn')?.addEventListener('click', () => launch({ deckIds: [missedTest.deckId], kind: 'ids', cardIds: missedIds, label: 'Drill missed' }));
    // "Review N more": lift the review limit of the decks being studied for the rest of today.
    $('moreRevBtn')?.addEventListener('click', async () => { await liftReviewLimit(data, chosen.length ? chosen : studyIds); renderToday(el); });
    $('optBtn')?.addEventListener('click', () => openOptions());
    $('studyOptsBtn')?.addEventListener('click', () => openOptions());
    // The streak opens "Your streak": the freeze, the last 7 days and planned days off (loaded when first needed).
    $('streakBtn')?.addEventListener('click', async () => (await import('./streak-sheet.js')).openStreakSheet({ onChange: () => renderToday(el), returnFocus: 'streakBtn' }));
    $('allDecksBtn')?.addEventListener('click', () => { chosen = []; db.setSetting('reviewDecks', chosen); draw(); });
    el.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', () => launch({ deckIds: [b.dataset.start], deckId: b.dataset.start, ...(b.dataset.subset ? { subset: b.dataset.subset } : {}) })));
    el.querySelectorAll('[data-fday]').forEach(b => b.addEventListener('click', () => { fcSel = fcSel === +b.dataset.fday ? null : +b.dataset.fday; drawForecastDetail(); }));
    drawForecastDetail();
    $('mfDetail')?.setAttribute('aria-live', 'polite');      // announce only the day a person picks, not the first line
    el.querySelectorAll('[data-setnew]').forEach(b => b.addEventListener('click', () => askSetNew(b.dataset.setnew)));
    $('addExamBtn')?.addEventListener('click', () => { const ids = coursesWithoutExam().map(d => d.id); openExamSheet(ids[0], async () => { await renderToday(el); focusIfLost('#addExamBtn', '#screen'); }, { choices: ids }); });
    el.querySelectorAll('[data-prep]').forEach(b => b.addEventListener('click', () => launch({ deckIds: [b.dataset.prep], deckId: b.dataset.prep, kind: 'prep' })));
    // Exam week: a mock exam on the deck (js/mock-exam-sheet.js loads when first needed).
    el.querySelectorAll('[data-mock]').forEach(b => b.addEventListener('click', async () => (await import('./mock-exam-sheet.js')).openTestSheet(b.dataset.mock, { mock: true })));
  };

  // A time budget applies to this launch only. Use Today's existing history
  // and caps for the preview. Review rebuilds the eligible queue on launch.
  const openSprint = async event => {
    const opener = event.currentTarget;
    const planner = await import('./sprint.js').catch(() => null);
    if (!opener.isConnected || !$('sheet').open) return;
    if (!planner) { toast('Could not open study sprints. Check your connection and try again.'); return; }
    const { SPRINT_MINUTES, startSprint, sprintEstimate } = planner;
    const now = Date.now();
    const { cards } = countFor(data, chosen.length ? chosen : studyIds);
    const built = buildQueue(cards, data.statesById, data.newLeft, now, data.reviewLeft,
      data.exam, data.answered, data.rescue, cleanLearnOrder(data.settings.learnOrder));
    const session = startSprint({ ...built, data, minutes: 20, now });
    const available = Math.ceil((session.sprint.endsAt - now) / 60000);
    const waiting = !session.queue.length && session.waiting[0]?.due > now;
    const offers = waiting ? [] : SPRINT_MINUTES.map(minutes => {
      const endsAt = Math.min(session.sprint.endsAt, now + minutes * 60000);
      const estimate = sprintEstimate({ ...session, sprint: { ...session.sprint, endsAt } }, now);
      return `<button type="button" class="btn ghost sprint-choice" data-minutes="${minutes}" ${estimate.cards ? '' : 'disabled'}>
        <b>${minutes} min</b><span>${estimate.cards ? 'About ' + plural(estimate.cards, 'card') : 'No cards fit'}</span></button>`;
    });
    openSheet(`<h2 id="sheetTitle">Start a study sprint</h2>
      ${available < 20 ? `<p role="status">The study day ends at 4 am. Up to ${plural(available, 'minute')} left.</p>` : ''}
      ${waiting ? `<p role="status">Next learning step in ${plural(Math.ceil((session.waiting[0].due - now) / 60000), 'minute')}.</p>`
        : `<div class="sprint-choices">${offers.join('')}</div>`}
      <div class="sheet-actions"><button type="button" id="sprintBack" class="btn ghost">Back</button></div>`);
    $('sprintBack').addEventListener('click', () => { openOptions(); $('sprintBtn').focus(); });
    for (const b of $('sheet').querySelectorAll('[data-minutes]')) b.addEventListener('click', () => {
      closeSheet();
      launch({ deckIds: chosen, minutes: Number(b.dataset.minutes) });
    });
  };

  // ----- Options (a sheet): decks, answer by, custom study -----
  const openOptions = (focusSel) => {
    const first = !$('sheet').open;
    if (modern) return openModernOptions(first);
    openSheet(`
      <h2 id="sheetTitle">Study options</h2>
      <section class="section">
        <h3 class="label" id="optDecksLbl">Decks</h3>
        <div class="chips" id="deckChips" role="group" aria-labelledby="optDecksLbl">
          <button type="button" class="tchip" data-all aria-pressed="${!chosen.length}">All decks</button>
          ${data.decks.map(d => {
            const dc = countFor(data, [d.id]);
            const depth = data.depth.get(d.id);
            return `<button type="button" class="tchip" data-deck="${esc(d.id)}" aria-pressed="${chosen.includes(d.id)}" ${depth ? `title="${esc(deckPath(data.decks, d.id))}"` : ''}>
              ${depth ? `<span class="sub-mark" aria-hidden="true">${icon('sub')}</span>` : ''}<i class="dot" style="background:${esc(d.color)}"></i>${esc(d.name)} <small class="mono">${dc.due} due · ${dc.fresh} new</small></button>`;
          }).join('')}
        </div>
      </section>
      <section class="section">
        <h3 class="label" id="optModeLbl">Answer by</h3>
        <div class="chips" id="modeChips" role="group" aria-labelledby="optModeLbl">
          <button type="button" class="tchip" data-typing="0" aria-pressed="${!typing}">Flipping the card</button>
          <button type="button" class="tchip" data-typing="1" aria-pressed="${typing}">Typing the answer</button>
        </div>
      </section>
      <button type="button" id="sprintBtn" class="btn ghost wide">${icon('clock')} Study sprint</button>
      <div class="sheet-actions">
        <button class="btn ghost" type="button" id="customBtn">Custom study…</button>
        <button class="btn primary" type="button" id="optDone">Done</button>
      </div>`);
    const sheet = $('sheet');
    // The screen behind is redrawn when a deck is picked, so the Options button it opened from is a new one: when
    // the sheet closes, put focus back on it (otherwise it would fall to the top of the page).
    if (first) sheet.addEventListener('close', () => $('optBtn')?.focus(), { once: true });
    sheet.querySelector('[data-all]').addEventListener('click', () => { chosen = []; pick(); openOptions('[data-all]'); });
    sheet.querySelectorAll('[data-deck]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.deck;
      chosen = chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id];
      pick(); openOptions(`[data-deck="${CSS.escape(id)}"]`);
    }));
    sheet.querySelectorAll('[data-typing]').forEach(b => b.addEventListener('click', () => {
      typing = b.dataset.typing === '1';
      db.setSetting('reviewTyping', typing);
      openOptions(`[data-typing="${b.dataset.typing}"]`);
    }));
    $('sprintBtn').hidden = !countFor(data, chosen.length ? chosen : studyIds).total;
    $('sprintBtn').addEventListener('click', openSprint);
    $('customBtn').addEventListener('click', () => openCustomStudy());
    $('optDone').addEventListener('click', closeSheet);
    if (focusSel) sheet.querySelector(focusSel)?.focus();
  };
  // Modern: a compact dialog. Decks are a searchable multi-select (a combobox with a listbox that stays open while ticking),
  // Answer mode is a two-way segmented control, and Custom study is a navigation row. It saves exactly what the chips did.
  const openModernOptions = first => {
    const dcOf = d => countFor(data, [d.id]);
    const all = countFor(data, studyIds);
    const items = [{ id: '', name: 'All decks', due: all.due, fresh: all.fresh }, ...data.decks.map(d => { const k = dcOf(d); return { id: d.id, name: d.name, path: deckPath(data.decks, d.id), color: d.color, depth: data.depth.get(d.id), course: d.course || '', due: k.due, fresh: k.fresh }; })];
    openSheet(`
      <h2 id="sheetTitle">Study options</h2>
      <div class="so-dialog">
        <div class="so-field">
          <span class="so-label" id="soDecksLbl">Decks</span>
          <div class="so-combo" id="soCombo">
            <button type="button" id="deckPick" class="so-trigger" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="deckList" aria-labelledby="soDecksLbl soVal"><span class="so-val" id="soVal"></span>${icon('down')}</button>
            <div class="so-pop" id="soPop" hidden>
              <div class="so-search">${icon('search')}<input id="deckFind" type="search" autocomplete="off" spellcheck="false" aria-label="Search decks" aria-controls="deckList" aria-autocomplete="list"></div>
              <ul class="so-list" id="deckList" role="listbox" aria-multiselectable="true" aria-label="Decks"></ul>
              <p class="so-none" id="soNone" role="status" hidden>No decks match</p>
            </div>
          </div>
        </div>
        <div class="so-field">
          <span class="so-label" id="soModeLbl">Answer mode</span>
          <div class="so-seg" id="modeChips" role="group" aria-labelledby="soModeLbl">
            <button type="button" data-typing="0" aria-pressed="${!typing}">Flip cards</button>
            <button type="button" data-typing="1" aria-pressed="${typing}">Type answers</button>
          </div>
        </div>
        <div class="so-rule" role="separator"></div>
        <button type="button" class="so-row" id="sprintBtn">Study sprint ${icon('chevron')}</button>
        <button type="button" class="so-row" id="customBtn">Custom study ${icon('chevron')}</button>
      </div>
      <div class="sheet-actions"><button class="btn primary" type="button" id="optDone">Done</button></div>`);
    const sheet = $('sheet');
    if (first) sheet.addEventListener('close', () => $('studyOptsBtn')?.focus(), { once: true });
    const combo = $('soCombo'), trig = $('deckPick'), pop = $('soPop'), find = $('deckFind'), list = $('deckList');
    let act = 0, shown = items;
    const isOn = it => it.id ? chosen.includes(it.id) : !chosen.length;
    const summary = () => !chosen.length ? 'All decks' : chosen.length === 1 ? (data.decks.find(d => d.id === chosen[0])?.name || 'All decks') : `${chosen.length} decks`;
    const drawTrigger = () => { $('soVal').textContent = summary(); $('soVal').title = chosen.length > 1 ? chosen.map(id => data.decks.find(d => d.id === id)?.name).filter(Boolean).join(', ') : summary(); };
    const drawList = () => {
      const q = find.value.trim().toLowerCase();
      shown = items.filter(it => !q || `${it.name} ${it.path || ''} ${it.course || ''}`.toLowerCase().includes(q));
      act = Math.max(0, Math.min(act, shown.length - 1));
      list.innerHTML = shown.map((it, i) => `<li role="option" id="soOpt${i}" data-deck="${esc(it.id)}"${it.id ? '' : ' data-all'} aria-selected="${isOn(it)}"${i === act ? ' class="act"' : ''} aria-label="${esc(`${it.name}, ${it.due} due, ${it.fresh} new`)}">
        <span class="so-tick" aria-hidden="true">${icon('check')}</span>
        ${it.id ? `<i class="dot" aria-hidden="true" style="background:${esc(it.color)}"></i>` : ''}
        <span class="so-name" aria-hidden="true"${it.path && it.depth ? ` title="${esc(it.path)}"` : ''}>${esc(it.name)}</span>
        <small class="so-n mono" aria-hidden="true">${it.due} due · ${it.fresh} new</small></li>`).join('');
      $('soNone').hidden = !!shown.length;
      find.setAttribute('aria-activedescendant', shown.length ? 'soOpt' + act : '');
    };
    const setAct = i => {
      if (!shown.length) return;
      list.children[act]?.classList.remove('act');
      act = (i + shown.length) % shown.length;
      const li = list.children[act]; li.classList.add('act');
      find.setAttribute('aria-activedescendant', li.id);
      li.scrollIntoView({ block: 'nearest' });
    };
    const toggle = i => {
      const it = shown[i]; if (!it) return;
      chosen = !it.id ? [] : chosen.includes(it.id) ? chosen.filter(x => x !== it.id) : [...chosen, it.id];
      pick(); act = i;
      $('sprintBtn').hidden = !countFor(data, chosen.length ? chosen : studyIds).total;
      list.querySelectorAll('[role=option]').forEach((li, k) => li.setAttribute('aria-selected', isOn(shown[k])));
      drawTrigger();
    };
    const setOpen = (open, back = true) => {
      if (open === !pop.hidden) return;
      pop.hidden = !open; trig.setAttribute('aria-expanded', String(open));
      combo.classList.toggle('open', open);
      if (open) { find.value = ''; act = Math.max(0, items.findIndex(isOn)); drawList(); find.focus(); list.children[act]?.scrollIntoView({ block: 'nearest' }); }
      else if (back) trig.focus();
    };
    drawTrigger();
    trig.addEventListener('click', () => setOpen(pop.hidden));
    trig.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } });
    find.addEventListener('input', () => { act = 0; drawList(); });
    find.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAct(act + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(act - 1); }
      else if (e.key === 'Home' && !find.value) { e.preventDefault(); setAct(0); }
      else if (e.key === 'End' && !find.value) { e.preventDefault(); setAct(shown.length - 1); }
      else if (e.key === 'Enter' || (e.key === ' ' && !find.value)) { e.preventDefault(); toggle(act); }
    });
    // Escape closes the list first (and the dialog stays), then focus goes back to the field.
    combo.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); setOpen(false); } });
    list.addEventListener('mousedown', e => e.preventDefault());
    list.addEventListener('click', e => { const li = e.target.closest('[role=option]'); if (li) toggle([...list.children].indexOf(li)); });
    combo.addEventListener('focusout', e => { if (!pop.hidden && !combo.contains(e.relatedTarget)) setOpen(false, false); });
    sheet.addEventListener('pointerdown', e => { if (!pop.hidden && !combo.contains(e.target)) setOpen(false, false); });
    sheet.querySelectorAll('[data-typing]').forEach(b => b.addEventListener('click', () => {
      typing = b.dataset.typing === '1';
      db.setSetting('reviewTyping', typing);
      sheet.querySelectorAll('[data-typing]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    }));
    $('sprintBtn').hidden = !countFor(data, chosen.length ? chosen : studyIds).total;
    $('sprintBtn').addEventListener('click', openSprint);
    $('customBtn').addEventListener('click', () => openCustomStudy());
    $('optDone').addEventListener('click', closeSheet);
  };
  // Remember the deck choice, and update the Today screen behind the sheet.
  const pick = () => { db.setSetting('reviewDecks', chosen); draw(); };

  // ----- Custom study: extra study beyond today's cards (like Anki's Custom study) -----
  function openCustomStudy() {
    const cards = countFor(data, chosen.length ? chosen : studyIds).cards;
    const forgot = customQueue('forgot', data, cards);
    const prep = customQueue('prep', data, cards);
    const isNew = c => { const st = data.statesById.get(c.id); return !st || st.state === NEW; };
    const newAvail = cards.filter(isNew).length;
    let days = 3, extra = 10;
    // Decks here with an exam coming up (subdecks use their parent's date unless they set one): only those with cards
    // that Exam prep would cover.
    const examOf = new Map(data.decks.map(d => [d.id, examInfo(effectiveDeck(data.decks, d.id))]));
    const exams = data.decks.map(deck => ({ deck, info: examInfo(deck) }))
      .filter(e => e.info && cards.some(c => subtreeIds(data.decks, e.deck.id).has(c.deckId) && examOf.get(c.deckId)));

    openSheet(`
      <h2 id="sheetTitle">Custom study</h2>
      <div class="cs-opt">
        <b>More new cards today</b>
        <div class="cs-row">
          <div class="stepper">
            <button type="button" class="icon-btn" id="csMinus" aria-label="Fewer">−</button>
            <input id="csNew" type="number" inputmode="numeric" min="1" max="999" value="${extra}" aria-label="Extra new cards">
            <button type="button" class="icon-btn" id="csPlus" aria-label="More">+</button>
          </div>
          <button class="btn primary small" type="button" id="csNewBtn" ${newAvail ? '' : 'disabled'}>Add (${newAvail.toLocaleString('en')} available)</button>
        </div>
      </div>
      <div class="cs-opt">
        <b id="csAheadLbl">Review ahead</b>
        <div class="chips" role="group" aria-labelledby="csAheadLbl">
          ${[[1, 'Tomorrow'], [3, '3 days'], [7, '1 week'], [14, '2 weeks']].map(([d, l]) =>
            `<button type="button" class="tchip" data-days="${d}" aria-pressed="${d === days}">${l}</button>`).join('')}
        </div>
        <button class="btn primary small" type="button" id="csAheadBtn"></button>
      </div>
      <div class="cs-opt">
        <b>Postpone reviews</b>
        <button class="btn primary small" type="button" id="csPostBtn">Choose…</button>
      </div>
      ${exams.length ? `<div class="cs-opt">
        <b>Exam prep · ${esc(exams.map(e => `${e.deck.name}: ${countdown(e.info).toLowerCase()}`).join(' · '))}</b>
        <button class="btn primary small" type="button" id="csPrepBtn" ${prep.queue.length ? '' : 'disabled'}>${prep.queue.length ? `Review ${plural(prep.queue.length, 'card')}` : 'All seen recently'}</button>
      </div>` : ''}
      <div class="cs-opt">
        <b>Cards I forgot today</b>
        <button class="btn primary small" type="button" id="csForgotBtn" ${forgot.queue.length ? '' : 'disabled'}>${forgot.queue.length ? `Review ${plural(forgot.queue.length, 'card')}` : 'None today'}</button>
      </div>
      ${modern ? '<div class="sheet-actions"><button class="btn primary" type="button" id="csDone">Done</button></div>' : ''}
      `);
    $('csDone')?.addEventListener('click', closeSheet);      // (Modern: the standard footer; the sections above keep their own buttons)

    const drawAhead = () => {
      const n = customQueue('ahead', data, cards, days).queue.length;
      $('csAheadBtn').textContent = n ? `Review ${plural(n, 'card')}` : 'Nothing due then';
      $('csAheadBtn').disabled = !n;
    };
    drawAhead();
    document.querySelectorAll('#sheet [data-days]').forEach(b => b.addEventListener('click', () => {
      days = +b.dataset.days;
      document.querySelectorAll('#sheet [data-days]').forEach(x => x.setAttribute('aria-pressed', x === b));
      drawAhead();
    }));
    const setExtra = v => { extra = Math.max(1, Math.min(999, Math.round(Number(v) || 1))); $('csNew').value = extra; };
    $('csNew').addEventListener('change', e => setExtra(e.target.value));
    $('csMinus').addEventListener('click', () => setExtra(extra - 5));
    $('csPlus').addEventListener('click', () => setExtra(extra + 5));
    $('csNewBtn').addEventListener('click', async () => {
      setExtra($('csNew').value);
      // Each deck being studied (and the decks inside it) gets `extra` more today, on top of any added earlier today. A parent that
      // has a new-card limit of its own also gets it, or it would still cap the subdecks.
      const picked = chosen.length ? chosen : studyIds, ids = withSubdecks(data, picked);
      for (const id of picked) for (const a of ancestors(data.decks, id)) if (Number.isFinite(a.newPerDay)) ids.add(a.id);
      await db.setSetting('extraNew', addExtraNew(data.settings.extraNew, [...ids], extra));
      closeSheet();
      toast(`+${extra} new ${extra === 1 ? 'card' : 'cards'} for each deck today`);
      renderToday(el);
    });
    // A sheet of its own, loaded when first needed.
    $('csPostBtn').addEventListener('click', async () => {
      try { (await import('./postpone-sheet.js')).openPostponeSheet({ data, cards, onChange: () => renderToday(el) }); }
      catch { toast("Couldn't open this. Check your connection and try again."); }
    });
    const go = (kind) => { closeSheet(); launch({ deckIds: chosen, kind, days }); };
    $('csAheadBtn').addEventListener('click', () => go('ahead'));
    $('csPrepBtn')?.addEventListener('click', () => go('prep'));
    $('csForgotBtn').addEventListener('click', () => go('forgot'));
  }

  draw();
  // The browser may announce that the app can be installed a moment after this screen is drawn, or the card may be closed.
  const onInstall = () => { if (el.isConnected) { if ($('whatsNewSlot')?.firstChild || $('ownNoticeSlot')?.firstChild) return; drawInstallCard($('installSlot')); stepAsideRemind($('remindSlot')); } else window.removeEventListener('install-change', onInstall); };
  window.addEventListener('install-change', onInstall);
  // Get Review's code (and the scheduling library it loads) ready in the background, so Start is instant. Not while this screen is
  // still being drawn and made ready: when the browser is idle (at the latest after 4 s), or as soon as a finger or the pointer is on Start.
  let warmed = false;
  const warm = () => { if (warmed) return; warmed = true; el.removeEventListener('pointerover', onNear); el.removeEventListener('pointerdown', onNear); el.removeEventListener('focusin', onNear); import('./review.js').catch(() => {}); };
  const onNear = e => { if (e.target.closest?.('#startBtn')) warm(); };
  el.addEventListener('pointerover', onNear);
  el.addEventListener('pointerdown', onNear);
  el.addEventListener('focusin', onNear);
  if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 4000 }); else setTimeout(warm, 2000);
}
