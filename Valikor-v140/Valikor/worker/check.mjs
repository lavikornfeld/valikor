// Repository sanity checks: `npm run check` (or `node worker/check.mjs`).
// The server transforms game.html / hub.html with exact-string replacements
// (see handler.mjs and portal.mjs), so a renamed anchor can silently drop a
// feature. This script fails loudly when an anchor disappears.
import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';

const workerDir = new URL('./', import.meta.url);
const read = name => readFileSync(new URL(name, workerDir), 'utf8');
const failures = [];
const check = (label, condition) => {
  if (!condition) failures.push(label);
};

// 1. Every worker script must at least parse.
for (const name of readdirSync(workerDir).filter(name => /\.(js|mjs)$/.test(name)).sort()) {
  try {
    execFileSync(process.execPath, ['--check', new URL(name, workerDir).pathname], {stdio: 'pipe'});
  } catch (error) {
    failures.push('node --check failed for worker/' + name + '\n' + error.stderr);
  }
}

// 2. Anchor strings the server-side transforms depend on.
const game = read('game.html');
const gameAnchors = [
  // build.mjs extracts the base object list with this pattern.
  /const objects = (\[[\s\S]*?\]);/,
  // expandObjectPool
  'target = nextObject();',
  'const result = await model.detect(crop,20,.32);',
  'await tf.ready();',
  'function infer(model, token, scale) {',
  'async function prepareCamera',
  "$('start').onclick = $('retry').onclick",
  // addArcade
  'function recordPoint() {\n  score += 1;',
  "  phase = 'loading';",
  'await wait(900);',
  'function updateClock(token) {',
  "if (result === 'win') { recordPoint(); cue([72,76,79]); }",
  'קיבלת נקודה אחת.',
  // addArena injects the "/play" launch line addPointShop later replaces;
  // it needs the main script block and home() to find its place.
  /<script>\s*const \$ = id =>/,
  'function home() {',
  // addDifficultySelection
  "$('start').onclick = $('retry').onclick = () => newRound();",
  'async function newRound(keepCamera = false) {',
  'bag = objects.slice();',
  'function nextObject() {',
  'deadline = performance.now() + seconds * 1000;',
  "$('retry').textContent = 'סיבוב חדש';",
  "if (phase === 'playing') { cue([70]); newRound(true); }",
  // addPointShop
  '    updateClock(token);',
  "$('score').textContent = score === 1 ? 'נקודה אחת' : score + ' נקודות';",
  '<div id="score"',
  '<section id="home">',
  '<section id="round" hidden>',
  // addPrankButton / brandPage
  'id="skip"',
  '<!-- download-slot -->'
];
for (const anchor of gameAnchors) {
  const found = anchor instanceof RegExp ? anchor.test(game) : game.includes(anchor);
  check('game.html is missing anchor: ' + JSON.stringify(String(anchor)), found);
}

const hub = read('hub.html');
const hubAnchors = [
  // build.mjs injects CSS/JS at the first </style> and </script>.
  '</style>',
  '</script>',
  // portal.mjs template()
  '<div id=hub>',
  '<main id=game hidden>',
  '<h1>מי קיבל שאלה שונה?</h1>'
];
for (const anchor of hubAnchors) {
  check('hub.html is missing anchor: ' + JSON.stringify(anchor), hub.includes(anchor));
}

// manage.html anchors: editor transforms plus the reward-code admin section.
const manage = read('manage.html');
for (const anchor of ['PAGE_OPTIONS', '<!-- unique-visits -->', '<!-- owner-points -->',
    '<!-- points-result -->', '<!-- grant-open -->', 'id="reward-code-admin"',
    'id="reward-current"', 'id="reward-reset"', '/api/reward-code/current',
    '/api/reward-code/reset']) {
  check('manage.html is missing anchor: ' + JSON.stringify(anchor), manage.includes(anchor));
}

// 3. The catalog must keep defining 28 games. Count entries from the text
// instead of executing the file.
const catalog = read('catalog.js');
const gameCount = (catalog.match(/^\['/gm) || []).length;
check('catalog.js should define 28 games, counted ' + gameCount, gameCount === 28);

// 4. security.mjs helpers must stay exported for tests and strippable for
// the bundle (build.mjs removes the leading `export ` keywords).
const security = read('security.mjs');
for (const helper of ['clientIp', 'sha256Hex', 'timingSafeEqual', 'rateLimit', 'normalizeRewardCode', 'generateRewardCode', 'checkOwnerPassword', 'createOwnerSessionCookie', 'hasOwnerSession',
    'normalizeOwnerHash', 'envOwnerPasswordHash', 'checkOwnerSetupCode',
    'checkOwnerPasswordWithHash', 'createOwnerSessionCookieWithHash', 'hasOwnerSessionWithHash']) {
  check('security.mjs is missing export: ' + helper,
    new RegExp('^export (async )?function ' + helper + '\\b', 'm').test(security));
}

// 5. storage.mjs must keep exporting the D1 shim build.mjs concatenates.
const storage = read('storage.mjs');
for (const helper of ['resolveBucket', 'createD1Bucket']) {
  check('storage.mjs is missing export: ' + helper,
    new RegExp('^export function ' + helper + '\\b', 'm').test(storage));
}
// 6. Plain-Cloudflare config must bind D1 as DB and document the secrets.
const wrangler = readFileSync(new URL('../wrangler.toml', workerDir), 'utf8');
for (const anchor of ['binding = "DB"', 'REWARD_CODE_SHA256', 'OWNER_PASSWORD_SHA256', 'OWNER_SETUP_CODE_SHA256', 'EDITOR_OWNER_EMAIL']) {
  check('wrangler.toml is missing: ' + anchor, wrangler.includes(anchor));
}

if (failures.length) {
  console.error('check failed:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('check ok: syntax, anchors, catalog (28 games), security helpers');
