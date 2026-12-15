# Study Sprint design language

## Decision order

1. The existing application owns features, user data, behavior and platform support. A missing control in V10 is never permission to remove a feature. Map its purpose to an accessible location. For a new behavior or a conflict, flag the decision and preserve the existing behavior pending resolution.
2. User preferences below guide visuals and interaction. V10 is a design reference. Newly proposed features and simulated screens need separate implementation decisions.
3. Reuse the closest V10 pattern for unpictured states. If a screenshot and this guide disagree, check the live example and user preferences. Send a visual comparison for significant new workflows.

## User preferences

Desktop dark mode comes first. Aim for Linear’s polish, Anki’s study depth and Bunpro’s visual personality. Keep Study Sprint’s identity. Use layered midnight surfaces, violet accents, typography and restrained depth. Save illustration for the main study queue and game selection. Avoid decorating every control. Keep desktop navigation horizontal. Keep real shortcuts working and place search inside the relevant collection. Avoid a permanent global search field or shortcut launcher in the top bar.

- Today. Protect the main queue, daily goal, compact deck list and forecast. Lead with the next useful action. Distinguish meeting a goal from clearing all due cards. Surface unfinished sessions and upcoming exams. Keep the real application's scheduling rules and count definitions.
- Decks. A deck chevron only toggles real subdecks. A leaf never has a chevron. The name opens its workspace. Folder toggles operate on groups. Due counts are soft violet and New counts mint. Each starts the indicated subset when supported. Zero is a quiet dash. Provide explicit accessible names with the deck and count. Keep add-card and study actions nearby.
- Review. Hide nonessential navigation. Keep controls fixed in position as content grows. Use the chosen Soft Violet A reveal style with its final 5% reduction already applied. At desktop width it is 440×58px, radius 13px, gradient #4f4681 to #423a6e, border #7568ae, text #f5f3ff at 16px. All four rating buttons have equal resting emphasis. Good has no default glow or selected state. Distinguish ratings through labels, icons and restrained colour. Avoid a false hover under a stationary pointer after reveal. Keep visible keyboard focus. Enable instant input even during the short reveal transition.
- Short answers are centred. Long prompts and answers sit side by side on desktop, with independently scrollable content and visible overflow cues. Prefer measured space over hard character thresholds in production. Recheck after fonts, maths or images load. On narrow screens stack content. Never let controls obscure the last line. Preserve text selection, interactive media, editing and drawing when handling reveal clicks.
- Stats. Explain what changed, the time period and what to do next. Retention and readiness estimates must come from real data. Keep missing data explicit. Never present placeholder trends as a student's history.

## Shared visual building blocks

Use DM Sans and Lucide-style line icons. The style reference loads style.css, study.css, buttons.css and nine.css in that order. Inspect the final computed values. Earlier iterations leave overridden rules in the prototype. Extract matching tokens into the application's own style system.

| Purpose | Reference |
|---|---|
| Canvas and navigation | #0c101a and #131926 |
| Panel | #1b2333 to #161d2c, 1px #303a50 edge, restrained inset highlight, 17px radius |
| Main and secondary text | #f6f7ff and #a0acc2 |
| Accent and new cards | #b4a6ff and #57dbb7 |
| Desktop shell | 92% width capped at 1176px, 72px navigation, 20–22px panel gaps |
| Typography | Page title 31px, panel heading 19px, body 15px, supporting copy 13–14px |
| Focused review | 1080px maximum width, controls 68–84px high, 14px gaps |
| Feedback | About 120ms, no input lock, respect reduced motion |

## Designing screens that have no screenshot

Identify the student's immediate goal. Pick the nearest pattern below. Reuse spacing, type, focus order and actions. Show one primary action per task. Put frequent controls next to the content they affect. Keep rare options reachable in named groups. Avoid hiding essential actions behind hover. Include loading, empty, error, success, offline, permission and destructive states where relevant.

| Existing task | Closest pattern | Example decision |
|---|---|---|
| Sync, sign-in, connected devices | Settings groups and form dialogs | Show last successful sync and current status. Put Retry near an error. Keep conflict choices explicit and preserve unsynced changes. |
| Large card browser, tags, bulk operations | Deck workspace and editor | Keep selection visible while filtering. Show a contextual action bar with the selected count. Preserve real bulk tools and confirm destructive actions. |
| Import mapping, unsupported media, duplicate resolution | Import and editor | Put the original data beside the editable result. Explain skipped rows and give the user a correction path before committing. |
| Audio, stepwise answers, rich maths, diagrams | Study and editor | Keep media controls local to the content. Allow expansion and preserve the rating bar. Test long equations, recording permissions and missing files. |
| Advanced FSRS controls or a deck override | Settings and Deck options | Show inherited value, unit and scope. Keep advanced controls grouped. Explain the effect of changing them using the existing scheduler's behavior. |
| Empty deck, no due cards, no activity | Today queue or empty list | Give one relevant next step, such as Add card. Use honest empty states instead of invented counts. |

For a new workflow with several decisions, first render one representative screen and one failure state with real components and safe fixtures. Have the user or Codex review those before applying the pattern broadly.

## Acceptance checks

Capture keyboard focus, hover, disabled and error states. Check 200% zoom, reduced motion, long names, many nested decks, empty accounts, large counts, touch targets and existing light mode. Test existing backups on disposable fixtures. Confirm due counts match real queues. Review a feature map with columns for existing action, old location, new location, behavior test, screenshot and status. Keep a record of limitations and open decisions.
