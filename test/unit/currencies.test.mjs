import assert from 'node:assert/strict';
import {
  CURRENCY_CODES,
  CURRENCY_SYMBOLS,
  RECOGNIZED_SYMBOLS,
  SHARED_SYMBOL_CANDIDATES,
  SYMBOL_ALIASES,
  SYMBOL_TO_CODES,
  CRYPTO_CURRENCY_CODES,
  POPULAR_CURRENCY_CODES,
  TARGET_CURRENCY_CODES,
  filterCurrencies,
  getDomainMappingChoices,
  getLocaleForCurrency,
  getTargetCurrencyChoices,
  guessCurrencyFromLocale,
  isAmbiguousSymbol,
  resolveCurrencyCode
} from '../../src/lib/currencies.mjs';

describe('resolveCurrencyCode', function () {
  it('passes a currency code straight through', function () {
    assert.equal(resolveCurrencyCode('EUR'), 'EUR');
  });

  it('is case-insensitive', function () {
    assert.equal(resolveCurrencyCode('eur'), 'EUR');
  });

  it('resolves an unambiguous symbol', function () {
    assert.equal(resolveCurrencyCode('₹'), 'INR');
  });

  it('takes the first candidate for an ambiguous symbol', function () {
    assert.equal(resolveCurrencyCode('$'), 'USD');
    assert.equal(resolveCurrencyCode('¥'), 'JPY');
    assert.equal(resolveCurrencyCode('kr'), 'SEK');
  });

  it('honours a preferred currency that is a candidate', function () {
    assert.equal(resolveCurrencyCode('kr', 'NOK'), 'NOK');
    assert.equal(resolveCurrencyCode('¥', 'CNY'), 'CNY');
  });

  it('ignores a preferred currency that is not a candidate', function () {
    assert.equal(resolveCurrencyCode('₹', 'EUR'), 'INR');
  });

  it('falls back to USD for an unknown symbol', function () {
    assert.equal(resolveCurrencyCode('§'), 'USD');
  });

  it('falls back to USD for non-string input', function () {
    assert.equal(resolveCurrencyCode(null), 'USD');
  });
});

describe('isAmbiguousSymbol', function () {
  it('is true for symbols shared by several currencies', function () {
    for (const symbol of ['$', '¥', 'kr', '£']) {
      assert.equal(isAmbiguousSymbol(symbol), true, `expected ${symbol} to be ambiguous`);
    }
  });

  it('is false for a symbol only one currency uses', function () {
    assert.equal(isAmbiguousSymbol('₹'), false);
  });

  it('is false for an unknown symbol', function () {
    assert.equal(isAmbiguousSymbol('§'), false);
  });
});

// `US$ 50` used to resolve as SGD, because `S$` matched inside it. Guarding
// symbols against matching mid-word fixed the misread but needed `US$` to be
// spellable in its own right.
describe('SYMBOL_ALIASES', function () {
  it('maps each nationalised dollar form to its own currency', function () {
    assert.deepEqual(SYMBOL_TO_CODES['US$'], ['USD']);
    assert.deepEqual(SYMBOL_TO_CODES['CA$'], ['CAD']);
    assert.deepEqual(SYMBOL_TO_CODES['AU$'], ['AUD']);
  });

  it('only targets currencies that exist', function () {
    for (const [symbol, codes] of Object.entries(SYMBOL_ALIASES)) {
      for (const code of codes) {
        assert.ok(CURRENCY_CODES.includes(code), `${symbol} -> unknown currency ${code}`);
      }
    }
  });

  it('offers every alias to the parser', function () {
    for (const symbol of Object.keys(SYMBOL_ALIASES)) {
      assert.ok(RECOGNIZED_SYMBOLS.includes(symbol), `${symbol} missing from RECOGNIZED_SYMBOLS`);
    }
  });

  it('lists no symbol twice', function () {
    assert.equal(new Set(RECOGNIZED_SYMBOLS).size, RECOGNIZED_SYMBOLS.length);
  });

  it('never changes a currency display symbol', function () {
    // formatAmount reads CURRENCY_SYMBOLS; an alias must not leak into it.
    for (const symbol of Object.keys(SYMBOL_ALIASES)) {
      assert.ok(
        !Object.values(CURRENCY_SYMBOLS).includes(symbol),
        `${symbol} must stay recognition-only`
      );
    }
  });
});

describe('SHARED_SYMBOL_CANDIDATES', function () {
  it('only targets currencies that exist', function () {
    for (const [symbol, codes] of Object.entries(SHARED_SYMBOL_CANDIDATES)) {
      for (const code of codes) {
        assert.ok(CURRENCY_CODES.includes(code), `${symbol} -> unknown currency ${code}`);
      }
    }
  });

  it('appends without displacing the symbol owner', function () {
    assert.equal(SYMBOL_TO_CODES['$'][0], 'USD');
    assert.equal(SYMBOL_TO_CODES['£'][0], 'GBP');
  });

  it('makes the dollar family selectable for a $ mapping', function () {
    for (const code of ['CAD', 'AUD', 'NZD', 'SGD', 'HKD']) {
      assert.ok(SYMBOL_TO_CODES['$'].includes(code), `${code} should be a $ candidate`);
    }
  });
});

describe('getDomainMappingChoices', function () {
  const choices = getDomainMappingChoices();

  it('offers only currencies a mapping can actually select', function () {
    for (const { code, symbol } of choices) {
      assert.equal(
        resolveCurrencyCode(symbol, code),
        code,
        `mapping to ${code} for ${symbol} would be ignored`
      );
    }
  });

  it('includes every candidate of an ambiguous symbol', function () {
    const offered = new Set(choices.map(choice => choice.code));
    for (const code of ['USD', 'CAD', 'AUD', 'ARS', 'JPY', 'CNY', 'SEK', 'NOK', 'DKK']) {
      assert.ok(offered.has(code), `${code} should be offered`);
    }
  });

  it('leaves out currencies whose symbol is unambiguous', function () {
    const offered = new Set(choices.map(choice => choice.code));
    assert.ok(!offered.has('INR'), 'INR has a symbol of its own and needs no mapping');
  });

  it('lists each currency once', function () {
    const codes = choices.map(choice => choice.code);
    assert.equal(new Set(codes).size, codes.length);
  });

  it('labels each choice with a display-cased symbol and a name', function () {
    const krona = choices.find(choice => choice.code === 'SEK');
    assert.equal(krona.symbol, 'kr', 'symbol should not be the uppercased lookup key');
    assert.equal(krona.name, 'Swedish Krona');
  });
});

describe('getLocaleForCurrency', function () {
  it('returns the currency\'s usual locale', function () {
    assert.equal(getLocaleForCurrency('JPY'), 'ja-JP');
  });

  it('falls back to en-US for a currency with no locale', function () {
    assert.equal(getLocaleForCurrency('BTC'), 'en-US');
  });
});

describe('TARGET_CURRENCY_CODES', function () {
  // The invariant the old hardcoded picker broke: it listed 165 currencies but
  // omitted LTC, which the parser reads happily off a page — so selecting a
  // target the extension could recognise was impossible.
  it('is a superset of everything the parser can recognise', function () {
    const targets = new Set(TARGET_CURRENCY_CODES);
    const missing = CURRENCY_CODES.filter(code => !targets.has(code));
    assert.deepEqual(missing, [], `not offerable as targets: ${missing.join(', ')}`);
  });

  it('is sorted and free of duplicates', function () {
    assert.deepEqual(TARGET_CURRENCY_CODES, [...new Set(TARGET_CURRENCY_CODES)].sort());
  });

  it('contains every popular and crypto code', function () {
    for (const code of [...POPULAR_CURRENCY_CODES, ...CRYPTO_CURRENCY_CODES]) {
      assert.ok(TARGET_CURRENCY_CODES.includes(code), `${code} is not offerable`);
    }
  });
});

describe('getTargetCurrencyChoices', function () {
  const choices = getTargetCurrencyChoices();

  it('returns one entry per target currency', function () {
    assert.equal(choices.length, TARGET_CURRENCY_CODES.length);
  });

  it('labels every entry with a valid group', function () {
    for (const choice of choices) {
      assert.ok(['popular', 'crypto', 'fiat'].includes(choice.group), choice.code);
    }
  });

  it('uses the display symbol when there is one', function () {
    const inr = choices.find(choice => choice.code === 'INR');
    assert.equal(inr.symbol, '₹');
    assert.equal(inr.name, 'Indian Rupee');
  });

  // ~94 targets are currencies the parser has no symbol for. They are still
  // perfectly valid things to convert *into*.
  it('falls back to the code for a currency with no known symbol', function () {
    const awg = choices.find(choice => choice.code === 'AWG');
    assert.equal(awg.symbol, 'AWG');
  });
});

describe('filterCurrencies', function () {
  const codes = (query, options) => filterCurrencies(query, options).map(choice => choice.code);

  it('puts an exact code match first', function () {
    assert.equal(codes('usd')[0], 'USD');
    assert.equal(codes('INR')[0], 'INR');
  });

  it('matches an exact symbol', function () {
    assert.equal(codes('₹')[0], 'INR');
  });

  it('finds currencies by a word in their name', function () {
    const rupees = codes('rupee');
    for (const code of ['INR', 'PKR', 'LKR', 'NPR', 'MUR', 'SCR']) {
      assert.ok(rupees.includes(code), `${code} missing from a search for "rupee"`);
    }
  });

  it('ranks a code prefix above a name substring', function () {
    const results = codes('do');
    assert.ok(results.indexOf('DOP') < results.indexOf('USD'),
      'DOP (code prefix) should beat USD (matches "Dollar")');
  });

  it('returns everything in picker order for an empty query', function () {
    const all = codes('');
    assert.equal(all.length, TARGET_CURRENCY_CODES.length);
    assert.deepEqual(all.slice(0, POPULAR_CURRENCY_CODES.length), POPULAR_CURRENCY_CODES);
  });

  it('treats whitespace as an empty query', function () {
    assert.deepEqual(codes('   '), codes(''));
  });

  it('returns nothing for a query that matches nothing', function () {
    assert.deepEqual(codes('zzzz'), []);
  });

  it('honours a limit', function () {
    assert.equal(codes('', { limit: 5 }).length, 5);
  });

  it('is case-insensitive', function () {
    assert.deepEqual(codes('KrOnA'), codes('krona'));
  });
});

describe('guessCurrencyFromLocale', function () {
  it('maps a region subtag to its currency', function () {
    assert.equal(guessCurrencyFromLocale('en-IN'), 'INR');
    assert.equal(guessCurrencyFromLocale('hi-IN'), 'INR');
    assert.equal(guessCurrencyFromLocale('de-DE'), 'EUR');
  });

  it('accepts underscores and lowercase regions', function () {
    assert.equal(guessCurrencyFromLocale('pt_br'), 'BRL');
  });

  it('returns null when there is no region or no match', function () {
    assert.equal(guessCurrencyFromLocale('en'), null);
    assert.equal(guessCurrencyFromLocale('xx-ZZ'), null);
    assert.equal(guessCurrencyFromLocale(''), null);
    assert.equal(guessCurrencyFromLocale(undefined), null);
  });
});
