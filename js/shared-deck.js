// The screen a shared link opens (#/shared/<id>): the deck's name, its first cards and one button that adds a copy to your decks.
// Works without an account. Nothing is saved on this device until the button is tapped.

import * as db from './db.js';
import { $, esc, plural, toast, icon } from './ui.js';
import { formatHTML } from './format.js';
import { getSharedDeck } from './supa.js';
import { isLinkId, readShared, shareError, linkFor } from './share-link.js';
import { replace as navReplace } from './nav.js';
import { SITE } from './sync-config.js';

const SHOWN = 20;          // cards in the preview

const message = (title, text, retry = false) => `<h1>${title}</h1><p>${esc(text)}</p>
  <div class="shared-go">${retry ? '<button class="btn primary" type="button" id="sdRetry">Try again</button>' : '<a class="btn ghost" href="#/decks">Go to Decks</a>'}</div>`;

export async function renderShared(el, id) {
  el.innerHTML = '<p class="note" role="status">Loading the deck…</p>';
  let data = null;
  if (isLinkId(id)) {
    try { data = await getSharedDeck(id); } catch (err) {
      if (!el.isConnected) return;
      console.error(err);
      // (the share-as-a-file wording is for the person making a link)
      const text = err?.code === 'PGRST202' ? "Links aren't available right now. Try again later." : shareError(err, navigator.onLine !== false);
      el.innerHTML = message("Couldn't open this deck", text, true);
      // (drawn again outside the router, so the page title and the focus are set here)
      $('sdRetry').addEventListener('click', async () => {
        await renderShared(el, id);
        const h1 = el.isConnected && el.querySelector('h1');
        if (!h1) return;
        document.title = `${h1.textContent} · Study Sprint`;
        h1.tabIndex = -1;
        h1.focus({ preventScroll: true });
      });
      return;
    }
  }
  if (!el.isConnected) return;          // went to another screen while it loaded
  const shared = readShared(data, db.newId);
  if (shared?.newer) { el.innerHTML = message('Update Study Sprint', 'This deck was shared from a newer version. Close the app, open it again and try the link once more.'); return; }
  if (!shared) { el.innerHTML = message("This link doesn't work", 'The deck was removed, or the link is incomplete.'); return; }

  const { name, decks, cards } = shared;
  const report = SITE.contactEmail
    ? `mailto:${SITE.contactEmail}?subject=${encodeURIComponent('Report a shared deck')}&body=${encodeURIComponent(linkFor(id) + '\n\n')}`
    : SITE.projectUrl;
  el.innerHTML = `
    <div class="screen-head"><div><h1>${esc(name)}</h1><p class="lede">${plural(cards.length, 'card')}${decks.length > 1 ? ` in ${decks.length} decks` : ''}</p></div></div>
    <div class="shared-go"><button class="btn primary" type="button" id="sdAdd">${icon('plus')} Add to my decks</button></div>
    <p class="err" id="sdErr" role="alert" hidden></p>
    <ul class="card section shared-cards" aria-label="Cards">
      ${cards.slice(0, SHOWN).map(c => `<li><div class="sc-front">${formatHTML(c.front)}</div><div class="sc-back">${formatHTML(c.back)}</div></li>`).join('')}
      ${cards.length > SHOWN ? `<li class="sc-more">${plural(cards.length - SHOWN, 'more card')}</li>` : ''}
    </ul>
    <a class="shared-report" href="${esc(report)}">Report this deck</a>`;
  $('sdAdd').addEventListener('click', async () => {
    $('sdAdd').disabled = true;
    try {
      await db.addImport({ decks, cards });
    } catch (err) {
      console.error(err);
      if (!el.isConnected) return;
      $('sdErr').textContent = "Couldn't add the deck. This device may be out of space. Nothing was added.";
      $('sdErr').hidden = false;
      $('sdAdd').disabled = false;
      return;
    }
    toast(`Added ${plural(cards.length, 'card')}`);
    if (el.isConnected) navReplace(`#/deck/${decks[0].id}`);      // (replaces this screen: back doesn't offer to add the deck again)
  });
}
