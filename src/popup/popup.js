// Toolbar popup: a converter first, a settings screen second.
//
// The extension used to be unusable unless you happened to find a price on a
// page. This opens on an amount you can type into straight away.
//
// The rate is fetched once per currency pair and held here, so typing
// recomputes locally with no message round-trip. Fetching itself stays in the
// background worker: cacheRates() is a read-modify-write on one storage key, so
// a second writer racing it would silently drop a whole rate table.

import browserAPI from '../utils/browser-polyfill.js';
import {
  DEFAULTS,
  readSettings,
  saveSettings,
  withRecentCurrency
} from '../utils/settings.js';
import {
  filterCurrencies,
  getCurrencyName,
  getDomainMappingChoices,
  getLocaleForCurrency
} from '../lib/currencies.mjs';
import { normalizeAndParseFloat } from '../lib/parser.mjs';
import { formatAmount } from '../lib/format.mjs';
import { findMappingDomain, guessCurrencyForDomain, normalizeDomain } from '../lib/domains.mjs';
import { relativeTime } from '../lib/time.mjs';
import { createCombobox, currencySections } from '../ui/combobox.js';
import { createAnnouncer, debounce, need, setBusy } from '../ui/dom.js';
import { applyTheme, watchTheme } from '../ui/theme-apply.js';
import { createToaster } from '../ui/toast.js';
import { stampVersion } from '../ui/version.js';

const toaster = createToaster();
const announce = createAnnouncer(need('live'));

const amountInput = need('amountInput');
const result = need('result');
const rateLine = need('rateLine');
const notice = need('notice');
const swapButton = need('swapButton');
const setTargetButton = need('setTargetButton');

let settings = { ...DEFAULTS };
let fromCombo = null;
let toCombo = null;
let siteRuleCombo = null;

// The rate for the current pair, held locally so keystrokes are free.
let rate = null;
let staleSince = null;
let rateFetchedAt = null;
let requestSeq = 0;

const MAPPING_CHOICES = getDomainMappingChoices();
const MAPPING_CODES = MAPPING_CHOICES.map(choice => choice.code);

const mappingSections = () => [{
  title: null,
  items: MAPPING_CHOICES.map(choice => ({
    code: choice.code, name: choice.name, symbol: choice.symbol
  }))
}];

/* Conversion ----------------------------------------------------------- */

function currentPair() {
  return { from: fromCombo.getValue(), to: toCombo.getValue() };
}

function parsedAmount() {
  const raw = amountInput.value.trim();
  if (raw === '') {
    return null;
  }
  const value = normalizeAndParseFloat(raw);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Recompute the displayed result. Runs synchronously on every keystroke — no
 * debounce, because the rate is already here and multiplication is free.
 */
function recompute({ silent = false } = {}) {
  const { from, to } = currentPair();
  const amount = parsedAmount();

  if (rate === null) {
    result.dataset.state = 'loading';
    result.textContent = '—';
    return;
  }

  if (amount === null) {
    // Mid-typing states like "1." must not flash an error.
    result.dataset.state = 'empty';
    result.textContent = '—';
    return;
  }

  const value = amount * rate;
  result.dataset.state = 'ready';
  result.textContent = formatAmount(value, to);
  // A formatted right-to-left amount carries its own directional marks; let it
  // pick its own base direction rather than inheriting the page's.
  result.dir = 'auto';
  result.dataset.copy = String(Number(value.toFixed(8)));

  if (!silent) {
    announce(
      `${amount} ${getCurrencyName(from)} is ` +
      `${new Intl.NumberFormat(getLocaleForCurrency(to), { maximumFractionDigits: 8 }).format(value)} ` +
      `${getCurrencyName(to)}.`
    );
  }
}

function renderRateLine() {
  const { from, to } = currentPair();

  if (from === to) {
    rateLine.textContent = 'Same currency';
    return;
  }

  if (rate === null) {
    rateLine.textContent = 'Fetching rates…';
    return;
  }

  const formatted = new Intl.NumberFormat(getLocaleForCurrency(to), {
    maximumSignificantDigits: 6
  }).format(rate);
  rateLine.textContent = `1 ${from} = ${formatted} ${to}`;
}

function showNotice(message, tone = 'warn') {
  notice.textContent = message;
  notice.dataset.tone = tone;
  notice.hidden = false;
}

function hideNotice() {
  notice.hidden = true;
  notice.textContent = '';
}

/** Fetch the rate for the current pair. Debounced, and superseded-safe. */
const loadRate = debounce(async () => {
  const { from, to } = currentPair();
  const seq = ++requestSeq;

  swapButton.disabled = from === to;

  if (from === to) {
    rate = 1;
    staleSince = null;
    hideNotice();
    renderRateLine();
    recompute();
    return;
  }

  rate = null;
  renderRateLine();
  recompute({ silent: true });

  try {
    const response = await browserAPI.runtime.sendMessage({ action: 'getRate', from, to });

    // A cold fetch can take seconds; a response for a pair the user has already
    // moved on from must not overwrite a newer one.
    if (seq !== requestSeq) {
      return;
    }

    if (!response || !response.success) {
      throw new Error((response && response.error) || 'no rate');
    }

    rate = response.rate;
    staleSince = response.staleSince;
    rateFetchedAt = response.fetchedAt;

    if (staleSince) {
      showNotice(`Using saved rates from ${relativeTime(staleSince)}`);
      notice.title = new Date(staleSince).toLocaleString();
    } else {
      hideNotice();
    }

    renderRateLine();
    recompute();
    renderChip();
  } catch (error) {
    if (seq !== requestSeq) {
      return;
    }
    console.error('CurrencyMan: could not get a rate', error);
    rateLine.textContent = '';
    result.dataset.state = 'empty';
    result.textContent = '—';
    showNotice('Couldn’t reach the rate service. Check your connection.', 'danger');
    renderChip();
  }
}, 120);

/* Rate freshness chip -------------------------------------------------- */

function renderChip() {
  const chip = need('rateChip');
  const text = need('rateChipText');

  if (rateFetchedAt === null || rateFetchedAt === undefined) {
    chip.dataset.tone = 'unknown';
    text.textContent = 'No cached rates';
    return;
  }

  chip.dataset.tone = staleSince ? 'stale' : 'ok';
  text.textContent = `Updated ${relativeTime(rateFetchedAt)}`;
}

need('refreshButton').addEventListener('click', async event => {
  const button = event.currentTarget;
  setBusy(button, true);

  try {
    const { from } = currentPair();
    const response = await browserAPI.runtime.sendMessage({
      action: 'refreshRates',
      base: from
    });
    if (!response || !response.success) {
      throw new Error((response && response.error) || 'refresh failed');
    }

    rate = null;
    loadRate();
    toaster.show('Rates updated');
  } catch (error) {
    console.error('CurrencyMan: refresh failed', error);
    toaster.show('Couldn’t reach the rate service', { tone: 'danger' });
  } finally {
    setBusy(button, false);
  }
});

/* Controls ------------------------------------------------------------- */

amountInput.addEventListener('input', () => recompute());

swapButton.addEventListener('click', () => {
  const { from, to } = currentPair();
  fromCombo.setValue(to);
  toCombo.setValue(from);

  swapButton.dataset.spun = swapButton.dataset.spun === 'true' ? 'false' : 'true';

  persistPair();
  updateTargetButton();
  loadRate();
  announce(`Swapped. Converting ${to} to ${from}.`, { immediate: true });
});

function copyResult() {
  const text = result.dataset.copy;
  if (!text || !navigator.clipboard) {
    return;
  }
  navigator.clipboard.writeText(text)
    .then(() => toaster.show(`Copied ${text}`))
    .catch(error => console.warn('CurrencyMan: could not copy', error));
}

result.addEventListener('click', copyResult);
result.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    copyResult();
  }
});

need('settingsButton').addEventListener('click', () => {
  if (browserAPI.runtime.openOptionsPage) {
    browserAPI.runtime.openOptionsPage();
  } else {
    browserAPI.tabs.create({ url: browserAPI.runtime.getURL('options.html') });
  }
  window.close();
});

/*
 * The converter is a scratchpad; the target currency is a setting. Keeping the
 * two separate is the whole point of "converter first" — so this is the one
 * explicit save left in the popup.
 */
function updateTargetButton() {
  const { to } = currentPair();
  const isTarget = to === settings.targetCurrency;
  setTargetButton.hidden = isTarget;
  setTargetButton.textContent = `Make ${to} my target currency`;
}

setTargetButton.addEventListener('click', () => {
  const { to } = currentPair();
  settings.targetCurrency = to;
  settings.recentCurrencies = withRecentCurrency(settings.recentCurrencies, to);

  saveSettings({
    targetCurrency: to,
    recentCurrencies: settings.recentCurrencies
  }).then(() => {
    updateTargetButton();
    toaster.show(`Selections on pages will now convert to ${to}`);
  }).catch(error => {
    console.error('CurrencyMan: could not save the target currency', error);
    toaster.show('Could not save that', { tone: 'danger' });
  });
});

function persistPair() {
  const { from, to } = currentPair();
  saveSettings({ lastFromCurrency: from, lastToCurrency: to })
    .catch(() => { /* a scratchpad preference; never worth surfacing */ });
}

/* Site rule row -------------------------------------------------------- */

/**
 * Offer a one-click currency rule for the tab underneath.
 *
 * This lives in the popup and nowhere else for a concrete reason: the options
 * page cannot do it. `tabs.query({active: true, currentWindow: true})` called
 * from a full-page options tab returns *that tab*, and reading any other tab's
 * URL needs the broad `tabs` permission. Here, `activeTab` already covers it.
 */
async function setupSiteRule() {
  if (!browserAPI.tabs || !browserAPI.tabs.query) {
    return;
  }

  const tabs = await browserAPI.tabs.query({ active: true, currentWindow: true });
  const url = tabs && tabs[0] && tabs[0].url;
  if (!url) {
    return;
  }

  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return;
  }

  const normalized = normalizeDomain(hostname);
  if (!normalized.ok) {
    return;
  }

  // Nothing to offer if a rule already covers this host.
  if (findMappingDomain(hostname, settings.domainMappings)) {
    return;
  }

  const row = need('siteRuleRow');
  need('siteRuleText').textContent = `Read ambiguous symbols on ${normalized.domain} as:`;

  siteRuleCombo = createCombobox(need('siteRuleCombo'), {
    label: `Currency for ${normalized.domain}`,
    getSections: mappingSections,
    value: guessCurrencyForDomain(normalized.domain, MAPPING_CODES) || MAPPING_CODES[0],
    announce
  });

  need('siteRuleSave').addEventListener('click', () => {
    const mappings = {
      ...settings.domainMappings,
      [normalized.domain]: siteRuleCombo.getValue()
    };
    settings.domainMappings = mappings;

    saveSettings({ domainMappings: mappings }).then(() => {
      row.hidden = true;
      toaster.show(`${normalized.domain} now reads as ${mappings[normalized.domain]}`);
    }).catch(error => {
      console.error('CurrencyMan: could not save the site rule', error);
      toaster.show('Could not save that rule', { tone: 'danger' });
    });
  });

  row.hidden = false;
}

/* First-run banner ----------------------------------------------------- */

function setupFirstRun() {
  if (settings.onboardingCompletedAt) {
    return;
  }

  const banner = need('firstRunBanner');
  banner.hidden = false;

  need('firstRunOpen').addEventListener('click', () => {
    browserAPI.tabs.create({ url: browserAPI.runtime.getURL('welcome.html') });
    window.close();
  });

  need('firstRunDismiss').addEventListener('click', () => {
    banner.hidden = true;
    saveSettings({ onboardingCompletedAt: Date.now() }).catch(() => {});
  });
}

/* Boot ----------------------------------------------------------------- */

async function init() {
  stampVersion();
  settings = await readSettings();

  // Before anything renders, so a forced theme never flashes the other one.
  applyTheme(settings.theme);
  watchTheme(() => settings.theme);

  const recent = () => settings.recentCurrencies;
  const sections = currencySections(filterCurrencies, recent);

  // Resume the pair the user last had open; otherwise convert into their
  // target, which is the thing they told us they care about.
  const from = settings.lastFromCurrency || 'USD';
  const to = settings.lastToCurrency || settings.targetCurrency;

  fromCombo = createCombobox(need('fromCombo'), {
    label: 'Convert from',
    getSections: sections,
    value: from,
    onChange: () => {
      persistPair();
      loadRate();
    },
    announce
  });

  toCombo = createCombobox(need('toCombo'), {
    label: 'Convert to',
    getSections: sections,
    value: to === from && to === 'USD' ? 'EUR' : to,
    onChange: () => {
      persistPair();
      updateTargetButton();
      loadRate();
    },
    announce
  });

  updateTargetButton();
  loadRate();

  // Focus in JS rather than with the autofocus attribute, which is unreliable
  // in extension popups.
  amountInput.focus();
  amountInput.select();

  setupFirstRun();
  setupSiteRule().catch(error =>
    console.error('CurrencyMan: could not read the current tab', error));
}

init().catch(error => console.error('CurrencyMan: popup failed to start', error));
