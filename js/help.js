// The Help page (#/help, and #/help/<id> to open one answer). Short, plain answers to the questions people ask most.
// This is the ONE place explanations live: screens keep their labels short and send "why?" here.
// Every label quoted here ("Start", "Target retention", "Export backup"...) is a real button or setting in the app:
// when one is renamed, change it here too (tests/browser/e2e-help.mjs checks a few against the screens).
//
// To add an answer: add { id, q, a } to the right group in SECTIONS (or a new group { title, items }).
//   id  stable and unique, lowercase with dashes. It is the deep link #/help/<id> and the element id h-<id>: never rename one.
//   q   the question, plain text.
//   a   the answer as HTML written here, never from user data. Use helpLink() to point at another answer.
// Link to an answer from a screen with <a href="#/help/<id>">.
import { esc, icon } from './ui.js';
import { contactHTML } from './legal.js';

const code = s => `<code>${s}</code>`;
// label: an aria-label for short link text such as "?"
// With a label, the link is a short "?" (named by the label) and gets the help-link class, a tap target of at least 24px.
export const helpLink = (id, text, label = '') => `<a href="#/help/${id}"${label ? ` class="help-link" aria-label="${label}"` : ''}>${text}</a>`;

export const SECTIONS = [
  { title: 'Getting started', items: [
    { id: 'account', q: 'Do I need an account?', a: `
      <p>No. Study Sprint works fully without one, including offline. An account is free and keeps the same cards on all your devices: Settings → Sync → <b>Create account</b>. We email you a link to confirm it.</p>
      <p>If the email doesn’t arrive, check your spam folder, then tap <b>Send the link again</b> in Settings → Sync. Forgotten password? Tap <b>Forgot password?</b> there, enter your email, then tap <b>Send reset link</b>.</p>` },
    { id: 'adding', q: 'How do I add cards?', a: `
      <p>Tap <b>Import</b> on the Decks screen, or <b>Add cards</b> in the sidebar on a computer. Paste one card per line, with the front and back separated by a dash, tab, colon, <code>|</code>, <code>=</code> or comma, for example ${code('Mitosis - cell division into 2 identical cells')}.</p>
      <p>You can also import files (.csv, .xlsx, Anki .apkg), a Google Sheet, or notes in paragraphs: <b>Suggest cards</b> finds definitions, lists and key terms on your device for you to tick. <b>Make cards with Claude</b> does the same with AI.</p>` },
    { id: 'ratings', q: 'What do Again, Hard, Good and Easy mean?', a: `
      <p>After you flip a card, say how it went:</p>
      <ul>
        <li><b>Again</b>: you forgot it. It returns in a few minutes.</li>
        <li><b>Hard</b>: you remembered it with effort. It returns sooner than Good.</li>
        <li><b>Good</b>: you remembered it. This is the usual choice.</li>
        <li><b>Easy</b>: you knew it at once. It returns much later.</li>
      </ul>
      <p>Each button shows when the card will return. At the top of Review, <b>New</b> is cards not yet seen, <b>Learn</b> is cards on short learning steps, and <b>Due</b> is reviews waiting.</p>` },
    { id: 'daily', q: 'How much should I study each day?', a: `
      <p>Press <b>Start</b> on Today and continue until it says <b>All done for today</b>. That is everything due, followed by each deck’s new cards up to its own daily limit (20 new cards a deck unless you change it). A new day starts at 4 am.</p>
      <p>More new cards today means more reviews over the following days, so lower the limits if sessions feel long. <a href="#/help/daily-limits">How daily limits work</a>.</p>` },
    { id: 'daily-limits', q: 'How do daily limits work?', a: `
      <p>Every deck has its own two daily limits: <b>New cards/day</b> and <b>Maximum reviews/day</b>. There is no overall total, so one deck never uses up the day for the others. Ten decks at 20 new cards each can give you up to 200 new cards in a day.</p>
      <p>Set them in <b>Edit deck → Daily limits</b>. Each limit is either <b>Preset</b> or <b>This deck</b>:</p>
      <ul>
        <li><b>Preset</b>: the deck follows the number in Settings → Study (<b>New cards per day</b>, 20 to start, and <b>Reviews per day</b>, no limit to start). Change the Preset and every deck on Preset changes with it.</li>
        <li><b>This deck</b>: a number just for this deck.</li>
      </ul>
      <p>A number you set in Settings before version 4.80 was one total for all decks. It now applies to each deck: 20 new cards overall became 20 new cards per deck.</p>
      <p>Reviews have no limit unless you set one. Due reviews always come before new cards, so a long day of reviews never gets pushed back by new ones.</p>
      <p>When a review limit stops today’s reviews, Today, the deck page and the end of a session show how many are left over your limit. <b>Review N more</b> lifts that deck’s limit (and its subdecks’) for the rest of today; a parent’s own limit still holds back the other subdecks. Tomorrow the limits are back. Cards in learning are never held back.</p>
      <p>A deck with <b>This deck</b> set also covers the subdecks inside it: a parent set to 20 gives at most 20 new cards across itself and all its subdecks. A parent on Preset does not limit its subdecks; each one follows its own limit (its own number, or the Preset).</p>
      <p>When you choose <b>This deck</b> for reviews with no Preset limit, the box starts at about ten times the deck’s new-card limit, a rule of thumb from Anki. Change it to any number.</p>
      <p>Limits only decide how many cards you see today. They never change how a card is scheduled.</p>` },
    { id: 'scheduling', q: 'How does the app decide what to review?', a: `
      <p>Study Sprint uses FSRS, a modern scheduling method that estimates how well you know each card and shows it again just before you would forget it. Each time you remember a card, the gap grows from days to weeks to months. A forgotten card starts again with short gaps.</p>
      <p>By default it aims for a 90% chance of remembering each card when it returns. Change this with <b>Target retention</b> in Settings → Study; <b>Help me choose</b> shows what each target would cost in reviews.</p>` },
    { id: 'install', q: 'How do I install the app?', a: `
      <p><b>iPhone or iPad (Safari):</b> tap Share, then Add to Home Screen. <b>Android (Chrome):</b> tap ⋮, then Install app. <b>Computer (Chrome or Edge):</b> use the install icon in the address bar. The installed app opens full screen and works offline.</p>` }
  ] },
  { title: 'Studying', items: [
    { id: 'catch-up', q: 'What if I miss a day?', a: `
      <p>Nothing is lost: cards you skipped wait for you. After a longer break, Today offers to <b>Spread them out</b> over 2 or 3 days. While that plan runs, new cards pause so overdue cards come first. Decks with an exam date still receive new cards.</p>` },
    { id: 'streak-freeze', q: 'How do streaks and freezes work?', a: `
      <p>Studying any deck keeps your streak going. One missed day a week (Monday to Sunday) is covered by a streak freeze, which keeps the streak but does not add to it. Two missed days in a row break it.</p>
      <p>To rest on purpose, tap <b>Plan a day off</b>. You can plan up to 14 days, starting tomorrow and up to 60 days ahead. Planned days never break your streak.</p>` },
    { id: 'exam-date', q: 'What does an exam date do?', a: `
      <p>An exam date is optional. Add one with <b>Add exam date</b> on Today, on a deck’s page, or in <b>Edit deck</b>. Cards in that deck and its subdecks are then scheduled to return before the date, reviews become a little stricter in the last two weeks, and <b>Exam prep</b> revisits cards you haven’t seen lately. Clear the date to turn this off.</p>
      <p>If Today shows more than 60 new cards a day to be ready in time, starting sooner makes each day lighter. A subdeck without its own date uses its parent’s.</p>` },
    { id: 'custom-study', q: 'What is Custom study?', a: `
      <p>Open <b>Study options</b> on Today (<b>Options</b> in Classic), then <b>Custom study</b>, for extra work beyond today’s cards:</p>
      <ul>
        <li><b>More new cards today</b>: add new cards today to each deck you are studying (and the decks inside them).</li>
        <li><b>Postpone reviews</b>: push chosen reviews to later.</li>
        <li><b>Review ahead</b>: study cards that are not due yet.</li>
        <li><b>Exam prep</b>: revisit cards you haven’t seen lately (needs an exam date).</li>
        <li><b>Cards I forgot today</b>: go over them again.</li>
      </ul>
      <p>Study options also lets you choose which decks to study, whether you flip or type your answers, and <b>Study sprint</b>: 5, 10 or 20 minutes of today’s cards.</p>` },
    { id: 'typing', q: 'Can I type answers instead of flipping?', a: `
      <p>Yes, and the app shows which letters were wrong. For one session, choose Today → <b>Study options</b> → Answer mode → <b>Type answers</b> (in Classic: <b>Options</b> → <b>Typing the answer</b>). To keep it, turn on <b>Type the answers</b> in a deck’s Edit deck sheet, or set <b>Answer by</b> on a card. Step-by-step and elements cards always flip, and so do cards with long answers.</p>
      <p>Small typos count as right. A slip that makes another word, like hermana for hermano, does not. If a right answer is marked wrong, tap <b>Accept my answer from now on</b>.</p>` },
    { id: 'compare', q: 'What is Compare?', a: `
      <p>When two cards keep getting mixed up, Compare shows them side by side and can add a card that sets them apart. It is offered at the end of a session, in the leech helper and on a card’s page in Browse. <b>Not confused</b> hides the pair until you mix them up twice more.</p>` },
    { id: 'shortcuts', q: 'What are the keyboard shortcuts?', a: `
      <p>In Review: Space shows the answer, 1 to 4 rate it, D opens the scratchpad and Z undoes the last answer. When you mark a practice test, 1 is Incorrect, 2 is Partial, 3 is Correct and P goes back one answer. Other single keys, such as E (edit) and R (read aloud), work in Review, Play and the card sheet.</p>
      <p>If voice control or a switch triggers them by accident, turn off <b>Single-key shortcuts</b> in Settings → Study. This setting applies to this device only.</p>` },
    { id: 'stats-terms', q: 'What do the numbers in Stats mean?', a: `
      <ul>
        <li><b>Young</b> and <b>Mature</b>: cards with under 21 days, or 21 days or more, of estimated memory strength.</li>
        <li><b>Retention</b>: how often you remembered a card when it came due. Multiple choice is not counted, because it can be guessed.</li>
        <li>Modern libraries with 5 decks or 250 cards show more learning stats. Edit lets you add widgets to a saved layout or reset it.</li>
        <li><b>Retention trend</b> compares rolling seven-day recall with current deck targets weighted by reviews. <b>Memory by interval</b> groups recall by study days since the last scheduled answer, skipping same-day and unknown gaps. Rates need 30 reviews per group.</li>
        <li><b>Hardest cards</b> prioritises repeated misses on separate days. Tap to reveal an answer. Review includes up to ten cards. <b>Most improved</b> shows cards recalled on two or more later study days after repeated misses.</li>
        <li><b>Cards learned</b> counts the first successful due recall on a later study day after starting a new card. This and interval stats use up to 110 days of history. <b>Due over 4 weeks</b> includes overdue cards today and only counts currently scheduled dates.</li>
        <li><b>Difficulty</b>: the scheduler’s estimate for each card, from 1 (easy) to 10 (hard).</li>
        <li><b>Accuracy</b> on the finish screen counts every rating except Again. <b>Due tomorrow</b> is what will be waiting if you stop now, including cards you haven’t finished today.</li>
        <li><b>Seen</b> on a deck (Modern) counts cards you have started. Classic shows “N% learned”, the share of young or mature cards.</li>
        <li><b>Exam readiness</b>: the share of a deck you would still remember on exam day if you stopped now. Without an exam date it shows <b>Readiness today</b>. It is an estimate.</li>
      </ul>
      <p>To change which Stats cards you see, tap <b>Edit</b> on Stats. The <b>Study calendar</b> shades each day by how many answers you gave.</p>` }
  ] },
  { title: 'Play and practice tests', items: [
    { id: 'play', q: 'What are Play and Practice test?', a: `
      <p><b>Play</b> turns a deck into timed rounds for quick practice. <b>Practice test</b>, on Play or a deck’s page, is a marked test with typed or multiple-choice questions. Choose <b>Customise</b> to set question types, tags, order and a timer. When a typed answer doesn’t match the card, you mark it Incorrect, Partial or Correct after the test.</p>
      <p>Unfinished tests can be resumed from Today or Play in the same browser. After a test, <b>Drill missed</b> opens a study session with the cards you got wrong. If you leave without drilling them, Today offers them for 3 days.</p>` },
    { id: 'test-counts', q: 'Do Play and test answers count as reviews?', a: `
      <p>Not by default: they do not change your schedule, stats or streak. To count them, turn on <b>Count Play and test answers as reviews</b> in Settings → Study. Due cards are then graded by your answers, and missed cards come back sooner.</p>` },
    { id: 'play-scoring', q: 'How is Play scored?', a: `
      <p>A right answer scores 100, plus up to 100 for speed, multiplied by your streak (up to ×1.5). Without a time limit there is no speed bonus. Your best score for each setup is shown on the Play screen.</p>
      <p><b>Survival</b> shrinks the timer as you go. <b>Lightning</b> gives 60 seconds in total and a wrong answer costs 3 seconds. <b>Hard</b> offers 6 options and takes points off for misses. <b>Flash</b> hides the question after a few seconds. Multiple choice needs at least 4 cards in the deck.</p>` }
  ] },
  { title: 'Cards and decks', items: [
    { id: 'cloze', q: 'How do I write cloze and maths cards?', a: `
      <p>For fill-in-the-blank cards, select the words to hide in the card editor and tap <b>New blank</b>. Each blank becomes its own card, and <b>Same blank as the last one</b> hides another word on the same card. Add a hint after two colons inside the blank.</p>
      <p>For maths, put it between $ signs, like ${code('$x^2$')}. It works on both sides and inside blanks.</p>` },
    { id: 'tags', q: 'How do tags and search work?', a: `
      <p>Separate tags with spaces or commas. Search on the Decks screen looks at deck names and at the front, back and tags of every card. It finds your words in any order; put them in quotes to find that exact phrase.</p>
      <p>In Browse, <b>Tools</b> renames or removes a tag across the cards in the list and can suggest tags for them. Nothing changes until you tap Add, and Undo reverses it. To tag cards yourself, tap <b>Select</b>, pick the cards, then <b>Actions</b>.</p>` },
    { id: 'reverse', q: 'What is a reverse card?', a: `
      <p>Turn on <b>Both directions</b> under <b>More options</b> when you add or edit a card. The card is then also asked the other way round, with its own schedule, so you can learn a term and its definition separately. Review shows one of the two each day. Cloze, image-occlusion, step-by-step and elements cards cannot have one.</p>` },
    { id: 'subdecks', q: 'How do subdecks and deck options work?', a: `
      <p>A deck’s counts include its subdecks. Open the deck and look under <b>Subdecks</b> to see each part. Study from the deck to cover everything, or from a subdeck for just that part. A deck that has its own daily limit set covers its subdecks too, so subdeck counts can add up to more than the deck shows.</p>
      <p>In <b>Edit deck → Daily limits</b>, choose <b>Preset</b> to use the limits in Settings, or <b>This deck</b> for its own numbers (<a href="#/help/daily-limits">how daily limits work</a>). <b>Read cards aloud automatically</b> and <b>Play sounds automatically</b> are also set there.</p>` },
    { id: 'glossary', q: 'What is the Glossary?', a: `
      <p>Define a term once in Settings → Study → <b>Glossary</b> and it is underlined on every Review card, with its definition a tap away. Turn the underlines off with <b>Glossary underlines</b> in Settings → Appearance.</p>` }
  ] },
  { title: 'Import and export', items: [
    { id: 'sheets', q: 'How do I import a Google Sheet?', a: `
      <p>On the Add cards screen, open the <b>Google Sheets</b> tab. In Google Sheets, tap <b>Share</b> and set it to <b>Anyone with the link</b>. Paste the link and tap <b>Load</b>. Column A becomes the front and column B the back, and you can change that in the preview. Private sheets cannot be read, and loading needs internet.</p>` },
    { id: 'anki-import', q: 'What happens when I import an Anki deck?', a: `
      <p>Subdecks stay subdecks, extra fields are kept, and importing the same deck again updates the cards you already have. Cards you have edited here are left alone unless you turn on the overwrite option. <b>Change</b> above the preview shows these switches.</p>
      <p>Pictures and sounds come along and are included in backups. Very large decks (over 200 MB of media or 50,000 reviews) are slow on a phone, and the import warns you. Turn off <b>Bring sounds</b> or <b>Bring over my Anki progress</b> to leave them out.</p>` },
    { id: 'export', q: 'How do I export or share a deck?', a: `
      <p>Open the deck and tap ⋯ → <b>Share</b> to make an Anki deck file (.apkg). It opens in Study Sprint through Add cards → File, or in Anki. Only the cards are shared, not your progress. A spreadsheet (.csv) export opens in Excel, Google Sheets or Numbers. To save everything, use <b>Export backup</b> in Settings → Your data.</p>` }
  ] },
  { title: 'Account and data', items: [
    { id: 'safe', q: 'Where is my data stored?', a: `
      <p>Without an account, your cards are stored only in this browser on this device. Nobody else can see them, including the developer. They can be lost if you clear your browser data or lose the device, and Safari on iPhone and iPad may clear them if the app is unused for about a week. Adding Study Sprint to your Home Screen avoids that, and <b>Export backup</b> in Settings → Your data saves everything to a file.</p>
      <p>With an account, a copy is also kept on our server, and each account can read only its own data. See the <a href="privacy.html">Privacy</a> page for details.</p>` },
    { id: 'device', q: 'How do I move to a new device?', a: `
      <p>Create an account on the old device (Settings → Sync), then sign in with the same email on the new one. Without an account, use <b>Export backup</b> on the old device and <b>Import backup</b> on the new one, both in Settings → Your data.</p>` },
    { id: 'device-only', q: 'Which settings stay on this device?', a: `
      <p>Appearance settings stay on the device where you set them, along with Single-key shortcuts, Shuffle cards, Show review intervals, Play timer, Cards due on the app icon and the reminder time.</p>
      <p>With an account, study settings sync across devices: the Preset for New cards per day and Reviews per day (all decks), Learning cards, Target retention, the scheduling options, Play counting as reviews, your Stats layout and your Glossary.</p>` },
    { id: 'keep-media', q: 'What does “Keep all pictures and sounds on this device” do?', a: `
      <p>Find it in Settings → Sync → More settings. <b>Off</b>: pictures and sounds download the first time a card needs them, which saves mobile data. <b>On</b>: this device downloads everything while syncing, so every card works offline, and keeps a full copy in case your account ever loses them.</p>` },
    { id: 'recently-deleted', q: 'Can I recover something I deleted?', a: `
      <p>Yes, for 30 days. Deleted cards and decks are kept on this device in Settings → Your data → More settings → <b>Recently deleted</b>. <b>Restore</b> brings them back with their schedules and history. <b>Delete now</b> and <b>Empty</b> remove items for good.</p>
      <p>Resetting all data, deleting everywhere, signing out with Remove and restoring a backup also empty Recently deleted on this device.</p>` },
    { id: 'contact', q: 'Something isn’t working', a: `
      <p>Try reloading the app first. If the problem continues, contact us: ${contactHTML()}. Never send your password.</p>` }
  ] },
  { title: 'Settings', items: [
    { id: 'modern-style', q: 'What are the Modern and Classic styles?', a: `
      <p><b>Modern</b> is the app’s look. <b>Classic</b> is the previous look, if you prefer it. Switch at any time under Settings → Appearance → More settings → <b>Style</b>. It changes only how the app looks, never your cards or schedules, and applies to this device only.</p>
      <p>In Modern, the Due and New numbers on Today and Decks are buttons that study just those cards, and the <b>Review forecast</b> shows the next 7 days. At the end of a session, <b>Retry difficult cards</b> repeats the cards you pressed Again or Hard on.</p>` },
    { id: 'steps', q: 'How do I enter learning steps?', a: `
      <p><b>Learning steps</b> are the short gaps while a card is new. <b>Relearning steps</b> are the gaps after you press Again on a review. Type gaps separated by spaces, using <b>m</b> for minutes, <b>h</b> for hours and <b>d</b> for days, for example <b>1m 10m</b> or <b>30m 1d</b>. <b>Reset</b> restores the default.</p>` },
    { id: 'shuffle', q: 'What does Shuffle cards do?', a: `
      <p>In the Modern style, <b>Shuffle cards</b> (Settings → Study) mixes the order of each session. The same cards are due and each card gets the same next date. While an exam is 3 days away or less, the order is kept. <b>Show review intervals</b> and <b>Large card text</b> are also Modern-only.</p>` },
    { id: 'learn-order', q: 'Where do learning cards go in a session?', a: `
      <p>Learning cards are those counted under <b>Learn</b> in Review. Choose where they go with <b>Learning cards</b> in Settings → Study:</p>
      <ul>
        <li><b>Mixed with reviews</b> (default): in the order they became due.</li>
        <li><b>Before reviews</b>: learning cards first.</li>
        <li><b>After reviews</b>: reviews and new cards first.</li>
      </ul>
      <p>Daily limits are the same in all three. The change applies from your next Start.</p>` },
    { id: 'advanced', q: 'What do the advanced scheduling settings do?', a: `
      <p>Changes apply to future reviews. Find these in Settings → Study → Advanced scheduling.</p>
      <ul>
        <li><b>Maximum interval</b>: the longest a card can go without being shown.</li>
        <li><b>Spread out due dates</b>: moves longer gaps by a day or so to avoid pile-ups.</li>
        <li><b>Easy days</b>: fewer reviews on days you choose. Needs Spread out due dates.</li>
        <li><b>Play timer</b>: the default seconds per question in Play.</li>
        <li><b>Leech after</b>: a card forgotten this many times is tagged “leech”. Find leeches in Browse with the Leeches filter. 0 turns this off.</li>
        <li><b>Scheduler</b>: FSRS-7 handles same-day repeats better. It is off by default and switching back is safe.</li>
        <li><b>Check how well it fits you</b>: compares predictions with what you actually remembered. <b>Optimize…</b> then tunes the scheduler to your history once you have enough reviews. <b>Ignore reviews before</b> skips old history, such as a messy import.</li>
      </ul>` },
    { id: 'time-saving-gaps', q: 'What are time-saving gaps?', a: `
      <p>Normally every card comes back when your chance of remembering it falls to your target retention. With <b>Time-saving gaps</b> on, most cards come back later than that. At a 90% target, a card that lasts about 4 days aims for about 84%, one that lasts a month for about 88%, and only cards that last about 6 months or more aim above 90%. Cards that take you longer to answer also wait a little longer.</p>
      <p>In a simulated year on 113 real decks, this took about 7% less study time for the same average recall at a 90% target. Your hardest cards were remembered very slightly less. It has not been tested on people studying yet, and only for targets from 86% to 92%.</p>
      <p>It is off by default. Turn it on in Settings → Study → Advanced scheduling. It changes each card’s gap the next time you answer it; turning it off goes back to normal gaps the same way. It works with FSRS-6 and leaves out new cards, cards you just forgot and decks with an exam coming up. The Own model’s trust test pauses while it is on. Newer cards can show as under target in Stats and in the check of how well it fits you, because they aim lower on purpose.</p>` },
    { id: 'own-model', q: 'What is the Own model?', a: `
      <p>The Own model is an optional file (ending in <b>.own</b>) that you load in Settings → Study → Advanced scheduling → <b>Own model</b>. It makes its own guess about when you will forget each card. FSRS keeps scheduling, and the Own model only watches while the app compares both guesses with what you really remembered.</p>
      <p>Own takes over only after two <b>Better</b> checks in a row, with at least 1,000 scored reviews (300 of them made while watching) and 7 days of watching. It can only choose gaps between a quarter and four times FSRS’s, and the app returns to FSRS by itself if Own stops being ahead.</p>
      <p>The file and its records stay on this device and are never uploaded, synced or included in backups. <b>Remove model…</b> deletes them; your cards and reviews stay.</p>` },
    { id: 'own-trust-test', q: 'What is the trust test?', a: `
      <p>The trust test is an optional experiment in Settings → Study → Advanced scheduling → Own model. It needs the Own model switched on, FSRS-6 and a target retention of 90%. Your cards are split at random in half. In one half, the Own model’s longer gaps are used when it is confident; in the other, FSRS-6 schedules everything.</p>
      <p>The table compares pass rate and reviews per card per week. A fair comparison needs a couple of months of studying. Decks with an upcoming exam are left out. Turning the test off stops it and keeps the numbers.</p>` },
    { id: 'reminders', q: 'How do calendar reminders work?', a: `
      <p><b>Add to my calendar</b> in Settings → Study creates a daily calendar alert at the time you choose, and exam alerts 3 days before and on the day. <b>Cards due on the app icon</b> shows today’s count on the app icon.</p>` }
  ] }
];

export function renderHelp(el, id) {
  el.innerHTML = `
    <a class="back" href="#/settings">‹ Settings</a>
    <div class="screen-head"><div><h1>Help</h1></div></div>
    <div class="help-search"><label class="deck-search">${icon('search')}<input type="search" id="helpQ" placeholder="Search help" aria-label="Search help" autocomplete="off"></label></div>
    <p class="note" id="helpNone" role="status" hidden>No answers match.</p>
    ${SECTIONS.map((s, i) => `
      <section class="section help-sec" aria-labelledby="helpH${i}">
        <h2 id="helpH${i}">${esc(s.title)}</h2>
        ${s.items.map(({ id: qid, q, a }) => `<details class="help-q" id="h-${qid}"><summary>${esc(q)}</summary><div class="help-a">${a}</div></details>`).join('')}
      </section>`).join('')}
    <p class="note help-foot"><a href="#/welcome/again">Replay the welcome tour</a> · <a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></p>
    <p class="note">Contact: ${contactHTML()}</p>`;
  // Search: hide answers that don't match (summary and answer text), hide empty sections, open the matches from 2 letters.
  const qBox = el.querySelector('#helpQ'), none = el.querySelector('#helpNone');
  let before = null;                 // which answers were open when the search started (the deep-linked one, say), put back when it ends
  const filter = () => {
    const q = qBox.value.trim().toLowerCase();
    if (q && !before) before = new Set([...el.querySelectorAll('details.help-q[open]')].map(d => d.id));
    let shown = 0;
    for (const d of el.querySelectorAll('details.help-q')) {
      const hit = !q || d.textContent.toLowerCase().includes(q);
      d.hidden = !hit;
      if (hit && q) shown++;
      if (q.length >= 2) d.open = hit; else if (before) d.open = before.has(d.id);
    }
    if (!q) before = null;
    for (const sec of el.querySelectorAll('.help-sec')) sec.hidden = !!q && !sec.querySelector('details.help-q:not([hidden])');
    none.hidden = !q || shown > 0;
  };
  qBox.addEventListener('input', filter);
  const target = id && el.querySelector(`#h-${CSS.escape(id)}`);
  if (target) {
    target.open = true;
    // After the router's scroll to the top and its focus on the heading (route() in app.js): go to the answer next frame.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!target.isConnected) return;
      target.scrollIntoView({ block: 'start' });
      target.querySelector('summary').focus({ preventScroll: true });
    }));
  }
}
