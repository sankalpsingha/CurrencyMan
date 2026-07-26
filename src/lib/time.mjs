/**
 * Human-readable ages for cache timestamps.
 *
 * Pure module: no DOM, no browser APIs. `now` is injected so the tests can be
 * deterministic rather than racing the clock.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A rate's age, at the precision a user actually cares about.
 *
 * @param {number} timestamp Epoch milliseconds.
 * @param {number} [now]
 * @returns {string}
 */
export function relativeTime(timestamp, now = Date.now()) {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    return 'unknown';
  }

  // A clock that has moved backwards (a timezone change, an NTP correction)
  // would otherwise produce "in 3 hours" for a cache entry.
  const elapsed = Math.max(0, now - timestamp);

  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) {
    const minutes = Math.floor(elapsed / MINUTE);
    return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  }
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR);
    return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  }

  const days = Math.floor(elapsed / DAY);
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

/**
 * The coarser wording used on the injected card, where the point is only that
 * the number is dated — not exactly how dated.
 *
 * @param {number} fetchedAt Epoch milliseconds.
 * @param {number} [now]
 * @returns {string}
 */
export function describeAge(fetchedAt, now = Date.now()) {
  if (typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt)) {
    return 'an unknown time ago';
  }

  const days = Math.floor(Math.max(0, now - fetchedAt) / DAY);

  if (days < 1) return 'earlier today';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
