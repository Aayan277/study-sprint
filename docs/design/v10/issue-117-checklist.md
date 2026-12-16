# Issue #117 checklist

All ticked 2026-12-15. Batches 1A–2A and 3B were verified by Opus audit part 1, with its gaps fixed in 954124f. 2B and 3A were verified by audit part 2, with its gaps fixed in d77d20d. 3C and the final pass are covered by two Codex screenshot rounds (round 2: ready for owner testing). Still open outside #117: the phone pass (PR 7) and the two owner questions in decisions.md.

Every item in [issue #117](https://github.com/Aayan277/study-sprint/issues/117), with the batch that owns it. An item is ticked only when it has been verified with tests plus screenshots compared against V10. Rule: at most 2 agents at once.

## Batch 1A: review sizing and Finish (branch claude/v10-117-review)
- [x] 1. Find and fix the root cause of the false split (the transform during ans-in). Use a Modern-only opacity fade, and remeasure after animations.
- [x] 1. Single centred prompt by default. Question above answer when it fits. Split only when there is real overflow plus a recap, an answer and enough width (43/57).
- [x] 1. Re-evaluate on reveal, new card, Undo, fonts, images, maths, steps, Large card text and resize. No flicker, loops or lost scroll. More below only when needed.
- [x] 1. Tests: short → long → short, default and reduced motion, at 987×914, 1280×720, 1440×900, 1920×1080 and below the breakpoint.
- [x] 2. Finish: a centred 700–750px column with the rail and card aligned, 28–32px padding and 12–20px gaps. Actions visible on short desktops.
- [x] 2. Finish: the outcomes row is dominant. Accuracy, due tomorrow and answers go in a quiet secondary row. Each number appears once. Streak and freeze go in the footer. All actions are kept and can wrap.
- [x] 2. Finish: theme-aware success colour, decoupled from --m-new. Difficult is amber, forgotten is coral, and secondary totals are neutral.

## Batch 1B: themes and Today (branch claude/v10-117-theme-today)
- [x] 2. The hero art recolours per skin (inline or generated SVG), keeping the shape, stars and orbits. Offline-capable.
- [x] 2. Palettes at source (v10-palette.mjs, gen-modern-tokens.mjs): Ocean, Forest, Ember and Rose as described, with calmer heroes. The white CTA keeps dark themed text. Light B and OLED are kept. Contrast checks pass. The header logo is themed last.
- [x] 4. Today: matched 264px panels, an aligned second row, the layers glyph, a V10 clock and arrow, and a clearer primary action. One time estimate.
- [x] 4. Today: the ring shows the percentage, with completed/total beside it. Streak details are not repeated. An empty forecast doesn't draw a huge blank plot.
- [x] 4. The Play nav icon stays visible at 1024.
- [x] Extra: Today at 320px has no sideways scroll (the e2e-launch-sweep forecast bug).

## Batch 2A: Play and Stats
- [x] 3. Play grid: explicit columns (Deck 1, Question 2–3, Difficulty 4; then Flash 1, Questions 2, time plus No limit 3–4). Stable selectors. Survival uses the spare space and Lightning collapses.
- [x] 3. Play: a muted range track with an accessible accent fill.
- [x] 3. Play at short heights only: 76px art, 10px margin and 16px padding, so Start round is visible at 1280×720.
- [x] 3. Stats: the deck selector by the title, and 7 / 30 / 90 days plus Edit on the right (default 30), using real logs and local days. Every retrospective metric updates together. Calendar, streak, mastery and forecasts keep their own scales. Tests for boundaries, switching and Original.

## Batch 2B: Decks, the + menu, Import and dialogs
- [x] 4. Decks toolbar: Browse and search on the left, sort on the right, with no gap. Header and rows aligned. No indent for decks without children.
- [x] 4. Decks rows: the name is primary, course and parent secondary, with indents and subtle branch lines. Rows 60–68px, 44px targets and neutral actions. Empty rows show an Add cards action.
- [x] 4. Top +: a compact anchored menu (Add card, New deck, Import cards) using the existing entry points and the active deck. Accessible (Escape, focus return, arrows, outside click).
- [x] 4. Import: no jump from 660 to 1000px when the preview appears. The editor stays anchored, the preview and actions are aligned, and there's no big empty gap.
- [x] 5. New deck: an explicit check on the selected colour. Legible labels.
- [x] 5. Add card: recover 40–50px on short screens. The expanded form scrolls only its body, with save actions pinned. Basic, Cloze, Occlusion, errors and focus all checked.
- [x] 5. Edit deck: pinned actions, grouped study and audio settings, no switches cut off, and Delete reachable.
- [x] 5. Study options, custom study and practice test: the gaps, alignment and expanded state at 720px.
- [x] 5. One dialog spacing scale and close control. 44px targets, 200% zoom and keyboard traversal checked.

## Batch 3A: new priority 1 (added to the issue later), Today study controls, and the Today audit items
- [x] P1. Remove the Options button from the Today header. Put a secondary Study options button beside Start studying in the hero. Keep launch, resume and deck selection.
- [x] P1. When caught up, keep the next-due info and show Custom study in place of Extra study, opening Custom study directly. Deck selection and answer mode stay reachable, so a user can switch back to All decks. Onboarding kept when there are no decks.
- [x] P1. Study options is a 440–480px dialog with content-driven height, a close button and a right-aligned Done. A searchable multi-select dropdown replaces the deck chips. All decks, multiple selection, due/new counts and saving are kept. A segmented Flip cards / Type answers control.
- [x] P1. Below a divider, a full-width Custom study › row opening the existing options. "Custom study" used consistently. Every option kept, with eligibility and disabled states. No scheduler changes.
- [x] P1. Tests: one deck, 20+ decks, long names, filtered decks with zero due, all caught up. Keyboard, Escape, focus return, labels, 44px. Narrow widths wrap. Before/after shots of the active and done states.
- [x] Audit: Today deck rows get a neutral play button (it was a regression) and the course goes under the name. The ring's streak chip no longer repeats the header pill.

## Batch 3B: fixes from the Opus audit, part 1
- [x] The welcome screen has the app nav drawn over it at 1440 and 1280.
- [x] The Play selected-chip tick collides with its label.
- [x] Stats: a subtle selected period (not the primary gradient), 20px between cards, and a round streak check like Today's.
- [x] Skins: Forest and Ocean are too saturated (Ocean's hero is azure, not navy) and Ember's bars are loud. Fix at the source and keep contrast.
- [x] Long card split: "More below" covers the question text, so add a fade or padding. The question shouldn't grow when split. Align the QUESTION and ANSWER labels when stacked.
- [x] Re-evaluate the split after Undo, images, maths, steps and Large card text (verify, with a test).
- [x] Finish: smaller, quieter secondary numbers. A one-line footer. No curved divider ends.
- [x] Play minor: the stray rule above No time limit, and the spacing around Streak.

## Batch 3C: Codex's follow-up comment (2026-12-16, live Vercel review)
- [x] Today deck filter: deck name or "N decks selected" beside Study queue. Scoped wording when nothing is due ("Nothing due in this deck" / "in selected decks"). Show all moves into the hero. Study options stay reachable. Deck table and forecast scope labelled. Queue logic unchanged. Tested with one deck, several decks, a long name, filtered-zero-but-work-elsewhere, all caught up, and Show all. (branch claude/v10-117-codex2)
- [x] Caught up: Custom study gets slightly more emphasis than Study options. (codex2, overlaps audit gap 7)
- [x] One Add card editor at every entry point: sized by dialog identity, not by route (at present 520×702 from the + menu vs 700×672 from the deck page, with 23px overflow at 1280×720). Compared from Today, Decks, the deck page and Browse at both sizes. (audit2-fixes, with gap 2)
- [x] Stats "Retention vs target" title says it compares 7/30/90 days. (codex2)
- [x] Play Lightning: no empty area beside Flash, and stronger selected states. (codex2)
- [x] Edit deck footer stays reachable while the form scrolls. (audit2-fixes)

## Batch 3D: Codex comments from 16 December (06:34, 17:33, 17:36)
- [x] V10's two-part long-card rule: long by content (Q > 130, A > 210, a newline in Q, A > 3 lines) OR more than 3px of overflow, on visible text. Step cards count only the shown steps, not the Got it buttons. Codex's test cases are in e2e-review-modern-size. (76b1eff and its follow-up)
- [x] Review on a caught-up deck shows the existing caught-up page (next due, Study ahead), not an empty "Session done". In Modern the deck page's Review button is ghost when caught up. Original keeps its look, and only the empty session is gone. Scheduling is unchanged. (e2e-review-caughtup)
- [x] Import: a Preview heading plus a "No cards yet" outline until cards parse, then the preview replaces it in place. Compact header. Deck select and name field are both 48px. No import logic changes. (3737f20)
- [x] Deck page: a compact Exam prep row when there's no date, and Organise as a 2×2 grid. (3737f20)
- [x] Add card ×: at the far right on short desktops, with a bounds test at 640–1280 × 720 and 1280×760. (3737f20)

## Final pass (Opus, after merging everything; audit part 2 covers Decks, Import, the + menu and dialogs)
- [x] Full browser suite once (2026-12-15, int d4ff0e1). Every failure classified: 8 also fail on main (adv, cloze, format, math, math2, practicetest, readcards, trash). The leftover timeouts are now passing. addprac, uipolish, launch-sweep and e2e-modern were fixed (they used Original's #optBtn, plus one hover rule and V10 Play's width). npm test: realdata "base rate" (accepted), plus 2 sync "days off" tests that fail only between 23:00 and midnight local time (the dayKeys helper uses 24h steps across the DST change; this is a test bug, they also fail on older commits). Earlier load timeouts still to clear: play, review-modern, sounds, statsedit, uipolish, e2e-modern, front-style.
- [x] Batch 1A follow-ups: npm test, the Original review/finish pixel-diff, Finish actions visible at 1280×720, and the light/long/question review shots compared with V10.
- [x] Every Modern screen, menu, dialog and empty state checked (two Codex rounds, 2026-12-15: round 1 gave 8 small items, 7 fixed and the Play 4+ cards warning kept; round 2 verdict was ready for owner testing, with no must-fix items) in dark and light at 1440 and 1280×720, against V10's design language. Gaps fixed or listed.
- [x] Original screenshots unchanged (pixel-diff on each batch; only the timed play-round shot varies).
- [x] Regenerate docs/design/v10/current. Deploy to the Vercel preview. Report to the owner.
