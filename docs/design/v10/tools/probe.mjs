// Targeted computed values: layout widths/gaps, dialog, focus ring, hover, reduced motion, Animations-off, font axis use.
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:4173/';
const browser = await chromium.launch();
const pick = (page, sels, props) => page.evaluate(([sels, props]) => sels.map(s => {
  const el = document.querySelector(s); if (!el) return [s, 'MISSING'];
  const cs = getComputedStyle(el), r = el.getBoundingClientRect();
  return [s, `${Math.round(r.width)}x${Math.round(r.height)} @${Math.round(r.x)},${Math.round(r.y)}`, Object.fromEntries(props.map(p => [p, cs.getPropertyValue(p)]))];
}), [sels, props]);
const L = ['padding', 'margin', 'gap', 'row-gap', 'column-gap', 'grid-template-columns', 'max-width', 'width', 'height', 'background-color', 'border-radius', 'box-shadow', 'border-top', 'position', 'top', 'z-index'];
async function open(hash, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.w || 1440, height: opts.h || 900 }, reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  await page.goto(BASE + (hash ? '#' + hash : ''));
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300);
  return { ctx, page };
}
const show = (label, v) => console.log('\n## ' + label + '\n' + JSON.stringify(v, null, 0).replaceAll('],[', '],\n['));
{
  const { ctx, page } = await open('');
  show('today layout', await pick(page, ['body', 'nav', 'aside', 'article', 'article > header', 'article > header h1', 'article > header p', '.grid', '.panel.hero', '.panel.progress', '.panel.decks', '.panel.decks .title', '.row.head', '#rows .row:not(.head)', '.forecast', '.week', '.ring'], L));
  // hover on primary and on a deck row, focus ring by keyboard
  const before = await pick(page, ['header .primary', 'header .outline', '#rows .row:not(.head)', 'aside button:not(.active)'], ['background-image', 'background-color', 'box-shadow', 'transform', 'color', 'filter', 'border-color']);
  await page.hover('header .primary'); await page.waitForTimeout(250);
  const hp = await pick(page, ['header .primary'], ['background-image', 'box-shadow', 'transform', 'filter']);
  await page.hover('header .outline'); await page.waitForTimeout(250);
  const ho = await pick(page, ['header .outline'], ['background-image', 'background-color', 'box-shadow', 'transform', 'border-color', 'color']);
  await page.hover('#rows .row:not(.head)'); await page.waitForTimeout(250);
  const hr = await pick(page, ['#rows .row:not(.head)'], ['background-color', 'background-image', 'box-shadow']);
  await page.hover('aside button:nth-of-type(2)'); await page.waitForTimeout(250);
  const hn = await pick(page, ['aside button:nth-of-type(2)'], ['background-color', 'color', 'box-shadow']);
  show('hover before', before); show('hover primary', hp); show('hover outline', ho); show('hover row', hr); show('hover nav', hn);
  await page.mouse.move(0, 0);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  show('focus-visible (2nd tab stop)', await page.evaluate(() => { const el = document.activeElement, cs = getComputedStyle(el); return [el.outerHTML.slice(0, 80), cs.outline, cs.outlineOffset, cs.boxShadow]; }));
  // font weight axis: does 700 use the wght axis or synthetic bold?
  show('font weight test', await page.evaluate(() => {
    const t = document.createElement('span'); t.textContent = 'Which organelle produces most ATP'; t.style.cssText = 'font-family:DM;font-size:40px;position:absolute;white-space:nowrap'; document.body.append(t);
    const w = (fw, syn) => { t.style.fontWeight = fw; t.style.fontSynthesis = syn; return t.getBoundingClientRect().width.toFixed(1); };
    const res = { w400: w('400', 'auto'), w700: w('700', 'auto'), w700nosyn: w('700', 'none'), w610: w('610', 'none'), w900nosyn: w('900', 'none'), w100: w('100', 'none') };
    t.style.fontWeight = '400'; t.style.fontVariationSettings = "'wght' 700"; res.var700 = t.getBoundingClientRect().width.toFixed(1);
    t.style.fontVariationSettings = 'normal'; t.style.fontSize = '12px'; t.style.fontOpticalSizing = 'auto'; res.opsz12 = t.getBoundingClientRect().width.toFixed(2); t.style.fontOpticalSizing = 'none'; res.opsz12none = t.getBoundingClientRect().width.toFixed(2);
    t.remove(); res.faces = [...document.fonts].map(f => [f.family, f.weight, f.style, f.status]); return res;
  }));
  await ctx.close();
}
{
  const { ctx, page } = await open('deck');
  show('deck layout', await pick(page, ['.grid.desk', '.panel.shelf', '.panel.shelf .title', '#cardlist .item9', '.panel.box', '.totals'], L));
  await ctx.close();
}
{
  const { ctx, page } = await open('decks');
  show('decks layout', await pick(page, ['.panel.library', '.libtop', 'details.group summary', '.deckline.caption', '.deckline.row', '.deckline.row.child', '.actions9', '.actions9 button'], L));
  await ctx.close();
}
{
  const { ctx, page } = await open('editor');
  show('dialog', await pick(page, ['dialog', 'dialog > .flex', 'dialog h2', '.editor .columns', '.live', 'textarea#front', 'select#format'], [...L, 'border', 'color', 'font-size', 'font-weight']));
  show('dialog backdrop', await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('dialog'), '::backdrop'); return [cs.backgroundColor, cs.backdropFilter, cs.background]; }));
  await page.focus('textarea#front');
  show('input focus', await pick(page, ['textarea#front'], ['outline', 'outline-offset', 'border', 'box-shadow', 'background-color']));
  await ctx.close();
}
for (const reduce of [false, true]) {
  const { ctx, page } = await open('review', { reduce });
  show('review layout reduce=' + reduce, await pick(page, ['body', 'article', '.reviewNav', '.meter', '.meter .steps', '.reader', '.tools', '.reading', '.pane.prompt', '.controls', '.flip', '.flip kbd'], [...L, 'animation-name']));
  await page.keyboard.press('Space'); await page.waitForTimeout(50);
  show('answer reduce=' + reduce, await pick(page, ['.solution .copy', '.controls', '.grade', '.grade.g2', '.grade kbd', '.gradeIcon'], ['animation-name', 'animation-duration', 'gap', 'grid-template-columns', 'height', 'width', 'transition', 'background-image', 'border-top', 'box-shadow', 'pointer-events']));
  await page.mouse.move(700, 830); await page.waitForTimeout(250);
  show('grade hover after pointer move', await pick(page, ['.grade.g2'], ['background-image', 'background-color', 'border-top', 'box-shadow', 'transform']));
  await ctx.close();
}
{
  const { ctx, page } = await open('review');
  await page.evaluate(() => save('motion', false));
  show('animations off (.still)', await page.evaluate(() => [document.body.className, getComputedStyle(document.querySelector('.flip')).transition, getComputedStyle(document.querySelector('.front .copy')).animationName]));
  await page.evaluate(() => save('motion', true)); await ctx.close();
}
{
  const { ctx, page } = await open('settings');
  show('settings', await pick(page, ['.columns', '.panel.box', '.panel.box h2', 'label.option', 'label.option small', 'input[role=switch]', 'input[role=switch]:checked', 'details summary'], [...L, 'font-size', 'font-weight', 'color', 'appearance']));
  await page.evaluate(() => save('theme', 1));
  show('OLED black theme', await page.evaluate(() => [document.body.className, getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).backgroundImage, getComputedStyle(document.querySelector('nav')).backgroundColor, getComputedStyle(document.querySelector('.panel')).backgroundImage, getComputedStyle(document.querySelector('.panel')).borderTopColor]));
  await page.evaluate(() => save('large', true));
  await page.evaluate(() => save('theme', 0)); await page.evaluate(() => save('large', false));
  await ctx.close();
}
{
  const { ctx, page } = await open('review');
  await page.evaluate(() => save('large', true)); await page.goto(BASE + '#review'); await page.waitForTimeout(300);
  show('large card text', await pick(page, ['.pane.prompt h1'], ['font-size', 'line-height']));
  await page.evaluate(() => save('large', false)); await ctx.close();
}
{
  const { ctx, page } = await open('stats');
  show('stats layout', await pick(page, ['header .switcher', '.tiles', '.panel.metric', '.panel.insight', '.grid.analytics', '.heat', '.heat b', '.donut', '.chart'], L));
  await ctx.close();
}
{
  const { ctx, page } = await open('play');
  show('play layout', await pick(page, ['.modes', '.mode0', '.illustration', '.setup', '.playFields', '.setup .title .primary'], [...L, 'color', 'background-image']));
  await ctx.close();
}
await browser.close();
