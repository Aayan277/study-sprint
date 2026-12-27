# Study Sprint: working rules

"I" and "me" below always mean the owner.

## Working with the owner
- The owner is new to coding: explain in plain language, and keep code readable, with short comments where the logic isn't obvious.
- Do what I asked. If you notice other work worth doing, list it at the end and leave it alone.
- Ask me before anything hard to undo (data format changes, deleting features, adding a build step) and before any study-card layout change.
- When something is done, tell me what to test.

## Who does what
- Opus plans, and writes small fixes and risky code (sync, import, the database, the Own model) itself. Sonnet agents (`.claude/agents`) write larger, well-planned routine work.
- Small jobs use only the reviewer. Bigger jobs use up to 3 agents at once, never on the same files.

## Merging
- A separate Code Reviewer agent checks every merge, including code Opus wrote. Use the `release` skill before a release or merge.
- UI-only changes can merge after review. Anything touching sync, import, the database or the Own model: open the PR, give me a 3-line phone test checklist, and wait for my OK.
- Another Claude chat may be working on this repo: fetch and merge `main` before each release, and take the next free version number.

## App rules
- It stays a static site with no build step: plain HTML, CSS and JavaScript modules, with CDN libraries at pinned versions. Vercel serves `main` directly at studysprint.ca, so a merge goes live.
- Get a phone (390px, touch) right first, then a computer (1024px and wider). Touch targets are at least 44px.
- There are two styles, Modern (the default) and Classic (its id is `original`), each in light and dark. Check all four. Rules in `css/modern.css` stay scoped to `html[data-ui="modern"]`.
- No helper, tagline or caption text on screens unless I ask for it. If something is very confusing without it, flag it and ask me; don't add it yourself. Explanations go in `js/help.js`. Keep only warnings, errors, legal/privacy and data-loss notes. A control without visible text needs an `aria-label`.
- FSRS-6 stays the default scheduler and the fallback. Keep "Back to Today" and the Settings Appearance heading.

## Tests
- `npm test` runs the quick tests. `node tests/browser/run.mjs <filter>` runs the browser tests whose file name contains the filter; without one it runs them all (about 40 minutes).
- Testing matches the risk (details in the `release` skill): don't do the full browser run for a visual-only change, and don't re-run passing tests unless the code has changed since.
- Two browser runs can't share a checkout, so use separate worktrees. A worktree needs a `node_modules` symlink to the main checkout.
- Playwright is already installed in cloud sessions: don't run `playwright install`.
- Never skip or weaken a test to get it to pass.

## Safety
- Stop only programs you started, by process id, never by name. Never use `git stash`, force-push, or throw away unsaved work. `.claude/settings.json` blocks the usual forms, but the rule covers every form, so a command that isn't blocked isn't automatically safe.
- Tests never send a request to the live sync server (`*.supabase.co`).
- Never commit or print secrets, and never commit the owner's decks, Own model files (`*.own`) or research datasets. The repo is public.
