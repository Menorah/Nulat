// Byse challenge flow adapted from Cloudy-Latino's GnulaHD extractor.
// Keys are ephemeral and generated only with a cryptographically secure RNG.
const { p256 } = require('@noble/curves/p256');
const { sha256 } = require('@noble/hashes/sha256');
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const pending = Object.create(null);
const cache = Object.create(null);
function utf8(s) {
  const text = encodeURIComponent(String(s)); const bytes = [];
  for (let i = 0; i < text.length; i++) { if (text[i] === '%') { bytes.push(parseInt(text.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(text.charCodeAt(i)); }
  return Uint8Array.from(bytes);
}
function b64url(bytes) {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function rotl(x, n) { return (x << n) | (x >>> (32 - n)); }
function powHash(input) {
  const e = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a]);
  function mix() {
    e[0] += e[1]; e[3] = rotl(e[3] ^ e[0], 16);
    e[2] += e[3]; e[1] = rotl(e[1] ^ e[2], 12);
    e[0] += e[1]; e[3] = rotl(e[3] ^ e[0], 8);
    e[2] += e[3]; e[1] = rotl(e[1] ^ e[2], 7);
  }
  for (const b of input) { e[0] = rotl(e[0] + b, 7); mix(); }
  for (let i = 0; i < 8; i++) mix();
  const r = new Int32Array(512);
  for (let i = 0; i < 512; i++) { mix(); r[i] = e[0] ^ e[2]; }
  for (let j = 0; j < 2; j++) for (let i = 0; i < 512; i++) {
    let c = rotl(r[i] + r[r[i] & 511], 13);
    c ^= Math.imul(r[(i + 1) & 511], 0x9e3779b1); r[i] = c; e[0] ^= c; mix();
  }
  const out = new Int32Array(8);
  for (let i = 0; i < 8; i++) { mix(); let s = e[0]; for (let j = 0; j < 64; j++) { const d = r[i * 64 + j]; s = rotl(s + d, 5) ^ Math.imul(d, 0x85ebca77); } out[i] = s ^ e[2]; }
  return out;
}
async function solvePow(nonce, difficulty) {
  const target = Number(difficulty);
  // Bound CPU spent in a shared plugin runtime; never claim a weaker solution.
  if (!Number.isInteger(target) || target < 1 || target > 28) return null;
  const start = Date.now();
  for (let n = 0; n < 100000 && Date.now() - start < 2500; n++) {
    const words = powHash(utf8(nonce + ':' + n)); let bits = 0;
    for (const word of words) { bits += Math.clz32(word); if (word !== 0) break; }
    if (bits >= target) return String(n);
    // A microtask-only yield (Promise.resolve) does not let Nuvio's network
    // callbacks and timeout timers run. Yield to the timer queue regularly.
    if (n && n % 32 === 0) {
      if (typeof setTimeout === 'function') await new Promise(resolve => setTimeout(resolve, 0));
      else await Promise.resolve();
    }
  }
  return null;
}
function rememberCookies(response, jar) {
  if (!response.headers) return;
  let lines = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  if (!lines.length && typeof response.headers.get === 'function') { const raw = response.headers.get('set-cookie'); if (raw) lines = raw.split(/,(?=\s*[^;,\s]+=)/); }
  for (const line of lines) { const match = line.match(/^\s*([^=;\s]+)=([^;]*)/); if (match) jar[match[1]] = match[2]; }
}
async function jsonRequest(url, options, jar) {
  const headers = Object.assign({}, options.headers);
  const cookies = Object.keys(jar).map(k => k + '=' + jar[k]).join('; ');
  if (cookies) headers.Cookie = cookies;
  const response = await fetch(url, { method: options.method || 'GET', headers, body: options.body, credentials: 'include' });
  rememberCookies(response, jar);
  let data = null; try { data = JSON.parse(await response.text()); } catch (_) {}
  return { status: response.status, ok: response.ok, data };
}
async function createState(base, ref) {
  const crypto = typeof globalThis !== 'undefined' && globalThis.crypto;
  if (!crypto || typeof crypto.getRandomValues !== 'function') throw new Error('Byse: generador aleatorio seguro no disponible');
  const privateKey = new Uint8Array(32);
  do { crypto.getRandomValues(privateKey); } while (!p256.utils.isValidPrivateKey(privateKey));
  const publicKey = p256.getPublicKey(privateKey, false);
  const jar = Object.create(null);
  const headers = { 'User-Agent': MOBILE_UA, Accept: 'application/json, */*', Origin: base, Referer: ref, 'Content-Type': 'application/json' };
  const challenge = await jsonRequest(base + '/api/videos/access/challenge', { method: 'POST', headers, body: '{}' }, jar);
  if (!challenge.ok || !challenge.data || !challenge.data.challenge_id || !challenge.data.nonce) return null;
  const nonce = challenge.data.nonce;
  const signature = p256.sign(sha256(utf8(nonce)), privateKey).toCompactRawBytes();
  privateKey.fill(0);
  const body = {
    viewer_id: null, device_id: null, challenge_id: challenge.data.challenge_id, nonce,
    signature: b64url(signature), public_key: { kty: 'EC', crv: 'P-256', x: b64url(publicKey.slice(1, 33)), y: b64url(publicKey.slice(33, 65)) },
    client: { user_agent: MOBILE_UA, platform: 'Linux armv8l', languages: ['es-419', 'es'], timezone: 'America/Mexico_City' },
    storage: {}, attributes: { entropy: 'low' }
  };
  const res = await jsonRequest(base + '/api/videos/access/attest', { method: 'POST', headers, body: JSON.stringify(body) }, jar);
  if (!res.ok || !res.data || !res.data.viewer_id || !res.data.token) return null;
  return { jar, created: Date.now(), fingerprint: { viewer_id: res.data.viewer_id, device_id: res.data.device_id || res.data.viewer_id, token: res.data.token, confidence: res.data.confidence == null ? 0.8 : res.data.confidence } };
}
async function getState(base, ref, refresh) {
  if (!refresh && cache[base] && Date.now() - cache[base].created < 600000) return cache[base];
  if (!pending[base]) pending[base] = createState(base, ref).then(state => { if (state) cache[base] = state; return state; }).finally(() => { delete pending[base]; });
  return pending[base];
}
async function authorizedPlayback(base, code, frame, parent, refresh = false) {
  const state = await getState(base, frame, refresh); if (!state) return null;
  const headers = { 'User-Agent': MOBILE_UA, Accept: 'application/json, */*', Origin: base, Referer: frame, 'Content-Type': 'application/json' };
  const payload = JSON.stringify({ fingerprint: state.fingerprint });
  for (const prefix of ['', 'embed/']) {
    const path = base + '/api/videos/' + encodeURIComponent(code) + '/' + prefix;
    const h = Object.assign({}, headers, prefix ? { 'X-Embed-Origin': 'ww3.gnulahd.nu', 'X-Embed-Referer': parent, 'X-Embed-Parent': parent } : {});
    let res = await jsonRequest(path + 'playback', { method: 'POST', headers: h, body: payload }, state.jar);
    if (res.status === 428 || (res.data && res.data.captcha_required)) {
      const cap = await jsonRequest(path + 'captcha', { method: 'POST', headers: h, body: payload }, state.jar);
      if (!cap.ok || !cap.data || !cap.data.pow_nonce || !cap.data.pow_token) continue;
      const solution = await solvePow(cap.data.pow_nonce, cap.data.pow_difficulty == null ? 12 : cap.data.pow_difficulty);
      if (solution == null) continue;
      const verify = await jsonRequest(path + 'captcha/verify', { method: 'POST', headers: h, body: JSON.stringify({ pow_token: cap.data.pow_token, solution, fingerprint: state.fingerprint }) }, state.jar);
      if (!verify.ok || !verify.data || !verify.data.token) continue;
      res = await jsonRequest(path + 'playback', { method: 'POST', headers: Object.assign({}, h, { 'X-Captcha-Token': verify.data.token }), body: payload }, state.jar);
    }
    if (res.ok && res.data && res.data.playback) return res.data.playback;
  }
  delete cache[base];
  if (!refresh) return authorizedPlayback(base, code, frame, parent, true);
  return null;
}
module.exports = { authorizedPlayback, powHash, solvePow };
