import assert from 'node:assert/strict';
import { CURRENCY_NAMES, getCurrencyName } from '../../src/lib/currency-names.mjs';

describe('CURRENCY_NAMES', function () {
  const codes = Object.keys(CURRENCY_NAMES);

  it('covers every currency the rate API serves as a target', function () {
    assert.equal(codes.length, 166);
  });

  it('uses three- or four-letter uppercase codes as keys', function () {
    for (const code of codes) {
      assert.match(code, /^[A-Z]{3,4}$/, `${code} is not a currency code`);
    }
  });

  it('gives every code a real name rather than echoing the code', function () {
    for (const code of codes) {
      const name = CURRENCY_NAMES[code];
      assert.equal(typeof name, 'string');
      assert.notEqual(name.trim(), '');
      assert.notEqual(name, code, `${code} has no display name`);
    }
  });

  // The names were extracted from 165 hardcoded <option> tags, one of which
  // (BAM) had its text split across two lines. A naive one-line extraction
  // silently produced an empty name for it.
  it('kept the multi-line option text intact', function () {
    assert.equal(CURRENCY_NAMES.BAM, 'Bosnia-Herzegovina Convertible Mark');
  });

  it('includes LTC, which the old hardcoded list omitted', function () {
    assert.equal(CURRENCY_NAMES.LTC, 'Litecoin');
  });
});

describe('getCurrencyName', function () {
  it('returns the display name', function () {
    assert.equal(getCurrencyName('INR'), 'Indian Rupee');
  });

  it('falls back to the code for anything unknown', function () {
    assert.equal(getCurrencyName('ZZZ'), 'ZZZ');
  });
});
