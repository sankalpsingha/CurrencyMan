// Background service worker for CurrencyMan.
//
// This is the only place that talks to the network. Content scripts and
// extension pages ask for rates over runtime messaging rather than fetching
// directly. For the content script that is a hard requirement — a cross-origin
// fetch made from a content script is subject to the host page's CSP and fails
// outright on sites that lock down connect-src. For the popup it is a
// correctness requirement: cacheRates() is a read-modify-write on a single
// storage key, so a second writer racing this one would silently drop a whole
// rate table.
import browserAPI from '../utils/browser-polyfill.js';
import {
  convertAmount,
  forceRefresh,
  getCacheStatus,
  prefetchRates,
  resolveRate
} from '../lib/rates.mjs';

const DEFAULT_SETTINGS = {
  targetCurrency: 'USD',
  domainMappings: {}
};

const storage = browserAPI.storage.local;

/**
 * Mark development builds on the toolbar icon, so a dev build sitting next to a
 * store install of the same extension is obvious at a glance. Statically false
 * in production builds, so this is dropped by the minifier.
 */
function markDevBuild() {
  if (!__DEV_BUILD__ || !browserAPI.action) {
    return;
  }

  Promise.resolve(browserAPI.action.setBadgeText({ text: 'DEV' }))
    .then(() => browserAPI.action.setBadgeBackgroundColor({ color: '#d93025' }))
    .catch(() => { /* badge is cosmetic; never let it break startup */ });
}

markDevBuild();

function seedDefaults() {
  return storage.get(['targetCurrency', 'domainMappings']).then(result => {
    const settings = {};

    if (!result.targetCurrency) {
      settings.targetCurrency = DEFAULT_SETTINGS.targetCurrency;
    }

    if (!result.domainMappings) {
      settings.domainMappings = DEFAULT_SETTINGS.domainMappings;
    }

    if (Object.keys(settings).length > 0) {
      return storage.set(settings);
    }

    return undefined;
  });
}

/**
 * Open the welcome page, once ever.
 *
 * The stored timestamp is not redundant with `reason === 'install'`: reloading
 * an unpacked extension from chrome://extensions fires onInstalled with
 * reason 'install' *every time*, so without this guard every development
 * rebuild would open another tab.
 */
async function maybeOpenWelcome() {
  const { onboardingShownAt } = await storage.get(['onboardingShownAt']);
  if (onboardingShownAt) {
    return;
  }

  await storage.set({ onboardingShownAt: Date.now() });

  if (browserAPI.tabs && browserAPI.tabs.create) {
    await browserAPI.tabs.create({ url: browserAPI.runtime.getURL('welcome.html') });
  }
}

browserAPI.runtime.onInstalled.addListener(details => {
  const seeded = seedDefaults();

  if (!details || details.reason === 'install') {
    seeded
      .then(maybeOpenWelcome)
      .catch(error => console.error('CurrencyMan: could not open the welcome page', error));
    return;
  }

  if (details.reason === 'update') {
    // Someone upgrading has been using the extension for a while. Mark the tour
    // as done so they get neither the welcome tab nor the popup's first-run
    // banner suggesting a tour they do not need.
    const now = Date.now();
    seeded
      .then(() => storage.get(['onboardingShownAt']))
      .then(({ onboardingShownAt }) => {
        if (!onboardingShownAt) {
          return storage.set({ onboardingShownAt: now, onboardingCompletedAt: now });
        }
        return undefined;
      })
      .catch(error => console.error('CurrencyMan: could not record onboarding state', error));
  }
});

const handlers = {
  /** Content script: convert one amount. */
  async convertCurrency({ fromCurrency, toCurrency, amount }) {
    const { value, rate, staleSince } = await convertAmount(storage, fromCurrency, toCurrency, amount);
    return { result: value, rate, staleSince };
  },

  /**
   * Extension pages: the rate on its own.
   *
   * The popup multiplies locally on every keystroke, so it needs one of these
   * per currency pair rather than one per character typed.
   */
  async getRate({ from, to }) {
    const { rate, staleSince } = await resolveRate(storage, from, to);
    const { fetchedAt } = await getCacheStatus(storage, from);
    return { rate, staleSince, fetchedAt };
  },

  /** An explicit "Refresh rates" action, which must fetch even when fresh. */
  async refreshRates({ base }) {
    return forceRefresh(storage, base);
  }
};

browserAPI.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const handler = request && handlers[request.action];

  // Returning anything truthy tells Chrome to keep the message port open, so
  // unhandled messages must return false rather than a promise.
  if (!handler) {
    return false;
  }

  handler(request)
    .then(payload => sendResponse({ success: true, ...payload }))
    .catch(error => {
      console.error(`CurrencyMan: ${request.action} failed`, error);
      sendResponse({ success: false, error: error.message });
    });

  return true;
});

// Warm the cache whenever the user picks a new target currency. The event fires
// for every storage area, and this extension only ever writes to `local`.
browserAPI.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }

  if (changes.targetCurrency && changes.targetCurrency.newValue) {
    prefetchRates(storage, changes.targetCurrency.newValue).catch(error => {
      console.error('CurrencyMan: prefetch failed', error);
    });
  }
});
