// The welcome page a brand-new visitor sees, as HTML (js/onboarding.js makes its buttons work).
// index.html holds a copy of this, so a first visit shows it at once, before any of the app's JavaScript has arrived.
// Keep the two the same: tests/first-view.test.js fails if they differ (`npm run first-view` copies this into index.html).
import { icon } from './ui.js';

// The logo from the page header.
export const MARK = '<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="3" width="22" height="24" rx="4" fill="var(--accent-line)"/><rect x="3" y="6" width="22" height="24" rx="4" fill="var(--accent)"/><path d="M15.5 10l-6 9h4.5l-1 6 6-9h-4.5z" fill="var(--on-accent)"/></svg>';

// The mini card shows what a rating does: the gaps are what the scheduler gives a brand-new card with the default
// settings (learning steps 1m and 10m). It is a picture of the product, so it is the same for everyone.
const DEMO = [['r1', 'Again', '1m'], ['r2', 'Hard', '6m'], ['r3', 'Good', '10m'], ['r4', 'Easy', '8d']];
const demoHTML = () => `
  <div class="lp-card lp-back" aria-hidden="true"></div>
  <div class="lp-card"><span class="lp-deck">Sample deck</span><b class="lp-q">Working memory</b><i class="lp-line"></i><span class="lp-a">Holds about 4 chunks at once</span></div>
  <div class="lp-rates" aria-hidden="true">${DEMO.map(([c, l, t]) => `<span class="${c}"><b>${l}</b>${t}</span>`).join('')}</div>`;

export const pitchHTML = () => `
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
