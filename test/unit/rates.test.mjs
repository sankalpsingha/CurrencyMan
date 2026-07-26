import assert from 'node:assert/strict';
import {
  CACHE_TTL_MS,
  cacheRates,
  convertAmount,
  fetchRates,
  forceRefresh,
  getCacheStatus,
  getCachedRate,
  prefetchRates,
  resolveRate
} from '../../src/lib/rates.mjs';

/** Minimal stand-in for browserAPI.storage.local. */
function createStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: keys => Promise.resolve(
      (Array.isArray(keys) ? keys : [keys]).reduce((acc, key) => {
        if (key in data) acc[key] = data[key];
        return acc;
      }, {})
    ),
    set: items => {
      Object.assign(data, items);
      return Promise.resolve();
    },
    remove: key => {
      delete data[key];
      return Promise.resolve();
    }
  };
}

/** A fetch stub that records calls and replies from a table of URL -> body. */
function createFetch(responses) {
  const calls = [];
  const fetchImpl = url => {
    calls.push(url);
    const entry = responses[url];
    if (!entry) {
      return Promise.reject(new Error('network unreachable'));
    }
    if (entry.status && entry.status >= 400) {
      return Promise.resolve({ ok: false, status: entry.status });
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(entry.body) });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

const JSDELIVR = base =>
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base}.json`;
const MIRROR = base => `https://latest.currency-api.pages.dev/v1/currencies/${base}.json`;

const NOW = 1_700_000_000_000;

describe('getCachedRate', function () {
  it('returns 1 for a same-currency conversion', async function () {
    assert.equal(await getCachedRate(createStorage(), 'USD', 'usd', NOW), 1);
  });

  it('returns null when nothing is cached', async function () {
    assert.equal(await getCachedRate(createStorage(), 'USD', 'EUR', NOW), null);
  });

  it('returns a fresh cached rate', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW - 1000, rates: { eur: 0.9 } } }
    });
    assert.equal(await getCachedRate(storage, 'USD', 'EUR', NOW), 0.9);
  });

  it('derives the inverse from the other direction', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW - 1000, rates: { eur: 0.5 } } }
    });
    assert.equal(await getCachedRate(storage, 'EUR', 'USD', NOW), 2);
  });

  // v1.3 kept one global `ratesExpiry` and rewrote it on every save, so caching
  // any new pair re-freshened every previously cached pair.
  it('expires an entry once it is older than the TTL', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW - CACHE_TTL_MS - 1, rates: { eur: 0.9 } } }
    });
    assert.equal(await getCachedRate(storage, 'USD', 'EUR', NOW), null);
  });

  it('does not re-freshen an old entry when another one is written', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW - CACHE_TTL_MS - 1, rates: { eur: 0.9 } } }
    });

    await cacheRates(storage, 'GBP', { eur: 1.2 }, NOW);

    assert.equal(await getCachedRate(storage, 'USD', 'EUR', NOW), null, 'stale entry must stay stale');
    assert.equal(await getCachedRate(storage, 'GBP', 'EUR', NOW), 1.2);
  });

  it('treats the pre-1.4 cache shape as stale', async function () {
    const storage = createStorage({
      rates: { usd: { eur: 0.9 } },
      ratesExpiry: NOW + CACHE_TTL_MS
    });
    assert.equal(await getCachedRate(storage, 'USD', 'EUR', NOW), null);
  });
});

describe('cacheRates', function () {
  it('stores the whole rate table for the base currency', async function () {
    const storage = createStorage();
    await cacheRates(storage, 'USD', { eur: 0.9, gbp: 0.8, jpy: 150 }, NOW);

    assert.deepEqual(storage.data.rates.usd, {
      fetchedAt: NOW,
      rates: { eur: 0.9, gbp: 0.8, jpy: 150 }
    });
  });

  it('clears the obsolete ratesExpiry key', async function () {
    const storage = createStorage({ ratesExpiry: 123 });
    await cacheRates(storage, 'USD', { eur: 0.9 }, NOW);
    assert.ok(!('ratesExpiry' in storage.data));
  });

  it('keeps entries for other base currencies', async function () {
    const storage = createStorage({
      rates: { eur: { fetchedAt: NOW, rates: { usd: 1.1 } } }
    });
    await cacheRates(storage, 'USD', { eur: 0.9 }, NOW);

    assert.ok(storage.data.rates.eur);
    assert.ok(storage.data.rates.usd);
  });
});

describe('fetchRates', function () {
  it('reads rates from the primary endpoint', async function () {
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { date: '2026-07-25', usd: { eur: 0.9 } } } });
    assert.deepEqual(await fetchRates('USD', fetchImpl), { eur: 0.9 });
    assert.equal(fetchImpl.calls.length, 1);
  });

  it('falls back to the mirror when the primary fails', async function () {
    const fetchImpl = createFetch({
      [JSDELIVR('usd')]: { status: 503 },
      [MIRROR('usd')]: { body: { usd: { eur: 0.91 } } }
    });

    assert.deepEqual(await fetchRates('USD', fetchImpl), { eur: 0.91 });
    assert.deepEqual(fetchImpl.calls, [JSDELIVR('usd'), MIRROR('usd')]);
  });

  it('rejects a response that is missing the base currency', async function () {
    const fetchImpl = createFetch({
      [JSDELIVR('usd')]: { body: { date: '2026-07-25' } },
      [MIRROR('usd')]: { body: { date: '2026-07-25' } }
    });

    await assert.rejects(() => fetchRates('USD', fetchImpl), /Could not fetch rates for USD/);
  });

  it('reports every endpoint failure', async function () {
    const fetchImpl = createFetch({});
    await assert.rejects(() => fetchRates('USD', fetchImpl), /network unreachable/);
  });
});

describe('convertAmount', function () {
  const deps = fetchImpl => ({ fetchImpl, now: () => NOW });

  it('uses the cache without hitting the network', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } }
    });
    const fetchImpl = createFetch({});

    assert.deepEqual(
      await convertAmount(storage, 'USD', 'EUR', 10, deps(fetchImpl)),
      { value: 9, rate: 0.9, staleSince: null }
    );
    assert.equal(fetchImpl.calls.length, 0);
  });

  it('fetches and caches on a miss', async function () {
    const storage = createStorage();
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.9, gbp: 0.8 } } } });

    assert.deepEqual(
      await convertAmount(storage, 'USD', 'EUR', 10, deps(fetchImpl)),
      { value: 9, rate: 0.9, staleSince: null }
    );

    // The whole table is kept, so the next target costs no request.
    assert.deepEqual(storage.data.rates.usd.rates, { eur: 0.9, gbp: 0.8 });
    assert.deepEqual(
      await convertAmount(storage, 'USD', 'GBP', 10, deps(fetchImpl)),
      { value: 8, rate: 0.8, staleSince: null }
    );
    assert.equal(fetchImpl.calls.length, 1);
  });

  it('throws when the target currency is absent from the response', async function () {
    const storage = createStorage();
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.9 } } } });

    await assert.rejects(
      () => convertAmount(storage, 'USD', 'XYZ', 10, deps(fetchImpl)),
      /No exchange rate for XYZ/
    );
  });

  // An offline user with a day-old rate in storage used to be told "Could not
  // convert currency" rather than being given the dated number.
  describe('when the rates cannot be refreshed', function () {
    const STALE_AT = NOW - CACHE_TTL_MS - 1;

    it('falls back to an expired rate and reports its age', async function () {
      const storage = createStorage({
        rates: { usd: { fetchedAt: STALE_AT, rates: { eur: 0.9 } } }
      });

      assert.deepEqual(
        await convertAmount(storage, 'USD', 'EUR', 10, deps(createFetch({}))),
        { value: 9, rate: 0.9, staleSince: STALE_AT }
      );
    });

    it('falls back through the inverse pair too', async function () {
      const storage = createStorage({
        rates: { usd: { fetchedAt: STALE_AT, rates: { eur: 0.5 } } }
      });

      const { value } = await convertAmount(storage, 'EUR', 'USD', 10, deps(createFetch({})));
      assert.equal(value, 20);
    });

    it('does not overwrite the cache with the stale entry', async function () {
      const storage = createStorage({
        rates: { usd: { fetchedAt: STALE_AT, rates: { eur: 0.9 } } }
      });

      await convertAmount(storage, 'USD', 'EUR', 10, deps(createFetch({})));
      assert.equal(storage.data.rates.usd.fetchedAt, STALE_AT, 'stale entry must stay stale');
    });

    it('still throws when nothing at all is cached', async function () {
      await assert.rejects(
        () => convertAmount(createStorage(), 'USD', 'EUR', 10, deps(createFetch({}))),
        /Could not fetch rates for USD/
      );
    });
  });
});

describe('prefetchRates', function () {
  const deps = fetchImpl => ({ fetchImpl, now: () => NOW });

  it('fetches and caches when nothing is cached', async function () {
    const storage = createStorage();
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.9 } } } });

    assert.deepEqual(await prefetchRates(storage, 'USD', deps(fetchImpl)), { eur: 0.9 });
    assert.equal(storage.data.rates.usd.fetchedAt, NOW);
  });

  // Saving a setting warmed the cache twice: once from the popup's explicit
  // message and once from the background storage listener.
  it('skips the request when the base is already fresh', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } }
    });
    const fetchImpl = createFetch({});

    assert.deepEqual(await prefetchRates(storage, 'USD', deps(fetchImpl)), { eur: 0.9 });
    assert.equal(fetchImpl.calls.length, 0);
  });

  it('refetches once the cached table has expired', async function () {
    const storage = createStorage({
      rates: { usd: { fetchedAt: NOW - CACHE_TTL_MS - 1, rates: { eur: 0.9 } } }
    });
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.95 } } } });

    assert.deepEqual(await prefetchRates(storage, 'USD', deps(fetchImpl)), { eur: 0.95 });
    assert.equal(fetchImpl.calls.length, 1);
  });
});

// convertAmount is resolveRate plus a multiplication, so the caching contract
// is covered above. These cover what resolveRate adds on its own: a rate a
// caller can hold and reuse without another round trip.
describe('resolveRate', function () {
  const deps = fetchImpl => ({ fetchImpl, now: () => NOW });

  it('returns a cached rate without hitting the network', async function () {
    const storage = createStorage({ rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } } });
    const fetchImpl = createFetch({});

    assert.deepEqual(
      await resolveRate(storage, 'USD', 'EUR', deps(fetchImpl)),
      { rate: 0.9, staleSince: null }
    );
    assert.equal(fetchImpl.calls.length, 0);
  });

  it('returns 1 for a same-currency pair', async function () {
    const { rate } = await resolveRate(createStorage(), 'USD', 'usd', deps(createFetch({})));
    assert.equal(rate, 1);
  });

  it('fetches and caches on a miss', async function () {
    const storage = createStorage();
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.9 } } } });

    assert.deepEqual(
      await resolveRate(storage, 'USD', 'EUR', deps(fetchImpl)),
      { rate: 0.9, staleSince: null }
    );
    assert.equal(storage.data.rates.usd.fetchedAt, NOW);
  });

  it('falls back to an expired rate and reports its age', async function () {
    const staleAt = NOW - CACHE_TTL_MS - 1;
    const storage = createStorage({ rates: { usd: { fetchedAt: staleAt, rates: { eur: 0.9 } } } });

    assert.deepEqual(
      await resolveRate(storage, 'USD', 'EUR', deps(createFetch({}))),
      { rate: 0.9, staleSince: staleAt }
    );
  });

  it('throws when nothing is cached and the network is down', async function () {
    await assert.rejects(
      () => resolveRate(createStorage(), 'USD', 'EUR', deps(createFetch({}))),
      /Could not fetch rates for USD/
    );
  });
});

describe('convertAmount rate reporting', function () {
  const deps = fetchImpl => ({ fetchImpl, now: () => NOW });

  it('reports the rate on a cache hit', async function () {
    const storage = createStorage({ rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } } });
    const { rate } = await convertAmount(storage, 'USD', 'EUR', 10, deps(createFetch({})));
    assert.equal(rate, 0.9);
  });

  it('reports the rate on a fresh fetch', async function () {
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.9 } } } });
    const { rate } = await convertAmount(createStorage(), 'USD', 'EUR', 10, deps(fetchImpl));
    assert.equal(rate, 0.9);
  });

  it('reports the rate on a stale fallback', async function () {
    const staleAt = NOW - CACHE_TTL_MS - 1;
    const storage = createStorage({ rates: { usd: { fetchedAt: staleAt, rates: { eur: 0.9 } } } });
    const { rate, staleSince } = await convertAmount(storage, 'USD', 'EUR', 10, deps(createFetch({})));
    assert.equal(rate, 0.9);
    assert.equal(staleSince, staleAt);
  });

  it('reports a rate of 1 for a same-currency conversion', async function () {
    const { value, rate } = await convertAmount(createStorage(), 'USD', 'USD', 42, deps(createFetch({})));
    assert.equal(rate, 1);
    assert.equal(value, 42);
  });
});

describe('getCacheStatus', function () {
  it('reports no cache when nothing has been fetched', async function () {
    assert.deepEqual(
      await getCacheStatus(createStorage(), 'USD', NOW),
      { hasCache: false, fetchedAt: null, ageMs: null, fresh: false }
    );
  });

  it('reports a fresh entry with its age', async function () {
    const fetchedAt = NOW - 3600_000;
    const storage = createStorage({ rates: { usd: { fetchedAt, rates: { eur: 0.9 } } } });

    assert.deepEqual(
      await getCacheStatus(storage, 'USD', NOW),
      { hasCache: true, fetchedAt, ageMs: 3600_000, fresh: true }
    );
  });

  it('reports an expired entry as present but not fresh', async function () {
    const fetchedAt = NOW - CACHE_TTL_MS - 1;
    const storage = createStorage({ rates: { usd: { fetchedAt, rates: { eur: 0.9 } } } });

    const status = await getCacheStatus(storage, 'USD', NOW);
    assert.equal(status.hasCache, true);
    assert.equal(status.fresh, false);
  });

  it('treats the pre-1.4 cache shape as absent', async function () {
    const storage = createStorage({ rates: { usd: { eur: 0.9 } } });
    assert.equal((await getCacheStatus(storage, 'USD', NOW)).hasCache, false);
  });

  it('is case-insensitive about the base currency', async function () {
    const storage = createStorage({ rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } } });
    assert.equal((await getCacheStatus(storage, 'usd', NOW)).hasCache, true);
  });
});

describe('forceRefresh', function () {
  // Exactly the case prefetchRates skips. A Refresh button that decides not to
  // refresh is a broken button.
  it('fetches even when the cached table is still fresh', async function () {
    const storage = createStorage({ rates: { usd: { fetchedAt: NOW, rates: { eur: 0.9 } } } });
    const fetchImpl = createFetch({ [JSDELIVR('usd')]: { body: { usd: { eur: 0.8 } } } });

    const { fetchedAt } = await forceRefresh(storage, 'USD', { fetchImpl, now: () => NOW });

    assert.equal(fetchedAt, NOW);
    assert.equal(fetchImpl.calls.length, 1);
    assert.deepEqual(storage.data.rates.usd.rates, { eur: 0.8 });
  });

  it('propagates a failure rather than reporting a false success', async function () {
    await assert.rejects(
      () => forceRefresh(createStorage(), 'USD', { fetchImpl: createFetch({}), now: () => NOW }),
      /Could not fetch rates for USD/
    );
  });
});
