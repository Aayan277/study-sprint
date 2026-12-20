# Per-deck daily limits and display order (plan, Anki-style)

Owner request 2026-12-16. Not started. It changes how the daily queue is built, so the owner reviews the plan before any code.
FSRS itself (grades, stability, due dates) is unchanged.

## What exists today
- Settings → "New cards per day" (default 20) is ONE total across all decks (`queue.js newLimits`, `perDay`).
  Start fills it from the decks in order, so the first deck uses it up.
- Each deck already has optional limits in Edit deck → "Study options for this deck":
  - New cards per day and Reviews per day (`deck.newPerDay`, `deck.reviewPerDay`).
  - Its own retention and steps.
  - The overall total still caps the deck limits.
- Order: Settings → Learning cards (before, mixed or after reviews). Modern also has "Shuffle cards" (`shuffleQueue`), which shuffles a session.

## 1. Daily limits per deck (like Anki's Daily Limits)
- Deck tab → Edit deck → **Daily limits** section, near the top:
  - **New cards/day**, default **20**.
  - **Maximum reviews/day**, default **200** (owner decision 2026-12-17), with a "recommended" hint of about 10× the new limit, as Anki does. It shows as a number beside the field, not as a caption.
  - Each limit has two tabs: **Preset** (the default for all decks) and **This deck**. There is no Today only tab (owner, 2026-12-17). Custom study covers that, per deck (see below).
- **No overall cap.** Settings no longer holds new/review limits. The old "New cards per day" there becomes the Preset value that new decks start from.
- **Subdecks:** a parent's limit caps itself plus its children, as in Anki. Each child also obeys its own limit. `countUpChains` already does this.
- **Optional, like Anki:**
  - "New cards ignore review limit".
  - "Limits start from top": when you study a subdeck, the parents' limits don't apply.
- **Migration:**
  - A deck with its own `newPerDay` keeps it.
  - Other decks get the Preset, seeded from the old Settings value or 20.
  - The old total cap is dropped.
  - Sync: deck fields already sync. The Preset is a synced setting. No schema change.

## 2. Start and choosing decks
- Today → Start studies the decks ticked in Study options (all decks by default). Each deck brings up to its own limits, interleaved.
  So 10 decks × 20 new = up to 200 new.
- The deck table's ▶ studies one deck only, with that deck's limits.
- The Today hero shows the total about to be studied, as today.

## 3. Display order (like Anki's Display Order), per deck with a Preset
- **New card gather order**: Order added (default), Random cards, or Random notes.
- **New card sort order**: Order gathered (default), Card type then order gathered, or Random.
- **New/review order**: Mix with reviews (default), Show after reviews, or Show before reviews.
- **Interday learning/review order**: mix, before or after. This replaces Settings → Learning cards, which is kept as its Preset.
- **Review sort order**, the same as Anki. It is part of the deck's Display Order, used for every normal study session (not only Custom study):
  - Due date, then random (default)
  - Due date, then deck
  - Deck, then due date
  - Ascending intervals
  - Descending intervals
  - Ascending difficulty
  - Descending difficulty
  - Retrievability ascending: the cards you're most likely to have forgotten come first. This is Anki's FSRS name for "Relative overdueness", and the best choice when catching up a backlog.
  - Random
  - Order added
  - Reverse order added
- **Custom study** keeps its own order choice, as Anki's filtered decks do: Random, Oldest seen first, Most lapses, Retrievability ascending, and Order due.
- **FSRS safety:**
  - The order never changes a grade, an interval or a due date.
  - It only matters on a day you don't finish every due card. Then it decides which cards wait until tomorrow.
  - The defaults keep Anki's FSRS-friendly choice: due date first.
  - Each option's Help entry carries Anki's own warnings: random and interval orders can leave overdue cards waiting on a backlog day; use Retrievability ascending to catch up.
- Order only changes which card you see next. It never changes grades, intervals or due dates, so FSRS stays exact. This is the same guarantee `shuffleQueue` documents today.
- Cramming: an exam-week Custom study or Practice session can pick Random. Review-ahead keeps "Due date then random" so the soonest cards come first.
- Siblings of a note stay apart (`spreadSiblings`).
- Settings → "Shuffle cards" is replaced by these choices. Its value maps to Random / Random.

## Tests
- Unit tests in queue.test.js:
  - per-deck limits with no total
  - parent/child caps
  - per-deck extra new cards from Custom study
  - migration from the old total
  - each order option
  - order never changes any card state (a property test against FSRS outputs)
- Browser tests: Edit deck limits UI in both styles; Start with 3 decks at different limits; a phone check.

## Owner decisions still open
1. Decided: 200 reviews/day by default.
2. Decided: no Today only tab. Custom study's "extra new cards today" becomes per deck. Today it is one number (`settings.extraNew`, `queue.js extraNewToday`) that raises every deck's limit. It becomes `{ day, byDeck: { deckId: n } }` for the decks picked in Custom study. The old single value is still read as "all decks" for that day.
3. Decided: copy Anki. Review sort is in each deck's Display Order and is used everywhere. Custom study has its own order list.
