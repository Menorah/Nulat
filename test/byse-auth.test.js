const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { authorizedPlayback, solvePow, powHash } = require('../src/gnulahd/byse-auth');
const oldFetch = global.fetch, cryptoDescriptor = Object.getOwnPropertyDescriptor(global, 'crypto');
afterEach(() => { global.fetch = oldFetch; if (cryptoDescriptor) Object.defineProperty(global, 'crypto', cryptoDescriptor); else delete global.crypto; });
function reply(code, data, cookies = '') { return { status: code, ok: code >= 200 && code < 300, text: async () => JSON.stringify(data), headers: { get: n => n.toLowerCase() === 'set-cookie' ? cookies : null } }; }
test('autenticación Byse: firma P-256, cookies, desafío y reproducción', async () => {
  Object.defineProperty(global, 'crypto', { value: crypto.webcrypto, configurable: true }); let challengeCount = 0, playbackCount = 0;
  global.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body || '{}');
    if (url.endsWith('/access/challenge')) { challengeCount++; return reply(200,{challenge_id:'test',nonce:'nonce-fixture'},'session=abc; Path=/; HttpOnly'); }
    if (url.endsWith('/access/attest')) {
      assert.match(opts.headers.Cookie,/session=abc/);
      const pub = crypto.createPublicKey({key:body.public_key,format:'jwk'});
      assert.equal(crypto.verify('sha256',Buffer.from('nonce-fixture'),{key:pub,dsaEncoding:'ieee-p1363'},Buffer.from(body.signature,'base64url')),true);
      return reply(200,{viewer_id:'viewer',device_id:'device',token:'token'});
    }
    if (url.endsWith('/captcha')) return reply(200,{pow_nonce:'fixture',pow_token:'cap',pow_difficulty:1});
    if (url.endsWith('/captcha/verify')) {
      const hash=powHash(Buffer.from('fixture:' + body.solution)); assert.ok(Math.clz32(hash[0]) >= 1);
      return reply(200,{token:'verified'});
    }
    if (url.endsWith('/playback')) { playbackCount++; assert.equal(body.fingerprint.viewer_id,'viewer');
      return opts.headers['X-Captcha-Token'] ? reply(200,{playback:{iv:'a',payload:'b',key_parts:['a','b']}}) : reply(428,{captcha_required:true}); }
    return reply(404,{});
  };
  const p = await authorizedPlayback('https://byse-fixture.example','abc','https://byse-fixture.example/e/abc','https://ww3.gnulahd.nu/ver/x/');
  assert.equal(p.iv,'a'); assert.equal(challengeCount,1); assert.equal(playbackCount,2);
  await authorizedPlayback('https://byse-fixture.example','def','https://byse-fixture.example/e/def','https://ww3.gnulahd.nu/ver/x/');
  assert.equal(challengeCount,1);
});
test('no usa aleatoriedad insegura cuando no hay RNG criptográfico', async () => {
  Object.defineProperty(global, 'crypto', { value: undefined, configurable: true }); let calls=0; global.fetch=async()=>{calls++;};
  await assert.rejects(authorizedPlayback('https://no-rng.example','a','https://no-rng.example/e/a','https://ww3.gnulahd.nu/'), /aleatorio seguro/);
  assert.equal(calls,0);
});
test('PoW rechaza dificultades inválidas sin debilitar el desafío', async () => {
  assert.equal(await solvePow('nonce',29),null); assert.equal(await solvePow('nonce',0),null);
});
test('el cálculo Byse deja ejecutar temporizadores y no bloquea otros servidores', async () => {
  let timerRan = false;
  const realNow = Date.now;
  let calls = 0;
  // Stop after enough hashes to require a timer-queue yield.
  Date.now = () => calls++ > 40 ? 3000 : 0;
  try {
    const timer = new Promise(resolve => setTimeout(() => { timerRan = true; resolve(); }, 0));
    await solvePow('prueba-de-concurrencia', 28);
    assert.equal(timerRan, true);
    await timer;
  } finally { Date.now = realNow; }
});
