// The first-run start: what a brand-new install opens on instead of a filled-in sample deck.
//
//   1. Pitch          a landing page: a mini card, three points and one button (two columns on a computer)
//   2. Add cards      try sample cards, create a deck, paste notes, or import a file or Anki deck (Import lets the person pick or create a deck)
//   3. Guided review  about 3 cards (a real review: the answers are saved)
//
// Every step can be skipped, and once it has been finished or skipped it never shows again (the `onboarded`
// setting, on this device only: see checkFirstRun() in app.js). Existing installs never see it.
// It lives at #/welcome (the guided review at #/welcome/review/<deck id>). Once it is done, #/welcome goes to Today,
// but #/welcome/again re-opens the pitch (Today's "How it works" link).
//
// app.js passes in two things so this file doesn't need app.js's private state:
//   seedSample()  adds the sample deck          finish()  remembers that the first-run start is done
// (the empty Today screen adds the sample deck itself, with addSampleDeck() from sample.js)

import { createFirstDeck } from './empty-state.js';
import * as db from './db.js';
import { deckPath, subtreeIds, effectiveDeck } from './deck-tree.js';
import { deckSchedulerOptions } from './sched-settings.js';
import { examOptions } from './exam.js';
import { isHidden } from './browse-logic.js';
import { formatInterval, formatIntervalLong } from './queue.js';
import { formatHTML, plainText, shortDeckPath, answerSize } from './format.js';
import { imgHTML } from './media.js';
import { hasMasks, occlusionHTML, occLabel } from './occlusion.js';
import { $, esc, plural, toast, icon, setFocusMode, onControl } from './ui.js';
import { singleKeysOn } from './shortcuts.js';
import { go as navGo, replace as navReplace } from './nav.js';

const GUIDE_CARDS = 3;
// Handed to the Import screen: after it saves cards into this deck, it offers the guided review (see import-screen.js).
export const FIRST_REVIEW_KEY = 'study-sprint-first-review';

// The step the person is on. Kept while the page is open.
let flow = { step: 'pitch' };

// The logo from the page header.
const MARK = '<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="3" width="22" height="24" rx="4" fill="var(--accent-line)"/><rect x="3" y="6" width="22" height="24" rx="4" fill="var(--accent)"/><path d="M15.5 10l-6 9h4.5l-1 6 6-9h-4.5z" fill="var(--on-accent)"/></svg>';

export async function renderWelcome(el, arg, api) {
  // #/welcome/review/<deck id>: the guided review.
  const m = /^review\/(.+)$/.exec(arg || '');
  if (m) return renderGuide(el, m[1], api);
  flow = arg === 'again' ? { step: 'pitch' } : flow;
  draw(el, api);
}

// Leave the first-run start for good and go to the Today screen.
async function leave(api, hash = '#/today') {
  await api.finish();
  navReplace(hash);      // replace, so Back doesn't return to the start
}

// The little "Step 2 of 2" bar at the top of each step.
const stepBar = n => `<div class="wl-bar" role="img" aria-label="Step ${n} of 2">${[1, 2].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;

function draw(el, api) {
  setFocusMode(false);
  const { step } = flow;
  if (step === 'pitch') drawPitch(el, api);
  else drawAdd(el, api);
  el.querySelector('h1')?.focus({ preventScroll: true });
  scrollTo(0, 0);
}

// ----- 1. the pitch -----
// The mini card shows what a rating does: the gaps are what the scheduler gives a brand-new card with the default
// settings (learning steps 1m and 10m). It is a picture of the product, so it is the same for everyone.
const DEMO = [['r1', 'Again', '1m'], ['r2', 'Hard', '6m'], ['r3', 'Good', '10m'], ['r4', 'Easy', '8d']];
const demoHTML = () => `
  <div class="lp-card lp-back" aria-hidden="true"></div>
  <div class="lp-card"><span class="lp-deck">Sample deck</span><b class="lp-q">Working memory</b><i class="lp-line"></i><span class="lp-a">Holds about 4 chunks at once</span></div>
  <div class="lp-rates" aria-hidden="true">${DEMO.map(([c, l, t]) => `<span class="${c}"><b>${l}</b>${t}</span>`).join('')}</div>`;

function drawPitch(el, api) {
  el.innerHTML = `
    <div class="welcome lp">
      <div class="wl-top"><span class="brand">${MARK} Study Sprint</span><button class="link" type="button" id="wlSkip">Skip</button></div>
      <div class="lp-grid">
        <div class="lp-copy">
          <h1 tabindex="-1">Study less. Remember more.</h1>
          <div class="lp-demo lp-phone-only">${demoHTML()}</div>
          <ul class="lp-points">
            <li>${icon('clock')}<span><b>A few minutes a day.</b> The app picks what to review.</span></li>
            <li>${icon('paste')}<span><b>Any subject.</b> Paste notes, or import Anki, Excel or PDF.</span></li>
            <li>${icon('bolt')}<span><b>Practice tests and timed games.</b></span></li>
          </ul>
          <div class="lp-cta"><button class="btn primary wide cta" type="button" id="wlNext">Get started</button>
            <button class="btn ghost" type="button" id="wlTry">Try sample cards</button></div>
          <p class="lp-free">Free · no account · works offline</p>
          <p class="wl-foot lp-signin">Already use Study Sprint? <a href="#/settings/sync" id="wlSignIn">Sign in or restore a backup</a></p>
        </div>
        <div class="lp-stage lp-desk-only" aria-hidden="true"><div class="lp-phone"><div class="lp-screen">
          <div class="lp-ph-head"><span class="lp-pill"><i>New</i> 4 <i>Learn</i> 1 <i>Due</i> 7</span><span class="lp-dots">${icon('more')}</span></div>
          <div class="lp-ph-prog"><i></i></div>
          ${demoHTML()}</div></div></div>
      </div>
    </div>`;
  wireSample($('wlTry'), api);
  $('wlNext').addEventListener('click', () => { flow.step = 'add'; draw(el, api); });
  $('wlSkip').addEventListener('click', () => leave(api));
  $('wlSignIn').addEventListener('click', () => api.finish());       // the link goes to Settings
}

// The choice only shapes this setup. Only explicit deck settings are saved.
const DEFAULT_EXAMPLE = { name: 'General knowledge', front: 'Which planet is called the Red Planet?', back: 'Mars', tags: 'space' };
const GOALS = {
  language: { label: 'Languages', action: 'Create a language deck', name: 'Japanese', front: 'ありがとう', back: 'Thank you', tags: 'greetings' },
  school: { label: 'School', action: 'Create a class deck', name: 'Cell Biology', front: 'What do ribosomes make?', back: 'Proteins', tags: 'week1' },
  personal: { label: 'Self-study', action: 'Create a personal deck', name: 'Photography', front: 'What does shutter speed control?', back: 'How long the sensor is exposed to light', tags: 'basics' }
};

// ----- 2. add cards -----
function drawAdd(el, api) {
  el.innerHTML = `
    <div class="welcome">
      <div class="wl-top"><button class="back" type="button" id="wlBack">‹ Back</button><button class="link" type="button" id="wlSkip">Skip</button></div>
      ${stepBar(2)}
      <h1 tabindex="-1">Add cards</h1>
      <div class="wl-goals">
        <div id="goalLabel">Study goal (optional)</div>
        <div class="chips" role="group" aria-labelledby="goalLabel">
          ${Object.entries(GOALS).map(([id, goal]) => `<button class="tchip" type="button" data-goal="${id}" aria-pressed="${flow.goal === id}">${goal.label}</button>`).join('')}
        </div>
      </div>
      <div class="wl-opts">
        <button class="wl-opt fr-first" type="button" id="wlSample">
          <span class="wl-opt-t">Try it with sample cards</span>${icon('chevron')}</button>
        <button class="wl-opt" type="button" id="wlCreate">
          <span class="wl-opt-t"></span>${icon('chevron')}</button>
        <button class="wl-opt" type="button" id="wlPaste">
          <span class="wl-opt-t">Paste your notes</span>${icon('chevron')}</button>
        <button class="wl-opt" type="button" id="wlFile">
          <span class="wl-opt-t">Import a file or Anki deck</span>${icon('chevron')}</button>
      </div>
      <p class="wl-foot"><button class="link" type="button" id="wlLater">I'll add cards later</button></p>
    </div>`;
  const create = $('wlCreate');
  let opening = false;
  const goals = el.querySelectorAll('[data-goal]');
  const choose = id => {
    flow.goal = id;
    const goal = GOALS[id];
    goals.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.goal === id)));
    create.classList.toggle('fr-first', !!goal);
    create.querySelector('span').textContent = goal?.action || 'Create a deck';
    $('wlSample').classList.toggle('fr-first', !goal);
  };
  choose(flow.goal);
  goals.forEach(b => b.addEventListener('click', () => choose(flow.goal === b.dataset.goal ? null : b.dataset.goal)));
  create.addEventListener('click', async () => {
    const id = flow.goal, example = GOALS[id] || DEFAULT_EXAMPLE;
    if (opening) return;
    opening = true;
    try {
      const { openDeckEditor } = await import('./decks.js');
      if (!create.isConnected || id !== flow.goal) return;
      await openDeckEditor(null, saved => {
        if (create.isConnected) firstDeck(el, api, saved, example);
      }, { welcomeGoal: id || 'general', nameExample: example.name });
    } catch { toast('Could not open the deck editor. Try again.'); }
    finally { opening = false; }
  });
  $('wlBack').addEventListener('click', () => { flow.step = 'pitch'; draw(el, api); });
  $('wlSkip').addEventListener('click', () => leave(api, '#/today'));
  $('wlLater').addEventListener('click', () => leave(api, '#/today'));
  // Paste and file go to Import with no deck chosen: Import lets the person pick a deck or make a new one.
  const toImport = tab => leave(api, `#/import//${tab}`);
  $('wlPaste').addEventListener('click', () => toImport('paste'));
  $('wlFile').addEventListener('click', () => toImport('file'));
  wireSample($('wlSample'), api);
}

function wireSample(sample, api) {
  sample.addEventListener('click', async () => {
    sample.disabled = true;
    try {
      await api.seedSample();
      await api.finish();
      if (sample.isConnected) navGo('#/welcome/review/sample');
    } catch { toast('Could not open the sample cards. Try again.'); }
    finally { sample.disabled = false; }
  });
}

// A real deck, so its first review uses the same answer mode and scheduling
// as every subsequent review. Keep paste and file import available here too.
function firstDeck(el, api, deck, example) {
  const id = encodeURIComponent(deck.id);
  el.innerHTML = `<div class="welcome">
    <div class="wl-top"><span class="brand">${MARK} Study Sprint</span><button class="link" type="button" id="wlToday">Today</button></div>
    <h1 tabindex="-1" class="wl-deck-title">${esc(deck.name)}</h1>
    <div class="wl-opts">
      <button class="btn primary wide" id="wlReview" type="button" hidden>Start studying</button>
      <button class="wl-opt fr-first" id="wlCard" type="button"><span class="wl-opt-t">Add your first card</span>${icon('plus')}</button>
      <a class="wl-opt" href="#/import/${id}/paste"><span class="wl-opt-t">Paste your notes</span>${icon('paste')}</a>
      <a class="wl-opt" href="#/import/${id}/file"><span class="wl-opt-t">Import a file or Anki deck</span>${icon('chevron')}</a>
    </div>
    <p class="wl-foot"><a href="#/deck/${id}">See the deck</a></p></div>`;
  scrollTo(0, 0);
  el.querySelector('h1').focus({ preventScroll: true });
  const add = $('wlCard'), review = $('wlReview');
  let opening = false;
  $('wlToday').addEventListener('click', () => leave(api));
  review.addEventListener('click', () => leave(api, `#/review/${id}`));
  add.addEventListener('click', async () => {
    if (opening) return;
    opening = true;
    try {
      const [{ openAddCard }, decks] = await Promise.all([import('./browse.js'), db.getDecks()]);
      if (!add.isConnected) return;
      if (!decks.some(d => d.id === deck.id)) return leave(api);
      openAddCard({ decks, deckId: deck.id, example, refresh: () => {
        review.hidden = false;
        add.classList.remove('fr-first');
        add.querySelector('span').textContent = 'Add another card';
      } });
    } catch { toast('Could not open the card editor. Try again.'); }
    finally { opening = false; }
  });
}

// ----- 3. the guided review -----
// A real first review of a few cards: each rating is saved (so the cards are scheduled), with hints on what to do.
let G = null;
// The face that is turned away is hidden from screen readers and can't be focused (like Review).
const HIDDEN = 'aria-hidden="true" inert';

async function renderGuide(el, deckId, api) {
  const [settings, decks, allCards, states] = await Promise.all([db.getSettings(), db.getDecks(), db.getAll('cards'), db.getAll('cardStates')]);
  if (!el.isConnected) return;
  try { sessionStorage.removeItem(FIRST_REVIEW_KEY); } catch { /* fine */ }
  const inside = subtreeIds(decks, deckId);
  const studied = new Set(states.filter(s => s.state !== 0).map(s => s.cardId));
  const cards = allCards.filter(c => inside.has(c.deckId) && !isHidden(c) && !studied.has(c.id)).sort((a, b) => a.created - b.created).slice(0, GUIDE_CARDS);
  // On a device that already has a sync account, the sample cards come from the account: answering them here
  // would stamp them with "now" and could overwrite that progress when syncing.
  if (deckId === 'sample' && (settings.syncAuth || settings.syncState)) { navReplace('#/today'); return; }
  if (!cards.length) { navGo('#/today'); return; }
  G = { el, api, settings, decks, cards, i: 0, flipped: false, shownAt: Date.now(), done: 0, saved: 0, seen: [], srs: null, deckId, priorStates: new Map(states.map(s => [s.cardId, s])) };
  // The scheduler library comes from the internet the first time; if that fails the walk-through still works, it just can't save.
  try { G.srs = await import('./srs.js'); } catch (err) { console.error(err); }
  if (!el.isConnected) return;
  drawGuide();
}

// The scheduling options for a card, like Review uses (the deck's own settings and exam limits).
function optsFor(card, now = Date.now()) {
  const deck = effectiveDeck(G.decks, card.deckId);
  return examOptions(deckSchedulerOptions(G.settings, deck), deck, now);
}

function drawGuide() {
  const { el, cards, i, flipped } = G;
  if (i >= cards.length) return drawGuideDone();
  const card = cards[i];
  const size = plainText(card.front).length > 120 ? ' xlong' : plainText(card.front).length > 50 ? ' long' : '';
  // A picture with hidden boxes (image occlusion) is drawn by occlusion.js; its back uncovers the box and shows the label.
  const occ = hasMasks(card);
  const label = occ ? occLabel(card.occlusion.masks, card.occlusion.n) : '';
  const front = occ ? occlusionHTML(card, 'front', { shortcut: false }) : `${imgHTML(card.frontImage)}${formatHTML(card.front)}`;
  if (occ) import('./occlusion-view.js').catch(err => console.error(err));
  const ivl = G.srs ? G.srs.previewIntervals(null, optsFor(card)) : null;
  const fullPath = deckPath(G.decks, card.deckId);
  const deckLabel = `<span class="flash-deck" title="${esc(fullPath)}">${esc(shortDeckPath(fullPath))}</span>`;
  const backSize = answerSize(plainText(card.back));
  // The page frame (count and Skip) is drawn once; only the card below it changes between cards.
  if (!el.querySelector('#gStage')) {
    el.innerHTML = `
    <div class="welcome guide">
      <div class="wl-top"><span class="wl-count mono" id="gCount" role="status"></span><button class="link" type="button" id="gSkip">Skip the walk-through</button></div>
      <div id="gStage"></div>
    </div>`;
    $('gSkip').addEventListener('click', () => { const api = G.api; G = null; setFocusMode(false); leave(api); });
  }
  const t = `Card ${i + 1} of ${cards.length}`;
  if ($('gCount').textContent !== t) $('gCount').textContent = t;
  $('gStage').innerHTML = `
      <article class="flash rv-card${flipped ? ' flipped' : ''}" id="flash" ${flipped ? 'tabindex="-1"' : 'tabindex="0" aria-labelledby="gQ" aria-describedby="gHint"'}>
        <div class="rv-turn">
          <div class="rv-face rv-front" ${flipped ? HIDDEN : ''}>${deckLabel}
            <div class="flash-front${size}" id="gQ">${front}</div>
            <span class="sr-only" id="gHint">Press Space or Enter to show the answer</span></div>
          <div class="rv-face rv-back" tabindex="-1" role="region" aria-label="Answer" ${flipped ? '' : HIDDEN}>${deckLabel}
            ${occ ? '' : `<div class="flash-recap${backSize ? ' small' : ''}">${front}</div>`}
            <div class="flash-ans"><div class="flash-back${backSize}${occ ? ' occ-back' : ''}">${occ
              ? `${occlusionHTML(card, 'back', { shortcut: false })}<p class="occ-label${label ? '' : ' none'}">${label ? esc(label) : 'Hidden area'}</p>`
              : `${imgHTML(card.backImage)}${formatHTML(card.back)}`}</div></div></div>
        </div>
      </article>
      <div class="ratebar" id="ratebar">${flipped ? `
        <div class="note" role="alert" id="gSaveError" hidden></div>
        <div class="rates">${[[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']].map(([r, label]) => `
          <button type="button" class="rate r${r}" data-rate="${r}" aria-keyshortcuts="${r}"${ivl ? ` aria-label="${label}, next review in ${formatIntervalLong(ivl[r])}"` : ''}><b>${label}</b>${ivl ? `<span class="mono">${formatInterval(ivl[r])}</span>` : ''}</button>`).join('')}</div>`
        : '<button class="btn primary wide" type="button" id="showBtn">Show answer</button>'}</div>`;
  setFocusMode(true);
  $('showBtn')?.addEventListener('click', flipGuide);
  $('flash').addEventListener('click', e => {
    const zoom = e.target.closest('.occ-zoom');
    if (zoom) { import('./occlusion-view.js').then(v => v.zoomFrom(zoom)); return; }
    if (!G.flipped) flipGuide();
  });
  el.querySelectorAll('[data-rate]').forEach(b => b.addEventListener('click', () => rateGuide(+b.dataset.rate)));
  // Keep focus on the card (the page was just redrawn). After a flip it goes to the answer, so screen readers read it out.
  (flipped ? $('flash').querySelector('.rv-back') : $('flash')).focus({ preventScroll: true });
}

function flipGuide() {
  if (G.flipped) return;
  G.flipped = true;
  G.answerMs = Date.now() - G.shownAt;
  drawGuide();
}

// Keys, like Review: Space or Enter flips, 1–4 rate.
document.addEventListener('keydown', e => {
  if (!G?.el.isConnected || !document.getElementById('flash') || document.getElementById('sheet')?.open) return;
  if (document.querySelector('dialog.occ-view[open], dialog.occ-ed[open]')) return;      // the picture viewer has its own keys
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea, select')) return;
  if (!G.flipped) {
    if (!onControl(e, 'flash') && (singleKeysOn() || e.target.closest?.('#flash')) && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flipGuide(); }
  } else if (singleKeysOn() && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); rateGuide(+e.key); }
});

async function rateGuide(rating) {
  if (!G || G.busy) return;
  const guide = G;
  G.busy = true;
  const card = G.cards[G.i], now = Date.now();
  if (G.srs) {
    try {
      // The card's real state before this answer (new for a fresh card), so a repeated answer on one card is not logged as a reset.
      const prev = G.priorStates.get(card.id) || null;
      const next = G.srs.rate(card.id, prev, rating, optsFor(card, now), now);
      await db.saveReview(next, { cardId: card.id, timestamp: now, source: 'review', mode: 'flip', correct: rating !== 1, ms: G.answerMs || now - G.shownAt, rating, state: prev ? prev.state : 0 });
      if (G !== guide || !guide.el.isConnected) return;
      G.priorStates.set(card.id, next);
      G.saved++;
      G.seen.push({ card, due: next.due });        // for the done screen: when each card comes back
    } catch (err) {
      if (G !== guide || !guide.el.isConnected) return;
      G.busy = false;
      const error = guide.el.querySelector('#gSaveError');
      if (error) {
        error.hidden = false;
        error.textContent = 'Could not save your answer. Try rating the card again.';
      }
      return;
    }
  }
  G.i++; G.flipped = false; G.shownAt = Date.now(); G.busy = false;
  drawGuide();
}

// "in 10 minutes", "in 6 days": how far away a card's next showing is.
function comesBack(due, now = Date.now()) {
  const m = Math.max(1, Math.round((due - now) / 60000));
  if (m < 60) return `in ${plural(m, 'minute')}`;
  if (m < 1440) return `in ${plural(Math.round(m / 60), 'hour')}`;
  return `in ${plural(Math.max(1, Math.round(m / 1440)), 'day')}`;
}

async function drawGuideDone() {
  const { el, saved, cards, seen } = G;
  const api = G.api, deckId = G.deckId;
  G = null;
  setFocusMode(false);
  // After the sample cards, the next step is adding the person's own cards. After cards they added themselves, there is nothing to add.
  const sample = deckId === 'sample';
  if (!el.isConnected) return;
  el.innerHTML = `
    <div class="welcome">
      <div class="wl-top"><span class="brand">${MARK} Study Sprint</span></div>
      <div class="wl-done fr-done" aria-hidden="true">${icon('check')}</div>
      <h1 tabindex="-1">${saved ? plural(saved, 'card') + ' reviewed' : 'Walk-through complete'}</h1>
      <p class="lede">${saved
        ? `Each time you remember a card, the wait grows. Here’s when ${seen.length === 1 ? 'it returns' : 'these cards return'}.`
        : `That is how a review works. Come back each day: <b>Today</b> shows what is due, and you rate each card the same way.`}</p>
      ${seen.length ? `<ul class="fr-when">${seen.map(x => `<li><b>${esc(plainText(x.card.front))}</b><span>${comesBack(x.due)}</span></li>`).join('')}</ul>` : ''}
      ${saved < cards.length ? '<p class="note">The scheduler couldn’t load. Your ratings weren’t saved. Reconnect and review these cards from Today.</p>' : ''}
      ${sample ? `<div class="fr-next"><b>Add your own cards</b>
          <button class="btn primary wide cta" id="wlNewDeck" type="button">${icon('plus')} Create a deck</button>
          <a class="btn ghost wide" id="wlAdd" href="#/import">${icon('paste')} Paste or import cards</a></div>`
        : `<ul class="wl-points">
          <li>${icon('play')}<span><b>Today</b> has one Start button for everything due.</span></li>
          <li>${icon('bolt')}<span><b>Play</b> turns your cards into timed rounds for cramming.</span></li>
        </ul>`}
      <button class="btn ${sample ? 'ghost' : 'primary'} wide cta" type="button" id="wlGo">${sample ? 'See today’s plan' : 'Go to Today'}</button>
      <p class="wl-foot"><a href="#/deck/${esc(deckId)}">See the deck</a> · <a href="#/help/scheduling">How the app picks your cards</a></p>
    </div>`;
  el.querySelector('h1').focus({ preventScroll: true });
  $('wlNewDeck')?.addEventListener('click', e => createFirstDeck(e.currentTarget, navReplace));
  $('wlGo').addEventListener('click', () => leave(api));
}
