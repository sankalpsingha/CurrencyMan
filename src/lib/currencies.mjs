/**
 * Currency reference data.
 *
 * Pure module: no DOM, no browser APIs. Imported by the content script and
 * exercised directly by the unit tests.
 */

import { CURRENCY_NAMES, getCurrencyName } from './currency-names.mjs';

export { getCurrencyName };

// Canonical code -> display symbol. Order matters: when two currencies share a
// symbol, the one listed first is the default for that symbol.
export const CURRENCY_SYMBOLS = {
  // Major currency symbols
  'USD': '$',
  'EUR': '€',
  'GBP': '£',
  'JPY': '¥',
  'INR': '₹',
  'CNY': '¥',
  'AUD': 'A$',
  'CAD': 'C$',
  'CHF': 'Fr',
  'HKD': 'HK$',
  'SGD': 'S$',
  'NZD': 'NZ$',
  'ZAR': 'R',
  'RUB': '₽',
  'KRW': '₩',
  'THB': '฿',
  'MXN': 'Mex$',
  'BRL': 'R$',
  'PLN': 'zł',
  'SEK': 'kr',
  'NOK': 'kr',
  'DKK': 'kr',
  'ILS': '₪',
  'TRY': '₺',
  'SAR': '﷼',
  'AED': 'د.إ',
  'PHP': '₱',
  'CZK': 'Kč',
  'IDR': 'Rp',
  'MYR': 'RM',
  'HUF': 'Ft',
  'CLP': 'CLP$',
  'TWD': 'NT$',
  'ARS': '$',
  'COP': 'COL$',
  'PEN': 'S/',
  'VND': '₫',
  'UAH': '₴',
  'EGP': 'E£',
  'CRC': '₡',
  'QAR': 'QR',
  'NGN': '₦',
  'MAD': 'MAD',
  'KWD': 'KD',
  'BHD': 'BD',
  'OMR': 'OMR',
  'JOD': 'JD',
  'DZD': 'DA',
  'TND': 'DT',
  'LBP': 'L£',
  'PKR': '₨',
  'BDT': '৳',
  'KES': 'KSh',
  'GHS': 'GH₵',
  'UGX': 'USh',
  'TZS': 'TSh',
  'RWF': 'RF',
  'ETB': 'Br',
  'XAF': 'FCFA',
  'XOF': 'CFA',
  'XPF': 'CFPF',
  'BTC': '₿',
  'ETH': 'Ξ',
  'LTC': 'Ł',
  'XRP': 'XRP',
  'DOGE': 'Ð',
  'USDT': '₮',
  'BNB': 'BNB',
  'SOL': 'SOL',
  'ADA': 'ADA',
  'DOT': 'DOT',
  'TRX': 'TRX'
};

export const CURRENCY_CODES = Object.keys(CURRENCY_SYMBOLS);

/**
 * Symbols recognised in page text but never used for display.
 *
 * The nationalised dollar forms are the reason this exists. `US$ 50` used to
 * come back as SGD, because the parser matched the `S$` sitting inside it —
 * `S$` is a real symbol and nothing stopped it matching mid-token. The parser
 * now refuses to start a letter-initial symbol immediately after a letter,
 * which fixes the misread but would leave `US$` matching nothing at all, so the
 * whole form has to be spellable in its own right.
 *
 * Kept separate from CURRENCY_SYMBOLS because that map is also the code ->
 * display symbol table used by formatAmount: an entry here must never change
 * how an amount is rendered.
 */
export const SYMBOL_ALIASES = {
  'US$': ['USD'],
  'CA$': ['CAD'],
  'CAN$': ['CAD'],
  'AU$': ['AUD'],
  'SG$': ['SGD']
};

/**
 * Currencies that share a symbol without owning it in CURRENCY_SYMBOLS.
 *
 * A Canadian store writes `$19.99`, not `C$19.99` — the prefixed forms above are
 * disambiguations used when more than one currency is in play, not how a site
 * prices things for its own market. Since the display table can only give `$` to
 * one currency, every other dollar was absent from `$`'s candidate list, and a
 * domain mapping is honoured only for a candidate. So `amazon.ca -> CAD`, the
 * most obvious use of the whole feature, silently did nothing.
 *
 * Order still decides the default, and these are appended, so a bare `$` with no
 * mapping remains USD.
 */
export const SHARED_SYMBOL_CANDIDATES = {
  '$': ['CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN', 'CLP', 'COP', 'TWD'],
  '£': ['EGP', 'LBP']
};

/**
 * Uppercased symbol -> every currency code that uses it, in declaration order.
 *
 * Two reasons this exists rather than scanning CURRENCY_SYMBOLS directly:
 *   1. Lookups uppercase their input, so the keys must be uppercased too —
 *      otherwise 'kr', 'Fr', 'Rp', 'Mex$' and friends never match.
 *   2. Symbols are genuinely ambiguous ($ -> USD/ARS, ¥ -> JPY/CNY,
 *      kr -> SEK/NOK/DKK). Keeping every candidate lets a domain mapping pick
 *      the right one instead of silently taking the first.
 *
 * The two extra tables are merged in afterwards and only ever append, so a
 * symbol that is a currency's own display symbol keeps that currency as its
 * first candidate — and therefore as the default when no mapping applies.
 */
export const SYMBOL_TO_CODES = Object.entries(CURRENCY_SYMBOLS).reduce((acc, [code, symbol]) => {
  const key = symbol.toUpperCase();
  (acc[key] = acc[key] || []).push(code);
  return acc;
}, {});

for (const table of [SYMBOL_ALIASES, SHARED_SYMBOL_CANDIDATES]) {
  for (const [symbol, codes] of Object.entries(table)) {
    const key = symbol.toUpperCase();
    const candidates = (SYMBOL_TO_CODES[key] = SYMBOL_TO_CODES[key] || []);
    for (const code of codes) {
      if (!candidates.includes(code)) {
        candidates.push(code);
      }
    }
  }
}

/**
 * Every symbol the parser should look for, in the casing it is written in.
 *
 * SYMBOL_TO_CODES cannot serve this purpose: its keys are uppercased, and the
 * parser needs the original casing to build its alternation. Only SYMBOL_ALIASES
 * contributes here — SHARED_SYMBOL_CANDIDATES adds no new spellings, just more
 * meanings for symbols the display table already covers.
 */
export const RECOGNIZED_SYMBOLS = [
  ...new Set([...Object.values(CURRENCY_SYMBOLS), ...Object.keys(SYMBOL_ALIASES)])
];

/**
 * Resolve a matched symbol or code to a currency code.
 *
 * @param {string} text        The symbol or code captured from the selection.
 * @param {string} [preferred] A currency the caller would rather have (from a
 *                             domain mapping). Honoured only when the symbol is
 *                             ambiguous and `preferred` is one of its candidates.
 * @returns {string} A currency code; 'USD' when nothing matches.
 */
export function resolveCurrencyCode(text, preferred) {
  if (typeof text !== 'string') {
    return 'USD';
  }

  const normalized = text.trim().toUpperCase();

  // Already a currency code.
  if (CURRENCY_CODES.includes(normalized)) {
    return normalized;
  }

  const candidates = SYMBOL_TO_CODES[normalized];
  if (!candidates) {
    return 'USD';
  }

  if (preferred && candidates.includes(preferred)) {
    return preferred;
  }

  return candidates[0];
}

/**
 * The currencies a domain mapping can meaningfully be set to, each paired with
 * the symbol it disambiguates.
 *
 * A mapping only ever takes effect when the selected currency is one of the
 * candidates for the matched symbol (see resolveCurrencyCode), so offering
 * anything else in the UI promises an effect that never happens — which is
 * exactly what the popup used to do, listing ten majors while omitting every
 * `kr` candidate, the single most ambiguous symbol there is.
 *
 * @returns {Array<{code: string, symbol: string, name: string}>}
 */
export function getDomainMappingChoices() {
  const choices = [];
  const seen = new Set();

  // Driven by the candidate map, not by each currency's own display symbol:
  // CAD's display symbol is the unambiguous `C$`, but CAD is a candidate for the
  // very ambiguous `$`, and that is what a mapping resolves.
  for (const [symbol, codes] of Object.entries(SYMBOL_TO_CODES)) {
    if (codes.length < 2) {
      continue;
    }

    // SYMBOL_TO_CODES keys are uppercased for lookup; the first candidate is the
    // currency that owns the symbol, so its display form has the right casing
    // to put in front of a user ('kr', not 'KR').
    const display = CURRENCY_SYMBOLS[codes[0]] || symbol;

    for (const code of codes) {
      if (seen.has(code)) {
        continue;
      }
      seen.add(code);
      choices.push({ code, symbol: display, name: getCurrencyName(code) });
    }
  }

  return choices;
}

/** True when a symbol maps to more than one currency (e.g. '$', '¥', 'kr'). */
export function isAmbiguousSymbol(text) {
  if (typeof text !== 'string') {
    return false;
  }
  const candidates = SYMBOL_TO_CODES[text.trim().toUpperCase()];
  return Boolean(candidates) && candidates.length > 1;
}

// Most common locale per currency, used to format amounts the way a reader of
// that currency expects.
const CURRENCY_LOCALES = {
  'USD': 'en-US',
  'EUR': 'de-DE',
  'GBP': 'en-GB',
  'JPY': 'ja-JP',
  'CNY': 'zh-CN',
  'INR': 'en-IN',
  'AUD': 'en-AU',
  'CAD': 'en-CA',
  'CHF': 'de-CH',
  'HKD': 'zh-HK',
  'SGD': 'zh-SG',
  'NZD': 'en-NZ',
  'ZAR': 'en-ZA',
  'RUB': 'ru-RU',
  'KRW': 'ko-KR',
  'THB': 'th-TH',
  'MXN': 'es-MX',
  'BRL': 'pt-BR',
  'PLN': 'pl-PL',
  'SEK': 'sv-SE',
  'NOK': 'no-NO',
  'DKK': 'da-DK',
  'ILS': 'he-IL',
  'TRY': 'tr-TR',
  'SAR': 'ar-SA',
  'AED': 'ar-AE',
  'PHP': 'en-PH',
  'CZK': 'cs-CZ',
  'IDR': 'id-ID',
  'MYR': 'ms-MY',
  'HUF': 'hu-HU',
  'CLP': 'es-CL',
  'TWD': 'zh-TW',
  'ARS': 'es-AR',
  'COP': 'es-CO',
  'PEN': 'es-PE',
  'VND': 'vi-VN',
  'UAH': 'uk-UA',
  'EGP': 'ar-EG',
  'CRC': 'es-CR',
  'QAR': 'ar-QA',
  'NGN': 'en-NG',
  'MAD': 'ar-MA',
  'KWD': 'ar-KW',
  'BHD': 'ar-BH',
  'OMR': 'ar-OM',
  'JOD': 'ar-JO',
  'DZD': 'ar-DZ',
  'TND': 'ar-TN',
  'LBP': 'ar-LB',
  'PKR': 'ur-PK',
  'BDT': 'bn-BD',
  'KES': 'sw-KE',
  'GHS': 'en-GH',
  'UGX': 'en-UG',
  'TZS': 'sw-TZ',
  'RWF': 'rw-RW',
  'ETB': 'am-ET',
  'XAF': 'fr-CM',
  'XOF': 'fr-SN',
  'XPF': 'fr-PF'
};

export function getLocaleForCurrency(currencyCode) {
  return CURRENCY_LOCALES[currencyCode] || 'en-US';
}

/**
 * Every currency offerable as a conversion target, sorted by code.
 *
 * A strict superset of CURRENCY_CODES, and that relationship is the invariant
 * worth protecting: anything the parser can *recognise* on a page must also be
 * *selectable* as a target. The old hardcoded picker in popup.html violated it
 * — it listed 165 currencies but omitted LTC, which the parser reads happily.
 */
export const TARGET_CURRENCY_CODES = Object.keys(CURRENCY_NAMES).sort();

/** Shown first in an unfiltered picker. The old "Major Currencies" group. */
export const POPULAR_CURRENCY_CODES = [
  'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'INR', 'HKD'
];

export const CRYPTO_CURRENCY_CODES = [
  'BTC', 'ETH', 'USDT', 'BNB', 'XRP', 'SOL', 'ADA', 'DOGE', 'TRX', 'DOT', 'LTC'
];

const POPULAR_RANK = new Map(POPULAR_CURRENCY_CODES.map((code, i) => [code, i]));
const CRYPTO_SET = new Set(CRYPTO_CURRENCY_CODES);

function groupOf(code) {
  if (POPULAR_RANK.has(code)) return 'popular';
  return CRYPTO_SET.has(code) ? 'crypto' : 'fiat';
}

/**
 * Every target currency as a renderable choice.
 *
 * `symbol` falls back to the code, because the display table only covers the 72
 * currencies the parser knows — the other ~94 are perfectly valid targets that
 * simply have no symbol we recognise in page text.
 *
 * @returns {Array<{code: string, name: string, symbol: string, group: 'popular'|'crypto'|'fiat'}>}
 */
export function getTargetCurrencyChoices() {
  return TARGET_CURRENCY_CODES.map(code => ({
    code,
    name: getCurrencyName(code),
    symbol: CURRENCY_SYMBOLS[code] || code,
    group: groupOf(code)
  }));
}

/**
 * Rank a choice against a query. Lower is better; -1 means no match.
 *
 * The tiers exist so that typing a code beats an accidental substring hit
 * elsewhere: 'INR' must not rank below 'Indian Rupee' matching some other
 * currency's description. Word-prefix beats bare substring for the same reason
 * — searching "kron" should surface the Krona/Krone currencies before anything
 * that merely contains those letters mid-word.
 */
function rankChoice(choice, query, upperQuery) {
  if (choice.code === upperQuery || choice.symbol.toUpperCase() === upperQuery) {
    return 0;
  }
  if (choice.code.startsWith(upperQuery)) {
    return 1;
  }

  const name = choice.name.toLowerCase();
  if (name.startsWith(query)) {
    return 2;
  }
  // Word-prefix anywhere in the name: "rupee" matches "Indian Rupee".
  for (const word of name.split(/[\s-]+/)) {
    if (word.startsWith(query)) {
      return 2;
    }
  }

  return name.includes(query) ? 3 : -1;
}

/**
 * Search the target currencies, best match first.
 *
 * Deliberately pure and deliberately not part of the combobox: ranking quality
 * over 166 entries is the difference between a picker that feels instant and
 * one that feels wrong, and it is far easier to tune against unit tests than by
 * clicking. An empty query returns everything in picker order rather than
 * nothing, so the same function drives the unfiltered list.
 *
 * @param {string} query
 * @param {{limit?: number}} [options] limit 0 means "no limit".
 * @returns {Array<{code, name, symbol, group}>}
 */
export function filterCurrencies(query, { limit = 0 } = {}) {
  const choices = getTargetCurrencyChoices();
  const trimmed = typeof query === 'string' ? query.trim() : '';

  let result;

  if (trimmed === '') {
    // Picker order, not code order: populars, then crypto, then the long tail.
    const weight = { popular: 0, crypto: 1, fiat: 2 };
    result = choices.sort((a, b) =>
      weight[a.group] - weight[b.group] ||
      (POPULAR_RANK.get(a.code) ?? 0) - (POPULAR_RANK.get(b.code) ?? 0) ||
      (a.code < b.code ? -1 : 1)
    );
  } else {
    const lower = trimmed.toLowerCase();
    const upper = trimmed.toUpperCase();

    result = choices
      .map(choice => ({ choice, rank: rankChoice(choice, lower, upper) }))
      .filter(entry => entry.rank !== -1)
      .sort((a, b) =>
        a.rank - b.rank ||
        // Populars win ties, so "do" offers DOP before DOGE only because the
        // former is neither; between a popular and a non-popular, popular wins.
        (POPULAR_RANK.get(a.choice.code) ?? 99) - (POPULAR_RANK.get(b.choice.code) ?? 99) ||
        (a.choice.code < b.choice.code ? -1 : 1)
      )
      .map(entry => entry.choice);
  }

  return limit > 0 ? result.slice(0, limit) : result;
}

/**
 * Guess a currency from a BCP 47 locale, for picking a sensible default before
 * the user has chosen one.
 *
 * Matches on the region subtag rather than the whole string so that 'en-IN' and
 * 'hi-IN' both give INR. Returns null rather than a guess when the region is
 * unknown, so callers can fall back deliberately.
 *
 * @param {string} locale
 * @returns {string|null}
 */
export function guessCurrencyFromLocale(locale) {
  if (typeof locale !== 'string' || locale === '') {
    return null;
  }

  const region = locale.replace(/_/g, '-').split('-')[1];
  if (!region) {
    return null;
  }

  const wanted = region.toUpperCase();
  for (const [code, currencyLocale] of Object.entries(CURRENCY_LOCALES)) {
    if (currencyLocale.split('-')[1] === wanted) {
      return code;
    }
  }

  return null;
}
