# V10 owner decisions

Decisions the owner made. Newest first. Each one is final until the owner changes it.

## 2026-12-22

- **Who writes code and how much is tested** now follows `CLAUDE.md` and the `release` skill. This replaces "Model use" below and the writer and full-test-run lines in [plan.md](plan.md) and [worker-brief.md](worker-brief.md), which are kept as history.
- **Modern is on by default** since v4.75 (everyone moved in v4.76), and Original is called Classic. This replaces "Off by default" below.
- **Helper text: none on screens unless the owner asks.** If something is very confusing, flag it and ask the owner. This replaces the exception under "Captions" below.

## 2026-12-15 (after Codex's design review)

- **Owner prefers Codex's V10 look.** The full brief is in [owner-brief-codex.md](owner-brief-codex.md) and supersedes conflicting visual decisions above. In short: restore V10's Today hero artwork, mastery column, V10 nav icons (keep our Play icon), no ? or sun/moon in Modern's desktop top bar (both stay in Settings), Play at 1176px with V10's three mode cards and artwork, a focused Finish screen without nav, V10 type sizes, V10 dialogs, and a consistency pass on every other screen. Browse stays at 1000px. Use the source in ~/Downloads/Study-Sprint-V10.zip, not approximations. Original unchanged, no new features, no helper text.

## 2026-12-14

- **Mockup-only features: add** long cards side by side with a "More below" cue (PR 3), "Save & add another" (PR 4), session time and "Retry difficult cards" on finish (PR 3), Due/New chips that start that subset (PR 2), 7-day forecast on Today with per-deck breakdown (PR 2), Large card text, Shuffle and Show review intervals settings (PR 6). **Skip:** single Saved list, daily card goal, deck icons, folders, pinned decks, Hint, the Play extras, illustrations.
- **Captions: keep the no-helper-text rule.** Exception: where a setting is genuinely confusing, a short line is allowed, using judgement. Explanations otherwise go in `js/help.js`.

- **Off by default.** New and existing installs stay on Original; the user switches it on in Settings.
- **Name in Settings: "Modern"** (marked Beta). Internal id can stay short, e.g. `ui:'modern'`.

- **Light mode: option B ("lavender dusk").** Light lavender page, V10's dark violet hero kept. See `proto/e2-today-lightB.png` and `experiments-design.md`.
- **Top bar: use V10's horizontal top navigation on desktop.** Whatever lives in the current desktop sidebar gets a home in the V10 layout. Nothing is dropped.
- **Settings: every existing setting stays,** restyled in V10's Settings format (panels with grouped rows). Includes the Own model, trust test, FSRS optimizer, sync/account, backups, recently deleted and every other setting the mockup leaves out.
- **Phone: later.** Build desktop first. Each phase must keep the phone layout working and must not block a V10 phone layout. A dedicated phone pass follows the desktop work. Prototype picks to start from: Today P2, Decks D2, Review R2.
- **V10 replaces Clinical** as a Beta style in Settings. Saved `ui:'clinical'` maps to V10 when read (no database migration).
- **Accent skins, light/dark/auto and OLED all keep working in V10,** using the hue-swap rule and contrast fixes in `experiments-design.md`.
- **Model use: Sonnet writes code, Opus plans and reviews.** Go slower rather than waste usage.
