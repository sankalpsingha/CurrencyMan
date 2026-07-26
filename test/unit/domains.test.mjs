import assert from 'node:assert/strict';
import {
  findMappingDomain,
  guessCurrencyForDomain,
  isDomainDisabled,
  normalizeDomain
} from '../../src/lib/domains.mjs';

describe('findMappingDomain', function () {
  const mappings = { 'amazon.ca': 'CAD', 'shop.example.com': 'AUD', 'example.com': 'NZD' };

  it('matches an exact host', function () {
    assert.equal(findMappingDomain('amazon.ca', mappings), 'amazon.ca');
  });

  it('walks up to a parent domain', function () {
    assert.equal(findMappingDomain('www.amazon.ca', mappings), 'amazon.ca');
    assert.equal(findMappingDomain('a.b.c.amazon.ca', mappings), 'amazon.ca');
  });

  it('prefers the most specific rule', function () {
    assert.equal(findMappingDomain('shop.example.com', mappings), 'shop.example.com');
    assert.equal(findMappingDomain('other.example.com', mappings), 'example.com');
  });

  it('is case-insensitive and tolerates a trailing dot', function () {
    assert.equal(findMappingDomain('WWW.Amazon.CA.', mappings), 'amazon.ca');
  });

  it('returns null when nothing matches', function () {
    assert.equal(findMappingDomain('example.org', mappings), null);
    assert.equal(findMappingDomain('localhost', mappings), null);
    assert.equal(findMappingDomain('amazon.ca', {}), null);
    assert.equal(findMappingDomain('amazon.ca', undefined), null);
  });

  // A walk-up that reached the bare TLD would let a rule on 'ca' hijack every
  // Canadian site, so stopping is the whole safety property here.
  it('does not match a bare suffix as if it were a rule', function () {
    assert.equal(findMappingDomain('amazon.ca', { ca: 'CAD' }), 'ca');
    assert.equal(findMappingDomain('amazon.ca', { com: 'USD' }), null);
  });
});

describe('isDomainDisabled', function () {
  it('matches exactly and by walking up', function () {
    assert.equal(isDomainDisabled('example.com', ['example.com']), true);
    assert.equal(isDomainDisabled('shop.example.com', ['example.com']), true);
  });

  it('is false for an unrelated host or an empty list', function () {
    assert.equal(isDomainDisabled('example.org', ['example.com']), false);
    assert.equal(isDomainDisabled('example.com', []), false);
    assert.equal(isDomainDisabled('example.com', undefined), false);
  });

  it('is case-insensitive on both sides', function () {
    assert.equal(isDomainDisabled('Shop.EXAMPLE.com', ['Example.COM']), true);
  });
});

describe('normalizeDomain', function () {
  const ok = input => {
    const result = normalizeDomain(input);
    assert.equal(result.ok, true, `expected "${input}" to be accepted: ${result.error}`);
    return result.domain;
  };

  const rejected = input => {
    const result = normalizeDomain(input);
    assert.equal(result.ok, false, `expected "${input}" to be rejected`);
    assert.equal(typeof result.error, 'string');
    assert.notEqual(result.error, '');
  };

  it('accepts a bare domain', function () {
    assert.equal(ok('amazon.ca'), 'amazon.ca');
  });

  it('strips a scheme, path, query and fragment', function () {
    assert.equal(ok('https://www.amazon.ca/dp/B01?ref=x#top'), 'amazon.ca');
  });

  it('strips credentials and a port', function () {
    assert.equal(ok('http://user:pw@shop.example.com:8443/'), 'shop.example.com');
  });

  it('lowercases and trims', function () {
    assert.equal(ok('  AMAZON.Ca  '), 'amazon.ca');
  });

  it('drops a trailing dot', function () {
    assert.equal(ok('amazon.ca.'), 'amazon.ca');
  });

  // Safe only because findMappingDomain walks up: a rule on amazon.ca already
  // covers www.amazon.ca, so keeping the prefix would make the rule look more
  // specific than it is.
  it('strips a leading www.', function () {
    assert.equal(ok('www.amazon.ca'), 'amazon.ca');
  });

  it('keeps other subdomains', function () {
    assert.equal(ok('shop.amazon.ca'), 'shop.amazon.ca');
  });

  it('rejects empty input', function () {
    rejected('');
    rejected('   ');
    rejected(undefined);
    rejected(null);
  });

  it('rejects a host with no suffix', function () {
    rejected('nodot');
    rejected('localhost');
  });

  it('rejects IP addresses', function () {
    rejected('1.2.3.4');
    rejected('http://192.168.0.1/');
  });

  it('rejects anything that is not a hostname', function () {
    rejected('has space.com');
    rejected('under_score.com');
    rejected('-leading.com');
    rejected('trailing-.com');
  });
});

describe('guessCurrencyForDomain', function () {
  // The real caller passes getDomainMappingChoices() codes — only currencies a
  // mapping can actually select.
  const allowed = ['USD', 'CAD', 'AUD', 'GBP', 'JPY', 'CNY', 'SEK', 'NOK', 'DKK', 'MXN'];

  it('guesses from the TLD', function () {
    assert.equal(guessCurrencyForDomain('amazon.ca', allowed), 'CAD');
    assert.equal(guessCurrencyForDomain('shop.amazon.co.uk', allowed), 'GBP');
  });

  // INR is unambiguous — a `₹` price is always rupees — so a mapping could
  // never select it, and offering it would blank the picker.
  it('returns null for a currency the picker does not offer', function () {
    assert.equal(guessCurrencyForDomain('amazon.in', allowed), null);
    assert.equal(guessCurrencyForDomain('example.ch', allowed), null);
  });

  it('returns null for an unknown TLD or bad input', function () {
    assert.equal(guessCurrencyForDomain('example.xyz', allowed), null);
    assert.equal(guessCurrencyForDomain('amazon.ca', undefined), null);
    assert.equal(guessCurrencyForDomain(undefined, allowed), null);
  });
});
