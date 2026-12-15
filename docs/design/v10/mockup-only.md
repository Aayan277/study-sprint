# V10 mockup-only features: checked against the real app

Goal: V10 replaces the Clinical style with no features lost. This file lists every feature, control, stat or setting the V10
prototype (`design-reference/prototype`) or its screenshots (`design-reference/screens`) show, and says whether the real app
(`study-sprint-v10`, branch `claude/v10-audit`, base 2110825) already has it.

Status:
- **exists**: the real app has it. The location or wording may differ. The evidence is a file:line.
- **partial**: the real app has part of it, or the same purpose in another form. The note says what differs.
- **missing**: no matching code found in `js/` or `index.html`. The evidence names what was searched.
- **demo-only**: a prototype stand-in for something the real app does for real. Do not build the demo version.

Method: the prototype's own code (app.js, study.js, library.js, editor.js, extras.js, session.js) gives the full feature
list, including dialogs and states with no screenshot. Each item was then searched in the real code. "No hit" means a
case-insensitive search of the named files found nothing, so a few "missing" items may exist under another name. Those
are marked "(no hit)".

## Counts

| Status | Count |
|---|---|
| exists | 52 |
| partial | 42 |
| missing | 26 |
| demo-only | 2 |
| **total** | **122** |

The counts are tallied from the status column of the tables below. Rerun the tally after any edit.

## Missing (26), by table number

- Today: #9 Review forecast panel on Today, #10 forecast bar click shows a per-deck breakdown, #13 a Due or New chip
  starts only that subset for one deck
- Decks: #18 a single "Saved" collection ("Saved (0)", the Saved tab, Saved as a Play source), #21 Pinned group and
  Pin / Unpin, #22 folder groups and the "Subject folder" field, #24 deck icons, #29 per-card practise button
- Editor: #43 Save & add another
- Review: #57 Hint, #64 expand / restore pane buttons, #65 side-by-side long-card layout with independent scrolling,
  #66 "More below" overflow cue, #68 no hover look under a still pointer after reveal
- Finish: #71 session time, #74 Retry difficult cards
- Play: #78 Last score, #82 card selection (All / Difficult / Previous mistakes / Saved), #86 hint, #88 Review mistakes
- Settings: #104 Daily card goal, #106 Shuffle cards, #107 Show review intervals, #113 Large card text, #114 Review
  forecast on Today toggle
- Visual assets: #122 the hero illustration and the Play mode illustrations

Partial items that hide a missing piece: #20 has no Mastery sort, #92 has no Study time tile, #58 has no scratchpad notes
box, and #116 has no Stacked / Split layout.

## Global shell

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 1 | Horizontal top nav: Dashboard, Decks, Play, Stats, Settings | partial | Real desktop nav is a left sidebar from 1024px with a deck list, sync and help (index.html:142, js/sidebar.js). Phones use 4 bottom tabs plus a gear (index.html:144-152, 128). DESIGN.md asks for horizontal desktop nav: this is a layout decision, and the sidebar's deck list, sync status, Help and collapse rail need new homes. |
| 2 | Streak "12 days" in the nav | exists | js/sidebar.js:123 (sidebar streak), js/today.js:113 and js/ui.js:138 (streak chip that opens the streak sheet). |
| 3 | Import and New deck buttons in the page header (Today, Decks) | partial | Today's header has only Options (js/today.js:97). Add cards is in the sidebar (index.html:143). Decks has "+ New deck" (js/decks.js:193). |
| 4 | "Dashboard" as the nav name for Today | partial | Real tab is "Today" (index.html:146). The prototype page title is also "Today". |

## Today

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 5 | Study queue hero: "20 reviews due · About 5 min · 6 decks" | partial | Real hero: ring, "N to go", due and new counts, "Start · N min" (js/today.js:105-115). There is no deck count. |
| 6 | Review now and Learn N new as two buttons | partial | One Start button for due plus new (js/today.js:115). New-only goes through Custom study (js/today.js:329, 369). |
| 7 | Daily progress ring "40%, 16 of 40, Daily goal" | partial | A ring exists, but it counts done out of today's work (js/today.js:106, js/fx.js:127). `dailyGoal` is unused since v4.10 (js/db.js:60). |
| 8 | 7-day goal checks (Tue…Mon) | partial | Last-7-days dots exist in the streak sheet and Stats (js/ui.js weekDotsHTML, js/streak-sheet.js:61). They mean "studied that day", not "goal met", and are not on Today. |
| 9 | Review forecast panel on Today (7 bars, "121 cards due over the next 7 days") | missing on Today | It exists only as a Stats widget, "Due in the next 7 days" (js/stats-layout.js:21, js/stats.js:407). |
| 10 | Forecast bar click opens "Tue · 12 reviews" by deck | missing | No click handler on forecast bars in js/stats.js. |
| 11 | "Tomorrow · 12 cards · 3 min" footer | partial | js/today.js:117 nextDueText appears only when nothing is due. |
| 12 | My decks table: Due, New, Mastery %, play button | partial | Today deck rows show due, new, exam badge and play (js/today.js:236-262). They have no mastery %. |
| 13 | Due or New chip starts only that subset for one deck | missing | Rows start the whole deck (`data-start`, js/today.js:259). |
| 14 | Unfinished session: "Continue studying", Resume session, End session | partial | Resume exists (js/today.js:101-103). Ending a paused session from Today is missing. Review has "End" (js/review.js:352). |
| 15 | Exam badge "Exam in 5d" on deck rows | exists | js/today.js:131 (Upcoming exams panel), 252 (badge on rows). The real app also has a mock exam and a new-card plan (js/today.js:133, 219). |
| 16 | Caught-up states: "All caught up", "Daily limits reached", Practice | exists | js/today.js:108, 116-118 ("Nothing due today", Extra study). The limits are real (js/settings.js:113, 121). |
| 17 | Enter on Today starts the queue | partial | Real single-key shortcuts exist (js/shortcuts.js:11). Enter-to-start on Today was not checked. |

## Decks

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 18 | "Saved (0)" link and Saved cards dialog | missing | The real app has four colour flags (js/browse-logic.js:16), set from Review's More menu (js/review.js:351). There is no single Saved list or count. Mapping Saved onto flags is a decision. |
| 19 | Browse cards (all decks) | exists | `browse` route (js/app.js:89). |
| 20 | Sort by: Due cards, Mastery, Name, Exam date | partial | js/decks.js:108: Due first, Exam, A–Z. There is no Mastery sort. |
| 21 | Pinned group, Pin / Unpin per deck | missing | Decks have no pin field (deck fields: name, course, color, parentId, exam, limits; js/decks.js, js/deck-tree.js:1). |
| 22 | Folder groups with collapse (Languages, Life sciences, Humanities) | missing | The real app folds subdecks under their course (js/decks.js:105) and shows a course code (js/decks.js:135). It has no folder object. |
| 23 | Subdeck chevron only on decks with real subdecks | exists | js/deck-tree.js:1, js/decks.js:74. |
| 24 | Deck icon tile (Lucide glyph in the deck colour) | missing | Decks have only a colour (`--deck`, js/decks.js:133). |
| 25 | Mastery bar and % per deck row | partial | js/decks.js:96 masteryBar, shown on deck tiles and the deck page (js/decks.js:451). It is a level bar, not a % column. |
| 26 | Row actions: Pin, Add card (+), Study | partial | Study exists (js/decks.js:151-153). Pin is missing. Add card per row was not found. |

## Deck workspace (#deck)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 27 | Header: ← Decks, name, "126 cards · Exam in 5d", Deck options, Add card | partial | Real: back, crumbs, name, exam line, Review, Exam prep, Practice test, a More menu (js/decks.js:296-313). |
| 28 | Cards panel: filter box, tabs All / Due / New / Saved | partial | The deck page embeds Browse (js/decks.js:322) with search and FILTERS (js/browse-logic.js:47: New, Due today, Suspended…). There is no Saved tab. |
| 29 | Per-card play (practise one card) | missing | No hit for "practi" in js/browse.js. |
| 30 | Study this deck: Due, New, Mastery %, Study deck | exists | Deck summary (js/decks.js:317) and Review button (js/decks.js:294). |
| 31 | Practice all | partial | Practice test (js/decks.js:304) and Custom study (js/today.js:329). The real app has no plain "practise every card without scheduling" button. |
| 32 | Exam prep panel: date, Start exam prep, Set exam date | exists | js/decks.js:287-301 (Exam prep, Add exam date). |
| 33 | Subdecks panel | exists | js/decks.js:318. |
| 34 | Organise: folder, Add subdeck, Import, Export CSV | partial | The More menu has Edit deck, Add subdeck, Import cards, Export, Share (js/decks.js:308-312). Folder is missing. |
| 35 | Deck options dialog: name, subject folder, exam date, colour | partial | Edit deck and the exam sheet (js/decks.js:308, js/exam-sheet.js). The folder is missing. |

## Card editor (#editor)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 36 | Type: Basic, Basic + reverse, Cloze, Image occlusion | exists | js/browse.js:12-18 (noteKinds, reverse.js, cloze.js), js/occlusion-editor.js. |
| 37 | Toolbar: bold, italic, list | exists | js/card-editor.js:1. |
| 38 | Toolbar: Σ maths | exists | js/card-editor.js:45. |
| 39 | Toolbar: attach image (also paste and drop) | exists | js/card-editor.js:15, 32. The real app also records sound (js/card-editor.js:34). |
| 40 | Live preview panel beside the fields | partial | The real preview shows only on phones and tablets, or when maths is present (js/card-editor.js:3, 53). Desktop uses a WYSIWYG box. |
| 41 | Memory hook field | exists | js/card-editor.js:258-263 (noteExtra). It shows on the answer side (js/review.js:372). |
| 42 | Tags field | exists | js/browse.js:7 (parseTags). |
| 43 | Save & add another | missing | (no hit) for "another / add next" in js/browse.js, js/card-editor.js. |
| 44 | Duplicate question error "This question is already in the deck." | partial | Import flags duplicates (js/import-screen.js:949). No duplicate check on single add was found. |
| 45 | Cloze "Hide selection" button, occlusion drag-to-hide | exists | js/cloze.js, js/occlusion-editor.js. |

## Import (#import)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 46 | Destination: New deck (name) or an existing deck | exists | js/import-screen.js. |
| 47 | File types csv, tsv, txt, xlsx, xls, pdf, pptx, apkg | exists | js/import-screen.js:128 (also json, colpkg). |
| 48 | Paste with tab, comma or dash detection | exists | js/import.js parseText. |
| 49 | Editable preview rows | exists | js/import-screen.js:940-972. |
| 50 | "Duplicate · skipped" and "Incomplete · skipped" | exists | js/import-screen.js:949, 972 ("Already in this deck", "Duplicate of an earlier card"). |
| 51 | "2 ready to import" summary | exists | Preview counts in js/import-screen.js. The exact wording differs. |
| 52 | Try example | partial | "Try sample cards" sits on the empty start (js/empty-state.js:14), not in Import. |

## Review (#review, #answer, #long)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 53 | Exit button | exists | "End" (js/review.js:352). |
| 54 | Progress "0 complete · 0 to retry · 20 left" with a 3-part bar | partial | Real: New / Learning / Due counts (js/review.js:348) and a progress bar (js/review.js:450). |
| 55 | Undo button, Ctrl/⌘+Z | exists | js/review.js:349. The real key is Z (js/help.js:70). |
| 56 | Card header: deck icon, deck name, mode (Review / New / Practice) | partial | Deck paths are loaded (js/review.js:142). A visible deck label in the card header was not found. |
| 57 | Hint | missing | (no hit) for a hint action in js/review.js, js/type-in.js, js/reading-cards.js. `data-hint` there is a tooltip. |
| 58 | Scratchpad | partial | The real one draws on the card with pen, eraser and clear (js/scratchpad.js:2, 39), key D. V10 uses a dialog with a canvas and a notes box. The notes box is missing. |
| 59 | Edit in the card toolbar | exists | Inside More (js/review.js:351). |
| 60 | Save / Saved toggle (aria-pressed) | partial | Flags via More (js/review.js:351). See #18. |
| 61 | Show answer with a Space badge | exists | js/review.js:464. |
| 62 | Four ratings with interval and 1–4 badges | exists | js/review.js:509. The real app also has a Suggested tag and step-by-step cards (js/review.js:509, 613). |
| 63 | Explanation line under the answer | exists | Memory hook / extra (js/review.js:372). The prototype hard-codes the sample sentence. |
| 64 | Expand / restore pane buttons | missing | Only picture zoom (js/review.js:402). |
| 65 | Long cards side by side, panes scroll independently | missing | The real layout setting is text alignment only (`cardAlign`, js/db.js:37). |
| 66 | "More below" overflow button | missing | (no hit) in js/review.js. |
| 67 | Typed answer box and word diff | exists | `reviewTyping` (js/db.js:48), js/answer-diff.js, per-deck typeAnswers (js/review.js:232). |
| 68 | No hover look under a still pointer after reveal (`.waiting`) | missing | A visual behaviour to build. |
| 69 | Tap or click the question to reveal (keeps text selection) | partial | Real: tap or Space flips (js/review.js:3). The selection guard was not checked. |

## Finish (#finish)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 70 | Session complete, "18 cards studied" | exists | js/review.js:940-964. |
| 71 | Session time "4m 32s" | missing | (no hit) for elapsed time in js/review.js. |
| 72 | Remembered / Difficult / Forgotten counts | partial | The real finish shows leeches and mix-ups (js/finish-extras.js:1-20). The three-way count was not found. |
| 73 | Next step: Learn N new / Review N due | exists | keepBtn (js/review.js:943). |
| 74 | Retry difficult cards | missing | (no hit) in js/review.js, js/finish-extras.js. |
| 75 | Back to Today | exists | js/review.js:94, 107. |

## Play (#play)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 76 | Modes Classic, Survival, Lightning | exists | js/play.js:42. |
| 77 | Best score per mode | exists | js/play.js:170, 233. |
| 78 | Last score per mode | missing | (no hit) in js/play.js. |
| 79 | Mode description lines | partial | Real mode cards show an example (`mode-ex`, js/play.js:192). |
| 80 | Round settings: Deck | exists | js/play.js:182. |
| 81 | Answer format: Multiple choice / Typed | exists | Question fieldset (js/play.js:199). |
| 82 | Card selection: All / Difficult / Previous mistakes / Saved | missing | (no hit) for a selection control in js/play.js. |
| 83 | Difficulty: Standard / Hard (no hints) | exists | js/play.js:4, 209 (Hard has 6 options). The real app also has Flash (js/play.js:212). |
| 84 | Questions count | exists | js/play.js:218. |
| 85 | Lightning seconds field | partial | Real Lightning is a fixed 60-second race (js/play.js:176). Pace per question is a range (js/play.js:220). |
| 86 | Hint ("Starts with …") | missing | (no hit) in js/play.js. |
| 87 | Results: "N of M correct", mistakes, Play again | exists | js/play.js:772. |
| 88 | Review mistakes | missing | (no hit) in js/play.js. |
| 89 | "Practice only" or "Reviews enabled" line | exists | The setting is real (js/db.js:61, js/settings.js:124). |

## Stats (#stats)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 90 | Scope select: All decks or one deck | exists | Stats for one course (js/db.js:42, js/stats.js:234). |
| 91 | Period switch 7 / 30 / 90 days for the whole page | partial | Only "Retention vs target" uses 7/30/90 (js/stats.js:104). Other widgets are fixed at 30 days. |
| 92 | Tiles: Reviews, Retention, Study time, Current streak | partial | Retention and Day streak widgets exist (js/stats-layout.js:16-17). Study time is missing (no hit in js/stats.js, js/stats-calc.js). |
| 93 | Weak-deck banner with "Practice weak cards" | partial | The leech coach is on finish screens (js/finish-extras.js:2, js/leech-coach.js:85). Hardest cards has a review link. There is no deck-level banner. |
| 94 | Retention trend line versus the previous period | partial | Retention and Retention vs target (js/stats-layout.js:17-18). There is no trend line. |
| 95 | Learning stages: New, Learning, Young, Mature | exists | js/stats.js:28 (LEVELS), Mastery widget (js/stats-layout.js:26). |
| 96 | Review activity bars | exists | Reviews per day (js/stats-layout.js:20). |
| 97 | Answer ratings donut with "91% Recalled" | exists | Answer buttons (js/stats-layout.js:23, js/stats.js:430-436). It is drawn as bars, not a donut. |
| 98 | Study calendar (365 days, click a day) | exists | js/stats-layout.js:19, js/stats.js:146 (day text). |
| 99 | Hardest cards with "Practice these cards" | exists | js/stats-layout.js:22, js/stats.js:304-305. |
| 100 | Deck mastery table (per-deck %) | partial | The Mastery widget shows per-card squares. There is no per-deck % table. |
| 101 | Exam readiness "78% ready" | exists | js/stats.js:336-342, js/exam.js readyEstimateText. |
| 102 | Frequently confused pair with practice | partial | "You mix these up" is on finish screens (js/finish-extras.js:13-20, js/confusion.js:26). It is not in Stats. |
| 103 | Review forecast in Stats | exists | js/stats.js:407. |

## Settings (#settings)

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 104 | Daily card goal | missing | `dailyGoal` is unused (js/db.js:60). |
| 105 | Type answers | exists | `reviewTyping` (js/db.js:48). The toggle lives on the Review screen, not in Settings. |
| 106 | Shuffle cards | missing | (no hit) in js/queue.js. |
| 107 | Show review intervals | missing | Intervals always show. |
| 108 | Daily review limit, New cards per day | exists | js/settings.js:113-122. |
| 109 | Review order: Due first / New first / Exam first | partial | Only the "Learning cards" order exists (js/settings.js:132). |
| 110 | Advanced scheduling: target retention, learning step, leech threshold | exists | js/settings.js:127, 147, 211. The real app has much more (relearning steps, maximum interval, scheduler, own model, easy days). |
| 111 | Play: Count Play answers as reviews, Round timer | exists | js/settings.js:124, 205. |
| 112 | Play: Default answers, Default difficulty | partial | Play remembers the last choices (js/play.js:44). There is no Settings default. |
| 113 | Large card text | missing | (no hit) in js/ or css/styles.css. |
| 114 | Review forecast on Today toggle | missing | Follows #9. |
| 115 | Theme: Midnight / OLED black | partial | Real: light/dark, 5 skins, Style (Original/Clinical), OLED (js/settings.js:77-90, js/themes.js:15). "Midnight" is a new dark palette. |
| 116 | Card layout: Automatic / Stacked / Split | partial | Card text alignment (js/settings.js:93, js/db.js:37). |
| 117 | Animations toggle | partial | Smooth transitions (js/settings.js:102, js/db.js:40) covers view transitions only. The V10 toggle kills every transition and animation (`.still`). |
| 118 | Account & sync with "Preview signed-in view" | demo-only | Real sync and sign-in exist (js/settings.js:227, 883). The preview button is a prototype stand-in. |
| 119 | Data & backups: Import, Export CSV, Create backup, Restore backup | exists | js/settings.js:232-255, js/export.js:38. |
| 120 | Restore defaults (all preferences) | partial | Only scheduling has "Reset to defaults" (js/settings.js:222). |
| 121 | "Saved on this browser" header note | demo-only | It describes prototype storage. The real app syncs. |

## Visual assets

| # | V10 feature | Status | Evidence / what differs |
|---|---|---|---|
| 122 | Stacked-card hero illustration (Today) and the glowing icon illustrations on the Play mode cards | missing | New art. DESIGN.md limits illustration to the main study queue and game selection. |

## Behaviour conflicts to settle before building

- **Space on a revealed long card** (prototype study.js keydown): Space scrolls the answer, and at the bottom it rates
  **Good**. In the real app Space only flips (js/review.js:3, 363). A key that grades without a deliberate 1–4 press is a
  behaviour change. Keep the real behaviour until the owner decides.
- **Undo key**: the prototype uses Ctrl/⌘+Z. The real app uses Z as a single key that can be turned off (js/db.js:41,
  js/shortcuts.js:11). Keep Z.
- **Progress meaning**: the prototype counts complete / to retry / left. The real app counts New / Learning / Due.
  Changing the counts changes what students read during a session.
- **Ring meaning**: the prototype ring is a configurable daily goal. The real ring is today's work. DESIGN.md asks to
  "distinguish meeting a goal from clearing all due cards", so a goal needs a real setting (#104) or the ring keeps its
  current meaning.
- **Play Start round button** is styled wrongly in the prototype: `.title button{padding:5px;color:#b6c2db}` (style.css)
  overrides `.primary`, so it renders 30px tall with grey text. Do not copy that look.

## Real features the V10 screens give no place

These are not mockup-only, but the same audit found them while searching. Each needs a destination so nothing is lost:
desktop sidebar deck list and collapse rail, Help (#/help), sync status in the sidebar, What's new, install prompt, reminders
and the app badge, rescue plan after a break, streak freeze and days off, Custom study, Practice test and mock exam,
Share deck, Recently deleted, flags, suspend / bury / reset / set due (Review More menu), Read aloud and recorded sounds,
step-by-step cards, glossary underlines, the Customise Stats layout, Time of day and Difficulty widgets, light mode and
the five skins, single-key shortcuts setting, easy days, own model and trust test, storage and account space, Danger zone.
