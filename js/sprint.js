// Time-limited Review. Start from Review's normal buildQueue result, after any Due/New
// selection, before shuffling. Keep all eligible cards so a fast learner can keep going.
// No persistence here. Review still owns grading, undo, timers and learning steps.
import { dayEnd } from './days.js';
import { recallAt } from './exam.js';
import { effectiveDeck } from './deck-tree.js';
import { deckSchedulerOptions, personalW20 } from './sched-settings.js';
import { cleanLearnOrder, takeNext } from './queue.js';
import { typicalCardMs, sameDayStep, sessionMs } from './study-data.js';

export const SPRINT_MINUTES = Object.freeze([5, 10, 20]);
const MINUTE = 60000, DAY = 24 * 60 * MINUTE;

// Exam reviews already have a gain order. For ordinary reviews keep the older
// overdue days first, then prefer low predicted recall and harder cards within a day.
function rankedReviews(items, states, gain, model, now) {
  const exams = [], rest = [];
  for (const item of items) {
    const id = item.card.id;
    if (gain?.has(id)) { exams.push(item); continue; }
    const st = states.get(id);
    const recall = st?.stability > 0 ? recallAt(st, now, model) : NaN;
    rest.push({
      item, daysLate: Math.max(0, Math.floor((now - item.due) / DAY)),
      recall: Number.isFinite(recall) ? recall : 0.9,
      difficulty: st?.difficulty || 0
    });
  }
  rest.sort((a, b) => b.daysLate - a.daysLate || a.recall - b.recall ||
    b.difficulty - a.difficulty || a.item.due - b.item.due);
  return exams.concat(rest.map(r => r.item));
}

// data comes from loadAll({ history: true }). Pass the session's examSchedule result
// (with gain), not just Today's caps. Queue arrays belong to this sprint alone.
export function startSprint({ minutes, data, queue, waiting, exam, now = Date.now() }) {
  if (!SPRINT_MINUTES.includes(minutes)) throw new RangeError('Choose a 5, 10 or 20 minute sprint');
  const { settings, decks, statesById, history } = data;
  const learnOrder = cleanLearnOrder(settings.learnOrder);
  const learn = [], reviews = [], fresh = [], later = [...waiting];
  const steps = new Map();
  for (const item of queue) {
    if (item.kind === 'learn') {
      // Normal Review may look ahead. A short session should never force a future repeat.
      // In "after" mode takeNext already defers waiting steps until the queue runs out.
      (item.due > now || learnOrder === 'after' ? later : learn).push(item);
    } else if (item.kind === 'review') reviews.push(item);
    else {
      fresh.push(item);
      const id = item.card.deckId;
      if (!steps.has(id)) {
        const options = deckSchedulerOptions(settings, effectiveDeck(decks, id));
        steps.set(id, options.learningSteps.filter(sameDayStep).length);
      }
    }
  }
  later.sort((a, b) => a.due - b.due);
  const ranked = rankedReviews(reviews, statesById, exam?.gain, personalW20(settings), now);
  const ordered = learn.concat(ranked, fresh);
  return {
    queue: ordered, waiting: later, learnOrder, steps,
    sprint: { endsAt: Math.min(dayEnd(now), now + minutes * MINUTE), cardMs: typicalCardMs(history, now) }
  };
}

// Call once after a successful rating, using the whole question-to-rating time.
// Keep the previous sprint on the undo entry. An interruption uses wall time but
// shouldn't teach the estimator that every answer takes a minute.
export function ratedSprint(sprint, elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 2000 || elapsedMs > 45000) return sprint;
  return { ...sprint, cardMs: Math.max(4000, Math.round((3 * sprint.cardMs + elapsedMs) / 4)) };
}

function cost(item, steps, pace) {
  return item.kind === 'new' ? sessionMs(0, 1, pace, steps.get(item.card.deckId)) : pace;
}

// Use before the first card and after each answer. Do not interrupt a card in progress.
// A stop never consumes an item. The caller can finish or continue with normal Review.
export function nextSprintCard({ queue, waiting, learnOrder, steps, sprint }, now = Date.now()) {
  if (!queue.length && !waiting.length) return { stop: 'complete' };
  const left = sprint.endsAt - now;
  if (left < sprint.cardMs) return { stop: 'time' };
  const due = waiting[0]?.due <= now;
  if (!queue.length && !due) return { stop: 'waiting' };
  // When no more new cards fit, a due repeat can still fit even in "after" mode.
  if (queue[0]?.kind === 'new' && cost(queue[0], steps, sprint.cardMs) > left) {
    return due ? { item: waiting.shift() } : { stop: 'time' };
  }
  return { item: takeNext(queue, waiting, now, learnOrder) };
}

// Estimate distinct cards, charging new cards for likely repeats. Simulate on copies
// so opening the chooser never takes a card out of the real session.
export function sprintEstimate(session, now = Date.now()) {
  const copy = { ...session, queue: [...session.queue], waiting: [...session.waiting] };
  let cards = 0, fresh = 0;
  for (;;) {
    const { item } = nextSprintCard(copy, now);
    if (!item) return { cards, fresh };
    cards++;
    if (item.kind === 'new') fresh++;
    now += cost(item, copy.steps, copy.sprint.cardMs);
  }
}
