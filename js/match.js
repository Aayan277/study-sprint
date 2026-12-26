// Checking a typed answer against the back of a card. Review, Play and Practice test all use these rules.
// Pure functions, tested by tests/match.test.js.
//
// The rules (from the original plan, now docs/plan-history.md):
//   - ignore capitals, punctuation and a leading "the", "a", "an" or "to"
//   - allow typos scaled by length: 0 for answers under 5 characters, 1 for 5 to 9, 2 for 10 or more
//   - but never a slip that makes a different answer (hypotension for hypertension, hermana for hermano): see isTypo
//   - accept any alternate in the back separated by ; or /
//   - typing is only offered when the back is 40 characters or less

export const TYPE_MAX = 40;
// The alternatives of a back, split the way checkAnswer reads them (; or /, but a / between digits is not a separator: the formula ½ reads "1/2", and typing "2" must not pass).
const splitAlternatives = raw => String(raw ?? '').split(/;|(?<!\d)\/|\/(?!\d)/);
// Short enough to type? A back that lists alternatives ("red; scarlet; crimson", "red / scarlet") is judged per alternative, since the student
// types just one. Only ";" and a spaced " / " count as a list here: an incidental slash ("and/or", "http://…") does not make a long text short.
const listed = /;|\s\/\s/;
export const canType = back => {
  const raw = String(back ?? '');
  return (listed.test(raw) ? raw.split(/;|\s\/\s/) : [raw]).every(p => p.trim().length <= TYPE_MAX);
};

// What a text is compared by (shared with import.js dupKey, so duplicates and typed answers agree):
// lower case (final sigma ς is σ), accents off (only the Latin combining marks U+0300 to U+036F: other marks such as
// the kana dakuten or a Hindi vowel sign change the letter, so they stay), punctuation and symbols → space.
// A text made only of symbols ("+", "🧠", "?!") would be empty, so it keeps its symbols instead.
export function foldText(s) {
  const t = String(s ?? '').toLowerCase().replace(/ς/g, 'σ')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')          // café → cafe
    .replace(/[\ufe00-\ufe0f]/g, '');                                // emoji variation selectors (❤ and ❤️ are the same)
  const letters = t.replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (/[\p{L}\p{N}]/u.test(letters)) return letters.normalize('NFC');
  return t.replace(/\s+/g, '').normalize('NFC');
}

// "The Mitochondria!" → "mitochondria", "to eat" → "eat"
export const LEAD_WORDS = ['the', 'a', 'an', 'to'];
const LEAD = new RegExp(`^(?:${LEAD_WORDS.join('|')}) `);
export function normalizeAnswer(s) {
  return foldText(s).replace(LEAD, '');
}

// ---------- one spelling for words that are written more than one way ----------
// British and American spellings, listed one by one: a rule like "-our" to "-or" would change unfamiliar words too.
const SPELLINGS = new Map([
  ['colour', 'color'], ['colours', 'colors'], ['behaviour', 'behavior'], ['behaviours', 'behaviors'],
  ['centre', 'center'], ['centres', 'centers'], ['fibre', 'fiber'], ['fibres', 'fibers'],
  ['litre', 'liter'], ['litres', 'liters'], ['aluminium', 'aluminum'], ['sulphur', 'sulfur'],
  ['haemoglobin', 'hemoglobin'], ['oestrogen', 'estrogen'], ['analyse', 'analyze'],
  ['organisation', 'organization'], ['organise', 'organize'], ['defence', 'defense'],
  ['grey', 'gray'], ['theatre', 'theater']
]);
const CONTRACTIONS = new Map([['cant', 'can not'], ['cannot', 'can not'], ['wont', 'will not'], ['shant', 'shall not']]);      // (with or without the apostrophe)
const oneSpelling = s => s.replace(/’/g, "'")
  .replace(/\b[a-z]+\b/gi, word => SPELLINGS.get(word.toLowerCase()) || word)
  .replace(/\b(?:cannot|can'?t|won'?t|shan'?t)\b/gi, m => CONTRACTIONS.get(m.toLowerCase().replace("'", '')))
  .replace(/\b(is|are|was|were|do|does|did|could|would|should|must|has|have|had|need)n'?t\b/gi, '$1 not');
// Katakana and hiragana spell the same sounds, so てれび is テレビ. A single kana keeps its script: on a card that teaches ア, あ is wrong.
const KANA = /[ぁ-ゖァ-ヶ]/g;
const oneKana = s => ((s.match(KANA) || []).length < 2 ? s : s.replace(/[ァ-ヶヽヾ]/g, c => String.fromCodePoint(c.codePointAt(0) - 96)));

// What a typed answer is compared by: normalizeAnswer, plus the one spelling. With its spaces (spelled) and without (answerKey).
export const spelled = s => oneKana(normalizeAnswer(oneSpelling(String(s ?? '')))).replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae');      // (letters most keyboards lack)
export const answerKey = s => spelled(s).replace(/ /g, '');

// Every wording of the back that is allowed, as written. "red / scarlet (dark red)" gives the whole thing, "red",
// "scarlet (dark red)", and each without its (brackets), since words in brackets are optional.
const unbracketed = s => s.replace(/\([^)]*\)|（[^）]*）|【[^】]*】/g, ' ').replace(/\s+/g, ' ').trim();
// Kana in brackets after a word with kanji is its reading, an answer of its own: 食べる(たべる), 猫【ねこ】.
const READING = /^[^(（【]*\p{Script=Han}[^(（【]*[(（【]([\p{Script=Hiragana}\p{Script=Katakana}ー]{2,})[)）】]$/u;
const readingOf = s => { const m = READING.exec(s.trim()); return m ? [m[1]] : []; };
function wordings(back, wholeFirst = false) {
  const raw = String(back ?? '');
  const pieces = splitAlternatives(raw);
  const whole = [raw, unbracketed(raw)];
  const readings = pieces.flatMap(readingOf);
  const list = wholeFirst ? [...whole, ...pieces.flatMap(p => [p, unbracketed(p)]), ...readings] : [...pieces, ...pieces.map(unbracketed), ...readings, ...whole];
  return list.map(t => t.trim());
}

// Every answer the back allows (normalized).
export function acceptedAnswers(back) {
  const out = new Set();
  for (const w of wordings(back, true)) {
    const n = normalizeAnswer(w);
    if (n) out.add(n);
  }
  return [...out];
}

// The same answers in the one spelling typed answers are compared by.
export const acceptedSpellings = back => [...new Set(wordings(back, true).map(spelled))].filter(Boolean);

export const allowedTypos = len => (len < 5 ? 0 : len < 10 ? 1 : 2);

// How many single-letter changes turn a into b (insert, delete or swap a letter).
export function editDistance(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ---------- is a near miss a typo, or a different answer? ----------
const NEGATIONS = /\b(?:no|not|never|without|none|neither|nor|less|more|before|after|above|below|only)\b/g;
const OPPOSITES = /^(?:hyper|hypo|intra|inter|endo|exo|ante|anti|macro|micro|anaero|aero)/;
const ENDINGS = /(?:ase|ose|ite|ate|ide|ine|ane|ene|yne)$/;            // lactase and lactose, nitrite and nitrate, ethane and ethene
const SYLLABLES = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Hangul}]/u;
const all = (re, s) => (s.match(re) || []).join(' ');

// Two neighbouring letters the wrong way round ("plnaet").
function swapped(a, b) {
  if (a.length !== b.length || !/^[a-z]+$/.test(a)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

// Words that turn into another word when two letters change places (and so do Roman numerals: XIV, XVI).
const SWAPPED_WORDS = new Set(['casual,causal', 'marital,martial', 'trail,trial', 'dairy,diary', 'united,untied', 'angel,angle', 'quiet,quite', 'sacred,scared', 'bread,beard', 'nuclear,unclear', 'perfect,prefect'].map(p => p.split(',').sort().join()));
// The first letter, with oedema and aetiology read as edema and etiology.
const lead = w => (/^[oa]e[a-z]{3}/.test(w) ? 'e' : w[0]);
// Do two words that are nearly the same mean different things? When in doubt they do: a wrong "yes" costs a tap
// ("I was right", "Accept my answer"), a wrong "no" teaches a mistake.
function differentWord(a, b) {
  if (a === b) return false;
  if (a.length > 2 && swapped(a, b)) return SWAPPED_WORDS.has([a, b].sort().join()) || /^[ivxlcdm]+$/.test(a);
  if (a.length < 4 || b.length < 4) return true;                              // der and den, in and on
  if (a[0] !== b[0] && lead(a) !== lead(b)) return true;                                              // afferent and efferent, typical and atypical, import and export
  const pa = a.match(OPPOSITES)?.[0], pb = b.match(OPPOSITES)?.[0];
  if (pa && pb && pa !== pb) return true;
  if (/^a[bd]/.test(a) && /^a[bd]/.test(b) && a[1] !== b[1] && a.slice(2) === b.slice(2)) return true;      // abduction and adduction
  if (/[aeiou]$/.test(a) && /[aeiou]$/.test(b) && a.slice(0, -1) === b.slice(0, -1)) return true;            // hermano and hermana, hablo and habla
  const ea = a.match(ENDINGS)?.[0], eb = b.match(ENDINGS)?.[0];
  return !!(ea && eb && ea !== eb && a.slice(0, -3) === b.slice(0, -3));
}

// Can this near miss be forgiven as a typo? Both texts as `spelled` gives them. Numbers and negations must match, and in Japanese, Chinese
// and Korean one character is a whole syllable or word (おばさん is not おばあさん), so there every character counts.
export function isTypo(typed, target) {
  const a = typed.replace(/ /g, ''), b = target.replace(/ /g, '');
  const limit = allowedTypos(b.length);
  if (!limit || Math.abs(a.length - b.length) > limit || SYLLABLES.test(a + b)) return false;
  if (all(/\d+/g, typed) !== all(/\d+/g, target) || all(NEGATIONS, typed) !== all(NEGATIONS, target)) return false;
  const wa = typed.split(' '), wb = target.split(' ');
  if (wa.length === wb.length ? wa.some((w, i) => differentWord(w, wb[i])) : a[0] !== b[0]) return false;
  return editDistance(a, b) <= limit || swapped(a, b);
}

// Punctuation is ignored, but not a sign that changes the value: 5 is not -5, and > 5 is not ≥ 5.
// Any dash counts as a minus sign when a number follows it (Word writes –70), and ⁻ then means a power (10⁻³, typed 10^-3 or 10-3).
// A ⁻ with no number after it is a charge (Cl⁻), which is ignored like the ⁺ of Na⁺.
const signed = s => s.replace(/⁻(?=[⁰¹²³⁴-⁹])/g, '^-').replace(/[‐-―−－]/g, '-');
const minus = s => /(?:^[\s≈~]*|[=^({<>≤≥≈~]\s*)-\s?\.?[\d⁰¹²³⁴-⁹]/.test(s);
const sameSign = (a, b) => minus(a) === minus(b) || (/\^-/.test(a + b) && /\d-\d|\p{L}-\d/u.test(minus(a) ? b : a));
const compares = s => all(/[<>≤≥≠]/g, s.replace(/>=/g, '≥').replace(/<=/g, '≤').replace(/!=/g, '≠'));
const sameValue = (a, b) => sameSign(signed(a), signed(b)) && (!compares(a) || !compares(b) || compares(a) === compares(b));

// Is the typed answer right? forgiving: false turns off typo forgiveness (Hard mode in Play).
// Returns { correct, exact } where exact means no typos were needed.
export function checkAnswer(typed, back, { forgiving = true } = {}) {
  // Spaces are ignored, so "self esteem" matches "selfesteem" and ひとつ matches ひと(つ).
  const entered = String(typed ?? ''), key = answerKey(entered);
  if (!key) return { correct: false, exact: false };
  const answers = wordings(back, true).filter(w => sameValue(entered, w)).map(spelled);
  if (answers.some(a => a.replace(/ /g, '') === key)) return { correct: true, exact: true };
  return { correct: forgiving && answers.some(a => a && isTypo(spelled(entered), a)), exact: false };
}

// checkAnswer against each wording a card accepts (format.js answerTargets). An exact match wins, then one that is right with typos; when none
// is, the first one is the verdict. Returns the verdict and the wording it was judged against (what the diff compares with).
export function checkTyped(typed, targets, opts) {
  let first = null, right = null;
  for (const target of targets) {
    const res = { ...checkAnswer(typed, target, opts), target };
    if (res.exact) return res;                 // no typos needed
    if (res.correct) right ??= res;
    first ??= res;
  }
  return right ?? first ?? { ...checkAnswer(typed, '', opts), target: '' };
}

const samePlural = (key, answers) => answers.some(a => { const [short, long] = [key, a.replace(/ /g, '')].sort((x, y) => x.length - y.length); return long === short + 's' || long === short + 'es' || long === short.replace(/y$/, 'ies'); });
// checkTyped, and also which other card's answer was typed instead (index() gives the index of buildAnswerIndex below, asked for only when needed). Another card's answer is a mix-up,
// never a typo of this one. Returns { correct, exact, target, mixedWith } (mixedWith only when there is such a card).
export function judgeTyped(typed, targets, { index = null, card = null, forgiving = true } = {}) {
  const res = checkTyped(typed, targets, { forgiving });
  // (only the plural ending is off: a slip, even when the singular is on a card of its own)
  const mixedWith = res.exact || !index || (res.correct && samePlural(answerKey(typed), acceptedSpellings(res.target))) ? undefined : indexedMixup(index(), typed, card);
  return mixedWith ? { ...res, correct: false, mixedWith } : res;
}

// The answers a typed answer can be compared with, to show which letters were wrong: exactly the set
// acceptedAnswers allows. Order: the pieces split on ; and /, then each piece without its (brackets), then the
// whole back (with and without brackets). De-duplicated by key (the answer folded and without spaces).
export function answerChoices(back) {
  const seen = new Set(), out = [];
  for (const display of wordings(back)) {
    const key = normalizeAnswer(display).replace(/ /g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ display, key });
  }
  return out;
}

// The choice the typed answer is nearest to (the earliest on a tie), or null when there is none.
// A choice that accepts the answer (within its typo budget) beats one that doesn't, however near the other is.
export function closestChoice(typed, back) {
  const t = normalizeAnswer(typed).replace(/ /g, '');
  let best = null, bestD = Infinity, bestOk = false;
  for (const c of answerChoices(back)) {
    const d = editDistance(t, c.key), ok = isTypo(spelled(typed), spelled(c.display));
    if ((ok && !bestOk) || (ok === bestOk && d < bestD)) { best = c; bestD = d; bestOk = ok; }
  }
  return best;
}

// ---------- an index of exact answers (the "mixed up with" check of Play and typed Review) ----------
// Built once per round or session instead of comparing a typed answer with up to 2000 cards on every wrong answer.
// buildAnswerIndex(cards, targetsOf)   Map: normalized answer (spaces ignored) → the cards that accept it, in the order given.
//   targetsOf(card) → the wordings the card accepts (format.js answerTargets of its answer), or [] when it has none.
// indexedMixup(index, typed, card)     the id of another card whose answer was typed exactly, else undefined. Siblings of the
//                                      same note (their answers sit on this card's front) and the card itself don't count.
export function buildAnswerIndex(cards, targetsOf, max = 2000) {
  const index = new Map();
  for (const card of cards.slice(0, max)) {
    const keys = new Set();
    for (const target of targetsOf(card) || []) for (const a of acceptedSpellings(target)) keys.add(a.replace(/ /g, ''));
    for (const k of keys) { if (!index.has(k)) index.set(k, []); index.get(k).push(card); }
  }
  return index;
}
export function indexedMixup(index, typed, card) {
  const key = answerKey(typed);
  if (!key) return undefined;
  for (const other of index.get(key) || []) {
    if (other.id === card.id || (card.noteId && other.noteId === card.noteId)) continue;
    return other.id;
  }
  return undefined;
}
