// Shared security helpers. build.mjs strips the leading `export ` keywords
// and concatenates this file before handler.mjs in the server bundle, so
// these helpers must stay standalone (no imports, no bundle globals).

export function clientIp(request) {
  const cloudflareIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cloudflareIp) return cloudflareIp;
  const forwardedFor = request.headers.get('X-Forwarded-For');
  if (forwardedFor) {
    const first = forwardedFor.split(',')[0].trim();
    if (first) return first;
  }
  return 'unknown';
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

// Fixed-window rate limit stored in R2 at rate/<action>/<sha256(subject)>.
// Fails open when the bucket is missing or errors, so a storage problem
// never locks every player out of the game.
export async function rateLimit(bucket, action, subject, limit, windowMs) {
  if (!bucket) return {allowed: true, retryAfterSeconds: 0};
  try {
    const key = 'rate/' + action + '/' + await sha256Hex(String(subject));
    for (let attempt = 0; attempt < 8; attempt++) {
      const entry = await bucket.get(key);
      const now = Date.now();
      let record = entry ? await entry.json() : null;
      if (!record || typeof record.count !== 'number' || !(record.resetAt > now)) {
        record = {count: 0, resetAt: now + windowMs};
      }
      if (record.count >= limit) {
        return {allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000))};
      }
      record.count += 1;
      const onlyIf = entry ? {etagMatches: entry.etag} : {etagDoesNotMatch: '*'};
      if (await bucket.put(key, JSON.stringify(record), {onlyIf})) {
        return {allowed: true, retryAfterSeconds: 0};
      }
    }
    return {allowed: true, retryAfterSeconds: 0};
  } catch {
    return {allowed: true, retryAfterSeconds: 0};
  }
}

// Reward codes are compared after trimming and upper-casing, so players can
// type them in any case. The initial code is seeded by hash only
// (REWARD_CODE_SHA256); after each successful redemption the server
// generates a fresh code with generateRewardCode() and rotates to it.
export function normalizeRewardCode(input) {
  return typeof input === 'string' ? input.trim().toUpperCase() : '';
}

// Unambiguous charset: no 0/O, 1/I/L, so codes survive being read aloud or
// copied from a screenshot. 31 symbols; bytes >= 248 are rejected to avoid
// modulo bias (248 = 8 * 31).
const rewardCodeCharset = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function generateRewardCode() {
  const chars = [];
  while (chars.length < 12) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte >= 248) continue;
      chars.push(rewardCodeCharset[byte % rewardCodeCharset.length]);
      if (chars.length === 12) break;
    }
  }
  return 'VALIKOR-' + chars.slice(0, 6).join('') + '-' + chars.slice(6).join('');
}
