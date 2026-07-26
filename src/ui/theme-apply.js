/**
 * Puts the resolved theme on an element as `data-theme`.
 *
 * Not in src/lib/ because it touches matchMedia and the DOM; the decision
 * itself is pure and lives in src/lib/theme.mjs.
 *
 * The attribute goes on `<html>` for the extension pages and on `.cm-card`
 * inside the shadow root for the injected card. tokens.css keys its overrides
 * off a bare `[data-theme]` selector so one rule serves both.
 */

import { resolveTheme } from '../lib/theme.mjs';

function prefersDark() {
  return typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * @param {string} setting One of THEME_SETTINGS.
 * @param {HTMLElement} [root]
 */
export function applyTheme(setting, root = document.documentElement) {
  root.dataset.theme = resolveTheme(setting, prefersDark());
}

/**
 * Keep `root` in step with the OS while the setting is 'system'.
 *
 * The setting is read on demand rather than captured, so a caller can change
 * it without re-subscribing.
 *
 * @param {() => string} getSetting
 * @param {HTMLElement} [root]
 * @returns {() => void} Unsubscribe.
 */
export function watchTheme(getSetting, root = document.documentElement) {
  if (typeof matchMedia !== 'function') {
    return () => {};
  }

  const query = matchMedia('(prefers-color-scheme: dark)');
  const listener = () => applyTheme(getSetting(), root);

  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
