// The Practice test setup sheet: what to be tested on, how many questions, which kinds, the time limit and the order.
// Opened from the deck page, Today's exam card (a "mock exam" in exam week) and the exam line. The test itself is mock-exam.js; the rules are
// mock-exam-logic.js. The last choices are remembered per deck, and the last few results show here so progress is visible.

import * as db from './db.js';
import { isHidden } from './card-checks.js';
import { chainMap, subtreeIds, deckChoices, deckPath, effectiveDeck } from './deck-tree.js';
import { loneIds, unpaired } from './reverse.js';
import { plainText } from './format.js';
import { recallAt, examInfo, countdown } from './exam.js';
import { groupTags, prepareSteps, unpackKinds } from './test-options.js';
import { personalW20 } from './sched-settings.js';
import {
  recentMisses, COUNTS, DEFAULT_CFG, defaultKinds, MAX_QUESTIONS, LIMITS, KINDS, ORDERS, cleanCfg, cleanPrefs, tagChoices, askable, buildTest, newRun, newState, recentResults, cleanHistory, clock
} from './mock-exam-logic.js';
import * as store from './mock-exam-store.js';
import { saveRun, inProgress, clearSaved, savePrefs } from './mock-exam-store.js';
import { go as navGo } from './nav.js';
import { openSheet, closeSheet, esc, plural, toast, $, icon, foldOpen, saveFold } from './ui.js';
import { playCountsAsReviews } from './autograde.js';
import { helpLink } from './help.js';

// The cards a test can use: visible cards (no suspended or buried ones), as plain text like Play, a card whose reverse partner is
// gone asked as an ordinary card.
// Most imported terms have no markup. Keep the original for furigana.
const displayText = s => typeof s === 'string' && !/[*$《\r\n]|^\s*[-•]\s/.test(s) ? s : plainText(s);
const playCopy = c => ({ ...c, front: displayText(c.front), back: displayText(c.back),
  ...(c.front?.includes('《') ? { rawFront: c.front } : {}),
  ...(c.back?.includes('《') ? { rawBack: c.back } : {}) });
async function load() {
  // Setup needs no review logs, quotas or review queue. Shared card records stay read-only.
  const [settings, decks, allCards] = await Promise.all([
    db.getSettings(), db.getDecks(), db.getAllCached('cards', { shared: true })
  ]);
  const now = Date.now();
  decks.sort((a, b) => a.created - b.created);
  return { data: { settings, decks }, allCards, generation: db.cardsGeneration(), cards: allCards.filter(c => !isHidden(c, now)), lone: loneIds(allCards) };
}
function* prepareDeck(cards, lone) {
  const pool = [];
  let seen = 0;
  for (const c of cards) {
    pool.push(playCopy(lone.has(c.id) ? unpaired(c) : c));
    if (++seen % 128 === 0) yield;
  }
  return pool;
}

// Return to the task queue so input and paint can run between batches.
// A chain of priority continuations can starve other pending tasks.
const breathe = () => new Promise(resolve => setTimeout(resolve, 0));
async function runSteps(steps, active) {
  let since = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - since < 10) continue;
    await breathe();
    if (!active()) return null;
    since = performance.now();
  }
}

// Only the last large deck is cached. The database replaces the shared
// array on edits. Compare visible records too for expired buries and moves.
let cache = new WeakMap();
const usesOptions = cfg => cfg.kinds.some(k => k === 'mc' || k === 'tf');

async function backgroundKinds(pool, active) {
  let worker, timer, watch;
  try {
    worker = new Worker(new URL('./mock-exam-worker.js', import.meta.url), { type: 'module' });
    const reply = new Promise(resolve => {
      worker.onerror = e => { e.preventDefault(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      worker.onmessage = e => resolve(e.data);
      timer = setTimeout(() => resolve(null), 30000);
      watch = setInterval(() => { if (!active()) resolve(null); }, 50);
    });
    let since = performance.now();
    for (let i = 0; i < pool.length; i += 512) {
      worker.postMessage(pool.slice(i, i + 512));
      if (performance.now() - since >= 8) {
        await breathe();
        if (!active()) return null;
        since = performance.now();
      }
    }
    worker.postMessage(null);
    const groups = await runSteps(groupTags(pool), active);
    if (!groups) return null;
    const bytes = await reply;
    if (active() && bytes instanceof Uint8Array && bytes.length === pool.length) return unpackKinds(pool, bytes, groups);
  } catch { /* Workers or structured cloning unavailable. Use the batched builder. */ }
  finally { worker?.terminate(); clearTimeout(timer); clearInterval(watch); }
  return null;
}

async function preparePool(loaded, id, active, cfg) {
  const inside = subtreeIds(loaded.data.decks, id);
  const source = loaded.cards.filter(c => inside.has(c.deckId));
  const cached = cache.get(loaded.allCards);
  if (cached && cached.generation === loaded.generation && cached.source.length === source.length &&
      source.every((c, i) => c === cached.source[i])) return cached.prepared;
  const pool = await runSteps(prepareDeck(source, loaded.lone), active);
  if (!pool || !active()) return null;
  const large = pool.length >= 3000;
  let prepared;
  if (large && !usesOptions(cfg) && typeof Worker !== 'undefined') prepared = await backgroundKinds(pool, active);
  if (!active()) return null;
  prepared ||= await runSteps(prepareSteps(pool), active);
  if (large && prepared && active()) {
    cache = new WeakMap();
    cache.set(loaded.allCards, { source, generation: loaded.generation, prepared });
  }
  return prepared;
}

// Build a test for the deck and start it: saved (so a reload resumes it) and then shown at #/test/<deck>.
// Returns false (with a message) when no question fits the choices.
export async function beginTest(deckId, cfgIn, { stay = false, data: loaded = null, prepared, expected = store.savedRunId(), active = () => true, replacing = null } = {}) {
  loaded ||= await load();
  const { data } = loaded;
  // "Count answers as reviews" is one setting for Play and tests (Settings → Study); a test follows it, not its own saved copy.
  const cfg = cleanCfg({ ...cfgIn, counts: playCountsAsReviews(data.settings) });
  prepared ||= await preparePool(loaded, deckId, active, cfg);
  if (!prepared || !active()) return false;
  const { finishSavedTest } = await import('./mock-exam.js');
  if (!replacing) await finishSavedTest();          // (this test takes the place of the last one)
  // The user may have turned on generated options after the sheet opened.
  if (!prepared.dirs && usesOptions(cfg)) {
    prepared = await runSteps(prepareSteps(prepared.cards, prepared.groups), active);
    if (!prepared || !active()) return false;
  }
  const now = Date.now(), w20 = personalW20(data.settings);
  const states = cfg.order !== 'random' ? await db.getAllCached('cardStates', { shared: true }) : [];
  if (!active()) return false;
  const statesById = new Map();
  for (const state of states) statesById.set(state.cardId, state);
  const stateOf = c => statesById.get(c.id);
  const { questions } = buildTest(prepared.cards, cfg, {
    prepared, ...(cfg.order === 'adaptive' ? store.adaptiveSignals(deckId) : { recent: recentMisses(store.loadSaved(), deckId) }),
    recallOf: c => { const st = stateOf(c); return st && st.state !== 0 ? recallAt(st, now, w20) : null; },
    lapsesOf: c => stateOf(c)?.lapses || 0
  });
  if (!questions.length) { toast('No questions fit these choices'); return false; }
  // The last await must precede the ownership check and the synchronous save.
  // A cancel or another tab's answer during the settings write must win.
  try { await savePrefs(deckId, cfg); }
  catch { toast('Could not remember these settings for next time.'); }
  if (!active()) return false;
  const changed = copy => {
    if (store.savedRunId() === expected && (!copy || store.currentCopy(copy))) return false;
    toast('The saved test changed. Reopen Practice test to continue.');
    return true;
  };
  if (changed(replacing)) return false;
  if (replacing?.marking) {                  // the marks already given still count: save them while the old test is still there
    const marked = await saveMarks();
    if (marked === false || !active() || changed(marked?.state)) return false;
  }
  const started = Date.now();
  const run = newRun(cfg, questions, deckId, started);
  saveRun(run, newState(run, started));
  if (!store.persistent) toast('This browser blocks storage, so a reload would end this test.', { ms: 5000 });
  if (!stay) navGo(`#/test/${encodeURIComponent(deckId)}`);
  return true;
}

// A half-marked test is given up: with answers counting as reviews, the ones already decided are saved, the last mark too.
// false: that failed, so the test must stay.
async function saveMarks() {
  try { return await (await import('./mock-exam.js')).finishSavedTest({ giveUp: true }); }
  catch (err) {
    console.error('Could not save answers', err);
    toast('Couldn’t save your marks, so the test is kept. Your device may be out of space.', { ms: 5000 });
    return false;
  }
}

// The setup sheet for a deck. mock: opened as a mock exam (exam week). onStart: what to do after a test was built, instead of going to it.
export async function openTestSheet(deckId, { mock = false, onStart = null } = {}) {
  const route = location.hash;
  const loaded = await load();
  if (route !== location.hash) return;
  const { data, cards } = loaded;
  const choices = deckChoices(data.decks);
  if (!choices.length) { toast('Add a deck first'); return; }
  const prefs = cleanPrefs(data.settings.testPrefs);
  const history = cleanHistory(data.settings.testHistory);
  const chains = chainMap(data.decks), sizes = new Map();
  for (const c of cards) for (const key of chains.get(c.deckId) || []) sizes.set(key, (sizes.get(key) || 0) + 1);
  let prepared, preparedId, lastFilter, lastPool;
  let id = choices.some(d => d.id === deckId) ? deckId : (choices.find(d => sizes.get(d.id) || 0) || choices[0]).id;
  let cfg = cleanCfg(prefs[id]), fresh = !prefs[id];       // fresh: no choices saved for this deck yet, so it starts on the deck's own default types
  let pool = [], tags = [], perKind = {}, startKinds = DEFAULT_CFG.kinds;      // startKinds: the types this deck starts on
  let customOpen = foldOpen('test-custom');       // what the person chose (saved); a setup that is not the default also shows the fold, without saving that

  const prepare = async () => {
    lastFilter = null;
    if (id !== preparedId) {
      const chosen = id;
      const form = $('sheet').open ? $('ptForm') : null;
      let status;
      if (sizes.get(id) >= 1000) {
        openSheet(`<h2 id="sheetTitle">${mock ? 'Mock exam' : 'Practice test'}</h2>
          <p id="ptPreparing" role="status">Preparing ${plural(sizes.get(id), 'card')}…</p>
          <div class="sheet-actions"><button type="button" class="btn ghost" id="ptStop">Cancel</button></div>`);
        status = $('ptPreparing');
        $('ptStop').addEventListener('click', closeSheet);
        await breathe();
      }
      const target = status || form;
      const active = () => id === chosen && location.hash === route && (!target || (target.isConnected && $('sheet').open));
      if (!active()) return false;
      const next = await preparePool(loaded, chosen, active, cfg);
      if (!next || !active()) return false;
      prepared = next;
      preparedId = chosen;
      pool = prepared.cards;
      prepared.choices ??= tagChoices(pool, Infinity, prepared.groups, true);
      tags = prepared.choices;
    }
    cfg.tags = cfg.tags.filter(t => prepared.groups.has(t));
    // Which question types the deck can make at all (true or false and multiple choice need 4 different answers).
    perKind = prepared.counts;
    startKinds = prepared.startKinds ??= defaultKinds(prepared.kinds);
    // An unavailable saved format falls back to the default types. Choosing
    // a format with generated alternatives always requires an explicit opt-in.
    if (fresh || !cfg.kinds.some(k => perKind[k])) cfg.kinds = [...startKinds];
    fresh = false;
    return true;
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
      else if (matches.length <= limit && (!query || t.tag.includes(query) || t.label.includes(query))) matches.push(t);
      if (matches.length > limit && picked.length === selected.size) break;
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

  const draw = async () => {
    if (!(await prepare())) return;
    const saved = inProgress();
    const recent = recentResults(history, id, 4);
    const exam = examInfo(effectiveDeck(data.decks, id));
    // Choices inside Customise that differ from the default: the fold shows by itself, so a changed filter is never hidden.
    const nonDefault = cfg.tags.length > 0 || cfg.limit !== DEFAULT_CFG.limit || cfg.order !== DEFAULT_CFG.order || Object.keys(KINDS).some(k => perKind[k] && cfg.kinds.includes(k) !== startKinds.includes(k));
    const shown = customOpen || nonDefault || !cfg.kinds.some(k => perKind[k]);
    const radio = (name, value, label, checked, extra = '') =>
      `<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''} ${extra}><span>${label}</span></label>`;
    openSheet(`
      <h2 id="sheetTitle">${mock ? 'Mock exam' : 'Practice test'}</h2>
      <form class="sheet-in pt-form" id="ptForm" style="padding:0" novalidate>
        ${mock && exam ? `<p class="note" style="margin:0">${esc(countdown(exam))}</p>` : ''}
        ${saved ? `<div class="pt-resume" role="group" aria-label="Test in progress">
          <p><b>A test is in progress</b> (${esc(deckPath(data.decks, saved.run.deckId))}, ${store.progressLabel(saved)}). Starting a new one replaces it.</p>
          <div class="pt-resume-b"><button class="btn primary small" type="button" id="ptResume">${saved.state.marking ? 'Resume marking' : 'Resume'}</button><button class="btn ghost small" type="button" id="ptDiscard">Discard</button></div></div>` : ''}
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
    wire(saved);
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
    $('ptSummary').textContent = [mode, cfg.order === 'adaptive' ? ORDERS.adaptive : '', cfg.limit ? cfg.limit + ' min' : 'Untimed'].filter(Boolean).join(' · ');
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

  // Keep the form mounted while asking so Cancel preserves custom inputs and filters.
  const confirmLoss = (saved, replace, action) => {
    const form = $('ptForm'), foot = form.closest('dialog').querySelector('.sheet-foot');
    const opener = document.activeElement;
    const ask = document.createElement('div');
    ask.className = 'confirm';
    ask.setAttribute('role', 'alertdialog');
    ask.setAttribute('aria-labelledby', 'ptLossTitle');
    ask.innerHTML = `<p id="ptLossTitle"><b>${replace ? 'Replace' : 'Discard'} your unfinished test?</b>
      ${esc(deckPath(data.decks, saved.run.deckId))} · ${store.progressLabel(saved)}. ${saved.state.marking ? 'It will get no score.' : 'Your answers will be lost.'}</p>
      <div class="pt-resume-b"><button type="button" class="btn ghost" id="ptKeep">Cancel</button>
      <button type="button" class="btn primary" id="ptConfirm">${replace ? 'Replace test' : 'Discard test'}</button></div>`;
    form.before(ask);
    form.hidden = foot.hidden = true;
    const restore = () => {
      ask.remove();
      form.hidden = foot.hidden = false;
      opener?.focus();
    };
    $('ptKeep').addEventListener('click', restore);
    $('ptConfirm').addEventListener('click', () => {
      restore();
      if (store.currentCopy(saved.state)) action();
      else { toast('The saved test changed. Check it before continuing.'); draw(); }
    });
    $('ptKeep').focus();
  };

  const wire = saved => {
    $('ptDeck').addEventListener('change', async e => { id = e.target.value; cfg = cleanCfg(prefs[id]); fresh = !prefs[id]; await draw(); $('ptDeck')?.focus(); });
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
    $('ptResume')?.addEventListener('click', () => {
      const s = inProgress();
      if (s?.run.id !== saved.run.id) { draw(); return; }
      closeSheet();
      if (onStart) onStart(s.run.deckId);
      else navGo(`#/test/${encodeURIComponent(s.run.deckId)}`);
    });
    $('ptDiscard')?.addEventListener('click', () => {
      const latest = inProgress();
      if (latest?.run.id !== saved.run.id) { draw(); return; }
      confirmLoss(latest, false, async () => {
        const form = $('ptForm');
        form.inert = true;
        const kept = latest.state.marking && await saveMarks() === false;
        if (!kept && store.savedRunId() === latest.run.id) clearSaved();
        form.inert = false;
        if (form.isConnected && $('sheet').open && location.hash === route) draw();      // (the sheet may have been closed meanwhile)
      });
    });
    $('ptForm').addEventListener('submit', e => {
      e.preventDefault();
      if ($('ptStart').disabled || !$('ptForm').reportValidity()) return;
      read();
      const latest = inProgress();
      if (latest?.run.id !== saved?.run.id) { draw(); return; }
      const start = async () => {
        // Building choices can take several frames. Keep Cancel available in the
        // separate sheet footer, but freeze the submitted settings until we finish.
        const button = $('ptStart'), form = $('ptForm');
        const active = () => button.isConnected && $('sheet').open && location.hash === route;
        button.disabled = form.inert = true;
        form.setAttribute('aria-busy', 'true');
        prefs[id] = cfg;
        try {
          if (!await beginTest(id, cfg, { stay: !!onStart, data: loaded, prepared, replacing: latest?.state, active })) return;
        } catch {
          toast('Could not start the test. Please try again.');
          return;
        } finally {
          button.disabled = form.inert = false;
          form.removeAttribute('aria-busy');
        }
        closeSheet();
        onStart?.(id);
      };
      if (latest && (latest.state.marking || latest.state.answers.some(a => a !== null) || latest.state.flags.some(Boolean))) {
        confirmLoss(latest, true, start);
      } else start();
    });
  };

  await draw();
}
