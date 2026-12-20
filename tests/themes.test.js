// cleanTheme: what a saved theme becomes, including the style (ui: 'original' or 'modern').
// Run with: node --test tests/themes.test.js
import test from 'node:test';
import assert from 'node:assert/strict';

// themes.js looks at the page's colour scheme when it loads; give it a stand-in so it can load in Node.
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const { cleanTheme, cleanUi, UIS, SKINS } = await import('../js/themes.js');

test('a theme with no style is Original (themes saved before the styles existed)', () => {
  assert.deepEqual(cleanTheme({ skin: 'ocean', mode: 'light', oled: false }), { ui: 'original', skin: 'ocean', mode: 'light', oled: false });
  assert.equal(cleanTheme(null).ui, 'original');
  assert.equal(cleanTheme(undefined).ui, 'original');
});

test('modern is kept, a saved clinical (the style Modern replaced) becomes modern, anything else becomes original', () => {
  assert.equal(cleanTheme({ ui: 'modern' }).ui, 'modern');
  assert.equal(cleanTheme({ ui: 'clinical' }).ui, 'modern');
  assert.equal(cleanTheme({ ui: 'original' }).ui, 'original');
  for (const bad of ['Modern', 'Clinical', 'paper', '', 5, null, {}, ['modern'], ['clinical']]) assert.equal(cleanTheme({ ui: bad }).ui, 'original', String(bad));
});

test('the style does not change the other choices', () => {
  const t = cleanTheme({ ui: 'modern', skin: 'forest', mode: 'auto', oled: true });
  assert.deepEqual(t, { ui: 'modern', skin: 'forest', mode: 'auto', oled: true });
  assert.deepEqual(cleanTheme({ ui: 'clinical', skin: 'forest', mode: 'auto', oled: true }), t);
  // an old skin name still migrates, and a skin that was always dark stays dark, in either style
  assert.deepEqual(cleanTheme({ ui: 'modern', skin: 'neon', mode: 'light' }), { ui: 'modern', skin: 'violet', mode: 'dark', oled: false });
  assert.equal(cleanTheme({ ui: 'modern', skin: 'onyx' }).oled, true);
});

test('cleaning twice changes nothing', () => {
  for (const ui of ['original', 'modern', 'clinical', 'x']) {
    const once = cleanTheme({ ui, skin: 'rose', mode: 'light' });
    assert.deepEqual(cleanTheme(once), once);
  }
});

test('the two styles: Modern first, then Classic (id original); Clinical is gone but still read', () => {
  assert.deepEqual(UIS, [['modern', 'Modern'], ['original', 'Classic']]);
  assert.equal(cleanUi('modern'), 'modern');
  assert.equal(cleanUi('clinical'), 'modern');
  assert.equal(UIS.some(u => u[0] === 'clinical'), false);
  assert.equal(Object.keys(SKINS).join(), 'violet,ocean,forest,ember,rose');
});

test('a new install follows the device (auto); a saved light or dark choice is kept', async () => {
  const { DEFAULT_SETTINGS } = await import('../js/db.js');
  assert.equal(DEFAULT_SETTINGS.theme.mode, 'auto');
  assert.equal(cleanTheme(DEFAULT_SETTINGS.theme).mode, 'auto');
  assert.equal(cleanTheme(null).mode, 'auto');
  assert.equal(cleanTheme({ mode: 'junk' }).mode, 'auto');
  assert.equal(cleanTheme({ mode: 'dark' }).mode, 'dark');
  assert.equal(cleanTheme({ mode: 'light' }).mode, 'light');
  assert.equal(cleanTheme({ skin: 'neon' }).mode, 'dark');       // always-dark skins stay dark
});
