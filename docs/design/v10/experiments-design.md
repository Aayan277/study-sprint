# V10 design experiments: skins, light mode, phone

Date: 2026-12-14. These results come from a throwaway prototype. It is not app code. The scratch folder is `/private/tmp/claude-501/s/777044359737/scratchpad/v10-proto` (`index.html`, `app.js`, `proto.css`, `palette.js`, `measure.mjs`). To reproduce, serve that folder on port 8125 and run `node measure.mjs <out dir>`. That rebuilds every number and screenshot below. All data is fictional.

**The question.** V10 is only pictured in dark violet at desktop width. The app also has five accent skins, light/dark/auto mode, OLED black and a phone layout. We need to know what V10 should look like in each of those, and whether the colours stay readable.

**How it was measured.** All V10 colours live in one token table (`palette.js`), copied from the reference CSS after the overrides. The script computes WCAG contrast from those tokens. Translucent chips are first blended onto the panel. Gradients are measured at every colour stop and the worst one counts. Then a browser check confirmed the page really draws those tokens. For all 40 palette renders, the Due chip text and background, the New text and the primary button colour matched the tokens exactly (40 of 40).

**Skins covered.** violet, ocean, forest, ember and rose, from `css/styles.css`. In `js/themes.js`, neon, onyx and kuro are no longer skins. They are old saved names that load as violet in dark mode, with OLED for onyx and kuro. So "violet dark" and "violet OLED" cover them. Clinical is a separate style and was not tested.

## Experiment 1: accent skins

**The rule tested.** Keep V10's navy surfaces, text, mint New colour and rating colours. Rotate every accent-carrying token (accent, Due chip, hero gradient, primary button, Show answer button, forecast bars, focus ring, active nav: 30 tokens) by the hue difference between the skin's app accent and violet's app accent. The rotation is in OKLCH and keeps lightness and chroma. Chroma is reduced only when the colour would fall outside sRGB. The rule ran on dark, OLED, light A and light B: 20 palettes and 18 checks each.

**What failed with the raw rule (measured):**

1. **V10's own primary button fails AA.** White "New deck" text on `#8d7bff→#7058ed` is 3.28:1. The text is 14px, so it needs 4.5:1. The failure carries into every skin: ocean 2.95, forest 2.87, ember 3.27, rose 3.39. Dark and OLED are the same.
2. **Forest makes Due and New the same colour.** Forest's accent is 27° of hue from V10 mint. The Due and New chips end up 21° apart, and both look green in `e1-grid-dark.png` and `e1-today-forest-dark.png`. Ocean is 41° from mint, which is borderline: cyan next to mint.
3. **Light A ocean and forest:** the primary button is 4.21 and 4.06, the hero eyebrow 4.47 and 4.36, and the forecast bars 2.86 and 2.75 against the needed 3:1.
4. **Light B, every skin:** the focus ring on the dark hero is 1.52–1.60:1, because a dark accent ring sits on a dark hero. Forecast bars are 2.29–2.66.
5. Text, secondary text, links, Due and New on their chips, rating labels and the Show answer button pass in every palette before any fix.

**Fixes, then measured again. All 20 palettes now pass all 18 checks.**

- An L-solver (`fix()` in `palette.js`) moves only lightness, keeping hue and chroma, by the smallest step that passes with 0.1 of headroom. The primary gradient darkens. Violet goes from `#8d7bff→#7058ed` to `#7560e1→#5a3bcf`, which measures 4.6:1 and still looks like V10 in `e1-grid-dark-fixed.png`. Bars and the eyebrow darken a little in light mode.
- A new token, `heroFocus`, lets the ring on the hero differ from the page ring. In light B it becomes a light ring (violet `#877fff`), which passes at 3:1 or better.
- A hue-collision rule, decided once per skin so it is the same in every mode: if the skin accent is within 45° of mint, New uses V10 violet. That applies to forest (gap 21° → 141°) and ocean (47° → 73°). Violet, ember and rose keep mint New.
- Another option for the primary button: dark text on a light accent, as the app's `--on-accent` does now. That keeps V10's brighter fill but changes the look more.

**Not fixed, but noted.** Some accents sit close to a rating colour. Ember is 18° from Hard. Rose is 29° from Again. Forest is 18° from Good. Violet is 23° from Easy. The ratings carry labels and icons, so this is not a contrast failure. Ember's Due chip is also close in hue to the amber "Exam in 5d" text. Rotated heroes vary in strength: ocean's hero chroma has to drop to 0.068 to stay in sRGB, so it looks dull teal, while forest at 0.131 and rose at 0.145 look loud next to violet's midnight 0.146.

**Recommendation.** Adopt the hue-swap rule with all three fixes: the darker primary for every skin, `heroFocus`, and violet New for forest and ocean. Observed reason: the raw rule failed in only 5 places, all of them fixed by one lightness or hue move, and nothing else had to change. Before building, the owner should look at the ocean and forest hero strength. A chroma cap is a later option if they want it.

## Experiment 2: light mode

- **A, mirrored.** Surfaces are `#f6f7fb` and white. The accent is darkened to `#5b46d9`. The hero becomes a light lavender tint with dark text and a solid violet button. Show answer becomes a soft lavender button.
- **B, lavender dusk.** The page is tinted lavender (`#ece9f6`) with white-lavender panels. It keeps V10's dark violet hero with the white "Review now" button. Show answer keeps the exact Soft Violet A specification from DESIGN.md (`#4f4681→#423a6e`, edge `#7568ae`, text `#f5f3ff`).

| Measured (violet, fixed) | A mirrored | B lavender dusk | V10 dark |
|---|---|---|---|
| Body text on canvas | 16.90 | 15.01 | 17.80 |
| Secondary text on panel | 6.33 | 6.77 | 7.36 |
| All 18 AA checks | pass, no fixes needed for violet | pass after 2 fixes (heroFocus, bars) | pass after primary fix |
| Hero vs page (does the hero stand out) | 1.19:1 | 8.36:1 | 1.90:1 |
| Show answer fill vs page | 1.12:1 | 6.95:1 | 2.29:1 |
| Show answer edge vs page | 1.90:1 (below 3:1) | 4.04:1 | 3.94:1 |

**Observed.** In A the hero barely separates from the page and depends on its border (`e2-today-lightA.png`). The Show answer button reads as a pale chip with a weak outline (`e2-reveal-lightA.png`). In B the illustrated hero is still the one saturated object on Today, which is where DESIGN.md says illustration belongs. The reveal button is the same object in dark and light, so it stays easy to find. Panels and rows look the same in both.

**Recommendation: B.** Observed reason: it is the only light option where the main action on both screens keeps strong contrast against the page (hero 8.36:1, Show answer 6.95:1, against 1.19 and 1.12 in A). It also keeps the specified reveal button unchanged. Cost: B needs the `heroFocus` token and darker bars, and its dark hero is a deliberate dark spot on a light page. The owner should check that in person.

## Experiment 3: phone at 390×844

Measured in Chromium at 390×844 with a 64px bottom tab bar, as the real app has. The fixture is a stress set: a 58-character deck name, a count of 1284, and a long answer that has to scroll. "Fits" means no element runs past the edge, no horizontal scroll, and a list of any text cut off with an ellipsis.

| Layout | Smallest tap target | Text cut off | Deck rows fully above the tab bar | Notes |
|---|---|---|---|---|
| P1 Today, full hero + progress card | 44×44 | long deck name (ellipsis) | 2 of 7 (first row at y=598) | Keeps the illustration and the week strip |
| P2 Today, compact hero with goal bar | 44×44 | long deck name (ellipsis) | 7 of 7 (first row at y=314) | Buttons 128×44. Loses the illustration and the week strip |
| D1 Decks, one line per deck | 44×44 | long deck name (ellipsis) | 7 of 7 | Only a Study button. Counts show as bare numbers |
| D2 Decks, two lines per deck | 44×44 | none, the name wraps | 5 of 7 | Counts read "8 due" and "2 new". Add card and Study sit side by side |

| Review | Rating button size | Visible card height | Last line vs ratings (long answer, scrolled to end) | Ratings move on reveal | Ratings move with long content |
|---|---|---|---|---|---|
| R1 2×2 grid | 181×60 | 575px | 22px clear, visible | 82px (Show answer top 776, ratings top 694) | no (694 for short and long) |
| R2 1×4 row | 87×64 | 639px | 22px clear, visible | 18px (776 → 758) | no (758) |
| R3 1×4 segmented bar | 89×56 | 635px | 30px clear, visible | 14px (776 → 762) | no (762) |

Two things to carry into the build. A count of 1284 fills the 44px chip exactly (`e3-P2.png`), so 5 digits would overflow and the chip should grow with its padding. The prototype also has no scroll cue on a long card (`e3-R2-long.png`), and DESIGN.md asks for visible overflow cues.

All layouts pass the hard rules: every tap target is at least 44px, nothing spills sideways, and the last line is never covered, because the card scrolls inside its own area above the ratings. In R3 the rating names are coloured text, measured at 7.35–10.15:1 in dark and 5.22–5.94:1 in light, so it passes.

**Recommendations:**

- **Today: P2.** Observed reason: it shows all 7 decks above the tab bar, against 2 in P1, while Review now and Learn new stay at 44px. The week strip and illustration are lost. Daily progress can live behind the goal bar, which could open the full card.
- **Decks: D2.** Observed reason: it is the only layout where the 58-character name is not cut off. The counts carry words, not only colour, and Add card sits next to Study, as DESIGN.md asks. It fits 5 of 7 rows against 7. Keep D1's one-line row for the Today list.
- **Review: R2.** Observed reason: it gives the most card space (639px against 575px for R1). The ratings move only 18px when the answer is revealed, against 82px in R1. Its 64px buttons are the tallest of the three. The 1–4 order matches desktop. R3 gives similar space, but its 56px segments are shorter and less clearly separate buttons.

## Screenshot index (`docs/design/v10/proto/`)

| File | Shows |
|---|---|
| `e1-grid-dark.png`, `e1-grid-dark-fixed.png` | 5 skins in dark, raw hue swap and after fixes. Each column lists its failures |
| `e1-grid-oled.png`, `e1-grid-oled-fixed.png` | Same in OLED black |
| `e1-grid-lightA.png`, `e1-grid-lightA-fixed.png` | Same in light A |
| `e1-grid-lightB.png`, `e1-grid-lightB-fixed.png` | Same in light B |
| `e1-today-forest-dark.png`, `-fixed.png` | Forest Today full size: green Due beside green New, then violet New |
| `e1-today-ocean-dark.png`, `-fixed.png` | Ocean Today full size: cyan beside mint, then violet New |
| `e2-today-dark-ref.png` | V10 dark Today with the primary fix, for comparison |
| `e2-today-lightA.png`, `e2-review-lightA.png`, `e2-reveal-lightA.png` | Light A: Today, Review answer, Review question with Show answer |
| `e2-today-lightB.png`, `e2-review-lightB.png`, `e2-reveal-lightB.png` | Light B: same three |
| `e3-P1.png`, `e3-P2.png` | Phone Today layouts |
| `e3-D1.png`, `e3-D2.png` | Phone Decks layouts |
| `e3-R1.png`, `e3-R2.png`, `e3-R3.png` | Phone Review, short answer |
| `e3-R1-long.png`, `e3-R2-long.png`, `e3-R3-long.png` | Phone Review, long answer scrolled to the last line |
| `e3-reveal.png` | Phone question with Show answer (370×56) |

Desktop shots are 1440×900 and phone shots are 390×844. In the desktop shots the "Review now" and "Focus" buttons are drawn with a focus ring on purpose, so the ring can be seen.

## Full contrast data

### Check key

- `body`: Body text on canvas/panel (needs 4.5:1, text)
- `text2`: Secondary text on canvas/panel (needs 4.5:1, text)
- `accentText`: Accent text (link) on panel (needs 4.5:1, text)
- `due`: Due count on its chip (needs 4.5:1, text)
- `new`: New count on its chip (needs 4.5:1, text)
- `primary`: Primary button text (needs 4.5:1, text)
- `heroTitle`: Hero meta text on hero (needs 4.5:1, text)
- `eyebrow`: Hero eyebrow (12px) on hero (needs 4.5:1, text)
- `bright`: Hero CTA text (Review now) (needs 4.5:1, text)
- `heroSec`: Hero secondary (Learn new) (needs 4.5:1, text)
- `flip`: Show answer text (needs 4.5:1, text)
- `gradeLabel`: Rating label on rating button (needs 4.5:1, text)
- `gradeSmall`: Rating interval on rating button (needs 4.5:1, text)
- `gradeTone`: Rating icon (Again/Hard/Easy) vs button (needs 3:1, UI)
- `navActive`: Active nav label (needs 4.5:1, text)
- `focusBg`: Focus ring vs canvas/panel (needs 3:1, UI)
- `focusHero`: Focus ring vs hero (needs 3:1, UI)
- `bars`: Forecast bar vs panel (needs 3:1, UI)

### Contrast ratios (worst stop), raw → fixed

A cell with one number did not change. A cell with an arrow shows the raw hue-swap value, then the value after the fix.

| Palette | body | text2 | accentText | due | new | primary | heroTitle | eyebrow | bright | heroSec | flip | gradeLabel | gradeSmall | gradeTone | navActive | focusBg | focusHero | bars | Due/New hue gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| dark violet | 14.73 | 6.87 | 7.37 | 7.88 | 8.30 | 3.28 **FAIL** → 4.65 | 6.15 | 5.39 | 10.90 | 7.21 | 7.58 | 14.33 | 7.69 | 7.35 | 8.40 | 7.37 | 4.69 | 3.13 | 120° → 120° |
| dark ocean | 14.73 | 6.87 | 7.88 | 8.12 | 8.30 → 7.88 | 2.95 **FAIL** → 4.71 | 5.71 | 5.07 | 10.22 | 6.62 | 7.23 | 14.33 | 7.69 | 7.35 | 8.80 | 7.88 | 4.64 | 3.52 | 47° → 73° |
| dark forest | 14.73 | 6.87 | 8.00 | 8.26 | 8.30 → 7.88 | 2.87 **FAIL** → 4.67 | 5.62 | 5.00 | 10.04 | 6.49 | 7.08 | 14.33 | 7.69 | 7.35 | 8.85 | 8.00 | 4.55 | 3.67 | 21° → 141° |
| dark ember | 14.73 | 6.87 | 7.37 | 8.13 | 8.30 | 3.27 **FAIL** → 4.68 | 6.00 | 5.27 | 10.87 | 7.11 | 7.63 | 14.33 | 7.69 | 7.35 | 8.62 | 7.37 | 4.64 | 3.21 | 116° → 116° |
| dark rose | 14.73 | 6.87 | 7.20 | 8.04 | 8.30 | 3.39 **FAIL** → 4.70 | 6.25 | 5.46 | 11.12 | 7.57 | 7.69 | 14.33 | 7.69 | 7.35 | 8.46 | 7.20 | 4.70 | 3.02 | 175° → 175° |
| oled violet | 17.67 | 8.24 | 8.84 | 9.67 | 10.32 | 3.28 **FAIL** → 4.65 | 10.69 | 9.38 | 10.90 | 12.31 | 7.58 | 17.00 | 9.13 | 8.72 | 10.64 | 8.84 | 6.78 | 3.75 | 120° → 120° |
| oled ocean | 17.67 | 8.24 | 9.45 | 9.98 | 10.32 → 9.67 | 2.95 **FAIL** → 4.71 | 10.59 | 9.40 | 10.22 | 11.99 | 7.23 | 17.00 | 9.13 | 8.72 | 11.19 | 9.45 | 7.01 | 4.22 | 47° → 73° |
| oled forest | 17.67 | 8.24 | 9.60 | 10.12 | 10.32 → 9.67 | 2.87 **FAIL** → 4.67 | 10.45 | 9.31 | 10.04 | 11.77 | 7.08 | 17.00 | 9.13 | 8.72 | 11.20 | 9.60 | 7.00 | 4.40 | 21° → 141° |
| oled ember | 17.67 | 8.24 | 8.84 | 9.82 | 10.32 | 3.27 **FAIL** → 4.68 | 10.73 | 9.42 | 10.87 | 12.55 | 7.63 | 17.00 | 9.13 | 8.72 | 10.70 | 8.84 | 6.82 | 3.85 | 116° → 116° |
| oled rose | 17.67 | 8.24 | 8.64 | 9.74 | 10.32 | 3.39 **FAIL** → 4.70 | 10.75 | 9.39 | 11.12 | 12.61 | 7.69 | 17.00 | 9.13 | 8.72 | 10.55 | 8.64 | 6.73 | 3.62 | 175° → 175° |
| lightA violet | 16.90 | 6.17 | 6.06 | 6.60 | 5.24 | 4.74 | 6.15 | 4.93 | 6.32 | 8.48 | 9.39 | 18.10 | 6.60 | 5.79 | 7.07 | 5.90 | 4.96 | 3.15 | 113° → 113° |
| lightA ocean | 16.90 | 6.17 | 5.34 | 5.82 | 5.24 → 6.60 | 4.21 **FAIL** → 4.67 | 6.05 | 4.47 **FAIL** → 4.66 | 5.57 | 7.66 | 8.87 | 18.10 | 6.60 | 5.79 | 6.23 | 5.20 | 4.46 | 2.86 **FAIL** → 3.10 | 41° → 72° |
| lightA forest | 16.90 | 6.17 | 5.20 | 5.72 | 5.24 → 6.60 | 4.06 **FAIL** → 4.70 | 5.99 | 4.36 **FAIL** → 4.67 | 5.43 | 7.50 | 8.84 | 18.10 | 6.60 | 5.79 | 6.09 | 5.07 | 4.37 | 2.75 **FAIL** → 3.10 | 28° → 141° |
| lightA ember | 16.90 | 6.17 | 5.87 | 6.32 | 5.24 | 4.65 | 6.18 | 4.80 | 6.12 | 8.20 | 9.24 | 18.10 | 6.60 | 5.79 | 6.78 | 5.72 | 4.81 | 3.14 | 122° → 122° |
| lightA rose | 16.90 | 6.17 | 6.26 | 6.65 | 5.24 | 4.93 | 6.21 | 5.03 | 6.53 | 8.62 | 9.52 | 18.10 | 6.60 | 5.79 | 7.12 | 6.10 | 5.08 | 3.27 | 169° → 169° |
| lightB violet | 15.01 | 6.31 | 5.91 | 6.50 | 4.91 | 4.74 | 6.15 | 5.39 | 10.90 | 7.21 | 7.58 | 17.57 | 7.38 | 5.66 | 6.83 | 5.51 | 1.52 **FAIL** → 3.10 | 2.57 **FAIL** → 3.13 | 113° → 113° |
| lightB ocean | 15.01 | 6.31 | 5.21 | 5.71 | 4.91 → 6.50 | 4.21 **FAIL** → 4.67 | 5.71 | 5.07 | 10.22 | 6.62 | 7.23 | 17.57 | 7.38 | 5.66 | 6.03 | 4.85 | 1.60 **FAIL** → 3.13 | 2.35 **FAIL** → 3.11 | 40° → 73° |
| lightB forest | 15.01 | 6.31 | 5.03 | 5.63 | 4.91 → 6.50 | 4.06 **FAIL** → 4.70 | 5.62 | 5.00 | 10.04 | 6.49 | 7.08 | 17.57 | 7.38 | 5.66 | 5.92 | 4.68 | 1.60 **FAIL** → 3.11 | 2.29 **FAIL** → 3.13 | 28° → 141° |
| lightB ember | 15.01 | 6.31 | 5.71 | 6.17 | 4.91 | 4.65 | 6.00 | 5.27 | 10.87 | 7.11 | 7.63 | 17.57 | 7.38 | 5.66 | 6.53 | 5.32 | 1.56 **FAIL** → 3.16 | 2.58 **FAIL** → 3.13 | 123° → 123° |
| lightB rose | 15.01 | 6.31 | 6.08 | 6.47 | 4.91 | 4.93 | 6.25 | 5.46 | 11.12 | 7.57 | 7.69 | 17.57 | 7.38 | 5.66 | 6.87 | 5.66 | 1.52 **FAIL** → 3.14 | 2.66 **FAIL** → 3.12 | 168° → 168° |

### Every token the fixes changed

| Palette | Token | Before | After | Why |
|---|---|---|---|---|
| dark violet | primaryA | `#8d7bff` | `#7560e1` | primary |
| dark violet | primaryB | `#7058ed` | `#5a3bcf` | primary |
| dark ocean | newText | `#85e4ca` | `#d1c5ff` | dueVsNew |
| dark ocean | newChip | `#43d6af@0.11` | `#9272ff@0.161` | dueVsNew |
| dark ocean | new | `#57dbb7` | `#b4a6ff` | dueVsNew |
| dark ocean | primaryA | `#00a5be` | `#007f93` | primary |
| dark ocean | primaryB | `#008699` | `#006270` | primary |
| dark forest | newText | `#85e4ca` | `#d1c5ff` | dueVsNew |
| dark forest | newChip | `#43d6af@0.11` | `#9272ff@0.161` | dueVsNew |
| dark forest | new | `#57dbb7` | `#b4a6ff` | dueVsNew |
| dark forest | primaryA | `#2aaf40` | `#008725` | primary |
| dark forest | primaryB | `#009119` | `#00680f` | primary |
| dark ember | primaryA | `#e26d00` | `#ba5800` | primary |
| dark ember | primaryB | `#bb5500` | `#944200` | primary |
| dark rose | primaryA | `#dc5bb3` | `#c0419a` | primary |
| dark rose | primaryB | `#c22d9d` | `#a60084` | primary |
| oled violet | primaryA | `#8d7bff` | `#7560e1` | primary |
| oled violet | primaryB | `#7058ed` | `#5a3bcf` | primary |
| oled ocean | newText | `#85e4ca` | `#d1c5ff` | dueVsNew |
| oled ocean | newChip | `#43d6af@0.11` | `#9272ff@0.161` | dueVsNew |
| oled ocean | new | `#57dbb7` | `#b4a6ff` | dueVsNew |
| oled ocean | primaryA | `#00a5be` | `#007f93` | primary |
| oled ocean | primaryB | `#008699` | `#006270` | primary |
| oled forest | newText | `#85e4ca` | `#d1c5ff` | dueVsNew |
| oled forest | newChip | `#43d6af@0.11` | `#9272ff@0.161` | dueVsNew |
| oled forest | new | `#57dbb7` | `#b4a6ff` | dueVsNew |
| oled forest | primaryA | `#2aaf40` | `#008725` | primary |
| oled forest | primaryB | `#009119` | `#00680f` | primary |
| oled ember | primaryA | `#e26d00` | `#ba5800` | primary |
| oled ember | primaryB | `#bb5500` | `#944200` | primary |
| oled rose | primaryA | `#dc5bb3` | `#c0419a` | primary |
| oled rose | primaryB | `#c22d9d` | `#a60084` | primary |
| lightA ocean | newText | `#0a6f53` | `#4a36c4` | dueVsNew |
| lightA ocean | newChip | `#1fb88a@0.13` | `#6d5bf0@0.12` | dueVsNew |
| lightA ocean | new | `#0b7d5e` | `#5b46d9` | dueVsNew |
| lightA ocean | primaryA | `#00889a` | `#008091` | primary |
| lightA ocean | primaryB | `#007381` | `#006b78` | primary |
| lightA ocean | eyebrow | `#006c78` | `#006975` | eyebrow |
| lightA ocean | barA | `#00a4bd` | `#009db5` | bars |
| lightA ocean | barB | `#008394` | `#007d8d` | bars |
| lightA forest | newText | `#0a6f53` | `#4a36c4` | dueVsNew |
| lightA forest | newChip | `#1fb88a@0.13` | `#6d5bf0@0.12` | dueVsNew |
| lightA forest | new | `#0b7d5e` | `#5b46d9` | dueVsNew |
| lightA forest | primaryA | `#009301` | `#008701` | primary |
| lightA forest | primaryB | `#167b00` | `#136f00` | primary |
| lightA forest | eyebrow | `#1d7300` | `#1b6e00` | eyebrow |
| lightA forest | barA | `#2caf3e` | `#1ca534` | bars |
| lightA forest | barB | `#088d00` | `#078300` | bars |
| lightB violet | heroFocus | `#5a43d4` | `#877fff` | focusHero |
| lightB violet | barA | `#9a88ff` | `#8b78ee` | bars |
| lightB violet | barB | `#6a52e6` | `#5d41d5` | bars |
| lightB ocean | newText | `#0a6f53` | `#4630c2` | dueVsNew |
| lightB ocean | newChip | `#1fb88a@0.14` | `#7b62f5@0.14` | dueVsNew |
| lightB ocean | new | `#0b7d5e` | `#5a43d4` | dueVsNew |
| lightB ocean | primaryA | `#00889a` | `#008091` | primary |
| lightB ocean | primaryB | `#007381` | `#006b78` | primary |
| lightB ocean | heroFocus | `#00707e` | `#4aa2b1` | focusHero |
| lightB ocean | barA | `#00afcd` | `#0097b2` | bars |
| lightB ocean | barB | `#008092` | `#006a79` | bars |
| lightB forest | newText | `#0a6f53` | `#4630c2` | dueVsNew |
| lightB forest | newChip | `#1fb88a@0.14` | `#7b62f5@0.14` | dueVsNew |
| lightB forest | new | `#0b7d5e` | `#5a43d4` | dueVsNew |
| lightB forest | primaryA | `#009301` | `#008701` | primary |
| lightB forest | primaryB | `#167b00` | `#136f00` | primary |
| lightB forest | heroFocus | `#0b7900` | `#4dac45` | focusHero |
| lightB forest | barA | `#42b85a` | `#1f9e41` | bars |
| lightB forest | barB | `#008a12` | `#006f0c` | bars |
| lightB ember | heroFocus | `#9f4400` | `#d87844` | focusHero |
| lightB ember | barA | `#ec7918` | `#d86b00` | bars |
| lightB ember | barB | `#b35100` | `#9d4600` | bars |
| lightB rose | heroFocus | `#a80f8a` | `#e556c1` | focusHero |
| lightB rose | barA | `#e36cb7` | `#d55faa` | bars |
| lightB rose | barB | `#bb2697` | `#ad118b` | bars |
