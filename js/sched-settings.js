// Advanced scheduling settings (Settings → Study → Advanced): checking what you type and turning
// your settings into options for the FSRS scheduler. Pure functions, tested by tests/sched.test.js.

// (the same number as MIN_REVIEWS in fsrs-data.js; tests/sched.test.js checks they agree, so this file needs no import)
import { W7_DEFAULT, W7_COUNT, clipWeights7 } from './fsrs7-model.js';

const MIN_REVIEWS = 400;

export const SCHED_DEFAULTS = {
  learningSteps: '1m 10m',     // short gaps for a new card before it "graduates"
  relearningSteps: '10m',      // short gaps after you forget a card
  maxInterval: 36500,          // longest gap in days (36500 ≈ 100 years, i.e. no limit)
  fuzz: true                   // spread due dates out a little so cards added together don't bunch up
};

export const MAX_INTERVAL_PRESETS = [[30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year'], [36500, 'No limit']];
const MAX_STEPS = 10;

// "1m 10m" → { steps: ['1m', '10m'] }, or { error: '...' } if something can't be read.
// Units: m (minutes), h (hours), d (days). Commas or spaces between steps. Empty means no steps.
export function parseSteps(text) {
  const parts = String(text ?? '').trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length > MAX_STEPS) return { error: `Use ${MAX_STEPS} steps or fewer.` };
  const steps = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)\s*(m|min|h|hr|d|day)s?$/i);
    if (!m || +m[1] <= 0) return { error: `"${p}" isn't a step. Use a number then m, h or d, like 10m, 1h or 1d.` };
    const unit = m[2][0].toLowerCase();
    if ((unit === 'm' && +m[1] > 1440 * 30) || (unit === 'h' && +m[1] > 24 * 30) || (unit === 'd' && +m[1] > 30)) {
      return { error: `"${p}" is too long for a step. Keep steps under 30 days.` };
    }
    steps.push(`${+m[1]}${unit}`);
  }
  return { steps };
}

// Steps written back out the way they're shown in the box.
export const formatSteps = steps => steps.join(' ');

// A whole number of days from 1 to 36500, or an error.
export function parseMaxInterval(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return { error: 'Use a whole number of days, 1 or more.' };
  return { days: Math.min(n, 36500) };
}

// Everything the scheduler needs, from the saved settings. Anything unreadable falls back to the default.
// A deck's options: its own scheduling settings (deck.options, same names as Settings) where it has them,
// otherwise the overall ones.
// Your own FSRS parameters (fsrsParams, fsrsParams7) are the same for every deck, so a deck's options never override them.
export function deckSchedulerOptions(settings, deck) {
  return schedulerOptions(deck?.options ? { ...settings, ...deck.options, fsrsParams: settings?.fsrsParams, fsrsParams7: settings?.fsrsParams7, fsrsVersion: settings?.fsrsVersion } : settings);
}

// ---------- which FSRS the scheduler runs ----------
// The synced setting `fsrsVersion`: 6 (FSRS-6, the standard) or 7 (FSRS-7, beta, off by default). The same for every deck.
// Anything else (missing, junk from the server or a backup) means 6. Design: docs/design/fsrs7-plan.md.
export const FSRS_VERSION_DEFAULT = 6;
export const cleanFsrsVersion = v => (v === 7 ? 7 : FSRS_VERSION_DEFAULT);
export const usesFsrs7 = settings => cleanFsrsVersion(settings?.fsrsVersion) === 7;

// ---------- your own FSRS parameters ----------
// The synced setting `fsrsParams` (fitted by js/fsrs-fit.js, see docs/design/fsrs-optimizer-plan.md section 6):
//   { w: [21 numbers] | null, at, reviews, cards, logLoss: { before, after }, rmse: { before, after }, version: 'fsrs-6' }
// w is null after "Reset to default" (the value is kept, not deleted, because a stamped value syncs and a missing one does not).
// FSRS-7 has its own: `fsrsParams7`, the same shape with 34 numbers and version 'fsrs-7' (fitted by js/fsrs7-fit.js). Each scheduler only
// ever uses its own, so switching between them keeps both.
export const FSRS_VERSION = 'fsrs-6';
export const FSRS_W_COUNT = 21;
export const FSRS7_PARAMS_VERSION = 'fsrs-7';

const isNum = x => typeof x === 'number' && Number.isFinite(x);
const pair = o => (o && typeof o === 'object' && isNum(o.before) && isNum(o.after) ? { before: o.before, after: o.after } : undefined);

// The value if it can be used, as a clean copy with only the known fields; otherwise null (= the standard settings).
// Used wherever the value comes in: when settings are read, from the server, and from a backup. (The scheduler still
// clips every weight to its allowed range, so a wild number can't break it.)
export const cleanFsrsParams = v => cleanParams(v, FSRS_VERSION, FSRS_W_COUNT);
export const cleanFsrsParams7 = v => cleanParams(v, FSRS7_PARAMS_VERSION, W7_COUNT);
function cleanParams(v, version, count) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.version !== version) return null;
  if (v.w !== null && !(Array.isArray(v.w) && v.w.length === count && v.w.every(isNum))) return null;
  const out = { w: v.w === null ? null : [...v.w] };
  if (isNum(v.at)) out.at = v.at;
  for (const k of ['reviews', 'cards']) if (Number.isInteger(v[k]) && v[k] >= 0) out[k] = v[k];
  for (const k of ['logLoss', 'rmse']) { const p = pair(v[k]); if (p) out[k] = p; }
  out.version = version;
  return out;
}

// Your own parameters for the scheduler that is on (cleaned, or null).
export const currentParams = settings => (usesFsrs7(settings) ? cleanFsrsParams7(settings?.fsrsParams7) : cleanFsrsParams(settings?.fsrsParams));
// The 34 FSRS-7 weights to use: your own, kept inside their allowed ranges, or the standard ones.
export function personalW7(settings) {
  const w = cleanFsrsParams7(settings?.fsrsParams7)?.w;
  return w ? clipWeights7(w) : W7_DEFAULT;
}

// ---------- "Ignore reviews before" ----------
// The synced setting `ignoreBefore`: a date 'YYYY-MM-DD', today or earlier (or null = none). The optimizer and the health check leave out every
// review before the start of that day, for a messy early history (e.g. an old Anki import). Cards whose history then no longer
// starts at "new" are skipped by the optimizer as usual (fsrs-data.js rule 4), so it is really "cards first studied from then on".
export function cleanIgnoreBefore(v, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v : '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  if (!(d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3])) return null;
  const t = new Date(now);
  return d.getTime() > new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() ? null : v;      // a date after today would ignore everything
}
export const todayISO = (now = Date.now()) => { const t = new Date(now); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
// The start of that day (local time) in ms, or 0 for none: reviews with an earlier timestamp are ignored.
export function ignoreBeforeTime(v) {
  const ok = cleanIgnoreBefore(v);
  if (!ok) return 0;
  const [y, m, d] = ok.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
// The review-log rows that count, given the setting.
export const rowsFrom = (rows, ignoreBefore) => {
  const from = ignoreBeforeTime(ignoreBefore);
  return from ? rows.filter(r => r.timestamp >= from) : rows;
};

// The forgetting-curve decay (w20) the exam and readiness maths should use: your own, or undefined for the default.
// Kept inside the range the scheduler allows (0.1 to 0.8), so the numbers agree with it.
// With FSRS-7 on, the forgetting curve has more than a decay, so this returns a model instead of a number: { w20, w7 } (w20 as above
// for cards that have no FSRS-7 memory yet, w7 the 34 FSRS-7 weights). exam.js reads either form; callers just pass it along.
export function personalW20(settings) {
  const w = cleanFsrsParams(settings?.fsrsParams)?.w;
  const w20 = w ? Math.min(0.8, Math.max(0.1, w[20])) : undefined;
  return usesFsrs7(settings) ? { w20, w7: personalW7(settings) } : w20;
}

// The "Personal parameters" row in Settings (wording: docs/design/fsrs-optimizer-plan.md section 8).
//   params  the parameters of the scheduler that is on (currentParams)     total  how many rows the review log has (a cheap count; the sheet counts the ones that qualify)
// Returns { using, status, canOptimize, why }: using = personal weights are in use; why = the reason Optimize is off ('' when on).
export function personalRow(params, total, locale) {
  const p = cleanFsrsParams(params) || cleanFsrsParams7(params);
  const using = !!p?.w;
  const n = Math.max(0, total | 0);
  let status = 'Using the standard FSRS settings.';
  if (using) {
    const bits = [];
    if (Number.isInteger(p.reviews)) bits.push(`from ${p.reviews.toLocaleString('en')} reviews`);
    if (isNum(p.at)) bits.push(`(${new Date(p.at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })})`);
    status = `Using your own settings${bits.length ? ', ' + bits.join(' ') : ''}.`;
  }
  const canOptimize = n >= MIN_REVIEWS;
  return { using, status, canOptimize, why: canOptimize ? '' : `Available after ${MIN_REVIEWS} reviews (you have ${n.toLocaleString('en')}).` };
}

export function schedulerOptions(settings = {}) {
  const seven = usesFsrs7(settings);
  const ls = parseSteps(settings.learningSteps ?? SCHED_DEFAULTS.learningSteps);
  const rs = parseSteps(settings.relearningSteps ?? SCHED_DEFAULTS.relearningSteps);
  const mi = parseMaxInterval(settings.maxInterval ?? SCHED_DEFAULTS.maxInterval);
  const w = cleanFsrsParams(settings.fsrsParams)?.w;
  const w7 = seven ? personalW7(settings) : W7_DEFAULT;
  return {
    retention: settings.targetRetention ?? 0.9,
    learningSteps: ls.steps || parseSteps(SCHED_DEFAULTS.learningSteps).steps,
    relearningSteps: rs.steps || parseSteps(SCHED_DEFAULTS.relearningSteps).steps,
    maxInterval: mi.days || SCHED_DEFAULTS.maxInterval,
    fuzz: settings.fuzz ?? SCHED_DEFAULTS.fuzz,
    ...(w ? { w } : {}),                     // your own FSRS weights (left out when the standard ones are used)
    ...(w7 !== W7_DEFAULT ? { w7 } : {}),    // your own FSRS-7 weights
    ...(seven ? { fsrsVersion: 7 } : {})     // FSRS-7 on (left out for FSRS-6, so its options look exactly as before)
  };
}

// ---------- showing steps in plain words ----------
const UNIT_WORDS = { m: ['minute', 'minutes'], h: ['hour', 'hours'], d: ['day', 'days'] };

// '10m' → '10 minutes', '1h' → '1 hour'
export function stepWords(step) {
  const [, n, u] = step.match(/^(\d+)([mhd])$/);
  return `${n} ${UNIT_WORDS[u][+n === 1 ? 0 : 1]}`;
}

// How long a step is in minutes, so steps can be kept in order.
const stepMinutes = step => { const [, n, u] = step.match(/^(\d+)([mhd])$/); return +n * { m: 1, h: 60, d: 1440 }[u]; };
export const sortSteps = steps => [...steps].sort((a, b) => stepMinutes(a) - stepMinutes(b));

// What each rating button does with these steps, as [button, what happens] pairs.
// (Checked against ts-fsrs: Again always goes back to step 1, Good moves to the next step, Good on the
// last step finishes the steps, and Easy skips them.)
// kind: 'learning' (new cards) or 'relearning' (cards you forgot).
export function explainSteps(steps, kind) {
  const done = kind === 'learning' ? 'moves on to normal reviews (days apart)' : 'goes back to normal reviews';
  if (!steps.length) return [['Any button', `No steps: the card ${done} straight away.`]];
  const out = [['Again', `back in ${stepWords(steps[0])} (step 1)`]];
  if (steps.length > 1) {
    out.push(['Good', `moves to the next step: ${steps.slice(1).map((s, i) => `${stepWords(s)} (step ${i + 2})`).join(', then ')}`]);
    out.push(['Good on the last step', done]);
  } else {
    out.push(['Good', done]);
  }
  out.push(['Easy', `skips the steps and ${done}`]);
  return out;
}
