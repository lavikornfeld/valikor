import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientIp, sha256Hex, timingSafeEqual, rateLimit, normalizeRewardCode, generateRewardCode} from './security.mjs';

// In-memory R2 stand-in with the etag / onlyIf semantics the code relies on.
class MockBucket {
  constructor() {
    this.entries = new Map();
    this.counter = 0;
  }
  async get(key) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    return {
      etag: entry.etag,
      json: async () => JSON.parse(entry.value),
      text: async () => entry.value
    };
  }
  async put(key, value, options = {}) {
    const existing = this.entries.get(key);
    const onlyIf = options.onlyIf;
    if (onlyIf?.etagDoesNotMatch === '*' && existing) return null;
    if (onlyIf?.etagMatches && (!existing || existing.etag !== onlyIf.etagMatches)) return null;
    const etag = 'etag-' + (++this.counter);
    this.entries.set(key, {value, etag});
    return {etag};
  }
}

test('sha256Hex matches the known vector for "abc"', async () => {
  assert.equal(
    await sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('timingSafeEqual compares equal-length strings', () => {
  assert.equal(timingSafeEqual('abcd', 'abcd'), true);
  assert.equal(timingSafeEqual('abcd', 'abce'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
  assert.equal(timingSafeEqual('abcd', null), false);
  assert.equal(timingSafeEqual(undefined, undefined), false);
});

test('clientIp prefers CF-Connecting-IP, then X-Forwarded-For', () => {
  const withHeaders = headers => {
    const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    return {headers: {get: name => map.get(name.toLowerCase()) ?? null}};
  };
  assert.equal(clientIp(withHeaders({'CF-Connecting-IP': '1.2.3.4', 'X-Forwarded-For': '5.6.7.8'})), '1.2.3.4');
  assert.equal(clientIp(withHeaders({'X-Forwarded-For': '5.6.7.8, 9.9.9.9'})), '5.6.7.8');
  assert.equal(clientIp(withHeaders({})), 'unknown');
});

test('rateLimit allows up to the limit, then blocks with Retry-After', async () => {
  const bucket = new MockBucket();
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await rateLimit(bucket, 'login', '1.2.3.4|player', 3, 60000);
    assert.equal(result.allowed, true);
  }
  const blocked = await rateLimit(bucket, 'login', '1.2.3.4|player', 3, 60000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 60);
  // A different subject has its own counter.
  const other = await rateLimit(bucket, 'login', '1.2.3.4|someone-else', 3, 60000);
  assert.equal(other.allowed, true);
  // The subject itself is not stored in the key.
  for (const key of bucket.entries.keys()) assert.ok(!key.includes('player'));
});

test('rateLimit window resets after it expires', async () => {
  const bucket = new MockBucket();
  assert.equal((await rateLimit(bucket, 'feedback', '1.2.3.4', 1, 30)).allowed, true);
  assert.equal((await rateLimit(bucket, 'feedback', '1.2.3.4', 1, 30)).allowed, false);
  await new Promise(resolve => setTimeout(resolve, 45));
  assert.equal((await rateLimit(bucket, 'feedback', '1.2.3.4', 1, 30)).allowed, true);
});

test('rateLimit fails open without a bucket or on storage errors', async () => {
  assert.equal((await rateLimit(null, 'login', 'x', 1, 1000)).allowed, true);
  const broken = {get: async () => { throw new Error('storage down'); }};
  assert.equal((await rateLimit(broken, 'login', 'x', 1, 1000)).allowed, true);
});

test('normalizeRewardCode trims and upper-cases', () => {
  assert.equal(normalizeRewardCode('  valikor by lavi '), 'VALIKOR BY LAVI');
  assert.equal(normalizeRewardCode(''), '');
  assert.equal(normalizeRewardCode(null), '');
  assert.equal(normalizeRewardCode(undefined), '');
  assert.equal(normalizeRewardCode(42), '');
});

test('generateRewardCode format, charset and uniqueness', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const code = generateRewardCode();
    assert.match(code, /^VALIKOR-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.ok(!/[01ILO]/.test(code.slice(8)), 'no ambiguous characters: ' + code);
    seen.add(code);
  }
  assert.equal(seen.size, 200);
});
