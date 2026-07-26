/**
 * The view model for the injected conversion card.
 *
 * Pure module: no DOM, no browser APIs. Every user-visible string on the card
 * is produced here, which is what lets the wording be tested at all — the card
 * itself then only decides where to put each string.
 */

import { formatAmount } from './format.mjs';
import { getCurrencyName, getLocaleForCurrency } from './currencies.mjs';
import { describeAge } from './time.mjs';

/**
 * Render an exchange rate.
 *
 * Significant digits rather than fixed decimals, because a single rule has to
 * cover both `1 USD = 0.863 EUR` and `1 BTC = 5,940,000 IDR` without showing
 * either as `0.00` or as a wall of zeroes.
 */
function formatRate(rate, locale) {
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 }).format(rate);
}

/**
 * Plain-number rendering for the screen-reader sentence and the copy button.
 * Currency symbols are read inconsistently by assistive technology, so the
 * spoken form names the currency instead.
 */
function formatPlain(value, locale) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value);
}

/**
 * @param {object} input
 * @param {number} input.amount           The parsed source amount.
 * @param {string} input.fromCurrency
 * @param {string} input.toCurrency
 * @param {number} input.value            The converted amount.
 * @param {number} [input.rate]           Units of target per unit of source.
 * @param {number|null} [input.staleSince] Set only when an expired rate was used.
 * @param {string|null} [input.mappingDomain] Set only when a site rule decided
 *        the source currency.
 * @param {number} [input.now]
 * @returns {{from: string, to: string, rateLine: string, ageLine: string,
 *            tone: 'ok'|'stale', note: string|null, copyText: string,
 *            announcement: string}}
 */
export function buildConversionView({
  amount,
  fromCurrency,
  toCurrency,
  value,
  rate,
  staleSince = null,
  mappingDomain = null,
  now = Date.now()
}) {
  const targetLocale = getLocaleForCurrency(toCurrency);

  const from = formatAmount(amount, fromCurrency);
  const to = formatAmount(value, toCurrency);

  // A zero amount carries no rate information, and dividing to recover one
  // would be a division by zero. The background sends the rate alongside the
  // result precisely so this case still has something to show.
  const effectiveRate = typeof rate === 'number' && Number.isFinite(rate)
    ? rate
    : (amount === 0 ? null : value / amount);

  const rateLine = effectiveRate === null
    ? ''
    : `1 ${fromCurrency} = ${formatRate(effectiveRate, targetLocale)} ${toCurrency}`;

  const stale = typeof staleSince === 'number' && Number.isFinite(staleSince);
  const ageLine = stale
    ? `rates from ${describeAge(staleSince, now)}`
    : 'live rates';

  const note = mappingDomain
    ? `Reading ${fromCurrency} for ${mappingDomain}`
    : null;

  const parts = [
    `${formatPlain(amount, targetLocale)} ${getCurrencyName(fromCurrency)} ` +
    `is ${formatPlain(value, targetLocale)} ${getCurrencyName(toCurrency)}.`
  ];

  if (rateLine) {
    parts.push(`Rate: 1 ${fromCurrency} equals ${formatRate(effectiveRate, targetLocale)} ${toCurrency}.`);
  }
  if (stale) {
    parts.push(`Using ${ageLine}.`);
  }
  if (note) {
    parts.push(`${note}.`);
  }

  return {
    from,
    to,
    rateLine,
    ageLine,
    tone: stale ? 'stale' : 'ok',
    note,
    // The bare number, so pasting it into a spreadsheet works.
    copyText: String(Number(value.toFixed(8))),
    announcement: parts.join(' ')
  };
}

/**
 * Wording for a failed conversion. `attempts` counts consecutive failures, so
 * a second miss can say something more useful than repeating itself.
 *
 * @param {number} attempts
 * @returns {{text: string, retryLabel: string}}
 */
export function buildErrorView(attempts = 1) {
  return {
    text: attempts > 1
      ? 'Still no rate. Check your connection.'
      : 'Couldn’t get a rate.',
    retryLabel: 'Try again'
  };
}
