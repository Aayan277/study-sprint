// Review: the spaced-repetition session. (Choosing what to study happens on Today: js/today.js.)
//   1. Starting: from Today (all decks, one deck, or Custom study) or straight from a deck's page.
//   2. Session: see the front, flip (tap or Space) or type the answer, rate Again / Hard / Good / Easy.
//   3. Finish: cards reviewed, accuracy, time spent, streak and what's due tomorrow.

import * as db from './db.js';
import { SPRINT_MINUTES, startSprint, ratedSprint, nextSprintCard } from './sprint.js';
import { dayStart, dayEnd } from './days.js';
import { carriesOver } from './stats-calc.js';
import { buildQueue, shuffleQueue, cleanLearnOrder, LEARN_ORDER_DEFAULT, takeNext, addWaiting, formatInterval, formatIntervalLong, NEW, LEARNING, REVIEW, RELEARNING } from './queue.js';
import { singleKeysOn, stripKeys } from './shortcuts.js';
import { RATINGS, Rating, previewIntervals, rate, examGain, prepare7, recallNow, useOwnPlan } from './srs.js';
import { judgeTyped, buildAnswerIndex } from './match.js';
import { typeFacts, answerMode } from './type-in.js';
import { withAccepted, canAccept, addAccepted } from './accept.js';
import { diffAgainstBack, diffHTML, hasMarks } from './answer-diff.js';
import { formatHTML, mathHTML, answerText, spokenCard, answerTargets, shortDeckPath, answerSize, leadLines, leadPara, isLead, FRONT_LINES, BACK_LINES } from './format.js';
import { cardMediaHTML, warmCards } from './media.js';
import { noteFieldsHTML } from './note-fields.js';
import { playSounds, stopSound, hasSounds, autoplayBlocked } from './audio.js';
import { renderCloze, hasBlank, clozeFull } from './cloze.js';
import { hasMasks, occlusionHTML, occLabel, occSpeech } from './occlusion.js';
import { noteSession } from './install.js';
import { speak, stopSpeaking, canSpeak, stepsSpeech, elementsSpeech } from './speech.js';
import { parseStructured, suggestRating } from './steps.js';
import { maskMath } from './math.js';
import { mountScratch } from './scratchpad.js';
import { deckSchedulerOptions, personalW20, usesFsrs7 } from './sched-settings.js';
import { loadByDay } from './balance.js';
import { examOptions, examSchedule, examIsClose } from './exam.js';
import { loadAll, countFor, studyDeckIds, withSubdecks, nextDueText, customQueue, takeLaunch, loadStreak, scopeKey, live, launchStudy, liftReviewLimit } from './study-data.js';
import { isHidden, isNewLeechCounted, markLeech, buryUntil } from './browse-logic.js';
import { beforeLeech } from './leech-logic.js';
import { openCardPanel } from './browse.js';
import { deckPath, effectiveDeck } from './deck-tree.js';
import { drawSidebar } from './sidebar.js';
import { refreshBadge } from './badge.js';
import { $, esc, plural, toast, onControl, keepFocusOnPress, setFocusMode, openSheet, closeSheet, hideHint, icon, SPEAKER_ICON, streakHTML, foldOpen, saveFold, focusIfLost } from './ui.js';
import * as fx from './fx.js';
import { go as navGo, replace as navReplace, holdBack, releaseBack } from './nav.js';

// The session in progress. Kept while you visit other tabs, so you can come back to it.
let R = null;
// Own model hook: set at the start of a session only when the Own database exists, a model is loaded and the owner's switch is on
// (js/own-gate.js). Otherwise null, and every use below does nothing at all.
let ownHook = null;
let ownLib = null;      // js/own-plan.js, loaded together with ownHook (never for anyone who has no Own model loaded)
let trustLib = null;    // js/own-trust.js (the opt-in trust test), loaded the same way
// A computer with a mouse (vs a touchscreen): changes a hint's wording.
const MOUSE = matchMedia('(hover: hover) and (pointer: fine)');
// Modern style (Beta): a few places draw different markup for its focused Review (everything else is CSS: css/modern.css, REVIEW section).
const modern = () => document.documentElement.dataset.ui === 'modern';
// Per-card time counted toward "time spent", so leaving the phone on one card doesn't inflate it.
const MAX_CARD_MS = 2 * 60 * 1000;

// ---------- 1. starting ----------
// Today (js/today.js) decides what to study and hands it over with setLaunch(); this screen starts it.
// Exam prep and the other Custom study sessions come the same way (a launch with a `kind`).

export async function renderReview(el, deckId) {
  // Coming back to a session that's still going: carry on where you were.
  // (Unless Play changed some schedules meanwhile: then start fresh so no card is graded twice.)
  const launch = takeLaunch();         // Today may be starting something new: then don't resume the old session
  if (!launch && R?.active && R.day === dayStart() && (!deckId || R.deckId === deckId) && R.version === db.scheduleVersion()) {
    if (ownHook && R.current && !R.flipped && !R.ownPrep) preparePlan();         // (Own's scheduler may have been switched on meanwhile)
    R.settings.showIntervals = (await db.getSettings()).showIntervals;           // (Show review intervals may have been switched in Settings meanwhile)
    return renderSession(el);
  }

  const minutes = !launch?.kind && SPRINT_MINUTES.includes(launch?.minutes) ? launch.minutes : null;
  const data = await loadAll({ history: !!minutes });
  if (!el.isConnected) return;                 // you already moved to another screen
  const typing = data.settings.reviewTyping;

  // From Today (or a deck's page): its decks, or one of Custom study's sessions.
  if (launch) {
    const allIds = data.decks.map(d => d.id);
    const chosen = launch.deckIds.filter(id => allIds.includes(id));
    const c = countFor(data, chosen.length ? chosen : launch.kind === 'ids' ? allIds : studyDeckIds(data));      // (picked cards may come from any deck)
    const custom = launch.kind ? customQueue(launch.kind, data, c.cards, launch.days, launch.cardIds, { includeSuspended: launch.includeSuspended, spread: launch.spread, label: launch.label }) : null;
    if (custom && !custom.queue.length) {      // e.g. exam prep when every card was seen in the last 3 days
      toast(launch.kind === 'prep' ? 'You have seen every card in this deck in the last 3 days' : 'Nothing to review there');
      navReplace(launch.kind === 'prep' && launch.deckId ? `#/deck/${encodeURIComponent(launch.deckId)}` : '#/today');
      return;
    }
    // A plain Review of one deck with nothing due or new (waiting learning steps count as due, so they are not empty) is the caught-up
    // page below, the same as the direct route, not a "Session done" screen with 0 cards.
    if (launch.kind || !launch.deckId || c.total) return start(el, data, c.cards, typing, launch.deckId, custom, scopeKey(launch.deckIds, launch.kind, launch.days, launch.cardIds, launch.subset, minutes), custom ? null : launch.subset, minutes);
    deckId = launch.deckId;
  }
  // No deck and nothing started: the home screen is Today.
  if (!deckId) { navReplace('#/today'); return; }

  // From a deck's page (or a reload): straight into its cards (no setup screen).
  const c = countFor(data, [deckId]);
  if (c.total) return start(el, data, c.cards, typing, deckId, null, scopeKey([deckId]));
  const deck = data.decks.find(d => d.id === deckId);
  if (!deck) {
    el.innerHTML = `
      <div class="screen-head"><div><h1>Deck not found</h1></div></div>
      <div class="empty"><b>That deck isn’t here any more.</b><br>It may have been deleted, or the link is wrong.</div>
      <div class="res-actions">
        <a class="btn primary" href="#/decks">Open Decks</a>
        <a class="btn ghost" href="#/today">Back to Today</a>
      </div>`;
    return;
  }
  // A deck with no cards at all (suspended and buried ones count) is not "caught up": it has nothing to study yet.
  const inDeck = withSubdecks(data, [deckId]);
  const anyCards = [...data.deckOf.values()].some(d => inDeck.has(d));
  if (!anyCards) {
    el.innerHTML = `
      <div class="screen-head"><div><h1>${esc(deck.name)}</h1></div></div>
      <div class="empty"><b>No cards yet.</b><br>Add some cards to start studying this deck.</div>
      <div class="res-actions">
        <a class="btn primary" href="#/import/${encodeURIComponent(deckId)}">+ Add cards</a>
        <a class="btn ghost" href="#/today">Back to Today</a>
      </div>`;
    return;
  }
  // Caught up: Custom study's "Review ahead" is the way on. It looks 3 days ahead, then a week, then 2 weeks, for the first that has cards.
  const [aheadDays, aheadN] = [3, 7, 14].map(d => [d, customQueue('ahead', data, c.cards, d).queue.length]).find(([, n]) => n) || [0, 0];
  const aheadWhen = aheadDays === 3 ? 'in the next 3 days' : aheadDays === 7 ? 'in the next week' : 'in the next 2 weeks';
  el.innerHTML = `
    <div class="screen-head"><div><h1>${esc(deck.name)}</h1></div></div>
    <div class="empty"><b>All caught up.</b><br>Nothing is due in this deck right now. ${nextDueText(data, c.cards)}${aheadN ? `<br>Want to get ahead? Study ahead goes over the ${plural(aheadN, 'card')} due ${aheadWhen}.` : ''}</div>
    <div class="res-actions${aheadN ? ' ahead' : ''}">
      ${aheadN ? `<button class="btn primary" type="button" id="aheadBtn">Study ahead · ${plural(aheadN, 'card')}</button>
      <a class="btn ghost" href="#/today">Back to Today</a>` : '<a class="btn primary" href="#/today">Back to Today</a>'}
    </div>
    <p class="fin-links"><a class="link" href="#/deck/${esc(deckId)}">Open deck</a></p>`;
  // (Not a one-deck launch: that would go to the address we are already on, and nothing would redraw.)
  $('aheadBtn')?.addEventListener('click', () => launchStudy({ deckIds: [deckId], kind: 'ahead', days: aheadDays }));
}

// ---------- 2. session ----------
// custom: optional { queue, waiting, label } for a Custom study session instead of today's cards.
// subset: 'due' or 'new' keeps only that part of today's queue (the Due and New chips in Modern's deck lists).
function start(el, data, cards, typing, deckId, custom = null, scope = '', subset = null, minutes = null) {
  // Decks with an exam: the final pass brings cards forward, and the reviews that add most on exam day come first.
  const now = Date.now();
  // The plan (caps) is Today's, made for the whole exam; only the order is this session's.
  const exam = custom ? null : examSchedule(data.decks, cards, data.statesById, now, (card, st, examStart) =>
    examGain(st, examStart, now, deckSchedulerOptions(data.settings, effectiveDeck(data.decks, card.deckId))), data.exam.caps, undefined, personalW20(data.settings));
  const built = custom || buildQueue(cards, data.statesById, data.newLeft, now, data.reviewLeft, exam, data.answered, data.rescue, cleanLearnOrder(data.settings.learnOrder));
  const base = subset ? built.queue.filter(x => (x.kind === 'new') === (subset === 'new')) : built.queue;
  const waiting = subset === 'new' ? [] : built.waiting;      // (cards waiting out a learning step are part of Due)
  // Shuffle cards (Modern style): only the order shown. A deck with an exam, and Exam prep, keep their order (the reviews that add most on exam day come first).
  const timed = minutes ? startSprint({ minutes, data, queue: base, waiting, exam, now }) : null;
  const queue = !timed && modern() && data.settings.shuffleCards === true && !examIsClose(data.decks, base.map(x => x.card), now) && custom?.label !== 'Exam prep' ? shuffleQueue(base, custom ? LEARN_ORDER_DEFAULT : cleanLearnOrder(data.settings.learnOrder)) : base;
  R = {
    active: true, day: dayStart(), deckId, scope, typing, custom: custom?.label || null,
    settings: data.settings,                      // retention, steps, max interval, fuzz: per deck via schedFor
    // Reviews already due on each day, to even them out (and keep easy days light): balance.js.
    balance: { load: loadByDay([...data.statesById.values()]), easyDays: data.settings.easyDays },
    leech: { threshold: data.settings.leechThreshold, action: data.settings.leechAction },
    decks: data.decks,
    deckNames: new Map(data.decks.map(d => [d.id, deckPath(data.decks, d.id)])),
    // Each deck with the settings it inherits from the decks it's inside (study options, exam, read aloud).
    effective: new Map(data.decks.map(d => [d.id, effectiveDeck(data.decks, d.id)])),
    deckIds: [...new Set(cards.map(c => c.deckId))],
    statesById: data.statesById,
    queue, waiting, learnOrder: custom ? LEARN_ORDER_DEFAULT : cleanLearnOrder(data.settings.learnOrder),
    ...timed,
    current: null, flipped: false, typed: null, suggest: null,
    pool: cards, mixIndex: null,                // the decks' cards, and the index of their answers once a typed answer needs it (mixIndexOf)
    gloss: hasTerms(data.settings),             // does the glossary have terms to underline? (glossary-view.js is only loaded then)
    shownAt: 0, answerMs: 0, busy: false,
    stats: { reviewed: 0, again: 0, spent: 0, started: now },
    undo: [],
    answered: new Set(), leeches: [],      // cards answered and leeches caught this session (for the finish screen), kept in step with Undo
    outcomes: new Map(),                   // card id → every rating given this session, even if the card was suspended or buried later (the finish screen's Remembered / Difficult / Forgotten), kept in step with Undo
    grades: new Map(),                     // card id → the ratings given this session, kept in step with Undo ("Retry difficult cards" on the finish screen)
    version: db.scheduleVersion()
  };
  ownHook = null;
  const session = R;
  // session.ownWait settles to Own's module, or to null when Own is off. Answers and undos given before it settles wait for it (in order),
  // so none is lost; session.ownOn says whether Own is (still) worth preparing for: undefined while not known.
  session.ownWait = import('./own-gate.js').then(g => { g.resetOwnGate(); return g.ownModule(); }).then(async m => {
    if (!m || !(await m.begin({ session: true }))) { session.ownOn = false; return null; }
    ownLib = await import('./own-plan.js'); useOwnPlan(ownLib);
    trustLib = await import('./own-trust.js');
    session.ownOn = true;
    if (R === session) {                             // (not when another session started meanwhile)
      ownHook = m;
      if (R.current && !R.flipped) preparePlan();
    }
    return m;
  }).catch(() => { session.ownOn = false; return null; });
  nextCard(el);
}

// The scheduling options for a card: its deck's settings (or the overall ones), its deck's exam limits,
// and evening out the reviews.
const schedFor = (card, now = Date.now()) => {
  const deck = deckOf(card);
  // ownPlan: only when Own's scheduler (opt-in) made a plan for this very card; frozen when the buttons are drawn (see settlePlan).
  return { ...examOptions(deckSchedulerOptions(R.settings, deck), deck, now), balance: R.balance, ...(planFor(card) || {}) };
};

// The frozen plan for this card, ready for rate(), or null. Whether to plan was decided in preparePlan (Own was the scheduler when the card
// came up), and a plan that was frozen is used for that card whatever happens meanwhile, so the label and the saved gap agree. It keeps the
// moment it was made (`at`): a plan more than an hour old is refused by planFits, and FSRS schedules the card.
const planFor = card => (R.ownPlan && R.ownPlan.cardId === card.id ? { ownPlan: R.ownPlan, ...(R.ownPlan.trust ? { ownTrust: true } : {}) } : null);
// The trust test (opt-in, js/own-trust.js): the arm this card is in right now ('trust' | 'fsrs'), or null when the test is off or the card's deck is not FSRS-6 at 90%.
const trustArmOf = card => (ownHook?.trustConfig && trustLib ? trustLib.trustArmFor(ownHook.trustConfig(), R.settings, deckOf(card), card.id) : null);
// Waiting for the plan to be frozen: no rating buttons are drawn meanwhile (their labels would not be the gaps that get saved).
const planPending = () => !!R.ownPrep && !R.ownDone;

// ---- Own scheduler (opt-in; every step is skipped unless the owner's switch is on and Own is the scheduler) ----
// While the question is read, Own works out the gaps for a card that is in review. When the card is turned over, the plan is waited for at
// most PLAN_MS (300 ms) and then frozen: the buttons and the saved due date both come from it, so they agree. No plan (late, no memory of the
// card, out of date, the worker stopped...) means FSRS schedules the card, silently; Own counts it as a failed plan.
function preparePlan() {
  R.ownPrep = R.ownSettle = null; R.ownPlan = null; R.ownDone = false; R.ownTrustReq = false;
  const card = R.current?.card, state = card && R.statesById.get(card.id);
  if (!ownHook?.plan || !state || !R.current) return;
  // In the trust test a card follows its arm: 'fsrs' cards get no plan (plain FSRS), 'trust' cards get the trust plan (also in relearning).
  const arm = trustArmOf(card);
  if (arm === 'fsrs') return;
  if (arm === 'trust' ? state.state !== REVIEW && state.state !== RELEARNING : !ownHook.isPlanning() || state.state !== REVIEW) return;
  const now = Date.now();
  R.ownTrustReq = arm === 'trust';
  R.ownPrep = ownHook.plan({ card, state, now, opts: schedFor(card, now), decks: R.decks, trust: arm === 'trust' });
}
// -> a promise that is done once the plan is frozen (or known to be missing). Safe to call again; the plan never changes after the first call.
function settlePlan() {
  if (!R.ownPrep) return null;
  if (!R.ownSettle) {
    const prep = R.ownPrep, id = R.current.card.id, trustReq = R.ownTrustReq === true;
    R.ownSettle = ownLib.freezePlan(prep, plan => ownHook.settled(plan, { trust: trustReq })).then(plan => {        // (a missing plan is counted by settled)
      if (R?.current?.card.id !== id || R.ownPrep !== prep) return;
      R.ownPlan = plan; R.ownDone = true;
      // the buttons wait for this: draw them now, whichever screen code asked for them
      if (R.flipped && R.el?.isConnected && $('ratebar')) {
        $('ratebar').innerHTML = backBarHTML(); wireRatebar(R.el);
        ($('ratebar').querySelector('.rate') || $('stepBtn'))?.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  return R.ownSettle;
}

const deckOf = card => R.effective.get(card.deckId);
// A step-by-step card: its back has "Step 1: ... Step 2: ..." lines (steps.js). An elements card has "Element 1: ..." lines and
// is shown the same way (its steps are the elements, kind 'elements', no final answer). → { kind, intro, steps, final } or null.
const stepsOf = card => (hasBlank(card) || hasMasks(card) ? null : parseStructured(card.back, { mask: maskMath }));
const stepsLeft = () => { const sp = R?.flipped && R.current && stepsOf(R.current.card); return sp ? sp.steps.length - R.stepShown : 0; };
// How is this card asked? The card's own setting (typeIn), else its deck's, else the Today switch (R.typing): see type-in.js.
// A step or elements card, a box with no label, and a back with nothing to type are flipped; so is an answer too long to type.
const modeOf = card => answerMode(card, typeFacts(card), !!deckOf(card)?.typeAnswers, R.typing);
const typesAnswer = card => modeOf(card).type;
// Read the side showing (the back once flipped) in the deck's language.
// A side with sounds plays them (one after another) instead of reading the text out; any other side is read out.
function readAloud() {
  if (!R?.current) return;
  const { card } = R.current;
  const side = R.flipped ? 'back' : 'front';
  if (hasSounds(card, side)) { playSide(card, side); return; }
  stopSound();
  // A cloze card says "blank" for the hidden part, and the whole sentence once flipped. A picture says which part is hidden.
  const sp = stepsOf(card);
  const text = sp ? (R.flipped ? (sp.kind === 'elements' ? elementsSpeech : stepsSpeech)(sp, R.stepShown) : card.front) : hasMasks(card) ? occSpeech(card, R.flipped) : hasBlank(card) ? (R.flipped ? clozeFull(card.noteText) : card.front.replace(/(?<!\\)\[[^\]]*\]/, 'blank')) : (R.flipped ? card.back : card.front);
  speak(text, deckOf(card)?.ttsLang || '');
}

function playSide(card, side) {
  stopSpeaking();
  playSounds(card[side + 'Sounds'], { onBlocked: () => autoplayBlocked($('flash')?.querySelector('.rv-face:not([inert])') || document) });
}

function nextCard(el) {
  stopSpeaking();
  stopSound();
  if (R.sprint) {
    const { item, stop } = nextSprintCard(R);
    R.current = item || null;
    R.sprintStop = stop;
  } else R.current = takeNext(R.queue, R.waiting, Date.now(), R.learnOrder);
  R.flipped = false; R.typed = null; R.suggest = null; R.stepShown = 0; R.elMissed = new Set();
  R.shownAt = Date.now(); R.answerMs = 0;
  if (!R.current) return finish(el);
  // FSRS-7 (beta): get this card's FSRS-7 memory ready (rebuilt from its history the first time), while you read the question.
  R.prep = null;
  preparePlan();
  if (usesFsrs7(R.settings)) {
    const p = prepare7([R.statesById.get(R.current.card.id)], db.getCardLogs).catch(err => console.error(err));
    R.prep = { id: R.current.card.id, done: false, p };
    p.then(() => { if (R?.prep?.p === p) R.prep.done = true; });
  }
  renderSession(el, true);
  warmCards([...R.queue.slice(0, 3), ...R.waiting.slice(0, 1)].map(x => x.card));      // the next cards' pictures and sounds, if this device lacks them
}

// Cards left, split like Anki: new · learning · review. The current card's kind is underlined.
function countsHTML() {
  const all = [...R.queue, ...R.waiting];
  const n = k => all.filter(x => x.kind === k).length + (R.current?.kind === k ? 1 : 0);
  const cls = k => (R.current?.kind === k ? ' now' : '');
  // The word in front of each number (New, Learn, Due) is drawn by the CSS from data-label, so the
  // text inside each span stays just the number.
  return `<span class="c-new${cls('new')}" data-label="New">${n('new')}</span>
    <span class="c-learn${cls('learn')}" data-label="Learn" data-short="Lrn">${n('learn')}</span>
    <span class="c-rev${cls('review')}" data-label="Due">${n('review')}</span>`;
}

// The face that is turned away is hidden from screen readers and can't be focused or tabbed to (inert).
const HIDDEN = 'aria-hidden="true" inert';

// Draw the card on screen. Both faces are in the page from the start: the front, and the back (the
// question again, small, with the answer), so flip() only has to turn the card over.
//   enter: a new card is coming in, so it rises into place
// A back's HTML. A short first paragraph followed by more text (a multiple-choice answer and its explanation) leads: the answer is loud, the
// explanation sits under it, quieter (.ans-lead and .ans-more in styles.css). Both parts are formatted (and escaped) like any back.
function backHTML(back) {
  const p = leadPara(back);
  return p ? `<span class="ans-lead">${formatHTML(p.lead)}</span><span class="ans-more">${formatHTML(p.rest)}</span>`
    : leadLines(answerText(back), formatHTML(back), BACK_LINES);
}

function renderSession(el, enter = false) {
  hideHint();      // (a tooltip for a button the last card drew would stay on screen)
  if (!el.isConnected) return;       // you already moved to another screen: don't draw (or hide the tab bar) there
  R.el = el;
  if (!R.current) return finish(el);
  holdBack('session', askEnd);        // Back (an edge swipe) asks before leaving a running session
  const { card } = R.current;
  const sp = stepsOf(card);
  R.stepShown = sp ? Math.min(R.stepShown || 0, sp.steps.length) : 0;      // (an edit can change the number of steps)
  R.elMissed = new Set([...(R.elMissed || [])].filter(i => sp && i < R.stepShown));
  // The drawing stays when the same card is drawn again (an edit from the menu), and goes with the next card.
  const kept = pad && padKey === R.shownAt && pad.hasInk() ? pad.canvas : null;
  destroyPad();
  // Formatting (bold, lists…) is shown on the card; typed answers are checked against the plain text.
  const mode = modeOf(card);
  const typeThis = mode.type;
  const occ = hasMasks(card);
  const frontLen = occ ? 0 : answerText(card.front).length;          // measured as words, not as LaTeX
  const cloze = hasBlank(card);
  const frontFmt = occ || cloze ? '' : leadLines(answerText(card.front), formatHTML(card.front), FRONT_LINES);          // (several short lines: the first leads, see leadLines)
  const multi = isLead(frontFmt);
  // (a long unbroken word, like a URL or a chemical name, gets the smaller size even when the text is short)
  const size = multi ? ' multi' : frontLen > 120 ? ' xlong' : frontLen > 50 || (!occ && /\S{20,}/.test(answerText(card.front))) ? ' long' : '';
  // A tiny card (a word or two on each side) gets a smaller answer and sits in the middle of the card on a computer.
  const tiny = !size && !cloze && !occ && !sp && frontLen <= 14 && answerText(card.back).length <= 24;
  const fullPath = R.deckNames.get(card.deckId) || '';
  const sprintClock = R.sprint ? '<span class="sprint-clock mono" role="timer" aria-label="Sprint time remaining"></span>' : '';
  const deckLabel = `<span class="flash-deck" title="${esc(fullPath)}">${esc(shortDeckPath(fullPath))}${R.custom ? ` · ${esc(R.custom)}` : ''}${sprintClock ? ' · ' + sprintClock : ''}</span>`;
  // A cloze card shows its note's text with the blank hidden; its back is the same text with the answer marked, and
  // the note's Extra under it. Everything goes through renderCloze/formatHTML, so nothing in the text can inject HTML.
  // An image-occlusion card shows its picture with every box hidden and the highlighted one to name; the back uncovers that
  // box, with its label, and a button shows the whole picture. (occlusion.js builds the HTML, escaping the text.)
  const label = occ ? occLabel(card.occlusion.masks, card.occlusion.n) : '';
  const backSize = occ || sp ? '' : answerSize(answerText(cloze ? card.noteText : card.back));          // a long answer is smaller and left-aligned
  const front = occ
    ? `${card.occlusion.header ? `<p class="occ-head">${mathHTML(card.occlusion.header)}</p>` : ''}${occlusionHTML(card, 'front', { headed: !!card.occlusion.header })}`
    : cardMediaHTML(card, 'front', cloze ? renderCloze(card.noteText, card.cloze, 'front') : frontFmt);
  const answerHTML = occ
    ? `${occlusionHTML(card, 'back')}<p class="occ-label${label ? '' : ' none'}">${label ? mathHTML(label) : 'Hidden area'}</p>
       <button type="button" class="occ-peek" aria-pressed="false" aria-keyshortcuts="M">Show whole picture <kbd class="key-hint" aria-hidden="true">M</kbd></button>`
    : cloze
      ? cardMediaHTML(card, 'back', renderCloze(card.noteText, card.cloze, 'back'))
      : sp
        ? cardMediaHTML(card, 'back', stepsHTML(sp))
        : cardMediaHTML(card, 'back', backHTML(card.back));
  if (occ) import('./occlusion-view.js').catch(err => console.error(err));      // the zoom viewer, loaded the first time a picture card shows

  const speakHTML = canSpeak() || hasSounds(card, 'front') || hasSounds(card, 'back')
    ? `<button class="rv-speak" type="button" id="speakBtn" aria-label="${hasSounds(card, 'front') || hasSounds(card, 'back') ? 'Play the sound or read aloud' : 'Read aloud'}" data-hint="${hasSounds(card, 'front') || hasSounds(card, 'back') ? 'Play the sound or read aloud' : 'Read aloud'}"${singleKeysOn() ? ' data-hint-key="R"' : ''} aria-keyshortcuts="R">${SPEAKER_ICON}</button>` : '';
  const M = modern();
  const undoBtn = R.undo.length ? `<button class="link" type="button" id="undoBtn" aria-label="Undo" data-hint="Undo the last answer"${singleKeysOn() ? ' data-hint-key="Z"' : ''}>${icon('undo')}${M ? '<span>Undo</span>' : ''}</button>` : '';
  const scratchBtn = `<button class="${M ? 'rv-tool' : 'link'}" type="button" id="scratchBtn" aria-pressed="${scratchPref()}" aria-keyshortcuts="D" aria-label="Scratchpad${singleKeysOn() ? ' (D)' : ''}" data-hint="Scratchpad"${singleKeysOn() ? ' data-hint-key="D"' : ''}>${M ? `${icon('scratch')}<span>Scratchpad</span>` : PEN_ICON}</button>`;
  const moreBtn = `<button class="${M ? 'rv-tool' : 'link'} more" type="button" id="moreBtn" aria-label="Card actions: edit, flag, suspend, bury and more" data-hint="More">${icon('more')}</button>`;
  // The page heading is for screen readers only; it sits beside the bar, not in it, so the bar holds just its buttons.
  // Modern: Exit, the counts and Undo make the bar; the scratchpad, Edit and the card actions sit in the card's own header (rvTools).
  const head = M ? `
    <h1 class="sr-only">Review</h1>
    <div class="rv-head">
      <button class="link rv-end" type="button" id="endBtn">${icon('x')}<span>End</span></button>
      <div class="rv-counts mono" role="group" aria-label="Cards left: new, learning, due">${countsHTML()}</div>
      ${undoBtn}
    </div>` : `
    <h1 class="sr-only">Review</h1>
    <div class="rv-head">
      <div class="rv-counts mono" role="group" aria-label="Cards left: new, learning, due">${countsHTML()}</div>
      ${undoBtn}
      ${scratchBtn}
      ${moreBtn}
      <button class="link" type="button" id="endBtn">End</button>
    </div>`;
  const modeWord = R.custom || ({ new: 'New', learn: 'Learning' }[R.current.kind] || 'Review');
  const rvTools = M ? `
      <div class="rv-tools">
        <div class="rv-deck"><b title="${esc(fullPath)}">${esc(shortDeckPath(fullPath))}</b>${sprintClock || `<span>${esc(modeWord)}</span>`}</div>
        <div class="rv-acts">
          ${speakHTML}${scratchBtn}
          <button class="rv-tool" type="button" id="editBtn" aria-keyshortcuts="E" aria-label="Edit${singleKeysOn() ? ' (E)' : ''}" data-hint="Edit"${singleKeysOn() ? ' data-hint-key="E"' : ''}>${icon('edit')}<span>Edit</span></button>
          ${moreBtn}
        </div>
      </div>` : '';
  // The recap (the question again, above the answer) gets a wrapper in Modern, so the CSS can centre it in its half of the card.
  const recapHTML = cloze || occ ? '' : `<div class="flash-recap${backSize || sp ? ' small' : ''}">${M ? `<div class="rv-in">${front}</div>` : front}</div>`;
  const body = `
    <article class="flash rv-card${tiny ? ' tiny' : ''}${R.flipped ? ' flipped' : ''}${enter ? ' enter' : ''}" id="flash" ${R.flipped ? '' : `aria-labelledby="rvQ"${typeThis ? '' : ' aria-describedby="rvHint"'}`} ${R.flipped || typeThis ? '' : 'tabindex="0"'}>
      ${M ? rvTools : speakHTML}
      <div class="rv-turn">
        <div class="rv-face rv-front" ${R.flipped ? HIDDEN : ''}>
          <h2 class="sr-only">Question</h2>
          ${deckLabel}
          <div class="flash-front${size}" id="rvQ">${front}</div>
          ${typeThis ? '' : '<span class="sr-only" id="rvHint">Press Space or Enter to show the answer</span>'}
          ${sp?.kind === 'elements' ? `<p class="el-count">${sp.steps.length} elements</p>` : ''}
        </div>
        <div class="rv-face rv-back" tabindex="-1" role="region" aria-label="Answer"${R.typed ? ' aria-describedby="rvTyped"' : ''} ${R.flipped ? '' : HIDDEN}>
          ${deckLabel}
          ${recapHTML}
          <div class="flash-ans">
            <div class="rv-typed">${R.typed ? typedResultHTML() : ''}</div>
            <div class="flash-back${cloze ? ' cloze-full' : ''}${occ ? ' occ-back' : ''}${sp ? ' steps-back' : ''}${backSize}">${answerHTML}</div>
            ${card.noteExtra ? `<p class="flash-extra"${sp && R.stepShown < sp.steps.length ? ' hidden' : ''}>${formatHTML(card.noteExtra)}</p>` : ''}
            ${card.noteFields?.length ? `<div class="flash-fields"${sp && R.stepShown < sp.steps.length ? ' hidden' : ''}>${noteFieldsHTML(card.noteFields, name => foldOpen('field:' + name.toLowerCase()), formatHTML)}</div>` : ''}
          </div>
        </div>
      </div>
      ${M ? `<button class="rv-more" type="button" hidden>More below ${icon('arrowdown')}</button>` : ''}
    </article>
    ${typeThis && !R.flipped ? `
      <form class="typeform" id="typeForm" autocomplete="off">
        <input id="typeIn" type="text" maxlength="500" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type the answer" aria-label="Your answer" aria-describedby="rvQ">
        <button class="btn primary" type="submit">Check</button>
      </form>` : ''}
    <div class="ratebar" id="ratebar">${R.flipped ? backBarHTML() : showButtonHTML(typeThis)}</div>`;
  drawSessionPage(el, stripKeys(head), stripKeys(body));
  glossHook();
  setFocusMode(true);               // only once the round has drawn, so a failed draw can't leave the tabs hidden

  $('undoBtn')?.addEventListener('click', () => undo(el));
  $('endBtn').addEventListener('click', () => finish(el));
  $('moreBtn').addEventListener('click', () => openCardMenu('actions'));
  $('editBtn')?.addEventListener('click', () => openCardMenu('edit'));      // (Modern's card header; E does the same)
  $('scratchBtn').addEventListener('click', toggleScratch);
  keepFocusOnPress($('flash'), '.el-tick, .rv-more, #speakBtn');      // a tap on Got it / Missed (or More below, or Read aloud, which leaves the answer box ready to type in) must leave Space free to reveal and rate
  keepFocusOnPress($('scratchBtn').parentElement, '#scratchBtn');      // a mouse click on the pen must leave Space free to flip the card
  $('speakBtn')?.addEventListener('click', e => { e.stopPropagation(); readAloud(); });      // (the card flips on a click: not this one)
  autoSpeak(card);
  wireRatebar(el);
  mountPad(kept);
  $('flash').addEventListener('pointerdown', () => { selAtPress = selectedNow(); }, true);
  $('flash').addEventListener('click', e => {
    if (e.target.closest('.scratch, .scratch-tools, .rv-tools')) return;      // drawing (or choosing a tool, or a button in the card's header) is not a tap on the card
    if (e.target.closest('.rv-more')) { scrollMore(); return; }
    if (selectionEndedHere()) return;      // a click that ends selecting some words is not a tap to flip
    const zoom = e.target.closest('.occ-zoom');
    if (zoom) { import('./occlusion-view.js').then(v => v.zoomFrom(zoom)); return; }      // (once the viewer is loaded it handles this click first)
    if (e.target.closest('.occ-peek')) return;
    if (e.target.closest('[data-accept-typed]')) { acceptTyped(el); return; }
    if (e.target.closest('.gl-term, .gl-pop')) return;      // a tap on an underlined term opens its definition; it never flips the card
    const tick = e.target.closest('[data-tick]');
    if (tick) { toggleMissed(el, +tick.dataset.tick); return; }
    if (e.detail > 1) return;      // a double-click (to select a word) is not a tap to flip
    if (!R.flipped && !typeThis) flip(el);
  });
  $('flash').querySelector('.occ-peek')?.addEventListener('click', e => togglePeek(e.currentTarget));
  // A note field's fold stays open (or shut) the next time, for that field name, on this device. (toggle doesn't bubble: listen while it goes down.)
  $('flash').addEventListener('toggle', e => { const d = e.target.closest?.('.note-field'); if (d) saveFold('field:' + d.dataset.field, d.open); }, true);
  $('typeForm')?.addEventListener('submit', e => { e.preventDefault(); submitTyped(el); });
  // Keep focus on the card (the page was just redrawn, so it would drop to the page itself).
  if (typeThis && !R.flipped) $('typeIn').focus();
  else if (R.flipped) $('flash').querySelector('.rv-back').focus({ preventScroll: true });
  else ($('showBtn') || $('flash')).focus({ preventScroll: true });      // the Show answer button is announced as a button, and Space or Enter on it flips the card
  watchPanes();
  publishLive();
}

// Did this click end selecting some words of the card? (Then it must not flip the card.) A selection that was already there when
// the press began is old: tapping the card again just flips it (and drops the old selection).
let selAtPress = '';
const selectedNow = () => { const sel = getSelection?.(); return sel && !sel.isCollapsed && $('flash')?.contains(sel.anchorNode) ? String(sel).trim() : ''; };
function selectionEndedHere() {
  const now = selectedNow();
  if (!now) return false;
  if (now === selAtPress) { getSelection().removeAllRanges(); return false; }
  return true;
}

// ---------- long cards (Modern) ----------
// The question and the answer sit one above the other in the card. When that does not fit (a long question or answer) and the window is wide,
// they go side by side instead (.split), each pane scrolling on its own, and a "More below" button shows while a pane has text under the fold.
// It is decided by measuring (stacked first, so the answer never flips back and forth) and measured again whenever something resizes:
// fonts, maths and pictures that arrive late change the heights. All of it is a no-op in the Original style.
const WIDE = matchMedia('(min-width: 900px)');
let paneWatch = null, paneMut = null, paneFrame = 0;
function fitPanes() {
  const card = $('flash');
  if (!card || !modern()) return;
  const back = card.querySelector('.rv-back');
  if (R?.flipped && back) {
    const panes = [back, ...back.querySelectorAll(':scope > .flash-recap, :scope > .flash-ans')];
    const tops = panes.map(p => p.scrollTop);      // taking .split off and on again must not lose where the reader was
    const both = !!back.querySelector(':scope > .flash-recap') && !!back.querySelector(':scope > .flash-ans');
    card.classList.remove('split');
    // Measure the natural stacked layout; a split needs a recap AND an answer and room for two columns.
    const room = WIDE.matches && card.clientWidth >= 640;
    // V10's two-part rule: a long card splits by its content (visible text) OR when the stacked layout really overflows.
    const flat = t => String(t).replace(/\r\n?/g, '\n').replace(/\n\s*\n+/g, '\n').trim();
    const source = R.current.card;
    const steps = !!back.querySelector('.steps-back');      // step cards: only the steps already shown count, not the hidden ones
    const q = flat(answerText(source.front ?? ''));
    const stepText = el => { if (!el) return ''; const btns = new Set([...el.querySelectorAll('button')].map(x => x.innerText.trim()).filter(Boolean)); return el.innerText.split('\n').filter(l => !btns.has(l.trim())).join('\n'); };      // (the "Got it" buttons are not answer text)
    const a = flat(steps ? stepText(back.querySelector('.flash-back')) : answerText(source.back ?? ''));
    // Line breaks count only on cards with real length: short cards with helper lines (a reading, a word type) stay stacked.
    const longByContent = q.length > 130 || a.length > 210 || (q.includes('\n') && q.length > 60) || (a.split('\n').length > 3 && a.length > 120);
    const overflows = panes.some(p => p.scrollHeight > p.clientHeight + 3);
    card.classList.toggle('split', both && room && (longByContent || overflows));
    panes.forEach((p, i) => { if (tops[i]) p.scrollTop = tops[i]; });
    // a pane that scrolls on its own can be reached with the keyboard
    const split = card.classList.contains('split');
    back.querySelectorAll(':scope > .flash-recap, :scope > .flash-ans').forEach(p => {
      const on = (a, v) => (split ? p.setAttribute(a, v) : p.removeAttribute(a));
      on('tabindex', '0'); on('role', 'region'); on('aria-label', p.matches('.flash-recap') ? 'Question' : 'Answer');
    });
    // A layout animation still running (a transform adds scroll overflow that no ResizeObserver reports when it ends): measure again when it is over.
    const running = card.getAnimations?.({ subtree: true }).filter(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity) || [];
    if (running.length && !card._settleWait) {
      card._settleWait = true;
      Promise.allSettled(running.map(a => a.finished)).then(() => { card._settleWait = false; if (card.isConnected) fitPanes(); });
    }
  } else card.classList.remove('split');
  updateMore();
}
// The pane that still has text under the fold, the answer's first.
const moreTarget = card => [...card.querySelectorAll('.rv-back > .flash-ans, .rv-back > .flash-recap, .rv-back, .rv-front')]
  .find(p => p.clientHeight && p.scrollHeight - p.scrollTop - p.clientHeight > 4 && /auto|scroll/.test(getComputedStyle(p).overflowY));
function updateMore() {
  const card = $('flash'), btn = card?.querySelector('.rv-more');
  if (!btn) return;
  const pane = moreTarget(card);
  btn.hidden = !pane;
  btn.classList.toggle('at-left', !!pane?.matches('.flash-recap') && card.classList.contains('split'));      // the cue sits under the pane it is about
}
function scrollMore() {
  const card = $('flash'), pane = card && moreTarget(card);
  pane?.scrollBy({ top: Math.round(pane.clientHeight * .8), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function watchPanes() {
  paneWatch?.disconnect(); paneWatch = null;
  paneMut?.disconnect(); paneMut = null;
  const card = $('flash');
  if (!card || !modern()) return;
  fitPanes();
  const again = () => { if (!paneFrame) paneFrame = requestAnimationFrame(() => { paneFrame = 0; fitPanes(); }); };
  paneWatch = new ResizeObserver(again);
  paneWatch.observe(card);
  card.querySelectorAll('.flash-front, .flash-recap, .flash-back, .flash-extra, .flash-fields').forEach(x => paneWatch.observe(x));
  // text that is swapped in later (maths drawn, a learning step shown) is a new element the observer above never saw: measure again when the card's content changes
  paneMut = new MutationObserver(again);
  paneMut.observe(card, { childList: true, subtree: true, characterData: true });
  card.addEventListener('load', again, true);                 // a picture that arrives late (load does not bubble: listen on the way down)
  card.addEventListener('scroll', updateMore, true);
  document.fonts?.ready.then(again);
}

// Your own glossary (item 12): the terms on the card get a dotted underline and a definition popover. The module is only loaded
// when the glossary has terms (the module itself checks Settings → Appearance → "Glossary underlines", this device, each time).
const hasTerms = settings => Object.keys(settings || {}).some(k => k.startsWith('gloss:') && settings[k]);
function glossHook() {
  if (!R?.gloss || !R.current) return;
  const id = R.current.card.id;
  import('./glossary-view.js').then(v => (R?.current?.card.id === id ? v.underlineCard($('flash'), R.current.card) : null)).catch(err => console.error(err));
}
addEventListener('glossary-changed', () => { if (R) R.gloss = true; });      // the first term, added mid-session, counts from the next card

// Leave the current card available at zero. Only nextCard decides when to stop.
function showSprintClock(el, prog) {
  const deadline = R.sprint.endsAt;
  const duration = Math.max(1, Math.ceil((deadline - R.stats.started) / 1000));
  prog.setAttribute('aria-label', 'Sprint time used');
  prog.setAttribute('aria-valuemax', duration);
  const labels = el.querySelectorAll('.sprint-clock');
  const tick = () => {
    if (!labels[0]?.isConnected) return;
    const seconds = Math.min(duration, Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    const used = duration - seconds;
    prog.setAttribute('aria-valuenow', used);
    prog.setAttribute('aria-valuetext', plural(seconds, 'second') + ' left');
    prog.firstElementChild.style.width = (100 * used / duration).toFixed(1) + '%';
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    for (const label of labels) label.textContent = text;
    if (seconds) setTimeout(tick, 1000);
  };
  tick();
}

// Keep the same progress bar between cards to animate changes smoothly.
function drawSessionPage(el, head, body) {
  const bar = el.querySelector(':scope > .rv-prog');
  const left = R.queue.length + R.waiting.length + (R.current ? 1 : 0);   // relearning cards waiting for their turn count too
  const done = R.stats.reviewed, total = done + left;
  if (!bar) el.innerHTML = `${head}<div class="rv-prog" id="rvProg" role="progressbar" aria-label="Session progress" aria-valuemin="0"><i></i></div>${body}`;
  else {
    [...el.children].forEach(c => { if (c !== bar) c.remove(); });
    bar.insertAdjacentHTML('beforebegin', head);
    bar.insertAdjacentHTML('afterend', body);
  }
  const prog = el.querySelector(':scope > .rv-prog');
  if (R.sprint) return showSprintClock(el, prog);
  prog.setAttribute('aria-label', 'Session progress');
  prog.setAttribute('aria-valuemax', total);
  prog.setAttribute('aria-valuenow', done);
  prog.setAttribute('aria-valuetext', `${done} of ${total} cards done`);
  prog.firstElementChild.style.width = `${total ? (done / total * 100).toFixed(1) : 0}%`;
}

const showButtonHTML = typeThis => stripKeys(
  `<button class="btn ${typeThis ? 'ghost' : 'primary'} wide" type="button" id="showBtn" aria-describedby="rvQ">${typeThis ? "I don't know" : 'Show answer'}${typeThis ? '' : ' <kbd class="key-hint" aria-hidden="true">Space</kbd>'}</button>`);

// The buttons under the card: Show answer, or the four ratings.
function wireRatebar(el) {
  // Modern: a bar drawn under a pointer that is not moving (Show answer, then the ratings, in the same place) must not light up a button.
  // Hover looks wait (.waiting, css/modern.css) until the pointer really moves; a touch or a key never needed them.
  const bar = $('ratebar');
  if (modern()) {
    bar.classList.add('waiting');
    bar.onpointermove = e => { if (e.pointerType !== 'mouse' || e.movementX || e.movementY) bar.classList.remove('waiting'); };
  }
  $('showBtn')?.addEventListener('click', () => flip(el));
  $('stepBtn')?.addEventListener('click', () => revealStep(el));
  $('stepAllBtn')?.addEventListener('click', () => revealStep(el, true));
  $('ratebar').querySelectorAll('[data-rate]').forEach(b => b.addEventListener('click', () => answer(el, +b.dataset.rate)));
}

// Decks set to read aloud: the front when a card appears, the back when it's flipped (once each).
// A side with sounds plays them instead (unless the deck has "Play sounds automatically" off, which also leaves that side quiet).
function autoSpeak(card) {
  const key = `${card.id}:${R.flipped}`;
  if (R.spoken === key) return;
  const side = R.flipped ? 'back' : 'front';
  if (hasSounds(card, side)) {
    if (deckOf(card)?.soundAuto !== false) { R.spoken = key; playSide(card, side); }
    return;
  }
  if (deckOf(card)?.ttsAuto) { R.spoken = key; readAloud(); }
}

// Tell Today whether a session is in progress, so it can offer to resume it.
function publishLive() {
  live.resume = R?.active
    ? { left: R.queue.length + R.waiting.length + (R.current ? 1 : 0), deckId: R.deckId, label: R.custom || (R.sprint ? 'Timed sprint' : ''), scope: R.scope, day: R.day, version: R.version }
    : null;
}

// When the exam's limit moved what Hard, Good or Easy show (a card due long before the exam is not touched), say so in one quiet
// line: otherwise three buttons showing the same gap look like a bug. Nothing is said when the limit changed nothing.
function examCapNote(state, opts, ivl, cardId, now) {
  if (!(opts.maxDue > now)) return '';
  const free = previewIntervals(state, { ...opts, maxDue: null }, now, cardId);
  if (![Rating.Hard, Rating.Good, Rating.Easy].some(r => formatInterval(free[r]) !== formatInterval(ivl[r]))) return '';
  return `<p class="rate-note" id="rateNote">Exam ${new Date(opts.maxDue).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>`;
}

const RATE_ICON = { [Rating.Again]: 'again', [Rating.Hard]: 'hard', [Rating.Good]: 'check', [Rating.Easy]: 'easy' };
function rateButtonsHTML() {
  if (planPending()) return '';
  const card = R.current.card, state = R.statesById.get(card.id), opts = schedFor(card), now = Date.now();
  const ivl = previewIntervals(state, opts, now, card.id);
  const times = !(modern() && R.settings.showIntervals === false);     // Show review intervals (Modern style): off hides the time under each button, for sight and for screen readers
  return `<div class="rates">${RATINGS.map(({ rating, label, key }) => `
    <button type="button" class="rate r${rating}${R.suggest === rating ? ' suggested' : ''}" data-rate="${rating}" aria-keyshortcuts="${key}" aria-label="${label}${times ? `, next review in ${formatIntervalLong(ivl[rating])}` : ''}${R.suggest === rating ? ', suggested' : ''}">
      ${modern() ? `<span class="rate-ico" aria-hidden="true">${icon(RATE_ICON[rating])}</span>` : ''}<b>${label}</b>${times ? `<span class="mono">${formatInterval(ivl[rating])}</span>` : ''}${R.suggest === rating && stepsOf(R.current.card)?.kind === 'elements' ? '<small class="sug-l">Suggested</small>' : ''}<kbd class="key-hint" aria-hidden="true">${key}</kbd></button>`).join('')}</div>${times ? examCapNote(state, opts, ivl, card.id, now) : ''}`;
}

function typedResultHTML() {
  const { value, result, target } = R.typed;
  // A wrong or inexact answer shows which letters differ (the diff has the "You typed" row, so the line doesn't repeat it).
  let diff = !result.exact && value.trim() ? diffAgainstBack(value, target) : null;
  if (diff && (diff.tooDifferent || (result.correct && !hasMarks(diff)))) diff = null;     // too different: just "You typed X"
  // One corrected line (the card shows the answer itself); a "Closest answer" row only when the back has several answers.
  const shown = diff ? diffHTML(diff, { answerRow: false, closest: !!diff.alternate }) : '';
  if (result.correct) return `<p class="typed ok" id="rvTyped">${icon('check')} ${result.exact ? 'Correct' : 'Correct, with a small typo'}${result.exact || diff ? '' : `: <span class="given">${esc(value)}</span>`}</p>${shown}`;
  // "Accept my answer from now on" adds the typed text to the card's accepted answers (accept.js). You still pick the rating yourself.
  const accept = canAccept(R.current.card, value) ? '<p class="typed-accept"><button type="button" class="link" data-accept-typed>Accept my answer from now on</button></p>' : '';
  return `<p class="typed no" id="rvTyped">${icon('x')} ${value.trim() ? `Not quite.${diff ? '' : ` You typed <span class="given">${esc(value)}</span>`}` : 'No answer'}</p>${shown}${accept}`;
}

// Accept the typed text from now on: the card keeps it, and this answer counts as right (Good is suggested; the rating stays yours).
async function acceptTyped(el) {
  if (!R?.typed || !R.flipped || R.busy) return;
  const fresh = await db.get('cards', R.current.card.id);
  if (!fresh) { toast('That card changed; nothing to fix.'); return; }
  const saved = addAccepted(fresh, R.typed.value);
  if (saved === fresh) { toast('That answer is already accepted.'); return; }
  await db.saveCards([saved]);
  R.current.card = { ...R.current.card, acceptAnswers: saved.acceptAnswers };
  R.typed = { ...R.typed, mixedWith: undefined, result: { ...R.typed.result, correct: true, exact: true } };
  R.suggest = Rating.Good;
  $('flash').querySelector('.rv-typed').innerHTML = typedResultHTML();
  $('ratebar').innerHTML = backBarHTML();
  wireRatebar(el);
  $('flash').querySelector('.rv-back')?.focus({ preventScroll: true });
  toast('Accepted for this card');
}

// Turn the card over. Only the parts that change are touched (the card stays in the page, so the CSS
// turn can play), and nothing waits for it: 1–4 work the moment this returns.
function flip(el) {
  if (R.flipped) return;
  R.flipped = true;
  R.answerMs = Date.now() - R.shownAt;
  // "I don't know" while typing counts as a miss.
  if (typesAnswer(R.current.card) && !R.typed) R.suggest = Rating.Again;
  const flash = $('flash');
  flash.querySelector('.rv-typed').innerHTML = R.typed ? typedResultHTML() : '';
  document.scrollingElement?.scrollTo(0, 0);      // a long answer must not push the question out of place: the card is turned from the top
  flash.classList.add('flipped');
  ['role', 'tabindex', 'aria-label', 'aria-labelledby', 'aria-describedby'].forEach(a => flash.removeAttribute(a));
  const front = flash.querySelector('.rv-front'), back = flash.querySelector('.rv-back');
  front.setAttribute('aria-hidden', 'true'); front.inert = true;
  back.removeAttribute('aria-hidden'); back.inert = false;
  if (R.typed) back.setAttribute('aria-describedby', 'rvTyped'); else back.removeAttribute('aria-describedby');      // "Correct" / "Not quite" is read when focus lands here
  $('typeForm')?.remove();
  const settling = settlePlan();
  if (settling) {
    // Own scheduler: the buttons are drawn once the plan is frozen (at most PLAN_MS, see settlePlan). 1-4 meanwhile wait for it too (answer).
  } else {
    $('ratebar').innerHTML = backBarHTML();
    wireRatebar(el);
  }
  // FSRS-7 and the card's memory is still being rebuilt: draw the buttons again with the right intervals when it is ready.
  if (R.prep && !R.prep.done) {
    const prep = R.prep;
    prep.p.then(() => { if (R?.prep === prep && R.flipped && R.current?.card.id === prep.id && $('ratebar')?.querySelector('.rate')) { $('ratebar').innerHTML = backBarHTML(); wireRatebar(el); } });
  }
  // The button that was pressed is gone, so move focus to the answer: screen readers read it out, and the
  // keyboard stays where it was (1–4 and Space still rate).
  back.focus({ preventScroll: true });
  autoSpeak(R.current.card);
  // The rating bar sticks to the bottom of the screen, so the page stays where it is (the question does not move). Only in a window so
  // short that the bar scrolls with the page does the page go to the buttons.
  if (matchMedia('(max-height:260px)').matches) ($('ratebar').querySelector('.rate') || $('stepBtn'))?.scrollIntoView({ block: 'nearest' });
  fitPanes();
}

// ---------- step-by-step cards (B5) ----------
// The back of a "Step 1: ... Step 2: ..." card is a list with every step hidden. After the flip the bar under the card
// reveals one step at a time (Space, Enter, → or the button), A shows them all, and the rating buttons come once every step
// is on screen (1–4 rate at any time). Each revealed step takes the focus (no live region: the focus move is what is read out); the last one moves it to the final answer.
function stepsHTML(sp) {
  const shown = R.stepShown, all = shown >= sp.steps.length, el = sp.kind === 'elements';
  // An elements card adds a "Got it / Missed" toggle to each element (the rating is suggested from them, see backBarHTML).
  return `${sp.intro ? `<div class="steps-intro">${formatHTML(sp.intro)}</div>` : ''}
    <ol class="steps${el ? ' elements' : ''}" id="steps" aria-label="${el ? 'Elements' : 'Steps'}">${sp.steps.map((t, i) => `<li class="step" tabindex="-1" ${i < shown ? '' : 'hidden'}><div class="step-body">${formatHTML(t)}</div>${el ? tickHTML(i) : ''}</li>`).join('')}</ol>
    ${sp.final ? `<div class="steps-final" tabindex="-1" ${all ? '' : 'hidden'}><b class="steps-final-l">Answer</b><div>${formatHTML(sp.final)}</div></div>` : ''}`;
}
const tickHTML = i => stripKeys(tickRaw(i));
const tickRaw = i => {
  const missed = R.elMissed.has(i);
  return `<button type="button" class="el-tick" aria-pressed="${!missed}" data-tick="${i}" aria-keyshortcuts="X" aria-label="Element ${i + 1}: ${missed ? 'missed' : 'got it'}. Press to change.">${missed ? '✗ Missed' : '✓ Got it'}</button>`;
};
// What sits under a flipped card: the step buttons while steps are hidden, otherwise the four ratings.
// Elements cards: once every element is on screen, "You got 3 of 4. Suggested: Hard." sits above the ratings (suggestRating, steps.js).
function backBarHTML() { return stripKeys(backBarRaw()); }
function backBarRaw() {
  const sp = stepsOf(R.current.card);
  if (sp?.kind === 'elements' && R.stepShown >= sp.steps.length) {
    const n = sp.steps.length, missed = R.elMissed.size, rating = suggestRating(n, missed);
    R.suggest = rating;
    const word = RATINGS.find(r => r.rating === rating)?.label || '';
    return `<p class="step-try el-sum" id="elSum">You got ${n - missed} of ${n}. Suggested: ${word}.</p>${rateButtonsHTML()}`;
  }
  if (!sp || R.stepShown >= sp.steps.length) return rateButtonsHTML();
  const n = R.stepShown + 1, m = sp.steps.length, noun = sp.kind === 'elements' ? 'element' : 'step';
  return `<p class="step-try" id="stepTry">${noun === 'element' ? `Recall element ${n} of ${m}, then reveal.` : `Try step ${n} yourself, then reveal.`}</p>
    <div class="step-actions">
      <button class="btn primary wide" type="button" id="stepBtn" aria-keyshortcuts="Space Enter ArrowRight">Reveal ${noun} ${n} of ${m} <kbd class="key-hint" aria-hidden="true">Space</kbd></button>
      <button class="btn ghost wide" type="button" id="stepAllBtn" aria-keyshortcuts="A">Show all <kbd class="key-hint" aria-hidden="true">A</kbd></button>
    </div>`;
}
// An element's "Got it / Missed" toggle (a tap on it, or X for the latest revealed element).
function toggleMissed(el, i) {
  const sp = R?.flipped && R.current && stepsOf(R.current.card);
  if (!sp || sp.kind !== 'elements' || !(i >= 0 && i < R.stepShown)) return;
  if (R.elMissed.has(i)) R.elMissed.delete(i); else R.elMissed.add(i);
  const b = $('flash').querySelector(`[data-tick="${i}"]`);
  if (b) { const had = document.activeElement === b; b.outerHTML = tickHTML(i); if (had) $('flash').querySelector(`[data-tick="${i}"]`)?.focus(); }
  if (R.stepShown >= sp.steps.length) { $('ratebar').innerHTML = backBarHTML(); wireRatebar(el); }
}
function revealStep(el, all = false) {
  const sp = R?.flipped && R.current && stepsOf(R.current.card);
  if (!sp || R.stepShown >= sp.steps.length) return;
  const from = R.stepShown;
  R.stepShown = all ? sp.steps.length : from + 1;
  const flash = $('flash'), items = [...flash.querySelectorAll('#steps > li')];
  items.forEach((li, i) => { li.hidden = i >= R.stepShown; });
  if (R.stepShown >= sp.steps.length) flash.querySelectorAll('.steps-final, .flash-extra, .flash-fields').forEach(x => { x.hidden = false; });
  $('ratebar').innerHTML = backBarHTML();
  wireRatebar(el);
  const final = flash.querySelector('.steps-final');
  if (!all && final && R.stepShown >= sp.steps.length) final.focus();         // the last step also shows the final answer: read that
  else items[from]?.focus();                    // the step just revealed (the first of them, for Show all)
}

// ---------- scratchpad (B4) ----------
// A pencil icon (it is a drawing tool here, and the card menu's own Edit has a word beside it) in the top bar (or D) draws over the card with a pen, finger or mouse (scratchpad.js). On or off is remembered
// on this device. The drawing is never saved: a new card starts clean, a flip keeps it, leaving Review throws it away.
const SCRATCH_KEY = 'study-sprint-scratch';
const PEN_ICON = icon('edit');
const scratchPref = () => { try { return localStorage.getItem(SCRATCH_KEY) === '1'; } catch { return false; } };
const setScratchPref = on => { try { localStorage.setItem(SCRATCH_KEY, on ? '1' : '0'); } catch { /* fine: it just isn't remembered */ } };
let pad = null, padKey = 0, zoomWatch = null;
function destroyPad() {
  pad?.destroy(); pad = null;
  zoomWatch?.disconnect(); zoomWatch = null;
}
function mountPad(kept) {
  const card = $('flash');
  if (!card) return;
  padKey = R.shownAt;
  pad = mountScratch(card, {
    onChange: on => {
      setScratchPref(on);
      $('scratchBtn')?.setAttribute('aria-pressed', String(on));
      card.classList.toggle('scratching', on);
    }
  });
  if (kept) pad.restore(kept);
  // Hidden while the zoom viewer is open (it is a dialog added to the page).
  const mine = pad;
  const hideForZoom = () => {
    const v = document.querySelector('dialog.occ-view') ? 'hidden' : '';
    mine.canvas.style.visibility = v; mine.tools.style.visibility = v;
  };
  zoomWatch = new MutationObserver(hideForZoom);
  zoomWatch.observe(document.body, { childList: true });
  if (scratchPref()) pad.on();
}
function toggleScratch() {
  if (!pad) return;
  if (pad.isOn()) pad.off(); else pad.on();
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/review')) destroyPad(); });

// "Show whole picture": uncovers every box of the picture on the back (the CSS does it, from the figure's .peek class).
function togglePeek(button) {
  const on = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(on));
  button.closest('.rv-back')?.querySelector('.occ')?.classList.toggle('peek', on);
}

// Every answer of the decks being studied, for telling a mix-up (another card's answer) from a typo. Built at the first typed answer that
// is not exactly right, then kept for the session. In a very big library the current card's own deck is looked at first.
function mixIndexOf(card) {
  const own = c => (c.deckId === card.deckId ? 0 : 1);
  return R.mixIndex ??= buildAnswerIndex([...R.pool].sort((a, b) => own(a) - own(b)), c => (hasMasks(c) ? [] : answerTargets(c.back)), 5000);
}

function submitTyped(el) {
  const value = $('typeIn').value;
  if (!value.trim()) { $('typeIn').focus(); return; }
  // Either the answer as words or the text as written is right (typing the LaTeX works, and so does the literal text).
  const { target, mixedWith, ...result } = judgeTyped(value, withAccepted(answerTargets(R.current.card.back), R.current.card),
    { card: R.current.card, index: () => mixIndexOf(R.current.card) });
  R.typed = { value, result, target, mixedWith };
  R.suggest = result.correct ? Rating.Good : Rating.Again;
  $('typeIn').blur();
  flip(el);
}

async function answer(el, rating) {
  if (!R.flipped || R.busy) return;
  R.busy = true;
  const item = R.current, id = item.card.id;
  const prev = R.statesById.get(id) || null;
  if (R.ownPrep) { try { await settlePlan(); } catch { /* no plan: FSRS schedules */ } }
  const now = Date.now();
  if (usesFsrs7(R.settings)) await prepare7([prev], db.getCardLogs);       // (nearly always done already, see nextCard)
  const opts = schedFor(item.card, now);
  // Own's shadow record: the scheduling FSRS's chance of remembering the card, worked out from its state before this answer is rated.
  const gate = R.ownWait, pFsrs = R.ownOn !== false && prev?.state === REVIEW ? recallNow(prev, opts, now) : null;
  const next = rate(id, prev, rating, opts, now);
  const log = {
    cardId: id, timestamp: now, source: 'review',
    mode: R.typed ? 'typing' : 'flip',
    correct: rating !== Rating.Again,
    ms: R.answerMs || now - R.shownAt,
    rating,
    state: prev ? prev.state : NEW          // the card's state before this review (useful for stats and FSRS tuning later)
  };
  if (R.typed?.mixedWith && rating === Rating.Again) log.mixedWith = R.typed.mixedWith;      // the card whose answer was typed instead (confusion.js)
  const arm = trustArmOf(item.card);          // the trust test's arm and the card's due time are kept for its results table
  if (arm) { log.arm = arm; if (prev && Number.isFinite(prev.due)) log.due = prev.due; }
  try {
    const inStep = R.version === db.scheduleVersion();       // (a change that landed earlier, e.g. new weights from sync, must not be absorbed below)
    const saving = db.saveReview(next, log);
    // Rating feedback plays alongside the save and nothing waits for it: the next card is drawn the moment the save is done.
    fx.rated(rating, $('flash'), el.querySelector(`.rate[data-rate="${rating}"]`));
    const logId = await saving;
    // (through the gate, so an answer given before Own finished starting up is handed over, in order, once it has)
    gate?.then(m => m && m.afterAnswer({ logId, log, card: item.card, decks: R.decks, pFsrs, fsrsKind: usesFsrs7(R.settings) ? 7 : 6 }));
    if (inStep) R.version = db.scheduleVersion();
    R.statesById.set(id, next);
    // Still learning and due again today (in a few minutes)? It comes back this session.
    const requeued = (next.state === LEARNING || next.state === RELEARNING) && next.due <= dayEnd(now);
    if (requeued) addWaiting(R.waiting, { card: item.card, kind: 'learn', due: next.due, seen: Date.now() });
    // Forgotten too many times? It becomes a leech: tagged, and suspended unless Settings says tag only.
    let cardBefore = null, leeched = false, dropped = false;
    const answeredBefore = R.answered.has(id), outcomesBefore = R.outcomes.has(id) ? [...R.outcomes.get(id)] : null;      // (a suspended leech drops earlier Undo records: Undo puts the counters back as they were)
    const gradesBefore = R.grades.has(id) ? [...R.grades.get(id)] : null;      // (a suspended leech drops the card from the session, grades included: Undo puts them back as they were)
    if (next.lapses > (prev?.lapses || 0) && isNewLeechCounted(prev?.lapses || 0, next.lapses, await db.getCardLogs(id), R.leech.threshold)) {
      const inStep2 = R.version === db.scheduleVersion();
      const { before: [was], after: [leech] } = await db.changeCards([id], c => markLeech(c, R.leech.action));
      if (inStep2) R.version = db.scheduleVersion();
      if (leech) { cardBefore = was; leeched = true; }                   // (nothing when the card was deleted on another device meanwhile)
      if (leech?.suspended) { dropFromSession(id); dropped = true; } else if (leech) replaceInSession(leech);
      if (leech) toast(leech.suspended ? 'Leech: suspended. You can fix it at the end of the session.' : 'Leech: tagged “leech”. You can fix it at the end of the session.');
    }
    const spent = Math.min(now - R.shownAt, MAX_CARD_MS);
    const sprintBefore = R.sprint;
    if (R.sprint) R.sprint = ratedSprint(R.sprint, now - R.shownAt);
    R.undo.push({ sprintBefore, item, prev, logId, requeued, again: rating === Rating.Again, spent, cardBefore, leeched, gradesBefore, answeredBefore, outcomesBefore });
    R.answered.add(id);
    R.outcomes.set(id, [...(R.outcomes.get(id) || []), rating]);
    if (!dropped) R.grades.set(id, [...(R.grades.get(id) || []), rating]);      // (a suspended leech is out of the session: nothing to retry)
    if (leeched) R.leeches.push(id);
    R.stats.reviewed++; R.stats.spent += spent;
    if (rating === Rating.Again) R.stats.again++;
    nextCard(el);
  } finally {
    R.busy = false;
  }
}

// Take back the last thing done to a card (a rating, or suspending or burying it) and show that card again.
async function undo(el) {
  if (R.busy || !R.undo.length) return;      // (check busy first: a second tap while the first undo is saving must not drop an entry)
  const u = R.undo.pop();
  R.busy = true;
  try {
    if (u.left) await undoLeft(u); else await undoRating(u);
    const id = u.item.card.id;
    if (R.current && R.current.card.id !== id) R.queue.unshift(R.current);      // (the card just answered can be the current one again: a learning card shown again at once; it is put back below, not twice)
    R.active = true;
    if (u.sprintBefore) { R.sprint = u.sprintBefore; R.sprintStop = null; }
    stopSound();
    R.current = u.item; R.flipped = false; R.typed = null; R.suggest = null; R.stepShown = 0; R.elMissed = new Set();
    R.shownAt = Date.now(); R.answerMs = 0;
    preparePlan();                    // (Own's plan for the card that is back, like nextCard does)
    renderSession(el, true);
    // Said aloud (the toast is a live region): the card is back, so a screen-reader user knows what was taken back.
    const front = spokenCard(String(u.item.card.front || '').replace(/<[^>]*>/g, ' '), '', 41);
    toast(`${u.left ? (u.left === 'bury' ? 'Unburied' : 'Unsuspended') : 'Undid rating'}${front && front !== 'Picture' ? ': ' + front : ''}`);
  } finally {
    R.busy = false;
  }
}
// The card was suspended or buried from the session: it goes back to how it was.
async function undoLeft(u) {
  const inStep = R.version === db.scheduleVersion();
  await db.changeCards([u.item.card.id], now => {
    const back = { ...now };
    for (const [k, v] of Object.entries(u.was)) if (v === undefined) delete back[k]; else back[k] = v;
    return back;
  });
  if (inStep) R.version = db.scheduleVersion();
}
// The card was rated: its old schedule, the log and the session's counters go back.
async function undoRating(u) {
  const id = u.item.card.id;
  const inStep = R.version === db.scheduleVersion();
  await db.undoReview(id, u.prev, u.logId);
  R.ownWait?.then(m => m && m.afterUndo(u.logId));
  if (u.cardBefore) { const { after: [card] } = await db.changeCards([id], now => beforeLeech(now, u.cardBefore)); u.item = { ...u.item, card: card || u.cardBefore }; }   // un-leech it
  if (inStep) R.version = db.scheduleVersion();
  if (u.prev) R.statesById.set(id, u.prev); else R.statesById.delete(id);
  if (u.requeued) {
    const i = R.waiting.findIndex(w => w.card.id === id);
    if (i >= 0) R.waiting.splice(i, 1);
  }
  R.stats.reviewed--; R.stats.spent -= u.spent;
  if (!u.answeredBefore) R.answered.delete(id);      // (a card answered twice stays answered until both are undone; an earlier answer stays even if a leech suspension dropped its Undo record)
  if (u.outcomesBefore?.length) R.outcomes.set(id, [...u.outcomesBefore]); else R.outcomes.delete(id);
  if (u.leeched) { const i = R.leeches.lastIndexOf(id); if (i >= 0) R.leeches.splice(i, 1); }
  if (u.gradesBefore?.length) R.grades.set(id, [...u.gradesBefore]); else R.grades.delete(id);      // exactly as before that answer (a leech suspension had dropped them)
  if (u.again) R.stats.again--;
}

// ---------- card actions during a session ----------
// Take a card out of this session (it was suspended, buried, deleted, reset or given a new due date).
function dropFromSession(id) {
  R.queue = R.queue.filter(q => q.card.id !== id);
  R.waiting = R.waiting.filter(q => q.card.id !== id);
  R.undo = R.undo.filter(u => u.item.card.id !== id);     // its old ratings can't be undone any more
  R.grades?.delete(id);     // and it is no longer a card to retry
}
// Swap in a card's new version (it was edited, flagged or moved) wherever the session holds it.
function replaceInSession(card) {
  const swap = q => (q.card.id === card.id ? { ...q, card } : q);
  R.queue = R.queue.map(swap);
  R.waiting = R.waiting.map(swap);
  if (R.current?.card.id === card.id) R.current = { ...R.current, card };
  // Undo brings these cards back, so they must carry the edit too (or Undo would show the old text, and editing from it would save it again).
  // cardBefore is the card as it was before it became a leech: it keeps that, but gets the new content.
  R.undo = R.undo.map(u => {
    if (u.item.card.id !== card.id) return u;
    const before = u.cardBefore && { ...card, tags: (card.tags || []).filter(t => (u.cardBefore.tags || []).includes(t) || t !== 'leech'), suspended: u.cardBefore.suspended, buriedUntil: u.cardBefore.buriedUntil };
    return { ...u, item: { ...u.item, card }, cardBefore: before || u.cardBefore };
  });
}

// A cloze note was edited: swap in the new version of each of its cards the session holds, and take out the ones
// that no longer exist (a removed blank), so they can't be rated.
async function refreshNoteInSession(noteId) {
  const sibs = (await db.getAll('cards')).filter(c => c.noteId === noteId);
  const alive = new Set(sibs.map(c => c.id));
  const held = [...R.queue, ...R.waiting, ...R.undo.map(u => u.item)].filter(q => q.card.noteId === noteId);
  for (const q of held) if (!alive.has(q.card.id)) dropFromSession(q.card.id);
  for (const c of sibs) replaceInSession(c);
}

// The ⋯ button opens a short sheet of card actions (Edit, Flag, Bury, Suspend, More). E opens the editor straight
// away and I the full panel with the card's info (browse.js openCardPanel; More in the short sheet opens that panel too).
// Whatever you change, the sheet closes and you are back at the same card.
const LEAVES = ['suspend', 'bury', 'delete', 'reset', 'due'];
const BACK_TO_CARD = [...LEAVES, 'edit', 'flag', 'move', 'unsuspend', 'unbury'];
async function openCardMenu(mode = 'actions') {
  if (!R?.current) return;
  // The saved copy of the card, in case it was changed since it was drawn (the same way Play does it).
  const id = R.current.card.id;
  const card = (await db.get('cards', id)) || R.current.card;
  if (R.current?.card.id !== id) return;                 // the card moved on while that loaded
  const inStep = R.version === db.scheduleVersion();     // if something else already changed the schedule, the panel's own change must not hide that
  openCardPanel(card, {
    decks: R.decks, statesById: R.statesById, mode: mode === 'info' ? 'full' : mode, showInfo: mode === 'info', closeAfter: BACK_TO_CARD,
    onAction: async (act, fresh) => {
      if (inStep) R.version = db.scheduleVersion();
      // Editing a cloze note changes all its cards (and may delete some): bring the session in line first.
      if (act === 'edit' && card.noteId) await refreshNoteInSession(card.noteId);
      if (!R?.current) return;
      if (LEAVES.includes(act) || !fresh) { leaveSession(fresh && act, id); }
      else { replaceInSession(fresh); redrawCard(); }
    }
  });
}
// When the sheet closes, focus goes back onto the card (the button it was opened from was redrawn).
document.getElementById('sheet')?.addEventListener('close', () => {
  const sheet = document.getElementById('sheet');
  if (sheet.open || !R?.active || !location.hash.startsWith('#/review')) return;
  const card = document.getElementById('flash');
  (card?.classList.contains('flipped') && card.querySelector('.rv-back:not([inert])') || document.getElementById('typeIn') || document.getElementById('showBtn') || card)?.focus({ preventScroll: true });
});

// Quick keys: bury (-) or suspend (@) the card on screen without opening the panel.
async function quick(act) {
  if (!R?.current || R.busy) return;
  const session = R, id = R.current.card.id;
  session.busy = true;               // (a second press, or a rating, waits until this one is saved)
  try { await quickSave(act, id); } finally { session.busy = false; }
}
async function quickSave(act, id) {
  const session = R, inStep = R.version === db.scheduleVersion();
  await db.changeCards([id], c => (act === 'bury' ? { ...c, buriedUntil: buryUntil() } : { ...c, suspended: true }));
  if (R !== session) return;         // the session was left while that saved
  if (inStep) R.version = db.scheduleVersion();
  toast(act === 'bury' ? 'Buried until tomorrow' : 'Suspended');
  leaveSession(act, id);
}
// This card leaves the session. After Suspend or Bury, Undo brings it back. Usually it is the card on screen, and the next one comes;
// beside an open card panel (wide screens) you may have moved on already, and then the card on screen stays.
function leaveSession(act, id) {
  const onScreen = R.current.card.id === id;
  const item = onScreen ? R.current : [...R.queue, ...R.waiting].find(q => q.card.id === id);
  dropFromSession(id);
  if (item && (act === 'suspend' || act === 'bury')) {
    const { suspended, buriedUntil } = item.card;
    R.undo.push({ left: act, item, was: act === 'bury' ? { buriedUntil } : { suspended }, sprintBefore: R.sprint });
  }
  if (onScreen) nextCard(R.el); else redrawCard();
}
// Draws the card on screen again without wiping an answer half typed in the box.
function redrawCard() {
  const typed = $('typeIn')?.value;
  renderSession(R.el);
  if (typed && $('typeIn')) $('typeIn').value = typed;
}

// ---------- 3. finish ----------
// The back gesture during a session: ask, and keep going unless they say End. (Answers are saved either way.)
function askEnd() {
  if (!R?.active || document.getElementById('sheet')?.open) return;
  openSheet(`
    <h2 id="sheetTitle">End this session?</h2>
    <p>Your answers so far are saved. The cards you haven't done stay due.</p>
    <div class="sheet-actions">
      <button class="btn ghost" type="button" id="keepOn">Keep going</button>
      <button class="btn primary" type="button" id="endNow">End session</button>
    </div>`);
  $('keepOn').addEventListener('click', closeSheet);
  $('endNow').addEventListener('click', () => { closeSheet(); if (R?.active && R.el?.isConnected) finish(R.el); });
}

async function finish(el) {
  closeSheet();                 // a card panel or a question that was open belongs to the session that just ended
  releaseBack('session');
  destroyPad();
  paneWatch?.disconnect(); paneWatch = null;
  stopSound();
  R.active = false;
  publishLive();
  if (el.isConnected) setFocusMode(false);      // a late finish must not end focus mode on another screen (e.g. a Play round)
  if (el.isConnected) drawSidebar();            // the sidebar's counts and ring, now the round is done
  refreshBadge();                               // and the number on the app icon (badge.js)
  const { reviewed, again, spent } = R.stats;
  const cardsDone = R.answered.size;          // distinct cards: a card answered twice (Again, then Good) is one card, two answers
  const endedEarly = !!R.current || !!(R.sprintStop && R.sprintStop !== 'complete');
  // What "Keep going" would start: exactly Today's Start session (the decks chosen on Today, otherwise all of them).
  const data = await loadAll();
  const allIds = data.decks.map(d => d.id);
  // A session started from a deck (or Today's one chosen deck) keeps going in that deck and its subdecks, not in all decks.
  const chosen = allIds.includes(R.deckId) ? [R.deckId] : data.settings.reviewDecks.filter(id => allIds.includes(id));
  const studyIds = studyDeckIds(data);
  const scope = chosen.length ? chosen : studyIds;
  const rest = countFor(data, scope);
  // A session over one deck that left nothing there: the other decks of Today's choice (all decks when none is chosen) may still have cards due,
  // and finishing is the moment to offer them. Decks Today leaves out are not offered.
  const inScope = withSubdecks(data, scope);
  const todayIds = data.settings.reviewDecks.filter(id => allIds.includes(id));
  const elseIds = rest.total ? [] : (todayIds.length ? todayIds : studyIds).filter(id => !inScope.has(id));
  const elsewhere = elseIds.length ? countFor(data, elseIds) : null;
  // Reviews a daily review limit left for tomorrow (only worked out when some limit exists): "Review N more" lifts the limit for today.
  const over = data.reviewLeft.byDeck.size ? rest.heldByLimit : 0;
  const goOn = R.sprintStop === 'waiting' ? null : rest.total ? { word: 'Keep going', total: rest.total, ids: chosen } : elsewhere?.total ? { word: 'Continue', total: elsewhere.total, ids: elseIds } : null;
  // Match Today's forecast: reviews left today belong to today's bucket, but half-learned cards will be waiting tomorrow.
  const now = Date.now(), todayEnd = dayEnd(now), tomorrowEnd = dayEnd(now, 1);
  const dueTomorrow = data.cards.filter(c => {
    const st = data.statesById.get(c.id);
    return inScope.has(c.deckId) && st && st.state !== NEW && (carriesOver(st, now) || (st.due > todayEnd && st.due <= tomorrowEnd));
  }).length;
  const streak = await loadStreak(null, { settings: R.settings });
  // You may have switched to another screen while that loaded: don't draw over it.
  if (!R || !location.hash.startsWith('#/review')) return;
  if (reviewed) noteSession();            // a finished session: Today may now offer to install the app (install.js)
  const acc = reviewed ? Math.round((reviewed - again) / reviewed * 100) : 0;
  // Under a minute reads "<1 min" (a clock showing 0:00 looks like nothing was timed); from a minute on it is m:ss.
  const spentText = spent < 60000 ? '&lt;1 min' : `${Math.floor(spent / 60000)}:${String(Math.floor((spent % 60000) / 1000)).padStart(2, '0')}`;
  const title = R.sprintStop === 'time' ? 'Sprint finished'
    : R.sprintStop === 'waiting' ? 'Next review due later'
    : endedEarly ? 'Session ended' : reviewed && !rest.total ? 'Nice work' : 'Session done';
  // Cards that were forgotten (Again) or hard (Hard) at any point this session: "Retry difficult cards" studies just those (Modern).
  // The button's count comes from the queue the launch builds (customQueue 'ids' over the cards Review would load now), so it is exactly
  // the cards the session will get: a card suspended, buried or deleted since is not counted, and at 0 there is no button.
  const hardAll = [...R.grades].filter(([, g]) => Math.min(...g) <= Rating.Hard).map(([id]) => id);
  const hard = hardAll.length ? customQueue('ids', data, countFor(data, allIds).cards, 3, hardAll, { label: 'Retry difficult cards' }).queue.map(q => q.card.id) : [];
  // Outcome of each card this session, by its worst rating: forgotten (Again), difficult (Hard), remembered (Good or Easy). Every answer given counts, even if the card was suspended or buried afterwards (R.grades, for the retry, drops it).
  const worst = [...R.outcomes.values()].map(g => Math.min(...g));
  const forgotten = worst.filter(w => w <= Rating.Again).length;
  const difficult = worst.filter(w => w === Rating.Hard).length;
  const remembered = worst.filter(w => w > Rating.Hard).length;
  const sessionTime = spent < 60000 ? '&lt;1 min' : `${Math.floor(spent / 60000)}m ${Math.floor((spent % 60000) / 1000)}s`;
  const M = modern();

  const arrowLeft = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>';
  el.innerHTML = M ? `
    <section class="fin">
      <div class="fin-top">
        <button class="link fin-exit" type="button" id="finExit" aria-label="Exit to Today">${arrowLeft}<span>Exit</span></button>
        <div class="fin-counts mono" role="group" aria-label="Session: cards complete, to retry, left">
          <span class="c-done">${cardsDone} complete</span><span class="c-retry">${hard.length} to retry</span><span class="c-left">${rest.total} left</span>
          <i class="fin-bar" aria-hidden="true"><b style="width:${endedEarly && !R.sprintStop && rest.total + cardsDone ? Math.round(cardsDone / (cardsDone + rest.total) * 100) : 100}%"></b></i>
        </div>
        ${R.undo.length ? `<button class="link fin-undo" type="button" id="undoLast" aria-label="Undo last answer">${icon('undo')}<span>Undo</span></button>` : '<span class="fin-undo-slot" aria-hidden="true"></span>'}
      </div>
      <div class="fin-card">
        <span class="fin-ico" aria-hidden="true">${icon('done')}</span>
        <h1>${title}</h1>
        <p class="fin-sub">${plural(cardsDone, 'card')} studied · ${sessionTime}</p>
        <div class="fin-outcome" role="group" aria-label="Outcome">
          <div class="o-ok"><div class="v">${remembered}</div><div class="l">Remembered</div></div>
          <div class="o-hard"><div class="v">${difficult}</div><div class="l">Difficult</div></div>
          <div class="o-bad"><div class="v">${forgotten}</div><div class="l">Forgotten</div></div>
        </div>
        <div class="stats4" role="group" aria-label="Totals">
          <div><div class="v">${acc}%</div><div class="l">Accuracy</div></div>
          <div><div class="v">${dueTomorrow}</div><div class="l">Due tomorrow</div></div>
          <div><div class="v">${reviewed}</div><div class="l">${reviewed === 1 ? 'Answer' : 'Answers'}</div></div>
        </div>
        ${over > 0 ? `<p class="over-limit"><span><b>${over}</b> ${over === 1 ? 'review' : 'reviews'} left over your limit</span></p>` : ''}
        <div class="res-actions">
          ${goOn ? `<button class="btn primary" type="button" id="keepBtn" aria-label="${goOn.word}: ${plural(goOn.total, 'card')}">${goOn.word} · ${plural(goOn.total, 'card')}</button>` : ''}
          ${over > 0 ? `<button class="btn ${goOn ? 'ghost' : 'primary'}" type="button" id="moreRevBtn">Review ${over} more</button>` : ''}
          ${hard.length ? `<button class="btn ${goOn ? 'ghost' : 'primary'}" type="button" id="retryBtn">Retry difficult cards · ${hard.length}</button>` : ''}
          ${goOn || hard.length ? '' : '<button class="btn primary" type="button" id="againBtn">Back to Today</button>'}
          <p class="fin-links">${goOn || hard.length ? '<button class="link" type="button" id="againBtn">Back to Today</button><span aria-hidden="true">·</span>' : ''}<a class="link" href="#/decks">Decks</a></p>
        </div>
        <section class="finish-next" aria-label="What's next">
          ${streakHTML(streak, { chip: true })}
        </section>
      </div>
      <div id="finishMore" class="finish-more" hidden></div>
    </section>` : `
    <div class="screen-head"><div><h1>${title}</h1></div></div>
    <div class="stats4">
      <div><div class="v">${cardsDone}</div><div class="l">Cards reviewed</div></div>
      <div><div class="v">${acc}%</div><div class="l">Accuracy</div></div>
      <div><div class="v">${spentText}</div><div class="l">Time spent</div></div>
      <div><div class="v">${dueTomorrow}</div><div class="l">Due tomorrow</div></div>
    </div>
    ${reviewed > cardsDone ? `<p class="note">${plural(reviewed, 'answer')} on ${plural(cardsDone, 'card')}.</p>` : ''}
    ${over > 0 ? `<p class="over-limit"><span><b>${over}</b> ${over === 1 ? 'review' : 'reviews'} left over your limit</span></p>` : ''}
    <div class="res-actions">
      ${over > 0 && !goOn ? `<button class="btn primary" type="button" id="moreRevBtn">Review ${over} more</button>` : ''}
      ${goOn
        ? `<button class="btn primary" type="button" id="keepBtn" aria-label="${goOn.word}: ${plural(goOn.total, 'card')}">${goOn.word} · ${plural(goOn.total, 'card')}</button>
           ${over > 0 ? `<button class="btn ghost" type="button" id="moreRevBtn">Review ${over} more</button>` : ''}
           <button class="btn ghost" type="button" id="againBtn">Back to Today</button>`
        : '<button class="btn primary" type="button" id="againBtn">Back to Today</button>'}
    </div>
    <p class="fin-links"><a class="link" href="#/decks">Decks</a>${R.undo.length ? '<span aria-hidden="true">·</span><button class="link" type="button" id="undoLast">Undo last</button>' : ''}</p>
    <div id="finishMore" class="finish-more" hidden></div>
    <section class="finish-next" aria-label="What's next">
      ${streakHTML(streak, { chip: true })}
    </section>`;
  $('againBtn').addEventListener('click', () => { R = null; publishLive(); navGo('#/today'); });
  $('finExit')?.addEventListener('click', () => { R = null; publishLive(); navGo('#/today'); });
  $('moreRevBtn')?.addEventListener('click', async () => {
    await liftReviewLimit(data, chosen.length ? chosen : studyIds);
    R = null; publishLive();
    const { startStudy } = await import('./today.js');
    const before = location.hash;
    await startStudy({ deckIds: chosen });
    if (location.hash === before && el.isConnected) renderReview(el, chosen.length === 1 ? chosen[0] : undefined);
  });
  $('keepBtn')?.addEventListener('click', async () => {
    R = null; publishLive();
    const { startStudy } = await import('./today.js');
    const before = location.hash;
    await startStudy({ deckIds: goOn.ids });
    // Today's Start with one deck goes to #/review/<deck>: the address we are already on, so nothing would redraw. Do it here.
    if (location.hash === before && el.isConnected) renderReview(el, goOn.ids.length === 1 ? goOn.ids[0] : undefined);
  });
  $('retryBtn')?.addEventListener('click', () => {
    R = null; publishLive();
    const before = location.hash;
    launchStudy({ kind: 'ids', cardIds: hard, label: 'Retry difficult cards' });      // the same launcher as Practice test's "Drill missed"
    // (a session over all decks is already at #/review: the address would not change, so nothing would redraw. Do it here.)
    if (location.hash === before && el.isConnected) renderReview(el);
  });
  $('undoLast')?.addEventListener('click', () => undo(el));
  const slot = $('finishMore'), cardIds = [...R.answered], leechIds = [...R.leeches];
  slot.dataset.answered = cardIds.length; slot.dataset.leeches = leechIds.length;
  import('./finish-extras.js').then(m => m.drawFinishExtras(slot, { source: 'review', cardIds, leechIds })).catch(err => console.error(err));
  // The card that had the focus is gone: go to the heading, so a screen reader says the session is over.
  const h1 = el.querySelector('h1');
  if (h1) { h1.tabIndex = -1; focusIfLost(h1); }
  fx.finished(el, { complete: !R.current, reviewed });
}

// ---------- keyboard ----------
// Space or Enter flips. 1–4 rate. After flipping, Space or Enter picks the suggested button (Good unless typing said otherwise).
// Like Anki: E edits, I shows card info, - buries, @ suspends, R reads the card aloud.
document.addEventListener('keydown', e => {
  if (!R?.active || !document.getElementById('flash') || document.getElementById('sheet')?.open) return;
  if (document.querySelector('dialog.occ-view[open], dialog.occ-ed[open]')) return;      // the zoom viewer and the box editor have their own keys
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('.gl-pop')) return;      // a glossary popover has its own keys (Escape, Space and Enter close it)
  if (e.key === ' ' && e.target.closest?.('#flash.split .rv-back > :is(.flash-recap, .flash-ans)[tabindex="0"]')) return;      // a focused scroll pane (Modern's split card): Space scrolls it, it doesn't reveal or rate
  const inInput = e.target.matches('input, textarea, select') || e.target.isContentEditable;
  // Holding a reveal key must never rate the answer or advance through more cards.
  if (e.isComposing) return;
  if (e.repeat && !inInput) {
    if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
    return;
  }
  if (e.key === 'Escape' && e.target.id === 'typeIn') { e.preventDefault(); e.target.blur(); return; }      // out of the answer box: the single keys work again
  const onButton = onControl(e, 'flash');   // Enter or Space on a focused button should press that button, not flip or rate
  // Settings → Study → Single-key shortcuts (WCAG 2.1.4): off, the letter and number keys do nothing, and Space / Enter only act on the card itself.
  const keys = singleKeysOn(), cardKeys = keys || !!e.target.closest?.('#flash');
  if (!inInput && keys) {
    const k = e.key.toLowerCase();
    if (k === 'e' || k === 'i') { e.preventDefault(); openCardMenu(k === 'i' ? 'info' : 'edit'); return; }
    if (e.key === '-' || e.key === '@') { e.preventDefault(); quick(e.key === '-' ? 'bury' : 'suspend'); return; }
    if (k === 'r') { e.preventDefault(); readAloud(); return; }
    if (k === 'd') { e.preventDefault(); toggleScratch(); return; }
    if (k === 'a' && stepsLeft()) { e.preventDefault(); revealStep(R.el, true); return; }
    if (k === 'x' && R.flipped && R.stepShown && stepsOf(R.current.card)?.kind === 'elements') { e.preventDefault(); toggleMissed(R.el, R.stepShown - 1); return; }
    // Image occlusion: Z zooms the picture, M shows the whole picture (on the back).
    const face = $('flash').querySelector('.rv-face:not([inert])');
    if (k === 'z' && !face?.querySelector('.occ-zoom')) { e.preventDefault(); undo(R.el); return; }
    if (k === 'z' && face?.querySelector('.occ-zoom')) {
      e.preventDefault();
      // Opened with the key: focus goes back to the card (not the Zoom button), so Space still flips it afterwards.
      const back = R.flipped ? $('flash').querySelector('.rv-back') : $('flash');
      import('./occlusion-view.js').then(v => v.zoomFrom(face.querySelector('.occ-zoom'), back));
      return;
    }
    if (k === 'm' && face?.querySelector('.occ-peek')) { e.preventDefault(); togglePeek(face.querySelector('.occ-peek')); return; }
  }
  if (!R.flipped) {
    if (!onButton && cardKeys && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flip(R.el); }
    return;
  }
  if (stepsLeft() && !inInput && (((!onButton && cardKeys) && (e.key === ' ' || e.key === 'Enter')) || e.key === 'ArrowRight')) { e.preventDefault(); revealStep(R.el); return; }
  if (!inInput && keys && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); answer(R.el, +e.key); }
  else if (!onButton && cardKeys && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault();
    // A step-by-step card: Space only reveals (the last step shows the final answer). Rating it is 1–4 or a rating button, so a Space
    // pressed to see the final answer (or held down) can't rate the card by accident.
    if (stepsOf(R.current.card)?.kind !== 'elements' && stepsOf(R.current.card)) return;      // (an elements card suggests its rating, so Space takes that)
    answer(R.el, R.suggest || Rating.Good);
  }
});
