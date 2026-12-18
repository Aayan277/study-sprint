// The Practice test setup sheet: what to be tested on, how many questions, which kinds, the time limit and the order.
// Opened from the deck page, Today's exam card (a "mock exam" in exam week) and the exam line. The test itself is mock-exam.js; the rules are
// mock-exam-logic.js. The last choices are remembered per deck, and the last few results show here so progress is visible.

import * as db from './db.js';
import { isHidden } from './card-checks.js';
import { chainMap, subtreeIds, deckChoices, deckPath, effectiveDeck } from './deck-tree.js';
import { loneIds, unpaired } from './reverse.js';
import { plainText } from './format.js';
import { recallAt, examInfo, countdown } from './exam.js';
import { personalW20 } from './sched-settings.js';
import {
  recentMisses, COUNTS, DEFAULT_CFG, MAX_QUESTIONS, LIMITS, KINDS, ORDERS, cleanCfg, cleanPrefs, tagChoices, prepareTest, askable, buildTest, newRun, newState, recentResults, cleanHistory, clock
} from './mock-exam-logic.js';
import * as store from './mock-exam-store.js';
import { saveRun, inProgress, clearSaved, savePrefs } from './mock-exam-store.js';
import { go as navGo } from './nav.js';
import { openSheet, closeSheet, esc, plural, toast, $, icon, foldOpen, saveFold } from './ui.js';
import { playCountsAsReviews } from './autograde.js';
import { helpLink } from './help.js';

// The cards a test can use: visible cards (no suspended or buried ones), as plain text like Play, a card whose reverse partner is
// gone asked as an ordinary card.
const playCopy = c => ({ ...c, front: plainText(c.front), back: plainText(c.back), rawFront: c.front, rawBack: c.back });
async function load() {
  // Setup needs no review logs, quotas or review queue. Shared card records stay read-only.
  const [settings, decks, allCards] = await Promise.all([
    db.getSettings(), db.getDecks(), db.getAllCached('cards', { shared: true })
  ]);
  const now = Date.now();
  decks.sort((a, b) => a.created - b.created);
  return { data: { settings, decks }, cards: allCards.filter(c => !isHidden(c, now)), lone: loneIds(allCards) };
}
function poolFor({ data, cards, lone }, deckId) {
  const inside = subtreeIds(data.decks, deckId);
  return cards.filter(c => inside.has(c.deckId)).map(c => playCopy(lone.has(c.id) ? unpaired(c) : c));
}

// Build a test for the deck and start it: saved (so a reload resumes it) and then shown at #/test/<deck>.
// Returns false (with a message) when no question fits the choices.
export async function beginTest(deckId, cfgIn, { stay = false, data: loaded = null, prepared } = {}) {
  loaded ||= await load();
  const { data } = loaded;
  // "Count answers as reviews" is one setting for Play and tests (Settings → Study); a test follows it, not its own saved copy.
  const cfg = cleanCfg({ ...cfgIn, counts: playCountsAsReviews(data.settings) });
  const now = Date.now(), w20 = personalW20(data.settings);
  const states = cfg.order === 'weak' ? await db.getAllCached('cardStates') : [];
  const statesById = new Map(states.map(st => [st.cardId, st]));
  const stateOf = c => statesById.get(c.id);
  const { questions } = buildTest(prepared?.cards || poolFor(loaded, deckId), cfg, {
    prepared, recent: recentMisses(store.loadSaved(), deckId),
    recallOf: c => { const st = stateOf(c); return st && st.state !== 0 ? recallAt(st, now, w20) : null; },
    lapsesOf: c => stateOf(c)?.lapses || 0
  });
  if (!questions.length) { toast('No questions fit these choices'); return false; }
  const run = newRun(cfg, questions, deckId, now);
  saveRun(run, newState(run, now));
  if (!store.persistent) toast('This browser blocks storage, so a reload would end this test.', { ms: 5000 });
  await savePrefs(deckId, cfg);
  if (!stay) navGo(`#/test/${encodeURIComponent(deckId)}`);
  return true;
}

// The setup sheet for a deck. mock: opened as a mock exam (exam week). onStart: what to do after a test was built, instead of going to it.
export async function openTestSheet(deckId, { mock = false, onStart = null } = {}) {
  const loaded = await load();
  const { data, cards } = loaded;
  const choices = deckChoices(data.decks);
  if (!choices.length) { toast('Add a deck first'); return; }
  const prefs = cleanPrefs(data.settings.testPrefs);
  const history = cleanHistory(data.settings.testHistory);
  const chains = chainMap(data.decks), sizes = new Map();
  for (const c of cards) for (const key of chains.get(c.deckId) || []) sizes.set(key, (sizes.get(key) || 0) + 1);
  let prepared, lastFilter, lastPool;
  let id = choices.some(d => d.id === deckId) ? deckId : (choices.find(d => sizes.get(d.id) || 0) || choices[0]).id;
  let cfg = cleanCfg(prefs[id]);
  let pool = [], tags = [], perKind = {};
  let customOpen = foldOpen('test-custom');       // what the person chose (saved); a setup that is not the default also shows the fold, without saving that

  const prepare = () => {
    lastFilter = null;
    pool = poolFor(loaded, id);
    prepared = prepareTest(pool);
    tags = tagChoices(pool, Infinity, prepared.groups, true);
    cfg.tags = cfg.tags.filter(t => prepared.groups.has(t));
    // Which question types the deck can make at all (true or false and multiple choice need 4 different answers).
    perKind = prepared.counts;
    // An unavailable saved format can fall back to written recall. Choosing
    // a format with generated alternatives always requires an explicit opt-in.
    if (!cfg.kinds.some(k => perKind[k])) cfg.kinds = [...DEFAULT_CFG.kinds];
  };

  // Only render a page of matches. Keep the selection in cfg so searching
  // another folder never silently removes a previous selection.
  const showTags = (limit = 12) => {
    const group = $('ptTags');
    if (!group) return;
    const query = $('ptFindTag')?.value.trim().toLowerCase() || '';
    const selected = new Set(cfg.tags);
    const matches = [], picked = [];
    for (const t of tags) {
      if (selected.has(t.tag)) picked.push(t);
      else if (!query || t.tag.includes(query) || t.label.includes(query)) matches.push(t);
    }
    const chip = t => `<button type="button" class="tchip" data-tag="${esc(t.tag)}" aria-pressed="${selected.has(t.tag)}">${esc(t.label)} <small>${t.n}</small></button>`;
    group.innerHTML = [...picked, ...matches.slice(0, limit)].map(chip).join('') +
      (matches.length > limit ? '<button type="button" class="btn ghost small" id="ptMoreTags">Show more</button>' : '') +
      (query && !matches.length && !picked.some(t => t.tag.includes(query)) ? '<span role="status">No matching tags</span>' : '');
    $('ptMoreTags')?.addEventListener('click', () => {
      showTags(limit + 24);
      group.querySelectorAll('[data-tag]')[picked.length + limit]?.focus();
    });
  };

  const draw = () => {
    prepare();
    const saved = inProgress();
    const recent = recentResults(history, id, 4);
    const exam = examInfo(effectiveDeck(data.decks, id));
    // Choices inside Customise that differ from the default: the fold shows by itself, so a changed filter is never hidden.
    const nonDefault = cfg.tags.length > 0 || cfg.limit !== DEFAULT_CFG.limit || cfg.order !== DEFAULT_CFG.order || Object.keys(KINDS).some(k => perKind[k] && cfg.kinds.includes(k) !== DEFAULT_CFG.kinds.includes(k));
    const shown = customOpen || nonDefault || !cfg.kinds.some(k => perKind[k]);
    const radio = (name, value, label, checked, extra = '') =>
      `<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''} ${extra}><span>${label}</span></label>`;
    openSheet(`
      <h2 id="sheetTitle">${mock ? 'Mock exam' : 'Practice test'}</h2>
      <form class="sheet-in pt-form" id="ptForm" style="padding:0" novalidate>
        ${mock && exam ? `<p class="note" style="margin:0">${esc(countdown(exam))}</p>` : ''}
        ${saved ? `<div class="pt-resume" role="group" aria-label="Test in progress">
          <p><b>A test is in progress</b> (${esc(deckPath(data.decks, saved.run.deckId))}, question ${saved.state.i + 1} of ${saved.run.questions.length}). Starting a new one replaces it.</p>
          <div class="pt-resume-b"><button class="btn primary small" type="button" id="ptResume">Resume</button><button class="btn ghost small" type="button" id="ptDiscard">Discard</button></div></div>` : ''}
        <label class="field"><span>Deck</span>
          <select id="ptDeck" class="select">${choices.map(d => `<option value="${esc(d.id)}" ${d.id === id ? 'selected' : ''}>${esc(d.label)} (${sizes.get(d.id) || 0})</option>`).join('')}</select></label>
        <fieldset><legend>Questions</legend>
          <div class="chips">${COUNTS.map(n => radio('count', n, n === 'all' ? 'All' : n, cfg.count === n)).join('')}
            <input type="number" id="ptCount" class="pt-number num-box" min="1" max="${MAX_QUESTIONS}" placeholder="Custom" aria-label="Custom question count" value="${COUNTS.includes(cfg.count) ? '' : cfg.count}"></div></fieldset>
        <button class="fold-toggle" type="button" id="ptCustomBtn" aria-expanded="${shown}" aria-controls="ptCustomBody">
          <span>Customise</span><small id="ptSummary"></small>${icon('chevron')}</button>
        <div id="ptCustomBody" ${shown ? '' : 'hidden'}>
        ${tags.length > 0 && (tags.length > 1 || tags[0].n < pool.length || cfg.tags.length) ? `<fieldset><legend>Only these tags</legend>
          ${tags.length > 8 ? `<label class="deck-search t-search">${icon('search')}<input type="search" id="ptFindTag" aria-label="Search tags" placeholder="Search tags" autocomplete="off"></label>` : ''}
          <button type="button" class="link" id="ptClearTags" hidden></button>
          <div id="ptTags" class="chips" role="group" aria-label="Narrow by tag"></div></fieldset>` : ''}
        <fieldset><legend>Question types</legend>
          <div class="chips">${Object.entries(KINDS).map(([k, label]) => `<label class="chip"><input type="checkbox" name="kind" value="${k}" ${cfg.kinds.includes(k) && perKind[k] ? 'checked' : ''} ${perKind[k] ? '' : 'disabled'}><span>${label}</span></label>`).join('')}</div>
          <p class="note" id="ptKindNote"></p></fieldset>
        <div class="settings">
          <fieldset><legend>Time limit</legend>
            <div class="chips">${LIMITS.map(m => radio('limit', m, m ? `${m} min` : 'Off', cfg.limit === m)).join('')}
              <input type="number" id="ptMinutes" class="pt-number num-box" min="1" max="600" placeholder="Minutes" aria-label="Custom minutes" value="${LIMITS.includes(cfg.limit) ? '' : cfg.limit}"></div>
            <label class="pt-clock" id="ptClockRow"><input id="ptClock" type="checkbox" ${cfg.continuous ? 'checked' : ''}> Keep timer running if I leave</label></fieldset>
          <fieldset><legend>Order</legend>
            <div class="chips">${Object.entries(ORDERS).map(([k, label]) => radio('order', k, label, cfg.order === k)).join('')}</div></fieldset>
        </div>
        </div>
        <p class="pt-note" id="ptNote" role="status" aria-live="polite"></p>
        <p class="pt-counts" id="ptCountsLine"><b>Counts as reviews: ${playCountsAsReviews(data.settings) ? 'on' : 'off'}</b> ${helpLink('test-counts', '?', 'About counting test answers as reviews')}</p>
        ${recent.length ? `<section class="pt-hist" aria-label="Recent results"><h3>Recent results</h3><ul>${recent.map(r => `<li><span>${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span><b class="mono">${r.pct}%</b><span class="mono">${r.correct}/${r.total}</span>${r.secs ? `<span class="mono">${clock(r.secs * 1000)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
        <div class="sheet-actions"><button class="btn ghost" type="button" id="ptCancel">Cancel</button><button class="btn primary" type="submit" id="ptStart">Start test</button></div>
      </form>`);
    showTags();
    refresh();
    wire();
  };

  // What the choices add up to: the note and the Start button.
  const refresh = () => {
    // Counting eligible cards only depends on the selected formats and tags.
    const key = JSON.stringify([cfg.kinds, cfg.tags]);
    if (key !== lastFilter) {
      lastPool = askable(pool, cfg, prepared);
      lastFilter = key;
    }
    const { able, narrowed } = lastPool;
    // A preset is a preference. Reflect the actual test size on small decks.
    for (const input of $('ptForm').querySelectorAll('input[name=count]')) {
      input.closest('label').classList.toggle('pt-over', input.value !== 'all' && +input.value > able.length && !input.checked);
    }
    const n = cfg.count === 'all' ? Math.min(able.length, MAX_QUESTIONS) : Math.min(cfg.count, able.length, MAX_QUESTIONS);
    $('ptClockRow').hidden = !cfg.limit;
    if (!cfg.limit) $('ptClock').checked = false;
    const clear = $('ptClearTags');
    if (clear) {
      clear.hidden = !cfg.tags.length;
      clear.textContent = 'Clear selected tags (' + cfg.tags.length + ')';
    }
    const modes = cfg.kinds.filter(k => perKind[k]);
    const skipped = narrowed.length - able.length;
    $('ptNote').textContent = able.length
      ? (skipped ? `${plural(skipped, 'card')} excluded by the selected question types.` : '')
      : !modes.length && (perKind.self || perKind.mc || perKind.tf)
        ? 'No written questions available. Choose Self-marked or another available type.'
        : 'No cards fit these choices. Try another deck, other tags or more question types.';
    $('ptStart').disabled = !able.length || !$('ptCount').validity.valid || !$('ptMinutes').validity.valid;
    if (!$('ptCount').validity.valid) $('ptNote').textContent = `Choose 1 to ${MAX_QUESTIONS} questions.`;
    else if (!$('ptMinutes').validity.valid) $('ptNote').textContent = 'Choose 1 to 600 whole minutes.';
    $('ptStart').textContent = n ? `Start test · ${plural(n, 'question')}` : 'Start test';
    const mode = !modes.length ? 'Choose a type' : modes.length === 1 ? KINDS[modes[0]]
      : modes.includes('self') || modes.includes('mc') || modes.includes('tf') ? 'Mixed' : 'Written';
    $('ptSummary').textContent = [mode, cfg.limit ? cfg.limit + ' min' : 'Untimed'].filter(Boolean).join(' · ');
    const off = !perKind.mc && !perKind.tf && !!modes.length && !modes.includes('self');
    $('ptKindNote').textContent = off ? 'No suitable answer choices. Try a deck with four or more distinct answers.' : '';
    $('ptKindNote').hidden = !off;
  };

  const read = () => {
    const f = $('ptForm');
    const checked = [...f.querySelectorAll('input[name=kind]:checked')].map(i => i.value);
    const kinds = checked.length ? [...checked, ...cfg.kinds.filter(k => !perKind[k])] : [];
    const get = name => {
      const custom = { count: 'ptCount', limit: 'ptMinutes' }[name];
      return (custom && $(custom).value) || f.querySelector(`input[name=${name}]:checked`)?.value;
    };
    cfg = cleanCfg({
      count: get('count') === 'all' ? 'all' : +get('count'), kinds: kinds.length ? kinds : cfg.kinds, limit: +get('limit'), order: get('order'),
      continuous: $('ptClock').checked, counts: cfg.counts, tags: cfg.tags
    });
    if (!checked.length) f.querySelectorAll('input[name=kind]').forEach(i => { i.checked = cfg.kinds.includes(i.value) && !i.disabled; });       // at least one stays on
  };

  const wire = () => {
    $('ptDeck').addEventListener('change', e => { id = e.target.value; cfg = cleanCfg(prefs[id]); draw(); $('ptDeck').focus(); });
    for (const [name, field] of [['count', $('ptCount')], ['limit', $('ptMinutes')]]) {
      const radios = [...$('ptForm').querySelectorAll(`input[name=${name}]`)];
      field.addEventListener('input', () => {
        radios.forEach(r => { r.checked = !field.value && +r.value === DEFAULT_CFG[name]; });
        read();
        refresh();
      });
      radios.forEach(r => r.addEventListener('change', () => { field.value = ''; }));
    }
    $('ptForm').addEventListener('change', e => {
      if (e.target.id === 'ptDeck') return;
      read();
      refresh();
    });
    $('ptClearTags')?.addEventListener('click', () => {
      cfg.tags = [];
      if ($('ptFindTag')) $('ptFindTag').value = '';
      showTags();
      refresh();
      ($('ptFindTag') || $('ptTags').querySelector('button'))?.focus();
    });
    $('ptFindTag')?.addEventListener('input', () => showTags());
    $('ptFindTag')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); });
    $('ptForm').addEventListener('click', e => {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      const tag = b.dataset.tag;
      const on = cfg.tags.includes(tag);
      if (!on && cfg.tags.length >= 50) { toast('Choose up to 50 tags'); return; }
      cfg.tags = on ? cfg.tags.filter(t => t !== tag) : [...cfg.tags, tag];
      b.setAttribute('aria-pressed', String(!on));
      read(); refresh();
    });
    $('ptCustomBtn').addEventListener('click', () => {
      customOpen = $('ptCustomBtn').getAttribute('aria-expanded') !== 'true';      // from what is showing now
      $('ptCustomBtn').setAttribute('aria-expanded', String(customOpen));
      $('ptCustomBody').hidden = !customOpen;
      saveFold('test-custom', customOpen);
    });
    $('ptCancel').addEventListener('click', closeSheet);
    $('ptResume')?.addEventListener('click', () => { const s = inProgress(); closeSheet(); if (s) navGo(`#/test/${encodeURIComponent(s.run.deckId)}`); });
    $('ptDiscard')?.addEventListener('click', () => { clearSaved(); draw(); });
    $('ptForm').addEventListener('submit', async e => {
      e.preventDefault();
      if ($('ptStart').disabled || !$('ptForm').reportValidity()) return;
      read();
      $('ptStart').disabled = true;
      prefs[id] = cfg;
      const started = await beginTest(id, cfg, { stay: !!onStart, data: loaded, prepared });
      if (!started) { $('ptStart').disabled = false; return; }
      closeSheet();
      onStart?.(id);
    });
  };

  draw();
}
