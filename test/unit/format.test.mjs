import assert from 'node:assert/strict';
import { formatAmount } from '../../src/lib/format.mjs';

describe('formatAmount', function () {
  it('formats a standard ISO currency', function () {
    assert.equal(formatAmount(1234.5, 'USD'), '$1,234.50');
  });

  it('uses the currency\'s own locale conventions', function () {
    // de-DE: dot grouping, comma decimal, trailing symbol.
    assert.match(formatAmount(1234.5, 'EUR'), /1\.234,50/);
  });

  it('respects currencies with no minor unit', function () {
    assert.doesNotMatch(formatAmount(1234, 'JPY'), /\.\d/);
  });

  // v1.3 called toLocaleString with style:'currency' directly. Intl only
  // accepts three-letter codes, so these threw a RangeError inside the
  // conversion promise and the user saw "Could not convert currency".
  describe('four-letter codes do not throw', function () {
    for (const code of ['DOGE', 'USDT']) {
      it(`formats ${code}`, function () {
        const output = formatAmount(420.69, code);
        assert.ok(output.includes('420'), `expected an amount in ${output}`);
      });
    }
  });

  it('falls back to the symbol for unknown codes', function () {
    assert.ok(formatAmount(5, 'DOGE').startsWith('Ð'));
  });

  it('keeps precision for sub-unit amounts', function () {
    // Two decimal places would render this as 0.00.
    assert.match(formatAmount(0.00004321, 'BTC'), /0\.00004321/);
  });

  it('handles zero', function () {
    assert.equal(formatAmount(0, 'USD'), '$0.00');
  });

  it('handles negative amounts', function () {
    assert.ok(formatAmount(-10.5, 'USD').includes('10.50'));
  });
});
