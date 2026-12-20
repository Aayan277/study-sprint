// Local module worker. Return only the eligible formats, never a copy of
// the question and distractor indexes. The page groups tags in parallel.
import { prepareSteps, packKinds } from './test-options.js';

const cards = [];
self.onmessage = ({ data }) => {
  if (data) {
    for (const c of data) cards.push(c);
    return;
  }
  const steps = prepareSteps(cards, new Map());
  let step;
  do { step = steps.next(); } while (!step.done);
  const bytes = packKinds(step.value);
  self.postMessage(bytes, [bytes.buffer]);
};
