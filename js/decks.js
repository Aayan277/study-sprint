// The Decks tab: list of decks, one deck's cards, and the create / edit / delete sheet.

import * as db from './db.js';
import { $, esc, plural, toast, openSheet, closeSheet, icon, ring, foldOpen, saveFold, showFieldError, clearFieldError, undoOpts, focusIfLost } from './ui.js';
import { loadAll, countFor, studyDeckIds, liftReviewLimit, live } from './study-data.js';
import { startStudy } from './today.js';
import { dayEnd } from './days.js';
import { isHidden, searchCards, prefoldIdle } from './browse-logic.js';
import { mountBrowser, presetBrowse } from './browse.js';
import { examInfo, countdown, badgeNear, MOCK_DAYS } from './exam.js';
import { drawSidebar } from './sidebar.js';
import { emptyStartHTML, wireEmptyStart } from './empty-state.js';
import { commitDeck, examDateError, openExamSheet } from './exam-sheet.js';
import { SPEECH_LANGS } from './speech.js';
import { leftOutNote, fetchMissingFor } from './lazy-media.js';
import { SCHED_DEFAULTS, parseSteps, parseMaxInterval, formatSteps, personalW20 } from './sched-settings.js';
import { summariesByDeck, deckCoverage, ancestors, chainMap, subtreeIds, deckPath, treeOrder, deckMove, canNest, effectiveDeck, deckChoices, deckTreeRows } from './deck-tree.js';
import { go as navGo, up } from './nav.js';
import { newPreset, reviewPreset, recommendedReviews } from './queue.js';
import { keepDeleted, forgetLater } from './trash-lazy.js';

// Colors a deck can have. Mid-tones, so they read on both light and dark themes.
export const DECK_COLORS = ['#E5484D', '#F76B15', '#E2A336', '#46A758', '#12A594', '#3E63DD', '#8E4EC6', '#D6409F'];

// FSRS card states (the same numbers the ts-fsrs library uses, added in Milestone 3).
const NEW = 0, LEARNING = 1, REVIEW = 2, RELEARNING = 3;

// Which mastery level a card is at, from its schedule. No schedule yet means it's new.
//   learning: still in short learning steps, or relearning after forgetting
//   young:    in regular review, remembered for less than 21 days
//   mature:   remembered for 21 days or more
export function cardLevel(state) {
  if (!state || state.state === NEW) return 'new';
  if (state.state === LEARNING || state.state === RELEARNING) return 'learning';
  return state.stability >= 21 ? 'mature' : 'young';
}


// Load every deck with its counts, in tree order (each deck followed by its subdecks). A deck's counts
// include its subdecks. Uses the cards loadAll() read, so nothing is read twice.
// Takes what loadAll() already read (its decks, every card and every state), so a page reads the database once.
// The counts are added up the parent chain in one pass; a deck's list of cards (item.cards, which only a deck's own page and
// its export/share read) is built the first time it is asked for.
function loadDecks(data) {
  const decks = [...data.decks], cards = data.allCards, statesById = data.statesById;
  const chains = chainMap(decks);
  const cutoff = dayEnd();   // a study day ends at 4am, like Anki
  const now = Date.now();
  const sums = summariesByDeck(decks, cards, chains, {
    levelOf: c => cardLevel(statesById.get(c.id)),
    hiddenOf: c => isHidden(c, now),         // (suspended and buried cards don't count as due: Review skips them)
    dueOf: c => statesById.get(c.id).due <= cutoff
  });
  decks.sort((a, b) => a.created - b.created);
  return treeOrder(decks).map(({ deck, depth }) => {
    let own = null;
    return { deck, depth, get cards() { return own ||= cards.filter(c => chains.get(c.deckId)?.includes(deck.id)); }, stats: sums.get(deck.id) };
  });
}

// Subdecks inside a deck's tile or page: one row each, indented by depth. Folded ones are remembered
// on this device.
const FOLD_KEY = 'study-sprint-folded';
const folded = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY)) || []); } catch { return new Set(); } };
function setFolded(id, isFolded) {
  const f = folded();
  isFolded ? f.add(id) : f.delete(id);
  try { localStorage.setItem(FOLD_KEY, JSON.stringify([...f])); } catch { /* private mode: just not remembered */ }
}
// `today` (from loadAll) makes the numbers today's: the same ones Today and "Study N" use, with the daily limits applied.
function subdeckRows(items, baseDepth, today = null, count = null) {
  return items.map(({ deck, depth, stats }) => {
    const c = count ? count(deck.id) : today ? countFor(today, [deck.id]) : { due: stats.due, fresh: stats.new };
    return `
    <button class="subdeck" type="button" data-open="${esc(deck.id)}" style="--depth:${depth - baseDepth - 1};--deck:${esc(deck.color)}">
      <span class="sd-name">${esc(deck.name)}</span>
      <span class="sd-counts"><span class="due"><b>${c.due}</b> due</span> <span><b>${c.fresh}</b> new</span></span>
    </button>`; }).join('');
}
// The items inside `id` (everything after it in tree order that's deeper).
function inside(list, id) {
  const i = list.findIndex(x => x.deck.id === id);
  const out = [];
  for (let j = i + 1; j < list.length && list[j].depth > list[i].depth; j++) out.push(list[j]);
  return out;
}
function subdeckBox(list, item, open, today, count = null) {
  const kids = inside(list, item.deck.id);
  if (!kids.length) return '';
  return `<details class="subdecks" data-fold="${esc(item.deck.id)}" ${open ? 'open' : ''}>
      <summary>${plural(kids.filter(k => k.depth === item.depth + 1).length, 'subdeck')}</summary>
      ${subdeckRows(kids, item.depth, today, count)}
    </details>`;
}

// The thin colored bar showing New / Learning / Young / Mature.
function masteryBar(s) {
  if (!s.total) return '<div class="mbar" aria-hidden="true"></div>';
  const seg = k => s[k] ? `<span class="lv-${k}" style="width:${(s[k] / s.total * 100).toFixed(2)}%"></span>` : '';
  const label = `${s.mature} mature, ${s.young} young, ${s.learning} learning, ${s.new} new`;
  return `<div class="mbar" role="img" aria-label="${label}">${seg('mature')}${seg('young')}${seg('learning')}${seg('new')}</div>`;
}

// ---------- the deck list ----------
// Two layouts, chosen by Settings → Appearance → "Compact deck list" (on by default, this device only):
//   compact  a search box and a sort (Due first / Exam / A–Z) above the tiles, subdecks folded under their course
//            (the open ones are remembered), and a small round play button instead of a full-width Study button
//   classic  the earlier layout: a summary strip, every subdeck showing, and "Study N" buttons
const SORTS = [['due', 'Due first'], ['exam', 'Exam'], ['az', 'A–Z']];
const SORT_KEY = 'study-sprint-decks-sort';
const savedSort = () => { try { const v = localStorage.getItem(SORT_KEY); return SORTS.some(x => x[0] === v) ? v : 'due'; } catch { return 'due'; } };

export async function renderLibrary(el) {
  const today = await loadAll(), list = loadDecks(today);
  const modern = document.documentElement.dataset.ui === 'modern';      // Modern draws one table-style list (the Compact deck list setting is for Original)
  const compact = today.settings.compactDecks !== false;
  const leeches = today.allCards.filter(c => (c.tags || []).includes('leech')).length;      // cards you keep forgetting, waiting for a fix
  const top = list.filter(x => x.depth === 0);            // counts already include subdecks
  const sum = k => top.reduce((n, x) => n + x.stats[k], 0);
  const todayAll = countFor(today, studyDeckIds(today));          // today's numbers, as on Today: daily limits applied
  const fold = folded();
  // Each deck's numbers are worked out once per render (the queues are not cheap), then reused by the tiles, the sort and the search.
  const countsMemo = new Map();
  const cnt = id => { let c = countsMemo.get(id); if (!c) countsMemo.set(id, c = countFor(today, [id])); return c; };
  const view = { query: '', sort: savedSort(), hits: null, pending: false };      // hits: deck id → how many cards match the search (a deck counts its subdecks' cards)
  const chains = chainMap(today.decks);
  el._stopFold?.();
  const stopFold = el._stopFold = prefoldIdle(today.allCards, () => el.isConnected);
  let searchTimer = 0;

  // One deck's tile. `q` is the search text (compact only): a course that matches only through a subdeck shows just those subdecks.
  const tile = (item, q = '', first = false) => {
    const { deck, stats } = item; const c = cnt(deck.id), go = c.total; const learned = stats.total ? (stats.young + stats.mature) / stats.total : 0;
    return `
      <article class="deck" style="--deck:${esc(deck.color)}">
        <button class="deck-open" type="button" data-open="${esc(deck.id)}">
          ${deck.course ? `<span class="deck-code">${esc(deck.course)}</span>` : ''}
          <span class="deck-name">${esc(deck.name)}</span>
          ${examInfo(deck) ? `<span class="${badgeNear(examInfo(deck))}">${esc(countdown(examInfo(deck)))}</span>` : ''}
          <span class="deck-counts">
            ${stats.total ? `<span><b>${stats.total.toLocaleString('en')}</b> ${stats.total === 1 ? 'card' : 'cards'}</span>
            <span class="due${c.due ? "" : " zero"}"><b>${c.due.toLocaleString('en')}</b> due</span>
            <span><b>${c.fresh.toLocaleString('en')}</b> new</span>
            <span class="deck-mastered"><b>${Math.round(learned * 100)}%</b> mastered</span>` : '<span>No cards yet</span>'}
            ${view.hits?.get(deck.id) ? `<span class="hit"><b>${view.hits.get(deck.id).toLocaleString('en')}</b> matching</span>` : ''}
          </span>
        </button>
        ${stats.total ? `<span class="deck-ring" role="img" aria-label="${Math.round(learned * 100)}% learned">${ring(learned, 44, 4, `<span class="mono">${Math.round(learned * 100)}<small>%</small></span>`)}</span>` : ''}
        <button class="icon-btn" type="button" data-edit="${esc(deck.id)}" aria-label="Edit ${esc(deck.name)}">${icon('more')}</button>
        <div class="deck-act">
          ${!stats.total ? `<a class="${compact ? 'deck-go add add-cards-btn' : 'btn ghost small'}" href="#/import/${esc(deck.id)}">+ Add cards</a>`
          : compact
            ? (go ? `<button class="deck-go${first ? ' lead' : ''}" type="button" data-study="${esc(deck.id)}" aria-label="Study ${esc(deck.name)}: ${plural(go, 'card')}" title="Study ${plural(go, 'card')}">${icon('play')}</button>`
                  : `<span class="deck-go done" role="img" aria-label="Done for today" title="Done for today">${icon('check')}</span>`)
            : (go ? `<button class="btn primary small" type="button" data-study="${esc(deck.id)}" aria-label="Study ${esc(deck.name)}: ${plural(go, 'card')}">${icon('play')} Study ${go}</button>`
                  : `<span class="deck-done">${icon('check')} Done for today</span>`)}
        </div>
        ${compact ? compactSubdecks(item, q) : subdeckBox(list, item, !fold.has(deck.id), today, cnt)}
      </article>`;
  };
  // Compact: the subdecks start folded under their course, and what you open is remembered on this device.
  const compactSubdecks = (item, q) => {
    let kids = inside(list, item.deck.id);
    if (!kids.length) return '';
    const direct = kids.filter(k => k.depth === item.depth + 1).length;
    const selfHit = !q || matches(item, q);
    if (!selfHit) kids = kids.filter(k => matches(k, q) || view.hits?.get(k.deck.id));
    const open = q ? true : foldOpen('deck-' + item.deck.id);
    return `<details class="subdecks" data-xfold="${esc(item.deck.id)}" ${q ? 'data-forced' : ''} ${open ? 'open' : ''}>
      <summary>${icon('layers')}<span>${plural(direct, 'subdeck')}${kids.length > direct ? ` · ${kids.length} in all` : ''}</span>${icon('chevron', 'sub-chev')}</summary>
      ${subdeckRows(kids, item.depth, today, cnt)}
    </details>`;
  };
  const matches = (item, q) => `${item.deck.name} ${item.deck.course || ''}`.toLowerCase().includes(q);
  // Modern (Beta): a table row per deck, subdecks underneath it (folded until opened: remembered on this device). The chevron is only on a deck
  // that really has subdecks, the name opens the deck, and the Due and New chips start just that part of today's session. Zero is a quiet dash.
  const mchip = (deck, kind, n) => n
    ? `<button class="md-chip ${kind}" type="button" data-study="${esc(deck.id)}" data-subset="${kind}" aria-label="Study ${esc(deck.name)}: ${n.toLocaleString('en')} ${kind === 'due' ? 'due' : 'new'} ${n === 1 ? 'card' : 'cards'}"><b>${n.toLocaleString('en')}</b></button>`
    : `<span class="md-zero" role="img" aria-label="${esc(deck.name)}: no ${kind === 'due' ? 'due' : 'new'} cards">–</span>`;
  const mrow = (item, q = '', showAll = false) => {
    const { deck, stats, depth } = item, c = cnt(deck.id), go = c.total;
    const selfHit = showAll || !q || matches(item, q);
    const hit = k => matches(k, q) || view.hits?.get(k.deck.id) || inside(list, k.deck.id).some(x => matches(x, q) || view.hits?.get(x.deck.id));
    const kids = inside(list, deck.id).filter(k => k.depth === depth + 1 && (selfHit || hit(k)));
    const open = q ? true : foldOpen('deck-' + deck.id);
    const { seen, total: size, width, percent } = deckCoverage(stats);
    const info = examInfo(deck), hits = view.hits?.get(deck.id);
    const meta = stats.total
      ? [plural(stats.total, 'card'), kids.length ? plural(kids.length, 'subdeck') : ''].filter(Boolean).map(esc).join(' · ')
      : 'No cards yet';
    return `<div class="md-node deck" data-depth="${depth}">
      <div class="md-row" style="--deck:${esc(deck.color)};--depth:${depth}">
        ${kids.length ? `<button class="md-tw" type="button" data-mfold="${esc(deck.id)}" aria-expanded="${open}" aria-controls="md-kids-${esc(deck.id)}" aria-label="${open ? 'Hide' : 'Show'} subdecks of ${esc(deck.name)}">${icon('chevron')}</button>` : '<span class="md-tw-gap" aria-hidden="true"></span>'}
        <button class="md-name" type="button" data-open="${esc(deck.id)}" title="${esc(deck.name)}">
          <span class="md-title">${esc(deck.name)}</span>
          <span class="md-meta">${deck.course ? `<span class="deck-code">${esc(deck.course)}</span> · ` : ''}${meta}${info ? ` · <span class="${badgeNear(info)}">${esc(countdown(info))}</span>` : ''}${hits ? ` · <span class="hit"><b>${hits.toLocaleString('en')}</b> matching</span>` : ''}</span>
        </button>
        ${stats.total ? `<span class="md-cell md-due-c">${mchip(deck, 'due', c.due)}</span>
        <span class="md-cell md-new-c">${mchip(deck, 'new', c.fresh)}</span>
        <span class="md-cell md-mast"><span class="md-bar" role="img" aria-label="${esc(deck.name)}: ${seen} of ${size} cards seen" title="${seen} of ${size} cards seen"><i style="width:${width}%"></i></span><b aria-hidden="true">${esc(percent)}%</b></span>`
        : `<span class="md-cell md-empty-c"><a class="md-addcards" href="#/import/${esc(deck.id)}" aria-label="Add cards to ${esc(deck.name)}">${icon('plus')} Add cards</a></span>`}
        <span class="md-acts">
          <button class="md-ib" type="button" data-edit="${esc(deck.id)}" aria-label="Edit ${esc(deck.name)}">${icon('more')}</button>
          ${stats.total ? `<a class="md-ib" href="#/import/${esc(deck.id)}" aria-label="Add cards to ${esc(deck.name)}">${icon('plus')}</a>` : ''}
          ${!stats.total ? ''
            : go ? `<button class="md-play" type="button" data-study="${esc(deck.id)}" aria-label="Study ${esc(deck.name)}: ${plural(go, 'card')}" title="Study ${plural(go, 'card')}">${icon('play')}</button>`
              : `<span class="md-play done" role="img" aria-label="${esc(deck.name)}: done for today" title="Done for today">${icon('check')}</span>`}
        </span>
      </div>
      ${kids.length ? `<div class="md-kids" id="md-kids-${esc(deck.id)}"${open ? '' : ' hidden'}${q ? ' data-forced' : ''}>${kids.map(k => mrow(k, q, selfHit)).join('')}</div>` : ''}
    </div>`;
  };

  // The courses to show, in the chosen order (the numbers are today's: the same ones Today and the play button use).
  const shown = () => {
    const q = view.query.trim().toLowerCase();
    const due = x => cnt(x.deck.id).due;
    const tot = x => cnt(x.deck.id).total;
    const days = x => examInfo(x.deck)?.daysLeft ?? Infinity;
    const by = {
      due: (a, b) => due(b) - due(a) || tot(b) - tot(a),
      exam: (a, b) => days(a) - days(b) || due(b) - due(a),
      az: (a, b) => a.deck.name.localeCompare(b.deck.name, undefined, { sensitivity: 'base', numeric: true })
    }[view.sort];
    const rows = top.filter(x => !q || matches(x, q) || view.hits?.get(x.deck.id) || inside(list, x.deck.id).some(k => matches(k, q)));
    return { q, rows: compact || modern ? rows.map((x, i) => [x, i]).sort((a, b) => by(a[0], b[0]) || a[1] - b[1]).map(a => a[0]) : rows };
  };

  const toolsHTML = list.length ? `<div class="deck-tools">
      ${modern ? `<div class="md-links"><a class="link" href="#/browse">${icon('layers')} Browse cards</a>${leeches ? `<a class="link" href="#/browse/leech" id="leechLink">${plural(leeches, 'card')} to fix</a>` : ''}</div>` : ''}
      <label class="deck-search">${icon('search')}<input id="deckSearch" type="search" placeholder="Search ${plural(list.length, 'deck')}" aria-label="Search decks" autocomplete="off"></label>
      <div class="deck-sort" role="group" aria-label="Sort decks">${SORTS.map(([k, l]) => `<button type="button" data-sort="${k}" aria-pressed="${k === view.sort}">${l}</button>`).join('')}</div>
    </div>` : '';

  // "Show 12 matching cards", right under the search box, above the decks
  const hitsHTML = '<p id="cardHits"><span id="cardHitsLive" aria-live="polite"></span></p>';
  el.innerHTML = `
    <div class="screen-head">
      <div><h1>Decks</h1>${modern && list.length ? `<span class="sh-sub">${plural(list.length, 'deck')} · ${plural(sum('total'), 'card')}</span>` : ''}</div>
      <div class="head-actions">
        <a class="btn ghost small" href="#/import">${modern ? icon('upload') + ' ' : ''}Import</a>
        ${list.length > 1 ? '<button class="btn ghost small" type="button" id="moveDecks" aria-haspopup="dialog">Move decks</button>' : ''}
        <button class="btn primary small" type="button" id="newDeck">${modern ? icon('plus') + ' New deck' : '+ New deck'}</button>
      </div>
    </div>
    ${compact || modern ? (list.length && !modern ? toolsHTML : '') : `<div class="dsum" aria-label="All decks">
      <span><b class="mono">${todayAll.due.toLocaleString('en')}</b> due today</span>
      <span><b class="mono">${todayAll.fresh.toLocaleString('en')}</b> new today</span>
      <span><b class="mono">${sum('total').toLocaleString('en')}</b> cards</span>
      <a class="link" href="#/today">Today ${icon('chevron')}</a>
    </div>`}
    ${list.length ? (modern ? `<div class="mdecks-panel">${toolsHTML}${hitsHTML}<div class="mdecks" id="deckGrid"></div></div>` : `${hitsHTML}<div class="${'decks' + (compact ? ' compact' : '')}" id="deckGrid"></div>`) + `<p class="note" id="deckNone" aria-hidden="true" hidden></p><p class="sr-only" id="deckNoneLive" role="status"></p>`
    : emptyStartHTML()}
    ${list.length && !modern ? `<p class="browse-all"><a href="#/browse">Browse all cards <span aria-hidden="true">→</span></a>${leeches ? ` <span aria-hidden="true">·</span> <a href="#/browse/leech" id="leechLink">${plural(leeches, 'card')} to fix</a>` : ''}</p>` : ''}
  `;

  // The tiles are drawn from the search text and the sort, so both just redraw this part.
  const grid = $('deckGrid'), hitsLive = $('cardHitsLive'), noneP = $('deckNone'), noneLive = $('deckNoneLive');
  const drawGrid = () => {
    if (!grid?.isConnected) return;
    const { q, rows } = shown();
    const firstDue = view.sort === 'due' ? rows.find(x => cnt(x.deck.id).total) : null;
    grid.innerHTML = modern ? (rows.length ? '<div class="md-head" aria-hidden="true"><span></span><span>Deck</span><span>Due</span><span>New</span><span>Seen</span><span></span></div>' : '') + rows.map(x => mrow(x, q)).join('') : rows.map(x => tile(x, q, x === firstDue)).join('');
    const total = view.hits ? top.reduce((n, x) => n + (view.hits.get(x.deck.id) || 0), 0) : 0;
    const html = total ? `<button class="link" type="button" id="showHits">Show ${total.toLocaleString('en')} matching ${total === 1 ? 'card' : 'cards'}</button>` : '';
    if (hitsLive && hitsLive.dataset.src !== html) { hitsLive.dataset.src = html; hitsLive.innerHTML = html; }      // only when it changed, so sort clicks are not announced again
    const none = rows.length === 0 && !view.pending;
    noneP.hidden = !none;
    noneP.textContent = none ? `No decks or cards match “${view.query.trim()}”.` : '';
    if (noneLive) noneLive.textContent = noneP.textContent;          // (read out: a live region has to be on the page before its text changes)
  };
  // The search also looks in the cards (front, back, tags) once you stop typing: one pass counts the matches per deck.
  const cardPass = q => {
    if (!grid?.isConnected) return;
    const m = searchCards(q);
    if (!m) { view.pending = false; drawGrid(); return; }
    const hits = new Map();
    for (const c of today.allCards) if (m(c)) for (const id of chains.get(c.deckId) || []) hits.set(id, (hits.get(id) || 0) + 1);
    if (view.query !== q) return;                     // typing went on meanwhile: that newer text has its own pass coming
    view.hits = hits; view.pending = false;
    drawGrid();
    grid.dataset.searched = q;
  };
  drawGrid();
  $('deckSearch')?.addEventListener('input', e => {
    view.query = e.target.value; view.hits = null;
    clearTimeout(searchTimer);
    const q = view.query;
    view.pending = q.trim().length >= 2 && !!searchCards(q);
    drawGrid();
    if (view.pending) searchTimer = setTimeout(() => cardPass(q), 200);
    else grid.dataset.searched = q;
  });
  $('deckSearch')?.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
    const query = view.query.trim().toLowerCase();
    if (!query) return;
    // Prefer a unique deck name, even before the slower card search finishes.
    const exact = list.filter(x => x.deck.name.trim().toLowerCase() === query);
    if (exact.length === 1) {
      e.preventDefault();
      navGo(`#/deck/${encodeURIComponent(exact[0].deck.id)}`);
    }
  });
  $('cardHits')?.addEventListener('click', e => {
    if (!e.target.closest('#showHits')) return;
    stopFold(); presetBrowse({ query: view.query.trim() }); navGo('#/browse');
  });
  el.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => {
    view.sort = b.dataset.sort;
    try { localStorage.setItem(SORT_KEY, view.sort); } catch { /* not remembered: fine */ }
    el.querySelectorAll('[data-sort]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    drawGrid();
  }));
  // One listener for all the tiles, so redrawing them needs no re-wiring.
  grid?.addEventListener('click', e => {
    const open = e.target.closest('[data-open]'), study = e.target.closest('[data-study]'), edit = e.target.closest('[data-edit]'), tw = e.target.closest('[data-mfold]');
    if (tw) {         // Modern: the chevron folds that deck's subdecks (remembered, unless a search forced them open)
      const kids = tw.closest('.md-node').querySelector(':scope > .md-kids'), now = tw.getAttribute('aria-expanded') !== 'true';
      kids.hidden = !now;
      tw.setAttribute('aria-expanded', String(now));
      tw.setAttribute('aria-label', `${now ? 'Hide' : 'Show'} subdecks of ${tw.getAttribute('aria-label').replace(/^(Show|Hide) subdecks of /, '')}`);
      if (!('forced' in kids.dataset)) saveFold('deck-' + tw.dataset.mfold, now);
    }
    else if (open) navGo(`#/deck/${open.dataset.open}`);
    else if (study) startStudy({ deckIds: [study.dataset.study], deckId: study.dataset.study, ...(study.dataset.subset ? { subset: study.dataset.subset } : {}) });
    else if (edit) openDeckEditor(list.find(x => x.deck.id === edit.dataset.edit).deck, () => renderLibrary(el));
  });
  // 'toggle' doesn't bubble, so it is caught on the way down. A fold the search opened is not remembered.
  grid?.addEventListener('toggle', e => {
    const d = e.target;
    if (d.dataset.fold) setFolded(d.dataset.fold, !d.open);
    else if (d.dataset.xfold && !('forced' in d.dataset)) saveFold('deck-' + d.dataset.xfold, d.open);
  }, true);

  const create = () => openDeckEditor(null, () => renderLibrary(el));
  $('moveDecks')?.addEventListener('click', () => moveDecks(el, list.map(x => x.deck)));
  $('newDeck').addEventListener('click', create);
  wireEmptyStart(el);
}

function moveDecks(el, decks) {
  const choices = deckChoices(decks);
  const selected = new Set();
  openSheet(`
    <h2 id="sheetTitle">Move decks</h2>
    <label class="deck-search">${icon('search')}<input id="moveSearch" type="search" placeholder="Search decks" aria-label="Search decks" autocomplete="off"></label>
    <div class="move-list" role="group" aria-label="Decks to move">
      ${choices.map(c => `<label><input type="checkbox" value="${esc(c.id)}"><span>${esc(c.label)}</span></label>`).join('')}
      <p class="muted" id="moveEmpty" hidden>No matching decks</p>
    </div>
    <label class="field"><span>Move to</span><select id="moveParent" class="select">
      <option value="" disabled selected>Choose location</option><option value="">Top level</option>
      ${choices.map(c => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}
    </select></label>
    <p id="moveWarning" role="status" class="small" hidden></p>
    <div class="sheet-actions"><button class="btn ghost" type="button" id="moveCancel">Cancel</button>
    <button class="btn primary" type="button" id="moveSave" disabled>Move</button></div>`);
  const search = $('moveSearch'), target = $('moveParent'), save = $('moveSave'), warning = $('moveWarning');
  const boxes = [...$('sheet').querySelectorAll('.move-list input')];
  const plan = () => deckMove(decks, selected, target.value);
  const refresh = () => {
    const { blocked, roots } = plan();
    for (const opt of target.options) opt.disabled = !opt.index || blocked.has(opt.value);
    if (blocked.has(target.value)) target.selectedIndex = 0;
    if (!target.selectedIndex) {
      save.disabled = true;
      save.textContent = 'Move';
      warning.hidden = true;
      return;
    }
    const { changes, reschedules } = plan();
    save.disabled = !changes.length;
    save.textContent = changes.length ? 'Move ' + plural(changes.length, 'deck') : 'Move';
    const notes = [];
    if (selected.size > roots.length) notes.push('Selected subdecks stay inside their selected parents.');
    if (reschedules) notes.push('This could change review dates. Move these decks individually in Edit deck.');
    else if (selected.size && !changes.length) notes.push('Already in this location.');
    else if (changes.length) {
      notes.push('Inherited study settings and daily limits may change.');
      if (live.resume) notes.push('Your paused review will end. Saved answers are kept.');
    }
    warning.textContent = notes.join(' ');
    warning.hidden = !notes.length;
  };
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    boxes.forEach((box, i) => { box.parentElement.hidden = !choices[i].label.toLowerCase().includes(q); });
    $('moveEmpty').hidden = boxes.some(b => !b.parentElement.hidden);
  });
  for (const box of boxes) box.addEventListener('change', () => {
    if (box.checked) selected.add(box.value); else selected.delete(box.value);
    refresh();
  });
  target.addEventListener('change', refresh);
  $('moveCancel').addEventListener('click', closeSheet);
  save.addEventListener('click', async () => {
    const { changes } = plan();
    if (!target.selectedIndex || !changes.length || save.disabled) return;
    const moved = new Map(changes.map(d => [d.id, d]));
    const old = decks.filter(d => moved.has(d.id));
    const after = decks.map(d => moved.get(d.id) || d);
    save.disabled = true;
    boxes.forEach(b => { b.disabled = true; });
    target.disabled = true;
    const stale = 'Decks changed. Reopen Move decks and try again.';
    try {
      if (!await db.moveDeckParents(decks, changes)) {
        if (save.isConnected && $('sheet').open) closeSheet();
        if (el.isConnected) await renderLibrary(el);
        return toast(stale);
      }
    } catch {
      boxes.forEach(b => { b.disabled = false; });
      target.disabled = false;
      refresh();
      return toast('Could not move decks. Try again.');
    }
    if (save.isConnected && $('sheet').open) closeSheet();
    drawSidebar();
    if (el.isConnected) await renderLibrary(el);
    toast('Moved ' + plural(changes.length, 'deck'), undoOpts(async () => {
      if (!await db.moveDeckParents(after, old)) return toast('Decks changed. Could not undo the move.');
      if (el.isConnected) await renderLibrary(el);
      drawSidebar();
      toast('Move undone');
    }));
  });
}

// ---------- one deck and its cards ----------
export async function renderDeck(el, deckId) {
  const today = await loadAll(), list = loadDecks(today);
  const item = list.find(x => x.deck.id === deckId);
  if (!item) { navGo('#/decks'); return; }
  const { deck, cards, stats: s } = item;
  const counts = countFor(today, [deckId]);              // what Review shows today: the same number as Today and the sidebar
  const decks = list.map(x => x.deck);
  const parents = ancestors(decks, deckId).slice(1).reverse();      // top level first
  const parent = parents.at(-1);
  const exam = examInfo(effectiveDeck(decks, deckId));
  const kids = inside(list, deckId);
  // Exam within two weeks: Exam prep is the main button and Review steps back, unless cards are due: then Review ("Review · 6", the
  // number Review will show) is the main one and Exam prep is the second button.
  const soon = !!exam && exam.daysLeft <= 14;
  const reviewFirst = !soon || counts.total > 0;
  // Classic already has Exam prep in the action row for a nearby exam.
  const gameInMenu = s.total && soon && document.documentElement.dataset.ui !== 'modern';
  const shared = sharedLimitNote(today, deck, kids, item.depth, counts);

  const prepBtn = soon ? `<button class="btn ${reviewFirst ? 'ghost' : 'primary'} small" type="button" id="prepBtn">Exam prep</button>` : '';
  const reviewBtn = s.total ? `<a class="btn ${reviewFirst && (counts.total || document.documentElement.dataset.ui !== 'modern') ? 'primary' : 'ghost'} small" id="reviewBtn" href="#/review/${esc(deck.id)}" aria-label="Review${counts.total ? `, ${plural(counts.total, 'card')}` : ''}">Review</a>` : '';
  el.innerHTML = `
    <button class="back" type="button" id="back">‹ <span class="back-t">${parent ? esc(parent.name) : 'Decks'}</span></button>
    <div class="screen-head" style="--deck:${esc(deck.color)}">
      <div>${parents.length ? `<span class="eyebrow crumbs">${parents.map(p => `<a href="#/deck/${esc(p.id)}">${esc(p.name)}</a>`).join(' › ')}</span>`
        : deck.course ? `<span class="eyebrow mono">${esc(deck.course)}</span>` : ''}<h1>${esc(deck.name)}</h1>
        ${exam ? `<p class="exam-line"><span class="${badgeNear(exam)}">${esc(countdown(exam))}</span>${soon ? '' : ' <button class="link exam-line-link" type="button" id="prepBtn">Exam prep</button>'}${exam.daysLeft <= MOCK_DAYS && s.total ? ' <button class="link exam-line-link" type="button" id="mockBtn">Take a mock exam</button>' : ''}</p>`
          : `<p class="exam-line"><button class="exam-chip" type="button" id="addExam">${icon('calendar')} Add exam date</button></p>`}</div>
      <div class="head-actions">
        ${reviewFirst && s.total ? reviewBtn + prepBtn : prepBtn + reviewBtn}
        ${s.total ? `<button class="btn ghost small" type="button" id="testBtn">Practice test</button>
          ${gameInMenu ? '' : `<a class="btn ghost small" id="playDeck" href="#/play/${encodeURIComponent(deck.id)}">Play game</a>`}` : '<a class="btn ghost small" href="#/import/' + esc(deck.id) + '">Import</a>'}
        <div class="more-wrap">
          <button class="icon-btn more-btn" type="button" id="deckMore" aria-haspopup="menu" aria-expanded="false" aria-controls="deckMenu" aria-label="More for ${esc(deck.name)}">${icon('more')}</button>
          <div class="more-menu" id="deckMenu" role="menu" aria-label="${esc(deck.name)}" hidden>
            <button type="button" role="menuitem" tabindex="-1" id="editDeck">${icon('edit')} Edit deck</button>
            <button type="button" role="menuitem" tabindex="-1" id="addSub">${icon('plus')} Add subdeck</button>
            ${gameInMenu ? `<button type="button" role="menuitem" tabindex="-1" id="playGame">${icon('play')} Play game</button>` : ''}
            ${s.total ? `<button type="button" role="menuitem" tabindex="-1" id="importHere">${icon('upload')} Import cards</button>` : ''}
            ${cards.length ? `<button type="button" role="menuitem" tabindex="-1" id="exportDeck">${icon('download')} Export</button>` : ''}
            ${cards.length ? `<button type="button" role="menuitem" tabindex="-1" id="shareDeck">${icon('share')} Share</button>` : ''}
          </div>
        </div>
      </div>
    </div>
    <div class="card section deck-summary" style="--deck:${esc(deck.color)}" ${cards.length ? '' : 'hidden'}>${summaryHTML(s, counts)}</div>
    ${kids.length ? `<section class="card section subdecks-page"><h2 class="mhead">Subdecks</h2>${subdeckRows(kids, item.depth, today)}
      ${shared ? `<p class="note" style="margin:8px 0 0">${esc(shared)}</p>` : ''}</section>` : ''}
    <section id="browser"></section>
    <aside class="deck-tree" aria-label="Decks">
      <div class="dt-head"><b>Decks</b><button class="btn primary small" type="button" id="dtNew">+ New</button></div>
      <label class="deck-search dt-search">${icon('search')}<input id="dtQ" type="search" placeholder="Search decks" aria-label="Search decks" autocomplete="off"></label>
      <nav id="dtNav" aria-label="Deck tree"></nav>
      <a class="dt-all" href="#/decks">All decks ${icon('chevron')}</a>
    </aside>
  `;
  if (document.documentElement.dataset.ui === 'modern') modernWorkspace(el, s);
  drawDeckTree(list, deckId, today);
  wireDeckMenu(el);
  $('playGame')?.addEventListener('click', () => navGo(`#/play/${encodeURIComponent(deck.id)}`));
  $('back').addEventListener('click', () => { up(parent ? `#/deck/${parent.id}` : '#/decks'); });
  el.querySelectorAll('.subdecks-page [data-open]').forEach(b => b.addEventListener('click', () => { navGo(`#/deck/${b.dataset.open}`); }));
  $('addSub').addEventListener('click', () => openDeckEditor(null, saved => { navGo(`#/deck/${saved.id}`); }, { parentId: deckId }));
  $('importHere')?.addEventListener('click', () => navGo(`#/import/${deck.id}`));
  $('exportDeck')?.addEventListener('click', () => openExport(deck, decks, cards));
  $('shareDeck')?.addEventListener('click', async () => { (await import('./share-deck.js')).openShareDeck(deck, decks, cards); });
  $('reviewBtn')?.addEventListener('click', e => { e.preventDefault(); startStudy({ deckIds: [deck.id], deckId: deck.id }); });
  $('prepBtn')?.addEventListener('click', () => startStudy({ deckIds: [deck.id], deckId: deck.id, kind: 'prep' }));
  $('addExam')?.addEventListener('click', () => openExamSheet(deck.id, async () => { await renderDeck(el, deckId); focusIfLost('#addExam', '#screen'); }));
  // A calm mock exam on this deck and its subdecks (js/mock-exam-sheet.js loads when first needed).
  $('testBtn')?.addEventListener('click', async () => (await import('./mock-exam-sheet.js')).openTestSheet(deck.id));
  $('mockBtn')?.addEventListener('click', async () => (await import('./mock-exam-sheet.js')).openTestSheet(deck.id, { mock: true }));
  $('editDeck').addEventListener('click', () => openDeckEditor(deck, saved => {
    if (saved === 'deleted') navGo(parent ? `#/deck/${parent.id}` : '#/decks'); else renderDeck(el, deckId);
  }));
  // "Review N more": lift this deck's review limit for the rest of today, then the counts and Review's queue include those cards.
  // (one handler per screen: renderDeck runs again on the same element, so the old one is removed first)
  if (el._moreRev) el.removeEventListener('click', el._moreRev);
  el._moreRev = async e => {
    if (!e.target.closest('[data-more-rev]')) return;
    await liftReviewLimit(await loadAll(), [deckId]);
    renderDeck(el, deckId);
  };
  el.addEventListener('click', el._moreRev);
  // The card list: search, filter, sort, edit, suspend and more. Its changes update the counts above.
  await mountBrowser($('browser'), { deckId, data: today, onChange: () => refreshCounts(el, deckId) });
  // Modern: Add card sits in the page header, as in V10 (the same button, so it opens the same editor).
  const add = $('brAdd'), top = el.querySelector('.dw-head .head-actions');
  if (add && top && el.querySelector('.dw-side')) { add.classList.replace('ghost', 'primary'); add.innerHTML = `${icon('plus')} Add card`; add.setAttribute('aria-label', 'Add card'); top.append(add); }
}

// One listener for the window's width, whichever deck page is open (placeStudy belongs to the page drawn last).
let wideDeck = null, placeStudy = () => {};

// Modern (Beta): the V10 workspace, cards on the left and panels on the right. Nothing is re-made: the page above is drawn as usual and its
// buttons (same ids, same handlers) are moved into the panels, so every action keeps working and only appears where V10 puts it.
function modernWorkspace(el, s) {
  const q = sel => el.querySelector(sel);
  const head = q('.screen-head'), acts = q('.head-actions'), menu = q('#deckMenu'), line = q('.exam-line');
  if (!head || !acts) return;
  head.classList.add('dw-head');
  head.prepend($('back'));
  // "126 cards · Exam in 5d" under the name (the badge is a copy for the eye; the real one stays in the Exam prep panel)
  const badge = line?.querySelector('.exam-badge')?.cloneNode(true);
  const meta = document.createElement('p');
  meta.className = 'dw-meta';
  meta.textContent = plural(s.total, 'card');
  if (badge) { badge.setAttribute('aria-hidden', 'true'); meta.append(' · ', badge); }
  head.querySelector('h1').after(meta);
  const panel = (cls, title, ico, nodes) => {
    const p = document.createElement('section');
    p.className = 'dw-panel ' + cls;
    p.innerHTML = `<h2 class="dw-title">${icon(ico)}<span>${title}</span></h2>`;
    const body = document.createElement('div');
    body.className = 'dw-body';
    body.append(...nodes.filter(Boolean));
    p.append(body);
    return p;
  };
  const study = [q('.deck-summary'), ...[...acts.children].filter(x => x.matches('#reviewBtn, #testBtn, #playDeck'))];
  const exam = [line, q('#prepBtn.btn')];
  const organise = [acts.querySelector('a.btn:not([id])'), ...['#addSub', '#importHere', '#exportDeck', '#shareDeck'].map(sel => menu?.querySelector(sel))];      // (an empty deck has an Import link where a deck with cards has Practice test)
  for (const b of organise) if (b) { b.removeAttribute('role'); b.removeAttribute('tabindex'); b.className = 'dw-link'; }
  const options = menu?.querySelector('#editDeck');
  if (options) { options.removeAttribute('role'); options.removeAttribute('tabindex'); options.className = 'btn ghost small'; }
  for (const b of [...study.slice(1), q('#prepBtn.btn')]) b?.classList.remove('small');
  const side = document.createElement('aside');
  side.className = 'dw-side';
  side.setAttribute('aria-label', 'Deck panels');
  const subs = q('.subdecks-page');
  if (subs) subs.querySelector('h2')?.insertAdjacentHTML('afterbegin', icon('grid'));
  const studyPanel = panel('dw-study', 'Study this deck', 'layers', study);
  side.append(...[subs, panel('dw-exam', 'Exam prep', 'calendar', exam), panel('dw-org', 'Organise', 'sliders', organise)].filter(Boolean));
  q('#browser').after(side);      // (after the list in the DOM, so Tab follows the picture: list, then panels; they stack below it on a narrow window)
  // Study this deck sits in the right column when there is one (1200px, as in modern.css). On a narrower screen it goes above the card
  // list, so Review is never at the end of a long deck. It is moved in the DOM, not with CSS, so Tab keeps following the picture.
  if (!wideDeck) { wideDeck = matchMedia('(min-width:1200px)'); wideDeck.addEventListener('change', () => placeStudy()); }
  placeStudy = () => {
    const focused = studyPanel.contains(document.activeElement) ? document.activeElement : null;      // moving an element drops its focus
    if (!wideDeck.matches) head.after(studyPanel);
    else if (subs) subs.after(studyPanel);
    else side.prepend(studyPanel);
    focused?.focus({ preventScroll: true });
  };
  placeStudy();
  q('.more-wrap')?.remove();
  if (options) acts.prepend(options);
}

// "Shared limit: 20 due today" (or '' when they don't).
// The subdecks are counted one by one, each against the same shared limits, so they can add up to more than the parent shows.
function sharedLimitNote(today, deck, kids, depth, counts) {
  const direct = kids.filter(k => k.depth === depth + 1).map(k => countFor(today, [k.deck.id]));
  if (!direct.length) return '';
  const sumDue = direct.reduce((n, c) => n + c.due, 0), sumNew = direct.reduce((n, c) => n + c.fresh, 0);
  const [n, word] = sumDue > counts.due ? [counts.due, 'due'] : sumNew > counts.fresh ? [counts.fresh, 'new'] : [0, ''];
  return word ? `Shared limit: ${n} ${word} today` : '';
}

// The ⋯ menu in a deck page's header: Edit, Add subdeck and Export. Opens under the button; Esc, a click outside or
// choosing an item closes it (Esc puts focus back on the button); the arrow keys move between the items.
function wireDeckMenu(el) {
  const btn = $('deckMore'), menu = $('deckMenu');
  if (!btn || !menu) return;
  const items = () => [...menu.querySelectorAll('[role=menuitem]')];
  const close = (focus = false) => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
  const open = () => { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); items()[0]?.focus(); };
  btn.addEventListener('click', () => (menu.hidden ? open() : close()));
  // Capture: close (and put focus on the ⋯ button) before the item's own handler runs, so a sheet it opens remembers the button.
  menu.addEventListener('click', () => close(true), true);
  menu.addEventListener('keydown', e => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
    else if (e.key === 'Tab') close();
  });
  const outside = e => {
    if (!menu.isConnected) { stopOutside?.(); return; }
    if (!menu.hidden && !e.target.closest('.more-wrap')) close();
  };
  stopOutside?.();                                   // a re-render replaced the last menu: drop its listener
  document.addEventListener('pointerdown', outside, true);
  stopOutside = () => { document.removeEventListener('pointerdown', outside, true); stopOutside = null; };
}
let stopOutside = null;

// On a wide screen (1200px and up) a deck's page has three columns: this tree of decks on the left, the deck in the
// middle, and the card editor docked on the right (the card panel, see openSheet's `side`). Below 1200px the tree is
// hidden by the CSS and nothing changes. The deck you are in is highlighted; its courses are open and the rest folded
// (what you open is remembered on this device); typing in the search box shows only matching decks.
function drawDeckTree(list, currentId, today) {
  const decks = list.map(x => x.deck);
  const size = new Map(list.map(x => [x.deck.id, x.stats.total]));
  const dues = new Map();                                            // a search keystroke redraws every row: count each deck once
  const dueOf = id => { let n = dues.get(id); if (n === undefined) dues.set(id, n = countFor(today, [id]).due); return n; };   // what Review shows today; the card count is in the tooltip
  const here = new Set(ancestors(decks, currentId).map(d => d.id));          // the deck and the decks it is inside
  const hasKids = new Set(decks.map(d => d.parentId).filter(Boolean));
  const isOpen = id => foldOpen('tree-' + id, here.has(id));
  const draw = () => {
    const q = $('dtQ').value;
    let skipBelow = Infinity;                      // rows deeper than this belong to a folded deck
    $('dtNav').innerHTML = deckTreeRows(decks, q).map(r => {
      if (!q.trim()) { if (r.depth > skipBelow) return ''; skipBelow = Infinity; }
      const kids = hasKids.has(r.id) && !q.trim();
      const open = kids && isOpen(r.id);
      if (kids && !open) skipBelow = r.depth;
      const deck = decks.find(d => d.id === r.id);
      return `<div class="dt-row${r.id === currentId ? ' cur' : ''}${r.context ? ' ctx' : ''}" style="--depth:${r.depth};--deck:${esc(deck.color)}">
        ${kids ? `<button type="button" class="dt-tw" data-tw="${esc(r.id)}" aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Open'} ${esc(r.name)}">${icon('chevron')}</button>` : '<span class="dt-tw"></span>'}
        <a class="dt-node" href="#/deck/${esc(r.id)}" title="${esc(r.name)}: ${plural(size.get(r.id) || 0, 'card')}" ${r.id === currentId ? 'aria-current="page"' : ''}><i class="dot" aria-hidden="true"></i><span class="dt-name">${esc(r.name)}</span>${(due => due ? `<span class="dt-n mono" role="img" aria-label="${due} due">${due}</span>` : '')(dueOf(r.id))}</a></div>`;
    }).join('') || `<p class="note">No decks match.</p>`;
  };
  draw();
  $('dtQ').addEventListener('input', draw);
  $('dtNav').addEventListener('click', e => {
    const tw = e.target.closest('[data-tw]'); if (!tw) return;
    saveFold('tree-' + tw.dataset.tw, tw.getAttribute('aria-expanded') !== 'true');
    draw();
  });
  $('dtNew').addEventListener('click', () => openDeckEditor(null, saved => { navGo(`#/deck/${saved.id}`); }));
  $('dtNav').querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
}

// Redraw the counts card at the top of a deck page after the card list changes something.
async function refreshCounts(el, deckId) {
  const box = el.querySelector('.deck-summary');
  if (!box) return;
  const today = await loadAll(), list = loadDecks(today);
  const item = list.find(x => x.deck.id === deckId);
  const meta = el.querySelector('.dw-meta');
  if (item && meta) meta.firstChild.textContent = plural(item.stats.total, 'card');      // Modern's header count
  if (item && box.isConnected) { box.innerHTML = summaryHTML(item.stats, countFor(today, [deckId])); box.hidden = !item.stats.total; }
}

// c = countFor() for the deck: "13 due today · 5 new today · 23 cards", and what waits until tomorrow, if anything.
function summaryHTML(s, c) {
  const held = c.heldByLimit + c.heldBySiblings + c.heldByRescue;
  const why = [c.heldBySiblings ? 'one card per note a day' : '', c.heldByLimit ? 'daily limit' : '', c.heldByRescue ? 'catch-up plan' : ''].filter(Boolean).join(', ');
  return `
      <div class="deck-counts" style="margin-top:0">
        <span class="due${c.due ? '' : ' zero'}"><b>${c.due.toLocaleString('en')}</b> due today</span>
        <span><b>${c.fresh.toLocaleString('en')}</b> new today</span>
        <span><b>${s.total.toLocaleString('en')}</b> ${s.total === 1 ? 'card' : 'cards'}</span>
        ${s.hidden ? `<span><b>${s.hidden.toLocaleString('en')}</b> suspended or buried</span>` : ''}
      </div>
      ${held > 0 ? `<p class="held-note">${held.toLocaleString('en')} held to tomorrow <span>(${why})</span>${c.heldByLimit ? ` <button class="btn ghost small" type="button" data-more-rev>Review ${c.heldByLimit.toLocaleString('en')} more</button>` : ''}</p>` : ''}
      ${c.heldNewByRescue > 0 ? '<p class="held-note">New cards paused <span>(catch-up plan)</span></p>' : ''}
      <div style="margin-top:10px">${masteryBar(s)}</div>
      <div class="legend">
        <span><i class="sw lv-new"></i>New <b>${s.new}</b></span>
        <span><i class="sw lv-learning"></i>Learning <b>${s.learning}</b></span>
        <span><i class="sw lv-young"></i>Young <b>${s.young}</b></span>
        <span><i class="sw lv-mature"></i>Mature <b>${s.mature}</b></span>
      </div>`;
}

// ---------- export ----------
// Save a deck's cards (and its subdecks') as a spreadsheet (CSV) or an Anki deck. The Anki deck can hold your progress too (each card's
// schedule and review history, export-progress.js); in a spreadsheet, or with the switch off, it is only the cards.
// Subdecks stay subdecks in Anki ("Psych 101::Unit 1"). (Share, in share-deck.js, never includes progress.)
async function openExport(deck, decks, deckCards) {
  // Loaded before the sheet opens: a button that is on screen must already work (a tap before the import finished did nothing).
  const ex = await import('./export.js');
  const cards = ex.cardsForExport(deck, decks, deckCards);
  const { hasProgress, ankiProgress } = await import('./export-progress.js');
  // The cards' schedules and answers as they are saved now. If they can't be read, the cards can still be exported, and the sheet says so.
  let states = new Map(), logs = [], unread = false;
  try {
    const ids = new Set(cards.map(c => c.id));
    const [allStates, rows] = await Promise.all([db.getAll('cardStates'), db.getLogsForCards(ids)]);
    states = new Map(allStates.filter(s => ids.has(s.cardId)).map(s => [s.cardId, s]));
    logs = rows;
  } catch (err) { console.error(err); unread = true; }
  const progress = !unread && hasProgress(cards, states, logs);
  openSheet(`
    <h2 id="sheetTitle">Export “${esc(deck.name)}”</h2>
    <p style="margin:0">${plural(cards.length, 'card')}, with their tags.${(() => {
      const pics = cards.some(c => c.frontImage || c.backImage), snds = cards.some(c => c.frontSounds?.length || c.backSounds?.length);
      return pics || snds ? ` ${pics && snds ? 'Pictures and sounds go' : pics ? 'Pictures go' : 'Sounds go'} in the Anki deck (a spreadsheet can only hold text).` : '';
    })()}</p>
    ${cards.some(c => c.occlusion) ? '<p class="note">Image-occlusion cards need Anki 23.10+ (AnkiDroid 2.17+). In a spreadsheet they\'re text only, so use .apkg for those.</p>' : ''}
    ${progress ? `<label class="adv-row switch-row prog-row"><span><b>Include my progress in the Anki deck</b></span>
      <input id="exProgress" type="checkbox" class="switch" checked></label>` : ''}
    <div class="export-opts">
      <button class="btn ghost export-opt" type="button" id="exCsv"><b>Spreadsheet (.csv)</b></button>
      <button class="btn ghost export-opt" type="button" id="exApkg"><b>Anki deck (.apkg)</b></button>
    </div>
    <p class="err" id="exErr" role="alert" hidden></p>`);
  if (unread) showFieldError(null, $('exErr'), "Couldn't read your progress, so only the cards will be exported. Close this and try again to include it.");
  $('exCsv').addEventListener('click', () => {
    ex.download(new Blob([ex.toCSV(cards)], { type: 'text/csv;charset=utf-8' }), ex.fileName(deck.name, 'csv'));
    closeSheet();
    const rows = ex.csvRowCount(cards);      // (a card with its reverse card is one row)
    toast(`Exported ${plural(rows, 'row')} as a spreadsheet`);
  });
  $('exApkg').addEventListener('click', async () => {
    const btn = $('exApkg');
    btn.disabled = true;
    try {
      // Pictures and sounds this device hasn't downloaded yet (they load when a card needs them) belong in the file: fetch them
      // first. What can't be fetched is said, and a second tap makes the deck without it.
      if (btn.dataset.armed !== '1') {
        const r = await fetchMissingFor(cards, (n, t) => { btn.querySelector('b').textContent = n ? `Downloading pictures and sounds: ${n} of ${t}…` : 'Downloading pictures and sounds first…'; });
        if (r.n) {
          btn.dataset.armed = '1';
          showFieldError(null, $('exErr'), leftOutNote(r.n, r.reason, r.gone) + ' Tap the button again to make the deck without them.');
          btn.disabled = false;
          btn.querySelector('b').textContent = 'Make it without them';
          return;
        }
      }
      btn.querySelector('b').textContent = 'Making the Anki deck…';
      clearFieldError(null, $('exErr'));
      const withProgress = !!$('exProgress')?.checked;
      let mine = null;
      if (withProgress) {
        const w20 = personalW20(await db.getSettings());
        mine = ankiProgress(cards, states, logs, { w20: typeof w20 === 'object' ? w20.w20 : w20 });      // (an object when FSRS-7 is on)
      }
      ex.download(await ex.makeApkg(deck, cards, mine), ex.fileName(deck.name, 'apkg'));
      closeSheet();
      toast(`Exported ${plural(cards.length, 'card')} as an Anki deck${withProgress ? ', with your progress' : ''}`);
    } catch (err) {
      console.error(err);
      showFieldError(null, $('exErr'), err?.code === 'no-wasm' ? err.message : navigator.onLine ? "Couldn't make the Anki deck. Try again." : 'Making an Anki deck needs an internet connection the first time.');
      btn.disabled = false;
      btn.querySelector('b').textContent = 'Anki deck (.apkg)';
    }
  });
}

// ---------- a deck's study options (Edit deck) ----------
// Limits for this deck, and (optionally) its own scheduling settings instead of the overall ones in Settings.
//   deck.newPerDay / deck.reviewPerDay   null = the Preset (Settings) applies; a number = "This deck" (see limitsHTML)
//   deck.options                         null = use the overall settings; otherwise
//                                        { targetRetention, learningSteps, relearningSteps, maxInterval }
function studyOptionsHTML(deck) {
  const own = !!deck.options, o = deck.options || {};
  const num = v => (Number.isFinite(v) ? v : '');
  return `<details class="card-info" id="deckOpts" ${own ? 'open' : ''}>
      <summary>Study options for this deck</summary>
      <div class="deck-opts">
        <label class="adv-row switch-row" style="border:0;padding:0"><span><b>Use my overall settings</b></span>
          <input id="deckOwnOff" type="checkbox" class="switch" ${own ? '' : 'checked'}></label>
        <div id="deckOwn" ${own ? '' : 'hidden'}>
          <label class="field"><span>Target retention: <b id="deckRetOut">${Math.round((o.targetRetention ?? 0.9) * 100)}%</b></span>
            <input id="deckRet" type="range" min="75" max="97" step="1" value="${Math.round((o.targetRetention ?? 0.9) * 100)}"></label>
          <div><button class="btn ghost small" type="button" id="deckRetHelp" aria-expanded="false" aria-controls="deckRetPanel">Help me choose</button></div>
          <div id="deckRetPanel" class="rc-inline" hidden></div>
          <label class="field"><span>Learning steps</span><input id="deckLs" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(o.learningSteps ?? '')}" placeholder="${SCHED_DEFAULTS.learningSteps}"></label>
          <label class="field"><span>Relearning steps</span><input id="deckRs" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(o.relearningSteps ?? '')}" placeholder="${SCHED_DEFAULTS.relearningSteps}"></label>
          <label class="field"><span>Maximum interval (days)</span><input id="deckMax" type="number" inputmode="numeric" min="1" max="36500" value="${num(o.maxInterval)}" placeholder="36500"></label>
        </div>
      </div>
    </details>`;
}
// "Daily limits": New cards/day and Maximum reviews/day, each either the Preset (Settings) or This deck's own number.
// Preset is saved as null on the deck. With no review Preset, "This deck" starts from about 10× the new-card limit that applies (Anki's rule of thumb), also the faint number in an empty box.
function limitsHTML(deck, settings) {
  const preset = { new: newPreset(settings), rev: reviewPreset(settings) };
  const shown = n => (Number.isFinite(n) ? n : 'No limit');
  const recFor = () => recommendedReviews(Number.isFinite(deck.newPerDay) ? deck.newPerDay : preset.new);
  const row = (key, label, id, own, min, max) => `<div class="lim-row" data-lim="${key}">
        <span class="lim-l" id="lim-${key}-l">${label}</span>
        <div class="chips" role="group" aria-labelledby="lim-${key}-l">
          <button type="button" class="tchip" data-mode="preset" aria-pressed="${!Number.isFinite(own)}">Preset <small>${shown(preset[key])}</small></button>
          <button type="button" class="tchip" data-mode="own" aria-pressed="${Number.isFinite(own)}">This deck</button>
        </div>
        <input id="${id}" class="num-box" type="number" inputmode="numeric" min="${min}" max="${max}" value="${Number.isFinite(own) ? own : ''}" ${key === 'rev' ? `placeholder="${recFor()}"` : ''} aria-label="${label} for this deck" ${Number.isFinite(own) ? '' : 'hidden'}>
      </div>`;
  const body = row('new', 'New cards/day', 'deckNew', deck.newPerDay, 0, 999) + row('rev', 'Maximum reviews/day', 'deckRev', deck.reviewPerDay, 1, 9999);
  return `<div class="deck-group deck-limits" role="group" aria-labelledby="deckLimH" data-new-preset="${Number.isFinite(preset.new) ? preset.new : ''}" data-rev-preset="${Number.isFinite(preset.rev) ? preset.rev : ''}">
      <h3 class="deck-group-h" id="deckLimH">Daily limits</h3>${body}</div>`;
}
function wireLimits() {
  const box = document.querySelector('#deckForm .deck-limits');
  if (!box) return;
  const presetOf = { new: box.dataset.newPreset === '' ? null : +box.dataset.newPreset, rev: box.dataset.revPreset === '' ? null : +box.dataset.revPreset };
  const input = { new: $('deckNew'), rev: $('deckRev') };
  const modeOf = key => box.querySelector(`[data-lim="${key}"] [aria-pressed="true"]`)?.dataset.mode;
  // The faint number inside an empty review box is about ten times the new-card limit that applies to this deck (Anki's rule of thumb).
  const newNow = () => (modeOf('new') === 'own' && input.new.value !== '' ? Math.max(0, Math.min(999, Math.round(Number(input.new.value) || 0))) : presetOf.new);
  const recommend = () => {
    input.rev.placeholder = recommendedReviews(newNow());
  };
  box.querySelectorAll('.lim-row').forEach(rowEl => rowEl.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    const key = rowEl.dataset.lim;
    rowEl.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    input[key].hidden = b.dataset.mode !== 'own';
    if (b.dataset.mode === 'own') {
      if (input[key].value === '') input[key].value = presetOf[key] ?? (key === 'rev' ? recommendedReviews(newNow()) : '');
      input[key].focus();
    }
    recommend();
  })));
  input.new.addEventListener('input', recommend);
}
// { newPerDay, reviewPerDay } from the Daily limits: null for Preset, else the number typed for This deck.
// ("This deck" with an empty box has no number to keep, so it saves as Preset.)
function readLimits() {
  const box = document.querySelector('#deckForm .deck-limits');
  const read = (key, id, min, max) => {
    const raw = $(id).value.trim();
    return box.querySelector(`[data-lim="${key}"] [data-mode="own"]`).getAttribute('aria-pressed') === 'true' && raw !== ''
      ? Math.max(min, Math.min(max, Math.round(Number(raw) || min))) : null;
  };
  return { newPerDay: read('new', 'deckNew', 0, 999), reviewPerDay: read('rev', 'deckRev', 1, 9999) };
}
function wireStudyOptions(deck) {
  $('deckRet').addEventListener('input', e => { $('deckRetOut').textContent = `${e.target.value}%`; });
  // "Help me choose": the estimate opens inside the editor (a second sheet would replace it and lose what you typed).
  let helper = null;
  $('sheet').addEventListener('close', () => helper?.stop(), { once: true });          // the work stops when the editor closes
  $('deckRetHelp').addEventListener('click', async () => {
    const panel = $('deckRetPanel'), btn = $('deckRetHelp');
    if (!panel.hidden) { helper?.stop(); panel.hidden = true; panel.replaceChildren(); btn.setAttribute('aria-expanded', 'false'); return; }
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    try {
      const { mountRetentionHelper } = await import('./retention-sheet.js');
      helper = mountRetentionHelper(panel, {
        deckId: deck?.id || '',
        current: () => +$('deckRet').value,
        onPick: pct => { $('deckRet').value = pct; $('deckRetOut').textContent = `${pct}%`; }
      });
    } catch (err) { console.error(err); panel.textContent = "Couldn't open that. Check your connection and try again."; }
  });
  $('deckOwnOff').addEventListener('change', async e => {
    $('deckOwn').hidden = e.target.checked;
    if (e.target.checked || $('deckLs').value || $('deckRs').value) return;
    // Starting your own: begin from the current overall settings.
    const s = await db.getSettings();
    $('deckRet').value = Math.round(s.targetRetention * 100); $('deckRetOut').textContent = `${$('deckRet').value}%`;
    $('deckLs').value = s.learningSteps; $('deckRs').value = s.relearningSteps; $('deckMax').value = s.maxInterval;
  });
}
// { reviewPerDay, options } from the form, or { error }.
function readStudyOptions() {
  if ($('deckOwnOff').checked) return { options: null };
  const ls = parseSteps($('deckLs').value || SCHED_DEFAULTS.learningSteps), rs = parseSteps($('deckRs').value || SCHED_DEFAULTS.relearningSteps);
  if (ls.error) return { error: `Learning steps: ${ls.error}`, field: 'deckLs' };
  if (rs.error) return { error: `Relearning steps: ${rs.error}`, field: 'deckRs' };
  const mi = parseMaxInterval($('deckMax').value || 36500);
  if (mi.error) return { error: `Maximum interval: ${mi.error}`, field: 'deckMax' };
  return { options: {
    targetRetention: +$('deckRet').value / 100,
    learningSteps: formatSteps(ls.steps), relearningSteps: formatSteps(rs.steps), maxInterval: mi.days
  } };
}

// ---------- create / rename / recolor / move / delete ----------
// deck = null means "make a new deck" (parentId: inside that deck). onDone is called after any change.
// Edit deck, Modern: the read-aloud, sound and typing settings sit in one labelled group (Original keeps them as plain rows).
const audioGroup = rows => document.documentElement.dataset.ui === 'modern'
  ? `<div class="deck-group" role="group" aria-labelledby="deckAudioH"><h3 class="deck-group-h" id="deckAudioH">Sound and answers</h3>${rows}</div>` : rows;

export async function openDeckEditor(deck, onDone, { parentId = '', welcomeGoal = '', nameExample = 'Cell Biology' } = {}) {
  const isNew = !deck;
  const language = isNew && welcomeGoal === 'language';
  const academic = !isNew || !welcomeGoal || welcomeGoal === 'school';
  const decks = (await db.getDecks()).sort((a, b) => a.created - b.created);
  const settings = await db.getSettings();
  const parentNow = isNew ? parentId : deck.parentId || '';
  let color = deck?.color || decks.find(d => d.id === parentNow)?.color || DECK_COLORS[Math.floor(Math.random() * DECK_COLORS.length)];
  // Where it can go: top level, or inside any deck that isn't this one or inside it.
  const places = deckChoices(decks).filter(c => isNew || canNest(decks, deck.id, c.id));
  // What a subdeck gets when it doesn't set its own (from the deck it's inside).
  const inherited = () => effectiveDeck(decks, $('deckParent').value);

  const sheet = openSheet(`
    <h2 id="sheetTitle">${isNew ? 'New deck' : 'Edit deck'}</h2>
    <form id="deckForm" class="sheet-in" style="padding:0" novalidate>
      <label class="field"><span>Name</span>
        <input id="deckName" maxlength="80" required placeholder="e.g. ${esc(nameExample)}" value="${esc(deck?.name || '')}" aria-describedby="deckErr"></label>
      <p class="err" id="deckErr" role="alert" hidden></p>
      ${language ? `<label class="field"><span>Read aloud in</span>
        <select id="deckTts" class="select">${SPEECH_LANGS.map(([code, name]) => `<option value="${code}">${esc(name)}</option>`).join('')}</select></label>
        <label class="adv-row switch-row"><span>Type the answers</span><input id="deckTypeIn" type="checkbox" class="switch"></label>` : ''}
      ${academic ? `<label class="field"><span>Course code <span class="opt-tag">(optional)</span></span>
        <input id="deckCourse" maxlength="20" placeholder="e.g. BIOL 201" value="${esc(deck?.course || '')}" autocapitalize="characters"></label>
      <label class="field"><span>Exam date <span class="opt-tag">(optional)</span></span>
        <input id="deckExam" type="date" value="${esc(deck?.examDate || '')}"></label>` : ''}
      ${places.length ? `<label class="field"><span>Inside</span>
        <select id="deckParent" class="select"><option value="">Nothing (a top-level deck)</option>${places.map(c => `<option value="${esc(c.id)}" ${c.id === parentNow ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>` : '<input type="hidden" id="deckParent" value="">'}
      ${isNew ? '' : limitsHTML(deck, settings)}
      <div class="field"><span id="colorLabel">Color</span>
        <div class="swatches" role="group" aria-labelledby="colorLabel">
          ${DECK_COLORS.map(c => `<button type="button" class="swatch" style="--c:${c}" data-color="${c}" aria-pressed="${c === color}" aria-label="Color ${c}"></button>`).join('')}
        </div></div>
      ${isNew ? '' : studyOptionsHTML(deck)}
      ${isNew ? '' : audioGroup(`<label class="field"><span>Read aloud in</span>
        <select id="deckTts" class="select">${SPEECH_LANGS.map(([code, name]) => `<option value="${code}" ${(deck.ttsLang || '') === code ? 'selected' : ''}>${esc(code || !parentNow ? name : 'Same as the deck it’s inside')}</option>`).join('')}</select></label>
      <label class="adv-row switch-row" style="border:0;padding:0"><span><b>Read cards aloud automatically</b></span>
        <input id="deckTtsAuto" type="checkbox" class="switch" ${effectiveDeck(decks, deck.id).ttsAuto ? 'checked' : ''}></label>
      <label class="adv-row switch-row" style="border:0;padding:0"><span><b>Play sounds automatically</b></span>
        <input id="deckSoundAuto" type="checkbox" class="switch" ${effectiveDeck(decks, deck.id).soundAuto ? 'checked' : ''}></label>
      <label class="adv-row switch-row" style="border:0;padding:0"><span><b>Type the answers</b></span>
        <input id="deckTypeIn" type="checkbox" class="switch" ${effectiveDeck(decks, deck.id).typeAnswers ? 'checked' : ''}></label>`)}
      <div class="sheet-actions">
        <button class="btn ghost" type="button" id="deckCancel">Cancel</button>
        <button class="btn primary" type="submit">${isNew ? 'Create deck' : 'Save'}</button>
      </div>
    </form>
    ${isNew ? '' : `<div class="sheet-danger" id="dangerZone">
      <button class="btn danger small" type="button" id="deckDelete">Delete deck…</button>
    </div>`}
  `);
  sheet.setAttribute('aria-labelledby', 'sheetTitle');
  // On phones, opening the keyboard straight away hides half the sheet, so only autofocus on new decks.
  if (isNew) $('deckName').focus();

  sheet.querySelectorAll('.swatch').forEach(b => b.addEventListener('click', () => {
    color = b.dataset.color;
    sheet.querySelectorAll('.swatch').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $('deckCancel').addEventListener('click', closeSheet);
  if (!isNew) { wireStudyOptions(deck); wireLimits(); }

  let saving = false;
  $('deckForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('deckName').value.trim();
    for (const f of ['deckName', 'deckExam', 'deckLs', 'deckRs', 'deckMax']) if ($(f)) clearFieldError($(f), $('deckErr'));
    if (!name) { showFieldError($('deckName'), $('deckErr'), 'Give the deck a name.'); return; }
    // A date that was already saved is left alone; a new one is checked (blank clears it).
    const newExam = $('deckExam')?.value || '';
    const examProblem = newExam !== (deck?.examDate || '') ? examDateError(newExam) : '';
    if (examProblem) { showFieldError($('deckExam'), $('deckErr'), examProblem); return; }
    const course = $('deckCourse')?.value.trim() || '';
    const parentId = $('deckParent').value;
    // Read aloud automatically: a subdeck only stores it when it differs from the deck it's inside.
    const auto = !!$('deckTtsAuto')?.checked;
    const ttsAuto = parentId && auto === inherited()?.ttsAuto ? null : auto;
    const soundOn = !!$('deckSoundAuto')?.checked;
    const soundAuto = soundOn === (parentId ? inherited()?.soundAuto : true) ? null : soundOn;      // (nothing stored = the default, on)
    const typeOn = !!$('deckTypeIn')?.checked;
    const typeAnswers = typeOn === (parentId ? !!inherited()?.typeAnswers : false) ? null : typeOn;      // (nothing stored = follow the deck it's inside, else off)
    // Daily limits: null = the Preset, else this deck's own number.
    const { newPerDay, reviewPerDay } = isNew ? {} : readLimits();
    let options = null;
    if (!isNew) {
      const read = readStudyOptions();
      if (read.error) { $('deckOpts').open = true; showFieldError($(read.field), $('deckErr'), read.error); return; }
      options = read;
    }
    if (saving) return;                // a double-click or a second Enter: the first save is already running
    saving = true;
    const saved = isNew
      ? { id: db.newId(), name, course, color, parentId, created: Date.now(), ...(newExam ? { examDate: newExam } : {}),
          ...(language && $('deckTts').value ? { ttsLang: $('deckTts').value } : {}),
          ...(language && typeAnswers !== null ? { typeAnswers } : {}) }
      : { ...deck, name, course, color, parentId, newPerDay, reviewPerDay, options: options.options,
        examDate: $('deckExam')?.value || null, ttsLang: $('deckTts')?.value || '', ttsAuto, soundAuto, typeAnswers };
    // A new exam date (its own, or from the deck it's moved into) brings forward the cards scheduled after it: see
    // commitDeck in exam-sheet.js, which the short "Add exam date" sheet uses too. (A new deck has no cards to move yet.)
    let moved;
    try { ({ moved } = await commitDeck(saved, decks, { isNew })); } catch (err) { saving = false; throw err; }
    closeSheet();
    if (!welcomeGoal) toast(isNew ? `Created “${name}”` : moved ? `Deck saved. ${plural(moved, 'card')} brought forward to before the exam` : 'Deck saved');
    onDone(saved);
  });

  // Deleting is a two-step, in-page confirmation. A deck with subdecks asks what happens to them:
  // delete them too, or move them up a level (into the deck this one is inside, or the top level).
  $('deckDelete')?.addEventListener('click', async () => {
    const tree = [...subtreeIds(decks, deck.id)];
    const subs = tree.length - 1, kids = decks.filter(x => x.parentId === deck.id).length;
    const all = await db.getAll('cards');
    const own = all.filter(c => c.deckId === deck.id).length, total = all.filter(c => tree.includes(c.deckId)).length;
    const up = deck.parentId ? `into “${esc(decks.find(d => d.id === deck.parentId)?.name || '')}”` : 'to the top level';
    $('dangerZone').innerHTML = `
      <div class="confirm" role="alertdialog" aria-labelledby="delMsg">
        <p id="delMsg"><b>Delete “${esc(deck.name)}”?</b><br>${subs
          ? `It has ${plural(subs, 'subdeck')}. Deleting everything removes ${plural(total, 'card')} and all their review history; keeping the subdecks removes this deck's own ${plural(own, 'card')} and moves ${kids === 1 ? 'its subdeck' : `its ${kids} subdecks`} ${up}.`
          : `This removes ${plural(own, 'card')} and all their review history.`} You can undo this for a few seconds.</p>
        <p class="del-copy"><button class="btn ghost small" type="button" id="delCopy">Save a copy first</button> <span class="note">The copy is a spreadsheet: text and tags only.</span></p>
        <div class="sheet-actions">
          <button class="btn ghost" type="button" id="delNo">Keep it</button>
          ${subs ? '<button class="btn danger" type="button" id="delKeep">Delete, keep subdecks</button>' : ''}
          <button class="btn danger solid" type="button" id="delYes">${subs ? 'Delete everything' : 'Delete deck'}</button>
        </div>
      </div>`;
    $('delNo').focus();
    $('delNo').addEventListener('click', () => { closeSheet(); openDeckEditor(deck, onDone); });
    // A spreadsheet of the whole deck (subdecks too, so it covers both delete choices) saved before anything is removed.
    $('delCopy').addEventListener('click', async () => {
      const b = $('delCopy');
      try {
        const ex = await import('./export.js');
        const cards = ex.cardsForExport(deck, decks, all.filter(c => tree.includes(c.deckId)));
        ex.download(new Blob([ex.toCSV(cards)], { type: 'text/csv;charset=utf-8' }), ex.fileName(deck.name, 'csv'));
        b.textContent = 'Copy downloaded'; b.disabled = true; $('delNo').focus();
        toast('Copy downloaded');
      } catch { toast('Could not save a copy'); }
    });
    // Undo puts back every deck, card, schedule and review that the delete removed, and any subdeck that was moved up (db.restoreSnapshot).
    // It is also kept in Recently deleted (js/trash.js); `moved` are the subdecks that were only moved up (kept apart as "before" rows).
    const done = (snap, moved = []) => {
      closeSheet();
      db.holdMedia();
      const kept = keepDeleted(snap, { kind: 'deck', title: deck.name, deckId: deck.id, before: { decks: moved } });
      toast(`Deleted “${deck.name}”`, undoOpts(async () => {
        await db.restoreSnapshot(snap);
        forgetLater(kept);
        toast(`Restored “${deck.name}”`);
        drawSidebar();
        navGo(`#/deck/${deck.id}`);          // (the screen that opened the editor may be gone by now: show the deck itself)
      }));
      drawSidebar(); onDone('deleted');
    };
    $('delYes').addEventListener('click', async () => {
      done(await db.deleteDecks(tree));
    });
    $('delKeep')?.addEventListener('click', async () => {
      const moved = decks.filter(x => x.parentId === deck.id);
      const snap = await db.deleteDecks([deck.id], { moved: moved.map(d => ({ ...d, parentId: deck.parentId || '' })) });
      snap.decks.push(...moved);          // the subdecks as they were, so Undo puts them back inside
      done(snap, moved);
    });
  });
}
