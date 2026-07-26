import assert from 'node:assert/strict';
import { buildConversionView, buildErrorView } from '../../src/lib/conversion-view.mjs';

const NOW = Date.UTC(2024, 4, 20, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function view(overrides = {}) {
  return buildConversionView({
    amount: 10.5,
    fromCurrency: 'USD',
    toCurrency: 'INR',
    value: 875.2,
    rate: 83.352381,
    now: NOW,
    ...overrides
  });
}

describe('buildConversionView', function () {
  it('formats both amounts in their own currency', function () {
    const result = view();
    assert.ok(result.from.includes('10.50'), result.from);
    assert.ok(result.to.includes('875.20'), result.to);
  });

  it('states the rate to six significant digits', function () {
    assert.equal(view().rateLine, '1 USD = 83.3524 INR');
  });

  // The rate arrives from the background alongside the value precisely so this
  // case has something to show — recovering it as value/amount would divide by
  // zero.
  it('still states a rate for a zero amount', function () {
    const result = view({ amount: 0, value: 0 });
    assert.equal(result.rateLine, '1 USD = 83.3524 INR');
    assert.ok(!result.rateLine.includes('Infinity'));
    assert.ok(!result.rateLine.includes('NaN'));
  });

  it('derives the rate when the background did not send one', function () {
    assert.equal(view({ rate: undefined }).rateLine, '1 USD = 83.3524 INR');
  });

  it('omits the rate line when it cannot be known', function () {
    assert.equal(view({ rate: undefined, amount: 0, value: 0 }).rateLine, '');
  });

  it('keeps sub-unit crypto amounts legible', function () {
    const result = view({
      fromCurrency: 'USD', toCurrency: 'BTC',
      amount: 100, value: 0.00152, rate: 0.0000152
    });
    assert.ok(!result.to.includes('0.00 '), result.to);
    assert.ok(result.to.includes('0.00152'), result.to);
  });

  describe('freshness', function () {
    it('reports live rates by default', function () {
      const result = view();
      assert.equal(result.ageLine, 'live rates');
      assert.equal(result.tone, 'ok');
    });

    it('reports the age of an expired rate', function () {
      const result = view({ staleSince: NOW - DAY });
      assert.equal(result.ageLine, 'rates from yesterday');
      assert.equal(result.tone, 'stale');
    });

    it('treats a same-day expired rate as today', function () {
      assert.equal(view({ staleSince: NOW - 3600000 }).ageLine, 'rates from earlier today');
    });
  });

  describe('site rule note', function () {
    it('is absent by default', function () {
      assert.equal(view().note, null);
    });

    it('names the rule that decided the currency', function () {
      const result = view({ fromCurrency: 'CAD', mappingDomain: 'amazon.ca' });
      assert.equal(result.note, 'Reading CAD for amazon.ca');
    });
  });

  describe('copyText', function () {
    it('is a bare number, so it pastes into a spreadsheet', function () {
      assert.equal(view().copyText, '875.2');
      assert.match(view().copyText, /^-?\d+(\.\d+)?$/);
    });

    it('keeps precision for sub-unit amounts', function () {
      assert.equal(view({ value: 0.00152 }).copyText, '0.00152');
    });

    it('handles negatives', function () {
      assert.equal(view({ amount: -10.5, value: -875.2 }).copyText, '-875.2');
    });
  });

  describe('announcement', function () {
    // Currency symbols are read inconsistently by assistive technology, so the
    // spoken sentence names the currencies instead.
    it('names both currencies rather than using symbols', function () {
      const result = view().announcement;
      assert.ok(result.includes('US Dollar'), result);
      assert.ok(result.includes('Indian Rupee'), result);
      assert.ok(!result.includes('₹'), result);
      assert.ok(!result.includes('$'), result);
    });

    it('includes the rate', function () {
      assert.ok(view().announcement.includes('1 USD equals 83.3524 INR'));
    });

    it('mentions staleness and the site rule when they apply', function () {
      const result = view({
        fromCurrency: 'CAD', mappingDomain: 'amazon.ca', staleSince: NOW - DAY
      }).announcement;
      assert.ok(result.includes('yesterday'), result);
      assert.ok(result.includes('amazon.ca'), result);
    });

    it('says nothing about staleness for a live rate', function () {
      assert.ok(!view().announcement.includes('rates from'));
    });
  });
});

describe('buildErrorView', function () {
  it('is brief on the first failure', function () {
    const result = buildErrorView(1);
    assert.equal(result.retryLabel, 'Try again');
    assert.ok(!result.text.includes('connection'));
  });

  it('suggests a cause once it has failed twice', function () {
    assert.ok(buildErrorView(2).text.includes('connection'));
  });
});
