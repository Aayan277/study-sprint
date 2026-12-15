# Modern style (V10): build plan

**What changes.** A new Beta style called **Modern** that follows the V10 reference (DM Sans, midnight panels, violet accents, horizontal top bar). It replaces Clinical in Settings and is off by default. No feature is removed: every row in [feature-map.md](feature-map.md) keeps a home. Owner decisions are in [decisions.md](decisions.md).

**Evidence this plan rests on.** [feature-map.md](feature-map.md) (252 features), [tokens.md](tokens.md), [experiments-behaviour.md](experiments-behaviour.md) (migration, fonts, baseline), [experiments-design.md](experiments-design.md) (skins, light B, phone), [mockup-only.md](mockup-only.md), [captions.md](captions.md).

## PRs in landing order

| PR | Change | Depends on | Gate |
|---|---|---|---|
| 1 | Foundation: Modern style switch, tokens, font, skins, light B; Clinical removed | trunk | Owner phone test (changes a saved setting) |
| 2 | Top bar + Today + Decks list | 1 | Owner review (interaction) |
| 3 | Review + session finish | 1 | Owner review (interaction, keyboard) |
| 4 | Deck workspace, Browse, card editor, Import | 1 | Owner phone test (touches import screens) |
| 5 | Play + Stats | 1 | Owner review |
| 6 | Settings (every setting incl. Own model) + sync/account + other sheets | 1 | Owner phone test (sync and Own screens) |
| 7 | Phone pass (P2 / D2 / R2 from the prototype) | 2–6 | Owner phone test |

PR 1 lands first. PRs 2–6 each branch from PR 1 and touch separate files (see each section), so they can be built one after another without conflicts. `sw.js` and `APP_VERSION` are bumped once at merge, per the release skill.

Writer model: Sonnet. Reviewer: Opus Code Reviewer before every merge.

## Rules every PR keeps

- All Modern CSS lives in `css/modern.css` and only applies under `html[data-ui="modern"]`. Original is untouched; `before/` screenshots of Original must still match.
- No logic changes beyond what the section names. Counts come from the real queue code.
- No helper/caption text on screens (CLAUDE.md). Explanations go in `js/help.js`.
- A control without visible text gets an `aria-label`.
- Contrast uses the fixed palette from `experiments-design.md` (including the darker primary gradient `#7560e1→#5a3bcf`).
- Proof per PR: `npm test`, the full `node tests/browser/run.mjs`, and `docs/design/v10/tools/baseline.mjs --runs "modern@1440x900,1280x720,390x844@light,dark" --out docs/design/v10/after`, with before/after/mockup side by side.

## PR 1: Foundation

- [ ] Depends on: trunk (`2110825` or later).
- [ ] Files: `js/themes.js`, `js/settings.js`, `js/db.js` (comment only), `js/fx.js`, `js/decks.js`, `index.html`, `css/modern.css` (new), `css/clinical.css` (deleted), `css/styles.css` (selector codemod only), `fonts/dm-sans.woff2` (new), `sw.js` file list, `js/help.js`, `THIRD-PARTY-NOTICES.md`, `tests/csp.test.js`, `tests/clinical-css.test.js` → `tests/modern-css.test.js`, `tests/browser/e2e-clinical.mjs` → `e2e-modern.mjs`.
- [ ] Change:
  - `UIS` becomes Original + Modern (Beta). Read-time alias `clinical → modern` in `cleanUi` and the head script. No database migration (theme never syncs: `js/sync-data.js:22`).
  - Codemod `:root:not([data-ui="clinical"])` → `:root:not([data-ui="modern"])` in `styles.css` (243 rules), with a script in `tools/` that a reviewer can rerun.
  - Tokens from `tokens.md` as CSS custom properties; skin hue-swap rule, light B, OLED.
  - Font stack `"DM Sans","Geist",system-ui,…`; keep Geist unicode-range faces as fallback; preload DM Sans only under Modern.
  - Drop Clinical-only branches (`fx.js:20` reduced motion, `decks.js:303` button order, accent naming).
  - Recompute the head-script CSP hash; remove `css/clinical.css` from `sw.js`.
- [ ] Result you see: Settings → Appearance shows Original / Modern (Beta). Picking Modern changes fonts, colours and panels app-wide; layouts are still Original's.
- [ ] Unit: csp, fonts, themes, modern-css tests pass.
- [ ] Live: a saved `ui:'clinical'` opens as Modern at first paint; a backup with `clinical` restores into Modern; switching back to Original matches `before/` screenshots.
- [ ] Perf: English page in Modern downloads one font file (DM Sans, 62.7 KB); Original still downloads only geist-latin. Fail if Modern loads Geist on an English page.

## PR 2: Top bar + Today + Decks

- [ ] Files: `js/nav.js`, `js/decks.js`, `js/deck-tree.js`, `js/empty-state.js`, `css/modern.css` (Today/Decks/nav section).
- [ ] Change: horizontal top bar on desktop in Modern. Everything in the current sidebar (deck list, sync status, light/dark toggle, collapse) gets a home: sync status and light/dark in the top bar's right side, the deck list in Decks. Today: queue hero, today's-work ring (real count, not a goal), compact deck table, upcoming exams. Decks: chevrons only on real subdecks, Due violet / New mint, zero is a dash, accessible names with counts.
- [ ] Live: counts on Today and Decks equal the queue counts in Original for the same fixture; every sidebar action still works; keyboard order is sensible.

## PR 3: Review + finish

- [ ] Files: review/session JS that renders the card shell (named during the build), `css/modern.css` (study section).
- [ ] Change: focused review layout at 1080px max, Show answer 440×58 Soft Violet A, four equal rating buttons with key hints, no false hover after reveal, instant input during the reveal animation. Every current card action stays reachable (info, flag, bury, suspend, edit, undo; keys E I - @), plus cloze, occlusion, audio, typed answers and maths. Finish screen in V10 style with the real counts.
- [ ] Live: a scripted review of a 20-card fixture gives the same grades and next intervals as Original; every shortcut works; long card last line is never covered.

## PR 4: Deck workspace, Browse, editor, Import

- [ ] Change: deck page in V10's workspace layout with every real action (exam date, custom study, export, subdecks, settings). Browse keeps its filters, bulk actions and Tools with a visible selection count. Editor and Import in V10 dialogs; all real formats (Anki, CSV, Excel, PDF) and their error paths.
- [ ] Live: import each fixture in `tests/browser/files`; results identical to Original.

## PR 5: Play + Stats

- [ ] Change: Play mode cards and round settings in V10 style, using the real modes and options. Stats in V10 panels, real data only, missing data shown as missing.
- [ ] Live: every Play mode completes a round; Stats numbers equal Original's for the same fixture.

## PR 6: Settings and everything else

- [ ] Change: every current setting in V10 Settings panels, grouped as today, including the Own model, trust test, FSRS optimizer, sync and account flows, backups, reset, recently deleted. Also help, onboarding, install, legal pages, glossary, mock exam, occlusion editor, leech coach.
- [ ] Live: every row in `feature-map.md` for these screens is exercised; sign-in and backup restore work on a disposable fixture.

## PR 7: Phone pass (after desktop)

- [ ] Change: V10 phone layouts starting from prototype picks Today P2, Decks D2, Review R2; bottom tabs restyled.
- [ ] Live: 390×844 screenshots for every screen; touch targets ≥44px; no sideways scroll.

## Still unproven

- 109 feature-map rows name a test that never mentions the control. Each PR checks its own rows and adds a test where one is missing.
- Which of the 26 mockup-only features to add: owner decision pending ([mockup-only.md](mockup-only.md)).
- Caption conflicts: owner decision pending ([captions.md](captions.md)). Default until then: follow CLAUDE.md and leave captions out.
