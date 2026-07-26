/**
 * When the injected card should appear.
 *
 * Pure module: no DOM, no browser APIs. Takes the few fields it needs off an
 * event object rather than the event itself, so the tests can pass plain
 * objects.
 *
 * The card used to appear on every selection that parsed, with no way to calm
 * it down. These predicates back the three trigger modes and are deliberately
 * cheap, because `shouldTrigger` runs on every mouseup on every page.
 */

export const TRIGGER_MODES = ['always', 'modifier', 'hotkey'];
export const TRIGGER_MODIFIERS = ['alt', 'ctrl', 'shift', 'meta'];

/** The fixed hotkey for `hotkey` mode: Alt+Shift+C. */
export const HOTKEY_LABEL = 'Alt+Shift+C';

/**
 * Should a completed selection open the card?
 *
 * @param {{altKey?: boolean, ctrlKey?: boolean, shiftKey?: boolean, metaKey?: boolean}} event
 * @param {{triggerMode?: string, triggerModifier?: string}} settings
 */
export function shouldTrigger(event, settings = {}) {
  const mode = settings.triggerMode || 'always';

  // In hotkey mode the pointer never opens anything; only isHotkey does.
  if (mode === 'hotkey') {
    return false;
  }

  if (mode === 'modifier') {
    const modifier = TRIGGER_MODIFIERS.includes(settings.triggerModifier)
      ? settings.triggerModifier
      : 'alt';
    return Boolean(event && event[`${modifier}Key`]);
  }

  return true;
}

/**
 * Is this keydown the "convert the selection now" hotkey?
 *
 * Implemented in the content script rather than as a `commands` manifest entry:
 * `commands` cannot reach a content script directly, so it would mean a manifest
 * key plus a background-to-tab round trip to do exactly this. The cost is that
 * it only works where the content script runs, which is already true of the
 * whole feature.
 *
 * `event.code` is checked first so the binding survives non-QWERTY layouts,
 * with `event.key` as the fallback.
 *
 * @param {{code?: string, key?: string, altKey?: boolean, ctrlKey?: boolean,
 *          shiftKey?: boolean, metaKey?: boolean}} event
 * @param {{triggerMode?: string}} settings
 */
export function isHotkey(event, settings = {}) {
  if (!event || settings.triggerMode !== 'hotkey') {
    return false;
  }

  // Exact match on the modifiers: Ctrl+Alt+Shift+C must not fire this.
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) {
    return false;
  }

  return event.code === 'KeyC' || event.key === 'c' || event.key === 'C';
}
