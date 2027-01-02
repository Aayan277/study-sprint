// The links to your decks: the Link part of the Share sheet (js/share-deck.js) and the list in Settings → Sync → Shared links.
// A link holds a copy of the deck on the server, so changing or deleting the deck here doesn't change it: that is what Update
// link and Remove link are for. The copy itself is made and read by js/share-link.js.

import { $, esc, plural, toast, openSheet, closeSheet } from './ui.js';
import { account } from './sync-state.js';
import { packDeck, linkFor, leftOutText, shareError } from './share-link.js';
import { go as navGo } from './nav.js';

const problem = err => { console.error(err); return shareError(err, navigator.onLine !== false); };

async function copy(text, field) {
  try { await navigator.clipboard.writeText(text); toast('Link copied'); }
  catch { field?.focus(); field?.select(); toast('Press and hold the link to copy it'); }      // (the browser refused: the link is selected)
}
// A remove button asks once more on itself: the first tap changes its words, the second removes.
// Returns true when this tap is the second one.   name: the deck, for screen readers, where the list has several such buttons
function sure(btn, name = '') {
  if (btn.dataset.sure) return true;
  btn.dataset.sure = '1';
  btn.textContent = 'Tap again to remove';
  if (name) btn.setAttribute('aria-label', `Tap again to remove the link to ${name}`);
  return false;
}

// ---------- in the Share sheet ----------
// box: an empty element in the open sheet.   deckCards: the cards of the deck and its subdecks
export async function drawLinkPart(box, deck, decks, deckCards) {
  const signedIn = await account();
  if (!box.isConnected) return;
  if (!signedIn) {
    box.innerHTML = '<button class="btn primary export-opt" type="button" id="lkSignIn"><b>Sign in to share a link</b></button>';
    $('lkSignIn').addEventListener('click', () => { closeSheet(); navGo('#/settings/sync'); });
    return;
  }
  const sync = await import('./sync.js');
  const packed = packDeck(deck, decks, deckCards);
  const cant = packed.tooBig ? shareError({ code: 'share_too_big' }) : !packed.count ? 'No card in this deck works as text alone, so it can only be shared as a file.' : '';
  let link = null, busy = false, used = false;

  const draw = (err = '') => {
    if (!box.isConnected) return;
    box.innerHTML = `
      ${cant && !link ? `<p class="note">${esc(cant)}</p>` : ''}
      ${link ? `<label class="field"><span>Link</span><input id="lkUrl" type="url" readonly value="${esc(linkFor(link))}"></label>
        <div class="lk-btns"><button class="btn primary" type="button" id="lkCopy">Copy link</button>
          ${navigator.share ? '<button class="btn ghost" type="button" id="lkSend">Send link</button>' : ''}
          ${cant ? '' : '<button class="btn ghost" type="button" id="lkUpdate">Update link</button>'}
          <button class="btn danger" type="button" id="lkRemove">Remove link</button></div>`
        : cant ? '' : '<button class="btn primary export-opt" type="button" id="lkMake"><b>Make a link</b></button>'}
      ${cant && !link ? '' : `<p class="note">Anyone with the link can see and copy these cards. ${esc(leftOutText(packed))}</p>`}
      <p class="err" id="lkErr" role="alert" ${err ? '' : 'hidden'}>${esc(err)}</p>`;
    $('lkMake')?.addEventListener('click', () => put('Link ready'));
    $('lkUpdate')?.addEventListener('click', () => put('Link updated'));
    $('lkUrl')?.addEventListener('focus', e => e.target.select());
    $('lkCopy')?.addEventListener('click', () => copy(linkFor(link), $('lkUrl')));
    $('lkSend')?.addEventListener('click', () => { navigator.share({ title: deck.name, url: linkFor(link) }).catch(() => {}); });      // (closing the share sheet is not an error)
    $('lkRemove')?.addEventListener('click', e => { if (sure(e.currentTarget)) run(async () => { await sync.unshareDeck(link); link = null; }, 'Link removed', '#lkMake'); });
  };
  // One request at a time. What had focus is redrawn, so focus moves to what comes next.
  const run = async (fn, done, next) => {
    if (busy) return;
    busy = used = true;
    box.querySelectorAll('button').forEach(b => { b.disabled = true; });
    let err = '';
    try { await fn(); } catch (e) { err = problem(e); }
    busy = false;
    if (!box.isConnected) return;
    draw(err);
    if (!err) { toast(done); box.querySelector(next)?.focus(); }
  };
  const put = done => run(async () => { link = await sync.shareDeck(deck.id, packed.data); }, done, '#lkCopy');

  draw();
  // Does this deck have a link already? Until the answer is here Make a link works too: the server keeps one link per deck.
  const mine = await sync.mySharedDecks().catch(err => { console.error(err); return []; });
  const had = mine.find(s => s.deck === deck.id)?.id;
  if (had && !used) { link = had; draw(); }
}

// ---------- Settings → Sync → Shared links ----------
export async function openSharedLinks() {
  openSheet('<h2 id="sheetTitle">Shared links</h2><div id="lkList"><p class="note" role="status">Loading…</p></div><p class="err" id="lkErr" role="alert" hidden></p>');
  const box = $('lkList');
  const say = t => { const e = $('lkErr'); if (e) { e.textContent = t; e.hidden = !t; } };
  const sync = await import('./sync.js');
  let list;
  try { list = await sync.mySharedDecks(); } catch (err) {
    if (box.isConnected) { box.replaceChildren(); say(err?.code === 'PGRST202' ? "Links aren't available right now. Try again later." : problem(err)); }
    return;
  }
  const draw = () => {
    box.innerHTML = list.length ? `<ul class="lk-list">${list.map(s => `<li><div><b>${esc(s.name)}</b><span>${plural(Number(s.cards) || 0, 'card')}</span></div>
        <div class="lk-btns"><button class="btn ghost" type="button" data-copy="${esc(s.id)}" aria-label="Copy the link to ${esc(s.name)}">Copy link</button>
        <button class="btn danger" type="button" data-remove="${esc(s.id)}" aria-label="Remove the link to ${esc(s.name)}">Remove link</button></div></li>`).join('')}</ul>`
      : '<p>No shared links.</p>';
  };
  if (!box.isConnected) return;
  draw();
  box.addEventListener('click', async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.copy) { copy(linkFor(btn.dataset.copy)); return; }
    if (!sure(btn, list.find(s => s.id === btn.dataset.remove)?.name)) return;
    btn.disabled = true; say('');
    try {
      await sync.unshareDeck(btn.dataset.remove);
      list = list.filter(s => s.id !== btn.dataset.remove);
      if (!box.isConnected) return;
      draw();
      toast('Link removed');
      const title = $('sheetTitle');
      if (title) title.tabIndex = -1;                 // (a heading takes focus only with this)
      (box.querySelector('button') || title)?.focus();
    } catch (err) { btn.disabled = false; say(problem(err)); }
  });
}
