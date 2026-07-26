/**
 * Which colour scheme to actually render.
 *
 * Pure module: no DOM, no browser APIs. The caller supplies the OS preference
 * (from `matchMedia`) rather than this module reading it, which is what lets
 * one function serve the extension pages and the content script alike — and
 * what makes it testable at all.
 */

export const THEME_SETTINGS = ['system', 'light', 'dark'];

/**
 * @param {string} setting One of THEME_SETTINGS. Anything else is treated as
 *        'system', so a value written by a future version — or a corrupted one
 *        — falls back to something usable rather than an unstyled page.
 * @param {boolean} prefersDark The OS preference.
 * @returns {'light'|'dark'}
 */
export function resolveTheme(setting, prefersDark) {
  if (setting === 'dark' || setting === 'light') {
    return setting;
  }
  return prefersDark ? 'dark' : 'light';
}
