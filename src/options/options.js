// Full-page settings.
//
// Everything here writes straight to storage; there is no Save button. The
// background worker and every open tab pick changes up through
// storage.onChanged, and this page subscribes too, so a rule added from the
// toolbar popup appears here without a reload.

import browserAPI from '../utils/browser-polyfill.js';
import {
  DEFAULTS,
  RESETTABLE_KEYS,
  onSettingsChanged,
  readSettings,
  saveSettings,
  withRecentCurrency
} from '../utils/settings.js';
import {
  filterCurrencies,
  getDomainMappingChoices,
  resolveCurrencyCode
} from '../lib/currencies.mjs';
import { guessCurrencyForDomain, normalizeDomain } from '../lib/domains.mjs';
import { relativeTime } from '../lib/time.mjs';
import { CACHE_TTL_MS } from '../lib/rates.mjs';
import { buildRulePreview } from '../lib/rule-preview.mjs';
import { createCombobox, currencySections } from '../ui/combobox.js';
import { clear, createAnnouncer, debounce, el, need, setBusy } from '../ui/dom.js';
import { applyTheme, watchTheme } from '../ui/theme-apply.js';
import { createToaster } from '../ui/toast.js';
import { stampVersion } from '../ui/version.js';

const toaster = createToaster();
const announce = createAnnouncer(need('live'));

let settings = { ...DEFAULTS };
let targetCombo = null;
let ruleCurrencyCombo = null;

// Set while this page is the one writing, so the storage listener can tell its
// own echo from a change made in the popup and skip a needless re-render.
let writing = false;

const MAPPING_CHOICES = getDomainMappingChoices();
const MAPPING_CODES = MAPPING_CHOICES.map(choice => choice.code);
const SYMBOL_BY_CODE = new Map(MAPPING_CHOICES.map(choice => [choice.code, choice.symbol]));

/**
 * The rate behind a rule preview, or null when it cannot be had cheaply.
 *
 * Every rule converts into the one target currency, and getCachedRate does
 * inverse lookups, so a single cached table for the target answers all of them
 * — normally zero network. A failure degrades the preview rather than
 * surfacing an error: nobody asked for a rate, they asked for a rule.
 */
async function previewRate(code) {
  try {
    const response = await browserAPI.runtime.sendMessage({
      action: 'getRate',
      from: code,
      to: settings.targetCurrency
    });
    return response && response.success ? response.rate : null;
  } catch {
    return null;
  }
}

/** The view model for one rule, resolving its rate on the way. */
async function rulePreviewFor(domain, code) {
  const symbol = SYMBOL_BY_CODE.get(code) || code;

  return buildRulePreview({
    domain,
    code,
    symbol,
    // What the symbol means with no rule in play — by definition the thing
    // this rule overrides.
    defaultCode: resolveCurrencyCode(symbol),
    target: settings.targetCurrency,
    rate: await previewRate(code)
  });
}

/** Sections for a rule picker: only currencies a rule can actually select. */
const mappingSections = () => [{
  title: null,
  items: MAPPING_CHOICES.map(choice => ({
    code: choice.code,
    name: choice.name,
    symbol: choice.symbol
  }))
}];

function write(patch) {
  writing = true;
  return saveSettings(patch)
    .catch(error => {
      console.error('CurrencyMan: could not save', error);
      toaster.show('Could not save that change', { tone: 'danger' });
    })
    .finally(() => {
      writing = false;
    });
}

/* Target currency ------------------------------------------------------ */

function renderTarget() {
  if (targetCombo) {
    targetCombo.setValue(settings.targetCurrency);
  }
  refreshRateChip();
}

async function refreshRateChip() {
  const chip = need('rateChip');
  const text = need('rateChipText');

  try {
    const { rates } = await browserAPI.storage.local.get(['rates']);
    const entry = rates && rates[settings.targetCurrency.toLowerCase()];

    if (!entry || typeof entry.fetchedAt !== 'number') {
      chip.dataset.tone = 'unknown';
      text.textContent = 'No rates cached yet';
      return;
    }

    const fresh = Date.now() - entry.fetchedAt < CACHE_TTL_MS;
    chip.dataset.tone = fresh ? 'ok' : 'stale';
    text.textContent = `Updated ${relativeTime(entry.fetchedAt)}`;
  } catch {
    chip.dataset.tone = 'unknown';
    text.textContent = 'Rate status unavailable';
  }
}

/* Site rules ----------------------------------------------------------- */

function renderRules() {
  const list = need('rulesList');
  const empty = need('rulesEmpty');
  clear(list);

  const domains = Object.keys(settings.domainMappings).sort();
  // A sibling element toggled by `hidden`, not a row inside the list — the old
  // popup used a table row and then had to fight `display: table-row`.
  empty.hidden = domains.length > 0;

  for (const domain of domains) {
    list.append(buildRuleRow(domain, settings.domainMappings[domain]));
  }
}

function buildRuleRow(domain, code) {
  const row = el('li', { class: 'op-rule', dataset: { domain } });

  const label = el('button', {
    type: 'button',
    class: 'op-rule__domain cm-btn cm-btn--quiet',
    text: domain,
    title: 'Rename this domain',
    'aria-label': `Rename the rule for ${domain}`
  });
  label.addEventListener('click', () => startRename(row, domain));

  const comboHost = el('div', { class: 'op-rule__combo' });

  const remove = el('button', {
    type: 'button',
    class: 'cm-btn cm-btn--danger cm-btn--icon',
    text: '×',
    title: `Delete the rule for ${domain}`,
    'aria-label': `Delete the rule for ${domain}`
  });
  remove.addEventListener('click', () => deleteRule(domain));

  const preview = el('p', { class: 'op-rule__preview' });

  row.append(label, comboHost, remove, preview);

  rulePreviewFor(domain, code).then(view => {
    // The row may have been re-rendered while the rate resolved.
    if (preview.isConnected) {
      preview.textContent = view.compact;
    }
  });

  createCombobox(comboHost, {
    label: `Currency for ${domain}`,
    getSections: mappingSections,
    value: code,
    onChange: next => {
      const mappings = { ...settings.domainMappings, [domain]: next };
      settings.domainMappings = mappings;
      write({ domainMappings: mappings });
      toaster.show(`${domain} now reads as ${next}`);
    },
    announce
  });

  return row;
}

function startRename(row, domain) {
  const label = row.querySelector('.op-rule__domain');
  const input = el('input', {
    type: 'text',
    class: 'cm-input op-rule__edit',
    value: domain,
    'aria-label': `Domain for this rule, currently ${domain}`
  });

  const finish = commit => {
    if (!input.isConnected) {
      return;
    }
    if (!commit) {
      input.replaceWith(label);
      label.focus();
      return;
    }

    const result = normalizeDomain(input.value);
    if (!result.ok) {
      toaster.show(result.error, { tone: 'danger' });
      input.focus();
      return;
    }

    if (result.domain !== domain && result.domain in settings.domainMappings) {
      toaster.show(`${result.domain} already has a rule`, { tone: 'danger' });
      input.focus();
      return;
    }

    const mappings = { ...settings.domainMappings };
    const code = mappings[domain];
    delete mappings[domain];
    mappings[result.domain] = code;
    settings.domainMappings = mappings;

    write({ domainMappings: mappings }).then(renderRules);
  };

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));

  label.replaceWith(input);
  input.focus();
  input.select();
}

function deleteRule(domain) {
  const code = settings.domainMappings[domain];
  const mappings = { ...settings.domainMappings };
  delete mappings[domain];
  settings.domainMappings = mappings;

  write({ domainMappings: mappings }).then(() => {
    renderRules();
    // Focus would otherwise be stranded on a button that no longer exists.
    need('domainInput').focus();

    toaster.show(`Removed the rule for ${domain}`, {
      action: 'Undo',
      onAction: () => {
        const restored = { ...settings.domainMappings, [domain]: code };
        settings.domainMappings = restored;
        write({ domainMappings: restored }).then(renderRules);
      }
    });
  });
}

function addRule(event) {
  event.preventDefault();

  const input = need('domainInput');
  const error = need('domainError');
  const result = normalizeDomain(input.value);

  if (!result.ok) {
    // Beside the field, associated by aria-describedby — a toast would be
    // announced somewhere else entirely and could not be re-read.
    error.textContent = result.error;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }

  error.textContent = '';
  input.removeAttribute('aria-invalid');

  const existing = document.querySelector(`.op-rule[data-domain="${CSS.escape(result.domain)}"]`);
  if (existing) {
    // Not an error: show them the rule they already have and let them change it.
    existing.dataset.highlight = 'true';
    existing.scrollIntoView({ block: 'nearest' });
    existing.querySelector('.cm-combo__input').focus();
    setTimeout(() => delete existing.dataset.highlight, 2000);
    toaster.show(`${result.domain} already has a rule`);
    return;
  }

  const mappings = {
    ...settings.domainMappings,
    [result.domain]: ruleCurrencyCombo.getValue()
  };
  settings.domainMappings = mappings;

  write({ domainMappings: mappings }).then(() => {
    renderRules();
    input.value = '';
    need('rulePreview').textContent = '';
    input.focus();
    toaster.show(`${result.domain} now reads as ${mappings[result.domain]}`);
  });
}

/**
 * Show what the rule being composed would actually do.
 *
 * A rule only changes which currency an ambiguous symbol means, which is
 * impossible to picture from a domain and a code — this spells out the chain
 * before you commit to it.
 */
const refreshRulePreview = debounce(async () => {
  const node = need('rulePreview');
  const result = normalizeDomain(need('domainInput').value);
  const code = ruleCurrencyCombo && ruleCurrencyCombo.getValue();

  if (!result.ok || !code) {
    node.textContent = '';
    return;
  }

  const view = await rulePreviewFor(result.domain, code);
  node.textContent = view.full;
}, 250);

/** Pre-fill the currency from the TLD once the domain looks valid. */
function suggestCurrency() {
  const result = normalizeDomain(need('domainInput').value);
  if (!result.ok) {
    return;
  }
  const guess = guessCurrencyForDomain(result.domain, MAPPING_CODES);
  if (guess) {
    ruleCurrencyCombo.setValue(guess);
  }

  // setValue deliberately does not fire onChange, so refresh explicitly.
  refreshRulePreview();
}

/* Behaviour ------------------------------------------------------------ */

function renderBehaviour() {
  for (const radio of document.querySelectorAll('input[name="triggerMode"]')) {
    radio.checked = radio.value === settings.triggerMode;
  }
  need('modifierSelect').value = settings.triggerModifier;
  need('modifierField').hidden = settings.triggerMode !== 'modifier';

  const list = need('disabledList');
  clear(list);
  need('disabledEmpty').hidden = settings.disabledDomains.length > 0;

  for (const domain of [...settings.disabledDomains].sort()) {
    const row = el('li', { class: 'op-rule' }, [
      el('span', { class: 'op-rule__domain', text: domain })
    ]);

    const enable = el('button', {
      type: 'button',
      class: 'cm-btn',
      text: 'Turn back on',
      'aria-label': `Turn CurrencyMan back on for ${domain}`
    });
    enable.addEventListener('click', () => {
      const next = settings.disabledDomains.filter(entry => entry !== domain);
      settings.disabledDomains = next;
      write({ disabledDomains: next }).then(() => {
        renderBehaviour();
        toaster.show(`CurrencyMan is on again for ${domain}`);
      });
    });

    row.append(enable);
    list.append(row);
  }
}

/* Rates ---------------------------------------------------------------- */

async function renderRates() {
  const list = need('ratesList');
  const empty = need('ratesEmpty');
  clear(list);

  const { rates } = await browserAPI.storage.local.get(['rates']);
  const bases = rates && typeof rates === 'object' ? Object.keys(rates) : [];
  const usable = bases.filter(base => rates[base] && typeof rates[base].fetchedAt === 'number');

  empty.hidden = usable.length > 0;

  for (const base of usable.sort()) {
    const { fetchedAt } = rates[base];
    const fresh = Date.now() - fetchedAt < CACHE_TTL_MS;

    const row = el('li', { class: 'op-rate' }, [
      el('span', { class: 'op-rate__base', text: base.toUpperCase() }),
      el('span', { class: 'op-rate__age', text: `Updated ${relativeTime(fetchedAt)}` }),
      el('span', {
        class: 'cm-chip',
        dataset: { tone: fresh ? 'ok' : 'stale' }
      }, [
        el('span', { class: 'cm-chip__dot', 'aria-hidden': 'true' }),
        el('span', { text: fresh ? 'Fresh' : 'Expired' })
      ])
    ]);

    const refresh = el('button', {
      type: 'button',
      class: 'cm-btn',
      'aria-label': `Refresh ${base.toUpperCase()} rates`
    }, [
      el('span', { class: 'cm-btn__spinner', 'aria-hidden': 'true' }),
      el('span', { class: 'cm-btn__label', text: 'Refresh' })
    ]);

    refresh.addEventListener('click', async () => {
      setBusy(refresh, true);
      try {
        const response = await browserAPI.runtime.sendMessage({
          action: 'refreshRates',
          base: base.toUpperCase()
        });
        if (!response || !response.success) {
          throw new Error((response && response.error) || 'refresh failed');
        }
        toaster.show(`${base.toUpperCase()} rates updated`);
        await renderRates();
        await refreshRateChip();
      } catch (error) {
        console.error('CurrencyMan: refresh failed', error);
        toaster.show('Could not reach the rate service', { tone: 'danger' });
        setBusy(refresh, false);
      }
    });

    row.append(refresh);
    list.append(row);
  }
}

need('clearRatesButton').addEventListener('click', async () => {
  await browserAPI.storage.local.remove('rates');
  await renderRates();
  await refreshRateChip();
  toaster.show('Cached rates cleared');
});

/* Navigation ----------------------------------------------------------- */

function setupScrollSpy() {
  const links = [...document.querySelectorAll('.op-nav a')];
  const byId = new Map(links.map(link => [link.getAttribute('href').slice(1), link]));

  if (!('IntersectionObserver' in window)) {
    return;
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) {
        continue;
      }
      for (const link of links) {
        link.removeAttribute('aria-current');
      }
      const link = byId.get(entry.target.id);
      if (link) {
        link.setAttribute('aria-current', 'true');
      }
    }
  }, { rootMargin: '-80px 0px -60% 0px' });

  for (const section of document.querySelectorAll('.op-section')) {
    observer.observe(section);
  }
}

/* Appearance ----------------------------------------------------------- */

function renderAppearance() {
  need('themeSelect').value = settings.theme;
  applyTheme(settings.theme);
}

/* Reset ---------------------------------------------------------------- */

/** Everything that has to be redrawn when settings change wholesale. */
async function rerenderEverything() {
  renderAppearance();
  renderTarget();
  renderRules();
  renderBehaviour();
  await renderRates();
}

async function resetSettings() {
  // Snapshot first, then reset, then offer undo — the same shape as deleting a
  // rule. Reversible beats a confirmation dialog, and this page has no modals.
  const previous = {};
  const defaults = {};
  for (const key of RESETTABLE_KEYS) {
    previous[key] = settings[key];
    defaults[key] = DEFAULTS[key];
  }

  await write(defaults);
  settings = await readSettings();
  await rerenderEverything();

  toaster.show('All settings reset', {
    action: 'Undo',
    onAction: async () => {
      await write(previous);
      settings = await readSettings();
      await rerenderEverything();
      toaster.show('Settings restored');
    }
  });
}

/* Boot ----------------------------------------------------------------- */

async function init() {
  stampVersion();
  settings = await readSettings();

  targetCombo = createCombobox(need('targetCombo'), {
    label: 'Target currency',
    getSections: currencySections(filterCurrencies, () => settings.recentCurrencies),
    value: settings.targetCurrency,
    onChange: code => {
      settings.targetCurrency = code;
      settings.recentCurrencies = withRecentCurrency(settings.recentCurrencies, code);
      write({
        targetCurrency: code,
        recentCurrencies: settings.recentCurrencies
      }).then(() => {
        toaster.show(`Target currency set to ${code}`);
        refreshRateChip();
      });
    },
    announce
  });

  ruleCurrencyCombo = createCombobox(need('ruleCurrencyCombo'), {
    id: 'ruleCurrencyInput',
    labelledBy: 'ruleCurrencyLabel',
    label: 'Currency for this site',
    getSections: mappingSections,
    value: MAPPING_CODES[0],
    onChange: refreshRulePreview,
    announce
  });

  need('addRuleForm').addEventListener('submit', addRule);
  need('domainInput').addEventListener('blur', suggestCurrency);
  need('domainInput').addEventListener('input', () => {
    need('domainError').textContent = '';
    need('domainInput').removeAttribute('aria-invalid');
    refreshRulePreview();
  });

  for (const radio of document.querySelectorAll('input[name="triggerMode"]')) {
    radio.addEventListener('change', () => {
      settings.triggerMode = radio.value;
      write({ triggerMode: radio.value });
      renderBehaviour();
    });
  }

  need('modifierSelect').addEventListener('change', event => {
    settings.triggerModifier = event.target.value;
    write({ triggerModifier: event.target.value });
  });

  need('themeSelect').addEventListener('change', event => {
    settings.theme = event.target.value;
    write({ theme: settings.theme });
    applyTheme(settings.theme);
  });

  // Follow the OS while the setting is 'system'.
  watchTheme(() => settings.theme);

  need('resetButton').addEventListener('click', () => {
    resetSettings().catch(error => {
      console.error('CurrencyMan: could not reset settings', error);
      toaster.show('Could not reset settings', { tone: 'danger' });
    });
  });

  need('replayTourButton').addEventListener('click', () => {
    browserAPI.tabs.create({ url: browserAPI.runtime.getURL('welcome.html') });
  });

  await rerenderEverything();
  refreshRulePreview();
  setupScrollSpy();

  // A change made in the popup should show up here without a reload; our own
  // writes are skipped because the DOM already reflects them.
  onSettingsChanged(() => {
    if (writing) {
      return;
    }
    renderAppearance();
    renderTarget();
    renderRules();
    renderBehaviour();
  }, settings);

  // Deep links from the popup and the welcome page (#rules, #behaviour).
  if (window.location.hash) {
    const section = document.querySelector(window.location.hash);
    if (section) {
      section.scrollIntoView();
      section.focus({ preventScroll: true });
    }
  }
}

init().catch(error => console.error('CurrencyMan: options page failed to start', error));
