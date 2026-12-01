import test from 'node:test';
import assert from 'node:assert/strict';

import { checkRateLimit, checkRateLimits, markShortLivedDedup } from '../api/_helpers.js';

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

test('dedupe treats the request as new when KV fails', async () => {
  assert.equal(await markShortLivedDedup(quotaExceeded, 'k'), false);
  assert.equal(await markShortLivedDedup(kvDown, 'k'), false);
});

test('rate limit still blocks when KV works and the limit is reached', async () => {
  const store = new Map([[`rl:k:60000:${Math.floor(Date.now() / 60_000)}`, '1']]);
  const env = { RATE_LIMIT_KV: { get: async (key) => store.get(key) ?? null, put: async (key, v) => store.set(key, v) } };
  assert.equal(await checkRateLimit(env, 'k', 1, 60_000), false);
});
