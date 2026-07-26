// Welcome page, opened once from runtime.onInstalled.
//
// The demo in panel 2 is the reason this page earns its keep — but the content
// script does not run on extension pages, so it cannot show the real card by
// itself. Rather than mocking one up, this imports the actual card module and
// wires the same forty lines of selection handling the content script uses. The
// user sees the genuine article, and there is nothing to keep in sync.

import browserAPI from '../utils/browser-polyfill.js';
import { readSettings, saveSettings, withRecentCurrency } from '../utils/settings.js';
import {
  filterCurrencies,
  guessCurrencyFromLocale,
  isAmbiguousSymbol
} from '../lib/currencies.mjs';
import { parseCurrencyFromText } from '../lib/parser.mjs';
import { buildConversionView, buildErrorView } from '../lib/conversion-view.mjs';
import { createCombobox, currencySections } from '../ui/combobox.js';
import { createAnnouncer, need, prefersReducedMotion } from '../ui/dom.js';
import { applyTheme, watchTheme } from '../ui/theme-apply.js';
import { stampVersion } from '../ui/version.js';
import { createCard } from '../content/card.js';
import { readSelection } from '../content/selection.js';

const panels = [...document.querySelectorAll('.wl-panel')];
const dots = [...document.querySelectorAll('.wl-dot')];
const steps = [...document.querySelectorAll('#stepList li')];

const announce = createAnnouncer(need('live'));

let targetCurrency = 'USD';
let card = null;
let cardCleanup = null;

/* Panel navigation ---------------------------------------------------- */

function setCurrentStep(index) {
  dots.forEach((dot, i) => {
    dot.dataset.current = String(i === index);
  });
  steps.forEach((step, i) => {
    if (i === index) {
      step.setAttribute('aria-current', 'step');
    } else {
      step.removeAttribute('aria-current');
    }
  });
}

function goToPanel(number) {
  const panel = panels.find(node => node.dataset.panel === String(number));
  if (!panel) {
    return;
  }

  panel.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start'
  });

  // Scrolling without moving focus is the classic broken carousel: a keyboard
  // user's next Tab continues from wherever they were, not from what they can
  // now see.
  const heading = panel.querySelector('h2');
  if (heading) {
    heading.focus({ preventScroll: true });
  }

  setCurrentStep(number - 1);
}

for (const button of document.querySelectorAll('.wl-next')) {
  button.addEventListener('click', () => goToPanel(Number(button.dataset.next)));
}

// Keep the dots honest when the user simply scrolls.
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        setCurrentStep(Number(entry.target.dataset.panel) - 1);
      }
    }
  }, { threshold: 0.5 });

  panels.forEach(panel => observer.observe(panel));
}

/* Panel 1 — target currency ------------------------------------------- */

function describeTarget(code) {
  const match = filterCurrencies(code).find(choice => choice.code === code);
  return match ? `${match.name} (${code})` : code;
}

async function setTarget(code, { save = true } = {}) {
  targetCurrency = code;
  need('targetEcho').textContent = `Prices will be converted into ${describeTarget(code)}.`;

  if (save) {
    // Written immediately rather than gated behind "Next", so abandoning the
    // tour still leaves the extension configured.
    const settings = await readSettings();
    await saveSettings({
      targetCurrency: code,
      recentCurrencies: withRecentCurrency(settings.recentCurrencies, code)
    });
  }
}

/* Panel 2 — the real card --------------------------------------------- */

function dismissCard() {
  if (cardCleanup) {
    cardCleanup();
    cardCleanup = null;
  }
  if (card) {
    card.destroy();
    card = null;
  }
}

function showDemoCard() {
  dismissCard();

  const selection = readSelection();
  if (!selection) {
    return;
  }

  const info = parseCurrencyFromText(selection.text);
  if (!info) {
    need('demoHint').textContent =
      `“${selection.text}” has no currency in it — try one of the bold amounts.`;
    return;
  }

  need('demoHint').textContent = 'That is exactly what you will see on any page.';

  const controller = new AbortController();
  const { signal } = controller;
  cardCleanup = () => controller.abort();

  card = createCard({
    getAnchorRect: selection.getRect,
    rtl: selection.rtl,
    handlers: { close: dismissCard }
  });

  document.addEventListener('mousedown', event => {
    if (card && !card.containsEvent(event)) {
      dismissCard();
    }
  }, { signal });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      dismissCard();
    }
  }, { signal });

  window.addEventListener('scroll', () => card && card.reflow({ correct: false }), {
    signal, capture: true, passive: true
  });

  card.mount();
  card.renderLoading();

  browserAPI.runtime.sendMessage({
    action: 'convertCurrency',
    fromCurrency: info.currencyCode,
    toCurrency: targetCurrency,
    amount: info.value
  }).then(response => {
    if (!card) {
      return;
    }
    if (!response || !response.success) {
      card.renderError(buildErrorView(1));
      return;
    }

    card.renderResult(buildConversionView({
      amount: info.value,
      fromCurrency: info.currencyCode,
      toCurrency: targetCurrency,
      value: response.result,
      rate: response.rate,
      staleSince: response.staleSince,
      // The demo text has no domain rule behind it; showing one would be a lie.
      mappingDomain: null
    }), { targetCurrency });

    if (isAmbiguousSymbol(info.symbol)) {
      need('demoHint').textContent =
        `“${info.symbol}” is used by more than one currency — site rules let you ` +
        'tell CurrencyMan which one a site means.';
    }
  }).catch(() => {
    if (card) {
      card.renderError(buildErrorView(1));
    }
  });
}

need('demo').addEventListener('mouseup', showDemoCard);

/* Panel 3 — finishing -------------------------------------------------- */

function openOptions(hash = '') {
  if (!hash && browserAPI.runtime.openOptionsPage) {
    browserAPI.runtime.openOptionsPage();
    return;
  }
  browserAPI.tabs.create({ url: browserAPI.runtime.getURL(`options.html${hash}`) });
}

need('openOptionsButton').addEventListener('click', () => openOptions());
need('openRulesButton').addEventListener('click', () => openOptions('#rules'));

function finish() {
  saveSettings({ onboardingCompletedAt: Date.now() })
    .catch(error => console.error('CurrencyMan: could not record onboarding', error))
    .finally(() => window.close());
}

need('doneButton').addEventListener('click', finish);
need('skipButton').addEventListener('click', finish);

/* Boot ----------------------------------------------------------------- */

async function init() {
  stampVersion();
  setCurrentStep(0);

  const settings = await readSettings();

  // Before anything renders, so a forced theme never flashes the other one.
  applyTheme(settings.theme);
  watchTheme(() => settings.theme);

  // A stored target wins; otherwise guess from the browser's locale so the very
  // first screen is usually already correct.
  const guessed = guessCurrencyFromLocale(navigator.language) || 'USD';
  const initial = settings.targetCurrency || guessed;

  createCombobox(need('targetCombo'), {
    id: 'welcomeTargetInput',
    labelledBy: 'welcomeTargetLabel',
    label: 'Your currency',
    getSections: currencySections(filterCurrencies, () => settings.recentCurrencies),
    value: initial,
    onChange: code => {
      setTarget(code).catch(error =>
        console.error('CurrencyMan: could not save the target currency', error));
    },
    announce
  });

  // Save the guess too, so a user who agrees with it and never touches the
  // picker still ends up configured.
  await setTarget(initial, { save: settings.targetCurrency !== initial });
}

init().catch(error => console.error('CurrencyMan: welcome page failed to start', error));
