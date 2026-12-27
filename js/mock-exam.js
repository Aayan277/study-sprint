// The Practice test screen (#/test): taking a test, then the results. A calm mock exam: one question at a time, no feedback until you
// submit, Previous / Next, "Flag for review", a question navigator, an optional time limit, and a test you can leave and pick up again.
// The rules (building, grading, scores) are in mock-exam-logic.js; what is remembered is in mock-exam-store.js; the setup sheet is mock-exam-sheet.js.
// Reuse: Play's question builder (game.js), test options (test-options.js), typed-answer checking (match.js), and "Count answers as reviews" goes
// through the same code as Play (practice-save.js, source 'test').

import * as db from './db.js';
import { diffAgainstBack, diffHTML, hasMarks } from './answer-diff.js';
import { foldText } from './match.js';
import { dayStart } from './days.js';
import {
  elapsedFor, UNTAGGED, scoreRun, isAnswered, reviewIndices, retryQuestions, byTag, byDeck, tagLabel, missedIds, navState, clock, timeLeft, correctText, retakeRun, newState, toMark
} from './mock-exam-logic.js';
import { rememberTest, keepMissed, checkpoint, currentCopy, persistent, canMark, savedRunId, loadSaved, saveState, saveRun, clearSaved, saveResult, getHistory, KEYS } from './mock-exam-store.js';
import { savePracticeAnswer, markLeechIfDue, practicedToday, scheduleSummaryHTML } from './practice-save.js';
import { loadAll, launchStudy } from './study-data.js';
import { questionFor, questionAnnouncement, spokenPrompt } from './game.js';
import { canAccept, addAccepted } from './accept.js';
import { singleKeysOn, keyHint } from './shortcuts.js';
import { deckPath } from './deck-tree.js';
import { plainText, mathHTML, answerText, shownOption } from './format.js';
import { cardFiles } from './lazy-media.js';
import { imgHTML, warmCards } from './media.js';
import { soundsHTML, stopSound } from './audio.js';
import { occlusionHTML } from './occlusion.js';
import { holdBack, releaseBack, replace as navReplace } from './nav.js';
import { drawSidebar } from './sidebar.js';
import { refreshBadge } from './badge.js';
import { $, esc, plural, toast, setFocusMode, openSheet, closeSheet, icon, ring } from './ui.js';

const KIND_LABEL = { self: 'Self-marked', mc: 'Multiple choice', typing: 'Type the answer', cloze: 'Fill in the blank', tf: 'True or false' };
const PROMPT_LABEL = q => q.kind === 'self' ? 'Write your answer' : (q.kind === 'mc' ? (q.qtype === 'back' ? 'Which card is this?' : 'Pick the matching answer') : q.kind === 'tf' ? 'True or false: is this the right answer?' : q.kind === 'cloze' ? 'Fill in the blank' : 'Type the answer');
const sizeClass = text => { const n = answerText(text).length; return n > 120 ? ' xlong' : n > 50 ? ' long' : ''; };

let T = null;     // the test on screen: { el, run, state, decks, cards, since, base, ... }

// ---------- the screen ----------
export async function renderTest(el, deckId) {
  stopTest();
  // Answers still being saved are ticked off in the saved test: read it after that (but never keep the screen waiting for long).
  await Promise.race([saving, new Promise(done => setTimeout(done, 2000))]);
  if (!el.isConnected) return;
  // Still being saved: carry on with the same copy, or the next answer saved would make this one look out of date.
  const loaded = loadSaved(), saved = loaded && busy?.run.id === loaded.run.id && currentCopy(busy.state) ? busy : loaded;
  if (!saved) { await noTest(el, deckId); return; }
  const [decks, cardList] = await Promise.all([db.getDecks(), db.getAllCached('cards', { shared: true })]);
  if (!el.isConnected) return;
  // Only retain cards that can appear on this test. The shared cache is read-only.
  const ids = new Set(saved.run.questions.map(q => q.cardId));
  for (const q of saved.run.questions) if (Array.isArray(q.optIds)) for (const id of q.optIds) ids.add(id);
  const cards = new Map();
  for (const c of cardList) if (ids.has(c.id)) cards.set(c.id, c);
  T = { el, owner: Math.random().toString(36).slice(2), frozen: false, run: saved.run, state: saved.state, decks, cards, asking: null, submitting: false, lastNav: '', said: new Set(), entries: [], quietUntil: 0 };
  if (T.state.done) { await drawResults(); return; }
  if (T.state.marking) { T.submitting = true; await markNext(); return; }
  startTaking();
}

// Nothing to take (the address was typed, or the test is gone): the setup sheet opens over a short page.
async function noTest(el, deckId) {
  el.innerHTML = `<div class="screen-head"><div><h1>Practice test</h1></div></div>
    <p class="note">There is no test in progress.</p>
    <button class="btn primary" type="button" id="tSetup">Set up a practice test</button>`;
  // (Start builds the test and draws it here: the address does not change, so there is no route change to do it.)
  const open = async () => (await import('./mock-exam-sheet.js')).openTestSheet(deckId || '', { onStart: id => renderTest(el, id) });
  $('tSetup').addEventListener('click', open);
  open();
}

function stopTest() {
  setFocusMode(false);
  releaseBack('session');
  if (!T) return;
  setInert(false);
  clearInterval(T.timer);
  stopSound();
  T = null;
}

const keysAttr = k => (singleKeysOn() ? ` aria-keyshortcuts="${k}"` : '');
const q = () => T.run.questions[T.state.i];
const total = () => T.run.questions.length;
const elapsedNow = () => elapsedFor(T.run, T.base + performance.now() - T.since);
// Charge each slice once, including time before a reload or return to the deck.
// Away time on a continuous timer belongs to the exam, not to a question.
function recordTime() {
  const now = performance.now();
  T.state.spent[T.state.i] += Math.max(0, Math.round(now) - Math.round(T.qStart));
  T.qStart = now;
}
function persist() {
  if (T.frozen) return;                 // another tab took the test over: this one must not write over it
  if (!currentCopy(T.state)) {
    T.frozen = true;
    if (T.el.isConnected) showTabAsk();
    return;
  }
  recordTime();
  T.state.elapsed = Math.round(elapsedNow());
  T.state.saved = Date.now();
  T.state.owner = T.owner;
  const saved = checkpoint(T.run, T.state);
  if ($('tSaveWarning')) $('tSaveWarning').hidden = saved;
}

// ---------- taking the test ----------
function startTaking() {
  const { el, run, state } = T;
  T.base = state.elapsed; T.since = performance.now();
  setFocusMode(true);
  holdBack('session', backPressed);              // Back (an edge swipe) asks "Leave test?" instead of leaving
  const timed = run.cfg.limit > 0;
  el.innerHTML = `
    <div class="hud mono t-hud${timed ? ' t-timed' : ''}">
      <span id="tProg"></span>
      <span id="tDone" class="t-done"></span>
      ${timed ? '<span id="tClock" class="t-clock">Time left <b id="tClockV"></b></span>' : ''}
      <button class="link" id="tLeave" type="button">Leave</button>
    </div>
    <p class="err" id="tSaveWarning" role="alert" hidden>Storage unavailable. Keep this tab open or you may lose answers.</p>
    <div class="t-bar" id="tBar" role="progressbar" aria-label="Test progress" aria-valuemin="0" aria-valuemax="${total()}"><i id="tBarFill"></i></div>
    <div class="end-ask t-ask" id="tAsk" role="alertdialog" aria-labelledby="tAskT" hidden></div>
    <h1 class="sr-only">Practice test: ${esc(deckLabel(run.deckId))}</h1>
    <div class="t-layout" id="tLayout">
      <div class="t-main">
        <p class="prompt" id="tLabel"></p>
        <div class="flash play-card t-card" id="tCard">
          <div class="flash-front" id="tPrompt" role="heading" aria-level="2" tabindex="-1"></div>
        </div>
        <div id="tAnswer" class="t-answer"></div>
        <div class="t-step">
          <button class="btn ghost" id="tPrev" type="button"${keysAttr('P')}>‹ Previous${keyHint(' <kbd class="key-hint" aria-hidden="true">P</kbd>')}</button>
          <button class="btn primary" id="tNext" type="button">Next ›</button>
        </div>
        <div class="t-tools">
          <button class="btn ghost small" id="tFlag" type="button" aria-pressed="false"${keysAttr('F')}>${icon('flag')}<span>Flag for review</span>${keyHint(' <kbd class="key-hint" aria-hidden="true">F</kbd>')}</button>
          <button class="btn ghost small t-navbtn" id="tNavBtn" type="button">${icon('grid')}<span>Questions</span></button>
          <button class="btn ghost small" id="tClear" type="button" hidden>Clear answer</button>
          <button class="btn ghost small t-submit" id="tSubmit" type="button">Submit test</button>
        </div>
      </div>
      <aside class="t-nav" aria-label="Question navigator">
        <h2 class="t-nav-h">Questions</h2>
        <div class="t-grid" role="group" aria-label="Jump to a question"></div>
        ${legendHTML()}${jumpHTML()}
      </aside>
    </div>
    <div class="sr-only" id="tAnnounce" aria-live="polite"></div>`;
  wireJumps(el);
  $('tLeave').addEventListener('click', askLeave);
  $('tPrev').addEventListener('click', () => go(T.state.i - 1));
  $('tNext').addEventListener('click', () => (T.state.i >= total() - 1 ? askSubmit(true) : go(T.state.i + 1)));
  $('tFlag').addEventListener('click', toggleFlag);
  $('tClear').addEventListener('click', clearAnswer);
  $('tSubmit').addEventListener('click', askSubmit);
  $('tNavBtn').addEventListener('click', openNavSheet);
  el.querySelector('.t-grid').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) go(+b.dataset.q); });
  $('tAnswer').addEventListener('change', e => { if (e.target.matches('input[type=radio]')) setAnswer(T.state.i, q().kind === 'mc' ? +e.target.value : e.target.value === 'true'); });
  $('tAnswer').addEventListener('input', e => { if (e.target.id === 'tInput') setAnswer(T.state.i, e.target.value.trim() ? e.target.value : null); });
  $('tAnswer').addEventListener('submit', e => e.preventDefault());
  $('tAnswer').addEventListener('keydown', e => {
    if (e.target.tagName === 'TEXTAREA' || e.target.id !== 'tInput' || e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (e.repeat) return;
    if (T.state.i < total() - 1) go(T.state.i + 1);
    else askSubmit(true);
  });
  lastSecond = -1;
  showQuestion(T.state.i, { first: true });
  T.timer = setInterval(timed ? tickClock : housekeeping, timed ? 250 : 1000);
  if (timed) tickClock();
}

const legendHTML = () => `<ul class="t-legend" aria-label="Key">
  <li><i class="t-q answered" aria-hidden="true"></i>Answered</li><li><i class="t-q" aria-hidden="true"></i>Not answered</li>
  <li><i class="t-q flagged" aria-hidden="true"></i>Flagged</li></ul>`;

// Time: active by default, continuous when explicitly selected. The clock also saves the time used, so a reload gets it back.
let lastSecond = -1;
function tickClock() {
  if (!housekeeping()) return;
  const left = timeLeft(T.run, { elapsed: elapsedNow() });
  const sec = Math.ceil(left / 1000);
  if (sec !== lastSecond) {
    lastSecond = sec;
    const v = $('tClockV');
    if (v) v.textContent = clock(left);
    $('tClock')?.classList.toggle('clock-low', left <= 60000);
    for (const [at, text] of [[300, '5 minutes left'], [60, '1 minute left'], [30, '30 seconds left']]) {
      if (sec <= at && sec > at - 2 && !T.said.has(at) && T.run.cfg.limit * 60 > at) { T.said.add(at); announce(text); }
    }
  }
  if (left <= 0 && !T.submitting && !T.frozen) { announce('Time is up. Your test is being submitted.'); submit({ auto: true }); }
}
// Every second: stop if the screen was left (and keep the time used), else save the time.
function housekeeping() {
  if (!T) return false;
  if (!T.el.isConnected) { if (!T.submitting && !T.state.done) persist(); stopTest(); return false; }
  if (T.frozen) return false;
  if (!T.submitting && elapsedNow() - T.state.elapsed >= 950) persist();
  return true;
}
addEventListener('pagehide', () => { if (T && !T.submitting && !T.state.done && T.el.isConnected) persist(); });

const announce = text => { const a = $('tAnnounce'); if (a) a.replaceChildren(Object.assign(document.createElement('p'), { textContent: text })); };

// One question. first: the test just opened or resumed.
function showQuestion(i, { first = false } = {}) {
  if (!first) recordTime();
  T.state.i = i;
  T.qStart = performance.now();
  persist();
  const question = q(), card = T.cards.get(question.cardId);
  stopSound();
  $('tLabel').textContent = PROMPT_LABEL(question);
  const p = $('tPrompt');
  p.className = `flash-front${sizeClass(question.prompt)}`;
  p.innerHTML = (question.occ && card ? occlusionHTML(card, 'front', { zoom: false }) : imgHTML(question.image)) + mathHTML(question.prompt) + soundsHTML(question.sounds);
  if (question.prompt.includes('[…]') || question.occ) p.setAttribute('aria-label', spokenPrompt(question)); else p.removeAttribute('aria-label');
  drawAnswer(question, T.state.answers[i]);
  const ahead = T.run.questions.slice(i + 1, i + 4).map(x => T.cards.get(x.cardId)).filter(Boolean);
  if (ahead.some(c => {
    const files = cardFiles(c);
    return files.pictures.length || files.sounds.length;
  })) warmCards(ahead);
  updateChrome();
  if ($('tCard').getBoundingClientRect().top < 0) scrollTo(0, 0);
  // Focus goes to the question (a screen reader reads it from there); a typed question puts it in the box.
  const typed = question.kind === 'typing' || question.kind === 'cloze' || question.kind === 'self';
  (typed ? $('tInput') : p)?.focus({ preventScroll: true });
  announce(questionAnnouncement({ fmt: 'classic', total: total(), i }, question, { withText: typed }));
}

function drawAnswer(question, given) {
  const box = $('tAnswer');
  if (question.kind === 'self') {
    box.innerHTML = `<textarea class="t-response num-box" id="tInput" rows="6" maxlength="3000" aria-label="Your answer" placeholder="Write your answer" spellcheck="false" autocorrect="off">${esc(given || '')}</textarea>`;
  } else if (question.kind === 'mc') {
    const long = question.options.some(o => shownOption(o, question.qtype).length > 28);
    box.innerHTML = `<div class="options t-options${question.options.length > 4 ? ' six' : ''}${long ? ' long' : ''}" role="radiogroup" aria-labelledby="tPrompt">
      ${question.options.map((o, j) => `<label class="opt t-opt"><input type="radio" name="tq" value="${j}" ${given === j ? 'checked' : ''}>${keyHint(`<span class="key" aria-hidden="true">${j + 1}</span>`)}<span class="lbl">${mathHTML(shownOption(o, question.qtype), { inline: true })}</span></label>`).join('')}</div>`;
  } else if (question.kind === 'tf') {
    box.innerHTML = `<div class="t-claim"><span class="t-claim-l">Proposed answer</span><div class="t-claim-v" id="tClaim">${mathHTML(shownOption(question.shown, question.qtype))}</div></div>
      <div class="options t-options" role="radiogroup" aria-labelledby="tPrompt tClaim">
        ${[['true', 'True'], ['false', 'False']].map(([v, label], j) => `<label class="opt t-opt"><input type="radio" name="tq" value="${v}" ${given === (v === 'true') ? 'checked' : ''}>${keyHint(`<span class="key" aria-hidden="true">${j + 1}</span>`)}<span class="lbl">${label}</span></label>`).join('')}</div>`;
  } else {
    box.innerHTML = `<form class="typeform t-type" id="tType" autocomplete="off">
      <input id="tInput" type="text" maxlength="500" enterkeyhint="${T.state.i === total() - 1 ? 'done' : 'next'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Your answer" placeholder="Type the answer" value="${esc(typeof given === 'string' ? given : '')}"></form>`;
  }
}

// Progress, counts, the navigator and the buttons: everything that follows the answers and flags.
function updateChrome() {
  const { state, run } = T, n = total(), i = state.i, question = q();
  const answered = run.questions.filter((x, k) => isAnswered(x, state.answers[k])).length;
  $('tProg').innerHTML = `Question <b>${i + 1}</b> of ${n}`;
  $('tDone').textContent = `${answered} answered`;
  $('tBar').setAttribute('aria-valuenow', String(answered));
  $('tBar').setAttribute('aria-valuetext', `${answered} of ${n} answered`);
  $('tBarFill').style.width = `${(answered / n) * 100}%`;
  $('tPrev').disabled = i === 0;
  $('tNext').textContent = i >= n - 1 ? 'Review and submit' : 'Next ›';
  if (i < n - 1) $('tNext').insertAdjacentHTML('beforeend', keyHint(' <kbd class="key-hint" aria-hidden="true">N</kbd>'));
  if (i < n - 1 && singleKeysOn()) $('tNext').setAttribute('aria-keyshortcuts', 'N'); else $('tNext').removeAttribute('aria-keyshortcuts');
  const flagged = state.flags[i];
  $('tFlag').setAttribute('aria-pressed', String(flagged));
  $('tFlag').querySelector('span').textContent = flagged ? 'Flagged for review' : 'Flag for review';
  $('tClear').hidden = !isAnswered(question, state.answers[i]) || question.kind === 'typing' || question.kind === 'cloze' || question.kind === 'self';
  // The navigator (in the page on wide screens, in a sheet on phones): only the cells that changed are touched.
  document.querySelectorAll('.t-grid').forEach(syncGrid);
  const grid = document.querySelector('.t-nav .t-grid');
  const current = grid?.children[i];
  if (current && grid.clientHeight) {
    const top = current.offsetTop, bottom = top + current.offsetHeight;
    if (top < grid.scrollTop) grid.scrollTop = top;
    else if (bottom > grid.scrollTop + grid.clientHeight) grid.scrollTop = bottom - grid.clientHeight;
  }
  document.querySelectorAll('[data-jump]').forEach(b => {
    b.disabled = b.dataset.jump === 'flag' ? !state.flags.some(Boolean) : answered === n;
  });
}
const deckLabel = id => deckPath(T.decks, id) || 'Deleted deck';

// How one navigator cell looks and is named, from the answers and flags.
function cellOf(k) {
  const s = navState(T.run.questions[k], T.state.answers[k], T.state.flags[k]), cur = k === T.state.i;
  const cls = `t-q${s.answered ? ' answered' : ''}${s.flagged ? ' flagged' : ''}${cur ? ' current' : ''}`;
  const label = `Question ${k + 1}, ${s.answered ? 'answered' : 'not answered'}${s.flagged ? ', flagged' : ''}`;
  return { cls, label, cur, sig: `${cls}|${label}` };
}
function syncGrid(g) {
  if (g.children.length !== total()) { g.innerHTML = gridHTML(); return; }
  for (const b of g.children) {
    const c = cellOf(+b.dataset.q);
    if (b.dataset.sig === c.sig) continue;
    b.className = c.cls; b.setAttribute('aria-label', c.label); b.dataset.sig = c.sig;
    if (c.cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
}

function gridHTML() {
  return T.run.questions.map((x, k) => {
    const c = cellOf(k);
    return `<button type="button" class="${c.cls}" data-q="${k}" data-sig="${esc(c.sig)}"${c.cur ? ' aria-current="true"' : ''} aria-label="${c.label}">${k + 1}</button>`;
  }).join('');
}

function setAnswer(i, value) {
  if (T.submitting || T.frozen) return;
  if (T.run.cfg.continuous && elapsedNow() >= T.run.cfg.limit * 60000) {
    submit({ auto: true });
    return;
  }
  const wasAnswered = isAnswered(q(), T.state.answers[i]);
  T.state.answers[i] = value;
  persist();
  if (wasAnswered !== isAnswered(q(), value)) updateChrome();
}
function clearAnswer() {
  setAnswer(T.state.i, null);
  if (T.submitting) return;
  drawAnswer(q(), null);
  $('tAnswer').querySelector('input')?.focus({ preventScroll: true });
  announce('Answer cleared');
}
function toggleFlag() {
  const i = T.state.i;
  T.state.flags[i] = !T.state.flags[i];
  persist();
  updateChrome();
  announce(T.state.flags[i] ? `Question ${i + 1} flagged for review` : `Question ${i + 1} unflagged`);
}
function go(i) {
  if (i < 0 || i >= total() || i === T.state.i) return;
  closeSheet();
  showQuestion(i);
}

// The navigator as a sheet (phones; on a wide screen it sits beside the question).
const jumpHTML = () => `<div class="t-jumps">
  <button type="button" class="btn ghost small" data-jump="blank">Next blank</button>
  <button type="button" class="btn ghost small" data-jump="flag">Next flagged</button></div>`;
function wireJumps(root, modal = false) {
  root.querySelector('.t-jumps').addEventListener('click', e => {
    const kind = e.target.closest('[data-jump]')?.dataset.jump;
    if (!kind) return;
    for (let j = 1; j <= total(); j++) {
      const k = (T.state.i + j) % total();
      if (kind === 'flag' ? T.state.flags[k] : !isAnswered(T.run.questions[k], T.state.answers[k])) {
        if (modal) closeSheet();
        if (k === T.state.i) $('tPrompt').focus(); else go(k);
        return;
      }
    }
  });
}
function openNavSheet() {
  openSheet(`
    <h2 id="sheetTitle">Questions</h2>
    <p class="note" style="margin-top:0" id="tNavNote"></p>
    <div class="t-grid" role="group" aria-label="Jump to a question"></div>
    ${legendHTML()}${jumpHTML()}
    <div class="sheet-actions"><button class="btn primary" type="button" id="tNavSubmit">Submit test</button></div>`);
  const sheet = $('sheet');
  const fill = () => { sheet.querySelector('.t-grid').innerHTML = gridHTML(); $('tNavNote').textContent = counts(); };
  fill();
  wireJumps(sheet, true);
  updateChrome();
  sheet.querySelector('.t-grid').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) { closeSheet(); go(+b.dataset.q); } });
  $('tNavSubmit').addEventListener('click', () => { closeSheet(); askSubmit(); });
}
const counts = () => {
  const { run, state } = T;
  const un = run.questions.filter((x, k) => !isAnswered(x, state.answers[k])).length, fl = state.flags.filter(Boolean).length;
  return `${plural(total() - un, 'question')} answered, ${un} not answered${fl ? `, ${fl} flagged` : ''}.`;
};

// ---------- asking: leave, submit ----------
// The question is modal: everything else on the page (the test, the Leave bar, the app's own bar) is inert while it is open.
// Live regions and sheets stay as they are, so a toast is still announced.
// (The "open in another tab" question is the exception: Leave stays usable beside it, so only the test itself is inert.)
function setInert(on, modal = true) {
  (T?.inerted || []).forEach(e => { e.inert = false; }); if (T) T.inerted = [];
  if (!on) return;
  const out = [];
  if (!modal) { const l = $('tLayout'); if (l) { l.inert = true; out.push(l); } T.inerted = out; return; }
  for (let n = $('tAsk'); n && n !== document.body; n = n.parentElement) {
    for (const sib of n.parentElement?.children || []) {
      if (sib !== n && !sib.inert && !sib.matches('script, style, dialog, #toast, [aria-live], [role=status], [role=alert]')) { sib.inert = true; out.push(sib); }
    }
  }
  T.inerted = out;
}
function showAsk(kind, html) {
  closeSheet();
  T.asking = kind;
  T.opener = document.activeElement;
  const box = $('tAsk');
  box.innerHTML = html;
  if (box.querySelector('#tAskD')) box.setAttribute('aria-describedby', 'tAskD'); else box.removeAttribute('aria-describedby');
  box.hidden = false;
  if (kind === 'tab') box.removeAttribute('aria-modal'); else box.setAttribute('aria-modal', 'true');
  setInert(true, kind !== 'tab');
}
function hideAsk() {
  if (!T?.asking) return;
  if (T.frozen) { if (T.asking !== 'tab') showTabAsk(); return; }       // another tab owns the test: only "Continue here" lifts that question
  T.asking = null;
  $('tAsk').hidden = true;
  setInert(false);
}
// Leave: the answers stay saved; the test can be resumed from the deck page.
function askLeave() {
  if (T.submitting) return;
  showAsk('leave', `<p id="tAskT"><b>Leave test?</b> ${persistent ? 'Resume from Play or the deck page.' : 'Keep this tab open. Reloading may lose answers.'}${T.run.cfg.continuous ? ' The timer keeps running.' : ''}</p>
    <div class="end-ask-b"><button class="btn primary small" id="tAskNo" type="button">Keep testing</button><button class="btn ghost small" id="tAskYes" type="button">Leave test</button></div>`);
  $('tAskNo').addEventListener('click', keepTesting);
  $('tAskYes').addEventListener('click', leave);
  $('tAskNo').focus({ preventScroll: true });
}
function askSubmit(review = false) {
  if (T.submitting) return;
  const { run, state } = T;
  const open = run.questions.map((x, k) => k).filter(k => !isAnswered(run.questions[k], state.answers[k]));
  const flagged = state.flags.map((f, k) => (f ? k : -1)).filter(k => k >= 0);
  if (review !== true && !open.length && !flagged.length) { submit({}); return; }
  const list = ks => (ks.length > 8 ? `${ks.slice(0, 8).map(k => k + 1).join(', ')} and ${ks.length - 8} more` : ks.map(k => k + 1).join(', '));
  const lines = [open.length ? `${plural(open.length, 'question')} not answered (${list(open)}). They count as wrong.` : '', flagged.length ? `${flagged.length} flagged for review (${list(flagged)}).` : ''].filter(Boolean);
  showAsk('submit', `<div class="t-ask-text"><p id="tAskT"><b>Submit your test?</b></p><p class="t-ask-d" id="tAskD">${lines.join(' ') || counts()}</p></div>
    <div class="end-ask-b"><button class="btn primary small" id="tAskNo" type="button">${open.length ? 'Go to first unanswered' : flagged.length ? 'Go to first flagged' : 'Keep reviewing'}</button><button class="btn ghost small" id="tAskYes" type="button">Submit test</button></div>`);
  const target = open.length ? open[0] : (flagged[0] ?? T.state.i);
  $('tAskNo').addEventListener('click', () => { hideAsk(); if (target === T.state.i) keepTesting(); else go(target); });
  $('tAskYes').addEventListener('click', () => { hideAsk(); submit({}); });
  $('tAskYes').focus({ preventScroll: true });
}
// Escape / Back on the "Submit?" question: back to the button that opened it.
function dismissAsk() {
  const opener = T.opener;
  hideAsk();
  if (T.asking) return;
  const back = opener?.isConnected && opener !== document.body ? opener : $('tSubmit');
  back?.focus({ preventScroll: true });
}
function keepTesting() {
  hideAsk();
  const typed = q().kind === 'typing' || q().kind === 'cloze' || q().kind === 'self';
  (typed ? $('tInput') : $('tPrompt'))?.focus({ preventScroll: true });
}
function leave() {
  persist();
  const deckId = T.run.deckId;
  stopTest();
  navReplace(`#/deck/${encodeURIComponent(deckId)}`);
}
// Back (the back gesture): asks; a second Back while the question is up leaves (the way out where there is no Esc key).
function backPressed() {
  if (!T || T.state.done) return;
  if (T.asking === 'tab') return;
  if (T.asking === 'leave') leave(); else if (T.asking) dismissAsk(); else askLeave();
}

addEventListener('keydown', e => {
  if (!T || T.state.done || T.submitting || !$('tLayout') || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('sheet')?.open) return;
  if (e.isComposing || e.keyCode === 229 || T.asking === 'tab') return;
  if (T.asking && e.key === 'Enter' && e.repeat) { e.preventDefault(); return; }
  if (T.asking) { if (e.key === 'Escape') { e.preventDefault(); if (T.asking === 'leave') keepTesting(); else dismissAsk(); } return; }
  if (e.key === 'Escape') { e.preventDefault(); askLeave(); return; }
  const inField = e.target.matches?.('input[type=text], textarea, select');
  if (inField || !singleKeysOn()) return;
  const question = q();
  if (/^[1-6]$/.test(e.key) && (question.kind === 'mc' || question.kind === 'tf')) {
    const box = $('tAnswer').querySelectorAll('input[type=radio]')[+e.key - 1];
    if (box) { e.preventDefault(); box.checked = true; box.focus({ preventScroll: true }); box.dispatchEvent(new Event('change', { bubbles: true })); }
  } else if (/^[nN]$/.test(e.key)) { e.preventDefault(); if (T.state.i < total() - 1) go(T.state.i + 1); }
  else if (/^[pP]$/.test(e.key)) { e.preventDefault(); go(T.state.i - 1); }
  else if (/^[fF]$/.test(e.key)) { e.preventDefault(); toggleFlag(); }
});

// Two tabs: the "storage" event only fires in the other tab. When it changes the test, this tab stops writing (so neither silently overwrites
// the other) and asks; "Continue here" takes the test over and the other tab then asks the same.
addEventListener('storage', e => {
  if (!T || T.frozen || T.submitting || T.state.done || !KEYS.includes(e.key) || !$('tLayout')) return;
  T.frozen = true;
  showTabAsk();
});
function showTabAsk() {
  showAsk('tab', `<p id="tAskT"><b>This test is open in another tab.</b> Carry on there, or continue here (the other tab will stop).</p>
    <div class="end-ask-b"><button class="btn primary small" id="tAskYes" type="button">Continue here</button></div>`);
  $('tAskYes').addEventListener('click', () => {
    const el = T.el, mine = T.run, state = T.state;
    T.frozen = false;
    if (!loadSaved()) saveRun(mine, state);       // the other tab finished or discarded it: this copy goes back
    renderTest(el);
  });
  $('tAskYes').focus({ preventScroll: true });
}

// ---------- submitting ----------
async function submit({ auto = false }) {
  if (!T || T.submitting || T.frozen) return;
  if (!currentCopy(T.state)) { T.frozen = true; showTabAsk(); return; }
  T.submitting = true;
  clearInterval(T.timer);
  recordTime();
  hideAsk();
  closeSheet();
  const { run, state } = T;
  if (run.cfg.continuous && elapsedNow() >= run.cfg.limit * 60000) auto = true;
  state.elapsed = Math.round(Math.min(elapsedNow(), run.cfg.limit > 0 ? run.cfg.limit * 60000 : Infinity));
  state.finished = Date.now(); state.auto = auto;
  releaseBack('session');
  setFocusMode(false);
  startSaving(run, state);
  if (toMark(run.questions, state.answers).length) {
    state.marking = true;
    state.marks = run.questions.map(() => null);
    if (auto) T.quietUntil = performance.now() + 1000;
    if (!checkpoint(run, state)) {
      toast('Storage is full. Keep this page open until marking is complete.');
    }
    return markNext();
  }
  return finishSubmission();
}

// Freeze the answers and clock before showing the key. Only publish a score
// after marking, including when resuming a partly marked submission.
async function markNext() {
  const { run, state, el } = T;
  const pending = toMark(run.questions, state.answers).filter(i => ![0, 0.5, 1].includes(state.marks[i]));
  if (!pending.length) return finishSubmission();
  // (Not while the test is only in memory: a reload would bring back the copy from before Submit, and save these a second time.)
  if (persistent && pendingAnswers(run, state).length) {
    recordAnswers(run, state).then(r => { if (T?.run === run) T.entries.push(...r.entries); }, err => console.error('Could not save answers', err));      // (the results try again)
  }
  const i = pending[0], x = run.questions[i], back = canUnmark(state);
  el.innerHTML = `<section class="t-mark">
    <h1 tabindex="-1" id="tMarkTitle">Mark your answers · ${pending.length} left</h1>
    <div class="t-item">
      <h2>Question ${i + 1}</h2><div class="m">${imgHTML(x.image)}${mathHTML(x.prompt)}${soundsHTML(x.sounds)}</div>
      <h2>Your answer</h2><div class="t-response-text">${esc(state.answers[i])}</div>
      <h2>Card answer</h2><div class="m">${mathHTML(x.answer)}</div>
      <div class="t-marks">${['Incorrect', 'Partial · ½', 'Correct'].map((label, j) =>
        `<button type="button" class="btn ghost" data-mark="${j / 2}"${keysAttr(j + 1)}>${label}${keyHint(` <kbd class="key-hint" aria-hidden="true">${j + 1}</kbd>`)}</button>`).join('')}</div>
      ${back ? `<div class="t-step"><button type="button" class="btn ghost" id="tUnmark"${keysAttr('P')}>‹ Previous${keyHint(' <kbd class="key-hint" aria-hidden="true">P</kbd>')}</button></div>` : ''}
    </div></section>`;
  $('tMarkTitle').focus();
  scrollTo(0, 0);
  const change = (btn, fn) => btn?.addEventListener('click', () => {
    if (T?.run !== run || !btn.isConnected) return;
    if (performance.now() < T.quietUntil) { T.quietUntil = performance.now() + 1000; return; }
    if (!currentCopy(state) || !canMark(run.id, i)) {
      toast('Test changed in another tab. Reload to continue.');
      return;
    }
    fn();
    if (!checkpoint(run, state)) toast('Keep this tab open until marking is complete.');
    markNext();
  });
  for (const btn of el.querySelectorAll('[data-mark]')) change(btn, () => { state.marks[i] = +btn.dataset.mark; state.lastMark = i; });
  change($('tUnmark'), () => { state.marks[state.lastMark] = null; state.lastMark = null; });
}
// The last mark can still be taken back: until the next one is given, nothing has been saved from it.
const canUnmark = state => Number.isInteger(state.lastMark) && state.marks[state.lastMark] != null;

// 1, 2 and 3 mark an answer, as in a review; P goes back to the last one. When the time ran out in the middle of typing, the rest
// of that answer must not mark anything: marking starts after a second without a key.
addEventListener('keydown', e => {
  if (!T?.state.marking || !document.querySelector('.t-mark') || document.getElementById('sheet')?.open) return;
  if (performance.now() < T.quietUntil) { T.quietUntil = performance.now() + 1000; e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !singleKeysOn() || e.target.matches?.('input, textarea, select')) return;
  const btn = /^p$/i.test(e.key) ? $('tUnmark') : /^[123]$/.test(e.key) ? T.el.querySelectorAll('[data-mark]')[e.key - 1] : null;
  if (btn) { e.preventDefault(); btn.click(); }
});

async function finishSubmission() {
  const { run, state } = T;
  if (state.marking) state.markedAt = Date.now();
  state.marking = false;
  state.done = true;
  startSaving(run, state);
  state.hist = false;
  checkpoint(run, state);
  const history = await getHistory();
  if (T?.run !== run) return;
  const before = (history[run.deckId] || []).at(-1);
  state.prev = before ? before.pct : null;
  keepState(run, state);
  releaseBack('session');
  setFocusMode(false);
  await drawResults({ fresh: true });
}

// The result goes into the deck's history once (a reload right after submitting finds it not saved yet and does it).
async function ensureHistory(run, state, score) {
  if (state.hist) return;
  // Saving individual answers can checkpoint this state while the history write
  // is pending. A reload must still retry an uncommitted result.
  try {
    await saveResult(run.deckId, { run: run.id, at: state.finished, pct: score.pct, correct: score.correct, total: score.total, secs: Math.round(state.elapsed / 1000) });
    state.hist = true;
    keepState(run, state);
  } catch (err) {
    console.error('Could not save the result', err);
    if (T?.run === run) toast('Could not save the result to recent tests.');
  }
}
// Write the state back, but only while it is still the saved test (another one may have started since).
// (While it is being marked, another tab may have marked more: its copy stays.)
function keepState(run, state) { if (savedRunId() === run.id && (!state.marking || currentCopy(state))) saveState(state); }
// Counted as reviews: which answers are saved yet (0/1 each), so a reload in the middle of saving carries on where it stopped.
function startSaving(run, state) { state.rec = run.cfg.counts ? (state.rec || run.questions.map(() => 0)) : null; }
// The answers to save now. While they are being marked: not the ones without a mark, nor the last mark (it can still be taken back).
// The rest does not wait for them, so leaving the marking half done loses no review the app or the student already decided.
function pendingAnswers(run, state) {
  if (!state.rec) return [];
  const undecided = new Set(state.marking ? toMark(run.questions, state.answers).filter(i => state.marks[i] === null || i === state.lastMark) : []);
  return run.questions.map((x, i) => i).filter(i => state.rec[i] === 0 && !undecided.has(i) && isAnswered(run.questions[i], state.answers[i]));
}

// "Count answers as reviews" on: each answered question goes through the same path as Play's counted answers (practice-save.js).
// Each saved answer is marked in state.rec, so doing it again after a reload only does what is left. A row the log already has (the
// answer was written just before the reload) is marked without writing it a second time. True or false answers are logged only:
// a coin flip says too little about memory to move a schedule.
// Returns { entries (what this run saved), failed (how many could not be saved) }.
// One window at a time (another one can be saving the same test), and one save at a time in this one.
let saving = Promise.resolve(), busy = null;      // busy: the test { run, state } whose answers are being saved
const recordAnswers = (run, state) => {
  const go = () => recordAnswersNow(run, state), mine = busy = { run, state };
  const job = saving.then(() => (navigator.locks ? navigator.locks.request('study-sprint-test-answers', go) : go()));
  saving = job.catch(() => {}).then(() => { if (busy === mine) busy = null; });
  return job;
};
// The app closed while a submitted test's answers were being saved: save the rest. Called at start (app.js) and before another test takes its
// place (mock-exam-sheet.js); the results screen does it for itself.
// giveUp: the test being marked is about to be discarded or replaced, so its last mark is final too. Returns the test as it is saved then;
// throws when an answer could not be saved, so that the test is kept.
export async function finishSavedTest({ giveUp = false } = {}) {
  if (giveUp) await saving;
  const saved = loadSaved();
  if (!saved || (giveUp ? !saved.state.marking : T?.run.id === saved.run.id)) return saved;
  if (giveUp) saved.state.lastMark = null;
  if (!pendingAnswers(saved.run, saved.state).length) return saved;
  const { failed } = await recordAnswers(saved.run, saved.state);
  if (giveUp && failed) throw new Error('Not every answer could be saved');
  return saved;
}
async function recordAnswersNow(run, state) {
  const data = await loadAll();
  const env = { settings: data.settings, decks: data.decks, statesById: data.statesById, examCaps: data.exam.caps, playedToday: practicedToday(data.logs), newLeft: data.newLeft };
  const byId = new Map(data.allCards.map(c => [c.id, c]));
  // A resumed save can cross the 4am study-day boundary. Only look back to this submission.
  const logs = state.finished < dayStart() ? await db.getLogsSince(state.finished) : data.logs;
  const written = new Set(logs.filter(l => l.source === 'test' && l.timestamp >= state.finished).map(l => l.cardId));
  const entries = [];
  let leeches = 0, failed = 0;
  // (Both at the same moment: the student may be marking meanwhile.)
  const score = scoreRun(run.questions, state.answers, state.marks), pending = pendingAnswers(run, state);
  for (const i of pending) {
    const question = run.questions[i], res = score.per[i], card = byId.get(question.cardId);
    if (!card || written.has(question.cardId)) { state.rec[i] = 1; keepState(run, state); continue; }       // (a deleted card has nothing to save)
    const given = state.answers[i];
    const wrongPick = question.kind === 'mc' && !res.ok ? question.optIds?.[given] : undefined;
    const entry = { card, ok: res.ok, ms: state.spent[i] || 0, limitMs: Infinity, given: res.given,
      mixedWith: wrongPick && wrongPick !== card.id ? wrongPick : undefined, chars: answerText(question.prompt).length };
    try {
      await savePracticeAnswer(env, entry, {
        source: 'test', qtype: question.kind === 'mc' || question.kind === 'tf' ? question.qtype : 'typing', fmt: 'test', hard: false, untimed: true, logOnly: question.kind === 'tf',
        afterApply: async (c, prev, next, log) => { const hit = await markLeechIfDue(env.settings, c, prev, next, log); if (hit) leeches++; return hit ? { tags: hit.before.tags, suspended: hit.before.suspended } : null; }
      });
    } catch (err) { console.error('Could not save an answer', err); failed++; continue; }
    state.rec[i] = 1; keepState(run, state);
    entries.push(entry);
  }
  drawSidebar();          // the sidebar's counts and ring
  refreshBadge();         // and the number on the app icon
  if (leeches) toast(`${plural(leeches, 'card')} became ${leeches === 1 ? 'a leech' : 'leeches'}: you keep forgetting ${leeches === 1 ? 'it' : 'them'}`);
  return { entries, failed };
}

// Save what is left and say how it went in the results' status line.
async function saveAnswers(run, state) {
  const slot = () => { const e = $('tSched'); return e?.isConnected && T?.run.id === run.id ? e : null; };
  // Starting another test replaces this run's recovery checkpoint.
  const actions = slot() ? T.el.querySelectorAll('.t-result-actions button, #tMore button, #tRetrySet') : [];
  for (const b of actions) b.disabled = true;
  if (slot()) slot().innerHTML = '<p class="sched-note">Saving your answers to the schedule…</p>';
  const left = pendingAnswers(run, state).length;
  let res;
  try { res = await recordAnswers(run, state); } catch (err) { console.error('Could not save answers', err); res = { entries: [], failed: left }; }
  for (const b of actions) b.disabled = false;
  const e = slot();
  if (!e) return;
  T.entries.push(...res.entries);          // with the ones saved while you were marking (some of them before a reload: then no summary, it would be short)
  if (res.failed) {
    e.innerHTML = `<p class="sched-note">Couldn’t save ${plural(res.failed, 'answer')} to the schedule. <button class="link" type="button" id="tRetry">Retry</button></p>`;
    $('tRetry').addEventListener('click', () => saveAnswers(run, state));
    return;
  }
  e.innerHTML = `<p class="sched-note">Saved to your schedule.</p>${T.entries.length === state.answers.filter((a, i) => isAnswered(run.questions[i], a)).length ? scheduleSummaryHTML(T.entries) : ''}`;
}

// ---------- results ----------
// view: what was picked in the list before it is drawn again: { group, which, search } (after an accepted answer)
async function drawResults({ fresh = false, view = null } = {}) {
  const { el, run, state, decks } = T;
  const qs = run.questions, score = scoreRun(qs, state.answers, state.marks);
  rememberTest(run, state, score);
  const tags = byTag(qs, score.per), subdecks = byDeck(qs, score.per);
  const deckName = deckLabel(run.deckId);
  const times = state.spent.filter((ms, i) => score.per[i].answered && ms > 0);
  const avgTime = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  const flagged = state.flags.filter(Boolean).length;
  const missed = missedIds(qs, score.per);
  if (savedRunId() === run.id) keepMissed(run, state, missed);
  const repeats = reviewIndices(qs, score.per, state.flags, null, 'repeat');
  const focus = tags.find(g => g.key !== UNTAGGED && g.total - g.correct >= 2);
  const limitMs = run.cfg.limit * 60000;
  const timeLine = state.auto ? "Time's up: submitted" : limitMs ? `${clock(state.elapsed)} of ${clock(limitMs)} used.` : '';
  const trend = state.prev == null ? '' : score.pct === state.prev ? `Same as last (${state.prev}%)` : `${score.pct > state.prev ? '+' : '\u2212'}${Math.abs(score.pct - state.prev)} since last (${state.prev}%)`;
  const root = deckPath(decks, run.deckId);
  const rel = id => { const p = deckPath(decks, id); return id === run.deckId ? (decks.find(d => d.id === id)?.name || 'Deleted deck') : !p ? 'Deleted deck' : root && p.startsWith(root + ' › ') ? p.slice(root.length + 3) : p; };
  // Keep score labels unambiguous when two folders end in the same topic.
  const shortTags = new Map();
  for (const { key } of tags) shortTags.set(tagLabel(key), (shortTags.get(tagLabel(key)) || 0) + 1);
  const topicName = key => shortTags.get(tagLabel(key)) > 1 ? key.replaceAll('::', ' › ') : tagLabel(key);
  const bars = (list, label, type = 'tag') => `<ul class="t-bars">${list.map(g => `<li><button type="button" class="t-bar-row" data-group="${type}" data-key="${esc(g.key)}" aria-controls="tReview" aria-pressed="false"><span class="t-bar-l">${esc(label(g.key))}</span>
      <span class="t-bar-t" aria-hidden="true"><i class="${g.pct >= 80 ? 'hi' : g.pct >= 50 ? 'mid' : 'lo'}" style="width:${g.pct}%"></i></span>
      <span class="t-bar-v mono">${g.pct}% <small>${g.correct}/${g.total}</small></span>${icon('chevron')}</button></li>`).join('')}</ul>`;
  // Keep the first answers within reach even for decks with one tag per card.
  const SHOWN_TAGS = 4;
  const breakdown = (list, label, type, title) => `<section class="t-sec"><h2>${title}</h2>
    ${bars(list.slice(0, SHOWN_TAGS), label, type)}
    ${list.length > SHOWN_TAGS ? `<details class="t-more" data-rest="${type}"><summary>Show all ${list.length} ${type === 'tag' ? 'tags' : 'subdecks'}</summary></details>` : ''}
  </section>`;
  el.innerHTML = `
    <div class="screen-head"><div><h1 id="tResTitle" tabindex="-1">Your result · ${esc(deckName)}</h1></div></div>
    <div class="t-summary">
    <div class="res-head t-score">
      ${ring(score.pct / 100, 112, 10, `<b>${score.pct}%</b>`, 't-ring')}
      <div style="min-width:0">
        <p class="res-score mono"><span class="res-n">${score.correct}</span><small> of ${score.total} ${score.per.some(p => p.partial) ? 'points' : 'right'}</small></p>
        ${timeLine ? `<p class="res-line">${esc(timeLine)}</p>` : ''}
        ${trend ? `<p class="res-line muted">${esc(trend)}</p>` : ''}
      </div>
    </div>
    <div class="stats4">
      <div><div class="v">${clock(state.elapsed)}</div><div class="l">Time taken</div></div>
      <div><div class="v">${avgTime ? clock(avgTime) : '–'}</div><div class="l">Per answer</div></div>
      <div><div class="v">${score.unanswered}</div><div class="l">Not answered</div></div>
      <div><div class="v">${flagged}</div><div class="l">Flagged</div></div>
    </div>
    </div>
    <div class="t-result-actions">
    <div class="res-actions">
      ${missed.length ? `<button class="btn primary" id="tDrill" type="button">Drill missed (${missed.length})</button>` : ''}
      ${missed.length ? '' : '<button class="btn primary" id="tRetake" type="button">Retake these questions</button>'}
      <button class="btn ghost" id="tDone2" type="button">Done</button>
    </div>
    <button class="fold-toggle res-more-toggle" type="button" id="tMoreBtn" aria-expanded="false" aria-controls="tMore"><span>More</span>${icon('chevron')}</button>
    </div>
    <div id="tMore" class="more-opts res-more" hidden>
      ${score.wrong && score.wrong < score.total ? `<button class="btn ghost" id="tRepeatMissed" type="button">Retest missed (${score.wrong})</button>` : ''}
      ${missed.length ? '<button class="btn ghost" id="tRetake" type="button">Retake these questions</button>' : ''}
      <button class="btn ghost" id="tNewSet" type="button">New set of questions</button>
      <button class="btn ghost" id="tSetup" type="button">Change setup</button>
    </div>
    <div id="tSched" aria-live="polite">${run.cfg.counts ? '<p class="sched-note">Saving your answers to the schedule…</p>' : ''}</div>
    <div class="t-breakdown">
      ${focus ? `<button type="button" class="btn ghost t-focus" id="tFocusTopic">Retest missed in ${esc(topicName(focus.key))}</button>` : ''}
      ${tags.length ? breakdown(tags, topicName, 'tag', 'Score by tag') : ''}
      ${subdecks.length > 1 ? breakdown(subdecks, rel, 'deck', 'Score by subdeck') : ''}
    </div>
    <section class="t-sec t-answers">
      <div class="t-sec-h"><h2 id="tReviewTitle" tabindex="-1">Your answers</h2>
        <div class="chips" role="group" aria-label="Show">
          <button type="button" class="tchip" id="tAll" aria-pressed="true">All <small>${score.total}</small></button>
          <button type="button" class="tchip" id="tWrong" aria-pressed="false">Missed <small>${score.wrong}</small></button>
          ${repeats.length ? `<button type="button" class="tchip" id="tRepeat" aria-pressed="false">Missed again <small>${repeats.length}</small></button>` : ''}
          ${score.unanswered ? `<button type="button" class="tchip" id="tBlank" aria-pressed="false">Blank <small>${score.unanswered}</small></button>` : ''}
          ${flagged ? `<button type="button" class="tchip" id="tFlagged" aria-pressed="false">Flagged <small>${flagged}</small></button>` : ''}
        </div></div>
      ${qs.length >= 10 ? `<label class="deck-search t-search">${icon('search')}<input type="search" id="tFindAnswer" placeholder="Search this test" aria-label="Search questions and answers" autocomplete="off"></label>` : ''}
      <div class="t-scope" id="tScope" hidden>
        <button class="tchip" type="button" id="tGroupClear" hidden><span></span>${icon('x')}</button>
        <button class="btn ghost small" type="button" id="tRetrySet">Retest selection</button>
      </div>
      <p class="sr-only" id="tShowing" role="status"></p>
      <ol class="t-review" id="tReview">${qs.map((x, k) => reviewRow(x, k, score.per[k], state.flags[k])).join('')}</ol>
      <p class="muted" id="tNone" hidden>Nothing to show here.</p>
    </section>`;
  // Large imports can have hundreds of unique tags. Build the rest only on demand.
  for (const details of el.querySelectorAll('[data-rest]')) {
    details.addEventListener('toggle', () => {
      if (!details.open || details.querySelector('ul')) return;
      const isTag = details.dataset.rest === 'tag';
      details.insertAdjacentHTML('beforeend', bars((isTag ? tags : subdecks).slice(SHOWN_TAGS), isTag ? topicName : rel, details.dataset.rest));
    });
  }
  let group = null, visible = [], current = 'all', searchText;
  const find = $('tFindAnswer');
  const filters = [['tAll', 'all'], ['tWrong', 'wrong'], ['tRepeat', 'repeat'], ['tBlank', 'blank'], ['tFlagged', 'flagged']];
  const filter = which => {
    current = which;
    const search = foldText(find?.value || '');
    if (search && !searchText) searchText = qs.map((q, i) =>
      foldText([q.prompt, q.answer, q.shown, score.per[i].given].filter(Boolean).join(' ')));
    for (const [id, name] of filters) {
      const btn = $(id);
      if (!btn) continue;
      const indices = reviewIndices(qs, score.per, state.flags, group, name)
        .filter(i => !search || searchText[i].includes(search));
      btn.setAttribute('aria-pressed', String(name === which));
      btn.querySelector('small').textContent = indices.length;
      if (name === which) visible = indices;
    }
    const show = new Set(visible);
    Array.from($('tReview').children).forEach((row, i) => { row.hidden = !show.has(i); });
    $('tShowing').textContent = plural(visible.length, 'question') + ' shown';
    $('tNone').hidden = visible.length > 0;
    $('tScope').hidden = !group && !search && which === 'all';
    $('tRetrySet').hidden = !visible.length;
    $('tRetrySet').textContent = 'Retest selection (' + visible.length + ')';
    $('tGroupClear').hidden = !group;
    if (group) {
      const name = group.type === 'tag' ? group.key.replaceAll('::', ' › ') : rel(group.key);
      $('tGroupClear').querySelector('span').textContent = name;
      $('tGroupClear').setAttribute('aria-label', 'Clear filter ' + name);
    }
  };
  for (const [id, which] of filters) $(id)?.addEventListener('click', () => filter(which));
  find?.addEventListener('input', () => filter(current));
  const breakdownEl = el.querySelector('.t-breakdown');
  if (view) {
    group = view.group;
    if (find) find.value = view.search;
    if (group) [...breakdownEl.querySelectorAll('[data-group]')].find(b => b.dataset.group === group.type && b.dataset.key === group.key)?.setAttribute('aria-pressed', 'true');
    filter(filters.some(([id, name]) => name === view.which && $(id)) ? view.which : 'all');
  }
  const selectGroup = btn => {
    group = btn ? { type: btn.dataset.group, key: btn.dataset.key } : null;
    if (find) find.value = '';
    breakdownEl.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    btn?.setAttribute('aria-pressed', 'true');
    filter('all');
    $('tReviewTitle').focus({ preventScroll: true });
    $('tReviewTitle').scrollIntoView({ block: 'start' });
  };
  breakdownEl.addEventListener('click', e => {
    const bar = e.target.closest('.t-bar-row[data-group]');
    if (bar) selectGroup(bar.getAttribute('aria-pressed') === 'true' ? null : bar);
  });
  $('tGroupClear').addEventListener('click', () => selectGroup(null));
  const currentResult = () => {
    if (savedRunId() === run.id) return true;
    toast('This test changed in another tab. Open Play to continue.');
    return false;
  };
  const retrySet = (indices, shuffle = true) => {
    if (!indices.length || !currentResult()) return;
    const retry = retakeRun({ ...run, questions: retryQuestions(qs, indices, Math.random, score.per, shuffle) });
    saveRun(retry, newState(retry));
    renderTest(el, retry.deckId);
  };
  $('tReview').addEventListener('click', async e => {
    const btn = e.target.closest('[data-accept]');
    if (!btn || !currentResult()) return;
    btn.disabled = true;
    if (await acceptAnswer(+btn.dataset.accept) && T?.run === run) {
      const y = scrollY, k = +btn.dataset.accept;
      await drawResults({ view: { group, which: current, search: find?.value || '' } });        // the list as it was
      scrollTo(0, y);
      // The keyboard goes on from this question, or from the next one that still shows.
      const rows = [...$('tReview').children], row = rows.slice(k).find(r => !r.hidden) || rows.slice(0, k).reverse().find(r => !r.hidden);
      row?.setAttribute('tabindex', '-1');
      (row || $('tReviewTitle')).focus({ preventScroll: true });
    } else btn.disabled = false;
  });
  $('tFocusTopic')?.addEventListener('click', () => retrySet(reviewIndices(qs, score.per, state.flags, { type: 'tag', key: focus.key }, 'wrong')));
  $('tRetrySet').addEventListener('click', () => retrySet(visible));
  $('tDrill')?.addEventListener('click', () => launchStudy({ deckIds: [run.deckId], kind: 'ids', cardIds: missed, label: 'Drill missed' }));
  $('tRepeatMissed')?.addEventListener('click', () => retrySet(reviewIndices(qs, score.per, state.flags, null, 'wrong')));
  $('tRetake').addEventListener('click', () => retrySet(qs.map((_, i) => i), false));
  $('tNewSet').addEventListener('click', async e => {
    const button = e.currentTarget;
    button.disabled = true;
    const { beginTest } = await import('./mock-exam-sheet.js');
    if (currentResult() && await beginTest(run.deckId, run.cfg, { stay: true, expected: run.id, active: () => button.isConnected && T?.run === run })) renderTest(el, run.deckId);
    else button.disabled = false;
  });
  // (Start builds the test and draws it here: the address does not change, so there is no route change to do it.)
  $('tSetup').addEventListener('click', async () => (await import('./mock-exam-sheet.js')).openTestSheet(run.deckId, { onStart: id => renderTest(el, id) }));
  $('tMoreBtn').addEventListener('click', e => {
    e.stopPropagation();                  // (the Add card sheet's "More options" handler listens on the document for ids ending in MoreBtn)
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', String(open));
    $('tMore').hidden = !open;
  });
  $('tDone2').addEventListener('click', () => { const id = run.deckId; stopTest(); if (savedRunId() === run.id) clearSaved(); navReplace(`#/deck/${encodeURIComponent(id)}`); });
  if (fresh) {
    $('tResTitle').focus({ preventScroll: true });
    scrollTo(0, 0);
    drawSidebar();
    refreshBadge();
  }
  ensureHistory(run, state, score);
  if (run.cfg.counts) { if (pendingAnswers(run, state).length) await saveAnswers(run, state); else $('tSched').innerHTML = '<p class="sched-note">Saved to your schedule.</p>'; }
}

// "Accept my answer from now on", as in Review and Play: only for an answer typed to the card's back. It is offered for an answer you
// marked Correct (so the next test does not ask again), and for one the app called wrong; that one not while the test's answers count as
// reviews: it is already saved to the schedule as wrong.
const canAcceptHere = (x, res) => {
  const card = T.cards.get(x.cardId);
  return x.kind === 'typing' && res.answered && (res.marked ? res.ok : !res.ok && !T.run.cfg.counts) && !!card && x.answer === plainText(card.back) && canAccept(card, res.given);
};
// The card keeps the answer, and it counts as right in this test: its score, and the result in the list of recent tests.
async function acceptAnswer(i) {
  const { run, state } = T, x = run.questions[i], given = String(state.answers[i]).trim();
  const fresh = await db.get('cards', x.cardId);
  if (!fresh || plainText(fresh.back) !== x.answer) { toast('That card changed; nothing to fix.'); return false; }
  const saved = addAccepted(fresh, given);
  if (saved !== fresh) await db.saveCards([saved]);
  if (T?.run !== run) return false;
  T.cards.set(saved.id, saved);
  for (const q of run.questions) if (q.cardId === x.cardId && q.kind === 'typing' && q.answer === x.answer) q.accept = [...(q.accept || []), given];
  state.hist = false;                       // the saved result is written again with the new score
  if (savedRunId() === run.id) saveRun(run, state);
  toast('Accepted for this card');
  return true;
}

// Show the source prompt only if the card still matches the answer seen in
// the test. A deck can be edited or deleted between taking and reviewing it.
function comparison(x, k, res) {
  if (!res.answered || res.ok) return '';
  let q;
  if (res.other !== undefined) {
    q = T.run.questions[res.other];
  } else if (x.kind === 'mc' && x.optIds) {
    const other = T.cards.get(x.optIds[T.state.answers[k]]);
    if (!other) return '';
    q = questionFor({ ...other, front: plainText(other.front), back: plainText(other.back) }, x.qtype);
    if (q?.answer !== res.given) return '';
  }
  if (!q?.prompt || q.occ || q.image || q.sounds?.length || q.prompt === x.prompt) return '';
  return `<details class="t-compare"><summary>Compare cards</summary>
    <div class="t-line"><span>Other question</span><span>${mathHTML(q.prompt)}</span></div>
    <div class="t-line"><span>Its answer</span><span>${mathHTML(q.answer)}</span></div></details>`;
}

function reviewRow(x, k, res, flag) {
  const card = T.cards.get(x.cardId);
  const status = res.partial ? 'Partial · ½' : res.typo ? 'Correct with a typo' : res.ok ? 'Correct' : res.answered ? 'Wrong' : 'Not answered';
  const typo = res.typo ? diffAgainstBack(res.given, res.target) : null;
  return `<li class="t-item ${res.ok ? 'ok' : 'no'}" data-blank="${res.answered ? 0 : 1}" data-ok="${res.ok ? 1 : 0}" data-flag="${flag ? 1 : 0}">
    <div class="t-item-h"><span class="t-n mono">${k + 1}</span>
      <span class="t-badge ${res.ok ? 'ok' : 'no'}">${icon(res.ok ? 'check' : 'x')}<span>${status}</span></span>
      ${flag ? `<span class="t-flagmark">${icon('flag')}<span>Flagged</span></span>` : ''}
      <span class="t-kindtag">${KIND_LABEL[x.kind]}</span></div>
    <div class="m">${x.occ ? '' : imgHTML(x.image)}${mathHTML(x.prompt)}${soundsHTML(x.sounds)}</div>
    ${x.occ && card ? `<div class="occ-mini">${occlusionHTML(card, 'back', { zoom: false })}</div>` : ''}
    ${x.kind === 'tf' ? `<div class="t-line"><span>Statement</span> <span>${mathHTML(x.shown)}</span></div>` : ''}
    ${hasMarks(typo) ? diffHTML(typo, { small: true }) : res.answered ? `<div class="t-line ${res.ok ? 'ok' : 'no'}"><span>Your answer</span> <span>${x.kind !== 'mc' ? esc(res.given) : mathHTML(res.given, { inline: true })}</span></div>` : ''}
    ${res.ok && (!res.typo || hasMarks(typo)) ? '' : `<div class="t-line r"><span>Correct answer</span> <span>${mathHTML(correctText(x))}</span></div>`}
    ${canAcceptHere(x, res) ? `<button type="button" class="btn ghost small t-accept" data-accept="${k}">Accept my answer from now on</button>` : ''}
    ${comparison(x, k, res)}
    ${x.kind === 'tf' && x.answer !== x.shown ? `<div class="t-line"><span>Card answer</span> <span>${mathHTML(x.answer)}</span></div>` : ''}
  </li>`;
}
