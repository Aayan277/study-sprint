# Study Sprint

Flashcards with FSRS scheduling. A static PWA with no build step (plain HTML, CSS and JS modules, libraries from CDNs at
pinned versions), served by GitHub Pages from `main`. State and next steps: `PLAN.md`. History: `CHANGELOG.md`.

## How I want you to work
- I'm new to coding: explain in plain language, keep code readable, tell me what to test when you're done.
- Opus agents plan and review, Sonnet agents write code (`.claude/agents`).
- Ask before anything hard to undo: data format changes, deleting features, adding a build step.
- PLAN.md lists decisions waiting for me ("Owner decisions waiting"). Never settle one as a side effect of a task; ask.
- One task per chat. At the end, update PLAN.md's handoff if work is unfinished.

## Risky areas: open a PR, give me a 3-line phone test checklist, wait for my OK
- Sync: `js/sync*.js`, `js/supa.js`, `supabase/`
- Import: `js/import*.js`, `js/anki*.js`, `js/doc-import.js`
- The database: `js/db.js`, `js/trash-db.js`, `js/own-db.js`, anything that changes what is saved
- The Own model: `js/own-*.js`, `js/settings-own.js`, `js/today-own.js`
Everything else is UI-only and can merge after a Code Reviewer pass.

## Screens
- No helper, tagline or caption text on screens. Explanations go in `js/help.js`. Keep only warnings, errors,
  legal/privacy and data-loss notes.
- A control without visible text needs an aria-label.
- Two styles, Original (`css/styles.css`) and Clinical (`css/clinical.css`), each light and dark, phone and computer.
  A UI change is checked in all of them.

## Checking your work
- Unit tests: `npm test` (about 30 s). On a branch the two `sw.js` version tests fail until the release bump; that's expected.
- Browser tests: `node tests/browser/run.mjs <name>` runs one file. Find the ones your change touches by grepping
  `tests/browser` for the ids and classes you changed, and update them when you move a button.
- Screenshots with realistic data: `SHOTS_OUT=/tmp/shots node tests/browser/readme-shots.mjs` (`SHOTS_MODE=light` for
  light). Open the PNGs and look before saying a UI change is done.
- Done means: `npm test` passes, the touched browser tests pass, you looked at screenshots, Code Reviewer has reviewed it.

## Releasing
- Before a release or merge, use the `release` skill (version bump, `sw.js` hash, full browser run).
- Never `pkill` by pattern; stop only processes you started, by PID.
