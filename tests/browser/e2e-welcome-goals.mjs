// Exercise real first-run storage and the normal editors, including the handoff to Review.
import assert from 'node:assert/strict';
import { realChromium as chromium } from './pw.mjs';

const browser = await chromium.launch();
const errors = [];
const decks = p => p.evaluate(async () => (await import('./js/db.js')).getDecks());
try {
  for (const [goal, width, modern] of [[null, 1440, true], [null, 390, true], ['language', 375, true], ['school', 1200, false], ['personal', 320, true]]) {
    const p = await browser.newPage({ viewport: { width, height: 812 }, serviceWorkers: 'block', isMobile: width < 800, hasTouch: width < 800 });
    p.setDefaultTimeout(5000);
    p.on('pageerror', e => errors.push(e.message));
    const capture = async step => {
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), goal + ' overflow at ' + step);
      await p.waitForTimeout(350); // capture after the sheet animation
      await p.screenshot({ path: process.argv[2] + '/practice-' + step + '-' + (goal || 'general-' + width) + '.png' });
    };
    await p.goto('http://localhost:8123/');
    await p.waitForSelector('#wlNext');
    assert.equal(await p.getAttribute('html', 'data-ui'), 'modern', 'a new install starts in Modern');
    if (!modern) {          // this case checks Classic: switch to it
      await p.evaluate(async () => {
        const theme = { ui: 'original', skin: 'ocean', mode: 'dark', oled: false };
        localStorage.setItem('study-sprint-theme', JSON.stringify(theme));
        await (await import('./js/db.js')).setSetting('theme', theme);
      });
      await p.reload();
    }
    await p.click('#wlNext');
    const create = p.getByRole('button', { name: 'Create a deck', exact: true });
    assert.ok(await create.isVisible());
    if (goal) {
      await p.click('[data-goal=school]');
      await p.click('#wlCreate');
      await p.click('#deckCancel');
      await p.click('[data-goal=school]');
      assert.ok(await create.isVisible());
      assert.equal((await decks(p)).length, 0);
      await p.click('[data-goal=' + goal + ']');
    }
    await capture('goals');
    await p.click('#wlCreate');
    await p.waitForSelector('#deckName');
    assert.equal(await p.isVisible('#deckExam'), goal === 'school');
    assert.equal(await p.isVisible('#deckCourse'), goal === 'school');
    assert.equal(await p.isVisible('#deckTts'), goal === 'language');
    if (goal === 'language') {
      await p.selectOption('#deckTts', 'ja-JP');
      await p.check('#deckTypeIn');
    }
    await capture('new');
    await p.fill('#deckName', 'A & B');
    await p.press('#deckName', 'Enter');
    await p.waitForSelector('#wlCard');
    const saved = await decks(p);
    assert.equal(saved.length, 1);
    const [deck] = saved;
    assert.ok(!deck.examDate);
    assert.equal(deck.name, 'A & B');
    assert.equal(await p.isVisible('#wlReview'), false);
    await p.waitForSelector('#deckForm', { state: 'hidden' });
    await capture('first');
    if (goal === 'personal') {
      await p.click('a[href$="/paste"]');
      assert.equal(await p.inputValue('#deckSel'), deck.id);
    } else {
      if (goal === 'language') {
        assert.equal(deck.ttsLang, 'ja-JP');
        assert.equal(deck.typeAnswers, true);
      }
      await p.click('#wlCard');
      await p.fill('#acFront', 'one');
      await p.fill('#acBack', 'two');
      await p.click(modern ? '#acSave' : '#acForm button[type=submit], button[form=acForm][type=submit]');
      if (!modern) {
        await p.waitForFunction(() => !document.querySelector('#acFront').value);
        await p.click('#acDone');
      }
      await p.click('#wlReview');
      await p.waitForSelector(goal === 'language' ? '#typeIn' : '#showBtn');
      if (!goal) {
        await p.click('#showBtn');
        await p.click('.rate[data-rate="3"]');
        await p.waitForFunction(async () => (await (await import('./js/db.js')).getAll('reviewLog')).length === 1);
        await p.goto('http://localhost:8123/');
        await p.waitForSelector('.today-hero');
        assert.equal((await decks(p)).length, 1);
      }
    }
    await p.waitForFunction(async () => (await (await import('./js/db.js')).getSettings()).onboarded);
    assert.equal(await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')).length), goal === 'personal' ? 0 : 1);
    await p.close();
    console.log('PASS first deck and ' + (goal || 'general ' + width) + ' setup');
  }
  // If setup is interrupted between deck and card, Today must offer manual entry again.
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  p.setDefaultTimeout(6000);
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('http://localhost:8123/');
  await p.click('#wlNext');
  await p.click('#wlCreate');
  await p.fill('#deckName', 'Birds');
  await p.press('#deckName', 'Enter');
  await p.waitForSelector('#wlCard');
  const [deck] = await decks(p);
  await p.goto('http://localhost:8123/');
  await p.waitForSelector('#firstManual');
  assert.equal(await p.getAttribute('.empty-first a.btn', 'href'), '#/import/' + deck.id);
  await p.click('#firstManual');
  await p.fill('#acFront', 'Which bird can fly backwards?');
  await p.fill('#acBack', 'Hummingbird');
  await p.click('#acSave');
  await p.waitForSelector('.today-hero');
  const cards = await p.evaluate(async () => (await (await import('./js/db.js')).getAll('cards')));
  assert.deepEqual(cards.map(c => c.deckId), [deck.id]);
  await p.close();
  console.log('PASS interrupted setup resumes manual entry on Today');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
