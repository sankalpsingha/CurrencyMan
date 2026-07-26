import assert from 'node:assert/strict';
import { PREVIEW_AMOUNT, buildRulePreview } from '../../src/lib/rule-preview.mjs';

function preview(overrides = {}) {
  return buildRulePreview({
    domain: 'amazon.ca',
    code: 'CAD',
    symbol: '$',
    defaultCode: 'USD',
    target: 'INR',
    rate: 62.03,
    ...overrides
  });
}

describe('buildRulePreview', function () {
  it('uses a fixed illustrative amount', function () {
    assert.equal(PREVIEW_AMOUNT, 19.99);
  });

  it('states the domain, the symbol and the converted amount', function () {
    const { full, hasAmount } = preview();
    assert.equal(hasAmount, true);
    assert.ok(full.includes('amazon.ca'), full);
    assert.ok(full.includes('$19.99'), full);
    assert.ok(full.includes('CAD'), full);
    assert.ok(full.includes('1,239.98'), full);
  });

  it('names the default the rule overrides', function () {
    assert.ok(preview().full.includes('instead of USD'), preview().full);
  });

  // A kr rule must preview with kr, not with a hardcoded dollar sign.
  it('uses whichever symbol the currency shares', function () {
    const krona = preview({ code: 'SEK', symbol: 'kr', defaultCode: 'SEK' });
    assert.ok(krona.full.includes('kr19.99'), krona.full);

    const pound = preview({ code: 'EGP', symbol: '£', defaultCode: 'GBP' });
    assert.ok(pound.full.includes('£19.99'), pound.full);
    assert.ok(pound.full.includes('instead of GBP'), pound.full);
  });

  it('omits the amount when no rate is available', function () {
    const { full, hasAmount } = preview({ rate: null });
    assert.equal(hasAmount, false);
    assert.ok(full.includes('Canadian Dollar'), full);
    assert.ok(full.includes('US Dollar'), full);
    assert.ok(!full.includes('19.99'), full);
    assert.ok(!full.includes('NaN'), full);
  });

  it('omits the "instead of" clause when the rule changes nothing', function () {
    const same = preview({ code: 'USD', defaultCode: 'USD' });
    assert.ok(!same.full.includes('instead of'), same.full);
  });

  it('produces a compact form for a saved rule row', function () {
    const { compact } = preview();
    assert.ok(compact.includes('$19.99'), compact);
    assert.ok(compact.includes('1,239.98'), compact);
    assert.ok(!compact.includes('amazon.ca'), compact);
  });

  it('compacts to the currency code when there is no rate', function () {
    const { compact } = preview({ rate: null });
    assert.ok(compact.includes('CAD'), compact);
    assert.ok(!compact.includes('19.99'), compact);
  });
});
