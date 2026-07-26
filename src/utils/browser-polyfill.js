/**
 * Unified promise-based extension API for Chrome and Firefox.
 *
 * Firefox's `browser` namespace is already promise-based, so it is used as-is.
 * For Chrome a small facade is built over the callback forms, which every
 * Manifest V3 version still accepts. The facade is a new object: the previous
 * implementation spread `chrome` and then assigned to `api.storage.local`,
 * which mutated the real `chrome` namespace in place.
 */

/* global browser */

function promisify(method, thisArg) {
  return (...args) => new Promise((resolve, reject) => {
    method.call(thisArg, ...args, result => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve(result);
    });
  });
}

function buildChromeFacade() {
  const local = chrome.storage.local;

  return {
    storage: {
      local: {
        get: promisify(local.get, local),
        set: promisify(local.set, local),
        remove: promisify(local.remove, local)
      },
      onChanged: chrome.storage.onChanged
    },
    runtime: {
      sendMessage: promisify(chrome.runtime.sendMessage, chrome.runtime),
      onMessage: chrome.runtime.onMessage,
      onInstalled: chrome.runtime.onInstalled,
      // Synchronous in both browsers. Wrapping these in promisify would append
      // a callback argument that Chrome ignores and then return a promise that
      // never settles.
      getURL: chrome.runtime.getURL.bind(chrome.runtime),
      getManifest: chrome.runtime.getManifest.bind(chrome.runtime),
      openOptionsPage: chrome.runtime.openOptionsPage
        ? promisify(chrome.runtime.openOptionsPage, chrome.runtime)
        : undefined
    },
    tabs: chrome.tabs && {
      query: promisify(chrome.tabs.query, chrome.tabs),
      create: promisify(chrome.tabs.create, chrome.tabs)
    },
    // Querying a permission needs no manifest permission of its own. Used to
    // tell a Firefox user that host access is still pending rather than showing
    // them a generic network error.
    permissions: chrome.permissions && {
      contains: promisify(chrome.permissions.contains, chrome.permissions)
    },
    action: chrome.action
  };
}

function getBrowserAPI() {
  if (typeof browser !== 'undefined' && browser.storage) {
    return browser;
  }

  if (typeof chrome !== 'undefined' && chrome.storage) {
    return buildChromeFacade();
  }

  // Outside an extension context (unit tests, plain page loads) fall back to a
  // no-op implementation so imports do not throw.
  const noop = () => Promise.resolve();
  const noopEvent = { addListener: () => {}, removeListener: () => {} };

  return {
    storage: {
      local: { get: () => Promise.resolve({}), set: noop, remove: noop },
      onChanged: noopEvent
    },
    runtime: {
      sendMessage: noop,
      onMessage: noopEvent,
      onInstalled: noopEvent,
      getURL: path => path,
      getManifest: () => ({ version: '0.0.0' }),
      openOptionsPage: noop
    },
    tabs: { query: () => Promise.resolve([]), create: noop },
    permissions: { contains: () => Promise.resolve(true) },
    action: { setBadgeText: noop, setBadgeBackgroundColor: noop, setTitle: noop }
  };
}

export default getBrowserAPI();
