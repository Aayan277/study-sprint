# Developing Study Sprint

Notes for working on the code. For what the app does, see the [README](../README.md).

Study Sprint is a static web app: plain HTML, CSS and JavaScript modules with no build step. Rules for what the app stores and who can see it are written for users in [privacy.html](../privacy.html) and [terms.html](../terms.html). The code is all rights reserved: see [LICENSE](../LICENSE) and [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

Setting up the optional sync backend is covered in [sync-setup.md](sync-setup.md); the owner's pre-launch steps are in [owner-launch-checklist.md](owner-launch-checklist.md).

## How it is built

Plain HTML, CSS and JavaScript modules. There's no build step, so Vercel serves the files exactly as they are. Libraries come from a CDN at pinned versions, and all but the first load only when needed: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2 for scheduling; KaTeX for maths, the first time a card shows a formula; SheetJS when you import an Excel file; pdf.js when you import a PDF; fflate when you import slides or an Anki deck; and fzstd and sql.js for Anki decks.

Smaller modules, such as the practice test, Suggest cards and Suggest tags, say what they do in a comment at the top of each file.

| File | What it does |
| --- | --- |
| `index.html` | Page frame: header, screen area, bottom tab bar |
| `css/styles.css` | Base styles and the Classic look. The theme colors are at the top |
| `css/modern.css` | The Modern style (the default for new installs). Loaded only when Modern is on; every rule is scoped to `html[data-ui="modern"]` |
| `js/app.js` | Starts the app, switches screens, Settings and backups |
| `js/db.js` | Saving and loading (IndexedDB), backup export and restore |
| `js/decks.js` | Deck list, deck page, create/edit/delete |
| `js/browse.js`, `js/browse-logic.js` | The card list: search, filters, sorting, and every card action |
| `js/import.js` | Format detection for pasted text, files and sheets |
| `js/import-screen.js` | The Import screen and its preview |
| `js/cloze.js` | Cloze cards: blanks, safe rendering, saving and healing notes, the link finder |
| `js/occlusion.js`, `js/occlusion-view.js`, `js/occlusion-editor.js` | Image occlusion: box maths and saving, pinch-zoom viewer, the drawing editor |
| `js/anki.js` | Turns Anki notes into cards (HTML to text, cloze, decks, tags) |
| `js/anki-read.js` | Opens .apkg files (unzip, decompress, read the SQLite database) |
| `js/sync-data.js` | Sync groundwork: change times, review ids and deleted markers on every save |
| `js/sync.js`, `js/sync-merge.js`, `js/supa.js`, `js/sync-config.js` | Syncing: when to sync, which version wins, the small Supabase client, and which project |
| `js/password.js` | Password rules for new passwords (8+ characters, a letter and a number) |
| `js/export.js` | Exporting a deck as CSV or an Anki deck |
| `js/exam.js` | Exam date mode: the final pass, limits, pulling cards in, Exam prep, new cards a day |
| `js/format.js`, `js/card-editor.js` | Card formatting: marks ↔ HTML, and the B / I / • editor |
| `js/media.js` | Pictures and sounds: shrinking, saving and showing them |
| `js/recorder.js`, `js/recorder-logic.js` | Recording a sound with the microphone (loaded when you first press the mic button) |
| `js/speech.js` | Reading cards aloud |
| `js/balance.js` | Evening out reviews across days, and easy days |
| `js/deck-tree.js` | Subdecks: paths, what's inside a deck, inherited settings, and the rows of a searchable deck tree |
| `js/deck-picker.js` | A searchable deck tree in a sheet (Stats uses it; written to be reused) |
| `js/exam-sheet.js` | Setting an exam date: the short "Add exam date" sheet, and the save shared with Edit deck |
| `supabase/setup.sql`, `supabase/media.sql`, `supabase/limits.sql`, `docs/sync-setup.md` | Setting up a Supabase project for sync (tables, pictures, space limits, account deletion; email, captcha and keep-awake steps) |
| `.github/workflows/tests.yml` | Runs the quick tests on every pull request and after every merge to `main` |
| `.github/workflows/keep-supabase-awake.yml` | Daily ping so the free Supabase project doesn't pause |
| `.github/workflows/backup.yml` | Nightly encrypted copy of the database (the free plan makes none) |
| `.github/workflows/keep-workflows-enabled.yml` | Weekly job that stops GitHub from switching off the scheduled jobs after 60 days of no activity |
| `.github/workflows/fuse-watch.yml` | Daily check that opens a GitHub issue when the free plan's space is 80% full |
| `js/today.js`, `js/study-data.js` | The Today home screen, and the data Today and Review share |
| `js/rescue-sheet.js` | The "Back from a break" catch-up plan sheet (lazy) |
| `js/onboarding.js` | The first-run start (landing-page welcome, name, add cards) and the guided first review |
| `js/install.js` | The Install card on Today and the Install app row in Settings |
| `js/review.js` | The Review session (flip, rate, finish) |
| `js/srs.js` | FSRS-6 scheduling (wraps ts-fsrs) |
| `js/fsrs7-model.js`, `js/fsrs7-sched.js`, `js/srs7.js` | FSRS-7 (beta, off by default): the memory model, the scheduler rules and the card-state glue (our own port, checked against ts-fsrs 6 beta) |
| `js/fsrs7-fit.js` | Fits FSRS-7's 34 weights to your own reviews (Optimize parameters with FSRS-7 on) |
| `js/sched-settings.js` | Checking and applying the advanced scheduling settings |
| `js/queue.js`, `js/days.js` | Which cards are due today (a study day starts at 4am) |
| `js/match.js` | Checking typed answers (typos, alternates, articles, spaces) |
| `js/answer-diff.js` | Which letters of a typed answer were wrong (marks wrong, extra and missing letters) |
| `js/math.js` | Finding `$...$` maths in card text, maths as plain words and speech, and loading KaTeX when a card first shows it |
| `js/play.js` | The Play screen |
| `js/game.js` | Game rules: scoring, timers, wrong-answer options |
| `js/leech-coach.js`, `js/leech-logic.js` | "Cards you keep forgetting" on the finish screens: Memory hook, Split, Comparison, Edit, Delete, Keep suspended, Fix later |
| `js/confusion.js`, `js/compare-sheet.js` | "You mix these up": pairs from `mixedWith` log rows, and the Compare sheet (side by side, Review these, comparison card, Not confused) |
| `js/autograde.js` | Turning Play answers into review ratings |
| `js/stats.js`, `js/stats-calc.js` | The Stats screen and the numbers behind it (the streak walk with its freeze and days off is in `stats-calc.js`) |
| `js/streak-sheet.js` | The "Your streak" sheet: the freeze explained, the last 7 days, planning and removing days off |
| `js/themes.js`, `js/sample.js`, `js/ui.js` | Themes and styles (Modern, Classic), the sample deck, shared helpers |
| `tests/browser/readme-shots.mjs` | Makes the README and manifest screenshots in `docs/screenshots/` from the real app |
| `tests/browser/promo-images.mjs` | Makes `docs/hero.png`, `docs/hero-light.png` and the link-preview picture `icons/og-1200x630.png` from those screenshots |
| `tests/*.test.js` | Tests for every rule above that doesn't need a browser |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and installing as an app |

Release notes are in [CHANGELOG.md](../CHANGELOG.md), with older history in [plan-history.md](plan-history.md) and the current plan in [PLAN.md](../PLAN.md). What changed in each release is in `js/whats-new.js` (also shown in the app: Settings → About → See what’s new).

## Running it on your computer

ES modules don't load from a `file://` address, so use a tiny local server:

```
npx http-server -c-1
```

Then open the address it prints.

## Releasing a change

Phones keep the old copy of the app files until `CACHE` in `sw.js` changes. So on every release that changes any app file:

1. Bump `APP_VERSION` in `js/app.js` (for example `4.52` to `4.53`) and `CACHE` in `sw.js` (for example `study-sprint-v128` to `study-sprint-v129`), and add a "What's new" entry in `js/whats-new.js`.
2. Run `node tests/update-sw-hash.mjs` to save the files' new fingerprint in `sw.js` (it covers `css/`, `js/`, `icons/`, `fonts/`, `index.html` and the manifest). `npm test` fails with a reminder until the `CACHE` bump and this step are both done.
3. Before merging, run `npm test` and the browser tests that match the risk: the screens touched for a visual-only change, the full `node tests/browser/run.mjs` for sync, import, the database or the Own model, and the features touched for anything else (see below; the `release` skill has the details).

Branches that are worked on side by side don't bump `sw.js`; do one bump when they are merged. Changes to files that aren't in `sw.js` (the README, for one) need no bump.

If the look of the app changed, also run `node tests/browser/readme-shots.mjs`: it remakes the screenshots in `docs/screenshots/`
(phone shots of Today, Review, Play, Stats, Decks and Import for the manifest, and computer shots of Today, Review, Play, Decks and
Import for the README) from the real app in Modern, Violet Dark, so they never go stale. `docs/hero.png`, `docs/hero-light.png`
and the link-preview image (`icons/og-1200x630.png`) are made from those screenshots by `node tests/browser/promo-images.mjs`: run it after `readme-shots.mjs`, or when the headline changes.

## Running the tests

```
npm install     # once
npm test
```

`npm test` runs `node --test` with Node's built-in test runner. The one-time `npm install` fetches ts-fsrs, which a few tests check the scheduling against (they are skipped without it). To run one file, use for example `node tests/import.test.js`. `node tests/sim/exam-sim.mjs` simulates 300 cards up to an exam and prints the reviews per day and the predicted exam-day recall. `npm run test:sql` checks the Supabase scripts against a local PostgreSQL and skips cleanly without one.

### Browser tests

`tests/browser` has tests that open the app in a real (hidden) browser and click through it: Review, Play,
import and export, sync (against a fake Supabase), subdecks and more. Each check prints PASS or FAIL.

```
npm run test:browser            # all of them (about 40 minutes)
npm run test:browser review     # only the ones with "review" in the name
```

They need Playwright and its Chromium browser. On Claude Code's cloud computers that is already there; on your own computer, install them once with `npm install --no-save playwright && npx playwright install chromium`. Screenshots and downloads go in
`tests/browser/out`. `tests/browser/files` has the sample files the tests import (Anki decks, a spreadsheet);
`make-files` has the Python scripts that made the Anki ones (they need the `anki` Python package). Two browser-test runs from one checkout share `tests/browser/out` and collide, so use a separate worktree for each.
