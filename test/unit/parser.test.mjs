import assert from 'node:assert/strict';
import { parseCurrencyFromText, normalizeAndParseFloat } from '../../src/lib/parser.mjs';

/** Assert that `text` parses to the given currency and value. */
function expectParse(text, currencyCode, value, options) {
  const result = parseCurrencyFromText(text, options);
  assert.ok(result, `expected ${JSON.stringify(text)} to parse, got null`);
  assert.equal(result.currencyCode, currencyCode, `currency for ${JSON.stringify(text)}`);
  assert.equal(result.value, value, `value for ${JSON.stringify(text)}`);
}

function expectNoParse(text) {
  assert.equal(parseCurrencyFromText(text), null, `expected ${JSON.stringify(text)} to be ignored`);
}

describe('parseCurrencyFromText', function () {
  describe('symbol before number', function () {
    it('matches a dollar amount', () => expectParse('$10.99', 'USD', 10.99));
    it('matches a euro amount with a space', () => expectParse('€ 15.50', 'EUR', 15.5));
    it('matches a pound amount without decimals', () => expectParse('£20', 'GBP', 20));
    it('matches a yen amount with a thousands separator', () => expectParse('¥1,000', 'JPY', 1000));
    it('matches bitcoin with many decimal places', () => expectParse('₿0.00123456', 'BTC', 0.00123456));
  });

  describe('number before symbol', function () {
    it('matches a dollar amount', () => expectParse('10.99$', 'USD', 10.99));
    it('matches a euro amount with a space', () => expectParse('15.50 €', 'EUR', 15.5));
    it('matches a pound amount', () => expectParse('20£', 'GBP', 20));
    it('matches a yen amount with a thousands separator', () => expectParse('1,000¥', 'JPY', 1000));
  });

  describe('code before number', function () {
    it('matches USD', () => expectParse('USD 45.99', 'USD', 45.99));
    it('matches EUR without decimals', () => expectParse('EUR 50', 'EUR', 50));
    it('matches GBP with no space', () => expectParse('GBP50', 'GBP', 50));
    it('matches JPY with a thousands separator', () => expectParse('JPY 10,000', 'JPY', 10000));
    it('matches BTC with many decimal places', () => expectParse('BTC 0.00123456', 'BTC', 0.00123456));
  });

  describe('code after number', function () {
    it('matches USD', () => expectParse('45.99 USD', 'USD', 45.99));
    it('matches EUR with no space', () => expectParse('50EUR', 'EUR', 50));
    it('matches GBP with a thousands separator', () => expectParse('1,000 GBP', 'GBP', 1000));
  });

  describe('negative values', function () {
    it('matches a negative dollar amount', () => expectParse('-$10.99', 'USD', -10.99));
    it('matches a negative euro amount with a space', () => expectParse('-€ 15.50', 'EUR', -15.5));
    it('matches a negative amount before a code', () => expectParse('-10.99 USD', 'USD', -10.99));
  });

  describe('parentheses (accounting negatives)', function () {
    // Previously these were checked against bespoke regexes written inside the
    // test file. The real parser tried the plain patterns first and returned a
    // positive number.
    it('handles a symbol before the number', () => expectParse('($10.99)', 'USD', -10.99));
    it('handles a symbol after the number', () => expectParse('(10.99$)', 'USD', -10.99));
    it('handles a code before the number', () => expectParse('(EUR 15.50)', 'EUR', -15.5));
    it('handles a code after the number', () => expectParse('(15.50 EUR)', 'EUR', -15.5));
    it('handles a space after the symbol', () => expectParse('($ 10.99)', 'USD', -10.99));
  });

  describe('thousands separators', function () {
    it('handles a comma separator', () => expectParse('$1,000.00', 'USD', 1000));
    it('handles several comma separators', () => expectParse('€1,000,000.50', 'EUR', 1000000.5));
    it('handles separators with a trailing code', () => expectParse('1,000,000.50 USD', 'USD', 1000000.5));
  });

  describe('mixed content', function () {
    it('finds a price inside a sentence', () =>
      expectParse('The product costs $19.99 plus shipping.', 'USD', 19.99));

    it('takes the first currency when several are present', () =>
      expectParse('Convert $100 USD to €92 EUR or £79 GBP', 'USD', 100));

    it('sees through HTML tags in the selection', () =>
      expectParse('<strong>€99.99</strong>', 'EUR', 99.99));
  });

  describe('cryptocurrency', function () {
    it('matches the bitcoin symbol', () => expectParse('₿0.5', 'BTC', 0.5));
    it('matches the ethereum symbol', () => expectParse('Ξ2.5', 'ETH', 2.5));
    it('matches a four-letter code', () => expectParse('DOGE 420.69', 'DOGE', 420.69));
  });

  describe('less common currencies', function () {
    it('matches Thai baht', () => expectParse('฿500', 'THB', 500));
    it('matches Indian rupees', () => expectParse('₹1,000', 'INR', 1000));
    it('matches Vietnamese dong', () => expectParse('₫20,000', 'VND', 20000));
  });

  describe('non-currency text is ignored', function () {
    it('ignores a dollar sign in code', () =>
      expectNoParse("const $element = document.getElementById('price');"));
    it('ignores currency codes inside URLs', () =>
      expectNoParse('https://example.com/products?currency=USD&amount=50'));
    it('ignores a bare number', () => expectNoParse('1234.56'));
    it('ignores percentages', () => expectNoParse('20% discount'));
    it('ignores clock times', () => expectNoParse('10:30 AM'));
    it('ignores codes that are ordinary words in context', () => expectNoParse('the DOT product'));
    it('ignores a code with no amount', () => expectNoParse('ADA lovelace'));
    it('ignores non-string input', () => assert.equal(parseCurrencyFromText(null), null));
  });

  // Regressions for bugs found in v1.3.
  describe('regression: mixed-case symbols (was: always USD)', function () {
    it('resolves kr to SEK', () => expectParse('kr 250', 'SEK', 250));
    it('resolves Mex$ to MXN', () => expectParse('Mex$40', 'MXN', 40));
    it('resolves Fr to CHF', () => expectParse('Fr 12.50', 'CHF', 12.5));
    it('resolves Kč to CZK', () => expectParse('Kč 99', 'CZK', 99));
    it('resolves Rp to IDR', () => expectParse('Rp 50.000', 'IDR', 50000));
    it('resolves Ft to HUF', () => expectParse('Ft 1.500', 'HUF', 1500));
    it('resolves zł to PLN', () => expectParse('zł 20', 'PLN', 20));
  });

  describe('regression: ambiguous symbols honour the domain mapping', function () {
    it('gives JPY for ¥ by default', () => expectParse('¥1000', 'JPY', 1000));

    it('gives CNY for ¥ when the domain maps to CNY', () =>
      expectParse('¥1000', 'CNY', 1000, { preferredCurrency: 'CNY' }));

    it('gives NOK for kr when the domain maps to NOK', () =>
      expectParse('kr 250', 'NOK', 250, { preferredCurrency: 'NOK' }));

    it('gives ARS for $ when the domain maps to ARS', () =>
      expectParse('$50', 'ARS', 50, { preferredCurrency: 'ARS' }));

    it('ignores a mapping that is not a candidate for the symbol', () =>
      expectParse('$50', 'USD', 50, { preferredCurrency: 'JPY' }));

    it('ignores a mapping when the code was explicit', () =>
      expectParse('50 JPY', 'JPY', 50, { preferredCurrency: 'CNY' }));
  });

  describe('regression: single comma no longer divides by 1000', function () {
    // v1.3 parsed every one of these as thousandths: ¥1,000 came out as 1.
    it('reads ¥1,000 as one thousand', () => expectParse('¥1,000', 'JPY', 1000));
    it('reads ₹1,000 as one thousand', () => expectParse('₹1,000', 'INR', 1000));
    it('reads ₫20,000 as twenty thousand', () => expectParse('₫20,000', 'VND', 20000));
    it('reads JPY 10,000 as ten thousand', () => expectParse('JPY 10,000', 'JPY', 10000));
  });

  describe('regression: European number formats', function () {
    it('reads dot-grouped thousands', () => expectParse('1.234.567 IDR', 'IDR', 1234567));
    it('reads dot grouping with a comma decimal', () => expectParse('1.234,56 EUR', 'EUR', 1234.56));
    it('reads space-grouped thousands', () => expectParse('1 234,56 EUR', 'EUR', 1234.56));
    it('reads a no-break space as grouping', () => expectParse('1 234,56 EUR', 'EUR', 1234.56));
    it('reads a comma decimal', () => expectParse('€10,50', 'EUR', 10.5));
  });

  // Symbols were spliced into the alternation raw while codes were guarded
  // against sitting next to letters. So `R` (ZAR) matched the `r` inside
  // ordinary words, and `S$` (SGD) matched inside `US$`.
  describe('regression: symbols respect word boundaries', function () {
    it('reads US$ as dollars, not the S$ inside it', () => expectParse('US$ 50', 'USD', 50));
    it('reads US$ with no space', () => expectParse('US$50', 'USD', 50));
    it('reads CA$ as Canadian dollars', () => expectParse('CA$ 20', 'CAD', 20));
    it('reads CAN$ as Canadian dollars', () => expectParse('CAN$ 20', 'CAD', 20));
    it('reads AU$ as Australian dollars', () => expectParse('AU$ 99', 'AUD', 99));
    it('reads NZ$ as New Zealand dollars', () => expectParse('NZ$ 5', 'NZD', 5));
    it('reads SG$ as Singapore dollars', () => expectParse('SG$ 5', 'SGD', 5));

    it('ignores the r in "Order"', () => expectNoParse('RE: Order 5 shipped'));
    it('ignores the r in "Floor"', () => expectNoParse('Room 204, Floor 3'));
    it('ignores the r in "Chapter"', () => expectNoParse('FROM: Chapter 4'));

    // ZAR is written `R 500`, never `500 R`, so a lone letter only counts in
    // front of the amount. Non-letter one-character symbols are unaffected.
    it('ignores a trailing lone R', () => expectNoParse('Version 2 R'));
    it('still reads a leading R as rand', () => expectParse('R 500', 'ZAR', 500));
    it('still reads a trailing dollar sign', () => expectParse('10.99$', 'USD', 10.99));
    it('still reads a trailing euro sign', () => expectParse('15.50 €', 'EUR', 15.5));
  });

  // These used to reject the entire selection, throwing away the amount along
  // with the noise.
  describe('regression: times and URLs are masked, not fatal', function () {
    it('parses an amount alongside a clock time', () =>
      expectParse('$25.99, delivered at 14:30', 'USD', 25.99));
    it('parses an amount alongside a URL', () =>
      expectParse('Buy at https://shop.example.com/?c=EUR for $20', 'USD', 20));
    it('still ignores a bare time', () => expectNoParse('10:30 AM'));
    it('still ignores a bare URL', () =>
      expectNoParse('https://example.com/prices?currency=USD&amount=100'));
  });

  // `Sale: 5 - $10` came back as *minus* ten dollars.
  describe('regression: a range dash is not a minus sign', function () {
    it('reads a dash between numbers as a range', () => expectParse('Sale: 5 - $10', 'USD', 10));
    it('still reads a leading minus as negative', () => expectParse('-$10.99', 'USD', -10.99));
    it('still reads a minus after a word as negative', () => expectParse('Total: -$10', 'USD', -10));
  });

  // A `$` price on a Canadian or Australian store is that store's own currency.
  // CAD was not a candidate for `$`, so the mapping was silently ignored.
  describe('regression: dollar-family domain mappings apply', function () {
    it('gives CAD for $ when the domain maps to CAD', () =>
      expectParse('$19.99', 'CAD', 19.99, { preferredCurrency: 'CAD' }));
    it('gives AUD for $ when the domain maps to AUD', () =>
      expectParse('$19.99', 'AUD', 19.99, { preferredCurrency: 'AUD' }));
    it('still defaults to USD with no mapping', () => expectParse('$19.99', 'USD', 19.99));
    it('gives EGP for £ when the domain maps to EGP', () =>
      expectParse('£30', 'EGP', 30, { preferredCurrency: 'EGP' }));
    it('still defaults to GBP with no mapping', () => expectParse('£30', 'GBP', 30));
  });

  describe('regression: prose is no longer rejected for containing "="', function () {
    it('parses an amount after an equals sign', () => expectParse('Total = $50', 'USD', 50));
  });
});

describe('normalizeAndParseFloat', function () {
  const cases = [
    ['1234', 1234],
    ['1,234', 1234],
    ['1.234', 1234],
    ['1,000', 1000],
    ['10,000', 10000],
    ['76,95', 76.95],
    ['10.99', 10.99],
    ['0.5', 0.5],
    ['0,5', 0.5],
    ['0.123', 0.123],
    ['0.00123456', 0.00123456],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['1.234.567', 1234567],
    ['1,234,567', 1234567],
    ['1 234,56', 1234.56],
    ['1 234 567', 1234567],
    ['-10.99', -10.99]
  ];

  for (const [input, expected] of cases) {
    it(`parses ${JSON.stringify(input)} as ${expected}`, function () {
      assert.equal(normalizeAndParseFloat(input), expected);
    });
  }

  it('returns NaN for non-numeric input', function () {
    assert.ok(Number.isNaN(normalizeAndParseFloat('abc')));
  });

  it('returns NaN for non-string input', function () {
    assert.ok(Number.isNaN(normalizeAndParseFloat(null)));
  });
});
