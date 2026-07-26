import assert from 'node:assert/strict';
import { isHotkey, shouldTrigger } from '../../src/lib/trigger.mjs';

/** A minimal stand-in for the modifier fields of a real event. */
function event(modifiers = {}, rest = {}) {
  return {
    altKey: false, ctrlKey: false, shiftKey: false, metaKey: false,
    ...modifiers,
    ...rest
  };
}

describe('shouldTrigger', function () {
  it('always fires in the default mode', function () {
    assert.equal(shouldTrigger(event(), { triggerMode: 'always' }), true);
    assert.equal(shouldTrigger(event()), true, 'missing settings should behave as "always"');
  });

  it('requires the configured modifier in modifier mode', function () {
    const settings = { triggerMode: 'modifier', triggerModifier: 'alt' };
    assert.equal(shouldTrigger(event({ altKey: true }), settings), true);
    assert.equal(shouldTrigger(event(), settings), false);
    assert.equal(shouldTrigger(event({ ctrlKey: true }), settings), false);
  });

  it('supports each modifier', function () {
    for (const modifier of ['alt', 'ctrl', 'shift', 'meta']) {
      const settings = { triggerMode: 'modifier', triggerModifier: modifier };
      assert.equal(shouldTrigger(event({ [`${modifier}Key`]: true }), settings), true, modifier);
      assert.equal(shouldTrigger(event(), settings), false, modifier);
    }
  });

  it('falls back to alt for an unknown modifier', function () {
    const settings = { triggerMode: 'modifier', triggerModifier: 'hyper' };
    assert.equal(shouldTrigger(event({ altKey: true }), settings), true);
    assert.equal(shouldTrigger(event({ shiftKey: true }), settings), false);
  });

  // In hotkey mode the pointer must be inert, or the mode would do nothing.
  it('never fires from a pointer event in hotkey mode', function () {
    const settings = { triggerMode: 'hotkey' };
    assert.equal(shouldTrigger(event(), settings), false);
    assert.equal(shouldTrigger(event({ altKey: true, shiftKey: true }), settings), false);
  });
});

describe('isHotkey', function () {
  const settings = { triggerMode: 'hotkey' };
  const combo = rest => event({ altKey: true, shiftKey: true }, rest);

  it('matches Alt+Shift+C by code', function () {
    assert.equal(isHotkey(combo({ code: 'KeyC' }), settings), true);
  });

  it('matches by key when code is unavailable', function () {
    assert.equal(isHotkey(combo({ key: 'c' }), settings), true);
    assert.equal(isHotkey(combo({ key: 'C' }), settings), true);
  });

  it('requires exactly Alt and Shift', function () {
    assert.equal(isHotkey(event({ altKey: true, shiftKey: true, ctrlKey: true }, { code: 'KeyC' }), settings), false);
    assert.equal(isHotkey(event({ altKey: true, shiftKey: true, metaKey: true }, { code: 'KeyC' }), settings), false);
    assert.equal(isHotkey(event({ altKey: true }, { code: 'KeyC' }), settings), false);
    assert.equal(isHotkey(event({ shiftKey: true }, { code: 'KeyC' }), settings), false);
  });

  it('ignores other keys', function () {
    assert.equal(isHotkey(combo({ code: 'KeyD' }), settings), false);
  });

  it('is inert outside hotkey mode', function () {
    assert.equal(isHotkey(combo({ code: 'KeyC' }), { triggerMode: 'always' }), false);
    assert.equal(isHotkey(combo({ code: 'KeyC' }), {}), false);
  });

  it('tolerates a missing event', function () {
    assert.equal(isHotkey(null, settings), false);
  });
});
