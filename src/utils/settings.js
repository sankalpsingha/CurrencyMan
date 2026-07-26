/**
 * The one place that reads and writes user settings.
 *
 * Every surface — content script, popup, options, welcome — needs the same
 * three things: load with defaults applied, write a patch, and stay in sync
 * when another surface writes. Without a shared facade that is four
 * implementations of the same logic, and the popup's existing habit of reading
 * once and never subscribing would be reproduced in each new page.
 *
 * Not in src/lib/ because it touches the browser storage API; the pure domain
 * logic it feeds lives in src/lib/domains.mjs.
 */

import browserAPI from './browser-polyfill.js';

/**
 * Defaults for every key. Also the key list: a key absent from storage means
 * "use the default", which is what keeps every new setting additive and makes
 * an upgrade from 1.4 a no-op.
 */
export const DEFAULTS = Object.freeze({
  targetCurrency: 'USD',
  domainMappings: {},

  // Converter scratchpad state, so reopening the popup resumes where you were.
  lastFromCurrency: null,
  lastToCurrency: null,
  recentCurrencies: [],

  // When and whether the card appears. See src/lib/trigger.mjs.
  triggerMode: 'always',
  triggerModifier: 'alt',
  disabledDomains: [],

  // 'system' | 'light' | 'dark'. Applies to every surface, including the card
  // injected into webpages. See src/lib/theme.mjs.
  theme: 'system',

  // Onboarding. `shownAt` guards the welcome tab from reopening; `completedAt`
  // additionally suppresses the popup's first-run banner.
  onboardingShownAt: null,
  onboardingCompletedAt: null
});

export const KEYS = Object.keys(DEFAULTS);

/**
 * The keys "Reset all settings" restores.
 *
 * Onboarding flags are excluded deliberately: clearing them would show a
 * first-run banner to someone who is plainly not a first-run user. The rate
 * cache is not a setting at all and has its own "Clear cached rates" button.
 */
export const RESETTABLE_KEYS = KEYS.filter(
  key => key !== 'onboardingShownAt' && key !== 'onboardingCompletedAt'
);

const storage = browserAPI.storage.local;

/** Read every setting, with defaults filled in. */
export async function readSettings() {
  const stored = await storage.get(KEYS);
  const settings = { ...DEFAULTS };

  for (const key of KEYS) {
    if (stored[key] !== undefined && stored[key] !== null) {
      settings[key] = stored[key];
    }
  }

  return settings;
}

/** Write a partial update. */
export function saveSettings(patch) {
  return storage.set(patch);
}

/**
 * Apply a storage.onChanged record onto a settings object.
 *
 * The `=== undefined` test matters: a removed key must fall back to its
 * default, not be skipped. The old content script guarded with
 * `if (changes.x && changes.x.newValue)`, which quietly left the page using the
 * previous value after a key was cleared.
 */
export function applyChanges(settings, changes) {
  let touched = false;

  for (const key of KEYS) {
    if (!(key in changes)) {
      continue;
    }
    const { newValue } = changes[key];
    settings[key] = newValue === undefined || newValue === null ? DEFAULTS[key] : newValue;
    touched = true;
  }

  return touched;
}

/**
 * Subscribe to setting changes.
 *
 * @param {(settings: object, changedKeys: string[]) => void} callback
 * @param {object} settings The object to keep up to date. Mutated in place so
 *        callers can hold a stable reference.
 * @returns {() => void} Unsubscribe.
 */
export function onSettingsChanged(callback, settings) {
  const listener = (changes, areaName) => {
    // The event fires for every storage area; this extension only writes local.
    if (areaName !== 'local') {
      return;
    }

    const changedKeys = KEYS.filter(key => key in changes);
    if (changedKeys.length === 0) {
      return;
    }

    if (settings) {
      applyChanges(settings, changes);
    }

    callback(settings, changedKeys);
  };

  browserAPI.storage.onChanged.addListener(listener);
  return () => browserAPI.storage.onChanged.removeListener(listener);
}

/**
 * Push a currency to the front of the recently-used list.
 * Pure enough to keep here; the cap exists so the picker's "Recent" section
 * stays a shortcut rather than becoming a second full list.
 */
export function withRecentCurrency(recent, code, limit = 5) {
  const list = Array.isArray(recent) ? recent : [];
  return [code, ...list.filter(entry => entry !== code)].slice(0, limit);
}
