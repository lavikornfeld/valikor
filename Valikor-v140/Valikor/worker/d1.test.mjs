import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createD1Bucket, resolveBucket} from './storage.mjs';
import {sha256Hex, checkOwnerPassword, createOwnerSessionCookie, hasOwnerSession} from './security.mjs';

// D1 stand-in backed by a real SQLite database, so conditional-put
// atomicity is exercised against actual SQL semantics.
function mockD1() {
  const sqlite = new DatabaseSync(':memory:');
  const convert = value => value instanceof Uint8Array ? Buffer.from(value) : value;
  const statement = (sql, params = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...params.map(convert)) ?? null,
    all: async () => ({results: sqlite.prepare(sql).all(...params.map(convert))}),
    run: async () => {
      const info = sqlite.prepare(sql).run(...params.map(convert));
      return {meta: {changes: Number(info.changes)}};
    },
    _sql: sql, _params: params
  });
  return {
    prepare: sql => statement(sql),
    batch: async statements => {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const item of statements) results.push(await item.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

// Load the real server bundle the way build.mjs assembles it, with asset
// globals stubbed, so wallet/reward/login flows run against D1 storage.
async function loadWorker() {
  const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
  const game = read('game.html');
  const baseObjects = game.match(/const objects = (\[[\s\S]*?\]);/)[1];
  const assets = ['musicClient','objectCSS','extraIcons','sheet','hubPage','lion','question',
    'gamePage','managePage','fontData','logoData','windowsData','macData','fontLicense',
    'roomPage','roomClient','teleportClient'];
  const declarations = assets.map(name =>
    'const ' + name + ' = ' + JSON.stringify(name === 'hubPage' ? read('hub.html') : name === 'teleportClient' ? read('teleport.js') : '') + ';').join('\n');
  const strip = code => code.replace(/^export /gm, '');
  const bundle = declarations + '\nconst baseGameObjects = ' + baseObjects + ';\n' +
    strip(read('security.mjs')) + '\n' + strip(read('storage.mjs')) + '\n' +
    read('handler.mjs').replace(/const maintenanceEndsAt = \d+/, 'const maintenanceEndsAt = 0') + '\n' + read('multiplayer.mjs') + '\n' +
    ['catalog.js','arc.mjs','mystery.mjs','teleport.mjs','portal.mjs'].map(read).join('\n');
  const module = await import('data:text/javascript;base64,' +
    Buffer.from(bundle).toString('base64'));
  return module.default;
}

const request = (path, options = {}) => new Request('https://valikor.test' + path, {
  ...options,
  headers: {Origin: 'https://valikor.test', 'CF-Connecting-IP': '1.2.3.4', ...(options.headers || {})}
});
const form = fields => ({
  method: 'POST',
  headers: {'Content-Type': 'application/x-www-form-urlencoded'},
  body: new URLSearchParams(fields).toString()
});

test('D1 bucket: conditional put, list, delete, binary and chunked values', async () => {
  const bucket = createD1Bucket(mockD1());
  assert.equal(await bucket.get('missing'), null);
  const first = await bucket.put('a/key', 'one', {onlyIf: {etagDoesNotMatch: '*'}});
  assert.ok(first.etag);
  // Create-only fails when the key exists; etag match guards updates.
  assert.equal(await bucket.put('a/key', 'two', {onlyIf: {etagDoesNotMatch: '*'}}), null);
  assert.equal(await bucket.put('a/key', 'two', {onlyIf: {etagMatches: 'stale'}}), null);
  const second = await bucket.put('a/key', 'two', {onlyIf: {etagMatches: first.etag}});
  assert.equal(await (await bucket.get('a/key')).text(), 'two');
  assert.notEqual(second.etag, first.etag);
  // Binary round-trip, customMetadata and range reads (playlist tracks).
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252]);
  await bucket.put('track/x', bytes, {customMetadata: {stamp: '1'}});
  const track = await bucket.get('track/x');
  assert.deepEqual([...new Uint8Array(await track.arrayBuffer())], [...bytes]);
  assert.equal(track.customMetadata.stamp, '1');
  const ranged = await bucket.get('track/x', {range: {offset: 2, length: 2}});
  assert.deepEqual([...ranged.body], [2, 250]);
  // Values larger than a D1 row are chunked transparently.
  const big = new Uint8Array(1500000).map((_, index) => index % 251);
  await bucket.put('track/big', big);
  const bigBack = await bucket.get('track/big');
  assert.equal(bigBack.size, big.length);
  assert.deepEqual(new Uint8Array(await bigBack.arrayBuffer()), big);
  // List is prefix-scoped, ordered, cursor-paginated and hides chunks.
  await bucket.put('feedback/2', '{}');
  await bucket.put('feedback/1', '{}');
  const page1 = await bucket.list({prefix: 'feedback/', limit: 1});
  assert.deepEqual(page1.objects.map(item => item.key), ['feedback/1']);
  assert.equal(page1.truncated, true);
  const page2 = await bucket.list({prefix: 'feedback/', limit: 1, cursor: page1.cursor});
  assert.deepEqual(page2.objects.map(item => item.key), ['feedback/2']);
  const tracks = await bucket.list({prefix: 'track/'});
  assert.deepEqual(tracks.objects.map(item => item.key), ['track/big', 'track/x']);
  await bucket.delete(['feedback/1', 'track/big']);
  assert.equal(await bucket.get('feedback/1'), null);
  assert.equal(await bucket.get('track/big'), null);
  // resolveBucket prefers a real R2 binding and only falls back to D1.
  const r2 = {};
  assert.equal(resolveBucket({BUCKET: r2, DB: mockD1()}).BUCKET, r2);
  assert.ok(resolveBucket({DB: mockD1()}).BUCKET);
});

test('owner password check and signed session cookie', async () => {
  const env = {OWNER_PASSWORD_SHA256: await sha256Hex('correct horse')};
  assert.equal(await checkOwnerPassword('correct horse', env), true);
  assert.equal(await checkOwnerPassword('wrong', env), false);
  assert.equal(await checkOwnerPassword('correct horse', {}), false);
  const cookie = await createOwnerSessionCookie(env);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  const pair = cookie.split(';')[0];
  assert.equal(await hasOwnerSession(request('/', {headers: {Cookie: pair}}), env), true);
  assert.equal(await hasOwnerSession(request('/', {headers: {Cookie: pair + 'x'}}), env), false);
  assert.equal(await hasOwnerSession(request('/'), env), false);
});

test('worker on D1: owner login, reward rotation single-use, wallet win', async () => {
  const worker = await loadWorker();
  const env = {
    DB: mockD1(),
    EDITOR_OWNER_EMAIL: 'owner@example.com',
    OWNER_PASSWORD_SHA256: await sha256Hex('owner-pass'),
    REWARD_CODE_SHA256: await sha256Hex('INITIAL-CODE')
  };
  const ctx = {waitUntil() {}};
  // Wrong owner password is rejected; the right one sets a session cookie
  // that opens /manage and the reward-code admin endpoint.
  const wrong = await worker.fetch(request('/api/owner-login', form({password: 'nope'})), env, ctx);
  assert.match(await wrong.text(), /הסיסמה שגויה/);
  const login = await worker.fetch(request('/api/owner-login', form({password: 'owner-pass'})), env, ctx);
  assert.equal(login.status, 303);
  const ownerCookie = login.headers.get('Set-Cookie').split(';')[0];
  const current = await worker.fetch(
    request('/api/reward-code/current', {headers: {Cookie: ownerCookie}}), env, ctx);
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json().then(({code, generation}) => ({code, generation})),
    {code: null, generation: 0});
  const anonymous = await worker.fetch(request('/api/reward-code/current'), env, ctx);
  assert.equal(anonymous.status, 401);

  // Player account, then redeem the initial code exactly once: it rotates,
  // the old code dies, and the new code works for a second account.
  const signup = async name => {
    const response = await worker.fetch(
      request('/?mode=create', form({name, password: 'player-pass'})), env, ctx);
    assert.equal(response.status, 303, name + ' signup');
    return response.headers.get('Set-Cookie').split(';')[0];
  };
  const alice = await signup('alice');
  const redeem = cookie => worker.fetch(request('/api/wallet',
    {...form({action: 'redeem', code: 'initial-code'}), headers: {
      'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie}}), env, ctx);
  const redeemed = await redeem(alice);
  assert.equal(redeemed.status, 200);
  assert.equal((await redeemed.json()).wallet.balance, 100000);
  const bob = await signup('bob');
  assert.equal((await redeem(bob)).status, 400, 'old code must be dead after rotation');
  const rotated = await (await worker.fetch(
    request('/api/reward-code/current', {headers: {Cookie: ownerCookie}}), env, ctx)).json();
  assert.match(rotated.code, /^VALIKOR-/);
  assert.equal(rotated.generation, 1);
  const bobRedeem = await worker.fetch(request('/api/wallet',
    {...form({action: 'redeem', code: rotated.code}), headers: {
      'Content-Type': 'application/x-www-form-urlencoded', Cookie: bob}}), env, ctx);
  assert.equal(bobRedeem.status, 200);

  // Solo win flow: server round token required, credited once.
  const wallet = (cookie, fields) => worker.fetch(request('/api/wallet',
    {...form(fields), headers: {
      'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie}}), env, ctx);
  const noRound = await wallet(alice, {action: 'win', target: 'כף', round: crypto.randomUUID()});
  assert.equal(noRound.status, 400);
  const started = await (await wallet(alice, {action: 'start-round', target: 'כף'})).json();
  assert.ok(started.round);
  await new Promise(resolve => setTimeout(resolve, 1100));
  const won = await wallet(alice, {action: 'win', target: 'כף', round: started.round});
  assert.equal(won.status, 200);
  assert.ok((await won.json()).wallet.balance > 100000);
  const replay = await wallet(alice, {action: 'win', target: 'כף', round: started.round});
  assert.equal(replay.status, 400, 'round token must be single-use');
});

test('first-time owner setup: one-time code, stored hash, then login', async () => {
  const worker = await loadWorker();
  const env = {
    DB: mockD1(),
    EDITOR_OWNER_EMAIL: 'owner@example.com',
    OWNER_SETUP_CODE_SHA256: await sha256Hex('VALIKOR-SETUP-ABC123'),
    REWARD_CODE_SHA256: await sha256Hex('INITIAL-CODE')
  };
  const ctx = {waitUntil() {}};
  // No env password and nothing stored yet: setup form, not login form.
  const page = await worker.fetch(request('/owner-login'), env, ctx);
  assert.equal(page.status, 200);
  const pageText = await page.text();
  assert.match(pageText, /הגדרת סיסמת מנהל/);
  assert.match(pageText, /name="setup_code"/);
  // /manage sends anonymous visitors to the setup/login page.
  const manage = await worker.fetch(request('/manage'), env, ctx);
  assert.equal(manage.status, 303);
  assert.equal(manage.headers.get('Location'), '/owner-login');
  // Wrong setup code and short/mismatched passwords are rejected.
  const attempt = fields => worker.fetch(request('/api/owner-login', form(fields)), env, ctx);
  assert.match(await (await attempt(
    {setup_code: 'VALIKOR-SETUP-WRONG1', password: 'owner-pass-1', confirm: 'owner-pass-1'})).text(),
    /קוד ההגדרה שגוי/);
  assert.match(await (await attempt(
    {setup_code: 'valikor-setup-abc123', password: 'short', confirm: 'short'})).text(),
    /8 תווים לפחות/);
  assert.match(await (await attempt(
    {setup_code: 'VALIKOR-SETUP-ABC123', password: 'owner-pass-1', confirm: 'owner-pass-2'})).text(),
    /לא תואמות/);
  // Correct code (any case) sets the password and logs the owner in.
  const setup = await attempt(
    {setup_code: ' valikor-setup-abc123 ', password: 'owner-pass-1', confirm: 'owner-pass-1'});
  assert.equal(setup.status, 303);
  assert.equal(setup.headers.get('Location'), '/manage');
  const ownerCookie = setup.headers.get('Set-Cookie').split(';')[0];
  const current = await worker.fetch(
    request('/api/reward-code/current', {headers: {Cookie: ownerCookie}}), env, ctx);
  assert.equal(current.status, 200);
  // Setup is over: the page is a plain login form and the code is dead.
  const after = await (await worker.fetch(request('/owner-login'), env, ctx)).text();
  assert.doesNotMatch(after, /name="setup_code"/);
  assert.match(await (await attempt(
    {setup_code: 'VALIKOR-SETUP-ABC123', password: 'other-pass-9', confirm: 'other-pass-9'})).text(),
    /הסיסמה שגויה/);
  // The chosen password now logs in through the stored hash.
  // Fresh IP: the five setup/login attempts above used up this IP's quota.
  const login = await worker.fetch(request('/api/owner-login',
    {...form({password: 'owner-pass-1'}), headers: {
      'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '5.6.7.8'}}), env, ctx);
  assert.equal(login.status, 303);
  const loginCookie = login.headers.get('Set-Cookie').split(';')[0];
  const current2 = await worker.fetch(
    request('/api/reward-code/current', {headers: {Cookie: loginCookie}}), env, ctx);
  assert.equal(current2.status, 200);
});

test('teleport: fullest open room only, private rooms stay private', async () => {
  const worker = await loadWorker();
  const env = {DB: mockD1(), EDITOR_OWNER_EMAIL: 'owner@example.com',
    REWARD_CODE_SHA256: await sha256Hex('INITIAL-CODE')};
  const ctx = {waitUntil() {}};
  let ip = 0;
  const signup = async name => {
    const response = await worker.fetch(request('/?mode=create', {
      ...form({name, password: 'player-pass'}),
      headers: {'Content-Type': 'application/x-www-form-urlencoded',
        'CF-Connecting-IP': '10.0.0.' + (++ip)}
    }), env, ctx);
    assert.equal(response.status, 303, name + ' signup');
    return response.headers.get('Set-Cookie').split(';')[0];
  };
  const post = (path, cookie, body) => worker.fetch(request(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie} : {})},
    body: JSON.stringify(body)
  }), env, ctx).then(r => r.json());
  const [alice, bob, carol, dave, erin, frank] =
    await Promise.all(['alice', 'bob', 'carol', 'dave', 'erin', 'frank'].map(signup));

  // Game 1 rooms: alice open (1 player), bob open + carol (2), dave private
  // + erin + frank (3, but private, so teleport must never land there).
  const room = (cookie, name, open) =>
    post('/api/different', cookie, {a: 'create', t: crypto.randomUUID(), g: 1, name, open});
  const joinRoom = (cookie, name, code) =>
    post('/api/different', cookie, {a: 'join', t: crypto.randomUUID(), g: 1, name, code});
  const aliceRoom = await room(alice, 'alice', true);
  const bobRoom = await room(bob, 'bob', true);
  assert.equal(bobRoom.open, true);
  await joinRoom(carol, 'carol', bobRoom.code);
  const daveRoom = await room(dave, 'dave', false);
  assert.equal(daveRoom.open, false);
  await joinRoom(erin, 'erin', daveRoom.code);
  await joinRoom(frank, 'frank', daveRoom.code);

  const teleport = (cookie, body) => post('/api/teleport', cookie, body);
  const landed = await teleport(alice, {g: 1});
  assert.equal(landed.code, bobRoom.code, 'fullest open room wins over a fuller private room');
  assert.equal(landed.players, 2);
  // Switching excludes the current room; nothing else open for alice.
  const switched = await teleport(alice, {g: 1, exclude: bobRoom.code});
  assert.match(switched.e, /אין כרגע חדר פתוח/);
  // A game with no open rooms, and anonymous teleport, are refused.
  assert.match((await teleport(alice, {g: 2})).e, /אין כרגע חדר פתוח/);
  const anonymous = await worker.fetch(request('/api/teleport', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({g: 1})
  }), env, ctx);
  assert.equal(anonymous.status, 401);

  // Object multiplayer rooms follow the same rule.
  const objectRoom = await post('/api/rooms', bob, {action: 'create', name: 'bob', open: true});
  assert.equal(objectRoom.room.open, true);
  await post('/api/rooms/' + objectRoom.code, carol, {action: 'join', name: 'carol'});
  const privateObject = await post('/api/rooms', dave, {action: 'create', name: 'dave'});
  assert.equal(privateObject.room.open, false);
  await post('/api/rooms/' + privateObject.code, erin, {action: 'join', name: 'erin'});
  await post('/api/rooms/' + privateObject.code, frank, {action: 'join', name: 'frank'});
  const objectLanded = await teleport(alice, {g: 'object'});
  assert.equal(objectLanded.code, objectRoom.code);
  assert.equal(objectLanded.players, 2);

  // The client script carries the exact buttons and is loaded on the home page.
  const client = await (await worker.fetch(request('/teleport.js'), env, ctx)).text();
  for (const label of ['בחירת משחק אקראי', 'כמה אנשים?', 'לבד', 'עם שני חברים',
      'עם שלושה חברים או יותר', 'להשתגר לחדר רנדומלי!', 'להחליף חדר',
      'לאפשר שיכנסו לי למשחק', 'לא לאפשר שיכנסו לי למשחק']) {
    assert.ok(client.includes(label), 'teleport.js is missing: ' + label);
  }
  const home = await (await worker.fetch(request('/'), env, ctx)).text();
  assert.ok(home.includes('/teleport.js'), 'home page loads the teleport UI');
});
