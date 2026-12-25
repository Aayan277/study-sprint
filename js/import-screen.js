// The Import screen: paste text, upload a file or load a Google Sheet, check the cards in an
// editable preview, then save them into a deck. The actual format detection lives in import.js.

import * as db from './db.js';
import { parseText, parseBlocks, parseRows, buildCards, hasKeptFields, basicFieldsCut, isComplete, findDuplicates, dupKey, clearDupKeys, sheetsCsvUrl, claudePrompt } from './import.js';
import { optionsSummary, notesToImport, onlyDeck, deckList, replayHistory, subdeckPaths, soundReport, fieldReport, importTally, matchedProgress } from './anki.js';
import { buryUntil } from './browse-logic.js';
import { canReverse, reverseOf } from './reverse.js';
import { indexByGuid, matchRows, rowSlot, slotOf, noteIdMap, applyUpdate, classifyRow, contentSig, MEDIA } from './anki-match.js';
import { clozeCard, withClozeLines, hasClozeLines } from './cloze.js';
import { keepDraft, takeDraft } from './import-draft.js';
import { formatHTML } from './format.js';
import { hasMath } from './math.js';
import { toFractions, occFrontBack, groupsOf, groupIndex, validOcclusion, MAX_HEADER } from './occlusion.js';
import { deckChoices, subtreeIds, effectiveDeck } from './deck-tree.js';
import { deckSchedulerOptions } from './sched-settings.js';
import { examOptions } from './exam.js';
import { DECK_COLORS } from './decks.js';
import { FIRST_REVIEW_KEY } from './onboarding.js';
import { sizeText } from './media.js';
import { $, esc, plural, toast, dismissToast, icon, undoOpts, foldOpen, saveFold, focusIfLost } from './ui.js';
import { replace as navReplace, back as navBack } from './nav.js';
import { sharedKind } from './share-logic.js';
import { readDocument, isDocFile, pagesToText, pagesToMarkdown, textPages, splitParts, docPrompt, charCount, hasText, AI_SITES, MAX_BYTES, tooBigMessage } from './doc-import.js';
import { runKeywordJob } from './keywords-job.js';
import { looksLikeProse } from './reading-cards.js';
import * as RS from './reading-suggest.js';
import { entriesFrom } from './glossary.js';
import { importWarnings, tooBigNotes, splitTooBig, tooLargeNote, cardsWarning, passedCardsWarning } from './quota.js';

// SheetJS reads Excel files. It's big, so it only downloads when someone picks an .xlsx file.
const SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const NEW_DECK = '__new';
const MAX_SHOWN = 300;   // rows drawn in the preview; more than this would make phones sluggish
// The deck the last import went into (this device). It is only offered, first in the list ("Last used: X"): the default is a new deck,
// so a second subject's file doesn't quietly merge into the first one. (An older version kept it under 'study-sprint-import-deck': removed.)
const LAST_DECK = 'study-sprint-import-last';
const lastDeck = () => { try { localStorage.removeItem('study-sprint-import-deck'); return localStorage.getItem(LAST_DECK) || ''; } catch { return ''; } };
const rememberDeck = id => { try { localStorage.setItem(LAST_DECK, id); } catch { /* fine */ } };

// The pasted text is kept for this tab (with how it is read: pages, AI answer, plain cards) while it is on the screen, so Back (or a swipe)
// and then returning to Import finds it again. It goes when the cards are saved or Clear is pressed (js/import-draft.js).
// In suggest mode it also keeps which suggestions were unticked or edited (until the new suggestions are there, what the last draft had).
const saveDraft = text => keepDraft({ text, blocks: S?.blocks, aiMade: S?.aiMade, noCloze: S?.noCloze, suggest: S?.suggest, sug: S?.suggest ? (S.cards.some(c => c.sug) ? RS.changesOf(S.cards) : S.restoreSug) : null });

// Everything the screen is working with.
let S = null;

// arg: a deck id, optionally followed by "/file" to open on the File tab (the first-run start does this).
export async function renderImport(el, arg) {
  const shared = arg === 'share';                // opened by Share → Study Sprint on Android (the service worker saved what was shared)
  const [deckId, firstTab] = shared ? [''] : String(arg || '').split('/');
  const decks = (await db.getDecks()).sort((a, b) => a.created - b.created);
  S = {
    result: null,          // what import.js detected
    cards: [],             // [{ front, back }] as shown in the preview, including any edits
    flags: [],             // duplicate flag per card: 'deck', 'import' or null
    frontCol: 0, backCol: 1,
    // The deck in the address (the import started from that deck's page), otherwise a new deck named after the file.
    deckId: decks.some(d => d.id === deckId) ? deckId : NEW_DECK,
    deckFronts: [],        // fronts already in the chosen deck, for duplicate checks
    deckKeys: new Set(),   // the same fronts folded (dupKey), once per deck choice
    suggestedName: '',     // a deck name taken from the file name
    noCloze: false,        // "Keep {{c1::…}} lines as plain cards" was pressed (until the text changes)
    keepFields: true,      // the "Keep the other fields" switch (Anki notes with more than two fields)
    makeReverse: true,     // the "Make the reverse cards too" switch (notes that work in both directions)
    bringSounds: true,     // the "Bring sounds" switch (Anki imports)
    updateOld: true,       // the "Update the cards you already have" switch (re-importing an Anki deck)
    overwriteEdited: false, // the "overwrite the cards you edited here" switch (off: those are left as they are)
    guidCards: null,       // the saved cards with an Anki guid, once read (undefined while being read; null when this is not an Anki import)
    shownMatches: 0,       // how many saved cards the preview matched at its last refresh: an update only happens when the preview showed it
    index: undefined, indexFor: undefined,          // those cards by identity (anki-match.js indexByGuid), for the chosen deck
    inside: null,          // the chosen deck and its subdecks (ids), or null for a new deck
    freeNote: '',          // "Not enough free space on this device for the sounds…", when the switch started off for that reason
    doc: null,             // the PDF or slides being read: { pages, name, what }
    withNotes: true,       // the "Include speaker notes" switch
    blocks: false,         // the text in the paste box is a PDF's or slides' text: read it as one block per page, not by separators
    aiMade: false,         // the cards come from an AI's answer to the "Make cards with AI" prompt: they get the ai-made tag
    part: 0,               // the part of the material the Copy-and-open buttons copy
    suggest: false,        // "Suggest cards" is on: the text is read for definitions, lists and facts, and the preview shows suggestions to tick
    sugJob: null,          // the job finding the suggestions ({ cancel })
    sugSeq: 0,             // which run is the latest (an older one that finishes late says nothing)
    pasteTimer: 0,         // the wait before pasted text is read again after typing
    sugTimer: 0,           // the wait before suggestions are found again after the text changed
    sugStats: null,        // { words, byKind, total, shown, cut } of the suggestions on the screen
    restoreSug: null,      // changes made to the suggestions, brought back with the draft, to put on the new ones
    filter: 'all'          // what the "Show" box has chosen
  };

  // (The deck the last import went into, if it is still there, comes first.)
  const last = lastDeck(), all = deckChoices(decks);
  const choices = [...all.filter(d => d.id === last), ...all.filter(d => d.id !== last)];
  el.innerHTML = `
    <button class="back" type="button" id="back">‹ ${decks.some(d => d.id === deckId) ? 'Deck' : 'Decks'}</button>
    <div class="screen-head"><div><h1>${document.documentElement.dataset.ui === 'modern' ? 'Import cards' : 'Add cards'}</h1></div></div>

    <section class="section" id="deckSection">
      <label class="field"><span>Add to deck</span>
        <select id="deckSel">
          ${choices.map(d => `<option value="${esc(d.id)}" data-name="${esc(d.label)}" ${d.id === S.deckId ? 'selected' : ''}>${d.id === last ? 'Last used: ' : ''}${esc(d.label)}</option>`).join('')}
          <option value="${NEW_DECK}" ${S.deckId === NEW_DECK ? 'selected' : ''}>+ New deck…</option>
        </select></label>
      <label class="field" id="newNameRow" ${S.deckId === NEW_DECK ? '' : 'hidden'}><span>Name for the new deck</span>
        <input id="newName" maxlength="80" placeholder="e.g. Cell Biology" autocomplete="off"></label>
    </section>

    <div class="seg" role="tablist" aria-label="Where the cards come from">
      <button type="button" role="tab" id="tab-paste" aria-selected="true" aria-controls="pane-paste">Paste</button>
      <button type="button" role="tab" id="tab-file" aria-selected="false" aria-controls="pane-file">File</button>
      <button type="button" role="tab" id="tab-sheet" aria-selected="false" aria-controls="pane-sheet">Google Sheets</button>
    </div>

    <section class="pane" id="pane-paste" role="tabpanel" aria-labelledby="tab-paste">
      <textarea id="pasteBox" rows="8" spellcheck="false" aria-label="Paste your cards or notes"
        placeholder="Mitosis - cell division into 2 identical cells&#10;Meiosis - division into 4 gametes"></textarea>
      <div class="pane-actions">
        <button class="btn primary small" type="button" id="suggestBtn">Suggest cards</button>
        <button class="btn ghost small" type="button" id="claudeBtn">Make cards with Claude</button>
        <button class="btn ghost small push-end" type="button" id="clearBtn">Clear</button>
      </div>
      <p class="note" id="proseNote" hidden>This looks like notes or an article, not cards. <button class="link" type="button" id="proseSuggest">Suggest cards from it</button></p>
      <p class="note sug-status" id="sugStatus" hidden><span id="sugStatusText">Finding cards…</span> <button class="btn ghost small" type="button" id="sugStop">Stop</button></p>
      <p class="note" id="aiNote" hidden>Paste the AI's answer in the box above. The cards get an <b>ai-made</b> tag, so you can find them and check them.</p>
      <p class="note" id="claudeNote" hidden>Prompt copied. Paste it into <a href="https://claude.ai/new" target="_blank" rel="noopener">claude.ai</a>, then bring back the answer. <button class="btn primary small" type="button" id="pasteAnsBtn">Paste Claude's answer</button></p>
    </section>

    <section class="pane" id="pane-file" role="tabpanel" aria-labelledby="tab-file" hidden>
      <label class="drop">
        <input type="file" id="fileIn" accept=".csv,.tsv,.txt,.xlsx,.xls,.json,.apkg,.colpkg,.pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel">
        <b>Choose a file</b><span class="muted">.csv, Excel, Anki, PDF, .pptx</span>
        <span class="mono" id="fileName"></span>
      </label>
      <p class="note" id="docStatus" role="status" hidden></p>
      <div class="doc-box" id="docBox" hidden>
        <p class="found" id="docInfo"></p>
        <label class="adv-row switch-row prog-row" id="docNotesRow" hidden><span><b>Include speaker notes</b></span>
          <input id="docNotes" type="checkbox" class="switch" checked></label>
        <div class="pane-actions">
          <button class="btn primary small" type="button" id="docSuggest">Suggest cards</button>
          <button class="btn ghost small" type="button" id="docAi">Make cards with AI</button>
          <button class="btn ghost small" type="button" id="docRaw">Use the text as it is</button>
        </div>
        <p class="note">Nothing is sent from here: Suggest cards works on your device, and AI cards go through your own chat.</p>
      </div>
      <label class="field" id="sheetPickRow" hidden style="margin-top:12px"><span id="sheetPickLbl">Sheet</span><select id="sheetPick"></select></label>
    </section>

    <section class="pane" id="pane-sheet" role="tabpanel" aria-labelledby="tab-sheet" hidden>
      <form id="sheetForm" class="row-form">
        <input id="sheetUrl" type="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…" aria-label="Google Sheets link">
        <button class="btn primary small" type="submit">Load</button>
      </form>
      <p class="note">Share → Anyone with the link, then paste it. A = front, B = back</p>
    </section>

    <section class="ai-view" id="aiView" hidden aria-labelledby="aiTitle">
      <h3 class="doc-h" id="aiTitle">Make cards with AI</h3>
      <p class="note" id="aiHow"></p>
      <ol class="doc-parts" id="aiParts"></ol>
      <p class="note" id="aiCur" aria-live="polite"></p>
      <div class="pane-actions" id="aiSites">
        ${AI_SITES.map(a => `<a class="btn ghost small" href="${a.url}" target="_blank" rel="noopener" data-site="${a.id}">Copy and open ${a.name}</a>`).join('')}
      </div>
      <div class="pane-actions"><button class="btn primary small" type="button" id="aiBack">Paste the answer</button></div>
    </section>

    <p class="err" id="loadErr" role="alert" hidden></p>

    ${document.documentElement.dataset.ui === 'modern' ? `<section class="pv-empty" aria-labelledby="pvEmptyT"><h2 id="pvEmptyT">Preview</h2><div class="pv-box">${icon('layers')}<span>No cards yet</span></div></section>` : ''}
    <section id="preview" class="section" hidden aria-labelledby="pvTitle">
      <h2 id="pvTitle" tabindex="-1" style="margin-top:22px">Preview</h2>
      <p class="found" id="found" aria-live="polite"></p>
      <ul class="tally" id="tally" role="list" aria-label="Import summary" hidden></ul>
      <p class="note err-note" id="sugNote" role="status" hidden></p>
      <div class="sug-bar" id="sugBar" hidden>
        <label class="field"><span>Show</span><select id="sugKind"></select></label>
        <div class="pane-actions">
          <button class="btn ghost small" type="button" id="sugAll">Tick all shown</button>
          <button class="btn ghost small" type="button" id="sugNone">Untick all shown</button>
        </div>
        <div class="pane-actions">
          <button class="btn ghost small" type="button" id="sugAi">Use an AI chat instead</button>
          <button class="link" type="button" id="sugExit">Read it as cards instead</button>
        </div>
      </div>
      <details id="sugMissed" hidden style="overflow-wrap:anywhere"><summary></summary><ul></ul></details>
      <div class="cols" id="cols" hidden>
        <label class="field"><span>Front</span><select id="frontCol"></select></label>
        <label class="field"><span>Back</span><select id="backCol"></select></label>
      </div>
      <p class="anki-sum" id="ankiSum" hidden><span id="ankiSumText"></span>
        <button class="link" type="button" id="ankiChange" aria-expanded="false" aria-controls="importOpts">Change</button></p>
      <div id="importOpts">
      <label class="adv-row switch-row prog-row" id="updRow" hidden><span><b id="updTitle">Update the cards you already have (keeps your progress)</b>
        <span id="updInfo"></span></span>
        <input id="updateOld" type="checkbox" class="switch" checked></label>
      <label class="adv-row switch-row prog-row" id="editRow" hidden><span><b id="editTitle">Overwrite the cards you edited here too</b>
        <span id="editInfo"></span></span>
        <input id="overwriteEdited" type="checkbox" class="switch"></label>
      <label class="adv-row switch-row prog-row" id="progRow" hidden><span><b>Bring over my Anki progress</b>
        <span id="progInfo"></span></span>
        <input id="ankiProg" type="checkbox" class="switch" checked></label>
      <label class="adv-row switch-row prog-row" id="soundRow" hidden><span><b>Bring sounds</b>
        <span id="soundInfo"></span></span>
        <input id="ankiSounds" type="checkbox" class="switch" checked></label>
      <label class="adv-row switch-row prog-row" id="fieldsRow" hidden><span><b>Keep the other fields</b>
        </span>
        <input id="keepFields" type="checkbox" class="switch" checked></label>
      <label class="adv-row switch-row prog-row" id="revRow" hidden><span><b>Make the reverse cards too</b>
        </span>
        <input id="makeReverse" type="checkbox" class="switch" checked></label>
      <label class="adv-row switch-row prog-row" id="subRow" hidden><span><b>Keep Anki's subdecks</b>
        <span id="subInfo"></span></span>
        <input id="ankiSubs" type="checkbox" class="switch" checked></label>
      </div>
      <div class="pane-actions">
        <button class="btn ghost small" type="button" id="swapBtn">${icon('swap')} Swap front and back</button>
        <button class="btn ghost small" type="button" id="dupBtn" hidden>Remove duplicates</button>
      </div>
      <p class="note" id="clozeNote" hidden><button class="link" type="button" id="clozeToggle"></button></p>
      <ol class="plist" id="plist"></ol>
      <p class="note" id="moreNote" hidden></p>
    </section>

    <div class="savebar" id="savebar" hidden>
      <button class="btn primary" type="button" id="saveBtn">Add cards</button>
    </div>`;

  $('back').addEventListener('click', () => navBack('#/decks'));
  placeSaveBar();
  wireDeckPicker();
  wireTabs();
  wirePaste();
  wireFile();
  wireDoc();
  wireSheet();
  wirePreview();
  wireSuggest();
  if (firstTab === 'file') $('tab-file').click();
  if (firstTab === 'paste' && S.deckId !== NEW_DECK) wirePasteOnly(el);          // only for a deck that exists
  await loadDeckFronts();
  if (shared) await takeShared();
  else if (firstTab !== 'file' && $('pasteBox')) {
    const d = takeDraft();
    if (!d) return;
    Object.assign(S, { blocks: d.blocks, aiMade: d.aiMade, noCloze: d.noCloze });      // read the way it was before
    $('aiNote').hidden = !d.aiMade;
    $('pasteBox').value = d.text;
    if (d.suggest) { S.restoreSug = d.sug; setSuggest(true); runSuggest(); }          // the suggestions are found again, and what was unticked or edited is put back
    else showText(d.text);
    toast(DRAFT_TOAST);
  }
}

// First run (from the welcome screen): only the paste box shows, with the paste button, until "More ways to add" is pressed.
// The preview and the save bar still show once there is text.
function wirePasteOnly(el) {
  const more = document.createElement('button');
  more.type = 'button'; more.className = 'link paste-only-more'; more.id = 'moreWays'; more.textContent = 'More ways to add';
  $('pane-paste').after(more);
  el.classList.add('paste-only');
  more.addEventListener('click', () => { el.classList.remove('paste-only'); more.remove(); $('pasteBox').focus(); });
}

// ---------- choosing the deck ----------
function wireDeckPicker() {
  $('newName').addEventListener('input', refreshFlags);        // the save button names the deck
  $('deckSel').addEventListener('change', async e => {
    S.deckId = e.target.value;
    $('newNameRow').hidden = S.deckId !== NEW_DECK;
    if (S.deckId === NEW_DECK && !$('newName').value) $('newName').value = S.suggestedName;
    await loadDeckFronts();
    refreshFlags();
  });
}
async function loadDeckFronts() {
  // Duplicates are checked against the deck and its subdecks.
  clearDupKeys();
  if (S.deckId === NEW_DECK) { S.deckFronts = []; S.deckKeys = new Set(); S.inside = null; return; }
  const inside = subtreeIds(await db.getDecks(), S.deckId);
  S.inside = inside;
  S.deckFronts = (await db.getAllCached('cards', { shared: true })).filter(c => inside.has(c.deckId)).map(c => c.front);
  S.deckKeys = new Set(S.deckFronts.map(dupKey));
}

const DRAFT_TOAST = 'Brought back the text you pasted';
// ---------- Paste / File / Google Sheets tabs ----------
function wireTabs() {
  const tabs = ['paste', 'file', 'sheet'];
  tabs.forEach(t => $(`tab-${t}`).addEventListener('click', () => {
    tabs.forEach(x => {
      $(`tab-${x}`).setAttribute('aria-selected', String(x === t));
      $(`pane-${x}`).hidden = x !== t;
    });
    if (t !== 'paste') dismissToast(DRAFT_TOAST);           // "Brought back the text you pasted" is about the Paste tab
    if (t === 'sheet') $('aiView').hidden = true;          // the AI view is about text, not a sheet
  }));
}

// ---------- paste box ----------
function wirePaste() {
  // Re-detect shortly after typing or pasting stops (S.pasteTimer, so "Use an AI chat instead" can cancel a wait that is still running).
  $('pasteBox').addEventListener('input', () => {
    clearTimeout(S.pasteTimer);
    S.noCloze = false;                 // new text: cloze lines count again
    saveDraft($('pasteBox').value);
    S.pasteTimer = setTimeout(() => { if ($('pasteBox')?.isConnected) showText($('pasteBox').value); }, 250);        // (not after the screen was left)
  });
  // Pasting something new (the AI's answer, say) ends "read as pages".
  // (Only when the paste replaces most of the box: a bit pasted into the text keeps it read as pages.)
  $('pasteBox').addEventListener('paste', e => {
    const b = $('pasteBox');
    if (b.selectionEnd - b.selectionStart >= b.value.length * 0.8) {
      S.blocks = false; S.aiAnswer = false;
      if (S.aiPending && !isOurPrompt(e.clipboardData?.getData('text') || '')) { S.aiMade = true; S.aiPending = false; S.aiAnswer = aiParts.length >= 2 && !$('aiView').hidden; $('aiNote').hidden = false; }          // the AI's answer replaced the notes
      saveDraft(b.value);
    }
  });
  $('clearBtn').addEventListener('click', () => {
    clearTimeout(S.pasteTimer);
    S.pasteToken = (S.pasteToken || 0) + 1; S.aiAnswer = false;          // a "Paste Claude's answer" read still waiting is dropped
    setSuggest(false);
    S.blocks = false; S.aiMade = false; S.aiPending = false; $('aiNote').hidden = true; $('proseNote').hidden = true;
    $('pasteBox').value = '';
    keepDraft(null);
    showResult(null);
    $('pasteBox').focus();
  });
  $('claudeBtn').addEventListener('click', async () => {
    const ok = await copyText(claudePrompt($('pasteBox').value));
    if (ok) { $('claudeNote').hidden = false; toast('Prompt copied'); }
    else toast("Couldn't copy. Your browser blocked it.");
  });
}

// Pasted or loaded text: lines with blanks like {{c1::answer}} become cloze notes along with the other cards, unless the
// "Keep … as plain cards" link was pressed.
function showText(text) {
  S.pasted = text;
  saveDraft(text);          // however the text got here (typed, a file, a sheet, shared, read as pages), with how it is read
  if (S.suggest) {          // suggest mode: the suggestions are found again a moment after the text stops changing
    clearTimeout(S.sugTimer);
    S.sugTimer = setTimeout(() => runSuggest(), 600);
    return;
  }
  const parse = S.blocks ? parseBlocks : parseText;
  let result = S.noCloze ? parse(text) : withClozeLines(text, parse).result;
  if (S.noCloze && result.clozes) { const { clozes, noteExtras, ...rest } = result; result = rest; }      // a spreadsheet's "Cloze note" column too
  // Cards from an AI's answer carry the ai-made tag (same tag for every row; the preview says "Tags come along too").
  if (S.aiMade && result.rows.length) result = { ...result, tags: result.rows.map((_, i) => [...new Set([...(result.tags?.[i] || []), 'ai-made'])]) };
  $('proseNote').hidden = !looksLikeProse(text, result);          // notes or an article: suggest cards from them
  showResult(result, false, text);
}

// Copy to the clipboard, with an older fallback for browsers that block the modern way.
let lastCopied = '';          // the prompt we last put on the clipboard, so "Paste Claude's answer" can tell it from an answer
async function copyText(text) {
  lastCopied = text;
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* try the fallback */ }
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  t.remove();
  return ok;
}

// ---------- file upload ----------
function wireFile() {
  $('fileIn').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    $('fileName').textContent = file.name;
    suggestName(file.name.replace(/\.[^.]+$/, ''));
    $('sheetPickRow').hidden = true;
    setSuggest(false);
    hideDoc();
    try {
      if (isDocFile(file)) { await readDoc(file); return; }
      if (/\.xlsx?$/i.test(file.name)) await readExcel(file);
      else if (/\.(apkg|colpkg)$/i.test(file.name)) await readAnki(file);
      else if (/\.json$/i.test(file.name)) await explainJson(file);
      else { S.noCloze = false; showText(await file.text()); }
    } catch (err) {
      if (err?.message !== 'not-anki') console.error(err);      // (a file that isn't an Anki deck is expected: the message below says so)
      $('fileName').textContent = file.name;          // (clears "reading…")
      if (err?.code === 'too-big' || err?.code === 'no-wasm') { showError(err.message); return; }      // an Anki file that unpacks huge (anki-read.js): it says why
      if (err?.code === 'no-library') { showError(`Couldn't read ${file.name}. ${noLibraryWhy()}`); return; }      // the Anki reader did not download: not the file's fault
      const anki = /\.(apkg|colpkg)$/i.test(file.name);
      showError(`Couldn't read ${file.name}. ${!navigator.onLine ? `${anki ? 'Anki' : 'Excel'} files need an internet connection the first time.`
        : anki ? 'Is it an Anki deck exported from Anki (File → Export → Anki Deck Package)?' : 'Is it a .csv, .txt or .xlsx file?'}`);
    }
  });
}

const noLibraryWhy = () => navigator.onLine ? "The Anki reader didn't download. Check your connection, or close and reopen the app, then try again." : 'Anki files need an internet connection the first time.';

// A whole-app backup is restored from Settings (it replaces everything), not added as cards.
async function explainJson(file) {
  let data = null;
  try { data = JSON.parse(await file.text()); } catch (e) { /* not JSON */ }
  showError(db.checkBackup(data) ? "That .json file isn't a Study Sprint backup. Use .csv, .txt or Excel files for cards."
    : 'This is a full Study Sprint backup. Restore it from Settings → Restore (it replaces everything on this device).');
}

// ---------- PDF and slides ----------
// The text of the file is read here (js/doc-import.js). Then you choose: an AI prompt in parts, or the text as it is in the paste box.
const docWord = (n, what) => (what === 'PDF' ? plural(n, 'page') : plural(n, 'slide'));

function hideDoc() {
  S.doc = null; S.aiAnswer = false; S.aiMade = false; S.blocks = false; $('aiNote').hidden = true; $('proseNote').hidden = true;
  $('docBox').hidden = true; $('aiView').hidden = true; $('docStatus').hidden = true;
}

let readCount = 0, readAbort = null;
async function readDoc(file) {
  const what = isDocFile(file) && (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') ? 'PDF' : 'slides';
  // Another file picked (or the screen left) while this one is being read: the old read stops and says nothing.
  readAbort?.abort();
  const mine = ++readCount, st = S, ctl = readAbort = new AbortController();
  const stale = () => S !== st || mine !== readCount || !$('docBox')?.isConnected;
  $('found').textContent = '';
  showResult(null);
  const status = $('docStatus');
  status.textContent = what === 'PDF' ? 'Loading the PDF reader…' : 'Reading the slides…'; status.hidden = false;
  $('fileName').textContent = `${file.name} · reading…`;
  try {
    const { pages } = await readDocument(file, (done, total) => {
      if (stale()) { ctl.abort(); return; }
      if (total) status.textContent = `Reading page ${done} of ${total}…`;
    }, ctl.signal);
    if (stale()) return;
    S.doc = { pages, name: file.name, what };
    S.withNotes = true; $('docNotes').checked = true;
    S.aiMade = false; S.aiAnswer = false; S.blocks = false; $('aiNote').hidden = true;
    status.hidden = true;
    $('fileName').textContent = file.name;
    $('docNotesRow').hidden = !pages.some(p => p.notes);
    showDocInfo();
    $('docBox').hidden = false; $('aiView').hidden = true;
  } catch (err) {
    if (err.name === 'AbortError' || stale()) return;
    $('fileName').textContent = file.name;
    status.hidden = true;
    if (err.code) { showError(err.message); return; }
    console.error(err);
    showError(`Couldn't read ${file.name}. ${!navigator.onLine ? `${what === 'PDF' ? 'PDFs' : 'PowerPoint files'} need an internet connection the first time.` : what === 'PDF' ? 'Is it a PDF that opens on your device?' : 'Is it a PowerPoint (.pptx) file? Older .ppt files need to be saved as .pptx first.'}`);
  }
}

function showDocInfo() {
  const { pages, what } = S.doc;
  const n = pages.filter(p => p.text.trim() || (S.withNotes && p.notes.trim())).length;
  const chars = charCount(pages, S.withNotes);
  $('docInfo').innerHTML = `Read <b>${docWord(n, what)}</b> with text (${chars.toLocaleString('en')} characters)${n < pages.length ? `. ${plural(pages.length - n, what === 'PDF' ? 'page' : 'slide')} had no text.` : '.'}`;
}

function wireDoc() {
  $('docNotes').addEventListener('change', e => {
    S.withNotes = e.target.checked;
    if (!S.doc) return;
    showDocInfo();
    if (!$('aiView').hidden && aiFromDoc) showAiView(S.doc.pages);
  });
  // The text with its headings and bold terms marked goes in the paste box, and the suggestions are found from it.
  $('docSuggest').addEventListener('click', () => {
    if (!S.doc || !hasText(S.doc.pages)) return;
    S.aiMade = false; S.aiAnswer = false; S.blocks = false; S.noCloze = false;
    $('aiNote').hidden = true; $('aiView').hidden = true;
    $('pasteBox').value = pagesToMarkdown(S.doc.pages, S.withNotes);
    $('tab-paste').click();
    startSuggest();
  });
  $('docRaw').addEventListener('click', () => {
    if (!S.doc || !hasText(S.doc.pages)) return;
    setSuggest(false);
    S.aiMade = false; S.aiAnswer = false; S.blocks = true; S.noCloze = false;
    $('aiNote').hidden = true;
    $('pasteBox').value = pagesToText(S.doc.pages, S.withNotes);
    $('tab-paste').click();
    showText($('pasteBox').value);
    $('pasteBox').scrollIntoView({ block: 'nearest' });
  });
  $('docAi').addEventListener('click', () => { S.part = 0; S.aiAnswer = false; showAiView(S.doc.pages, true); $('aiView').scrollIntoView({ block: 'nearest' }); });
  // Copy a part (its own button), or copy the chosen part and follow the link to the AI site (the link opens by itself).
  $('aiParts').addEventListener('click', async e => {
    const b = e.target.closest('[data-part]'); if (!b) return;
    S.part = +b.dataset.part;
    const ok = await copyPart();
    markCopied(ok);
  });
  $('aiSites').addEventListener('click', async e => {
    if (!e.target.closest('[data-site]')) return;
    markCopied(await copyPart());
  });
  $('aiBack').addEventListener('click', pasteAnswer);
  $('pasteAnsBtn').addEventListener('click', pasteAnswer);
  // One primary button in the paste area: the answer button while the Claude note or the AI view shows; once a preview has cards, the
  // Add button is the only filled one; else Suggest cards.
  const syncPrimary = () => {
    const answer = !$('claudeNote').hidden || !$('aiView').hidden || !$('preview').hidden;
    $('suggestBtn').classList.toggle('primary', !answer);
    $('suggestBtn').classList.toggle('ghost', answer);
  };
  const mo = new MutationObserver(syncPrimary);
  for (const id of ['claudeNote', 'aiView', 'preview']) mo.observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  syncPrimary();
}

// "Paste Claude's answer": reads the clipboard into the box and shows the cards. When the browser can't, or there is nothing
// there, the person is taken to the box to paste it themselves. (The state S is checked after the wait: the screen may be gone.)
function isOurPrompt(text) {
  const t = text.trim(), mine = lastCopied.trim();
  if (!t || !mine) return false;
  const first = mine.split('\n')[0].trim();
  return t === mine || (first.length > 0 && t.startsWith(first));
}
async function pasteAnswer() {
  clearTimeout(S.pasteTimer);
  setSuggest(false);
  const s = S, token = S.pasteToken = (S.pasteToken || 0) + 1;
  let text = '';
  try { text = (await navigator.clipboard.readText()) || ''; } catch { text = ''; }
  if (S !== s || S.pasteToken !== token || !$('pasteBox')?.isConnected) return;
  if (isOurPrompt(text)) { toast("Copy Claude's answer first"); return; }          // the prompt we copied is not an answer
  if (text.trim()) {
    $('tab-paste').click();
    const box = $('pasteBox'), more = aiParts.length >= 2 && !$('aiView').hidden;
    // With several parts, the next answer goes at the end of the one already there.
    if (S.aiAnswer && more && box.value.trim()) { box.value = box.value.replace(/\s+$/, '') + '\n' + text; text = box.value; }
    else box.value = text;
    S.blocks = false; S.aiMade = true; S.aiPending = false; S.aiAnswer = true;
    $('aiNote').hidden = false; $('aiView').hidden = !more; $('claudeNote').hidden = true;
    saveDraft(text);
    showText(text);
    return;
  }
  $('tab-paste').click();
  $('aiView').hidden = true;
  $('aiNote').hidden = false;
  S.aiPending = true;          // what is pasted by hand next gets the ai-made tag
  $('pasteBox').focus();
  toast('Paste the answer here');
}

// The AI view: the material in prompt-sized parts to copy into the person's own chat. It is for a PDF or slides (pages) and for pasted
// text (its paragraphs). Nothing is sent from here: it is the clipboard and plain links.
let aiParts = [], aiFromDoc = false;
function showAiView(pages, fromDoc = aiFromDoc, markAi = true) {
  aiFromDoc = fromDoc;
  aiParts = splitParts(pages, undefined, S.withNotes);
  S.blocks = false;
  // The cards get the ai-made tag once the AI's answer is in the box. From pasted notes that is only when a paste replaces them (the paste
  // handler); from a PDF's pages the box is not the material, so it counts straight away.
  if (markAi) { S.aiMade = true; S.aiPending = false; $('aiNote').hidden = false; } else S.aiPending = true;
  saveDraft($('pasteBox').value);
  S.part = Math.min(S.part, aiParts.length - 1);
  $('aiHow').textContent = aiParts.length > 1
    ? `${aiParts.length} parts: send each in the same chat`
    : 'Copy, send, paste the answer back';
  $('aiParts').innerHTML = aiParts.map((p, i) => `
    <li><span><b>Part ${i + 1} of ${aiParts.length}</b> <span class="muted">${esc(p.label)}, ${p.text.length.toLocaleString('en')} characters</span></span>
      <button class="btn ghost small" type="button" data-part="${i}">Copy<span class="sr-only"> part ${i + 1} of ${aiParts.length}</span></button></li>`).join('');
  $('aiCur').textContent = curText();
  $('aiView').hidden = false;
}
const curText = () => `Buttons copy part ${S.part + 1} of ${aiParts.length}`;
const copyPart = () => copyText(docPrompt(aiParts[S.part].text, S.part + 1, aiParts.length));
function markCopied(ok) {
  if (!ok) { toast("Couldn't copy. Your browser blocked it."); return; }
  toast(`Copied part ${S.part + 1} of ${aiParts.length}`);
  $('aiParts').querySelectorAll('[data-part]').forEach(b => { b.firstChild.textContent = +b.dataset.part === S.part ? 'Copied' : 'Copy'; });
  $('aiCur').textContent = S.part + 1 < aiParts.length ? `Copied part ${S.part + 1} of ${aiParts.length}. Paste it into the chat, then copy the next part.` : `Copied part ${S.part + 1} of ${aiParts.length}. Paste it into the chat.`;
}

// Share → Study Sprint (Android): the service worker kept what was shared (sw.js, takeShare). It stays kept until the cards are
// saved or the next share replaces it (so an app update that reloads the page doesn't lose the file); one older than 10 minutes is ignored.
const SHARE_CACHE = 'study-sprint-share', SHARE_MAX_AGE = 10 * 60 * 1000;
const shareUrl = name => new URL('share-target/' + name, document.baseURI);
async function clearShare() {
  try { const c = await caches.open(SHARE_CACHE); for (const k of await c.keys()) await c.delete(k); } catch { /* nothing to clear */ }
}
async function takeShared() {
  let file = null, said = null;
  try {
    const c = await caches.open(SHARE_CACHE);
    const f = await c.match(shareUrl('file'));
    const t = await c.match(shareUrl('text'));
    const old = x => Date.now() - x >= SHARE_MAX_AGE;
    if ((f && old(Number(f.headers.get('x-at') || 0))) || (t && old((await t.clone().json()).at || 0))) { await clearShare(); return; }      // too old: not used, and not left taking room
    if (f) file = new File([await f.blob()], decodeURIComponent(f.headers.get('x-name') || 'shared'), { type: f.headers.get('x-type') || f.headers.get('content-type') || '' });
    if (t) said = await t.json();
  } catch { /* nothing was kept: just show the screen */ }
  // (The address stays #/import/share until the cards are saved, so a reload, such as one after an app update, finds the share again.)
  if (said?.tooBig) { showError(tooBigMessage()); return; }
  if (said?.failed) { showError("Couldn't get what you shared. Open Study Sprint and choose the file here instead."); return; }
  if (file) {
    $('tab-file').click();
    $('fileName').textContent = file.name;
    suggestName(file.name.replace(/\.[^.]+$/, ''));
    if (isDocFile(file)) { await readDoc(file); return; }
    if (file.size > MAX_BYTES) { showError(tooBigMessage()); return; }
    // The Share target also takes zip and generic files (so a deck file can arrive): decide what this one is.
    const kind = sharedKind(file, new Uint8Array(await file.slice(0, 4).arrayBuffer()));
    try {
      if (kind === 'anki') await readAnki(file);               // a deck file from a friend (Share a deck), the same import as choosing it here
      else if (kind === 'excel') await readExcel(file);
      else if (kind === 'json') await explainJson(file);
      else if (kind === 'unknown') showError("Study Sprint can't read that kind of file. Share a deck file (.apkg), PDF, PowerPoint or text.");
      else { S.noCloze = false; showText(await file.text()); }
    } catch (err) { console.error(err); $('fileName').textContent = file.name; if (err?.code === 'too-big' || err?.code === 'no-wasm') { showError(err.message); return; } if (err?.code === 'no-library') { showError(`Couldn't read ${file.name}. ${noLibraryWhy()}`); return; } showError(`Couldn't read ${file.name}. Is it a deck file shared from Study Sprint or Anki?`); }
    return;
  }
  // Text, a link, or only a title (some apps put what they share in the title).
  const text = [said?.text, said?.url].filter(Boolean).join('\n').trim() || String(said?.title || '').trim();
  if (!text) return;
  // A link on its own: the app can't read web pages.
  if (/^https?:\/\/\S+$/.test(text)) { showError("That's a link, and Study Sprint can't read web pages. Share the text itself, or a PDF of the page."); return; }
  $('pasteBox').value = text; S.noCloze = false; showText(text);
}

async function readExcel(file) {
  $('found').textContent = '';
  const XLSX = await import(SHEETJS_URL);
  const book = XLSX.read(await file.arrayBuffer());
  // Each sheet as rows of cell text.
  const sheetRows = name => XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: '' });
  $('sheetPickLbl').textContent = 'Sheet';
  const names = book.SheetNames.filter(n => sheetRows(n).length);
  if (!names.length) { showError('That spreadsheet is empty.'); return; }
  if (names.length > 1) {
    $('sheetPick').innerHTML = names.map(n => `<option>${esc(n)}</option>`).join('');
    $('sheetPickRow').hidden = false;
    $('sheetPick').onchange = () => showResult(parseRows(sheetRows($('sheetPick').value)));
  }
  showResult(parseRows(sheetRows(names[0])));
}

// Anki deck files (.apkg): see anki-read.js and anki.js. Cards come in as new cards, with their tags;
// formatting is left out; pictures and sounds come along (sounds can be switched off).
async function readAnki(file) {
  $('found').textContent = '';
  $('fileName').textContent = `${file.name} · reading…`;
  const { readAnkiFile } = await import('./anki-read.js');
  const { notes, models, reviews, holds, media, mediaBytes } = await readAnkiFile(file);
  const all = notesToImport(notes, models, reviews, media, holds);
  S.ankiMedia = media;                 // the file's pictures and sounds, unpacked when the cards are added
  S.ankiMediaBytes = mediaBytes || 0;  // about how much they take (for the size warning)
  await checkSoundSpace(all);
  $('fileName').textContent = file.name;
  if (!all.rows.length) { showError('That Anki file has no cards in it.'); return; }
  // Several Anki decks inside: let the user pick one, or take them all.
  const decks = deckList(all);
  if (decks.length > 1) {
    $('sheetPickLbl').textContent = 'Anki deck';
    $('sheetPick').innerHTML = `<option value="">All decks (${all.rows.length})</option>` +
      decks.map(d => `<option value="${esc(d.name)}">${esc(d.name.split('::').join(' › '))} (${d.count})</option>`).join('');
    $('sheetPickRow').hidden = false;
    $('sheetPick').onchange = async () => {
      const part = onlyDeck(all, $('sheetPick').value);
      await checkSoundSpace(part);               // the room needed depends on the deck picked
      showResult(part);
    };
  }
  showResult(all);
}

// Sounds can be big: when they would fill more than 80% of this device's free storage, the "Bring sounds" switch starts off.
async function checkSoundSpace(all) {
  S.bringSounds = true; S.freeNote = '';
  const need = soundReport(all).bytes;
  if (!need) return;
  try {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) || {};
    if (quota && usage + need > 0.8 * quota) {
      S.bringSounds = false;
      S.freeNote = `Not enough free space on this device for the sounds (about ${sizeText(need)} needed, ${sizeText(Math.max(0, quota - usage))} free).`;
    }
  } catch { /* no estimate: just bring them */ }
}

// ---------- Google Sheets ----------
function wireSheet() {
  $('sheetForm').addEventListener('submit', async e => {
    e.preventDefault();
    const url = sheetsCsvUrl($('sheetUrl').value);
    if (!url) { showError("That doesn't look like a Google Sheets link. It should start with https://docs.google.com/spreadsheets/"); return; }
    const btn = e.submitter || $('sheetForm').querySelector('button');
    btn.disabled = true; btn.textContent = 'Loading…';
    try {
      const res = await fetch(url);
      const text = await res.text();
      // A private sheet sends back a Google sign-in page (HTML) instead of CSV.
      if (!res.ok || /^\s*</.test(text)) throw new Error('not shared');
      setSuggest(false);
      hideDoc();
      S.noCloze = false; showText(text);
    } catch (err) {
      showError(navigator.onLine
        ? "Couldn't load that sheet. Check it's shared as \"Anyone with the link\" or published to the web."
        : "You're offline. Loading a Google Sheet needs internet.");
    } finally {
      btn.disabled = false; btn.textContent = 'Load';
    }
  });
}

function suggestName(name) {
  S.suggestedName = name;
  if (S.deckId === NEW_DECK && !$('newName').value) $('newName').value = name;
}

function showError(msg) {
  $('loadErr').textContent = msg;
  $('loadErr').hidden = false;
  showResult(null, true);
}

// ---------- preview ----------

// A new detection result: rebuild the whole preview.
//   pasted: the pasted text this result came from (Paste tab only), so "Make cloze notes" can read it again
function showResult(result, keepError = false, pasted = '') {
  S.pasted = pasted;
  if (!keepError) $('loadErr').hidden = true;
  S.result = result && result.rows.length ? result : null;
  S.frontCol = 0; S.backCol = 1;
  $('preview').hidden = $('savebar').hidden = !S.result;
  $('pvTitle').textContent = S.result?.suggest ? 'Suggestions' : 'Preview';
  $('sugBar').hidden = !S.result?.suggest;
  if (!S.result) { S.cards = []; return; }

  // More than 2 columns: let the user choose which ones are the front and back.
  const many = S.result.columns.length > 2;
  $('cols').hidden = !many;
  if (many) {
    const opts = S.result.columns.map((c, i) => `<option value="${i}">${esc(c)}</option>`).join('');
    $('frontCol').innerHTML = opts; $('backCol').innerHTML = opts;
    $('frontCol').value = '0'; $('backCol').value = '1';
  }
  S.hasFields = hasKeptFields(S.result, S.frontCol, S.backCol);
  S.cards = build();
  if (S.result.suggest) {         // suggestions: ticked to begin with when strong, and not already in the deck; the last run's ticks and edits come back
    const onDeck = S.deckKeys;
    S.cards.forEach(c => RS.decorate(c, S.result.suggest[c.row], onDeck.has(dupKey(c.front))));
    RS.applyChanges(S.cards, S.carry);
    S.carry = null;
  }
  renderList();
  loadGuidIndex();
}

// Re-importing an Anki deck: the cards already saved with an Anki guid, by identity (anki-match.js), so the preview can offer to update them.
async function loadGuidIndex() {
  const st = S;
  $('preview').removeAttribute('data-guids');
  if (S.result?.format.id !== 'anki' || !S.result.guids?.some(Boolean)) { S.guidCards = null; $('preview').dataset.guids = 'none'; return; }
  S.guidCards = undefined;          // being read: Save waits (refreshFlags)
  refreshFlags();
  let cards = [];
  try { cards = (await db.getAllCached('cards', { shared: true })).filter(c => c.ankiGuid); } catch (err) { console.error(err); }          // (unreadable: no updates, everything imports as new)
  // Which of them have progress here, and (for the ones that do) when they were reviewed: a matched card with none takes the file's history.
  let progress = new Set(), times = new Map();
  if (cards.length && st.result.progress?.cards) {
    try {
      progress = await db.progressIds();
      const inFile = new Set(st.result.guids.filter(Boolean));
      times = await db.reviewTimes(cards.filter(c => progress.has(c.id) && inFile.has(c.ankiGuid)).map(c => c.id));
    } catch (err) { console.error(err); progress = new Set(cards.map(c => c.id)); }          // (unreadable: every saved card counts as having progress, so none is touched)
  }
  if (S !== st) return;
  S.progressHere = progress; S.timesHere = times;
  S.guidCards = cards;
  S.index = undefined;
  refreshFlags();
  $('preview').dataset.guids = 'read';          // (tests wait for this: the "update" switch is there, or not, from now on)
}
// The saved cards by identity for the chosen deck (the copy of a note that is in that deck is preferred: anki-match.js indexByGuid).
function currentIndex() {
  if (!S.guidCards) return null;
  if (S.index === undefined || S.indexFor !== S.inside) { S.index = indexByGuid(S.guidCards, S.inside); S.indexFor = S.inside; }
  return S.index;
}

// The cards the result makes with the columns picked. `row` says which row of the result a card came from (rows can be deleted
// from the preview), so the "Keep the other fields" switch can change a card's extras without rebuilding the list and losing edits.
const build = () => buildCards(S.result, S.frontCol, S.backCol, { keepFields: S.keepFields }).map((c, i) => ({ ...c, row: i }));
// Does this card also make a reverse card when saved? (A card that can't be reversed, like a step-by-step one, doesn't.)
const makesReverse = c => S.makeReverse && !!c.reversed && canReverse({ front: c.front, back: c.back, frontImage: c.pictures?.front, backImage: c.pictures?.back, frontSounds: c.sounds?.front, backSounds: c.sounds?.back });

function wirePreview() {
  const pickCols = () => {
    S.frontCol = +$('frontCol').value; S.backCol = +$('backCol').value;
    S.hasFields = hasKeptFields(S.result, S.frontCol, S.backCol);
    S.cards = build();
    renderList();
  };
  $('frontCol').addEventListener('change', pickCols);
  $('backCol').addEventListener('change', pickCols);

  $('swapBtn').addEventListener('click', () => {
    S.cards = S.cards.map(c => c.cloze || c.occlusion || c.templated ? c : ({ ...c, front: c.back, back: c.front, ...(c.pictures ? { pictures: { front: c.pictures.back, back: c.pictures.front } } : {}), ...(c.sounds ? { sounds: { front: c.sounds.back, back: c.sounds.front } } : {}), ...(c.reversed ? { typeIn: c.reversed.typeIn, reversed: { ...c.reversed, typeIn: c.typeIn } } : {}) }));
    [S.frontCol, S.backCol] = [S.backCol, S.frontCol];
    if (!$('cols').hidden) { $('frontCol').value = S.frontCol; $('backCol').value = S.backCol; }
    renderList();
  });

  // Lines with {{c1::…}} become cloze notes by themselves. This link turns that off (and back on) for the current text.
  $('clozeToggle').addEventListener('click', () => {
    S.noCloze = !S.noCloze;
    showText(S.pasted);
  });

  $('dupBtn').addEventListener('click', () => {
    const n = S.flags.filter(Boolean).length;
    S.cards = S.cards.filter((_, i) => !S.flags[i]);
    renderList();
    toast(`Removed ${plural(n, 'duplicate')}`);
  });

  // Editing a cell updates the card without redrawing the list (so the keyboard stays open).
  $('plist').addEventListener('input', e => {
    const box = e.target.closest('textarea'); if (!box) return;
    const i = +box.closest('li').dataset.i;
    if (box.dataset.side === 'cloze') RS.editCloze(S.cards[i], box.value);       // (an edit that takes the {{c1::…}} away makes it a card that is skipped)
    else S.cards[i][box.dataset.side] = box.value;
    autosize(box);
    refreshFlags();
    if (S.suggest) saveDraft(S.pasted);
  });
  $('plist').addEventListener('change', e => {
    const box = e.target.closest('.pick'); if (!box) return;
    const c = S.cards[+box.closest('li').dataset.i];
    c.pick = box.checked;
    box.closest('li').classList.toggle('off', !c.pick);
    refreshFlags();
    saveDraft(S.pasted);
  });
  $('plist').addEventListener('click', e => {
    const del = e.target.closest('[data-del]'); if (!del) return;
    const i = +del.closest('li').dataset.i;
    S.cards.splice(i, 1);
    renderList();
    const rows = $('plist').querySelectorAll('[data-del]');
    focusIfLost(rows[Math.min(i, rows.length - 1)], '#pasteBox');
  });

  $('ankiChange').addEventListener('click', () => {
    saveFold('import-anki', $('importOpts').hidden);      // (hidden now = being opened)
    refreshFlags();
  });
  $('ankiProg').addEventListener('change', () => refreshFlags());
  $('ankiSubs').addEventListener('change', () => refreshFlags());
  $('ankiSounds').addEventListener('change', e => { S.bringSounds = e.target.checked; refreshFlags(); });
  $('keepFields').addEventListener('change', e => {
    S.keepFields = e.target.checked;
    const fresh = build();
    for (const c of S.cards) {
      const f = fresh[c.row];
      delete c.noteExtra; delete c.noteFields;
      if (f?.noteExtra) c.noteExtra = f.noteExtra;
      if (f?.noteFields) c.noteFields = f.noteFields;
    }
    refreshFlags();
  });
  $('makeReverse').addEventListener('change', e => { S.makeReverse = e.target.checked; refreshFlags(); });
  $('updateOld').addEventListener('change', e => { S.updateOld = e.target.checked; refreshFlags(); });
  $('overwriteEdited').addEventListener('change', e => { S.overwriteEdited = e.target.checked; refreshFlags(); });
  $('saveBtn').addEventListener('click', save);
}

// The card as it will be saved: without its sounds when "Bring sounds" is off.
const live = c => (S.bringSounds || !c.sounds ? c : { ...c, sounds: undefined });
// Does the card count? Every card does, except a suggestion that is not ticked. (Cards of an ordinary import have no tick: pick is undefined.)
const inUse = c => c.pick !== false;

// Draw the editable list of cards.
function renderList() {
  if (S.result?.suggest) { renderSuggestions(); return; }
  const shown = S.cards.slice(0, MAX_SHOWN);
  $('plist').innerHTML = shown.map((c, i) => `
    <li class="prow" data-i="${i}">
      <span class="pnum mono">${i + 1}</span>
      <div class="pcells">
        <textarea rows="1" data-side="front" aria-label="Front of card ${i + 1}" placeholder="Front" ${c.cloze || c.occlusion ? 'readonly' : ''}>${esc(c.front)}</textarea>
        <textarea rows="1" data-side="back" aria-label="Back of card ${i + 1}" placeholder="Back" ${c.cloze || c.occlusion ? 'readonly' : ''}>${esc(c.back)}</textarea>
        <span class="badge" hidden></span>
        <div class="pv-math" hidden aria-label="Maths preview"></div>
      </div>
      <button class="icon-btn" type="button" data-del aria-label="Delete card ${i + 1}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </li>`).join('');
  autosizeAll($('plist').querySelectorAll('textarea'));
  $('moreNote').hidden = S.cards.length <= MAX_SHOWN;
  $('moreNote').textContent = `Showing the first ${MAX_SHOWN} to edit. All ${S.cards.length} will be added.`;
  refreshFlags();
}

// Grow a text box to fit its text, so long definitions are fully visible.
// Browsers with CSS `field-sizing: content` (see styles.css) do this themselves, so nothing is measured here.
const SELF_SIZING = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');
function autosize(t) { if (SELF_SIZING) return; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
// Many boxes at once: all the writes, then all the reads, then all the writes, so the browser lays the page out once
// instead of once per box (5,000 boxes took ~3 s one at a time).
function autosizeAll(boxes) {
  if (SELF_SIZING) return;
  const list = [...boxes];
  for (const t of list) t.style.height = 'auto';
  const heights = list.map(t => t.scrollHeight);
  list.forEach((t, i) => { t.style.height = heights[i] + 'px'; });
}

// The badge of a row that matches a saved card: what the update really does with it.
function matchedBadge(kind) {
  if (kind === 'same') return 'Already up to date';
  if (kind === 'edited') return S.overwriteEdited ? 'Overwrites your edits' : 'Kept as you edited it';
  return 'Updates the card you already have';
}

// Update the "Found N cards" line, duplicate badges and the save button.
function refreshFlags() {
  if (!S.result) return;
  const sug = !!S.result.suggest;
  // (a suggestion that is not ticked is not a card: it takes no part in the counts or the duplicate check)
  // Cards of a re-imported Anki deck that are already saved (same note guid and place): matched[i] is the saved card, or null.
  const items = [], owner = [];
  S.cards.forEach((c, i) => {
    if (!c.ankiGuid || !inUse(c) || !isComplete(live(c))) return;
    items.push({ guid: c.ankiGuid, slot: rowSlot(c) }); owner.push([i, false]);
    if (makesReverse(c)) { items.push({ guid: c.ankiGuid, slot: rowSlot(c, true) }); owner.push([i, true]); }
  });
  const matched = S.cards.map(() => null);
  // What the update would do with each match: nothing to change ('same'), replace it ('safe': nobody edited it here since it was imported)
  // or hold it back ('edited': it differs from the file, and was edited here or was saved by a version that could not tell).
  const kinds = { same: 0, safe: 0, edited: 0 };
  const RANK = { same: 0, safe: 1, edited: 2 };
  const rowKind = {};          // card index -> 'same' | 'safe' | 'edited' (what the update does with that row)
  let oldN = 0;
  const saved = new Set();          // 'i' (or 'i:rev' for its reverse card) of the rows' cards that are already saved and not added again
  const matchList = [];          // [{ id: the saved card, ankiId }] of every match (for the Anki history a card with no progress here takes)
  matchRows(items, currentIndex()).forEach((card, k) => {
    if (!card) return;
    oldN++;
    { const row = S.cards[owner[k][0]]; matchList.push({ id: card.id, ankiId: (owner[k][1] ? row.reversed?.ankiId : row.ankiId) || null }); }
    if (S.updateOld) saved.add(owner[k][1] ? owner[k][0] + ':rev' : owner[k][0]);
    const kind = classifyRow(card, live(S.cards[owner[k][0]]), owner[k][1]);
    kinds[kind]++;
    const r = owner[k][0];          // a row's kind is the worst of its cards (a note's reverse card edited here holds the whole row back)
    if (rowKind[r] === undefined || RANK[kind] > RANK[rowKind[r]]) rowKind[r] = kind;
    if (!owner[k][1] && S.updateOld) matched[owner[k][0]] = card;
  });
  S.shownMatches = oldN;
  S.flags = findDuplicates(S.cards.map((c, i) => (inUse(c) && !matched[i] ? c : { ...c, front: '' })), S.deckFronts, S.deckKeys);
  const used = S.cards.filter(inUse);
  const complete = used.filter(c => isComplete(live(c))).length;
  const pairN = used.filter(c => isComplete(live(c)) && makesReverse(c)).length;       // cards that also make a reverse card
  const missing = used.length - complete;
  const dups = S.flags.filter(Boolean).length;
  const onDeck = sug ? S.deckKeys : null;
  const anki = !sug && S.result.format.id === 'anki';          // (an Anki file says what it will do in the tally below, so its notes here are short)
  const updN = S.updateOld ? kinds.safe + (S.overwriteEdited ? kinds.edited : 0) : 0;          // of the matched, the ones that will really change

  $('plist').querySelectorAll('.prow').forEach(row => {
    const i = +row.dataset.i, c = S.cards[i], flag = S.flags[i];
    const badge = row.querySelector('.badge');
    if (sug) {
      const ok = isComplete(live(c));
      const text = !inUse(c) ? (onDeck.has(dupKey(c.front)) ? 'Already in this deck' : '')
        : c.cloze && !ok ? 'No {{c1::…}} blank, so it will be skipped' : !ok ? 'Missing a side, will be skipped'
        : flag === 'deck' ? 'Already in this deck' : flag ? 'Duplicate of an earlier card' : makesReverse(c) ? 'Both directions: makes 2 cards' : '';
      row.classList.toggle('incomplete', inUse(c) && !ok);
      row.classList.toggle('dup', inUse(c) && !!flag);
      row.classList.toggle('off', !inUse(c));
      badge.hidden = !text;
      badge.classList.toggle('warn', /^(Already in this deck|No \{\{c1|Missing a side|Duplicate)/.test(text));
      badge.textContent = text;
      return;
    }
    // A card with maths in it shows the drawn formulas under its boxes (only redrawn when its text changed).
    const pv = row.querySelector('.pv-math'), mathSrc = hasMath(c.front) || hasMath(c.back) ? `${c.front}\u0000${c.back}` : '';
    if (pv && pv.dataset.src !== mathSrc) {
      pv.dataset.src = mathSrc;
      pv.hidden = !mathSrc;
      pv.innerHTML = mathSrc ? `<div class="pv-f">${formatHTML(c.front)}</div><div class="pv-b">${formatHTML(c.back)}</div>` : '';
    }
    row.classList.toggle('incomplete', !isComplete(live(c)));
    row.classList.toggle('dup', !!flag);
    const hit = S.updateOld && rowKind[i] !== undefined;          // the row's card, or its reverse card, is already saved
    badge.hidden = !hit && !flag && isComplete(live(c)) && !c.cloze && !c.occlusion && !c.siblings && !makesReverse(c);
    badge.classList.toggle('warn', !isComplete(live(c)) || (!hit && !!flag) || (hit && rowKind[i] === 'edited' && S.overwriteEdited));
    badge.textContent = !isComplete(live(c)) ? 'Missing a side, will be skipped'
      : hit ? matchedBadge(rowKind[i])
      : flag === 'deck' ? 'Already in this deck' : flag ? 'Duplicate of an earlier card'
      : makesReverse(c) ? 'Both directions: makes 2 cards'
      : c.siblings ? `Card type ${c.siblings.ord + 1}: part of a note`
      : c.occlusion ? `Image occlusion: box ${groupIndex(c.occlusion.shapes, c.occlusion.n).k}` : `Cloze card c${c.cloze?.n}: part of a note`;
  });

  const parts = sug ? [RS.summaryHtml({ cards: S.cards, stats: S.sugStats })] : [`Found <b>${plural(complete, 'card')}</b>, ${esc(S.result.format.label)}.`];
  if (S.result.headerSkipped) parts.push('The header row was skipped.');
  if (S.result.images && !anki) {
    parts.push(`${plural(S.result.images, 'note')} ${S.result.images === 1 ? 'has' : 'have'} pictures, which come along too${S.result.extraImages ? ' (the first one on each side)' : ''}.`);
  }
  const prog = S.result.progress;
  // Sounds (Anki imports): how many notes have them, and what could not be kept (and why).
  const snd = soundReport(S.result);
  $('soundRow').hidden = !snd.files.length;
  if (!$('soundRow').hidden) {
    $('ankiSounds').checked = S.bringSounds;
    $('soundInfo').textContent = `About ${sizeText(snd.bytes)}`;
  }
  if (!anki && S.bringSounds && snd.notes) parts.push(`${plural(snd.notes, 'note')} ${snd.notes === 1 ? 'has' : 'have'} sounds, which come along too.`);
  if (!S.bringSounds && snd.files.length && (!anki || S.freeNote)) parts.push(`<span class="warn">${anki ? '' : 'Sounds are left out (Bring sounds is off).'}${S.freeNote ? `${anki ? '' : ' '}${esc(S.freeNote)}` : ''}</span>`);          // (an Anki file's summary line already says sounds are left out; only the reason is a warning)
  const soundsLeft = snd.dropped - (anki ? snd.missing : 0);          // (the tally counts the sounds that are not in the file)
  if (S.bringSounds && soundsLeft) {
    const be = n => (n === 1 ? 'is' : 'are');
    const why = [
      snd.tooBig && `${snd.tooBig} ${be(snd.tooBig)} bigger than 1 MB`,
      !anki && snd.missing && `${snd.missing} ${snd.missing === 1 ? "isn't" : "aren't"} in the file`,
      snd.format && `${snd.format} ${be(snd.format)} a format the app can't keep`,
      snd.extra && `${snd.extra} ${be(snd.extra)} past the 4 allowed on a side`
    ].filter(Boolean);
    parts.push(`<span class="warn">${plural(soundsLeft, 'sound')} ${soundsLeft === 1 ? "wasn't" : "weren't"} imported: ${why.join(', ')}.</span>`);
  }
  // Cards that work in both directions (Anki "Basic (and reversed card)", or the CSV's Both directions column).
  const reversible = S.cards.filter(c => c.reversed).length;
  $('revRow').hidden = !reversible;
  if (reversible) {
    $('makeReverse').checked = S.makeReverse;
    if (!anki) parts.push(S.makeReverse ? `${plural(pairN, 'note')} work${pairN === 1 ? 's' : ''} in both directions, so ${pairN === 1 ? 'it makes' : 'each makes'} 2 cards.`
      : '<span class="warn">Reverse cards are left out (Make the reverse cards too is off).</span>');
  }
  // The other fields of Anki notes (item A) and the note types that have more cards than come in.
  $('fieldsRow').hidden = !S.hasFields;
  const fields = fieldReport(S.result);
  if (S.hasFields) {
    $('keepFields').checked = S.keepFields;
    if (S.keepFields) {
      if (!anki) parts.push('Other fields come along as folded sections.');
      if (fields.pictures) parts.push(`<span class="warn">Pictures in other fields are left out (${fields.pictures}).</span>`);
      const cut = fields.cut + basicFieldsCut(S.result, S.frontCol, S.backCol);
      if (cut) parts.push(`<span class="warn">${plural(cut, 'very long field')} ${cut === 1 ? 'was' : 'were'} shortened or left out.</span>`);
    }
  }
  if (fields.more && !anki) parts.push(`<span class="warn">${plural(fields.more, 'note')} ${fields.more === 1 ? 'has' : 'have'} more card types in Anki (like a listening card); only the first card of each comes in.</span>`);
  // Cards drawn from their note type's card template (anki.js): the Front / Back choice doesn't apply to them.
  const laidOut = S.cards.filter(c => c.templated).length;
  if (laidOut && !anki) parts.push(laidOut === S.cards.length ? "Cards follow the deck's own card layout." : `${plural(laidOut, 'card')} follow${laidOut === 1 ? 's' : ''} the deck's own card layout; Front and Back above apply to the rest.`);
  // Notes with several card types (a templated note type, anki.js siblings): how many notes the cards come from.
  const sibCards = sug ? [] : used.filter(c => c.siblings && isComplete(live(c)));
  const sibNotes = new Set(sibCards.map(c => c.siblings.noteKey)).size;
  if (sibNotes && !anki) parts.push(`<b>${plural(sibNotes, 'note')} → ${plural(sibCards.length, 'card')}</b>: each card type of a note is a card of its own, with its own schedule and history, and Review shows one of a note's cards a day.`);
  // Cloze notes: how many notes the cards come from.
  const notesN = sug ? 0 : new Set(S.cards.filter(c => c.cloze).map(c => c.cloze.noteKey)).size;
  if (notesN && !anki) parts.push(`${plural(notesN, 'cloze note')} make${notesN === 1 ? 's' : ''} these cards: one card for each blank, and Review shows one of them a day.`);
  if (S.result.format.skipped) parts.push(`<span class="warn">${plural(S.result.format.skipped, 'line')} without a blank ${S.result.format.skipped === 1 ? 'was' : 'were'} left out.</span>`);
  // Cloze lines are included automatically; the link keeps them as plain cards (or brings the notes back).
  const hasBlanks = !sug && !!S.pasted && hasClozeLines(S.pasted) && S.result.format.id !== 'table';
  $('clozeNote').hidden = !hasBlanks;
  if (hasBlanks) $('clozeToggle').textContent = S.noCloze ? 'Turn {{c1::…}} lines into cloze notes' : 'Keep {{c1::…}} lines as plain cards';
  if (!sug && S.result.format.id !== 'anki' && S.result.tags?.some(t => t.length)) parts.push('Tags come along too.');
  $('swapBtn').hidden = sug || (S.cards.length > 0 && S.cards.every(c => c.cloze || c.occlusion || c.templated));          // nothing to swap in cloze, occlusion or template-drawn cards, or in suggestions
  // Image-occlusion notes: how many notes the cards come from.
  const occNotes = new Set(S.cards.filter(c => c.occlusion).map(c => c.occlusion.noteKey)).size;
  if (occNotes && !anki) parts.push(`${plural(occNotes, 'image-occlusion note')} make${occNotes === 1 ? 's' : ''} these cards: one card per box. Every box is hidden and you name the highlighted one; Review shows one a day.`);
  const occluded = (S.result.occluded || []).filter(Boolean).length;
  if (occluded && !anki) parts.push(`<span class="warn">${plural(occluded, 'image-occlusion note')} ${occluded === 1 ? 'comes' : 'come'} in as ${occluded === 1 ? 'a plain picture card' : 'plain picture cards'}: the heading on the front, the whole picture on the back (this kind of occlusion note can't be read).</span>`);
  if (S.result.format.id === 'anki' && !prog?.cards) parts.push('This file has no review history: to bring your progress, export from Anki with “Include scheduling information” ticked.');
  $('progRow').hidden = !prog?.cards;
  if (prog?.cards) $('progInfo').textContent = `${plural(prog.reviews, 'review')} on ${plural(prog.cards, 'card')}: due dates and history are rebuilt with FSRS. Off = start them all as new.${oldN && S.updateOld ? ' Cards you already have, with progress here, keep it.' : ''}`;
  // Re-import: cards that are already saved are updated in place (default) or come in again as new cards.
  $('updRow').hidden = !oldN;
  $('editRow').hidden = !oldN || !kinds.edited || !S.updateOld;
  if (oldN) {
    $('updTitle').textContent = kinds.safe ? `Update ${plural(kinds.safe, 'card')} you already have (keeps your progress)` : `You already have ${plural(oldN, 'card')} from this file`;
    $('updateOld').checked = S.updateOld;
    $('updInfo').textContent = `${kinds.safe ? 'Their text, pictures and sounds are replaced by what is in this file. ' : ''}Their deck, due dates and review history stay.${kinds.same ? ` ${kinds.same} already up to date.` : ''} Off = they come in again as new cards, so you get a second copy.`;
  }
  if (!$('editRow').hidden) {
    $('editTitle').textContent = `Overwrite ${plural(kinds.edited, 'card')} you may have edited here too`;
    $('overwriteEdited').checked = S.overwriteEdited;
    $('editInfo').textContent = `${kinds.edited === 1 ? 'This card differs' : 'These differ'} from the file and ${kinds.edited === 1 ? "isn't" : "aren't"} known to be untouched since ${kinds.edited === 1 ? 'it was' : 'they were'} imported (you may have edited ${kinds.edited === 1 ? 'it' : 'them'}, or an older version of the app saved ${kinds.edited === 1 ? 'it' : 'them'}). Off = ${kinds.edited === 1 ? 'it stays' : 'they stay'} as ${kinds.edited === 1 ? 'it is' : 'they are'}; due dates and history are kept either way.`;
  }
  // A big deck: more than 200 MB of pictures and sounds, or more than 50,000 reviews of history (see quota.js).
  if (S.result.format.id === 'anki') for (const w of importWarnings({ mediaBytes: S.ankiMediaBytes, reviews: prog?.reviews || 0, soundBytes: S.bringSounds ? snd.bytes : 0 })) parts.push(`<span class="warn">${esc(w)}</span>`);
  // Cards from several Anki decks: offer to keep them as subdecks of the deck they go into.
  const subs = new Set(subdeckPaths(S.cards.map(c => c.ankiDeck)).filter(p => p.length).map(p => p[0]));
  $('subRow').hidden = !subs.size;
  if (subs.size) $('subInfo').textContent = `Makes ${plural(subs.size, 'subdeck')} (${[...subs].slice(0, 3).join(', ')}${subs.size > 3 ? ', …' : ''}) inside the deck you add them to.`;
  // Anki files: the switches sit in #importOpts behind one summary line and a Change link (open or closed is remembered on this device).
  {
    const isAnki = S.result.format.id === 'anki';
    const any = ['updRow', 'editRow', 'progRow', 'soundRow', 'fieldsRow', 'revRow', 'subRow'].some(id => !$(id).hidden);
    const open = !(isAnki && any) || foldOpen('import-anki');
    $('ankiSum').hidden = !(isAnki && any);
    $('importOpts').hidden = !open;
    $('ankiChange').textContent = open ? 'Done' : 'Change';
    $('ankiChange').setAttribute('aria-expanded', String(open));
    if (isAnki && any) $('ankiSumText').textContent = optionsSummary({
      pictures: S.result.images ? true : undefined,      // (a deck with no pictures says nothing about them)
      sounds: snd.files.length ? S.bringSounds : undefined,
      history: prog?.cards ? $('ankiProg').checked : undefined,
      fields: S.hasFields ? S.keepFields : undefined,
      reverse: reversible ? S.makeReverse : undefined,
      subdecks: subs.size ? $('ankiSubs').checked : undefined,
      update: oldN ? { on: S.updateOld, changed: kinds.safe + (S.overwriteEdited ? kinds.edited : 0), old: oldN } : null,
    });
  }
  if (missing && !anki) parts.push(`<span class="warn">${plural(missing, 'row')} missing a side will be skipped.</span>`);
  if (dups && !anki) parts.push(`<span class="warn">${plural(dups, 'possible duplicate')} flagged.</span>`);
  // (written only when it changed, so a screen reader does not read it out again at every tick)
  // The tally (Anki files): what saving will do, as short "label · number" items. Nothing at zero.
  const cardsAdded = [];          // the Anki card of each card that will be added (a matched card is updated, not added)
  if (anki) S.cards.forEach((c, i) => {
    if (!inUse(c) || !isComplete(live(c))) return;
    if (!matched[i]) cardsAdded.push(c.ankiId || null);
    if (makesReverse(c) && !saved.has(i + ':rev')) cardsAdded.push(c.reversed?.ankiId ?? null);
  });
  const mp = anki && S.updateOld && $('ankiProg').checked ? matchedProgress(matchList, { progress: S.progressHere, reviews: S.result.reviews, times: S.timesHere }) : { fill: [], kept: [] };
  const t = anki ? importTally(S.result, { add: cardsAdded, fill: mp.fill.map(m => m.ankiId), keptProgress: mp.kept.length, update: updN, same: S.updateOld ? kinds.same : 0, kept: S.updateOld && !S.overwriteEdited ? kinds.edited : 0,
    history: $('ankiProg').checked, sounds: S.bringSounds, missingSide: missing, duplicates: dups }) : null;
  const tallyHtml = !t ? '' : [['Add', t.add], ['Update', t.update], ['Up to date', t.upToDate], ['Kept as edited', t.kept], ['With Anki progress', t.progress], ['Start fresh', t.fresh], ['Progress added', t.progressAdded], ['Kept progress here', t.keptProgress], ['Suspended', t.suspended],
    ['Skipped', t.skipped, true], ['Duplicates', t.duplicates, true], ['Missing sounds', t.missingSounds, true], ['Missing pictures', t.missingPictures, true]]
    .filter(([, n]) => n > 0).map(([label, n, warn]) => `<li${warn ? ' class="warn"' : ''}>${label}<span aria-hidden="true"> · </span><b>${n}</b></li>`).join('');
  if ($('tally').dataset.src !== tallyHtml) { $('tally').innerHTML = tallyHtml; $('tally').dataset.src = tallyHtml; }
  $('tally').hidden = !tallyHtml;
  const foundHtml = parts.join(' ');
  if ($('found').dataset.src !== foundHtml || !$('found').textContent) { $('found').innerHTML = foundHtml; $('found').dataset.src = foundHtml; }
  $('dupBtn').hidden = !dups || sug;
  if (sug) fillFilter();

  // The button says where the cards go: the deck's name once it has one. A new deck without a name asks for it above.
  const name = (S.deckId === NEW_DECK ? $('newName').value.trim() : $('deckSel').selectedOptions[0].dataset.name).replace(/\s+/g, ' ');
  const shown = name.length > 32 ? name.slice(0, 31) + '…' : name;
  const total = complete + pairN;          // a reverse card is a card too
  const matchedN = S.updateOld ? oldN : 0, newN = total - matchedN;          // cards that are matched (not added), and cards that are added
  const reading = S.guidCards === undefined;          // the saved cards are still being read: matches are not known yet
  $('saveBtn').textContent = !complete ? 'No complete cards yet' : reading ? 'Checking your cards…'
    : !newN ? (updN ? `Update ${plural(updN, 'card')}` : mp.fill.length ? `Add progress to ${plural(mp.fill.length, 'card')}` : 'Already up to date')
    : name ? `${updN ? `Update ${updN}, add` : 'Add'} ${plural(newN, 'card')} to “${shown}”` : `Name the deck to add ${plural(newN, 'card')}`;   // (the ask is in the button itself: a hint above it overlapped the page)
  $('saveBtn').disabled = !complete || reading || (!newN && !updN && !mp.fill.length);
}

// Leaving the screen while suggestions are being found stops the job (the worker would otherwise run on to its end).
addEventListener('hashchange', () => setTimeout(() => {
  if (S && !document.getElementById('pasteBox')) { clearTimeout(S.sugTimer); clearTimeout(S.pasteTimer); S.sugJob?.cancel(); S.sugJob = null; }
}, 300));

// ---------- suggest cards ----------
// "Suggest cards" reads the text in the paste box for definitions, lists, abbreviations and facts (js/reading-cards.js, in a worker) and shows
// what it found in the preview, with a tick box on each one. The strongest start ticked. What is ticked is saved like any other import,
// with the tag "suggested". The rows and the wording are in js/reading-suggest.js. It all happens on this device.

// Turn suggest mode on or off. Off stops a job that is running and forgets what was kept for the draft.
function setSuggest(on) {
  S.suggest = on;
  $('suggestBtn').hidden = on;
  if (on) return;
  clearTimeout(S.sugTimer);
  S.sugJob?.cancel(); S.sugJob = null;
  S.sugSeq++;                          // a run that finishes after this says nothing
  $('sugStatus').hidden = true; $('sugNote').hidden = true;
  S.restoreSug = null; S.sugStats = null;
  $('sugMissed').hidden = true;
}

// The Suggest cards button (and the choice for a PDF or slides, and the note under a paste that looks like an article).
function startSuggest() {
  const text = $('pasteBox').value;
  if (!text.trim()) { toast('Paste some text first'); return; }
  S.aiMade = false; S.aiAnswer = false; S.aiPending = false; S.blocks = false; S.noCloze = false;
  $('aiNote').hidden = true; $('claudeNote').hidden = true; $('proseNote').hidden = true; $('aiView').hidden = true;
  setSuggest(true);
  S.pasted = text;
  saveDraft(text);
  runSuggest({ focus: true });
}

// Find the suggestions. A run that is overtaken by a newer one (the text changed, Stop, leaving the screen) says nothing.
async function runSuggest({ focus = false } = {}) {
  if (!$('pasteBox')?.isConnected) return;                 // (a timer that fired after the screen was left)
  const text = $('pasteBox').value;
  if (!text.trim()) { setSuggest(false); showResult(null); return; }
  S.sugJob?.cancel();
  const st = S, mine = ++st.sugSeq;
  const stale = () => S !== st || mine !== st.sugSeq || !$('pasteBox')?.isConnected;
  // What was unticked or edited is carried over to the new suggestions (by their keys), and so is what a kept draft brought back.
  const rerun = S.cards.some(c => c.sug);
  S.carry = rerun ? RS.changesOf(S.cards) : S.restoreSug;
  if (!rerun) {         // the first run: show where the suggestions will appear
    $('loadErr').hidden = true;
    S.cards = []; S.result = null;
    $('preview').hidden = false; $('savebar').hidden = true; $('sugBar').hidden = true;
    $('pvTitle').textContent = 'Suggestions';
    $('plist').innerHTML = ''; $('moreNote').hidden = true;
    $('sugMissed').hidden = true;
    $('found').textContent = 'Finding cards in your text…'; $('found').dataset.src = '';
    $('sugNote').hidden = true;
  }
  const bar = $('sugStatus'), label = $('sugStatusText');
  const timer = setTimeout(() => {
    if (stale()) return;
    label.textContent = 'Finding cards… 0%'; bar.hidden = false;
    // The Suggest button hid when the run began, which left focus on the page: Stop is where it can go (and it is what a keyboard user wants).
    if (focus && (!document.activeElement || document.activeElement === document.body)) $('sugStop').focus({ preventScroll: true });
  }, 300);
  let known = [...S.deckFronts];
  try { known = [...entriesFrom(await db.getSettings()).flatMap(e => [e.term, ...(e.aliases || [])]), ...known]; } catch { /* no glossary: the deck's fronts will do */ }
  if (stale()) { clearTimeout(timer); return; }
  const job = runKeywordJob('reading', { text, known }, {
    onProgress: p => { if (!stale() && !bar.hidden) label.textContent = `Finding cards… ${Math.round((p.progress || 0) * 100)}%`; }
  });
  S.sugJob = job;
  const out = await job.promise;
  clearTimeout(timer);
  if (stale()) return;
  S.sugJob = null;
  const onStop = bar.contains(document.activeElement);
  bar.hidden = true;
  // (Stop just went away: a finished run moves on to the list heading below; any other end puts focus back in the text)
  if (onStop) ($('preview').hidden || out.status !== 'done' || !out.result?.suggestions?.length ? $('pasteBox') : $('pvTitle')).focus({ preventScroll: true });
  // Stopped, too long, an error or nothing found: the first time that ends suggest mode with a message; when suggestions are already
  // on the screen (the text was edited) they stay, with their ticks and edits, and the message is a note above them.
  const fail = msg => {
    if (rerun) { $('sugNote').textContent = msg; $('sugNote').hidden = false; S.carry = null; return; }
    setSuggest(false); showError(msg);
  };
  if (out.status === 'done') {
    const { suggestions, stats } = out.result;
    if (!suggestions.length) { fail(RS.NONE_FOUND); return; }
    S.sugStats = stats;
    const missed = $('sugMissed');
    missed.hidden = !stats.unmatched;
    missed.open = false;
    const examples = stats.examples || [];
    missed.querySelector('summary').textContent = stats.unmatched
      ? `${plural(stats.unmatched, 'passage')} without a suggestion` + (stats.unmatched > examples.length ? ` (first ${examples.length} shown)` : '') : '';
    missed.querySelector('ul').replaceChildren(...examples.map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    $('sugNote').hidden = true;
    showResult(RS.toResult(suggestions), false, text);
    S.restoreSug = null;
    performance.mark('suggest-done');
    if (focus) $('pvTitle').focus();          // the heading is the start of the list; Tab goes on from there
    return;
  }
  if (out.status === 'error') console.error(out.message);
  fail(out.status === 'cancelled' ? RS.STOPPED : out.status === 'timeout' ? RS.TIMED_OUT : RS.FAILED);
}

function wireSuggest() {
  $('suggestBtn').addEventListener('click', startSuggest);
  $('proseSuggest').addEventListener('click', startSuggest);
  $('sugStop').addEventListener('click', () => S.sugJob?.cancel());
  $('sugExit').addEventListener('click', () => {
    setSuggest(false);
    showText($('pasteBox').value);
    if (!$('preview').hidden) $('pvTitle').focus();
  });
  // The same AI view as for a PDF, with the pasted text in parts. Nothing is sent from here.
  $('sugAi').addEventListener('click', () => {
    const text = $('pasteBox').value;
    clearTimeout(S.pasteTimer);        // a re-detect still waiting from the last keystroke would bring the preview back over the AI view
    setSuggest(false);
    showResult(null);
    S.part = 0;
    showAiView(textPages(text), false, false);
    $('aiView').scrollIntoView({ block: 'nearest' });
  });
  $('sugKind').addEventListener('change', e => { S.filter = e.target.value; applyFilter(); });
  const tickShown = on => {
    $('plist').querySelectorAll('.prow:not([hidden])').forEach(row => {
      const c = S.cards[+row.dataset.i];
      c.pick = on;
      row.querySelector('.pick').checked = on;
      row.classList.toggle('off', !on);
    });
    refreshFlags();
    saveDraft(S.pasted);
  };
  $('sugAll').addEventListener('click', () => tickShown(true));
  $('sugNone').addEventListener('click', () => tickShown(false));
}

// The suggestions as rows with tick boxes.
function renderSuggestions() {
  $('plist').innerHTML = S.cards.map((c, i) => RS.rowHtml(c, i)).join('');
  autosizeAll($('plist').querySelectorAll('textarea'));
  $('moreNote').hidden = true;
  fillFilter();
  applyFilter();
  refreshFlags();
}
// The "Show" box: All, Ticked and each kind that is there, with how many (the numbers follow the ticks).
function fillFilter() {
  const opts = RS.filterOptions(S.cards), sel = $('sugKind');
  if (!opts.some(o => o.value === S.filter)) S.filter = 'all';
  if ([...sel.options].map(o => o.value).join() === opts.map(o => o.value).join()) opts.forEach((o, i) => { if (sel.options[i].textContent !== o.label) sel.options[i].textContent = o.label; });
  else sel.innerHTML = opts.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  sel.value = S.filter;
}
function applyFilter() {
  $('plist').querySelectorAll('.prow').forEach(row => { row.hidden = !RS.shownBy(S.cards[+row.dataset.i], S.filter); });
}

// ---------- saving ----------
const CARDS_WARNED_KEY = 'study-sprint-cards-warned';       // the 50,000-card heads-up is shown once
const cardsWarnedBefore = () => { try { return localStorage.getItem(CARDS_WARNED_KEY) === '1'; } catch { return false; } };
async function save() {
  let toAdd = S.cards.filter(inUse).map(live).filter(isComplete).map(c => ({ front: c.front.trim(), back: c.back.trim(), tags: c.tags || [], ankiId: c.ankiId, ankiGuid: c.ankiGuid, ankiDeck: c.ankiDeck, pictures: c.pictures, sounds: c.sounds, cloze: c.cloze, siblings: c.siblings, occlusion: c.occlusion, noteExtra: c.noteExtra, noteFields: c.noteFields, typeIn: c.typeIn, reverse: makesReverse(c) ? c.reversed : null }));
  if (!toAdd.length) return;
  // Anki progress: each card's Anki reviews are replayed through FSRS, which needs the scheduler library.
  let replay = null;
  if (S.result?.progress?.cards && $('ankiProg').checked) {
    try {
      const [{ rate }, settings] = await Promise.all([import('./srs.js'), db.getSettings()]);
      // Each card is replayed with the scheduling settings of the deck it goes into (its own, or inherited from the
      // decks it is inside). The exam only matters for the last review, which sets the due date: its retention rises
      // near the exam date. Where the card is placed before the exam is worked out when the queue is built, so it is
      // the same for cards that arrive later.
      replay = (card, entries, decks) => {
        const deck = effectiveDeck(decks, card.deckId);
        const own = deckSchedulerOptions(settings, deck);
        const last = { ...own, retention: examOptions(own, deck).retention };
        return replayHistory(entries, (state, rating, when, isLast) => rate(card.id, state, rating, isLast ? last : own, when), card.id, own.maxInterval);
      };
    } catch (err) {
      console.error(err);
      toast("Couldn't load the scheduler for your Anki progress. Connect to the internet and try again.");
      return;
    }
  }
  let deckId = S.deckId;
  let deckName;
  if (deckId === NEW_DECK) {
    deckName = $('newName').value.trim();
    if (!deckName) {
      $('newName').focus();
      $('newNameRow').scrollIntoView({ block: 'center' });
      toast('Give the new deck a name first');
      return;
    }
  } else {
    deckName = $('deckSel').selectedOptions[0].dataset.name;
  }

  // Read what we need from the page now: the picture step below takes a while, and you may leave the screen meanwhile.
  const saveBtn = $('saveBtn');
  const makeSubdecks = !$('subRow').hidden && $('ankiSubs').checked;
  saveBtn.disabled = true;
  // Files over the size limit that were left out (told at the end). Sounds over 1 MB were already counted when the file was read (anki.js).
  const tooBig = { pictures: 0, sounds: S.bringSounds ? soundReport(S.result).tooBig : 0 };
  try {
    const now = Date.now();
    // created + i keeps the cards in the order they were pasted.
    // A cloze note's cards share a noteId and the note's text; their front and back come from that text (cloze.js).
    const noteIds = new Map();
    let cards = toAdd.map((c, i) => {
      const card = { id: db.newId(), deckId: null, front: c.front, back: c.back, tags: c.tags, created: now + i };
      if (c.ankiGuid) card.ankiGuid = c.ankiGuid;
      if (c.typeIn) card.typeIn = true;
      if (c.noteFields?.length && !c.occlusion) card.noteFields = c.noteFields;       // an Anki note's other fields, shown folded (note-fields.js)
      if (c.cloze) {
        if (!noteIds.has(c.cloze.noteKey)) noteIds.set(c.cloze.noteKey, db.newId());
        Object.assign(card, clozeCard(c.cloze.text, c.cloze.n), { noteId: noteIds.get(c.cloze.noteKey), cloze: c.cloze.n, noteText: c.cloze.text });
        if (c.noteExtra) card.noteExtra = c.noteExtra;
      }
      if (c.siblings) {
        // The cards of an Anki note with several card templates share a noteId (so Review shows one of them a day, like cloze cards);
        // templateOrd is the card's Anki card number, which also keeps them from being taken for a reversed pair (reverse.js isPair).
        const key = 'cards:' + c.siblings.noteKey;
        if (!noteIds.has(key)) noteIds.set(key, db.newId());
        card.noteId = noteIds.get(key);
        card.templateOrd = c.siblings.ord;
      }
      if (c.occlusion) {
        // An image-occlusion note's cards share a noteId too. Their boxes and picture are added below.
        const key = 'occlusion:' + c.occlusion.noteKey;
        if (!noteIds.has(key)) noteIds.set(key, db.newId());
        card.noteId = noteIds.get(key);
        if (c.noteExtra) card.noteExtra = c.noteExtra;
      }
      return card;
    });
    // Image-occlusion cards: the picture is kept larger (2048px), the boxes are turned into fractions of it, and the
    // front and back are made from them (occlusion.js). A note whose picture or boxes can't be used comes in as one
    // plain picture card instead.
    if (toAdd.some(c => c.occlusion)) {
      const drop = await addOcclusion(toAdd, cards, saveBtn, tooBig);
      if (drop.size) { toAdd = toAdd.filter((_, i) => !drop.has(i)); cards = cards.filter((_, i) => !drop.has(i)); }
    }
    // Pictures from an Anki file: unpack, shrink and save each one, then point the card at it.
    const withPics = toAdd.map((c, i) => [c.occlusion ? null : c.pictures, cards[i]]).filter(([p]) => p && S.ankiMedia);
    if (withPics.length) {
      const { processImage, saveImage } = await import('./media.js');
      const done = new Map();          // a picture used on several cards is saved once
      const picture = async name => {
        if (!name) return null;
        if (!done.has(name)) {
          done.set(name, (async () => {
            const got = await S.ankiMedia.get(name);
            if (!got) return null;
            const { type, data } = await processImage(new Blob([got.data], { type: got.type }));
            return saveImage(type, data);
          })().catch(err => { console.error('Skipped a picture', name, err); if (err?.code === 'too_big') tooBig.pictures++; return null; }));
        }
        return done.get(name);
      };
      for (const [n, [pics, card]] of withPics.entries()) {
        saveBtn.textContent = `Adding pictures: ${n + 1} of ${withPics.length}…`;
        const [f, b] = [await picture(pics.front), await picture(pics.back)];
        if (f) card.frontImage = f;
        if (b) card.backImage = b;
      }
    }
    // Sounds from an Anki file: kept exactly as they are (never converted), each file stored once however many cards use it.
    let soundsSkipped = 0;
    const withSounds = toAdd.map((c, i) => [c.sounds, cards[i]]).filter(([sn]) => sn && S.ankiMedia);
    if (withSounds.length) {
      const { saveSound } = await import('./media.js');
      const names = [...new Set(withSounds.flatMap(([sn]) => [...sn.front, ...sn.back]))];      // a sound used on several cards is saved once
      const ids = new Map();                                                                  // name → the saved sound's id
      for (let i = 0; i < names.length; i += 40) {
        saveBtn.textContent = `Adding sounds: ${Math.min(i + 40, names.length)} of ${names.length}…`;
        // (getMany unpacks at most 100 MB per call; names it leaves for later come back in `deferred` and are asked for again.)
        let todo = names.slice(i, i + 40);
        while (todo.length) {
          const found = await S.ankiMedia.getMany(todo), later = new Set(found.deferred || []);
          for (const name of todo) {
            if (later.has(name)) continue;
            try {
              const got = found.get(name);
              if (!got) throw new Error('not in the file');
              ids.set(name, (await saveSound({ name, type: got.type, data: new Uint8Array(got.data).buffer })).id);     // (a copy: a view would drag the whole package along)
            } catch (err) { console.error('Skipped a sound', name, err); if (err?.code === 'too_big') tooBig.sounds++; else soundsSkipped++; }
          }
          todo = todo.length > later.size ? todo.filter(n => later.has(n)) : [];       // (always some progress: a call handles at least one name)
        }
      }
      for (const [sn, card] of withSounds) {
        const f = sn.front.map(n => ids.get(n)).filter(Boolean), b = sn.back.map(n => ids.get(n)).filter(Boolean);
        if (f.length) card.frontSounds = f;
        if (b.length) card.backSounds = b;
      }
    }
    // Nothing is saved until everything is ready; then it all goes in together (see db.addImport).
    let newDecks = [];
    let color;
    if (deckId === NEW_DECK) {
      deckId = db.newId();
      color = DECK_COLORS[Math.floor(Math.random() * DECK_COLORS.length)];
      newDecks.push({ id: deckId, name: deckName, course: '', color, parentId: '', created: now });
    }
    cards.forEach(c => { c.deckId = deckId; });
    // Anki subdecks: make (or reuse) the same subdecks inside the chosen deck, and put each card in its own.
    let made = 0;
    if (makeSubdecks) {
      const all = await db.getDecks();
      color ||= all.find(d => d.id === deckId)?.color;
      const paths = subdeckPaths(toAdd.map(c => c.ankiDeck));
      const found = new Map();                     // 'parentId/name' → deck id
      const subdeck = (parentId, name) => {
        const key = `${parentId}/${name}`;
        if (!found.has(key)) {
          const existing = all.find(d => d.parentId === parentId && d.name === name);
          if (existing) found.set(key, existing.id);
          else {
            const deck = { id: db.newId(), name, course: '', color, parentId, created: now + 1 + made++ };
            newDecks.push(deck);
            all.push(deck);
            found.set(key, deck.id);
          }
        }
        return found.get(key);
      };
      for (const [i, path] of paths.entries()) {
        let id = deckId;
        for (const name of path) id = subdeck(id, name);
        cards[i].deckId = id;
      }
    }
    // Notes that work in both directions: a reverse card for each (reverse.js). Both share a note id and the same change time; the reverse
    // card's history is replayed from its own Anki card.
    const ankiOf = new Map(cards.map((c, i) => [c.id, toAdd[i].ankiId]));
    const reverses = [];
    cards.forEach((card, i) => {
      const r = toAdd[i].reverse;
      if (!r) return;
      card.noteId = db.newId();
      card.noteEditedAt = now;
      const rev = reverseOf(card, db.newId());
      rev.noteEditedAt = now;
      if (r.typeIn) rev.typeIn = true;
      reverses.push(rev);
      ankiOf.set(rev.id, r.ankiId);
    });
    cards.push(...reverses);
    // Cards of a re-imported deck that are already saved are updated in place instead of added again (anki-match.js): the saved card
    // keeps its id, deck, schedule and review history (those live under its id) and takes the new content. The Anki history is not
    // replayed onto it: its own progress is the one to keep. Matching uses the same keys as the preview (anki-match.js), and only runs when the preview had read the saved cards and showed matches.
    // The merge itself happens inside the save (db.addImport `updates`), on the card as it is stored at that moment.
    let plans = [], candidates = [];
    if (S.updateOld && S.shownMatches > 0 && cards.some(c => c.ankiGuid)) {
      const index = indexByGuid(await db.getAll('cards'), S.inside);
      // (the place is read from the cards as they are about to be saved: an occlusion note that fell back to a plain picture is a plain card)
      const items = cards.map(c => ({ guid: c.ankiGuid, slot: slotOf(c) }));
      const found = matchRows(items, index);
      if (found.some(Boolean)) {
        const pairs = found.map((old, i) => (old ? [old, cards[i]] : null)).filter(Boolean);
        const noteMap = noteIdMap(pairs);
        const swap = await reusedMedia(pairs, saveBtn);            // pictures and sounds the card already had, saved again by this import
        const fix = c => { const o = { ...c }; for (const k of MEDIA) if (Array.isArray(o[k])) o[k] = o[k].map(id => swap.get(id) || id); else if (swap.has(o[k])) o[k] = swap.get(o[k]); return o; };
        const mapNote = c => (c.noteId && noteMap.has(c.noteId) ? { ...c, noteId: noteMap.get(c.noteId) } : c);
        const kept = [];
        cards.forEach((c, i) => {
          const fresh = mapNote(fix(c));
          if (!found[i]) { kept.push(fresh); return; }
          candidates.push(...db.usedMediaIds([c]));          // the pictures and sounds this import saved for it (dropped below if nothing ends up using them)
          // (only a suggestion: applyUpdate keeps the saved card's own noteId when it has one)
          plans.push({ id: found[i].id, fresh, noteId: fresh.noteId || found[i].noteId, ankiId: ankiOf.get(c.id) || null, deckId: found[i].deckId });
        });
        cards = kept;
      }
    }
    // Cards that were suspended or buried in Anki come in the same way here (only the cards being added: a card you already have keeps its own state).
    // Buried: until the next day starts, like "Bury until tomorrow" in the card list.
    for (const c of cards) {
      const hold = S.result.holds?.get(ankiOf.get(c.id));
      if (hold === 'suspended') c.suspended = true;
      else if (hold === 'buried') c.buriedUntil = buryUntil(now);
    }
    for (const c of cards) if (c.ankiGuid) c.ankiSig = contentSig(c);          // what the card held when imported: a later re-import can tell if it was edited since
    // A card too large to sync is left out, with the rest of its note (the other blanks, the reverse card), so nothing comes in half.
    const bigNotes = new Set(), bigIds = new Set();
    for (const c of splitTooBig(cards).big) { bigIds.add(c.id); if (c.noteId) bigNotes.add(c.noteId); }
    const countBefore = cards.length;
    if (bigIds.size) cards = cards.filter(c => !bigIds.has(c.id) && !(c.noteId && bigNotes.has(c.noteId)));
    const tooLarge = countBefore - cards.length;
    // Decks (and subdecks) that no new card ended up in are not made: a re-import that only updates cards leaves no empty deck behind.
    if (plans.length) {
      const inUseIds = new Set();
      for (const c of cards) for (let id = c.deckId; id && !inUseIds.has(id); id = newDecks.find(d => d.id === id)?.parentId) inUseIds.add(id);
      newDecks = newDecks.filter(d => inUseIds.has(d.id));
      made = newDecks.filter(d => d.id !== deckId).length;
    }
    const deckGone = !cards.length && (S.deckId === NEW_DECK);          // a new deck that nothing new went into
    if (!cards.length && !plans.length) {         // nothing fits: no deck, no empty import (pictures and sounds saved for these cards are cleaned up later as unused)
      toast(`Nothing was added. ${tooLargeNote(tooLarge, 'out')}.`, { ms: 6000 });
      saveBtn.disabled = false;
      if (saveBtn.isConnected) refreshFlags();
      return;
    }
    let withHistory = 0;
    const states = [], logs = [];
    let unsynced = false;      // signed in, but the sync before the fill didn't finish
    let fillIds = [];          // matched cards with no progress here: they take the file's history, as a new card would (db.addImport checks again as it saves)
    if (replay) {
      const decksNow = [...await db.getDecks(), ...newDecks];
      // A matched card with any progress here (a schedule or a review) is never touched.
      if (plans.length) {
        // Signed in: sync first (at most 10 s, so the save never looks stuck), so a card studied on another device counts as having progress here
        // and is left alone. If that sync can't finish (offline, an error, too slow), cards you already had get no Anki history this time:
        // their reviews from another device may not be here yet. Not signed in: there is no other device, so they fill as usual.
        try {
          const sync = await import('./sync.js');
          if (await sync.account()) {
            const r = navigator.onLine ? await Promise.race([sync.syncNow(), new Promise(ok => setTimeout(() => ok(null), 10000))]) : null;
            if (!r?.ok) unsynced = true;          // (said only if a card would have taken history: see below)
          }
        } catch { /* no sync module: not signed in */ }
        let { fill } = matchedProgress(plans.map(p => ({ id: p.id, ankiId: p.ankiId })), { progress: await db.progressIds(), reviews: S.result.reviews });
        if (unsynced) { unsynced = fill.length > 0; fill = []; }
        const deckOf = new Map(plans.map(p => [p.id, p.deckId]));
        for (const m of fill) {
          const { state, logs: cardLogs } = replay({ id: m.id, deckId: deckOf.get(m.id) }, S.result.reviews.get(m.ankiId), decksNow);
          if (state) states.push(state);
          cardLogs.forEach(l => logs.push({ ...l, cardId: m.id }));
          fillIds.push(m.id);
        }
      }
      cards.forEach(card => {
        const entries = ankiOf.get(card.id) && S.result.reviews.get(ankiOf.get(card.id));
        if (!entries) return;
        const { state, logs: cardLogs } = replay(card, entries, decksNow);
        if (state) { states.push(state); withHistory++; }          // (a card that ends new after a Forget keeps its history but has no progress)
        cardLogs.forEach(l => logs.push({ ...l, cardId: card.id }));
      });
    }
    const cardsBefore = await db.count('cards');
    // The updated cards are saved with the new ones, the way a card edit is saved: db.addImport stamps each with updatedAt (so sync sends it).
    const outcomes = await db.addImport({
      decks: newDecks, cards, reviewLog: logs, cardStates: states, onlyIfNoProgress: fillIds,
      updates: plans.map(p => ({ id: p.id, apply: cur => {
        const out = applyUpdate(cur, p, { now, overwriteEdited: S.overwriteEdited });
        // (an update too large to sync is left out: the card keeps what it has)
        if (out.kind === 'updated' && splitTooBig([out.row]).big.length) return { kind: 'big', row: null };
        return out;
      } }))
    });
    const filled = fillIds.filter(id => !outcomes.skipped.has(id));
    const filledSet = new Set(filled);
    const filledWithState = states.filter(st => filledSet.has(st.cardId)).length;
    const count = kind => outcomes.filter(o => o.kind === kind).length;
    const updated = count('updated'), upToDate = count('same'), held = count('held'), gone = count('gone'), bigUpdates = count('big');
    // Pictures and sounds saved for an update that did not happen, or already held by the card, are not kept.
    try {
      const used = db.usedMediaIds([...cards, ...outcomes.map(o => o.row).filter(Boolean)]);
      await db.discardMedia([...new Set(candidates)].filter(id => !used.has(id)));
    } catch (err) { console.error(err); }
    if (!deckGone) rememberDeck(deckId);
    // Past 50,000 cards: say so once (it is only a heads-up; Settings keeps showing it).
    // (Only for someone signed in to sync: the note is about the account. Settings → Your data keeps showing it.)
    let bigNote = null;
    if (passedCardsWarning(cardsBefore, cardsBefore + cards.length) && !cardsWarnedBefore()) {
      try { if (await (await import('./sync.js')).account()) bigNote = cardsWarning(cardsBefore + cards.length); } catch { /* no sync: no note */ }
    }
    if (bigNote) { try { localStorage.setItem(CARDS_WARNED_KEY, '1'); } catch { /* fine */ } }
    const did = [];
    if (updated) did.push(`Updated ${plural(updated, 'card')} you already had (progress kept)`);
    if (upToDate) did.push(`${plural(upToDate, 'card')} ${upToDate === 1 ? 'was' : 'were'} already up to date`);
    if (filledWithState) did.push(`Anki progress added to ${plural(filledWithState, 'card')} you already had`);
    if (cards.length) did.push(`${did.length ? 'added' : 'Added'} ${plural(cards.length, 'card')} to ${deckName}${made ? ` (${plural(made, 'new subdeck')})` : ''}`);
    const added = `${did.join(', ') || 'Nothing was changed'}${withHistory ? `, ${withHistory} with Anki progress` : ''}${soundsSkipped ? `. ${plural(soundsSkipped, 'sound')} couldn't be kept` : ''}`;
    const left = [...tooBigNotes(tooBig), tooLargeNote(tooLarge, 'out'), tooLargeNote(bigUpdates, 'unchanged'),
      held && `${plural(held, 'card')} you edited here ${held === 1 ? 'was' : 'were'} left as ${held === 1 ? 'it is' : 'they are'}`,
      gone && `${plural(gone, 'card')} ${gone === 1 ? 'was' : 'were'} deleted meanwhile and left out`,
      unsynced && "Couldn't sync first, so Anki progress wasn't added to cards you already had. Import again after syncing to add it"].filter(Boolean);
    const said = left.length ? `${added}. ${left.join('. ')}` : added;
    // Undo takes out exactly what this import added (and puts back the cards it changed), then shows the deck list.
    const undoable = cards.length || updated || filled.length;
    let opts = null;
    if (undoable) {
      const undo = outcomes.undo;
      db.holdMedia();          // the pictures of an updated card stay until the Undo toast is gone (see the clean-up in db.js)
      opts = undoOpts(async () => {
        const out = await db.undoImport(undo);
        // Added cards studied since the import are not lost: they go to Recently deleted with their reviews (restorable there).
        if (out.trashed) { const { keepDeleted } = await import('./trash-lazy.js'); keepDeleted(out.trashed); }
        navReplace('#/decks');
        const also = [out.trashed && `${plural(out.trashed.cards.length, 'card')} you studied or changed since ${out.trashed.cards.length === 1 ? 'is' : 'are'} in Recently deleted`,
          out.edited && `${plural(out.edited, 'card')} you changed since ${out.edited === 1 ? 'was' : 'were'} left as ${out.edited === 1 ? 'it is' : 'they are'}`,
          out.studied && `${plural(out.studied, 'card')} you studied since kept ${out.studied === 1 ? 'its' : 'their'} progress`].filter(Boolean);
        toast(also.length ? `Import undone. ${also.join('. ')}` : 'Import undone', also.length ? { ms: 8000 } : undefined);
      });
    }
    if (bigNote) toast(`${said}. ${bigNote}`, { link: [{ href: '#/settings', label: 'Settings' }, ...(opts ? [opts.link] : [])], ms: 30000 });          // (not held: leaving this screen would close a held toast at once, and the Undo with it)
    else if (opts) toast(said, left.length ? { ...opts, ms: 12000 } : opts);
    else toast(said, left.length ? { ms: 6000 } : undefined);
    // replace() so the back gesture from the deck doesn't land on this finished import.
    // Coming from the first-run start, the first review of the new cards is next.
    let first = null;
    try { first = sessionStorage.getItem(FIRST_REVIEW_KEY); sessionStorage.removeItem(FIRST_REVIEW_KEY); } catch { /* fine */ }
    clearShare();                               // what was shared has been turned into cards
    keepDraft(null);                            // and so has the pasted text
    navReplace(deckGone ? '#/decks' : first === deckId ? `#/welcome/review/${deckId}` : `#/deck/${deckId}`);
  } catch (err) {
    console.error(err);
    toast("Couldn't add the cards. Nothing was saved, so you can try again.");
    saveBtn.disabled = false;
    if (saveBtn.isConnected) refreshFlags();     // puts the button's label back
  }
}

// Where the Add button sits. On a PC it is the bar at the bottom of the page (sticky above the page's end). On a phone or tablet a
// bar stuck to the bottom of the screen covered the "Preview" heading and the "Found…" line whenever they were near the fold, so
// there the button goes after the option switches' box (Update the cards…, Overwrite…, and the rest), under the "Found…" line, and sticks under the header while the list scrolls (css: .savebar in #preview).
function placeSaveBar() {
  const bar = $('savebar'), mq = matchMedia('(max-width:1023.98px)');
  const place = () => {
    if (!bar.isConnected) { mq.removeEventListener('change', place); return; }
    if (mq.matches) $('importOpts').after(bar);
    else if (document.documentElement.dataset.ui === 'modern') $('preview').append(bar);      // Modern: the button ends the preview column, right under its list
    else $('preview').after(bar);
  };
  place();
  mq.addEventListener('change', place);
}

// Updating a card saves its pictures and sounds again (new ids). Where a saved card already holds the very same file (same type and bytes),
// the new copy is not needed: returns Map new id → the id the card already had, so the card keeps pointing at its old file and the copy is
// removed (db.discardMedia). A file that really changed gets its new id, and the old one is cleaned up later like any replaced picture.
async function reusedMedia(pairs, saveBtn) {
  const swap = new Map(), taken = new Set();          // taken: saved ids already given to one new file
  const same = (a, b) => {
    if (!a || !b || a.type !== b.type || a.data.byteLength !== b.data.byteLength) return false;
    const x = new Uint8Array(a.data), y = new Uint8Array(b.data);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  };
  // (the files are compared one at a time, all inside one read, so a big deck does not hold every picture in memory)
  const work = pairs.filter(([old, fresh]) => MEDIA.some(k => [].concat(fresh[k] || []).some(id => ![].concat(old[k] || []).includes(id))));
  return db.withMediaReader(async get => {
    for (const [n, [old, fresh]] of work.entries()) {
      if (saveBtn?.isConnected) saveBtn.textContent = `Checking pictures: ${n + 1} of ${work.length}`;
      for (const k of MEDIA) {
        const had = [].concat(old[k] || []);
        for (const id of [].concat(fresh[k] || [])) {
          if (swap.has(id) || had.includes(id)) continue;
          const copy = await get(id);
          for (const oldId of had) {
            if (oldId === id || taken.has(oldId)) continue;
            if (same(copy, await get(oldId))) { swap.set(id, oldId); taken.add(oldId); break; }
          }
        }
      }
    }
    return swap;
  });
}

// The picture and boxes of the image-occlusion cards being added (cards[i] belongs to toAdd[i]). Returns the indexes of
// cards to leave out: boxes whose group came to nothing, and the extra cards of a note that became a plain picture.
async function addOcclusion(toAdd, cards, saveBtn, tooBig) {
  const { processImage, saveImage, OCCLUSION_SIDE } = await import('./media.js');
  const pictures = new Map();          // 'name|2048' → the saved picture { id, width, height, srcWidth, srcHeight }, or null
  const picture = name => {
    const key = `${name}|${OCCLUSION_SIDE}`;
    if (!pictures.has(key)) {
      pictures.set(key, (async () => {
        const got = await S.ankiMedia?.get(name);
        if (!got) return null;
        const out = await processImage(new Blob([got.data], { type: got.type }), { maxSide: OCCLUSION_SIDE });
        return { ...out, id: await saveImage(out.type, out.data) };
      })().catch(err => { console.error('Skipped a picture', name, err); if (err?.code === 'too_big') tooBig.pictures++; return null; }));
    }
    return pictures.get(key);
  };
  const notes = new Map();             // noteKey → { pic, masks }: worked out once for all the cards of a note
  const plain = new Set();             // notes that came in as one plain picture card
  const drop = new Set();
  let done = 0;
  for (const [i, c] of toAdd.entries()) {
    const o = c.occlusion;
    if (!o) continue;
    if (!notes.has(o.noteKey)) {
      saveBtn.textContent = `Adding pictures: ${++done}…`;
      const pic = o.image ? await picture(o.image) : null;
      notes.set(o.noteKey, { pic, masks: pic ? toFractions(o.shapes, o.pixels, pic.srcWidth, pic.srcHeight) : [] });
    }
    const { pic, masks } = notes.get(o.noteKey);
    const header = String(o.header || '').trim().slice(0, MAX_HEADER);
    // Too many (or bad) boxes would make cards that fail validation, and with them every backup: use a plain picture.
    const good = pic && masks.length && validOcclusion({ n: 1, w: pic.width, h: pic.height, masks });
    if (good) {
      if (!groupsOf(masks).includes(o.n)) { drop.add(i); continue; }      // every box of this group fell outside the picture
      cards[i].backImage = pic.id;
      cards[i].occlusion = { n: o.n, w: pic.width, h: pic.height, ...(header ? { header } : {}), masks };
      Object.assign(cards[i], occFrontBack({ header, masks }, o.n));
    } else {
      if (plain.has(o.noteKey)) { drop.add(i); continue; }
      plain.add(o.noteKey);
      delete cards[i].noteId;
      Object.assign(cards[i], { front: header || 'Diagram', back: c.noteExtra || '' });
      delete cards[i].noteExtra;
      toAdd[i].ankiId = null;          // the first card's Anki history isn't replayed onto the plain picture
      if (pic) cards[i].backImage = pic.id;
    }
  }
  return drop;
}
