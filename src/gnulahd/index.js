const { gcm } = require('@noble/ciphers/aes');
const BASE = 'https://ww3.gnulahd.nu';
const TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const HOST_GROUP = typeof NULAT_HOST_GROUP === 'undefined' ? 'all' : NULAT_HOST_GROUP;
const BYSE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

// Nuvio Mobile gives the entire scraper 60 seconds. A single stalled host must
// not keep already-resolved streams from being returned to the application.
async function bounded(promise, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tiempo de espera agotado')), ms); })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
async function request(url, options = {}) {
  return bounded((async () => {
    const response = await fetch(url, { ...options, headers: { 'User-Agent': UA, ...options.headers } });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.text();
  })(), 7000);
}
function attr(text, name) {
  const match = text.match(new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(["\'])(.*?)\\1', 'i'));
  return match ? match[2].replace(/&amp;/g, '&') : '';
}
function plain(text) {
  return String(text || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&(?:nbsp|#160);/g, ' ').trim();
}
function normalize(text) {
  return plain(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
function url(value) {
  const href = String(value || '').trim();
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return 'https:' + href;
  if (href.startsWith('/')) return BASE + href;
  return '';
}
function sameSite(value) { return /^https:\/\/ww3\.gnulahd\.nu(?:\/|$)/i.test(value); }
function classText(html, cls) {
  const rx = new RegExp('<([a-z][a-z0-9]*)\\b[^>]*class=["\'][^"\']*\\b' + cls + '\\b[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/\\1>', 'i');
  const match = html.match(rx); return match ? plain(match[2]) : '';
}
function cards(html) {
  const items = []; const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(html))) {
    if (!/\bgnrd-card\b/i.test(attr(m[1], 'class'))) continue;
    const link = url(attr(m[1], 'href')); const title = classText(m[2], 'gnrd-card-title') || attr(m[1], 'title');
    const year = plain(m[2]).match(/\b(?:19|20)\d{2}\b/);
    if (sameSite(link) && /\/ver\//.test(link) && title) items.push({ link, title, year: year ? year[0] : '' });
  }
  return items;
}
async function details(id, type) {
  const result = await Promise.all(['es-MX', 'es-ES', 'en-US'].map(async language => {
    try { return JSON.parse(await request(`https://api.themoviedb.org/3/${type}/${encodeURIComponent(id)}?api_key=${TMDB_KEY}&language=${language}`)); } catch (_) { return null; }
  }));
  const first = result.find(x => x && x.id); if (!first) return null;
  const titles = []; result.filter(Boolean).forEach(x => [x.title, x.name, x.original_title, x.original_name].forEach(t => { if (t && !titles.some(v => normalize(v) === normalize(t))) titles.push(t); }));
  return { titles, type, year: String(first.release_date || first.first_air_date || '').slice(0, 4) };
}
async function findPage(info) {
  const seen = new Set();
  const wanted = info.titles.map(normalize);
  for (const title of info.titles) {
    let search;
    try { search = await request(BASE + '/?s=' + encodeURIComponent(title), { headers: { Referer: BASE + '/' } }); }
    catch (_) { continue; }
    // Exact card titles first, then check the original title on promising fichas.
    const results = cards(search).sort((a, b) => Number(wanted.includes(normalize(b.title))) - Number(wanted.includes(normalize(a.title))));
    for (const item of results.slice(0, 30)) {
      if (seen.has(item.link)) continue;
      seen.add(item.link);
      try {
        const html = await request(item.link, { headers: { Referer: BASE + '/' } });
        const candidates = [item.title, classText(html, 'gnrd-fi-title'), classText(html, 'gnrd-fi-orig')];
        if (!candidates.some(t => wanted.includes(normalize(t)))) continue;
        // The year on a series card may describe the latest season rather than the first.
        const yr = classText(html, 'gnrd-eyebrow').match(/\b(?:19|20)\d{2}\b/);
        if (info.type === 'movie' && info.year && (yr || item.year) && (yr ? yr[0] : item.year) !== info.year) continue;
        return { link: item.link, html };
      } catch (_) { /* try another result */ }
    }
  }
  return null;
}
function episodePage(page, season, episode) {
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi; let m;
  const pattern = new RegExp('(?:^|[^0-9])0*' + season + '\u005c\s*x\u005c\s*0*' + episode + '(?:[^0-9]|$)|s0*' + season + '[ ._-]*e0*' + episode + '(?:[^0-9]|$)', 'i');
  let fallback = null;
  while ((m = re.exec(page.html))) {
    const href = attr(m[1], 'href'), link = url(href);
    if (!href || !sameSite(link)) continue;
    const ds = attr(m[1], 'data-s'), de = attr(m[1], 'data-e');
    const matches = ds !== '' && de !== '' ? Number(ds) === season && Number(de) === episode : pattern.test(href + ' ' + plain(m[2]) + ' ' + attr(m[1], 'title'));
    if (!matches) continue;
    const id = attr(m[1], 'data-id'), token = attr(m[1], 'data-t');
    if (/^\d+$/.test(id) && /^[a-f\d]+$/i.test(token)) return { link, html: page.html, playerId: id, playerToken: token, episodeTitle: classText(m[2], 'gnrd-epc-title') };
    if (!fallback) fallback = { link, episodeTitle: classText(m[2], 'gnrd-epc-title') };
  }
  return fallback;
}
function unpack(encoded) {
  const binary = atob(encoded); const key = [103, 78, 55, 100]; let bytes = '';
  for (let i = 0; i < binary.length; i++) bytes += '%' + (binary.charCodeAt(i) ^ key[i % key.length]).toString(16).padStart(2, '0');
  return JSON.parse(decodeURIComponent(bytes));
}
async function player(page) {
  const id = page.playerId ? [null, page.playerId] : page.html.match(/\b_gnrdPid\s*=\s*(\d+)/);
  const token = page.playerToken ? [null, page.playerToken] : page.html.match(/\b_gnrdTok\s*=\s*['"]([a-f\d]+)['"]/i);
  if (!id || !token) return null;
  const api = BASE + '/wp-json/gnrd/v1/player?id=' + encodeURIComponent(id[1]) + '&t=' + encodeURIComponent(token[1]);
  const data = JSON.parse(await request(api, { headers: { Referer: page.link, Origin: BASE } }));
  return unpack(data.p);
}
function origin(urlText) { const m = urlText.match(/^https?:\/\/[^/]+/i); return m ? m[0] : ''; }
// Decode the common Dean Edwards packer without evaluating remote JavaScript.
function unpackScripts(html) {
  const pattern = /}\s*\(\s*(['"])((?:\\.|(?!\1)[\s\S])*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5)[\s\S])*?)\5\s*\.\s*split\s*\(\s*['"]\|['"]\s*\)/g;
  let m, out = '';
  while ((m = pattern.exec(html))) {
    const radix = Number(m[3]), count = Number(m[4]);
    if (radix < 2 || radix > 62 || count > 10000) continue;
    const words = m[6].split('|'), digits = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const encode = n => { let result = ''; do { result = digits[n % radix] + result; n = Math.floor(n / radix); } while (n); return result; };
    const lookup = Object.create(null);
    for (let i = 0; i < Math.min(count, words.length); i++) if (words[i]) lookup[encode(i)] = words[i];
    out += '\n' + m[2].replace(/\\(['"\\])/g, '$1').replace(/\b\w+\b/g, word => lookup[word] || word);
  }
  return out;
}
function extractSavefilesSource(html) {
  const text = html + '\n' + unpackScripts(html);
  const match = text.match(/\bsources\s*:\s*\[\s*\{[^}]*?["']?file["']?\s*:\s*["']([^"']+)["']/i)
    || text.match(/\bsources\s*:\s*\[\s*["']([^"']+)["']/i)
    || text.match(/\bfile["']?\s*:\s*["'](https?:[^"']+\.(?:m3u8|mp4)[^"']*)["']/i);
  const found = match ? match[1].replace(/\\\//g, '/').replace(/&amp;/g, '&') : '';
  return /^https?:\/\//i.test(found) ? found : '';
}
async function savefiles(embed, referer) {
  const host = origin(embed), match = embed.match(/^https?:\/\/(?:www\.)?savefiles\.(?:com|top)\/(?:e\/)?([a-z0-9]+)(?:[/?#]|$)/i);
  if (!host || !match) return null;
  const code = match[1];
  const body = 'op=embed&file_code=' + encodeURIComponent(code) + '&auto=1&referer=' + encodeURIComponent(referer);
  const html = await request(host + '/dl', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Origin: host, Referer: host + '/e/' + code }, body });
  const source = extractSavefilesSource(html);
  return source ? { url: source, headers: { Referer: host + '/', Origin: host, 'User-Agent': UA } } : null;
}
function decodeVoe(value) {
  value = value.replace(/[a-zA-Z]/g, char => {
    const code = char.charCodeAt(0), base = code <= 90 ? 65 : 97;
    return String.fromCharCode((code - base + 13) % 26 + base);
  });
  ['@$', '^^', '~@', '%?', '*~', '!!', '#&'].forEach(marker => { value = value.split(marker).join('_'); });
  value = atob(value.split('_').join(''));
  value = Array.from(value).map(char => String.fromCharCode((char.charCodeAt(0) - 3 + 256) % 256)).reverse().join('');
  return JSON.parse(atob(value));
}
async function voe(embed) {
  let current = embed;
  let html = await request(current);
  const redirect = html.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/i);
  if (redirect && /^https?:\/\//i.test(redirect[1])) { current = redirect[1]; html = await request(current); }
  const script = html.match(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!script) return null;
  const payload = JSON.parse(script[1].trim().replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  if (!Array.isArray(payload) || !payload[0]) return null;
  const decoded = decodeVoe(payload[0]);
  if (!decoded || !/^https?:\/\//i.test(decoded.source || '')) return null;
  return { url: decoded.source, headers: { Referer: origin(current) + '/', 'User-Agent': UA } };
}
async function siteResolver(source, page) {
  const settings = page.html.match(/\bSF_RESOLVE\s*=\s*['"](\/panel\/savefiles-resolve\.php)['"]\s*,\s*SF_AUTH\s*=\s*['"]&t=([a-f0-9]+)['"]/i);
  const code = source.match(/^https?:\/\/(?:www\.)?savefiles\.com\/(?:e\/)?([a-z0-9]+)(?:[/?#]|$)/i);
  if (!settings || !code) return null;
  const api = BASE + settings[1] + '?code=' + encodeURIComponent(code[1]) + '&t=' + encodeURIComponent(settings[2]) + '&flat=1';
  const result = JSON.parse(await request(api, { headers: { Referer: page.link } }));
  if (!result || !/^https?:\/\//i.test(result.master || '')) return null;
  return { url: result.master, headers: { Referer: BASE + '/', 'User-Agent': UA } };
}
async function vidara(source, page) {
  const match = source.match(/^https?:\/\/(vidara\.to|vidaraa\.cc|vidara\.so|vidarax\.cc|vidaraw\.com|vidaratem\.com|vidaarax\.com|vidaarax\.net|vidavaca\.net|odysseusa\.cc|handfacesnap\.cc|namefacesnap\.cc|thebesthosterv\.com|vidmatrixa\.com|vidchampions\.com|antarcticadocs\.com|nameitweb\.com)\/(?:e\/)?([a-z0-9_-]+)(?:[/?#]|$)/i);
  if (!match) return null;
  const base = origin(source);
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, */*', Origin: base, Referer: base + '/' };
  try {
    const data = JSON.parse(await request(base + '/api/stream', { method: 'POST', headers, body: JSON.stringify({ filecode: match[2], device: 'web' }) }));
    if (data && /^https?:\/\//i.test(data.streaming_url || '')) {
      const streamHeaders = { Referer: base + '/', Origin: base, 'User-Agent': UA };
      // Some hosts return a URL even when the underlying playlist has been removed.
      // Network errors are inconclusive; only discard definitive missing responses.
      if (/\.m3u8(?:[?#]|$)/i.test(data.streaming_url)) {
        try { const check = await fetch(data.streaming_url, { headers: streamHeaders }); if (check.status === 404 || check.status === 410) return null; } catch (_) { /* device may still play it */ }
      }
      return { url: data.streaming_url, headers: streamHeaders };
    }
  } catch (_) { /* Try Gnula's player endpoint below. */ }
  const settings = page.html.match(/\bVD_RESOLVE\s*=\s*['"](\/panel\/vidara-resolve\.php)['"]\s*,\s*VD_AUTH\s*=\s*['"]&t=([a-f0-9]+)['"]/i);
  if (!settings || !/^(?:vidara\.to|vidaraa\.cc)$/i.test(match[1])) return null;
  const playlist = BASE + settings[1] + '?pl=1&code=' + encodeURIComponent(match[2]) + '&host=' + encodeURIComponent(match[1].toLowerCase()) + '&t=' + encodeURIComponent(settings[2]);
  const fallbackHeaders = { Referer: BASE + '/', 'User-Agent': UA };
  const body = await request(playlist, { headers: fallbackHeaders });
  if (!/^\s*#EXTM3U/m.test(body)) return null;
  return { url: playlist, headers: fallbackHeaders };
}
function decodeBase64Url(value) {
  const text = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(text + '='.repeat((4 - text.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function decodeBytes(bytes) {
  let escaped = '';
  for (const b of bytes) escaped += '%' + b.toString(16).padStart(2, '0');
  return decodeURIComponent(escaped).replace(/^\uFEFF/, '');
}
function decodeBysePlayback(playback) {
  if (!playback || !Array.isArray(playback.key_parts) || playback.key_parts.length < 2) return null;
  const version = Number(playback.version);
  const versioned = Number.isInteger(version) && version >= 1 && version <= 20 && playback.key_parts[version - 1] && playback.key_parts[30 - version];
  const i = versioned ? version - 1 : 0, j = versioned ? 30 - version : 1;
  const first = decodeBase64Url(playback.key_parts[i]), second = decodeBase64Url(playback.key_parts[j]);
  const key = new Uint8Array(first.length + second.length); key.set(first); key.set(second, first.length);
  return JSON.parse(decodeBytes(gcm(key, decodeBase64Url(playback.iv)).decrypt(decodeBase64Url(playback.payload))));
}
async function byse(source, page) {
  const host = origin(source);
  const match = source.match(/\/(?:e|embed)\/([a-z0-9_-]+)(?:[/?#]|$)/i);
  if (!host || !match) return null;
  let data = null;
  for (const path of ['/embed/details', '/details']) {
    try { data = JSON.parse(await request(host + '/api/videos/' + encodeURIComponent(match[1]) + path, { headers: { 'User-Agent': BYSE_UA, Referer: source, 'X-Embed-Parent': page.link } })); if (data && data.embed_frame_url) break; } catch (_) { /* try alternate endpoint */ }
  }
  const frame = data && data.embed_frame_url || '';
  const frameHost = origin(frame);
  const frameMatch = frame.match(/\/([a-z0-9_-]+)\/?(?:[?#].*)?$/i);
  const targets = [];
  if (/^https:\/\/(?!localhost(?:\.|$))(?!\d+\.\d+\.\d+\.\d+(?:$|:))[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(frameHost) && frameMatch) targets.push({ base: frameHost, code: frameMatch[1], ref: frame });
  if (!targets.length || frameHost !== host) targets.push({ base: host, code: match[1], ref: source });
  for (const target of targets) {
    let decoded = null;
    try {
      const raw = JSON.parse(await request(target.base + '/api/videos/' + encodeURIComponent(target.code) + '/embed/playback', { headers: { 'User-Agent': BYSE_UA, Referer: target.ref, 'X-Embed-Parent': source } }));
      decoded = decodeBysePlayback(raw && raw.playback);
    } catch (_) { /* Try the attested path. */ }
    if (!decoded || !Array.isArray(decoded.sources) || !decoded.sources.length) {
      try { const { authorizedPlayback } = require('./byse-auth'); decoded = decodeBysePlayback(await authorizedPlayback(target.base, target.code, target.ref, page.link)); }
      catch (error) { console.log('[GnulaHD] ' + (error.message || 'Byse no disponible')); }
    }
    if (!decoded || !Array.isArray(decoded.sources)) continue;
    const candidates = decoded.sources.filter(x => /^https?:\/\//i.test(x.url || ''));
    candidates.sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || (Number(b.bitrate_kbps) || 0) - (Number(a.bitrate_kbps) || 0));
    if (!candidates.length) continue;
    const headers = { Referer: target.base + '/', Origin: target.base, 'User-Agent': BYSE_UA };
    // Byse can return a signed source for a playlist that no longer exists.
    // A network error or access denial is inconclusive; reject only 404/410.
    let candidate = null;
    for (const item of candidates) {
      if (/\.m3u8(?:[?#]|$)/i.test(item.url)) {
        try { const check = await fetch(item.url, { headers }); if (check.status === 404 || check.status === 410) continue; } catch (_) { /* playback may still work */ }
      }
      candidate = item; break;
    }
    if (!candidate) continue;
    const subs = (Array.isArray(decoded.tracks) ? decoded.tracks : Array.isArray(decoded.subtitles) ? decoded.subtitles : []).filter(x => /^https?:\/\//i.test(x.url || x.file || '')).map(x => ({ url: x.url || x.file, language: x.label || x.language || x.title || 'Subtítulos', headers }));
    return { url: candidate.url, headers, subtitles: subs, quality: candidate.height ? String(candidate.height) + 'p' : undefined };
  }
  return null;
}
function isByseSource(source) {
  return /^https?:\/\/(?:byse\.sx|bysevepoin\.com|bysebuho\.com|bysezejataos\.com|byseqekaho\.com|bysekoze\.com|n1mwq\.org)\//i.test(source);
}
async function resolve(server, page) {
  const referer = page.link;
  const source = String(server && server.src || '').split('#')[0];
  if (/^https?:\/\/[^/]+\.m3u8(?:[?#]|$)/i.test(source) || /^https?:\/\/[^\s]+\.m3u8(?:[?#][^\s]*)?$/i.test(source)) return { url: source, headers: { Referer: referer, 'User-Agent': UA } };
  if (/^https?:\/\/(?:www\.)?savefiles\.(?:com|top)\//i.test(source)) {
    try { const stream = await savefiles(source, referer); if (stream) return stream; } catch (_) { /* Gnula fallback */ }
    return siteResolver(source, page);
  }
  if (/^https?:\/\/(?:vidara\.to|vidaraa\.cc|vidara\.so|vidarax\.cc|vidaraw\.com|vidaratem\.com|vidaarax\.com|vidaarax\.net|vidavaca\.net|odysseusa\.cc|handfacesnap\.cc|namefacesnap\.cc|thebesthosterv\.com|vidmatrixa\.com|vidchampions\.com|antarcticadocs\.com|nameitweb\.com)\//i.test(source)) return vidara(source, page);
  if (isByseSource(source)) return byse(source, page);
  if (/^https?:\/\/(?:[^/]+\.)?voe\.sx\//i.test(source)) return voe(source);
  return null;
}
function serverLabel(server, index) {
  const host = origin(String(server && server.src || '')).toLowerCase();
  if (/savefiles\./.test(host)) return 'SaveFiles';
  if (/vidara|vidavaca|odysseusa|handfacesnap|namefacesnap|thebesthosterv|vidmatrixa|vidchampions|antarcticadocs|nameitweb/.test(host)) return 'Vidara';
  if (isByseSource(String(server && server.src || ''))) return 'Byse';
  if (/voe\./.test(host)) return 'Voe';
  const label = String(server && (server.title || server.name) || '').trim();
  return label || 'Servidor ' + (index + 1);
}
function streamName(info, page, mediaType, season, episode, server, language, index) {
  const name = info.titles[0];
  const episodeNumber = mediaType === 'tv' ? ' · T' + season + ' E' + episode : '';
  const ep = mediaType === 'tv' && page.episodeTitle ? ' · ' + page.episodeTitle : '';
  return name + episodeNumber + ep + ' · ' + serverLabel(server, index) + ' · ' + language;
}
async function getStreams(tmdbId, mediaType, season, episode) {
  if (!/^\d+$/.test(String(tmdbId || '')) || !['movie', 'tv'].includes(mediaType)) return [];
  if (mediaType === 'tv' && (!Number.isInteger(Number(season)) || Number(season) < 0 || !Number.isInteger(Number(episode)) || Number(episode) < 1 || season == null || episode == null)) return [];
  try {
    const info = await details(tmdbId, mediaType); if (!info || !info.titles.length) { console.log('[GnulaHD] No se pudo obtener el título de TMDB'); return []; }
    let page = await bounded(findPage(info), 18000); if (!page) { console.log('[GnulaHD] No se encontró una ficha coincidente'); return []; }
    if (mediaType === 'tv') { const ep = episodePage(page, Number(season), Number(episode)); if (!ep) { console.log('[GnulaHD] Episodio no encontrado en la ficha'); return []; } page = ep.playerId ? ep : { link: ep.link, episodeTitle: ep.episodeTitle, html: await request(ep.link, { headers: { Referer: page.link } }) }; }
    const data = await player(page); if (!data || !Array.isArray(data.langs)) { console.log('[GnulaHD] No se pudo leer el reproductor'); return []; }
    const jobs = [], shared = Object.create(null);
    data.langs.forEach(language => (Array.isArray(language.servers) ? language.servers : []).forEach((server, index) => {
      const source = String(server && server.src || '').split('#')[0];
      const byseHost = isByseSource(source);
      if ((HOST_GROUP === 'byse' && !byseHost) || (HOST_GROUP === 'fast' && byseHost)) return;
      // Reuse the same resolution inside this search, retaining each language label.
      if (!shared[source]) shared[source] = bounded(resolve(server, page), 18000);
      jobs.push((async () => {
      try { const stream = await shared[source]; if (!stream || !/^https?:\/\//i.test(stream.url)) return null; const lang = language.label || language.name || 'Idioma desconocido'; const display = streamName(info, page, mediaType, season, episode, server, lang, index); return { name: display, title: display, language: lang, quality: stream.quality, subtitles: stream.subtitles, url: stream.url, headers: stream.headers, type: /\.mp4(?:[?#]|$)/i.test(stream.url) ? 'mp4' : 'hls' }; } catch (error) { console.log('[GnulaHD] ' + (language.label || 'Idioma') + ' servidor ' + (index + 1) + ': ' + (error.message || 'error')); return null; }
    })()); }));
    const seen = new Set(); const streams = (await Promise.all(jobs)).filter(x => { if (!x) return false; const key = x.url + '|' + x.title; if (seen.has(key)) return false; seen.add(key); return true; });
    console.log('[GnulaHD] Servidores: ' + jobs.length + '; enlaces obtenidos: ' + streams.length); return streams;
  } catch (error) { console.log('[GnulaHD] ' + (error.message || error)); return []; }
}
module.exports = { getStreams };
