# V10 groundwork: baseline, Clinical removal, and font coverage

V10 replaces the Clinical style and uses DM Sans instead of Geist. This page records the before screenshots and answers two questions in advance. What happens to people whose saved style is Clinical? What does DM Sans fail to draw? Nothing in the app changed. Every result here comes from a script in `tools/` that you can run again.

## Baseline screenshots

`before/` holds 147 screenshots, indexed in `before/README.md`.

- Original style, violet skin, 21 screens at 1440x900, 1280x720 and 390x844, light and dark (126 shots).
- Clinical style, the same 21 screens, at 1440x900 dark (21 shots).

The screens are Today, Decks, a deck, the card editor, Import, a review question and answer, a long card's question and answer, the session finish, Play setup and a Play round, Stats, and Settings at four places (top, Study, Advanced scheduling, Your data). The list also has the sign-in form (`#/settings/sync`), an empty account on Today and on Decks, and the first-run welcome.

Rerun with `node docs/design/v10/tools/baseline.mjs`. Shoot V10 later with `--runs "v10@1440x900,1280x720,390x844@light,dark" --out docs/design/v10/after`. The script checks `<html data-ui>` before each shot. A style the app does not know yet prints `FAIL ... drawn in "original"` and is not saved. A test run with `v10` today shows exactly that.

The script serves the app itself (`tools/serve.mjs`, the same server as `tests/browser/run.mjs`) and refuses every request to Supabase. Data is the fictional seed from `tests/browser/e2e-clinical.mjs`, plus a long multiple-choice card and a one-card deck to reach the finish screen.

## What happens to a saved "clinical" style

### Where the style value lives

The theme is `{ ui, skin, mode, oled }` in the `settings` store under the key `theme` (`js/db.js:36`). A copy sits in `localStorage` under `study-sprint-theme`.

- **Reading.** Every reader cleans the value first. `cleanUi` (`js/themes.js:25`) turns anything not in `UIS` (`js/themes.js:24`) into `'original'`. The head script in `index.html:58` paints the first frame from the `localStorage` copy and knows only `'clinical'`. `applyTheme` (`js/themes.js:73`) writes the cleaned value back to `localStorage` (`js/themes.js:88`), but never to the database.
- **Writing.** The database copy changes only when you touch a theme control. `saveTheme` (`js/settings.js:566`) and the sidebar toggle save the cleaned value.
- **Sync.** The theme does not sync. `SYNCED_SETTINGS` (`js/sync-data.js:22`) leaves it out. Pushes send only synced keys (`js/db.js:1186`). Pulls skip any key that is not synced (`js/db.js:1248`).
- **Backups.** Backups carry the theme. `exportAll` keeps every setting not in `LOCAL_ONLY` (`js/db.js:1145`). A restore writes the backup's raw `theme` (`js/db.js:1087`). Then `js/settings.js:683` applies the cleaned value. `checkBackup` never inspects the theme.

### Results in a real browser

`tools/clinical-exp.mjs` plants a value and runs four scenarios in Chromium. The app copies were the unchanged worktree and two scratch copies. In copy A, Clinical is removed with no migration. Copy B removes Clinical and reads `clinical` as `v10`, a stub style with no stylesheet. The edits are in `evidence/A-removed.diff` and `evidence/B-alias.diff`. Both copies also delete `css/clinical.css`. The raw output is in `evidence/*.json`.

| Case | App | First paint | After start | Database copy | Errors |
| --- | --- | --- | --- | --- | --- |
| (a) saved `clinical`, Clinical removed | A | original | original, **Original** chip checked | stays `clinical` until you change light/dark, then `original` | none |
| (a) same, with an alias | B | v10 | v10, **V10** chip checked | stays `clinical` until you change light/dark, then `v10` | none |
| (b) saved `v10` in today's app | current | original | original, **Original** checked | stays `v10` until you change light/dark, then `original` | none |
| (c) backup with `clinical`, restored | A | original | original | `clinical` (the raw backup value) | none |
| (c) same | B | v10 | v10 | `clinical` | none |
| (c) backup with `v10`, restored into today's app | current | original | original | `v10` | none |
| (d) sync row `theme` with `clinical` | all | n/a | unchanged | unchanged. The test row `newPerDay: 7` in the same batch was applied (`applied: 1`). | none |

The control run with today's app and `clinical` showed Clinical at first paint and after start.

Here is what each result means.

1. **Removal without a migration does not crash.** Clinical users silently land on Original, not V10. Their choice is lost.
2. **Older app versions handle `v10` safely.** They show Original with no error. The `v10` value survives in the database until the person changes a theme control on the old version. That change overwrites it with `original`.
3. **Backups never fail on the style value.** A backup brings in whatever style the source device had. The value is cleaned on read.
4. **Sync never carries the theme.** Case (d) cannot happen. A backup is the only way a style reaches another device.

### Recommendation: a read-time alias, no database migration

Map `clinical` to `v10` in `cleanUi` (one line, like `OLD_NAMES` for skins) and in the head script at `index.html:58`. Copy B shows the result. Every path lands on V10 at first paint, with no flash and no errors. That covers a saved value, a restored backup, and the `localStorage` copy. The stale database value fixes itself the first time the person touches a theme control. A one-time database rewrite adds a startup write and gains nothing, because every reader already cleans the value. Keep the alias permanently. Old backups that say `clinical` can be restored at any time.

The removal touches more than the alias. Check these points in the same change.

- `index.html` names each inline script by SHA-256 in the Content-Security-Policy (`index.html:16`). Editing the head script without new hashes blocks it. The page then has no theme at first paint. The first experiment run hit this: Chromium logged `CSP-VIOLATION script-src-elem blocked inline`. `tests/csp.test.js:27` expects exactly 3 inline scripts. Removing the Clinical loader (`index.html:89-91`) makes 2, so update the test too.
- `sw.js:15` lists `css/clinical.css` in `CORE`, and install adds each file with `c.add` (`sw.js:45`). Delete the file but leave it in the list, and every service worker install fails, so no update installs. This comes from reading the code. The experiments ran with service workers blocked.
- `css/styles.css` has 243 rules scoped `:root:not([data-ui="clinical"])`. After removal, they apply to V10 too. `js/fx.js:20` turns motion off under Clinical. `js/decks.js:303` reorders buttons under Clinical. 33 test files mention Clinical (case-insensitive search of `tests/`).

## Font coverage: DM Sans against Geist

The coverage numbers come from `tools/font-coverage.py`, which reads each font's character map with fontTools. The fallback names come from `tools/font-render.mjs`. It renders a sample card in Chromium and asks DevTools (`CSS.getPlatformFontsForNode`) which font really drew each line. The machine was macOS. Screenshots: `font/<stack>-390.png` and `font/<stack>-1440.png` for `geist`, `dmsans` and `dmsans-geist`. Raw data: `font/font-fallback.json` and `evidence/font-coverage.json`.

### The files

- **DM Sans** (`prototype/font.woff2`). One file, 62,724 bytes. It is variable, with two axes: weight `wght` 100 to 1000 (default 400) and optical size `opsz` 9 to 40. It maps 222 characters, a Latin-only subset. The licence is OFL 1.1, as for Geist.
- **Geist** (`fonts/`). Five files, 76,420 bytes in all. Each is variable with `wght` 100 to 900. `css/styles.css` declares them as 400 to 700. Together they map 604 characters. A page with only English text downloads only `geist-latin.woff2` (29,400 bytes). The same page in DM Sans downloads only DM Sans, even with Geist listed second.

### Coverage by range (characters in the font / characters assigned)

| Range | DM Sans | Geist | Drawn by, with DM Sans first |
| --- | --- | --- | --- |
| Basic Latin | 95/95 | 95/95 | DM Sans |
| Latin-1 Supplement | 95/96 | 95/96 | DM Sans |
| Latin Extended-A (Polish, Czech, Turkish) | 4/128 | 117/128 | system font (`.SF NS`) |
| Latin Extended-B | 0/208 | 19/208 | system font |
| Latin Extended Additional | 0/256 | 99/256 | system font |
| Vietnamese set | 4/108 | 107/108 | system font, mixed into words |
| IPA Extensions | 0/96 | 1/96 | system font |
| Greek | 0/135 | 0/135 | system font (both fonts) |
| Cyrillic | 0/256 | 134/256 | system font |
| Arrows | 2/112 | 2/112 | system font, Hiragino Sans for some |
| Mathematical Operators | 2/256 | 1/256 | system font |
| Maths sample `∑∫√≤≥≠±×÷→⇒∞∂∇αβγ` | 3/17 (`± × ÷`) | 3/17 | system font, Hiragino Sans for one |
| Japanese and Chinese sample | 0/22 | 0/22 | Hiragino Sans, Hiragino Sans GB |

Today's app draws Latin Extended, Vietnamese and Cyrillic in Geist. DM Sans alone would hand them to the system font, often in the middle of a word. The `dmsans-geist` render shows that listing Geist second gives those letters back to Geist. In the sample, Geist drew the 7 Latin Extended glyphs, the 10 Vietnamese glyphs and the 26 Cyrillic glyphs that DM Sans lacks. Greek, IPA, maths, arrows and CJK fall to the system font with either font, so they look the same as today.

### Recommendation: keep Geist second in the stack

Use `--f-ui: "DM Sans","Geist",system-ui,-apple-system,"Segoe UI",sans-serif`. Keep the five Geist `@font-face` rules and their `unicode-range` lines. Move the `<link rel="preload">` from `geist-latin.woff2` to the DM Sans file. Declare the DM Sans face as `font-weight:100 1000`.

This stack never downloads more than today does for English cards. It gives Polish, Czech, Turkish, Vietnamese and Cyrillic cards the same coverage they have now. The cost is that a word like `Dvořák` mixes two designs, DM Sans for most letters and Geist for `ř`. The same word with DM Sans alone mixes DM Sans with the system font instead. Compare `font/dmsans-1440.png` with `font/dmsans-geist-1440.png` to judge which mix reads better.

To avoid the mix for European languages, take the Latin Extended subset of DM Sans from the upstream project. It is under the same OFL licence. This file does not include it. Whether upstream DM Sans covers Vietnamese or Cyrillic was not checked here. Geist would still be needed for those.

## What did not work the first time

- The first experiment run on the scratch copies had the CSP hash failure described above. The hashes were then recomputed and the runs repeated. `tests/csp.test.js` passed 7 of 7 in copy A.
- The finish screen did not appear after rating a new card **Good**, because the card comes back in a learning step. The script now rates it **Easy**.
- Every experiment log has a `failed js/settings.js` request line. The script reloads the page while the Settings screen is still loading. It is not an app error, and no page error or console error was recorded in any scenario.
