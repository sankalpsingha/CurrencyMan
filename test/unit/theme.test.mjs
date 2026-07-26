import assert from 'node:assert/strict';
import { THEME_SETTINGS, resolveTheme } from '../../src/lib/theme.mjs';

describe('resolveTheme', function () {
  it('follows the OS in system mode', function () {
    assert.equal(resolveTheme('system', true), 'dark');
    assert.equal(resolveTheme('system', false), 'light');
  });

  it('ignores the OS when a theme is forced', function () {
    assert.equal(resolveTheme('dark', false), 'dark');
    assert.equal(resolveTheme('dark', true), 'dark');
    assert.equal(resolveTheme('light', true), 'light');
    assert.equal(resolveTheme('light', false), 'light');
  });

  // A value written by a future version, or a corrupted one, must not brick
  // the UI — falling back to the OS preference is always a usable answer.
  it('treats anything unrecognised as system', function () {
    assert.equal(resolveTheme(undefined, true), 'dark');
    assert.equal(resolveTheme(null, false), 'light');
    assert.equal(resolveTheme('sepia', true), 'dark');
  });

  it('offers exactly the three settings the UI renders', function () {
    assert.deepEqual(THEME_SETTINGS, ['system', 'light', 'dark']);
  });
});
