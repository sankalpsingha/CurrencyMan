// Content script: watches text selections and shows the conversion card.
//
// Orchestration only. Parsing lives in src/lib/parser.mjs, wording in
// src/lib/conversion-view.mjs, placement maths in src/lib/position.mjs, and all
// networking in the background worker — a cross-origin fetch made from here
// would be subject to the host page's CSP and fails outright on sites that lock
// down connect-src.
import browserAPI from '../utils/browser-polyfill.js';
import { DEFAULTS, applyChanges, saveSettings } from '../utils/settings.js';
import { parseCurrencyFromText } from '../lib/parser.mjs';
import { isAmbiguousSymbol } from '../lib/currencies.mjs';
import { isDomainDisabled, findMappingDomain } from '../lib/domains.mjs';
import { isHotkey, shouldTrigger } from '../lib/trigger.mjs';
import { resolveTheme } from '../lib/theme.mjs';
import { buildConversionView, buildErrorView } from '../lib/conversion-view.mjs';
import { createCard } from './card.js';
import { readSelection } from './selection.js';

const settings = { ...DEFAULTS };
const currentDomain = window.location.hostname;

// Recomputed whenever settings change rather than per event: this is the first
// gate on a handler that runs on every mouseup on every page.
let disabledHere = false;

// The card currently on screen, plus the controller that detaches all of its
// listeners at once. One reference is what stops each selection leaking another
// document-level handler.
let active = null;

function init() {
  // Listeners are attached before settings load, deliberately: a rejected
  // storage read used to leave the page with no selection handler at all and
  // nothing to say why. The defaults above are perfectly usable.
  document.addEventListener('mouseup', handlePointerSelection);
  document.addEventListener('keydown', handleHotkey, true);

  browserAPI.storage.local.get(Object.keys(DEFAULTS)).then(stored => {
    for (const key of Object.keys(DEFAULTS)) {
      if (stored[key] !== undefined && stored[key] !== null) {
        settings[key] = stored[key];
      }
    }
    refreshDerived();
  }).catch(error => {
    console.error('CurrencyMan: could not read settings, using defaults', error);
  });

  // Follow the OS while the setting is 'system'.
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (active) {
        active.card.setTheme(effectiveTheme());
      }
    });
  }

  browserAPI.storage.onChanged.addListener((changes, areaName) => {
    // The event fires for every storage area; this extension only writes local.
    if (areaName !== 'local') {
      return;
    }

    if (applyChanges(settings, changes)) {
      refreshDerived();
      if (disabledHere) {
        dismiss();
      }
    }
  });
}

function refreshDerived() {
  disabledHere = isDomainDisabled(currentDomain, settings.disabledDomains);

  // A card already on screen should re-theme in place rather than waiting for
  // the next selection.
  if (active) {
    active.card.setTheme(effectiveTheme());
  }
}

/** The scheme the card should render in right now. */
function effectiveTheme() {
  const prefersDark = typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches;
  return resolveTheme(settings.theme, prefersDark);
}

/* Triggering ---------------------------------------------------------- */

/**
 * Did this event come from the card's own UI?
 *
 * `mouseup` fires *before* `click`, so without this guard pressing any control
 * on the card tore it down and rebuilt it from the still-live page selection
 * before that control's click handler could run. Every button in the action row
 * — close, Copy, Set default, Off here — was unreachable by mouse, and closing
 * looked like the card reopening itself.
 *
 * `containsEvent` walks the composed path rather than calling `contains`, which
 * reports false for an event retargeted out of the shadow root.
 */
function isInsideCard(event) {
  return Boolean(active) && active.card.containsEvent(event);
}

function handlePointerSelection(event) {
  if (isInsideCard(event)) {
    return;
  }

  dismiss();

  if (disabledHere || !shouldTrigger(event, settings)) {
    return;
  }

  convertSelection();
}

function handleHotkey(event) {
  if (disabledHere || isInsideCard(event) || !isHotkey(event, settings)) {
    return;
  }

  event.preventDefault();
  dismiss();
  convertSelection({ focus: true });
}

function convertSelection({ focus = false } = {}) {
  const selection = readSelection();
  if (!selection) {
    return;
  }

  const mappingDomain = findMappingDomain(currentDomain, settings.domainMappings);
  const preferredCurrency = mappingDomain ? settings.domainMappings[mappingDomain] : undefined;

  const currencyInfo = parseCurrencyFromText(selection.text, { preferredCurrency });
  if (!currencyInfo) {
    return;
  }

  // Only report the mapping when it actually changed the outcome — i.e. the
  // symbol was ambiguous and the mapping picked the winner.
  const usedMapping = Boolean(preferredCurrency) &&
    currencyInfo.currencyCode === preferredCurrency &&
    isAmbiguousSymbol(currencyInfo.symbol);

  showCard(currencyInfo, selection, usedMapping ? mappingDomain : null, focus);
}

/* Card lifecycle ------------------------------------------------------ */

function dismiss() {
  if (!active) {
    return;
  }

  const { controller, card, restoreFocus } = active;
  active = null;

  controller.abort();
  card.destroy();

  if (restoreFocus && restoreFocus.isConnected) {
    restoreFocus.focus();
  }
}

function showCard(currencyInfo, selection, mappingDomain, focusOnOpen) {
  const { currencyCode: fromCurrency, value: amount } = currencyInfo;

  const controller = new AbortController();
  const { signal } = controller;

  // Target for this card only, until the page is reloaded. A deliberate
  // "Set default" writes it through to storage.
  let sessionTarget = settings.targetCurrency;
  let switched = false;
  let requestSeq = 0;
  let failures = 0;

  const card = createCard({
    getAnchorRect: selection.getRect,
    rtl: selection.rtl,
    handlers: {
      close: dismiss,
      copy: copyResult,
      targetChange: code => {
        sessionTarget = code;
        switched = true;
        request();
      },
      setDefault: () => {
        saveSettings({ targetCurrency: sessionTarget })
          .catch(error => console.error('CurrencyMan: could not save the target currency', error));
        switched = false;
        request();
      },
      disableSite: () => {
        const next = [...new Set([...settings.disabledDomains, currentDomain])];
        saveSettings({ disabledDomains: next })
          .catch(error => console.error('CurrencyMan: could not disable this site', error));
        dismiss();
      }
    }
  });

  card.setTheme(effectiveTheme());

  active = { controller, card, restoreFocus: focusOnOpen ? document.activeElement : null };

  // Every dismissal path hangs off the one controller, so nothing outlives the
  // card no matter which of them fires.
  document.addEventListener('mousedown', event => {
    // composedPath, not contains: an event inside a shadow tree is retargeted,
    // so contains() reports false for the card's own controls.
    if (!card.containsEvent(event)) {
      dismiss();
    }
  }, { signal });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      dismiss();
    }
  }, { signal });

  // Re-anchor while the page moves under the card. Capture is what makes this
  // fire for nested scroll containers, not just the document.
  let frame = 0;
  const scheduleReflow = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (active && !card.reflow({ correct: false })) {
        dismiss();
      }
    });
  };

  window.addEventListener('scroll', scheduleReflow, { signal, capture: true, passive: true });
  window.addEventListener('resize', scheduleReflow, { signal, passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('scroll', scheduleReflow, { signal, passive: true });
    window.visualViewport.addEventListener('resize', scheduleReflow, { signal, passive: true });
  }

  installTabEntry(card, signal);

  card.mount();

  if (focusOnOpen) {
    card.focusCard();
  }

  function request() {
    const seq = ++requestSeq;
    card.renderLoading();

    requestConversion(fromCurrency, sessionTarget, amount)
      .then(({ result, rate, staleSince }) => {
        // A cold fetch for a new base can take seconds, so a response for a
        // superseded target must not overwrite a newer one.
        if (seq !== requestSeq || !active) {
          return;
        }

        failures = 0;
        card.renderResult(
          buildConversionView({
            amount,
            fromCurrency,
            toCurrency: sessionTarget,
            value: result,
            rate,
            staleSince,
            mappingDomain
          }),
          { targetCurrency: sessionTarget, canSetDefault: switched }
        );
      })
      .catch(error => {
        if (seq !== requestSeq || !active) {
          return;
        }
        failures += 1;
        card.renderError(buildErrorView(failures), { onRetry: request });
        console.error('CurrencyMan: conversion failed', error);
      });
  }

  request();
}

/**
 * Let a keyboard user reach the card without stealing focus from the page.
 *
 * The card is not modal and must not hijack the tab order, but a card nobody
 * can tab into is a card whose controls do not exist for keyboard users. So the
 * *first* Tab after opening moves focus in — and only when focus is still
 * sitting on the document body, and only for a few seconds.
 */
function installTabEntry(card, signal) {
  const openedAt = Date.now();
  let used = false;

  document.addEventListener('keydown', event => {
    if (used || event.key !== 'Tab' || event.shiftKey) {
      return;
    }
    if (Date.now() - openedAt > 10000) {
      return;
    }

    const focused = document.activeElement;
    if (focused && focused !== document.body && focused !== document.documentElement) {
      return;
    }

    used = true;
    event.preventDefault();
    card.focusCard();
  }, { signal });

  // Tabbing past the last control closes the card rather than trapping focus.
  //
  // A null relatedTarget must NOT close it: that is what re-rendering the card
  // produces when the focused control is replaced (switching target currency
  // does exactly this), and it is also what leaving for browser chrome
  // produces. Only a real element outside the card counts as tabbing away.
  card.card.addEventListener('focusout', event => {
    const next = event.relatedTarget;
    if (active && next && !card.card.contains(next)) {
      dismiss();
    }
  }, { signal });
}

function copyResult(text, trigger) {
  const done = () => {
    trigger.textContent = 'Copied';
    setTimeout(() => {
      if (trigger.isConnected) {
        trigger.textContent = 'Copy';
      }
    }, 1500);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(error => {
      console.warn('CurrencyMan: could not copy', error);
    });
  }
}

/**
 * Ask the background worker to convert. Doing the fetch there rather than here
 * keeps it out of reach of the host page's content security policy.
 */
async function requestConversion(fromCurrency, toCurrency, amount) {
  const response = await browserAPI.runtime.sendMessage({
    action: 'convertCurrency',
    fromCurrency,
    toCurrency,
    amount
  });

  if (!response || !response.success) {
    throw new Error((response && response.error) || 'No response from background worker');
  }

  return response;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
