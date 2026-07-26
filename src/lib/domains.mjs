/**
 * Domain matching, normalisation and TLD-based currency guessing.
 *
 * Pure module: no DOM, no browser APIs. The walk-up matcher used to live in the
 * content script and the TLD map in the popup, which meant neither was tested
 * and the "disabled on this site" feature had nowhere to borrow the walk-up
 * semantics from.
 */

/**
 * Find the most specific rule covering a host, walking up from
 * `shop.example.com` to `example.com`.
 *
 * @param {string} hostname
 * @param {(domain: string) => boolean} has Tests one candidate domain.
 * @returns {string|null} The matching domain, or null.
 */
export function findDomainRule(hostname, has) {
  if (typeof hostname !== 'string') {
    return null;
  }

  // A trailing dot is a valid absolute hostname but never how a rule is typed.
  let domain = hostname.toLowerCase().replace(/\.$/, '');

  while (domain) {
    if (has(domain)) {
      return domain;
    }
    const nextDot = domain.indexOf('.');
    if (nextDot === -1) {
      break;
    }
    domain = domain.substring(nextDot + 1);
  }

  return null;
}

/**
 * The domain whose currency mapping applies to a host, or null.
 *
 * @param {string} hostname
 * @param {Record<string, string>} domainMappings
 */
export function findMappingDomain(hostname, domainMappings) {
  const mappings = domainMappings || {};
  return findDomainRule(hostname, domain => domain in mappings);
}

/**
 * True when the extension has been switched off for a host.
 *
 * Uses the same walk-up as the currency mappings, so disabling `example.com`
 * also covers `shop.example.com` — anything else would surprise a user who
 * turned the extension off for "that site".
 *
 * @param {string} hostname
 * @param {string[]} disabledDomains
 */
export function isDomainDisabled(hostname, disabledDomains) {
  if (!Array.isArray(disabledDomains) || disabledDomains.length === 0) {
    return false;
  }
  const disabled = new Set(disabledDomains.map(entry => String(entry).toLowerCase()));
  return findDomainRule(hostname, domain => disabled.has(domain)) !== null;
}

// A hostname label: letters, digits and hyphens, not starting or ending with a
// hyphen. Deliberately ASCII — an IDN pasted in raw would not match the
// `location.hostname` we compare against anyway, which is always punycode.
const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Turn whatever the user typed into a domain a rule can be stored under.
 *
 * Accepts a bare host, a full URL, uppercase, a port and a trailing dot. Strips
 * a leading `www.`, which is safe precisely because findDomainRule walks up: a
 * rule on `amazon.ca` already covers `www.amazon.ca`, so keeping the prefix
 * would only produce rules that look more specific than they are.
 *
 * @param {string} input
 * @returns {{ok: true, domain: string} | {ok: false, error: string}}
 */
export function normalizeDomain(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    return { ok: false, error: 'Enter a domain, for example amazon.ca' };
  }

  let value = input.trim().toLowerCase();

  // Tolerate a pasted URL. Everything after the authority is irrelevant, and so
  // are the scheme, credentials and port.
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split('/')[0].split('?')[0].split('#')[0];
  value = value.replace(/^[^@]*@/, '');
  value = value.split(':')[0];
  value = value.replace(/\.$/, '');
  value = value.replace(/^www\./, '');

  if (value === '') {
    return { ok: false, error: 'Enter a domain, for example amazon.ca' };
  }

  if (IPV4.test(value)) {
    return { ok: false, error: 'IP addresses are not supported — use a domain name' };
  }

  const labels = value.split('.');
  if (labels.length < 2) {
    return { ok: false, error: `"${value}" needs a suffix, for example ${value}.com` };
  }

  if (!labels.every(label => LABEL.test(label))) {
    return { ok: false, error: 'That does not look like a domain name' };
  }

  return { ok: true, domain: value };
}

/**
 * Common TLD -> currency, used to pre-fill the picker when adding a site rule.
 * A guess, never a decision: the user always sees and can change it.
 */
export const TLD_CURRENCY_GUESS = Object.freeze({
  ca: 'CAD', uk: 'GBP', au: 'AUD', jp: 'JPY', in: 'INR', cn: 'CNY',
  hk: 'HKD', sg: 'SGD', nz: 'NZD', eu: 'EUR', de: 'EUR', fr: 'EUR',
  it: 'EUR', es: 'EUR', nl: 'EUR', be: 'EUR', at: 'EUR', ie: 'EUR',
  fi: 'EUR', pt: 'EUR', gr: 'EUR', ch: 'CHF', br: 'BRL', mx: 'MXN',
  ru: 'RUB', kr: 'KRW', za: 'ZAR'
});

/**
 * Guess the currency for a domain, restricted to codes the caller can offer.
 *
 * The restriction is the point. A mapping only takes effect when the chosen
 * currency is a candidate for an ambiguous symbol, so most of the table above
 * describes currencies a mapping could never select (a `₹` price is always
 * INR). Returning one of those would put a value in a picker that does not
 * contain it, blanking the control.
 *
 * @param {string} domain
 * @param {string[]} allowedCodes Typically getDomainMappingChoices() codes.
 * @returns {string|null}
 */
export function guessCurrencyForDomain(domain, allowedCodes) {
  if (typeof domain !== 'string' || !Array.isArray(allowedCodes)) {
    return null;
  }

  const tld = domain.toLowerCase().split('.').pop();
  const guess = TLD_CURRENCY_GUESS[tld];

  return guess && allowedCodes.includes(guess) ? guess : null;
}
