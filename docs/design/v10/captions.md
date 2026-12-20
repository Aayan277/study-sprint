# V10 helper, caption and tagline text

Goal: V10 replaces the Clinical style with no features lost. The project rule (CLAUDE.md) says "No helper, tagline or
caption text on screens. Explanations go in js/help.js. Keep only warnings, errors, legal/privacy and data-loss notes."
This file lists every sentence or caption in the V10 screenshots and prototype, word for word, and says whether the rule
allows it.

Sources: `screens/*.png`, and the visible text of every prototype screen at 1440×900, read from a real browser
(`document.body.innerText`). Conditional text (dialogs, empty states, other states) comes from reading the prototype JS.
The file is named where a string appears only in code.

Verdicts:
- **conflict**: helper, explanation, tagline or caption text. The rule says to remove it, or move it to js/help.js.
- **allowed (warning / error / legal-privacy / data-loss)**: the rule keeps it.
- **data**: a live value or count shown as a subtitle. It is not helper text. It stays if it comes from real data.
- **demo**: describes the prototype itself, so it never ships.

Headings, button labels, field labels, tab names and numbers are left out. Region labels such as "QUESTION", "ANSWER",
"LIVE PREVIEW" and "STUDY QUEUE" are listed at the end: they name a region rather than explain it.

## Today (01-today.png, `#` default)

| Text (verbatim) | Verdict |
|---|---|
| Monday, December 14 | data (header subtitle: the date) |
| About 5 min · 6 decks | data |
| Daily goal · 20 due | data |
| 121 cards due over the next 7 days | data |
| Tomorrow · 12 cards · 3 min | data |
| Reviews complete · About N min (library.js heroPanel) | data |
| No cards left for today (library.js) | conflict (caption under "All caught up") |
| N cards remaining · Practice is optional (library.js, limits reached) | conflict: "Practice is optional" is helper text. The count is data. |
| N of M due within today’s limit (library.js) | data |
| N left · N marked Again (library.js, paused session) | data |

## Decks (02-decks.png, `#decks`)

| Text (verbatim) | Verdict |
|---|---|
| 7 decks · 713 cards | data (header subtitle) |
| 126 cards · 2 subdecks · Exam in 5d | data |

## Deck workspace (03-deck.png, `#deck`)

| Text (verbatim) | Verdict |
|---|---|
| 126 cards · Exam in 5d | data |
| Exam · 2026-12-19 | data |
| Set a date to track your exam. (library.js, no exam date) | conflict |
| Life sciences (Organise panel caption: the folder name) | data |
| No matching cards in this preview. (library.js, empty filter) | conflict as written ("in this preview"). A plain "No matching cards" empty result is data. |

## Add card editor (04-editor.png, `#editor`)

| Text (verbatim) | Verdict |
|---|---|
| Saving creates a second card in reverse. (editor.js, Basic + reverse) | conflict |
| Select text in the question. [Hide selection] (editor.js, Cloze) | conflict |
| Paste or drop an image, then drag over the part to hide. (editor.js, Image occlusion) | conflict |
| Complete both sides and follow the card type instructions. (editor.js) | allowed (error) |
| This question is already in the deck. (editor.js) | allowed (error) |

## Import (05-import.png, `#import`)

| Text (verbatim) | Verdict |
|---|---|
| Paste pairs separated by tabs, commas or a dash. For slides and PDFs, check the extracted text before saving. | conflict. The first sentence is helper text. The second is close to a warning, but it is a general instruction shown before any file is chosen. Show a warning only when a PDF or slides file is read. |
| 2 ready to import | data |
| Duplicate · skipped | allowed (warning) |
| Incomplete · skipped (editor.js) | allowed (warning) |
| Reading file… (editor.js) | data (progress status) |
| No readable text found. (editor.js) | allowed (error) |
| Could not read this file. Try pasting text instead. (editor.js) | allowed (error with a fix) |
| Add at least one complete, unique pair. (editor.js) | allowed (error) |
| N cards imported (toast, editor.js) | data (confirmation toast) |

## Review (06-review.png, 07-answer.png, 08-long.png)

| Text (verbatim) | Verdict |
|---|---|
| 0 complete · 0 to retry · 20 left | data |
| Review / Practice / New (mode caption beside the deck name) | data |
| Most ATP is made by ATP synthase in the inner mitochondrial membrane. | data (card content: the card's extra field) |
| Hypotonic outside → water moves in. A plant cell wall pushes back. (08-long, memory hook) | data (card content) |
| Starts with “M…” · 1 words (study.js hint) | data (asked for with Hint). Also a grammar bug: "1 words". |
| Missing · … (study.js typed-answer diff) | data (answer feedback) |
| More below | conflict-lite: an overflow cue. Keep it as an icon button with aria-label "More below", or keep the word if the owner treats it as a control label. |
| Space, 1, 2, 3, 4 (keyboard badges) | conflict (keyboard hint captions). The real app already shows `key-hint` badges, controlled by the Single-key shortcuts setting (js/shortcuts.js:13). Keep that behaviour. |

## Finish (09-finish.png, `#finish`)

| Text (verbatim) | Verdict |
|---|---|
| Example · 18 cards studied · 4m 32s | demo ("Example ·"). The rest is data. |
| Remembered / Difficult / Forgotten | data labels |

## Play (10-play.png, `#play`)

| Text (verbatim) | Verdict |
|---|---|
| Practice only · Your schedule stays unchanged | conflict (tagline). It does state a consequence, but it is not a warning, an error or a data-loss note. |
| Correct answers clear due cards (header variant, extras.js) | conflict |
| A set number of questions at your pace. | conflict |
| Keep going until your first miss. | conflict |
| Race the clock for a high score. | conflict |
| Best – · Last – | data |
| Classic · Practice only | conflict (it repeats the header tagline) |
| Classic · Reviews enabled (extras.js) | conflict |
| No matching cards. Try a different deck or selection. (extras.js) | allowed (error with a fix) |
| Starts with X (extras.js, Play hint) | data (asked for with Hint) |
| Correct / Answer · X (extras.js, feedback) | data (answer feedback) |
| N of M correct (extras.js, results) | data |

## Stats (11-stats.png, `#stats`)

| Text (verbatim) | Verdict |
|---|---|
| Retention fell from 89% to 76%. 3 cards need attention · 1 frequently missed | data, but the prototype hard-codes "89% to 76%". DESIGN.md requires real data. |
| No misses recorded yet. (extras.js) | data (empty state) |
| Previous period · 89% | data |
| +2 percentage points | data |
| Nov 15 / Today · 91% | data (axis labels) |
| Daily reviews / Reviews per 6 days | data (axis caption) |
| 30.5 per day | data |
| Last 365 days / 332 active days | data |
| Less ▪▪▪▪ More | data (legend) |
| Most missed in the last 30 days | conflict-lite: a panel caption. It explains the panel title; the period could move into the title instead. |
| N misses | data |
| Sample estimates based on current mastery. | conflict, and also demo. The real app's readiness text comes from js/exam.js. |
| Practice this pair | conflict (a caption under the pair link that says what the link does) |
| No pairs recorded yet. (extras.js) | data (empty state) |
| No review history yet. (extras.js) | data (empty state) |

## Settings (12-settings.png, `#settings`)

| Text (verbatim) | Verdict |
|---|---|
| Saved on this browser | conflict (tagline). In the real app it would be a privacy/storage note only if it were true; the app syncs. |
| Set the target for your progress ring. | conflict |
| Write an answer before revealing the back. | conflict |
| Mix the order of each study session. | conflict |
| See when each rating brings the card back. | conflict |
| Correct answers clear due cards. New cards stay in Learn. | conflict. It explains what a setting does to the schedule, but it does not warn of data loss. |
| Increase question and answer size. | conflict |
| Show the next seven days on Today. | conflict |
| Sample intervals only. FSRS scheduling is simulated. (Advanced scheduling, extras.js) | demo |
| Local preview · Sync off | data (sync status). DESIGN.md wants the current sync status shown. |
| Try the account layout with sample data. No sign-in details or network sync. | demo. Its privacy half would be allowed in a real product. |
| Demo student · Simulated sync / Connected devices · This browser (signed-in preview) | demo |
| Sample data stays in this tab. Create a snapshot to restore it in this browser. | allowed (data-loss). The wording is demo-specific; the real app has its own note (js/settings.js:56). |
| Sample decks and study history reset on reload. Account sync is disconnected in this preview. (app.js settings(), replaced before it shows) | demo |

## Dialogs and toasts (no screenshot)

| Text (verbatim) | Where | Verdict |
|---|---|---|
| Only preview preferences will change. | Restore defaults? dialog | allowed (data-loss: scope of a reset) |
| Completed reviews stay recorded. The remaining cards return to their decks. | End this session? dialog | allowed (data-loss) |
| Replace the current preview with the last snapshot made in this browser. | Restore local backup? dialog | allowed (data-loss) |
| Use Save during review to collect cards for another round. | Saved cards dialog, empty | conflict (helper in an empty state) |
| Notes for this card stay here until you reload. | old Scratchpad dialog (study.js oldScratch, unused) | allowed (data-loss), but the code is unused |
| Add a card first. | toast | allowed (error) |
| Daily limit reached. Adjust it in Settings. | toast | allowed (warning) |
| 126 cards · 8 due · 2 new · Exam … | old deck detail dialog (app.js detail, replaced by library.js) | data |

## Placeholders (inside empty fields)

Placeholders are helper text inside a field. The rule names screens, so they are listed apart. Each one is marked
conflict, because it explains what to type.

| Placeholder (verbatim) | Where | Verdict |
|---|---|---|
| What do you want to remember? | editor Question | conflict |
| Optional reminder | editor Memory hook | conflict |
| e.g. biology, chapter 2 | editor Tags | conflict |
| Filter cards or tags | deck card filter | conflict-lite: a search box with no visible label needs an aria-label instead |
| Term — definition | import paste box | conflict |
| New deck name | import new-deck name | conflict-lite: a missing field label |
| Type your answer here… | Review typed answer | conflict |
| Your answer | Play typed answer | conflict-lite: a missing field label |
| Notes for this card | Scratchpad notes | conflict-lite: a missing field label |
| Add a reminder for the answer side | Edit card from Review, Memory hook | conflict |
| Work through your answer… | old Scratchpad (unused) | conflict |
| Deck name | old create-deck form (unused) | conflict-lite: a missing field label |

## Tooltips (`title` attributes, visible on hover only)

| Text (verbatim) | Where | Verdict |
|---|---|---|
| Review due cards / Learn new cards | Today deck count chips | conflict-lite: hover-only helper. aria-labels already carry the full name. |
| Study this deck | Today play button | conflict-lite: same. Needs an aria-label (the prototype has none on this button). |
| View forecast by deck | forecast bars | conflict-lite |
| Expand or restore | pane expand buttons | conflict-lite. Needs an aria-label (the prototype has none). |
| "Tue · 12 reviews" style day titles | Review activity bars, calendar squares | data |

## Region labels (not counted)

STUDY QUEUE (Today hero eyebrow), QUESTION and ANSWER (Review panes), LIVE PREVIEW (editor). They name a region rather
than explain it, so they fall outside the rule. "STUDY QUEUE" is the most decorative of them: drop it if the owner reads
"caption" broadly.

## Counts

| Verdict | Count |
|---|---|
| conflict (screens, dialogs) | 27 |
| conflict-lite (screens) | 2 |
| conflict (placeholders) | 7 |
| conflict-lite (placeholders) | 5 |
| conflict-lite (tooltips) | 4 |
| allowed (warning, error, data-loss) | 15 |
| demo | 5 |
| data (kept if real) | 42 |

Strict conflicts total 34 (27 on screens and dialogs, plus 7 placeholders). Counting the "conflict-lite" items, the
total is 45.

The counts are tallied from the verdict column above. The tally treats a row as conflict when its verdict starts with
"conflict", and as allowed when it starts with "allowed".
