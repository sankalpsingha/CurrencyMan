/**
 * Amount formatting.
 *
 * Pure module: no DOM, no browser APIs.
 */

import { CURRENCY_SYMBOLS, getLocaleForCurrency } from './currencies.mjs';

// Intl only accepts well-formed ISO 4217 codes: exactly three ASCII letters.
// Anything else (DOGE, USDT, ...) makes Intl throw a RangeError.
const ISO_4217 = /^[A-Za-z]{3}$/;

/**
 * Extra precision for sub-unit amounts — typical for crypto — which would
 * otherwise round to 0.00 and tell the user nothing.
 *
 * Returns null for ordinary amounts so that Intl keeps each currency's own
 * convention (JPY has no minor unit, KWD has three).
 */
function fractionDigits(value) {
  const magnitude = Math.abs(value);
  if (magnitude === 0 || magnitude >= 1) return null;
  return magnitude < 0.0001 ? 8 : 6;
}

/**
 * Format an amount in the given currency.
 *
 * Uses Intl's currency style when the code is a valid ISO 4217 one, and falls
 * back to `<symbol> <number>` otherwise so that four-letter codes such as DOGE
 * and USDT render instead of throwing.
 *
 * @param {number} value
 * @param {string} currencyCode
 * @returns {string}
 */
export function formatAmount(value, currencyCode) {
  const locale = getLocaleForCurrency(currencyCode);
  const digits = fractionDigits(value);
  const precision = digits === null
    ? {}
    : { minimumFractionDigits: digits, maximumFractionDigits: digits };

  if (ISO_4217.test(currencyCode)) {
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyCode,
        ...precision
      }).format(value);
    } catch {
      // Fall through to the decimal rendering below.
    }
  }

  const number = new Intl.NumberFormat(locale, {
    style: 'decimal',
    minimumFractionDigits: 2,
    ...precision
  }).format(value);

  const symbol = CURRENCY_SYMBOLS[currencyCode] || currencyCode;
  return `${symbol} ${number}`;
}
