# Owner brief after Codex's V10 design review (2026-12-15)

The owner prefers Codex's V10 appearance. Implement its recommendations while keeping every existing feature. This brief supersedes conflicting visual decisions in decisions.md.

**Source:** `~/Downloads/Study-Sprint-V10.zip`, specifically `Study-Sprint/prototype/` (style.css, nine.css, study.css, buttons.css, *.js, stack.svg, i/*.svg), `screens/`, `DESIGN.md` and `computed-styles.json`. Use the actual assets and CSS values, not approximations. Icons are Lucide (ISC; licence in `licenses/lucide-static.txt`).

1. **Today.**
   - Restore the V10 hero illustration (prototype/stack.svg, styled as in style.css lines 26–31): floating cards, orbital lines, stars, dotted background, gradient, typography and the white primary button.
   - Restore the mastery bar and percentage column, using the existing Decks calculations.
   - Align the heights of the progress panel and the study queue.
   - Remove redundant information and repeated time estimates.
   - Keep the clickable Due/New counts and the forecast.
2. **Navigation.**
   - Use V10's icons: Today layout-dashboard.svg, Decks layers.svg, Stats chart-no-axes-column.svg, Settings settings.svg. Keep our Play icon.
   - Remove ? and sun/moon from Modern's desktop top bar; both stay reachable in Settings.
   - Match V10's nav spacing, weights and selected tab.
3. **Play.**
   - Use the full 1176px desktop layout, not 760px.
   - Use V10's three large mode cards and orbital artwork (nine.css lines 35–40, extras.js line 31): Classic layers.svg #AF98FF, Survival heart.svg #FF8797, Lightning zap.svg #FFC46D. Use 68px icons, tilted elliptical rings, radial light and 112px art areas.
   - Use a compact horizontal round-settings layout.
   - No new Play features.
4. **Decks and deck detail.**
   - Integrate the toolbar into the table as in V10.
   - Make the deck name hierarchy and secondary info clearer.
   - Use less purple on secondary actions.
   - Compact the search and filter controls.
   - Keep all deck functionality.
5. **Stats.** Restore compact summary metrics and the paired chart layout. Keep every statistic, including Own and FSRS analytics.
6. **Review and Finish.**
   - Keep review functionality and long cards.
   - Make Finish focused, with no main navigation, a centred completion card and outcome stats.
   - Keep Retry difficult cards, Continue, Undo, session time, accuracy and the existing navigation options.
7. **Typography and colours.**
   - Match V10's DM Sans (optical sizing, letter spacing), colours, shadows and borders.
   - Sizes: hero 39/700, page headings 31/700, panel headings 19/700, Play headings 22/700, deck names 15/610.
   - Keep the accessible primary gradient and the lavender dusk light mode.
   - Use V10 artwork in both themes where it fits.
8. **New deck.**
   - Centred dialog, 520–560px wide, with 26–30px padding.
   - Course code and exam date side by side on desktop.
   - Eight colour swatches in one row where possible.
   - Cancel and Create deck right-aligned and content-sized.
   - A close button that matches Add card.
9. **Add and Edit card.**
   - A refined, centred Add card dialog.
   - A consistent segmented type selector.
   - Aligned toolbars and labels.
   - Consistent field padding, focus states and borders.
   - A quieter More options.
   - Save & add another stays secondary and Save card primary.
   - Keep every editing capability.
   - A consistent quick-edit drawer.
10. **Settings and everything else.**
    - Audit every screen, dropdown, dialog, modal, expanded section, confirmation and empty state. Features that V10 lacks must still look like V10.
    - Especially: advanced scheduling, Own model, trust test, FSRS optimizer, account, sync, backup and restore, import and export, recently deleted, custom study and exam settings.
    - Dialogs: 16–20px radii, 26–30px padding, 44–48px inputs and consistent footers.
    - Browse stays at most 1000px wide.
11. **Technical (verify, fix where valid).**
    - db.js:1148: the three device-only settings ride in backups.
    - review.js:1035 and 1093: the Retry count may include hidden cards.
    - review.js:142: shuffle exam protection uses gains, not the exam window.
    - review.js:847, 878 and 901: undoing an automatic leech suspension may lose difficult-rating history.
    - e2e-polish2.mjs:348: make the mastery assertion style-specific.
    - 44px targets for deck actions, Due/New chips and progress controls.

**Rules.**
- Modern integration only. Original stays exactly as before.
- No features added or removed beyond these.
- No mockup-only features or placeholder data.
- No helper text.
- Scheduling and data integrity preserved.
- Include asset licences.
- Work in phases and compare each phase with the V10 screens at matching sizes.
- Regenerate `docs/design/v10/current/` in dark and light at the end.
- No merge or push without the owner's approval.
