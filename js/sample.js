// A small starter deck, added the first time the app opens so it isn't empty.
// Delete it whenever you like; it won't come back (unless you reset all data).

import * as db from './db.js';
import { NEW } from './queue.js';

export const SAMPLE_DECK = {
  name: 'Sample deck',
  course: '',
  color: '#3E63DD',
  cards: [
    ['Classical conditioning', 'Learning by pairing a neutral stimulus with one that already causes a response, until the neutral one causes it too (Pavlov’s dogs).'],
    ['Operant conditioning', 'Learning from consequences: behavior followed by reward becomes more likely, behavior followed by punishment less likely (Skinner).'],
    ['Negative reinforcement', 'Removing something unpleasant to make a behavior more likely. Not the same as punishment.'],
    ['Confirmation bias', 'Favoring information that supports what you already believe and ignoring what contradicts it.'],
    ['Working memory', 'Short-term mental workspace that holds and manipulates about 4 chunks of information at once.'],
    ['Cognitive dissonance', 'Discomfort from holding two conflicting beliefs, or acting against a belief, which pushes people to change one of them.'],
    ['Independent variable', 'The factor the researcher changes on purpose to see its effect.'],
    ['Dependent variable', 'The outcome that is measured to see if the independent variable had an effect.'],
    ['Placebo effect', 'Real improvement caused by believing you received a treatment, not by the treatment itself.'],
    ['Fundamental attribution error', 'Blaming other people’s behavior on their personality while underrating the situation they were in.'],
    ['Neuroplasticity', 'The brain’s ability to rewire itself by forming and pruning connections throughout life.'],
    ['Maslow’s hierarchy', 'Needs in order: physiological, safety, love and belonging, esteem, self-actualization.']
  ]
};

// Add the sample deck, unless a deck with the sample's id is already there (an edited copy is never overwritten).
// Fixed ids (not random), so the sample deck added on two devices is the same deck once they sync.
// Used by the first-run start and by the empty Today screen ("Try sample cards"), and by app.js for the first open.
export async function addSampleDeck() {
  const deckId = 'sample';
  if (await db.getDeck(deckId)) return false;
  const now = Date.now();
  await db.addDeckWithCards(
    { id: deckId, name: SAMPLE_DECK.name, course: SAMPLE_DECK.course, color: SAMPLE_DECK.color, created: now },
    // created + i keeps the cards in their original order.
    SAMPLE_DECK.cards.map(([front, back], i) => ({ id: `sample-${i}`, deckId, front, back, tags: [], created: now + i })),
    { at: 1 }
  );
  await db.setSetting('seeded', true);
  return true;
}

// Can studying "all decks" leave the sample deck out? Only while it is still just the sample, and there are cards of your own.
// It stays in once it has been studied, i.e. more of its cards were answered than the welcome screen has you try, so nobody loses
// those reviews. It also stays in once it has been made someone's own: renamed, given an exam date, moved into another deck or given a
// subdeck, or with a card added, edited, tagged or flagged. (The second name is what it was called until November 2026.)
// (what else you can add to a card, besides its text and tags)
const EXTRAS = ['frontImage', 'backImage', 'frontSounds', 'backSounds', 'noteExtra', 'acceptAnswers', 'flag'];
export const GUIDE_CARDS = 3;      // cards in the welcome screen's walk-through (onboarding.js)
export function sampleLeftOut(decks, cards, statesById) {
  const deck = decks.find(d => d.id === 'sample');
  if (!deck || ![SAMPLE_DECK.name, 'Intro to Psychology (sample)'].includes(deck.name) || deck.examDate || deck.parentId || decks.some(d => d.parentId === 'sample')) return false;
  let own = false, answered = 0;
  for (const c of cards) {
    if (c.deckId !== 'sample') { own ||= !c.suspended; continue; }
    const text = SAMPLE_DECK.cards[/^sample-\d+$/.test(c.id) ? c.id.slice(7) : -1];
    if (!text || c.front !== text[0] || c.back !== text[1] || c.tags?.length || typeof c.typeIn === 'boolean' || EXTRAS.some(k => Array.isArray(c[k]) ? c[k].length : c[k])) return false;
    const st = statesById.get(c.id);
    if (st && st.state !== NEW) answered++;
  }
  return own && answered <= GUIDE_CARDS;
}
