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

// Independent owner login for plain Cloudflare hosting, where the ChatGPT
// Sites identity headers do not exist. The password itself is never stored:
// env OWNER_PASSWORD_SHA256 holds its SHA-256 hex, and the session cookie
// carries an expiry plus an HMAC keyed by that hash. When the env secret is
// unset, first-time setup (guarded by the one-time OWNER_SETUP_CODE_SHA256
// secret) stores the hash in site storage instead; the *WithHash helpers
// below work against whichever hash is in effect.
export const ownerCookieName = '__Host-valikor-owner';

export function normalizeOwnerHash(value) {
  const hash = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[0-9a-f]{64}$/.test(hash) ? hash : '';
}

export function envOwnerPasswordHash(env) {
  return normalizeOwnerHash(env?.OWNER_PASSWORD_SHA256);
}

export async function checkOwnerSetupCode(code, env) {
  const hash = normalizeOwnerHash(env?.OWNER_SETUP_CODE_SHA256);
  if (!hash || typeof code !== 'string' || !code.trim()) return false;
  return timingSafeEqual(await sha256Hex(code.trim().toUpperCase()), hash);
}

async function ownerSignature(hash, expiresAt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(hash),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode('valikor-owner:' + expiresAt));
  return Array.from(new Uint8Array(signature),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function checkOwnerPasswordWithHash(password, hash) {
  hash = normalizeOwnerHash(hash);
  if (!hash || typeof password !== 'string' || !password) return false;
  return timingSafeEqual(await sha256Hex(password), hash);
}

export async function checkOwnerPassword(password, env) {
  return checkOwnerPasswordWithHash(password, envOwnerPasswordHash(env));
}

export async function createOwnerSessionCookieWithHash(hash, now = Date.now()) {
  hash = normalizeOwnerHash(hash);
  if (!hash) return '';
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000;
  return ownerCookieName + '=' + expiresAt + '.' + await ownerSignature(hash, expiresAt) +
    '; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax';
}

export async function createOwnerSessionCookie(env, now = Date.now()) {
  return createOwnerSessionCookieWithHash(envOwnerPasswordHash(env), now);
}

export async function hasOwnerSessionWithHash(request, hash, now = Date.now()) {
  hash = normalizeOwnerHash(hash);
  if (!hash) return false;
  const cookie = request.headers.get('Cookie') || '';
  const value = cookie.match(new RegExp('(?:^|; *)' + ownerCookieName + '=([^;]+)'))?.[1];
  const [expiresText, signature] = (value || '').split('.');
  const expiresAt = Number(expiresText);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || !signature) return false;
  return timingSafeEqual(signature, await ownerSignature(hash, expiresAt));
}

export async function hasOwnerSession(request, env, now = Date.now()) {
  return hasOwnerSessionWithHash(request, envOwnerPasswordHash(env), now);
}
