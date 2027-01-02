// Settings → Advanced scheduling → Own model. Loaded only when that section is opened for the first time (js/settings.js), so
// nobody who never opens it downloads any Own code. Labels and numbers only: the explanation lives in js/help.js ("own-model").
// Errors, the stopped-worker warning and the data-loss confirm are the only sentences.
import { esc, toast } from './ui.js';
import { helpLink } from './help.js';
import { trustAvailable } from './own-trust.js';

const num = n => Number(n).toLocaleString('en');
const pct = x => (x === null || x === undefined ? '–' : (x * 100).toFixed(1) + '%');
const rate1 = x => (x === null || x === undefined ? '–' : x.toFixed(2));
const signed = x => (x < 0 ? '−' : '') + Math.abs(x).toFixed(3);
const POLL_MS = 1500;
const EMPTY = { cards: 0, reviews: 0, passRate: null, perCardWeek: null };

// The model's own safety words are plain: nothing to translate. The one place numbers are read from the verdict.
function verdictHTML(st) {
  const v = st.verdict;
  if (v && (v.status === 'better' || v.status === 'not')) {
    const label = v.status === 'better' ? 'Better' : 'Not better';
    return `<span class="badge own-badge ${v.status === 'better' ? 'better' : ''}">${label}</span>
      <span class="own-nums mono">${signed(v.meanDiff)} (${signed(v.lo)} to ${signed(v.hi)})</span>`;
  }
  const need = (v && v.need) || { scored: { have: st.scored || 0, need: st.minScored || 1000 }, live: { have: st.records || 0, need: 300 }, days: null };
  // each count has its name for a screen reader (hidden words), so "1,200 of 1,000" is not just numbers
  const part = (n, name, unit = '') => `<span>${num(n.have)} of ${num(n.need)}${unit}<span class="sr-only"> ${name}</span></span>`;
  const parts = [part(need.scored, 'scored reviews'), part(need.live, 'reviews made while watching')];
  if (need.days) parts.push(part(need.days, 'of watching', ' days'));
  return `<span class="badge own-badge">Not enough reviews yet</span><span class="own-nums mono">${parts.join(' · ')}</span>`;
}

// Is the memory being built right now (or about to be)? A memory that is simply not loaded yet (nothing has opened it since the page
// loaded) is not building: nothing will change on its own, so nothing is shown and nothing is polled.
const isBuilding = st => !!(st.building || st.rebuildPending || st.memory === 'rebuilding');
const schedLabel = st => {
  if (!st.on) return 'FSRS';
  if (st.paused) return 'FSRS (paused)';
  if (st.scheduler !== 'own' && isBuilding(st)) return 'Building memory…';
  return st.scheduler === 'own' ? 'Own' : 'FSRS';
};

export async function wireOwn(root) {
  if (!root) return;                                // (the screen was left while this code was loading)
  const own = await import('./own-shadow.js');
  const load = await import('./own-load.js');
  root.innerHTML = `<div id="ownMain"></div><p class="err" id="ownErr" role="alert" hidden></p>`;
  const $ = id => root.querySelector('#' + id);
  let st = { loaded: false }, busy = false, timer = 0, confirming = false;
  let gapRule = false;                          // is Time-saving gaps on? (the trust test can't run with it)
  let trustOk = false, results = null;           // can the trust test run (FSRS-6 at 90%), and its table

  const setError = msg => { const e = $('ownErr'); e.textContent = msg || ''; e.hidden = !msg; };
  const stopPoll = () => { clearTimeout(timer); timer = 0; };
  const poll = () => {
    stopPoll();
    if (!root.isConnected || !st.loaded || !st.on || !isBuilding(st)) return;
    timer = setTimeout(async () => { await refresh(); }, POLL_MS);
  };

  let inflight = Promise.resolve();
  const refresh = focusId => (inflight = inflight.then(() => doRefresh(focusId)));
  async function doRefresh(focusId) {
    if (!root.isConnected) return;
    try {
      st = await own.ownStatus();
      if (st.workerFailed && !$('ownErr').textContent) setError('Own stopped working, so FSRS is scheduling your reviews.');
    } catch (err) {
      console.warn('Own model:', (err && err.message) || err);
      st = { loaded: false };
      setError('Couldn’t read the Own model. FSRS is scheduling your reviews.');
    }
    await readTrust();
    if (!root.isConnected) return;                    // (the screen was left while that was read)
    draw(focusId);
    poll();
  }

  // Is the trust test possible with the current scheduling settings, and what do its results say so far?
  async function readTrust() {
    trustOk = false; gapRule = false; results = null;
    if (!st.loaded) return;
    try {
      const db = await import('./db.js'), tree = await import('./deck-tree.js');
      const [settings, decks] = await Promise.all([db.getSettings(), db.getDecks()]);
      gapRule = settings.gapRule === true;
      trustOk = trustAvailable(settings, decks.map(d => tree.effectiveDeck(decks, d.id)).filter(Boolean));
      if (st.trustSince != null) results = await own.ownTrustResults({ since: st.trustSince, until: st.trustUntil });
    } catch (err) { console.warn('Own model:', (err && err.message) || err); }
  }

  const armRow = (name, a) => `<tr><th scope="row">${name}</th><td>${num(a.cards)}</td><td>${num(a.reviews)}</td><td>${pct(a.passRate)}</td><td>${rate1(a.perCardWeek)}</td></tr>`;
  const trustHTML = () => `
      <label class="adv-row switch-row"><span><b id="ownTrustLbl">Trust test</b> ${helpLink('own-trust-test', '?', 'About the trust test')}</span>
        <input id="ownTrust" type="checkbox" class="switch" aria-labelledby="ownTrustLbl" ${st.trustTest ? 'checked' : ''} ${(st.trustTest || (st.on && trustOk)) && !busy ? '' : 'disabled'}></label>
      ${st.trustTest && !trustOk ? '<p class="err own-lock" id="ownTrustWarn">Needs FSRS-6 at 90% desired retention' + (gapRule ? ', with Time-saving gaps off' : '') + '.</p>' : ''}
      ${st.trustTest || st.trustSince != null ? `
      <div class="adv-row"><b>Trust test results</b>
        <div class="rc-table-wrap"><table class="rc-table" id="ownTrustTable"><caption class="sr-only">Trust test results by group</caption>
          <thead><tr><th scope="col"><span class="sr-only">Group</span></th><th scope="col">Cards</th><th scope="col">Reviews</th><th scope="col">Pass rate</th><th scope="col">Reviews per card per week</th></tr></thead>
          <tbody>${armRow('Trust rule', results ? results.trust : EMPTY)}${armRow('FSRS-6', results ? results.fsrs : EMPTY)}</tbody></table></div>
        <div class="own-line"><b>Days running</b><span class="own-nums mono" id="ownTrustDays">${results ? results.days.toFixed(1) : '0.0'}</span></div></div>` : ''}`;

  function draw(focusId) {
    const keep = focusId || (root.contains(document.activeElement) ? document.activeElement.id : '');
    const L = st.loaded;
    $('ownMain').innerHTML = `
      <div class="adv-row"><b id="ownFileLbl">Model file</b> ${helpLink('own-model', '?', 'About the Own model')}
        <div class="own-line">
          <button class="btn ghost small" type="button" id="ownLoad" ${busy ? 'disabled' : ''}>Load model file…</button>
          <input type="file" id="ownFile" accept=".own" hidden tabindex="-1" aria-label="Model file">
          ${L ? `<span class="own-name mono" id="ownName">${esc(st.name)} · ${esc(st.shortSha)}</span>` : ''}
        </div></div>
      <label class="adv-row switch-row"><span><b>Use my own model</b></span>
        <input id="ownOn" type="checkbox" class="switch" ${st.on ? 'checked' : ''} ${L && !busy ? '' : 'disabled'}></label>
      ${L ? trustHTML() : ''}
      ${L ? `
      <div class="adv-row"><b>Scheduling</b><span class="own-line"><span id="ownSched" role="status">${esc(schedLabel(st))}</span></span>
        ${st.autoLocked ? '<span class="err own-lock" id="ownLocked">Locked on FSRS.</span>' : ''}</div>
      <div class="adv-row"><b>Verdict</b><div class="own-line" id="ownVerdict">${verdictHTML(st)}</div></div>
      <div class="adv-row"><div class="own-line">
        <button class="btn ghost small" type="button" id="ownCheck" ${st.on && !busy ? '' : 'disabled'}>Check now</button>
        <button class="btn danger small" type="button" id="ownRemove" ${busy ? 'disabled' : ''}>Remove model…</button></div>
        <div class="confirm" id="ownConfirm" role="group" aria-labelledby="ownConfirmQ" ${confirming ? '' : 'hidden'}>
          <p id="ownConfirmQ">Delete the model file and Own’s records on this device? Your cards, reviews and due dates stay.</p>
          <div class="sheet-actions"><button class="btn ghost small" type="button" id="ownNo">Cancel</button><button class="btn danger solid small" type="button" id="ownYes">Remove</button></div>
        </div></div>` : ''}`;
    wireRows();
    if (keep && $(keep) && !$(keep).disabled) $(keep).focus({ preventScroll: true });
  }

  const guard = async (fn, failText) => {
    stopPoll(); await inflight;                       // never stop the worker under a status call that is still waiting
    busy = true; draw(); setError('');
    try { await fn(); }
    catch (err) { console.warn('Own model:', (err && err.message) || err); setError(failText); }
    finally { busy = false; }
  };

  function wireRows() {
    $('ownLoad').addEventListener('click', () => $('ownFile').click());
    $('ownFile').addEventListener('change', async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      await guard(async () => {
        const r = await load.loadModelFile(f);
        if (!r.ok) { setError(r.message); return; }
        const wasOn = st.on;
        await own.ownModelChanged();
        toast('Model loaded');
        if (wasOn) own.ownRebuild().catch(err => console.warn('Own model:', (err && err.message) || err));
      }, 'The model file could not be loaded.');
      await refresh('ownLoad');
    });
    $('ownOn').addEventListener('change', async e => {
      const want = e.target.checked;
      await guard(async () => {
        const r = await own.ownSetOn(want);
        if (!r || !r.ok) { setError((r && r.message) || 'Couldn’t change that. Nothing was changed.'); return; }
        toast(want ? 'Own model is watching' : 'Own model off');
      }, 'Couldn’t change that. Nothing was changed.');
      await refresh('ownOn');
    });
    if (!st.loaded) return;
    $('ownTrust').addEventListener('change', async e => {
      const want = e.target.checked;
      await guard(async () => {
        const r = await own.ownSetTrust(want);
        if (!r || !r.ok) { setError((r && r.message) || 'Couldn’t change that. Nothing was changed.'); return; }
        toast(want ? 'Trust test on' : 'Trust test off');
      }, 'Couldn’t change that. Nothing was changed.');
      await refresh('ownTrust');
    });
    $('ownCheck').addEventListener('click', async () => {
      await guard(async () => { await own.ownCheckNow(); }, 'Couldn’t check right now. FSRS is still scheduling your reviews.');
      await refresh('ownCheck');
    });
    $('ownRemove').addEventListener('click', () => { confirming = true; $('ownConfirm').hidden = false; $('ownNo').focus(); });
    $('ownNo').addEventListener('click', () => { confirming = false; $('ownConfirm').hidden = true; $('ownRemove').focus(); });
    $('ownYes').addEventListener('click', async () => {
      confirming = false;
      await guard(async () => {
        const r = await own.ownRemoveAll();
        if (!r || !r.ok) { setError((r && r.message) || 'The model could not be removed.'); return; }
        toast('Own model removed');
      }, 'The model could not be removed.');
      await refresh('ownLoad');
    });
  }

  // Another tab turned Own on or off, loaded or removed the model, or Own switched scheduler: look again at once.
  const again = () => { if (!root.isConnected) { window.removeEventListener('own-changed', again); return; } if (!busy) refresh(); };
  window.addEventListener('own-changed', again);
  await refresh();
}
