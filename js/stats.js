// The Stats tab: day streak, retention, reviews per day, due forecast, hardest cards and the
// mastery grid. The numbers come from stats-calc.js; this file draws them.
// Charts are plain HTML columns (not images), so they stay sharp and readable on a phone,
// work with the keyboard, and pick up the theme's colors.

import * as db from './db.js';
import { dayStart } from './days.js';
import { subtreeIds, deckChoices, deckPath, effectiveDeck } from './deck-tree.js';
import { examInfo, countdown, badgeClass, readiness } from './exam.js';
import { personalW20, cleanFsrsParams, deckSchedulerOptions } from './sched-settings.js';
import { openDeckPicker } from './deck-picker.js';
import { startStudy } from './today.js';
import { openExamSheet } from './exam-sheet.js';
import { cardLevel } from './decks.js';
import { emptyStartHTML, wireEmptyStart } from './empty-state.js';
import { isOcclusion, occLabel } from './occlusion.js';
import { imgHTML } from './media.js';
import { isHidden } from './browse-logic.js';
import { readyEstimateText, streakFromDays, restDaySet, idleDaySet, calendarFromDays, firstAnswerTime, answerDays, daysAgoStart, retention, reviewsPerDay, dueForecast, hardestCards, recallPatterns, niceMax, dayKey, isAnswerLog, buttonCounts, hourly, difficultyBands, retentionByAge, retentionVerdict, RET_MIN_N, YOUNG_DAYS } from './stats-calc.js';
import { formatInterval } from './queue.js';
import { plainText, mathHTML } from './format.js';
import { normaliseLayout, visibleOrder, pairRows, widths, cardInfo } from './stats-layout.js';
import { esc, plural, icon, foldOpen, saveFold, ring, weekDotsHTML } from './ui.js';

// Where an answer came from, for tooltips.
const SOURCE_NAMES = { review: 'Review', play: 'Play', test: 'Test', anki: 'Anki' };

const LEVELS = [['mature', 'Mature'], ['young', 'Young'], ['learning', 'Learning'], ['new', 'New']];
const LEVEL_NOTE = {
  new: 'Not studied yet',
  learning: 'Still learning (short steps)',
  young: 'Remembered for less than 21 days',
  mature: 'Remembered for 21 days or more'
};

// The fold only exists on phones; from 1024px wide everything is shown (styles.css hides the button).
const PHONE = matchMedia('(max-width:1023px)');
// The listener is added once; each render points onPhoneChange at its own screen.
let onPhoneChange = null;
PHONE.addEventListener('change', () => { try { onPhoneChange?.(); } catch { /* screen is gone */ } });

let deckFilter = 'all';    // kept while the app is open
let period = 30;           // Modern's 7 / 30 / 90 day switch (kept while the app is open); Original always uses 30
const PERIODS = [7, 30, 90];
let selected = null;       // card shown in the mastery detail panel
// Edit mode (js/stats-edit.js): { el, mod, session } while the Stats screen `el` is being edited. It belongs to that screen: a
// redraw of another screen's box starts without it, and the session ends itself when the screen leaves the page.
let edit = null;
let lastEl = null;       // the Stats box drawn last (a page restored from the back/forward cache redraws it)
// A change from sync while editing: draw again into the same box, so edit mode and the scroll stay (a held card is dropped first).
// Returns false when Stats is not being edited (the caller draws a fresh screen).
export function softRefresh() {
  if (!edit || !edit.session.active || !edit.el.isConnected) return false;
  const el = edit.el;
  edit.session.whenNotDragging(() => { if (edit && edit.el === el && el.isConnected) renderStats(el); });
  return true;
}
addEventListener('pageshow', e => {
  if (!e.persisted || !lastEl?.isConnected || !lastEl.querySelector('#edBar') || edit?.session.active) return;
  edit = null; renderStats(lastEl);       // (a dead edit bar must never show)
});

// The review log is big, so Stats avoids reading all of it. The streak and calendar only need how many answers
// each day had (counted by the database, no rows read: only the last year's days are counted, older days only need to say
// whether they had an answer), and the charts only need the last 30 days.
// With a deck picked, only that deck's cards' answers are read (a lookup for each card, not the whole log): the best streak and the
// freeze days in the calendar need that deck's studied days over its whole history.
// What was read is kept until the data changes (db.dataVersion goes up: an answer here, or changes from sync).
let cache = null;       // { day, version, days, recent, older, decks }: each a promise, filled in as needed
const CALENDAR_DAYS = 53 * 7 + 7;       // the calendar shows 53 weeks (at most 371 days back); older days only need to say they had answers
async function loadLogs() {
  // A new day moves "the last 30 days"; a new data version means the log changed.
  if (cache && (cache.day !== dayStart() || cache.version !== db.dataVersion())) cache = null;
  const mine = cache = cache || { day: dayStart(), version: db.dataVersion(), decks: new Map() };
  const keep = (name, read) => {
    if (!mine[name]) mine[name] = read().catch(err => { mine[name] = null; throw err; });
    return mine[name];
  };
  const [days, recent] = await Promise.all([
    keep('days', async () => new Map((await db.getDayCounts({ exactSince: daysAgoStart(CALENDAR_DAYS) })).map(([t, n]) => [dayKey(t), n]))),
    keep('recent', () => db.getLogsSince(daysAgoStart(29)))
  ]);
  // The answers of the cards in `ids`, as answers per day (the Stats deck filter). A small deck is read card by card; a deck that holds
  // most of the cards reads the whole log, which is then cheaper.
  const deckDays = (ids, allCount) => {
    const key = [...ids].sort().join('\n');
    if (!mine.decks.has(key)) {
      const rows = ids.size * 3 <= allCount ? db.getLogsForCards(ids) : db.getAll('reviewLog');
      mine.decks.set(key, rows.then(r => answerDays(r, ids).picked).catch(err => { mine.decks.delete(key); throw err; }));
    }
    return mine.decks.get(key);
  };
  // The last 30 days are already here: the retention split only reads the 80 days before them.
  const older = () => keep('older', () => db.getLogsBetween(daysAgoStart(89) - YOUNG_DAYS * 86400000, daysAgoStart(29)));
  return { days, recent, deckDays, older };
}

// ---------- true retention against the target ----------
// Young and mature cards for the last 7, 30 and 90 days. The split needs each answer's previous answer, so the log is read
// from 21 days before the 90-day window (a card with no earlier answer in that stretch had its last one 21 days or more before,
// which is "mature"). The last 30 days of that are the ones the page already read; only the days before them are read here, after
// the page is drawn, and kept until the data changes, like the other logs.
async function loadRetentionLogs(logs) {
  return (await logs.older()).concat(logs.recent);
}
const RS_PERIODS = [7, 30, 90];
const RS_MIN = 0.5;       // the scale of the dots runs from 50% to 100%
const rsPos = v => +((Math.min(1, Math.max(RS_MIN, v)) - RS_MIN) / (1 - RS_MIN)).toFixed(4);   // 0 to 1 along the track; the CSS keeps it inside the track's ends
const RS_MARK = { on: '✓', under: '▼', over: '▲' };
function retSplitHTML(res, hasLogs, modern) {
  if (!hasLogs) return '<p class="muted">Nothing due in the last 90 days yet.</p>';
  const rowHTML = (label, b, target) => {
    if (!b.n) return `<div class="rs-row"><span class="rs-name">${label}</span><span class="rs-track" aria-hidden="true"></span><span class="rs-val muted">No reviews</span></div>`;
    if (modern && b.n < RET_MIN_N) return `<div class="rs-row"><span class="rs-name">${label}</span><span class="rs-track" aria-hidden="true"></span><span class="rs-val">${b.ok} of ${b.n} remembered</span></div>`;
    const rate = b.ok / b.n;
    const v = retentionVerdict(b, target);            // the same verdict as the health check
    const kind = v.verdict === 'few' ? 'on' : v.verdict;
    const pts = v.gap === null ? 0 : Math.round(Math.abs(v.gap) * 100);
    const word = v.verdict === 'few' ? '' : kind === 'on' ? 'on target' : `${pts} ${pts === 1 ? 'point' : 'points'} ${kind === 'under' ? 'under' : 'above'}`;
    return `<div class="rs-row"><span class="rs-name">${label}</span>
      <span class="rs-track" aria-hidden="true"><i class="rs-dot ${kind}" style="--p:${rsPos(rate)}"></i>${Number.isFinite(target) ? `<i class="rs-target" style="--p:${rsPos(target)}"></i>` : ''}</span>
      <span class="rs-val"><b class="mono">${Math.round(rate * 100)}%</b> <small>of ${b.n}</small>${word ? ` <span class="rs-gap ${kind}"><span aria-hidden="true">${RS_MARK[kind]}</span> ${word}</span>` : ''}</span></div>`;
  };
  return RS_PERIODS.map(d => {
    const r = res[d];
    return `<div class="rs-group" role="group" aria-label="Last ${d} days">
      <div class="rs-head"><b>Last ${d} days</b><span class="muted small">${d === RS_PERIODS[0] && Number.isFinite(r.target) ? `target ${Math.round(r.target * 100)}%` : ''}</span></div>
      ${rowHTML(`Young <small>(&lt;${YOUNG_DAYS}d)</small>`, r.young, r.target)}
      ${rowHTML(`Mature <small>(${YOUNG_DAYS}d+)</small>`, r.mature, r.target)}
    </div>`;
  }).join('') + `<div class="rs-axis muted small" aria-hidden="true"><span class="rs-name"></span><span class="rs-scale"><span>50%</span><span>75%</span><span>100%</span></span><span class="rs-val"></span></div>`;
}

// The mastery grid draws at most this many squares up front; "Show more" adds the rest of a deck.
const TILE_BUDGET = 500, TILE_STEP = 500;

// One formatter each, made once: building a new one per date is slow (the calendar formats hundreds of days).
const SHORT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const LONG = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short' });
const HOUR = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });
const shortDate = t => SHORT.format(t);
const weekday = t => WEEKDAY.format(t);

// ---------- study calendar ----------
// A year of study days as a grid of squares (darker = more answers). Tap or hover a day to see it.
const longDate = t => LONG.format(t);
const dayText = d => `${longDate(d.time)}: ${d.count ? plural(d.count, 'answer') : 'no studying'}${d.frozen ? ' · streak freeze' : d.rest ? ' · day off' : ''}`;
function calendarHTML(cal, now) {
  const todayKey = dayKey(now);
  const shown = cal.weeks.flat().filter(d => !d.future);      // (the squares are mouse and touch only; the date box under them is the keyboard way in)
  let lastMonth = -1;
  const cols = cal.weeks.map((week, wi) => {
    // A month's name over the first week that starts in it.
    const m = new Date(week[0].time).getMonth();
    // (The first column is left unnamed when the next week starts a new month: two names would run together.)
    const nextM = cal.weeks[wi + 1] ? new Date(cal.weeks[wi + 1][0].time).getMonth() : m;
    const label = m !== lastMonth && !(wi === 0 && nextM !== m) ? MONTH.format(week[0].time) : '';
    lastMonth = m;
    return `<span class="cal-m">${esc(label)}</span>` + week.map(d => d.future ? '<i class="fut"></i>'
      : `<i class="lv${d.level}${d.frozen ? ' frz' : d.rest ? ' rest' : ''}${dayKey(d.time) === todayKey ? ' today' : ''}" data-t="${d.time}" data-n="${d.count}"${d.frozen ? ' data-f="1"' : d.rest ? ' data-r="1"' : ''} title="${esc(dayText(d))}"></i>`).join('');
  }).join('');
  return `
    <section class="card section cal-card" aria-labelledby="calTitle">
      <div class="mhead"><h2 id="calTitle">Study calendar</h2>
        <span class="muted small">${plural(cal.daysStudied, 'day')} in the past year · best streak ${plural(cal.longest, 'day')}</span></div>
      <div class="cal" role="img" aria-label="${esc(`Studied on ${cal.daysStudied} of the last ${cal.daysShown} days, ${plural(cal.answers, 'answer')} in all. Longest streak ${plural(cal.longest, 'day')}.${cal.weeks.some(w => w.some(d => d.frozen)) ? ' Days covered by a streak freeze have a diagonal hatch.' : ''}`)}">
        <span class="cal-wd" aria-hidden="true"><b></b><b>Mon</b><b></b><b>Wed</b><b></b><b>Fri</b><b></b><b></b></span>
        <div class="cal-scroll" id="calScroll">
          <div class="cal-grid" id="calGrid" aria-hidden="true">${cols}</div>
        </div>
      </div>
      <div class="cal-foot">
        <label class="cal-pick muted small">Pick a day <input type="date" id="calPick" min="${esc(shown[0] ? dayKey(shown[0].time) : '')}" max="${esc(shown.length ? dayKey(shown[shown.length - 1].time) : '')}"></label>
        <span class="muted small" id="calInfo" aria-live="polite"></span>
        <span class="cal-key muted small" aria-hidden="true">Less <i class="lv0"></i><i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><i class="lv4"></i> More</span>
        <span class="cal-key cal-key2 muted small" aria-hidden="true"><i class="lv0 frz"></i> Streak freeze <i class="lv0 rest"></i> Day off</span>
      </div>
    </section>`;
}
function wireCalendar(el, shortCal) {
  const box = el.querySelector('#calScroll');
  if (!box) return;
  const grid = el.querySelector('#calGrid');
  // Squares sized to the card: as big as fits the weeks shown (up to 30px), but never under 22px on a touch screen (14px with a mouse).
  // A full year does not fit a phone at that size, so it scrolls, newest weeks first, as before.
  const card = el.querySelector('.cal-card'), weeks = grid.querySelectorAll('.cal-m').length;
  const sizeCells = () => {
    const room = box.clientWidth;
    if (!room || !weeks || !card) return false;
    const min = matchMedia('(pointer:coarse)').matches ? 22 : 14;
    const c = Math.max(min, Math.min(30, Math.floor((room - 3 * (weeks - 1) - 2) / weeks)));
    if (card.style.getPropertyValue('--c') === c + 'px') return false;
    card.style.setProperty('--c', c + 'px');
    return true;
  };
  // The whole year only when it fits the card at a normal square size (14px + 3px gap); otherwise the short version, as on a phone.
  if (shortCal && box.clientWidth && weeks * 17 > box.clientWidth) {
    const html = shortCal();
    if (html) { card.outerHTML = html; wireCalendar(el); return; }
  }
  sizeCells();
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (sizeCells()) box.scrollLeft = box.scrollWidth; }).observe(box);   // (back to the newest weeks only when the squares changed size)
  // Start scrolled to the newest weeks (on the right). A month name that starts before the left edge would show
  // as a cut-off "un", so those are hidden until you scroll back to them.
  const hideCutLabels = () => grid.querySelectorAll('.cal-m').forEach(m => { m.style.visibility = m.offsetLeft - grid.offsetLeft < box.scrollLeft - 1 ? 'hidden' : ''; });
  box.scrollLeft = box.scrollWidth;
  hideCutLabels();
  box.addEventListener('scroll', hideCutLabels, { passive: true });
  const showCell = cell => {
    grid.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
    cell.classList.add('sel');
    el.querySelector('#calInfo').textContent = dayText({ time: +cell.dataset.t, count: +cell.dataset.n, frozen: !!cell.dataset.f, rest: !!cell.dataset.r });
  };
  grid.addEventListener('click', e => {
    const cell = e.target.closest('i[data-t]');
    if (cell) showCell(cell);
  });
  // The keyboard way (WCAG 2.1.1): the "Pick a day" date box shows the same line, and the square is marked and scrolled into view.
  const pick = el.querySelector('#calPick');
  pick?.addEventListener('change', () => {
    const cell = [...grid.querySelectorAll('i[data-t]')].find(c => dayKey(+c.dataset.t) === pick.value);
    if (!cell) { if (pick.value) el.querySelector('#calInfo').textContent = 'No calendar square for that day.'; return; }
    showCell(cell);
    cell.scrollIntoView({ inline: 'center', block: 'nearest' });
  });
}

// ---------- mastery grid ----------
// One square per card, but only the first TILE_BUDGET are drawn at once: ten thousand buttons would freeze a phone.
const tileHTML = (c, lvl) => `<button type="button" class="mtile lv-${lvl}" data-card="${esc(c.id)}" aria-pressed="${selected === c.id}" aria-label="${esc(plainText(c.front))}: ${lvl}"></button>`;
const moreText = left => `Show ${left > TILE_STEP ? `${TILE_STEP.toLocaleString()} more (${left.toLocaleString()} left)` : plural(left, 'more card')}`;
// A deck's own cards, oldest first. All decks are grouped in one pass over the cards (kept per cards array); a deck is sorted only
// when its tiles are drawn, so a deck that gets no tiles (the budget is used up) costs just its count.
const deckGroups = new WeakMap();      // cards array -> Map(deckId -> { list, sorted })
function groupOf(cards, deckId) {
  let g = deckGroups.get(cards);
  if (!g) {
    g = new Map();
    for (const c of cards) { let e = g.get(c.deckId); if (!e) g.set(c.deckId, e = { list: [], sorted: false }); e.list.push(c); }
    deckGroups.set(cards, g);
  }
  return g.get(deckId) || { list: [], sorted: true };
}
const deckCount = (cards, deckId) => groupOf(cards, deckId).list.length;
const deckCards = (cards, deckId) => {
  const e = groupOf(cards, deckId);
  if (!e.sorted) { e.list.sort((a, b) => a.created - b.created); e.sorted = true; }
  return e.list;
};
function masteryGridHTML(decks, inside, cards, statesById) {
  let budget = TILE_BUDGET;
  return deckChoices(decks, inside).map(({ id }) => decks.find(d => d.id === id)).map(d => {
    const n = deckCount(cards, d.id);
    if (!n) return '';
    const shown = Math.min(n, budget);
    budget -= shown;
    const dc = shown ? deckCards(cards, d.id) : [];       // (a deck with no tiles to draw is not sorted)
    return `<div class="mdeck" data-deck="${esc(d.id)}" data-shown="${shown}">${inside?.size === 1 ? '' : `<h3>${esc(deckPath(decks, d.id))}</h3>`}
      <div class="mtiles">${dc.slice(0, shown).map(c => tileHTML(c, cardLevel(statesById.get(c.id)))).join('')}</div>
      ${shown < n ? `<button type="button" class="btn ghost small mmore">${moreText(n - shown)}</button>` : ''}</div>`;
  }).join('');
}

// A figure worked out the first time it is read (and not at all if no card shows it).
function lazyValues(defs) {
  const out = {};
  for (const [k, f] of Object.entries(defs)) {
    let v, done = false;
    Object.defineProperty(out, k, { get() { if (!done) { v = f(); done = true; } return v; } });
  }
  return out;
}

export async function renderStats(el) {
  if (edit && edit.el !== el) { edit.session.end(); edit = null; }       // (a new visit to Stats starts out of edit mode)
  if (edit && !edit.session.active) edit = null;
  if (edit) await edit.session.settled();            // a change still being saved is read back, not overwritten
  lastEl = el;
  // (The kept reads of the cards and schedules are only read here, never sorted or changed.)
  const [decks, allCards, states, logs, settings] = await Promise.all([db.getDecks(), db.getAllCached('cards', { shared: true }), db.getAllCached('cardStates', { shared: true }), loadLogs(), db.getSettings()]);
  if (!el.isConnected) return;
  decks.sort((a, b) => a.created - b.created);
  if (deckFilter !== 'all' && !decks.some(d => d.id === deckFilter)) deckFilter = 'all';
  const statesById = new Map(states.map(s => [s.cardId, s]));
  const now = Date.now();

  // Everything below the filter uses the chosen deck. The streak counts studying in any deck.
  // A deck includes its subdecks.
  const inside = deckFilter === 'all' ? null : subtreeIds(decks, deckFilter);
  const cards = inside ? allCards.filter(c => inside.has(c.deckId)) : allCards;
  const ids = inside ? new Set(cards.map(c => c.id)) : null;
  // The streak counts every deck. The calendar and charts use the chosen deck's answers.
  const allDays = logs.days;
  const pickedDays = inside ? await logs.deckDays(ids, allCards.length) : allDays;
  if (!el.isConnected) return;
  // The days the retrospective cards cover: Modern's switch (7, 30 or 90); Original is always 30. 30 days or fewer are already read; 90 adds
  // the older stretch the retention split reads (kept in the same cache), never rescaled from 30.
  const modern = document.documentElement.dataset.ui === 'modern';
  const days = modern && PERIODS.includes(period) ? period : 30;
  let periodLogs = logs.recent;
  if (days > 30) {
    const since = daysAgoStart(days - 1);
    periodLogs = (await logs.older()).filter(l => l.timestamp >= since).concat(logs.recent);
    if (!el.isConnected) return;
  }
  const recent = ids ? periodLogs.filter(l => ids.has(l.cardId)) : periodLogs;
  const planned = restDaySet(settings), idle = idleDaySet(settings);
  const rest = new Set([...planned, ...idle]);          // (a day with nothing due is as safe as a day off)
  const streak = streakFromDays(allDays, now, { rest: planned, idle });
  // Each card's figures are worked out only when the card is shown (Customise Stats can hide any of them).
  const D = lazyValues({
    ret: () => retention(recent, now, days),
    perDay: () => reviewsPerDay(recent, now, days),
    forecast: () => dueForecast(cardStates, now),
    hardest: () => hardestCards(cards, statesById, recent, now, 10, days),
    patterns: () => recallPatterns(cards.filter(c => !isHidden(c, now)), recent, now, days),
    leechCount: () => cards.filter(c => (c.tags || []).includes('leech')).length,
    totalDays: () => D.perDay.reduce((n, d) => n + d.total, 0),
    // The whole past year, with empty squares before the first study day. wireCalendar swaps in the short version (from the first study
    // month) when the year does not fit the card at a normal square size (a phone, a half-width card).
    cal: () => calendarFromDays(pickedDays, now, 53, { rest }),
    buttons: () => buttonCounts(recent, now, days),
    hours: () => hourly(recent, now, days),
    bands: () => difficultyBands(cardStates)
  });
  const cardStates = cards.map(c => statesById.get(c.id));
  const counts = { new: 0, learning: 0, young: 0, mature: 0 };
  cards.forEach(c => counts[cardLevel(statesById.get(c.id))]++);
  // "More stats" is folded on phones; computers show everything (styles.css), so this only matters under 1024px.
  const moreOpen = foldOpen('stats-more');
  const hourName = h => HOUR.format(new Date(2000, 0, 1, h));
  // Settings → Appearance → "Exam readiness in Stats" (on by default, this device only). On: a searchable deck picker, and
  // when one course is picked, a readiness header with Mastery right below it. Off: the plain deck list and no header.
  const scoped = settings.statsReadiness !== false;
  const course = scoped && deckFilter !== 'all' ? decks.find(d => d.id === deckFilter) : null;
  const masteryHTML = up => `
    <section class="card section stats-mastery${up ? ' up' : ''}" aria-labelledby="mTitle">
      <div class="mhead"><h2 id="mTitle">Mastery</h2><span class="muted small">${counts.mature} of ${plural(cards.length, 'card')} mature</span></div>
      <div class="mbar" aria-hidden="true">${LEVELS.map(([k]) => counts[k] ? `<span class="lv-${k}" style="width:${(counts[k] / cards.length * 100).toFixed(2)}%"></span>` : '').join('')}</div>
      <div class="legend">${LEVELS.map(([k, name]) => `<span><i class="sw lv-${k}"></i>${name} <b>${counts[k]}</b></span>`).join('')}</div>
      <div class="mdetail" id="mDetail" aria-live="polite"></div>
      <div id="mGrid">${masteryGridHTML(decks, inside, cards, statesById)}</div>
    </section>`;
  // The header for one course: how many of its cards you would still remember (90% or better) on exam day, or today
  // when there is no exam, if you stopped reviewing now.
  const exam = course ? examInfo(effectiveDeck(decks, course.id)) : null;
  const readyHTML = () => {
    const r = readiness(cards, statesById, exam ? exam.start : now, personalW20(settings));
    const pct = Math.round(r.share * 100);
    const seen = cards.length - counts.new;
    const share = k => `${(counts[k] / Math.max(1, cards.length) * 100).toFixed(2)}%`;
    return `
    <section class="card ready-card" aria-labelledby="readyTitle">
      ${ring(r.share, 76, 7, `<b>${pct}<small>%</small></b>`, 'ready-ring')}
      <div class="ready-txt">
        <div class="ready-row"><h2 id="readyTitle">${exam ? 'Exam readiness' : 'Readiness today'}</h2>${exam ? `<span class="${badgeClass(exam)}">${esc(countdown(exam))}</span>` : ''}</div>
        <p class="ready-line"><b>${seen}</b>/${cards.length} seen · <b>${counts.mature}</b> mature</p>
        <div class="mbar" aria-hidden="true"><span class="lv-mature" style="width:${share('mature')}"></span><span class="lv-young" style="width:${share('young')}"></span><span class="lv-learning" style="width:${share('learning')}"></span></div>
        <details class="fine ready-fine"><summary>How sure is this?</summary><p>${esc(readyEstimateText(cleanFsrsParams(settings.fsrsParams)))}</p></details>
        <div class="ready-acts">
          ${exam ? '<button class="btn primary small" type="button" id="readyPrep">' + icon('target') + ' Exam prep</button>' : '<button class="btn primary small" type="button" id="readyExam">' + icon('calendar') + ' Add exam date</button>'}
          <button class="btn ghost small" type="button" id="readyTest">Practice test</button>
          <a class="btn ghost small" href="#/deck/${esc(course.id)}">Open deck</a>
        </div>
      </div>
    </section>`;
  };
  const editing = !!edit && edit.el === el;
  const customBtn = editing ? '' : `<button type="button" class="btn ghost stats-custom" id="editBtn">${icon('edit')}<span>Edit</span></button>`;
  // Modern only: the 7 / 30 / 90 day switch, a group of buttons (aria-pressed) that sits with Edit on the right.
  const periodHTML = modern ? `<div class="stats-period" role="group" aria-label="Time period">${PERIODS.map(n =>
    `<button type="button" class="period-btn" data-period="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div>` : '';
  const deckCtl = scoped ? `
      <button type="button" class="pick-btn" id="sDeckBtn" aria-haspopup="dialog" aria-label="Show stats for: ${esc(deckFilter === 'all' ? 'All decks' : deckPath(decks, deckFilter))}. Change deck">
        ${icon('search')}${course ? `<i class="dot" style="background:${esc(course.color)}"></i>` : ''}<span>${esc(deckFilter === 'all' ? 'All decks' : deckPath(decks, deckFilter))}</span>${icon('down')}</button>` : `
      <select id="sDeck" class="select" aria-label="Show stats for">
        <option value="all">All decks</option>
        ${deckChoices(decks).map(d => `<option value="${esc(d.id)}" ${d.id === deckFilter ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
      </select>`;
  const scopeHTML = modern ? `
    <div class="stats-scope">${deckCtl}
      <div class="stats-end">${periodHTML}${customBtn}</div>
    </div>` : scoped ? `
    <div class="stats-scope">${deckCtl}
      ${customBtn}
    </div>` : `
    <div class="filter-row">${deckCtl}
      ${customBtn}
    </div>`;

  // The cards, each drawn only when it is shown (Customise Stats: js/stats-layout.js). Their order and widths come from the
  // saved layout; the markup of each card is unchanged.
  // Keep the existing lifetime ranking as the default. All views use
  // the same card previews and the same cap on the size of a drill.
  let hardView = 'all';
  const hardRows = () => hardView === 'all' ? D.hardest : D.patterns[hardView].slice(0, 10);
  const drillIds = () => hardRows().filter(h => !isHidden(h.card, now)).map(h => h.card.id);
  const hardDetail = h => {
    if (hardView === 'all') return `${h.lapses ? `Forgotten ${h.lapses}×` : ''}${h.lapses && h.misses ? ' · ' : ''}${h.misses ? `missed ${h.misses}× in ${days} days` : ''}`;
    if (hardView === 'improving') return `Missed on ${h.missed} days · recalled on the last ${h.sinceMiss} study days`;
    const last = h.sinceMiss ? 'recalled last time' : `last miss ${shortDate(dayStart(h.lastMiss))}`;
    return `Missed on ${h.missed} of ${h.attempts} review days · ${last}`;
  };
  const hardContent = () => {
    const rows = hardRows();
    if (!rows.length) return '<p class="muted">No hard cards yet.</p>';
    return `<ol class="hard-list" id="hardList">${rows.map((h, i) => `
      <li${i >= HARD_SHOWN ? ' data-more hidden' : ''}>${hardRow(h.card)}
        <div class="n">${hardDetail(h)}</div></li>`).join('')}</ol>
      ${rows.length > HARD_SHOWN ? `<button class="btn ghost small hard-all" type="button" id="hardAll" aria-expanded="false" aria-controls="hardList">Show all ${rows.length}</button>` : ''}`;
  };
  const hardViews = () => {
    const { repeat, improving } = D.patterns;
    if (!repeat.length && !improving.length) return '';
    const view = (key, label) => `<button type="button" class="tchip" data-pattern="${key}" aria-pressed="${key === hardView}">${label}</button>`;
    return `<div class="chips hard-views" role="group" aria-label="Card history">
      ${view('all', 'Overall')}
      ${repeat.length ? view('repeat', 'Repeat misses') : ''}
      ${improving.length ? view('improving', 'Improving') : ''}</div>`;
  };
  const parts = {
    streak: () => `
      <div class="card pc-streak">
        <h2>${course ? 'Overall streak' : 'Day streak'}</h2>
        <div class="big">${streak.days}<small>${streak.days === 1 ? 'day' : 'days'}</small></div>
        ${weekDotsHTML(streak.week)}
        <p class="frz-note"><button class="link" type="button" id="planRest">Plan a day off</button></p>
      </div>`,
    retention: () => modern && D.ret.total > 0 && D.ret.total < RET_MIN_N ? `
      <div class="card pc-ret">
        <h2>Retention</h2>
        <p><span class="big">${D.ret.remembered} <small>of</small> ${D.ret.total}</span> remembered · ${days} days</p>
      </div>` : `
      <div class="card pc-ret">
        <h2>Retention</h2>
        <div class="big">${D.ret.rate === null ? '–' : Math.round(D.ret.rate * 100)}<small>${D.ret.rate === null ? '' : '%'}</small></div>
        <p>${D.ret.total ? `${D.ret.remembered} of ${D.ret.total} remembered · ${days} days` : `Nothing due in the last ${days} days yet.`}</p>
      </div>`,
    rs: () => `
    <section class="card section rs-card" aria-labelledby="rsTitle">
      <div class="mhead"><h2 id="rsTitle">Retention vs target</h2>${modern ? '<span class="muted small rs-periods">7 / 30 / 90 days</span>' : ''}</div>
      <div id="retSplit"><p class="muted">Working it out…</p></div>
    </section>`,
    cal: () => calendarHTML(D.cal, now),
    perDay: () => `
    <section class="card section">
      <div class="mhead"><h2>Reviews per day</h2><span class="muted small">${plural(D.totalDays, 'answer')} in ${days} days</span></div>
      ${columnChart({
        id: 'perDay', rows: D.perDay, value: d => d.total,
        x: (d, i, all) => i === 0 ? shortDate(d.time) : i === all.length - 1 ? 'Today' : i === Math.floor(all.length / 2) ? shortDate(d.time) : '',
        tip: d => [`${plural(d.total, 'answer')}`, `${dayKey(d.time) === dayKey(now) ? 'Today' : shortDate(d.time)} · ${d.review} review, ${d.play} play`],
        tableHead: ['Day', 'Review', 'Play', 'Total'],
        tableRow: d => [shortDate(d.time), d.review, d.play, d.total],
        label: `Answers per day for the last ${days} days, from Review and Play`
      })}
    </section>`,
    forecast: () => `
    <section class="card section">
      <div class="mhead"><h2>Due in the next 7 days</h2><span class="muted small">${plural(D.forecast.reduce((n, d) => n + d.count, 0), 'card')}</span></div>
      ${columnChart({
        id: 'forecast', rows: D.forecast, value: d => d.count,
        x: (d, i) => i === 0 ? 'Today' : weekday(d.time),
        tip: (d, i) => [plural(d.count, 'card'), i === 0 ? 'Scheduled for today (before daily limits)' : `Due ${weekday(d.time)} ${shortDate(d.time)}`],
        tableHead: ['Day', 'Cards due'],
        tableRow: (d, i) => [i === 0 ? 'Today' : `${weekday(d.time)} ${shortDate(d.time)}`, d.count],
        label: 'Cards due on each of the next 7 days'
      })}
    </section>`,
    hardest: () => `
    <section class="card section stats-hardest" aria-labelledby="hardTitle">
      <div class="mhead"><h2 id="hardTitle">Hardest cards</h2>
        <button class="btn ghost small" type="button" id="drillBtn" ${drillIds().length ? '' : 'hidden'}>Review these</button></div>
      ${hardViews()}
      <div id="hardContent">${hardContent()}</div>
      ${D.leechCount ? `<p class="hard-fix"><a class="link" href="#/browse/leech" id="leechFix">${plural(D.leechCount, 'card')} to fix</a></p>` : ''}
    </section>`,
    buttons: () => `
    <section class="card section" aria-labelledby="btnTitle">
      <div class="mhead"><h2 id="btnTitle">Answer buttons · ${days} days</h2></div>
      ${[['learning', 'Learning', D.buttons.learningRight], ['review', 'Reviews', D.buttons.reviewRight]].map(([k, name, right]) => {
        const row = D.buttons[k], n = row.reduce((a, b) => a + b, 0);
        return `<div class="btn-row"><div class="btn-row-head"><b>${name}</b><span class="muted small">${n ? `${right}% right · ${plural(n, 'answer')}` : 'No answers yet'}</span></div>
          <div class="btn-bar" role="img" aria-label="${esc(`${name}: ${['Again', 'Hard', 'Good', 'Easy'].map((b, i) => `${b} ${row[i]}`).join(', ')}`)}">
            ${n ? row.map((c, i) => c ? `<span class="b${i + 1}" style="width:${(c / n * 100).toFixed(2)}%" title="${['Again', 'Hard', 'Good', 'Easy'][i]}: ${c}">${c / n >= 0.12 ? c : ''}</span>` : '').join('') : ''}</div></div>`;
      }).join('')}
      <div class="legend"><span><i class="sw b1"></i>Again</span><span><i class="sw b2"></i>Hard</span><span><i class="sw b3"></i>Good</span><span><i class="sw b4"></i>Easy</span></div>
    </section>`,
    hours: () => `
    <section class="card section">
      <div class="mhead"><h2>Time of day · ${days} days</h2></div>
      ${columnChart({
        id: 'hours', rows: D.hours, value: d => d.total,
        x: d => (d.hour % 6 === 0 ? hourName(d.hour) : ''),
        tip: d => [plural(d.total, 'answer'), `${hourName(d.hour)}${d.total ? ` · ${Math.round(d.right / d.total * 100)}% right` : ''}`],
        tableHead: ['Hour', 'Answers', 'Right'],
        tableRow: d => [hourName(d.hour), d.total, d.total ? `${Math.round(d.right / d.total * 100)}%` : '–'],
        label: `Answers in each hour of the day over the last ${days} days`
      })}
      ${(() => {
        const best = D.hours.filter(h => h.total >= 10).sort((a, b) => b.right / b.total - a.right / a.total)[0];
        return best ? `<p class="note">Best hour: <b>${hourName(best.hour)}</b> (${Math.round(best.right / best.total * 100)}%).</p>` : '';
      })()}
    </section>`,
    difficulty: () => `
    <section class="card section">
      <div class="mhead"><h2>Difficulty</h2><span class="muted small">${plural(D.bands.reduce((n, b) => n + b.count, 0), 'studied card')}</span></div>
      ${columnChart({
        id: 'difficulty', rows: D.bands, value: d => d.count,
        x: d => (d.band === 1 ? 'Easy' : d.band === 10 ? 'Hard' : d.band === 5 ? '5' : ''),
        tip: d => [plural(d.count, 'card'), `Difficulty ${d.band} of 10`],
        tableHead: ['Difficulty', 'Cards'],
        tableRow: d => [`${d.band} of 10`, d.count],
        label: 'How many studied cards are at each FSRS difficulty, from 1 (easiest) to 10 (hardest)'
      })}
    </section>`,
    mastery: () => masteryHTML(false)
  };
  const layout = normaliseLayout(settings.statsLayout);
  // With one course picked, its readiness card and Mastery sit side by side at the top, as long as Mastery is still last.
  const masteryUp = !editing && !!course && !layout.hidden.includes('mastery') && layout.order[layout.order.length - 1] === 'mastery';
  const shown = visibleOrder(layout, masteryUp ? ['mastery'] : []);
  const rows = pairRows(layout, shown);
  const width = widths(layout, shown);
  const tag = (html, attrs) => html.replace(/^\s*<(\w+)/, `<$1 ${attrs}`);
  const place = id => `data-card="${id}" data-w="${width.get(id)}"`;
  // Day streak and Retention that share a row stay one block (a joined band on phones); alone, each gets its own.
  const pair = rows.some(r => r[0] === 'streak' && r[1] === 'retention');
  const html = id => {
    if (editing) {          // every card is its own piece with its controls (Day streak and Retention too, never a joined pair)
      const card = id === 'streak' || id === 'retention' ? `<div class="pgrid one">${parts[id]()}</div>` : parts[id]();
      return edit.mod.unitHTML(id, card, layout);
    }
    if (id === 'streak' && pair) return `<div class="pgrid" data-w="full">${tag(parts.streak(), 'data-card="streak"')}${tag(parts.retention(), 'data-card="retention"')}</div>`;
    if (id === 'retention' && pair) return '';
    if (id === 'streak' || id === 'retention') return `<div class="pgrid one" data-w="${width.get(id)}">${tag(parts[id](), `data-card="${id}"`)}</div>`;
    return tag(parts[id](), place(id));
  };
  // The page is built in exactly the order it shows (so Tab follows the eye). On a phone the "More stats" cards that come after
  // the last other card sit in a fold; the page is drawn again when the window crosses 1024px. (Editing shows every card, unfolded.)
  let cut = shown.length;
  if (PHONE.matches && !editing) while (cut > 0 && cardInfo(shown[cut - 1]).more) cut--;
  const foldIds = shown.slice(cut);
  const moreNames = foldIds.map(id => cardInfo(id).name).map((n, i) => (i ? n.toLowerCase() : n)).join(', ');
  const body = shown.slice(0, cut).map(html).join('\n') + (foldIds.length ? `
    <section class="more-stats">
      <button class="more-toggle" type="button" id="moreBtn" aria-expanded="${moreOpen}" aria-controls="moreBody">
        <span>More stats</span><span class="muted small">${esc(moreNames)}</span>${icon('chevron')}</button>
      <div class="more-body" id="moreBody" ${moreOpen ? '' : 'hidden'}>
        ${foldIds.map(html).join('\n')}
      </div>
    </section>` : '');

  const keep = editing ? edit.session.beforeRender() : null;       // the scroll and the focused control survive the redraw
  el.innerHTML = `
    ${editing ? edit.mod.editBarHTML() : ''}
    <div class="screen-head${modern && allCards.length ? ' stats-head' : ''}"><div><h1>Stats</h1></div>${modern && allCards.length ? scopeHTML : ''}</div>
    ${!allCards.length ? emptyStartHTML({ courseId: decks.length === 1 ? decks[0].id : '' }) : `
    ${modern ? '' : scopeHTML}
    ${course ? (masteryUp ? readyHTML() + masteryHTML(true) : tag(readyHTML(), 'data-w="full"')) : ''}
    ${shown.length ? body : editing ? '' : `<div class="card stats-none"><h2>No stats shown</h2><p class="muted">You hid every card. Bring some back to see your stats.</p><button type="button" class="btn primary" id="editEmpty">${icon('edit')} Edit</button></div>`}
    ${editing ? edit.mod.addTileHTML(layout) : ''}`}`;

  if (!allCards.length) { wireEmptyStart(el); return; }
  const q = id => el.querySelector('#' + id);
  q('moreBtn')?.addEventListener('click', () => {
    const open = q('moreBtn').getAttribute('aria-expanded') !== 'true';
    q('moreBtn').setAttribute('aria-expanded', String(open));
    q('moreBody').hidden = !open;
    saveFold('stats-more', open);
  });
  // Resizing across 1024px: the fold exists only on a phone, so the page is drawn again.
  onPhoneChange = () => renderStats(el);
  // Edit mode: Edit (or the empty page's Edit) starts it; Done ends it (js/stats-edit.js does the rest).
  el.querySelectorAll('#editBtn, #editEmpty').forEach(b => b.addEventListener('click', async () => {
    const mod = await import('./stats-edit.js');
    if (!el.isConnected || edit) return;
    const mine = edit = { el, mod, session: null };
    mine.session = mod.createSession({
      el, layout,
      redraw: () => renderStats(el),
      onDone: async () => { if (edit === mine) edit = null; await renderStats(el); el.querySelector('#editBtn')?.focus({ preventScroll: true }); },
      onEnd: () => { if (edit === mine) edit = null; },
      // "Edit as a list": the sheet saves each change and the page redraws behind it (once its saves are done, never one redraw behind another)
      openList: async () => {
        const { openStatsLayoutSheet } = await import('./stats-layout-sheet.js');
        openStatsLayoutSheet({ onChange: () => renderStats(el) });
        // (the page behind was drawn again, so the browser has no button to give the focus back to)
        document.getElementById('sheet').addEventListener('close', () => { if (el.isConnected) el.querySelector('[data-act=list]')?.focus({ preventScroll: true }); }, { once: true });
      }
    });
    await renderStats(el);
    mine.session.focusDone();
  }));
  if (editing) edit.session.mount(layout, keep);
  // The period switch: a click redraws (the retrospective cards only); the arrow keys move between the three buttons.
  el.querySelectorAll('.period-btn').forEach(b => {
    b.addEventListener('click', async () => {
      if (+b.dataset.period === days) return;
      period = +b.dataset.period;
      await renderStats(el);
      el.querySelector(`.period-btn[data-period="${period}"]`)?.focus({ preventScroll: true });
    });
    b.addEventListener('keydown', e => {
      const to = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!to) return;
      e.preventDefault();
      const all = [...el.querySelectorAll('.period-btn')];
      all[(all.indexOf(b) + to + all.length) % all.length].focus();
    });
  });
  q('sDeck')?.addEventListener('change', e => { deckFilter = e.target.value; selected = null; renderStats(el); });
  q('sDeckBtn')?.addEventListener('click', () => openDeckPicker({
    decks, selected: deckFilter === 'all' ? '' : deckFilter, title: 'Show stats for',
    onPick: async id => { deckFilter = id || 'all'; selected = null; await renderStats(el); if (edit?.el === el) el.querySelector('#sDeckBtn')?.focus({ preventScroll: true }); }
  }));
  q('readyPrep')?.addEventListener('click', () => startStudy({ deckIds: [course.id], deckId: course.id, kind: 'prep' }));
  q('readyTest')?.addEventListener('click', async () => (await import('./mock-exam-sheet.js')).openTestSheet(course.id));
  q('readyExam')?.addEventListener('click', () => openExamSheet(course.id, () => renderStats(el)));
  el.querySelectorAll('.chart').forEach(wireChart);
  // Retention vs target: read after the page is drawn (the split needs a longer stretch of the log).
  let deckOfAll = null;       // (one card -> deck map, built once)
  if (q('retSplit')) loadRetentionLogs(logs).then(rows => {      // (not read at all when the card is hidden)
    const box = q('retSplit');
    if (!box || !el.isConnected) return;
    const mine = ids ? rows.filter(l => ids.has(l.cardId)) : rows;
    const deckOf = deckOfAll ||= new Map(allCards.map(c => [c.id, c.deckId]));
    const byDeck = new Map();
    const targetOf = id => {
      const deckId = deckOf.get(id);
      if (!byDeck.has(deckId)) byDeck.set(deckId, deckSchedulerOptions(settings, effectiveDeck(decks, deckId)).retention);
      return byDeck.get(deckId);
    };
    box.innerHTML = retSplitHTML(retentionByAge(mine, Date.now(), RS_PERIODS, { targetOf }), mine.some(l => l.timestamp >= daysAgoStart(89) && l.state === 2), modern);
  }).catch(err => { console.error(err); const box = q('retSplit'); if (box) box.innerHTML = '<p class="muted">Couldn’t work this out.</p>'; });
  wireCalendar(el, () => { const c = calendarFromDays(pickedDays, now, 53, { rest, from: firstAnswerTime(pickedDays) }); return c.weeks.length < D.cal.weeks.length ? calendarHTML(c, now) : null; });
  q('planRest')?.addEventListener('click', async () => {
    (await import('./streak-sheet.js')).openStreakSheet({ onChange: () => renderStats(el), returnFocus: 'planRest' });
  });
  el.querySelectorAll('[data-pattern]').forEach(button => button.addEventListener('click', () => {
    hardView = button.dataset.pattern;
    el.querySelectorAll('[data-pattern]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    const panel = q('hardContent');
    panel.classList.toggle('hard-improving', hardView === 'improving');
    panel.innerHTML = hardContent();
    const count = drillIds().length;
    q('drillBtn').hidden = hardView === 'improving' || !count;
    q('drillBtn').textContent = hardView === 'repeat' ? `Review ${count}` : 'Review these';
  }));
  q('hardContent')?.addEventListener('click', e => {
    const button = e.target.closest('#hardAll');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    el.querySelectorAll('#hardList [data-more]').forEach(li => { li.hidden = !open; });
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Show fewer' : `Show all ${hardRows().length}`;
  });
  q('drillBtn')?.addEventListener('click', () => startStudy({ kind: 'ids', cardIds: drillIds() }));

  // Mastery grid: tap a card to see its details and recent answers.
  const showDetail = async () => {
    if (!q('mDetail')) return;                         // Mastery is hidden
    const c = selected && cards.find(x => x.id === selected);
    if (!c) { q('mDetail').innerHTML = ''; return; }
    const st = statesById.get(c.id);
    const lvl = cardLevel(st);
    // Card level comes from estimated stability. Only the retention split uses actual elapsed time.
    const levelNote = modern && (lvl === 'young' || lvl === 'mature')
      ? (lvl === 'young' ? 'Estimated stability under 21 days' : 'Estimated stability of 21 days or more')
      : LEVEL_NOTE[lvl];
    const last10 = (await db.getCardLogs(c.id)).filter(isAnswerLog).slice(-10);
    if (selected !== c.id || !el.isConnected) return;         // tapped something else while that loaded
    const due = !st || st.state === 0 ? '' : st.due <= now ? 'Due now' : `Due in ${formatInterval(st.due - now)}`;
    q('mDetail').innerHTML = `
      <div class="f">${mathHTML(plainText(c.front), { inline: true })}</div>
      <div class="b">${mathHTML(plainText(c.back), { inline: true })}</div>
      <div class="meta"><span><i class="sw lv-${lvl}"></i>${levelNote}</span>${due ? `<span>${due}</span>` : ''}
        ${st && st.state !== 0 ? `<span>${plural(st.reps, 'review')}, forgotten ${st.lapses}×</span>` : ''}</div>
      <div class="meta">${last10.length ? `<span aria-label="Last ${last10.length} answers, oldest first: ${last10.map(l => l.correct ? 'right' : 'wrong').join(', ')}">Last answers ${last10.map(l =>
        `<i class="hd ${l.correct ? 'y' : 'n'}" title="${SOURCE_NAMES[l.source] || 'Review'}, ${l.correct ? 'right' : 'wrong'}"></i>`).join('')}</span>` : '<span>No answers yet</span>'}</div>`;
  };
  q('mGrid')?.addEventListener('click', e => {
    const more = e.target.closest('.mmore');
    if (more) {                                       // draw the next part of a deck
      const box = more.closest('.mdeck');
      const dc = deckCards(cards, box.dataset.deck);
      const from = +box.dataset.shown, to = Math.min(dc.length, from + TILE_STEP);
      box.querySelector('.mtiles').insertAdjacentHTML('beforeend', dc.slice(from, to).map(c => tileHTML(c, cardLevel(statesById.get(c.id)))).join(''));
      box.dataset.shown = to;
      if (to < dc.length) more.textContent = moreText(dc.length - to); else more.remove();
      return;
    }
    const b = e.target.closest('.mtile'); if (!b) return;
    // Only the square that was selected and the new one change.
    el.querySelector('.mtile[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    selected = selected === b.dataset.card ? null : b.dataset.card;
    if (selected) b.setAttribute('aria-pressed', 'true');
    showDetail();
  });
  showDetail();
}

// One Hardest card. A picture-hiding card shows a 40px thumbnail of the picture and the label of the hidden part
// (its front is only "Diagram: hidden part 2 of 5"); other cards show their text.
function hardRow(card) {
  if (isOcclusion(card) && card.backImage) {
    const label = occLabel(card.occlusion.masks, card.occlusion.n);
    return `<div class="hard-occ">${imgHTML(card.backImage, 'hard-thumb')}<div class="hard-occ-t">
      <div class="f">${esc(label || 'Hidden part')}</div><div class="b">${esc(plainText(card.front))}</div></div></div>`;
  }
  return `<div class="f">${mathHTML(plainText(card.front), { inline: true })}</div>
          <div class="b">${mathHTML(plainText(card.back), { inline: true })}</div>`;
}

// The Hardest cards list shows this many until "Show all".
const HARD_SHOWN = 5;

// ---------- column chart ----------
// rows: data; value(row): bar height; x(row, i, rows): axis label ('' for none);
// tip(row, i): [value line, detail line] for the tooltip; tableHead/tableRow: the "Show as table" view.
function columnChart({ id, rows, value, x, tip, tableHead, tableRow, label }) {
  const max = niceMax(Math.max(0, ...rows.map(value)));
  const peak = rows.reduce((best, r, i) => (value(r) > value(rows[best]) ? i : best), 0);
  const ticks = Number.isInteger(max / 2) ? [max, max / 2, 0] : [max, 0];   // counts are whole numbers, so no "2.5" line
  return `
    <div class="chart" id="${id}" role="group" aria-label="${esc(label)}" aria-describedby="${id}-hint">
      <span class="sr-only" id="${id}-hint">Use the arrow keys to move between bars</span>
      <div class="chart-plot">
        ${ticks.map(t => `<div class="chart-line" style="bottom:${(t / max) * 100}%"><span class="mono">${t.toLocaleString()}</span></div>`).join('')}
        <div class="chart-cols">${rows.map((r, i) => {
          const v = value(r);
          const [main, detail] = tip(r, i);
          return `<button type="button" class="col" data-tip="${esc(main)}" data-detail="${esc(detail)}" aria-label="${esc(`${detail}: ${main}`)}">
            <span class="bar" style="height:${(v / max) * 100}%">${i === peak && v > 0 ? `<span class="cap mono">${v.toLocaleString()}</span>` : ''}</span></button>`;
        }).join('')}</div>
      </div>
      <div class="chart-x" aria-hidden="true">${rows.map((r, i) => `<span>${esc(x(r, i, rows))}</span>`).join('')}</div>
      <div class="chart-tip" aria-hidden="true" hidden><b></b><span></span></div>
    </div>
    <details class="chart-table"><summary>Show as table</summary>
      <table><thead><tr>${tableHead.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr>${tableRow(r, i).map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </details>`;
}

// Tooltip on hover, tap or keyboard focus. Values go in with textContent (card text is user data).
function wireChart(chart) {
  const tipEl = chart.querySelector('.chart-tip');
  const show = col => {
    tipEl.querySelector('b').textContent = col.dataset.tip;
    tipEl.querySelector('span').textContent = col.dataset.detail;
    tipEl.hidden = false;
    const c = chart.getBoundingClientRect(), r = col.getBoundingClientRect(), bar = col.querySelector('.bar').getBoundingClientRect();
    const w = tipEl.offsetWidth;
    const left = Math.min(Math.max(r.left + r.width / 2 - c.left - w / 2, 0), c.width - w);
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${Math.max(bar.top - c.top - tipEl.offsetHeight - 6, 0)}px`;
  };
  const hide = () => { tipEl.hidden = true; };
  // One tab stop for the whole chart (the newest bar to start with); the arrow keys, Home and End move between bars.
  const cols = [...chart.querySelectorAll('.col')];
  const rove = col => cols.forEach(c => { c.tabIndex = c === col ? 0 : -1; });
  rove(cols[cols.length - 1]);
  chart.addEventListener('keydown', e => {
    const i = cols.indexOf(document.activeElement);
    if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: cols.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    cols[Math.min(Math.max(to, 0), cols.length - 1)].focus();
  });
  cols.forEach(col => {
    col.addEventListener('pointerenter', () => show(col));
    col.addEventListener('focus', () => { rove(col); show(col); });
    col.addEventListener('click', () => show(col));
    col.addEventListener('blur', hide);
  });
  chart.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
}
