/**
 * Currency parsing for selected text.
 *
 * Pure module: no DOM, no browser APIs. Every regex is built once at module
 * load rather than on each selection.
 */

import { CURRENCY_CODES, RECOGNIZED_SYMBOLS, resolveCurrencyCode } from './currencies.mjs';

// Characters that may separate groups of digits: period, comma, plain space,
// no-break space (U+00A0) and narrow no-break space (U+202F). The last two are
// what most European sites actually emit.
const GROUP_SEP = '[.,\\u00A0\\u202F ]';
const SPACES = '[\\u00A0\\u202F ]';

/**
 * A number, optionally negative and optionally grouped.
 *
 * The grouped alternative is listed first so that `1.234.567` is consumed whole
 * instead of the engine backtracking into the `234.567` substring. Grouping is
 * only accepted in runs of exactly three digits, which is what keeps
 * `1234.56` out of the grouped branch.
 *
 * The trailing lookahead makes the grouped branch all-or-nothing: without it,
 * `0.00123456` would match the `0.001` prefix and silently lose the rest.
 */
const NUMBER = `-?(?:\\d{1,3}(?:${GROUP_SEP}\\d{3})+(?:[.,]\\d{1,2})?(?!${GROUP_SEP}?\\d)|\\d+(?:[.,]\\d+)?)`;

function escapeRegExp(string) {
  return string.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

/**
 * Guard a symbol against matching inside a word.
 *
 * Symbols used to be spliced into the alternation raw, while codes have always
 * been guarded. That asymmetry was behind two classes of wrong answer:
 *
 *   - `R` (ZAR) matched the `r` in ordinary prose, so selecting
 *     `RE: Order 5 shipped` or `Room 204, Floor 3` popped up a ZAR conversion
 *     for a page with no currency on it at all.
 *   - `S$` (SGD) matched inside `US$`, so `US$ 50` converted as 50 Singapore
 *     dollars. `US$` is spelled out in SYMBOL_ALIASES so it still matches here.
 *
 * The guards are ASCII-only on purpose: they cover every symbol that actually
 * collides (`R`, `kr`, `Fr`, `Br`, `RM`, `Rp`, `Ft`, `S$`, ...), and staying off
 * `\p{L}` keeps these patterns out of unicode mode — `escapeRegExp` emits `\-`
 * and `\/`, which are a SyntaxError under the `u` flag.
 */
function symbolPattern(symbol) {
  const left = /^[A-Za-z]/.test(symbol) ? '(?<![A-Za-z])' : '';
  const right = /[A-Za-z]$/.test(symbol) ? '(?![A-Za-z])' : '';
  return `${left}${escapeRegExp(symbol)}${right}`;
}

// Longest symbols first so that `A$`, `HK$`, `US$` and `Mex$` win over a bare
// `$` at the same position.
function alternation(symbols) {
  return [...symbols]
    .sort((a, b) => b.length - a.length)
    .map(symbolPattern)
    .join('|');
}

const SYMBOL_ALTERNATION = alternation(RECOGNIZED_SYMBOLS);

/**
 * A lone ASCII letter is only a currency symbol in front of the amount.
 *
 * `R` (ZAR) is the only symbol this excludes. South African prices are written
 * `R 500`, never `500 R`, so accepting the trailing form bought nothing and cost
 * false positives on strings like `Version 2 R`. Non-letter one-character
 * symbols are untouched: `10.99$` and `15.50 €` are perfectly normal.
 */
const SUFFIX_SYMBOL_ALTERNATION = alternation(
  RECOGNIZED_SYMBOLS.filter(symbol => !/^[A-Za-z]$/.test(symbol))
);

// Codes must not sit next to letters (so `SOLD` is not `SOL`), but may sit next
// to digits (so `GBP50` and `50EUR` both parse). A plain `\b` would reject both.
const CODE_ALTERNATION = `(?<![A-Za-z])(?:${CURRENCY_CODES.join('|')})(?![A-Za-z])`;

const TOKEN = `(?:${SYMBOL_ALTERNATION}|${CODE_ALTERNATION})`;
const SUFFIX_TOKEN = `(?:${SUFFIX_SYMBOL_ALTERNATION}|${CODE_ALTERNATION})`;

/**
 * A leading minus sign.
 *
 * The lookbehind is what separates a sign from a range dash: in `Sale: 5 - $10`
 * the dash is preceded by a digit and a space, and treating it as a sign made
 * the extension report *minus* ten dollars. `-$10.99` and `Total: -$10` have no
 * digit in front of the dash and stay negative.
 */
const SIGN = '((?<!\\d\\s*)-)?';

// Order matters: the parenthesised (accounting-negative) forms are tested first,
// otherwise `($10.99)` would match the plain form and come back positive.
const PATTERNS = [
  { re: new RegExp(`\\(\\s*(${TOKEN})\\s*(${NUMBER})\\s*\\)`, 'i'), token: 1, number: 2, negate: true },
  { re: new RegExp(`\\(\\s*(${NUMBER})\\s*(${SUFFIX_TOKEN})\\s*\\)`, 'i'), token: 2, number: 1, negate: true },
  { re: new RegExp(`${SIGN}\\s*(${TOKEN})\\s*(${NUMBER})`, 'i'), token: 2, number: 3, sign: 1 },
  { re: new RegExp(`(${NUMBER})\\s*(${SUFFIX_TOKEN})`, 'i'), token: 2, number: 1 }
];

const HAS_DIGIT = /\d/;

/**
 * Runs that look like currency but are not, blanked out before matching.
 *
 * These used to reject the whole selection, which threw away the amount along
 * with the noise: `$25.99, delivered at 14:30` produced no popup because it
 * mentioned a time, and any sentence quoting a URL was ignored outright.
 * Masking keeps the rest of the selection usable. Nothing downstream reads
 * match offsets, so replacing with spaces is safe.
 */
const NOISE_PATTERNS = [
  // URLs carry query strings full of currency codes and amounts.
  /\S+:\/\/\S+/g,
  // Clock times look enough like decimals to be worth excluding.
  /\d{1,2}:\d{2}(?::\d{2})?/g
];

function maskNoise(text) {
  return NOISE_PATTERNS.reduce(
    (masked, pattern) => masked.replace(pattern, match => ' '.repeat(match.length)),
    text
  );
}

const CODE_PRESENCE = new RegExp(`(?<![A-Za-z])(?:${CURRENCY_CODES.join('|')})(?![A-Za-z])`, 'i');

const LOWERCASED_SYMBOLS = RECOGNIZED_SYMBOLS.map(symbol => symbol.toLowerCase());

/**
 * Turn a matched number string into a Number.
 *
 * Separator disambiguation, in order:
 *   1. Both `.` and `,` present -> the last one is the decimal separator.
 *   2. One kind, appearing more than once -> all are grouping separators.
 *   3. One kind, appearing once -> grouping if it is followed by exactly three
 *      digits and the leading part looks like a group (1-3 digits, not "0");
 *      decimal otherwise. This is what makes `1,000` a thousand and `76,95`
 *      seventy-six point nine five.
 *
 * @param {string} numberString
 * @returns {number} NaN when the string cannot be parsed.
 */
export function normalizeAndParseFloat(numberString) {
  if (typeof numberString !== 'string') {
    return NaN;
  }

  // Grouping spaces are never significant.
  let s = numberString.trim().replace(new RegExp(SPACES, 'g'), '');

  const negative = s.startsWith('-');
  s = s.replace(/-/g, '');

  const lastComma = s.lastIndexOf(',');
  const lastPeriod = s.lastIndexOf('.');

  let normalized;

  if (lastComma !== -1 && lastPeriod !== -1) {
    // Case 1: whichever comes last is the decimal separator.
    const decimalAt = Math.max(lastComma, lastPeriod);
    normalized = s.slice(0, decimalAt).replace(/[.,]/g, '') + '.' + s.slice(decimalAt + 1);
  } else if (lastComma === -1 && lastPeriod === -1) {
    normalized = s;
  } else {
    const sepAt = lastComma !== -1 ? lastComma : lastPeriod;
    const sepChar = s[sepAt];
    const occurrences = s.split(sepChar).length - 1;
    const head = s.slice(0, sepAt);
    const tail = s.slice(sepAt + 1);

    const isGrouping = occurrences > 1 ||
      (tail.length === 3 && head.length >= 1 && head.length <= 3 && head !== '0');

    normalized = isGrouping
      ? s.replace(/[.,]/g, '')
      : head.replace(/[.,]/g, '') + '.' + tail;
  }

  normalized = normalized.replace(/[^\d.]/g, '');

  const parsed = parseFloat(normalized);
  if (isNaN(parsed)) {
    return NaN;
  }

  return negative ? -parsed : parsed;
}

/**
 * Extract a currency amount from a piece of selected text.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {string} [options.preferredCurrency] Currency to prefer when the
 *        matched symbol is ambiguous (e.g. `$`, `¥`, `kr`). Comes from the
 *        user's per-domain mapping.
 * @returns {{currencyCode: string, value: number, symbol: string}|null}
 */
export function parseCurrencyFromText(text, options = {}) {
  if (typeof text !== 'string') {
    return null;
  }

  const haystack = maskNoise(text);

  if (!HAS_DIGIT.test(haystack)) {
    return null;
  }

  // Cheap reject before running the expensive alternations: the selection has
  // to mention a currency one way or another. Matched case-insensitively to
  // agree with the patterns below, which all carry the `i` flag — while this
  // check was case-sensitive, whether a false positive fired depended on
  // unrelated capitals elsewhere in the selection.
  const lowered = haystack.toLowerCase();
  const hasSymbol = LOWERCASED_SYMBOLS.some(symbol => lowered.includes(symbol));
  if (!hasSymbol && !CODE_PRESENCE.test(haystack)) {
    return null;
  }

  for (const pattern of PATTERNS) {
    const match = haystack.match(pattern.re);
    if (!match) {
      continue;
    }

    const value = normalizeAndParseFloat(match[pattern.number]);
    if (isNaN(value)) {
      continue;
    }

    const symbol = match[pattern.token];
    const explicitMinus = pattern.sign !== undefined && match[pattern.sign] === '-';
    const magnitude = Math.abs(value);

    let signed = value;
    if (pattern.negate) {
      signed = -magnitude;
    } else if (explicitMinus) {
      signed = -magnitude;
    }

    return {
      currencyCode: resolveCurrencyCode(symbol, options.preferredCurrency),
      value: signed,
      symbol: symbol
    };
  }

  return null;
}
