/**
 * Exchange-rate fetching and caching.
 *
 * The storage layer is injected so this module stays testable without a
 * browser. Callers pass an object exposing `get(keys)` and `set(items)`
 * returning promises — i.e. `browserAPI.storage.local`.
 */

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const ENDPOINTS = [
  base => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base}.json`,
  // Maintainer-provided mirror, used when jsDelivr is unreachable or stale.
  base => `https://latest.currency-api.pages.dev/v1/currencies/${base}.json`
];

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Entries written before v1.4 were `{ eur: 0.9 }` alongside a single global
 * `ratesExpiry`. That expiry was rewritten on every save, so it never actually
 * expired anything. Anything not in the current shape is treated as stale.
 */
function isFreshEntry(entry, now) {
  return Boolean(entry) &&
    typeof entry.fetchedAt === 'number' &&
    Boolean(entry.rates) &&
    now - entry.fetchedAt < CACHE_TTL_MS;
}

async function readCache(storage) {
  const result = await storage.get(['rates']);
  return result.rates && typeof result.rates === 'object' ? result.rates : {};
}

/**
 * Look up a rate in the cache, including via the inverse pair.
 *
 * @returns {number|null} null when nothing usable is cached.
 */
export async function getCachedRate(storage, fromCurrency, toCurrency, now = Date.now()) {
  const from = fromCurrency.toLowerCase();
  const to = toCurrency.toLowerCase();

  if (from === to) {
    return 1;
  }

  const cache = await readCache(storage);

  const direct = cache[from];
  if (isFreshEntry(direct, now) && typeof direct.rates[to] === 'number') {
    return direct.rates[to];
  }

  // A cached USD table also answers EUR -> USD, so avoid a needless fetch.
  const inverse = cache[to];
  if (isFreshEntry(inverse, now) && typeof inverse.rates[from] === 'number' && inverse.rates[from] !== 0) {
    return 1 / inverse.rates[from];
  }

  return null;
}

/**
 * Look up a rate ignoring the TTL, for use when the network has failed.
 *
 * Deliberately separate from getCachedRate rather than a flag on it: the
 * freshness contract there is what decides whether a fetch happens at all, and
 * it must stay strict.
 *
 * @returns {{rate: number, fetchedAt: number}|null}
 */
export async function getStaleRate(storage, fromCurrency, toCurrency) {
  const from = fromCurrency.toLowerCase();
  const to = toCurrency.toLowerCase();

  if (from === to) {
    return { rate: 1, fetchedAt: Infinity };
  }

  const cache = await readCache(storage);

  const direct = cache[from];
  if (direct && direct.rates && typeof direct.rates[to] === 'number') {
    return { rate: direct.rates[to], fetchedAt: direct.fetchedAt };
  }

  const inverse = cache[to];
  if (inverse && inverse.rates && typeof inverse.rates[from] === 'number' && inverse.rates[from] !== 0) {
    return { rate: 1 / inverse.rates[from], fetchedAt: inverse.fetchedAt };
  }

  return null;
}

/**
 * Store a whole rate table for one base currency.
 *
 * The API returns every rate for the base in a single response; keeping all of
 * them means changing the target currency costs nothing.
 */
export async function cacheRates(storage, baseCurrency, rates, now = Date.now()) {
  const cache = await readCache(storage);
  cache[baseCurrency.toLowerCase()] = { fetchedAt: now, rates };
  await storage.set({ rates: cache });

  // `ratesExpiry` belonged to the pre-1.4 shape and is no longer read by
  // anything; clear it so upgraded installs stop carrying it around.
  if (typeof storage.remove === 'function') {
    await storage.remove('ratesExpiry');
  }
}

/**
 * Fetch every rate for a base currency, trying each endpoint in turn.
 *
 * @param {string} baseCurrency
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Record<string, number>>}
 */
export async function fetchRates(baseCurrency, fetchImpl = fetch) {
  const base = baseCurrency.toLowerCase();
  const failures = [];

  for (const buildUrl of ENDPOINTS) {
    const url = buildUrl(base);
    try {
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });

      if (!response.ok) {
        failures.push(`${url}: HTTP ${response.status}`);
        continue;
      }

      const data = await response.json();

      // The endpoint is pinned to a floating `@latest` tag, so never trust the
      // shape of what comes back.
      const rates = data && typeof data === 'object' ? data[base] : null;
      if (!rates || typeof rates !== 'object') {
        failures.push(`${url}: no rates for ${base}`);
        continue;
      }

      return rates;
    } catch (error) {
      failures.push(`${url}: ${error.message}`);
    }
  }

  throw new Error(`Could not fetch rates for ${baseCurrency} (${failures.join('; ')})`);
}

/**
 * Resolve an exchange rate, using the cache when possible and fetching when not.
 *
 * When the cache has expired and the fetch then fails, an expired rate is used
 * rather than failing outright: a day-old rate answers the question far better
 * than "Could not convert currency", which is what an offline user used to get
 * while a perfectly serviceable rate sat in storage. `staleSince` says when that
 * rate was fetched so the caller can label it; it is null for a fresh rate.
 *
 * Split out from convertAmount so a caller holding a rate can multiply locally.
 * That is what lets the toolbar popup recompute on every keystroke without a
 * message round-trip through a possibly-cold service worker.
 *
 * @returns {Promise<{rate: number, staleSince: number|null}>}
 */
export async function resolveRate(storage, fromCurrency, toCurrency, deps = {}) {
  const { fetchImpl = fetch, now = () => Date.now() } = deps;

  const cached = await getCachedRate(storage, fromCurrency, toCurrency, now());
  if (cached !== null) {
    return { rate: cached, staleSince: null };
  }

  let rates;
  try {
    rates = await fetchRates(fromCurrency, fetchImpl);
  } catch (error) {
    const stale = await getStaleRate(storage, fromCurrency, toCurrency);
    if (stale) {
      return { rate: stale.rate, staleSince: stale.fetchedAt };
    }
    throw error;
  }

  await cacheRates(storage, fromCurrency, rates, now());

  const rate = rates[toCurrency.toLowerCase()];
  if (typeof rate !== 'number') {
    throw new Error(`No exchange rate for ${toCurrency}`);
  }

  return { rate, staleSince: null };
}

/**
 * Convert an amount. See resolveRate for the caching and staleness contract.
 *
 * `rate` is returned alongside the value so callers can show "1 USD = 0.86 EUR"
 * without dividing it back out — which would be a division by zero for a zero
 * amount, and lossy for every other one.
 *
 * @returns {Promise<{value: number, rate: number, staleSince: number|null}>}
 */
export async function convertAmount(storage, fromCurrency, toCurrency, amount, deps = {}) {
  const { rate, staleSince } = await resolveRate(storage, fromCurrency, toCurrency, deps);
  return { value: amount * rate, rate, staleSince };
}

/**
 * How fresh the cached table for a base currency is, for the UI's "Updated 2
 * hours ago" chip.
 *
 * @returns {Promise<{hasCache: boolean, fetchedAt: number|null,
 *                    ageMs: number|null, fresh: boolean}>}
 */
export async function getCacheStatus(storage, baseCurrency, now = Date.now()) {
  const cache = await readCache(storage);
  const entry = cache[baseCurrency.toLowerCase()];

  if (!entry || typeof entry.fetchedAt !== 'number' || !entry.rates) {
    return { hasCache: false, fetchedAt: null, ageMs: null, fresh: false };
  }

  return {
    hasCache: true,
    fetchedAt: entry.fetchedAt,
    ageMs: now - entry.fetchedAt,
    fresh: isFreshEntry(entry, now)
  };
}

/**
 * Fetch and cache a base currency's table regardless of how fresh the cached
 * one is.
 *
 * Deliberately separate from prefetchRates, which skips when fresh: this backs
 * an explicit "Refresh" button, and a button that decides not to do anything is
 * a broken button.
 *
 * @returns {Promise<{fetchedAt: number}>}
 */
export async function forceRefresh(storage, baseCurrency, deps = {}) {
  const { fetchImpl = fetch, now = () => Date.now() } = deps;

  const rates = await fetchRates(baseCurrency, fetchImpl);
  const fetchedAt = now();
  await cacheRates(storage, baseCurrency, rates, fetchedAt);

  return { fetchedAt };
}

/**
 * Warm the cache for a base currency. One request covers every target, so this
 * is a single fetch rather than a loop over "common" currencies.
 *
 * Skips the request when the base already has a fresh table. Saving a setting
 * used to trigger two identical requests — one from the popup, one from the
 * storage listener — because this always fetched.
 */
export async function prefetchRates(storage, baseCurrency, deps = {}) {
  const { fetchImpl = fetch, now = () => Date.now() } = deps;

  const cache = await readCache(storage);
  if (isFreshEntry(cache[baseCurrency.toLowerCase()], now())) {
    return cache[baseCurrency.toLowerCase()].rates;
  }

  const rates = await fetchRates(baseCurrency, fetchImpl);
  await cacheRates(storage, baseCurrency, rates, now());
  return rates;
}
