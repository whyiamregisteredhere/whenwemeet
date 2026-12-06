import test from 'node:test';
import assert from 'node:assert/strict';

import { checkRateLimit, checkRateLimits } from '../api/_helpers.js';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

// The free plan caps KV at 1,000 writes a day; past that, put() throws. Voting and creating
// must keep working, so the rate limiter fails open instead of turning that into a 500.
const quotaExceeded = {
  RATE_LIMIT_KV: {
    get: async () => null,
    put: async () => { throw new Error('KV put() limit exceeded for the day.'); },
  },
};
const kvDown = { RATE_LIMIT_KV: { get: async () => { throw new Error('KV unavailable'); }, put: async () => {} } };

test('rate limit allows the request when KV writes are over quota', async () => {
  assert.equal(await checkRateLimit(quotaExceeded, 'k', 1, 60_000), true);
  assert.equal(await checkRateLimits(quotaExceeded, 'k', [{ maxRequests: 1, windowMs: 60_000 }]), true);
});

test('rate limit allows the request when KV reads fail', async () => {
  assert.equal(await checkRateLimit(kvDown, 'k', 1, 60_000), true);
});

test('rate limit still blocks when KV works and the limit is reached', async () => {
  const store = new Map([[`rl:k:60000:${Math.floor(Date.now() / 60_000)}`, '1']]);
  const env = { RATE_LIMIT_KV: { get: async (key) => store.get(key) ?? null, put: async (key, v) => store.set(key, v) } };
  assert.equal(await checkRateLimit(env, 'k', 1, 60_000), false);
});

test('with D1 the limit holds even when KV is over its daily write quota', { skip: !hasSqlite() && 'sqlite3 CLI not installed' }, async () => {
  const env = { ...quotaExceeded, DB: new SqliteD1() };
  const now = Date.UTC(2027, 0, 1, 12, 0, 30);
  assert.equal(await checkRateLimit(env, 'join:ip', 2, 60_000, now), true);
  assert.equal(await checkRateLimit(env, 'join:ip', 2, 60_000, now), true);
  assert.equal(await checkRateLimit(env, 'join:ip', 2, 60_000, now), false);
  // A new window starts a new count; other keys are independent.
  assert.equal(await checkRateLimit(env, 'join:ip', 2, 60_000, now + 60_000), true);
  assert.equal(await checkRateLimit(env, 'join:other', 2, 60_000, now), true);
});

test('without a usable rate_limits table the limiter falls back to KV', async () => {
  const store = new Map();
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => { throw new Error('no such table: rate_limits'); } }) }) },
    RATE_LIMIT_KV: { get: async (key) => store.get(key) ?? null, put: async (key, v) => store.set(key, v) },
  };
  assert.equal(await checkRateLimit(env, 'k', 1, 60_000), true);
  assert.equal(await checkRateLimit(env, 'k', 1, 60_000), false);
});
