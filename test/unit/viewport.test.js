import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasFor, combinations, parseTheme, parseViewport } from '../../src/viewport.js';

test('parseViewport: presets, WxH, aliases and errors', () => {
  assert.deepEqual(parseViewport('desktop'), { name: 'desktop', width: 1280, height: 720, mobile: false });
  assert.equal(parseViewport('mobile').mobile, true);
  assert.deepEqual(parseViewport('1440x900'), { name: '1440x900', width: 1440, height: 900, mobile: false });
  assert.equal(parseViewport('375×667').mobile, true);
  assert.equal(parseViewport('celular').name, 'mobile');
  assert.throws(() => parseViewport('huge'), /use desktop/);
  assert.throws(() => parseViewport('100x100'), /out of range/);
});

test('parseTheme: light, dark, pt aliases, empty', () => {
  assert.equal(parseTheme('dark'), 'dark');
  assert.equal(parseTheme('escuro'), 'dark');
  assert.equal(parseTheme(undefined), null);
  assert.throws(() => parseTheme('blue'), /light or dark/);
});

test('canvasFor keeps even sizes and fits wide screens into 1280 columns', () => {
  assert.deepEqual(canvasFor({ width: 1280, height: 720 }, 1.5), { width: 1920, appHeight: 1080 });
  assert.deepEqual(canvasFor({ width: 1920, height: 1080 }, 1.5), { width: 1920, appHeight: 1080 });
  assert.equal(canvasFor({ width: 390, height: 844 }, 1.5).appHeight % 2, 0);
});

test('combinations multiplies viewports by themes', () => {
  assert.deepEqual(combinations('desktop,mobile', 'light,dark').length, 4);
  assert.deepEqual(combinations(undefined, undefined), [{ viewport: undefined, theme: undefined }]);
  assert.deepEqual(combinations('mobile', ''), [{ viewport: 'mobile', theme: undefined }]);
});
