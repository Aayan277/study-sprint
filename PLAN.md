# Study Sprint: plan

The current state and what's next. Keep this file short: history goes in [CHANGELOG.md](CHANGELOG.md), ideas and the backend backlog in [docs/backlog.md](docs/backlog.md), and the original v1 spec, round plans and old handoffs in [docs/plan-history.md](docs/plan-history.md).

Working rules are in `CLAUDE.md` and the `release` skill (`.claude/skills/release`).

## Where things stand (v4.79)

- Live at https://studysprint.ca/ (Vercel, from `main`). The old address https://aayan277.github.io/study-sprint/ (GitHub Pages) stays up until everyone has moved. Code is all rights reserved (`LICENSE`).
- Flashcards with FSRS scheduling (FSRS-6 is the default and the fallback), Anki/CSV/Excel/PDF import, Play games, Practice test, exam planning, stats, optional sync (Supabase).
- Deck-based, not course-based: the first run has no "Name your course" step and new installs get a "Sample deck" (4.70). Exam dates and the course code are optional extras on any deck.
- Recently deleted (4.72): deleted cards and decks wait 30 days in Settings → Your data → More settings (kept hidden on purpose; nothing else points to it). Per device, in its own IndexedDB database `study-sprint-trash`; only a restore syncs. Design: `docs/design/recently-deleted-plan.md`.
- Headline "Study less. Remember more."; plain promo images made by `tests/browser/promo-images.mjs` and screenshots by `tests/browser/readme-shots.mjs`.
- Two styles, each light and dark: Modern (`css/modern.css`), the default since 4.75, and Classic (`css/styles.css`, id `original`). Modern replaced Clinical in 4.74. Design decisions: `docs/design/v10/decisions.md`.
- Own trust test (4.73, opt-in, experimental): in the Own model section, cards are split half and half between plain FSRS-6 and a rule that uses Own's gap after a lapse or when it is over 1.4 times FSRS's. A results table compares them; it needs about two months of data.
- Own model: Settings → Study → Advanced scheduling → Own model → Load model file. It only takes over once it is better at the 99% level (`js/own-verdict.js`). Model files are never committed.

## Next

1. A Practice button on each deck page (Test, Game or Exam prep).
2. Owner decision waiting: the Play button on deck cards.
3. Ideas the owner raised: a flat app icon to match the new plain images (the icon still has a purple haze), and toning down "Add exam date" on Today.

## Handoff

- The owner must paste the GitHub About text by hand (Settings can't be changed from a session): description "Free flashcards that come back right before you forget. Spaced repetition (FSRS), timed games, import from Anki, Excel and PDF. Works offline, no account.", website https://aayan277.github.io/study-sprint/, topics flashcards, spaced-repetition, fsrs, anki, pwa, study, education, offline-first, javascript, vanilla-js; and upload `icons/og-1200x630.png` as the Social preview.
- `e2e-anki-update` (the update toast) fails now and then when several runs share a busy machine, and passes when run alone.
- Small review notes left for later: `shouldSaveAnkiLibraries` (js/anki-read.js) and the inline check in js/app.js must stay the same; in the exam sheet the date default comes from the first deck and doesn't follow the Deck dropdown.
- About 150 old branches are on GitHub, most already merged. Delete them only after the owner says "yes, delete the merged branches".
- `claude/own-model` holds the training scripts. It is never merged into main.

**The Own model file:** `own-real-A6.own` (77 KB), trained on the FSRS research dataset, whose licence forbids redistributing it. It must never be committed to this repo (`*.own` is in `.gitignore`).
- Copies: the owner's own download, and the private repo `Aayan277/study-sprint-private` once the owner has created it and uploaded the file there. The training session ("Own model training C") also had a copy, but cloud machines get reset, so don't rely on it.
- **In the app:** Settings → Study → Advanced scheduling → Own model → Load model file, then pick the file.
- **In a new Claude session:** ask Claude to add the private repo with `add_repo` (owner Aayan277, repo study-sprint-private), clone it to `~/own-model-private`, and read the file from there. Never copy it into this repo, a commit, a PR or a doc. The training data lives in `~/fsrs-data` only while a session needs it; it is downloaded again with the owner's Hugging Face access and is never stored in any repo.

## Waiting on the owner

- A contact email and the account setup (anti-spam check, sync server, email sending): `docs/owner-launch-checklist.md` and `docs/sync-setup.md`.
- Checks on a real phone.
- Optional: a custom domain name.
- Create the private repo `study-sprint-private` and upload `own-real-A6.own` to it (see the handoff above).
