# Modern style: shared brief for PR 2–6 workers

You build one area of the **Modern** style (the V10 look) for Study Sprint, a static flashcard PWA (plain HTML/CSS/ES modules, no build step). Modern is a Beta style, off by default, under `html[data-ui="modern"]`. PR 1 (foundation: tokens, font, skins, light mode B, Clinical removed) is already in your branch's history.

The owner is new to coding and usage-limited. Work efficiently: read only what your area needs, use `rg` to find code, don't re-read large files.

## The spec, in priority order

All reference docs are read-only, at `/Users/aayansiddiqui/Coding Projects/study-sprint-v10/docs/design/v10/` (call it DOCS):

1. Your repo's `CLAUDE.md`: no helper/caption text on screens (except a short line where a setting is genuinely confusing), explanations go in `js/help.js`, an `aria-label` for every control without visible text.
2. `DOCS/decisions.md`: owner decisions. They win over the mockup.
3. `DOCS/plan.md`: your PR's section and "Rules every PR keeps".
4. `DOCS/feature-map.md`: every row for your screens must still work and must have a home in the Modern layout. No feature may be lost. A missing control in the mockup is never permission to remove it.
5. The V10 reference: `/Users/aayansiddiqui/Downloads/design-reference/DESIGN.md`, `screens/*.png` (the target look at 1440×900), `DOCS/tokens.md` (measured values), `DOCS/captions.md` (which mockup text to leave out).
6. `DOCS/mockup-only.md`: mockup features. Build only those that `decisions.md` approves for your PR.

## Hard rules

- **Visual only, unless your section says otherwise.** Keep all logic, counts, scheduling, data formats, sync and offline behaviour. Counts come from the real queue code, never from mockup numbers.
- **Original must not change.** All new CSS goes under `html[data-ui="modern"]` (or `:root[data-ui="modern"]`).
- **CSS goes only in your area's section of `css/modern.css`,** between your `/* === <AREA> start === */` and `/* === <AREA> end === */` markers. Never edit another section or the foundation tokens at the top. If you need a new token, define it inside your section, scoped to your area. This lets five PRs merge without conflicts.
- **Markup/JS changes:** only where CSS can't do it. Keep the same ids, classes and data attributes that tests and other code use; add classes rather than rename. If Modern needs different markup, branch on `document.documentElement.dataset.ui === 'modern'` in the fewest places possible, and keep the Original markup intact.
- **No new files** unless unavoidable (each new file must be added to `sw.js`'s list; say so in your report). Do not bump `APP_VERSION` in `js/app.js` or `CACHE` in `sw.js`.
- **Dark and light (mode B), every accent skin and OLED must work.** Text contrast must be at least 4.5:1, and UI parts at least 3:1.
- **Keyboard:** every shortcut keeps working; focus is visible; order is sensible. Respect reduced motion.
- **Desktop first. Phone (390 px) must still work** (no sideways scroll, nothing unreachable). A full phone redesign comes later in PR 7, so don't build it now.
- Never `pkill` by pattern; kill only PIDs you started. No push, no PR, no merge. Commit locally on your branch.

## Verify before you commit (report real numbers)

1. `npm test`. Two failures are known and accepted: "CACHE differs from origin/main's" and the `realdata.test.js` "base rate" one.
2. Browser tests for your area: `node tests/browser/run.mjs <name> …` for every e2e file covering your screens (find them in `DOCS/feature-map.md`'s test column). Then run the **full** `node tests/browser/run.mjs` once at the end. Each run uses its own random port, so parallel worktrees are safe. Classify any failure as yours (fix it) or pre-existing (prove it by running the same test on the commit you branched from).
3. Screenshots: `node DOCS/tools/baseline.mjs --runs "modern@1440x900,390x844@light,dark" --root <your worktree> --out <your worktree>/v10-shots` (`--root` serves your worktree's app; without it the script would shoot the PR 1 worktree; keep `v10-shots/` out of your commit). Compare your 1440×900 dark screenshots with the matching `design-reference/screens/*.png` and fix what clearly differs in hierarchy, spacing, colour or type.
4. Original unchanged: shoot `original@1440x900@dark` for your screens and run `DOCS/tools/pixel-diff.mjs` against `DOCS/before/`. Any nonzero diff must be explained (e.g. a clock) or fixed.
5. Walk your feature-map rows: for each one, confirm it works in Modern (test or a scripted click). Add a small test where the row has none and the risk is real.

## Commit and report

- Commit message: `Modern: <area>` plus a short body, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Report (under 40 lines): commit hash, files changed, test counts with each failure classified, Original pixel-diff result, feature-map rows checked vs total for your area (list any without a home), approved mockup features built, any markup/JS changes and why, open questions for the owner, and paths to 3 screenshots at 1440×900 (dark, light, and one more).
