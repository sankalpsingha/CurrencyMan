import assert from 'node:assert/strict';
import { describeAge, relativeTime } from '../../src/lib/time.mjs';

const NOW = Date.UTC(2024, 4, 20, 12, 0, 0);
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('relativeTime', function () {
  const ago = offset => relativeTime(NOW - offset, NOW);

  it('describes the last minute as just now', function () {
    assert.equal(ago(0), 'just now');
    assert.equal(ago(MINUTE - 1), 'just now');
  });

  it('describes minutes, singular and plural', function () {
    assert.equal(ago(MINUTE), '1 minute ago');
    assert.equal(ago(5 * MINUTE), '5 minutes ago');
  });

  it('describes hours, singular and plural', function () {
    assert.equal(ago(HOUR), '1 hour ago');
    assert.equal(ago(2 * HOUR), '2 hours ago');
    assert.equal(ago(DAY - 1), '23 hours ago');
  });

  it('describes days, calling one day yesterday', function () {
    assert.equal(ago(DAY), 'yesterday');
    assert.equal(ago(3 * DAY), '3 days ago');
  });

  // A clock correction or timezone change can leave a cache entry stamped in
  // the future; "in 3 hours" for a saved rate would be nonsense.
  it('clamps a future timestamp instead of counting forwards', function () {
    assert.equal(relativeTime(NOW + HOUR, NOW), 'just now');
  });

  it('reports unknown for a missing timestamp', function () {
    assert.equal(relativeTime(null, NOW), 'unknown');
    assert.equal(relativeTime(NaN, NOW), 'unknown');
  });
});

describe('describeAge', function () {
  const ago = offset => describeAge(NOW - offset, NOW);

  it('collapses anything under a day to earlier today', function () {
    assert.equal(ago(0), 'earlier today');
    assert.equal(ago(5 * HOUR), 'earlier today');
    assert.equal(ago(DAY - 1), 'earlier today');
  });

  it('calls exactly one day yesterday', function () {
    assert.equal(ago(DAY), 'yesterday');
  });

  it('counts whole days beyond that', function () {
    assert.equal(ago(2 * DAY), '2 days ago');
    assert.equal(ago(2 * DAY + 5 * HOUR), '2 days ago');
  });

  it('clamps a future timestamp', function () {
    assert.equal(describeAge(NOW + DAY, NOW), 'earlier today');
  });

  it('handles a missing timestamp', function () {
    assert.equal(describeAge(undefined, NOW), 'an unknown time ago');
  });
});
