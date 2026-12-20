# V10 design tokens: final computed values

Goal: V10 replaces the Clinical style with no features lost. This file gives the final values the V10 prototype renders,
so the real app's style system can copy them without the prototype's overridden rules.

How the values were read (measured): the prototype served from `design-reference/prototype` on 127.0.0.1:4173 and opened
in Playwright Chromium (build 1259) at 1440×900, one fresh browser context per screen. The browser loads style.css,
study.css, buttons.css, katex.min.css and nine.css in that order. Every visible element's `getComputedStyle` was dumped
for all 12 screens: Today (default), #decks, #deck, #editor, #import, #review, #answer, #long, #finish, #play, #stats and
#settings. That is 2,144 elements, against 5 screens in computed-styles.json. Hover, keyboard focus, reduced motion,
Animations off, OLED black and Large card text were probed separately. Breakpoints come from reading the CSS. The scripts
are in `tools/` (see the end). Values are given as hex where opaque, rgba where not.

The prototype has almost no token system. Only `--mut`, `--line`, `--lav` and `--green` are set (on `body`, not `:root`),
plus `--hair`, `--tone` and `--accent` in a few places. Everything else is hard-coded, so the tables below are the token
set to create.

## 1. Font

| Fact | Value |
|---|---|
| File | `prototype/font.woff2`, 62,724 bytes (61.3 KiB), WOFF2 |
| Face | DM Sans 9pt Regular, version 4.004 (GOOG, gftools 0.9.30), from DMSans[opsz,wght] |
| Variable axes | `opsz` 9–40 (default 9), `wght` 100–1000 (default 400). STAT also lists `ital`, but only the upright face is shipped. |
| Named instances | Thin, ExtraLight, Light, Regular, Medium, SemiBold, Bold, ExtraBold, Black |
| Coverage | 222 code points: Basic Latin, Latin-1, Œ œ ı Ă, quotes, – — • … ‹ › € ™ − ∕ ↑ ↓. There is no → (U+2192), ↔ (U+2194), Greek, subscripts or CJK. |
| OpenType features | calt, ccmp, dnom, frac, liga, locl, numr. There is **no `tnum`**. |
| Digits | Proportional: "0" advances 656 units, "1" advances 342 (1000 per em). |
| @font-face | `@font-face{font-family:DM;src:url(font.woff2)}`. It has no `font-weight` range, `font-style` or `font-display`. |
| Family in use | `font: 15px DM, Arial`. 22 elements compute to plain `DM` (the `em` exam captions). |
| Weight rendering | Measured in Chromium: weight 700 is the same width with and without `font-synthesis:none`, and the same as `font-variation-settings:'wght' 700` (648.1px against 604.6px at 400). So Chromium drives the `wght` axis and never fakes bold. Optical size is applied automatically: 12px text measures 201.03px with `font-optical-sizing:auto` and 202.02px with `none`. |

Consequences:
- `font-variant-numeric: tabular-nums` on `body` has no effect, because the subset has no `tnum`. Counts and timers
  change width as their digits change. The real app keeps numbers steady with its `.mono` class, so V10 needs a font
  build with `tnum`, or a separate numeric face.
- The prototype prints → in the memory hook and ↔ in Frequently confused. Both fall back to Arial.
- Declare `font-weight: 100 1000` and `font-display: swap` in production. Without the range, other browsers may
  synthesize bold.
- Italic (`.italic` in rich text) is synthesized, because no italic face is shipped.
- The real app currently ships Geist (`fonts/geist-latin.woff2`, index.html:84), so V10 swaps the app font.

## 2. Colour

### Surfaces

| Token | Value | Used on |
|---|---|---|
| canvas | `#0c101a` under `radial-gradient(ellipse at 32% 0, #18203766, transparent 60%)` | body, every non-study screen |
| canvas-study | `radial-gradient(at 50% 14%, #202540 0%, #121726 46%, #0c101b 86%)` | review, answer, long, finish |
| nav | `#131926`, bottom border 1px `#ffffff0e`, shadow `0 4px 16px #02071325` | top bar |
| panel | `linear-gradient(118deg, #1b2333, #161d2c 85%)` | 38 panels, the dialog |
| panel-edge | 1px `#303a50` | panels, dialog |
| hero | `radial-gradient(at 84% 95%, #503da1, transparent 54%), linear-gradient(117deg, #302960, #3e3490 60%, #292959)`, border 1px `#7566c3` | Today study queue |
| reader | `#1b2436` under `radial-gradient(at 50% 0, rgba(48,56,84,.5), transparent 80%)`. Border `#53607f` on top, `#45506a` on the sides. | the study card |
| reader-tools | `rgba(12,17,33,.192)` | the card's top toolbar |
| answer-pane | `linear-gradient(135deg, rgba(78,191,171,.035), rgba(13,25,40,.2))` | revealed answer |
| live-preview | `linear-gradient(145deg, #26324a, #151e30)`, border 1px `#39465e` | editor preview |
| insight | `linear-gradient(100deg, #272740, #191f30)`, border 1px `#454064` | Stats weak-deck banner |
| table-head | `rgba(16,23,36,.44)` | deck table header row |
| group-head | `rgba(18,25,39,.59)` | Decks folder summary |
| child-row | `rgba(16,22,36,.4)` | subdeck rows |
| row-hover | `rgba(255,255,255,.02)` | table rows |
| field | `#101624` (text inputs, textareas), `#141b29` (selects) | forms |
| switcher | `#111724`, border 1px `#293346`, radius 11, padding 4 | Stats 7 / 30 / 90 days |
| backdrop | `rgba(5,8,20,.682)` with `backdrop-filter: blur(5px)` | `dialog::backdrop` |
| oled (theme "OLED black") | body `#000` with no gradient. Panel, nav and reader become `#0e1119` with no gradient. Hero becomes `#292350`. | `.black` |

### Lines

| Token | Value | Used on |
|---|---|---|
| line (`--line`) | `#293346` | row dividers, option rows, week strip (67 uses) |
| hair (`--hair`) | `#303a4e` | deck card list, finish, play |
| panel-edge | `#303a50` | panels |
| field-edge | `#354259` | inputs, selects |
| outline-btn-edge | `#364156` | outline buttons |
| grade-edge | `#3a435a` | rating buttons |
| study-btn-edge | `rgba(255,255,255,.09)` | Exit, Undo |

### Text

| Token | Value | Used on |
|---|---|---|
| text | `#f6f7ff` | headings, names, body (163 elements) |
| text-2 (`--mut`) | `#a0acc2` | header subtitles, captions (124) |
| text-meta | `#9eabc2` | deck meta "126 cards" |
| text-num | `#c0cbe0` | mastery % |
| nav-idle | `#a5b1c7`, `#fff` on hover over `rgba(255,255,255,.05)` | nav items |
| nav-active | `#c5baff` on `rgba(138,119,255,.125)`, inset ring `0 0 0 1px rgba(166,154,255,.133)` | current tab |
| accent / link (`--lav`) | `#b4a6ff` | links, icon accents |
| field-text | `#c1cbe0` | field labels, textarea text |
| btn-outline-text | `#e3e8f4` | outline buttons |
| muted-dash | `#78849b` (`#647189` in subdeck rows) | zero counts "–" |
| exam | `#eec080` | "Exam in 5d" |
| streak | `#ffd197` text, flame `#ffa657` | nav streak |
| error | `#ff939e` | "Duplicate · skipped" |

### Counts, status and data

| Token | Value |
|---|---|
| due chip | text `#d1c5ff` on `rgba(146,114,255,.16)`, border 1px `rgba(209,197,255,.15)` |
| new chip | text `#85e4ca` on `rgba(67,214,175,.11)`, border 1px `rgba(133,228,202,.15)` |
| New header / `--green` | `#57dbb7` |
| ring | track `#313b52`, fill `#5ee2bb`, stroke 10 on a 100 viewBox, shown at 96px |
| week done / today | done `#21443f` with a `#62ecc4` check; today `#8875ff` with `0 0 0 3px rgba(170,150,255,.2)` |
| forecast bar | `linear-gradient(#a397ff, #7057e4)`, radius 5 5 0 0, inset `0 1px 0 rgba(255,255,255,.28)`. Grid: repeating `#344056` 1px every 25%. |
| progress track | `#303c52` |
| switch | off `#414d64`, on `#8267fb`, 42×24, radius 20 |
| ratings in Review (`--tone`) | Again `#ff9099`, Hard `#ffc475`, Good `#69e4b8`, Easy `#9fbaff`. The icon tile is the tone at 12%. |
| ratings in Stats | Again `#ff8d9d`, Hard `#f7c47e`, **Good `#a28cff`, Easy `#53daba`** |
| stages | New `#61dabc`, Learning `#f8bb88`, Young `#ad97ff`, Mature `#87baff` |
| heat scale | `#2a3448`, `#403979`, `#6355b5`, `#8870ea`, `#b39aff` |
| Play modes (`--accent`) | Classic `#af98ff`, Survival `#ff8797`, Lightning `#ffc46d` |
| sample deck colours | `#9adbb5`, `#f3a1a9`, `#b9a5fa`, `#efc389`, `#93bfec`. The icon tile is a 145° gradient tinted by the deck colour, with a 19% inset ring. |
| study text | Question tag `#bcafff`, Answer tag `#7fd8c4`, short answer `#93efd5`, explain `#b1c1d7`, long prompt `#f1f3fb`, long answer `#c7d3e6`, step heads `#a4e8db`, hook `#c8c1f8` |

## 3. Buttons and controls (height × padding, radius, type)

| Control | Computed |
|---|---|
| primary | 40 tall, padding 10/14, radius 9, 14px/670 white. `linear-gradient(#8d7bff, #7058ed)`, border 1px `rgba(155,139,255,.533)`, shadow `0 3px 7px rgba(6,5,32,.26), inset 0 1px 0 rgba(255,255,255,.15), 0 2px 0 #4934aa`. Hover: a white overlay `linear-gradient(rgba(255,255,255,.12), rgba(255,255,255,.047))` and `filter: brightness(1.14)`. |
| outline | 40 tall, padding 10/14, radius 9, 14px/670 `#e3e8f4`. `linear-gradient(#222b3d, #1b2332)`, border `#364156`, shadow `0 2px 3px rgba(0,0,0,.133), inset 0 1px 0 rgba(255,255,255,.03)`. Hover: background-color `#3e3677` with the white overlay, text `#fff`. |
| hero bright (Review now) | 44 tall, padding 0/18, 15px/670 `#372f78` on `#faf9ff`, border `#fff`, shadow `0 3px 0 #b9b0f7, 0 6px 12px rgba(14,9,66,.267)` |
| hero secondary (Learn N new) | 44 tall, 15px/610, `rgba(255,255,255,.055)`, border `rgba(255,255,255,.28)` |
| nav item | 38 tall (41 for the streak), padding 10/14, radius 9, 14px/610, icon gap 10 |
| link | 13px/610 `#b4a6ff`, padding 5, radius 9, 28 tall |
| count chip | 48×33, padding 5/10, radius 9, 16px/730 |
| quick play (Today) | 34×34 round, `#293249`, inset `0 0 0 1px rgba(255,255,255,.07)` |
| row icon buttons (Decks) | 36×36, radius 9. The play button is round on `#363258` with a `#c5b6ff` icon. |
| reveal (Show answer) | **440×58**, radius 13, padding 10/14, 16px/585, letter-spacing -.12px, `#f5f3ff`. `linear-gradient(#4f4681, #423a6e)`, border `#7568ae`, shadow `inset 0 1px 0 rgba(255,255,255,.07), 0 3px 0 #272343, 0 6px 14px rgba(5,7,24,.2)`. Its kbd is 50×22. |
| rating button | **260×84** in 4 columns with gap 14, radius 13, padding 0/23.3. `#1a2233` under `linear-gradient(rgba(255,255,255,.02), transparent)`, border `#3a435a`, shadow `inset 0 1px 0 rgba(255,255,255,.035), 0 3px 0 #090d1a, 0 9px 20px rgba(8,10,20,.14)`. Label 18px/640 at -.35px, interval 14px/455 `#a8b5cd`, icon tile 42×42 radius 12, kbd ~22×22. All four have the same resting style (verified). |
| Exit / Undo | 46 tall, padding 12/16, radius 9, 15px/535, `rgba(255,255,255,.02)`, shadow `0 2px 4px rgba(7,10,20,.1)`. Undo is disabled at opacity .46. |
| card tool buttons | 42 tall, padding 10/12, 14px/530 `#a8b3ca` |
| expand | 32×34, radius 9 |
| More below | 131×38 pill (radius 30), 13px/610, border `#686699`, shadow `0 3px 14px rgba(8,14,32,.667)` |
| finish buttons | 46 tall, padding 13/22 |
| settings data buttons | 44 tall, padding 0/18 |
| deck tabs / Stats period | 31 tall, padding 7/14, 13px/610 / 37 tall, 13px/610 |
| kbd | radius 4, padding 2/7, 12px, border `rgba(255,255,255,.15)`, shadow `0 2px 0 rgba(0,0,0,.133)` |
| text input / textarea | radius 8, padding 12, 14px/400, border `#354259`. Editor field 44 tall; import 44–48 tall. |
| select | 38 tall, padding 8/11, radius 8 (Settings, sort). 46 tall in Play and Import. 48 tall for the editor's card type. |
| number input (Settings) | 75×46, padding 12, radius 8, 15px/590 |
| switch | 42×24, radius 20, padding 3 |
| dialog | 940 wide (editor, import), max-width `calc(100% - 36px)`, padding 30, radius 17, panel surface and border, title 19px/700 |

## 4. Type scale (size / weight / letter-spacing / line-height)

| Role | Value |
|---|---|
| body | 15px / 400, line-height normal |
| logo | 22 / 800 / -1px |
| page title h1 | 31 / 700 / -1.25px (20px at ≤780px) |
| hero title | 39 / 700 / -1.7px / 44.85px |
| panel heading h2 | 19 / 700 / -.45px |
| Play mode title | 22 / 700 / -.45px |
| finish title | 31 / 700 / -.45px |
| metric value / totals | 26 / 700 / -.8px; 25 / 700 |
| ring % / "16 of 40" | 23 / 750 / -1px; 25 / 700 / -.8px with "of" at 14 / 700 |
| deck name | 15 / 610 |
| nav, plain buttons | 14 / 610 |
| primary and outline buttons | 14 / 670 |
| link | 13 / 610 |
| count chip | 16 / 730 |
| header subtitle | 14 / 400 |
| settings label / hint | 15 / 590; 13 / 420 |
| supporting text | 13 / 400–460 |
| deck meta / mastery % / table head | 12 / 450; 12 / 550; 12 / 540 |
| small labels | 12 / 400 (forecast numbers), 11 / 400 (weekday labels) |
| eyebrow "STUDY QUEUE" | 12 / 750 / 1.65px, uppercase |
| pane tag "QUESTION" / "ANSWER" | 12 / 720 / 2.1px, uppercase |
| review question (short, front) | 38 / 600 / -1.33px (-.035em) / 50.16px (1.32) |
| review question (short, revealed) | 32.4 / 600 / -.035em / 1.32 |
| short answer | 36.72 / 670 / -1.1px / 51.4px (1.4) |
| explain line | 17 / 400 / -.17px / 25.5px |
| long prompt / long answer / step heads | 23.04 / 520 / -.3456px / 35.7px; 17 / 425 / 27.2px (1.6); 17 / 650 |
| memory hook | 16 / 400 / 24px |
| Large card text | prompt 42px (line-height 55.44), response 42px; long prompt 26–27px, long response 21–22px |

28 distinct weights are in use: 400, 420, 425, 450, 455, 460, 500, 520, 530, 535, 540, 550, 560, 585, 590, 600, 610, 620,
630, 640, 650, 670, 700, 720, 730, 750, 800 and 900. They come from earlier iterations. A production scale can collapse
them to about 6 (400, 450, 530, 610, 670, 700) with no visible loss. That last point is a guess, not measured.

## 5. Radii

| Value | Used on |
|---|---|
| 2 | calendar squares |
| 3 | legend dots |
| 4 | kbd, progress segments |
| 5 5 0 0 | chart bars |
| 7 | mastery tracks |
| 8 | inputs, selects, textareas |
| 9 | every button, nav item and chip (260 elements) |
| 10 | memory-hook box |
| 11 | deck and metric icon tiles, Stats switcher |
| 12 | rating icon tile |
| 13 | reveal and rating buttons |
| 14 | live preview |
| 17 | panels, dialog |
| 20 | study card (reader), switch |
| 30 | More below pill |
| 50% | ring, week chips, round play buttons, donut |

## 6. Shadows

| Token | Value |
|---|---|
| panel | `0 8px 20px rgba(0,0,0,.133), 0 2px 3px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.03)` |
| hero | `0 8px 24px rgba(5,5,30,.35), inset 0 1px 0 rgba(255,255,255,.137)` |
| nav | `0 4px 16px rgba(2,7,19,.145)` |
| reader (stacked-card edge) | `inset 0 1px 0 rgba(255,255,255,.055), 0 6px 0 -2px #29314a, 0 7px 0 -2px #43506b, 0 25px 45px -9px rgba(5,8,21,.49)` |
| finish card (stacked) | `0 10px 0 -4px #252d41, 0 19px 0 -9px #1a2132, 0 32px 50px rgba(0,0,0,.267)` |
| Play card chosen | `inset 0 0 0 1px #af98ff, 0 6px 16px rgba(0,0,0,.2)`. Unchosen: `inset 0 1px 0 rgba(255,255,255,.04), 0 6px 14px rgba(0,0,0,.133)`. |
| icon tile | `inset 0 0 0 1px <tone at 19%>, 0 3px 5px rgba(0,0,0,.133)` |
| buttons | see section 3 |

## 7. Layout and spacing (measured at 1440×900)

| Area | Value |
|---|---|
| shell | `article` and nav `aside` are `width: 92%; max-width: 1176px`, centred (132px margins at 1440) |
| nav | 72px tall plus a 1px bottom border (73 in total), item gap 6 |
| page header | gap 12. h1 at the top of a 102px band. The subtitle sits after a divider (padding-left 19, margin-left 8). |
| Today and deck grids | 2 columns, 765.4 / 388.6 (about 2:1), gap **22**, bottom padding 32 |
| Stats | tiles 4 × 279, gap 20. Analytics 757 / 399, gap 20. |
| Settings | 2 × 578, gap 20. Option rows: padding 20/0, gap 14, 1px `#293346` divider. |
| Play | 3 mode cards 378.7 wide × 291 tall, gap 20. Field row 280 / 215 / 215 / 215 / 140, gap 14. |
| panel padding | 23/25 (progress, forecast), 24/26 (box), 31/34 (hero), 19/24 (metric, insight), 30 (dialog). Deck side panels stack with an 18px gap. |
| deck table (Today) | title 20/24/15. Head 37 tall, padding 10/24. Rows 68 tall, padding 13/24. Columns 346 / 71.5 / 71.5 / 150 / 36, gap 10. |
| deck library (Decks) | group summary 50 tall, padding 15/23. Rows 68 tall, padding 13/23. Columns 539 / 101.5 / 101.5 / 214 / 132. |
| review | `article` max-width **1080**, vertical padding 29.7 (about 3.3vh), gap 27. Card 1080×657, radius 20. Tools bar 63 tall, padding 10/24. Pane padding `clamp(20px,4vh,60px) 5%`. Controls: 4 × 259.5, gap **14**. |

## 8. Motion

| Rule | Value |
|---|---|
| global | `transition: .15s` (all properties, 150ms ease) on 298 elements: every button, nav item and row |
| study controls | `background-color .12s, box-shadow .12s, transform .1s, border-color .12s` on Show answer and the ratings |
| reveal | `@keyframes revealAnswer { from { opacity:.45; transform:translateY(4px) } }`, 120ms ease-out, on `.front .copy` and `.solution .copy` |
| hero art | `transition: transform .16s` |
| ratings after reveal | `.waiting` (no hover look) until the pointer moves over the controls |

Reduced motion, measured with `prefers-reduced-motion: reduce`: the reveal animation is off (`animation-name: none`).
The 150ms transitions stay on, and the rating buttons keep their 120ms transitions. The in-app Animations switch adds
`.still`, which sets `transition:none!important; animation:none!important` on every element.

Focus, measured after Tab:
- buttons and summaries: `outline: 2px solid #b4a6ff`, offset 0 (nine.css)
- in study (`.studying`): `outline: 3px solid #c8c1ff`, offset 2px (study.css)
- text inputs, selects and textareas: no custom style; Chromium's default ring shows (`1px auto`, measured `#99c8ff`)
- Because `transition` covers all properties, the focus outline animates in over 150ms. A read right after Tab showed
  `3px solid currentColor` part way through.

## 9. Breakpoints (from the CSS)

| Query | File | What changes |
|---|---|---|
| `max-height:850px and min-width:901px` | style.css | tighter Today: header, hero, ring, rows, chart |
| `max-width:1120px` | style.css | logo, nav, hero art, rows, grid |
| `max-width:970px` | style.css | Today grid, ring and forecast footer; `kbd,.keys`; Stats `.analytics` and Settings `.columns` become 1 column; tiles; donut |
| `max-width:970px` | nine.css | Play fields wrap; the library drops its Mastery column |
| `max-height:750px and min-width:970px` | style.css | shorter rows and chart |
| `max-width:950px` | study.css | rating icon and kbd hidden |
| `max-width:900px` | study.css | `.controls kbd`, `.tools span`, long-card pane and prompt size |
| `max-width:850px` | buttons.css | only `.trial`, `[data-variant=C]` and `#side` rules, which match no element (left from earlier iterations) |
| `max-width:780px` | style.css (3 blocks), nine.css (2 blocks) | phone layout: nav on two rows, header subtitle and Mastery column hidden, h1 20px, Stats tiles 2 columns, the deck page and Play become 1 column, the editor stacks, the deck row hides all actions but one |
| `max-width:699px` | study.css (2 blocks) | phone study: Exit and Undo smaller, counts compact, tools icon-only, rating icons, kbd and intervals tightened, panes stack in one scrolling area |
| `max-width:610px` | buttons.css | rating icon and text sizing, the study `article`, and the Show answer button (330×58 at 390 wide) |
| `prefers-reduced-motion:no-preference` | study.css | the only reduced-motion hook (the reveal animation) |

The JS adds a hidden breakpoint at 700px: below 700 the long-card scroll target and the expand buttons change
(study.js `innerWidth<700`, session.js `innerWidth>=700`). There is no `min-width` desktop-first query: the CSS is
desktop-first with `max-width` overrides.

What the prototype already defines at 390×844 (captured in `proto-390/`; `*.png` is the viewport, `*-full.png` the full
page; deviceScaleFactor 2):
- The nav stacks to 101px: logo and streak on one row, then 5 tab pills with icons.
- Today is one column: hero, then My decks (no Mastery column). Daily progress and Review forecast are still shown,
  further down the page.
- The header subtitle is hidden.
- Review: the card takes 646px. Tools are icon-only (Scratchpad, Edit, Save) and the Hint label is hidden. Ratings are
  4 × 87 × 81, text only, with no icon or kbd. Show answer is 330×58.
- Stats tiles are 2 columns and the heat map shrinks to 42px.
- Settings is one column.
- Nothing scrolls sideways at 390 (scrollWidth 390 on every captured screen).

## 10. Where DESIGN.md and the computed values disagree

| DESIGN.md says | Computed | Note |
|---|---|---|
| Feedback "about 120ms" | 150ms on 298 elements (`transition:.15s`). 120ms only on the study controls and the reveal. | The global value is 25% slower. |
| "Respect reduced motion" | Only the reveal animation is gated. All 150ms transitions, including the focus ring, still run under `reduce`. | |
| Supporting copy 13–14px | Much supporting text is 12px (deck meta, mastery %, table heads, forecast numbers), and weekday labels are 11px. | |
| Focused review "controls 68–84px high" | Ratings are 84 (81 at ≤699px). Show answer is 58. Exit and Undo are 46. | DESIGN.md's own reveal spec says 58, so the 68 lower bound applies to ratings only. |
| Panel gaps 20–22px | 22 (Today, deck page), 20 (Stats, Settings, Play) | It matches. The deck page side panels stack at 18. |
| "Keep visible keyboard focus" | Buttons get a 2–3px outline. Text fields fall back to the browser ring. | Fields need a designed focus style. |
| Distinguish ratings "through labels, icons and restrained colour" | In Review, Good is mint `#69e4b8` and Easy is blue `#9fbaff`. In Stats, Good is violet `#a28cff` and Easy is mint `#53daba`. | Pick one mapping. |
| Use DM Sans | The family is aliased `DM`, with no weight range and no `tnum` (see section 1). | |
| Reveal 440×58, radius 13, `#4f4681`→`#423a6e`, border `#7568ae`, text `#f5f3ff` 16px | 440×58, radius 13, `#4f4681`→`#423a6e`, border `#7568ae`, `#f5f3ff` 16px / 585 | It matches. |
| Canvas `#0c101a`, nav `#131926`, panel `#1b2333`→`#161d2c` with a 1px `#303a50` edge, radius 17, text `#f6f7ff` / `#a0acc2`, accent `#b4a6ff`, new `#57dbb7`, shell 92% to 1176px, nav 72px, title 31 / heading 19 / body 15, review 1080px with gap 14 | All match | Nav is 72px plus a 1px border. |

Prototype bugs found while measuring (do not copy):
- Play's "Start round" primary button renders 30px tall with `#b6c2db` text, because `.title button{padding:5px;color:#b6c2db}`
  overrides `.primary`.
- The `#deck` hash rewrites itself to `#deck-0`.
- Dead rules for `.search`, `.trial`, `[data-variant=C]` and `#side` match no element.

## 11. Rerun

Scripts (copied from the run):
- `tools/extract.mjs` dumps all screens
- `tools/summarize.py` builds the value tables
- `tools/probe.mjs` reads hover, focus, reduced motion, themes and layout
- `tools/shots.mjs` captures 390×844

Rerun steps:
1. Start the server: `python3 -m http.server 4173 --bind 127.0.0.1 --directory <design-reference>/prototype`.
2. Run `node tools/extract.mjs <outdir> 1440 900`, then `python3 -I tools/summarize.py <outdir>`.

The scripts need Playwright (`npm install --no-save playwright` in a scratch folder, not in the app).
