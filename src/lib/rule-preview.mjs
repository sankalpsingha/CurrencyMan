/**
 * Wording for the "this is what the rule does" preview.
 *
 * Pure module: no DOM, no browser APIs.
 *
 * A site rule only changes which currency an ambiguous symbol means, which is
 * hard to picture from a domain and a code alone — the old UI gave you a toast
 * and left you to trust it. Spelling out the whole chain is the point.
 */

import { formatAmount } from './format.mjs';
import { getCurrencyName } from './currencies.mjs';

/** A fixed illustrative amount. Nothing is fetched on the user's behalf. */
export const PREVIEW_AMOUNT = 19.99;

/**
 * @param {object} input
 * @param {string} input.domain      Normalised domain the rule applies to.
 * @param {string} input.code        Currency the rule selects.
 * @param {string} input.symbol      The shared symbol the rule disambiguates.
 * @param {string} input.defaultCode What that symbol means without the rule.
 * @param {string} input.target      The user's target currency.
 * @param {number|null} input.rate   Units of target per unit of code.
 * @returns {{full: string, compact: string, hasAmount: boolean}}
 */
export function buildRulePreview({ domain, code, symbol, defaultCode, target, rate }) {
  const source = `${symbol}${PREVIEW_AMOUNT}`;
  const changesSomething = code !== defaultCode;

  const hasAmount = typeof rate === 'number' && Number.isFinite(rate);

  if (!hasAmount) {
    // Never invent a number. Explain the reinterpretation instead — that is
    // the half of the story which does not depend on the network.
    const instead = changesSomething
      ? ` instead of ${getCurrencyName(defaultCode)}`
      : '';

    return {
      full: `On ${domain}, “${symbol}” will mean ${getCurrencyName(code)}${instead}.`,
      compact: `“${symbol}” means ${code}`,
      hasAmount: false
    };
  }

  const converted = formatAmount(PREVIEW_AMOUNT * rate, target);
  const suffix = changesSomething ? ` (instead of ${defaultCode})` : '';

  return {
    full: `On ${domain}, ${source} reads as ${code} ${PREVIEW_AMOUNT} → ${converted}${suffix}`,
    compact: `${source} → ${converted}`,
    hasAmount: true
  };
}
