var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve2, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve2(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};

// src/gnulahd/index.js
var BASE = "https://ww3.gnulahd.nu";
var TMDB_KEY = "439c478a771f35c05022f9feabcca01c";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
function request(_0) {
  return __async(this, arguments, function* (url2, options = {}) {
    const response = yield fetch(url2, __spreadProps(__spreadValues({}, options), { headers: __spreadValues({ "User-Agent": UA }, options.headers) }));
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.text();
  });
}
function attr(text, name) {
  const match = text.match(new RegExp("(?:^|\\s)" + name + `\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return match ? match[2].replace(/&amp;/g, "&") : "";
}
function plain(text) {
  return String(text || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&(?:nbsp|#160);/g, " ").trim();
}
function normalize(text) {
  return plain(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
function url(value) {
  const href = String(value || "").trim();
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith("//")) return "https:" + href;
  if (href.startsWith("/")) return BASE + href;
  return "";
}
function sameSite(value) {
  return /^https:\/\/ww3\.gnulahd\.nu(?:\/|$)/i.test(value);
}
function classText(html, cls) {
  const rx = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*class=["'][^"']*\\b` + cls + `\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/\\1>`, "i");
  const match = html.match(rx);
  return match ? plain(match[2]) : "";
}
function cards(html) {
  const items = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while (m = re.exec(html)) {
    if (!/\bgnrd-card\b/i.test(attr(m[1], "class"))) continue;
    const link = url(attr(m[1], "href"));
    const title = classText(m[2], "gnrd-card-title") || attr(m[1], "title");
    const year = plain(m[2]).match(/\b(?:19|20)\d{2}\b/);
    if (sameSite(link) && /\/ver\//.test(link) && title) items.push({ link, title, year: year ? year[0] : "" });
  }
  return items;
}
function details(id, type) {
  return __async(this, null, function* () {
    const result = yield Promise.all(["es-MX", "es-ES", "en-US"].map((language) => __async(null, null, function* () {
      try {
        return JSON.parse(yield request(`https://api.themoviedb.org/3/${type}/${encodeURIComponent(id)}?api_key=${TMDB_KEY}&language=${language}`));
      } catch (_) {
        return null;
      }
    })));
    const first = result.find((x) => x && x.id);
    if (!first) return null;
    const titles = [];
    result.filter(Boolean).forEach((x) => [x.title, x.name, x.original_title, x.original_name].forEach((t) => {
      if (t && !titles.some((v) => normalize(v) === normalize(t))) titles.push(t);
    }));
    return { titles, type, year: String(first.release_date || first.first_air_date || "").slice(0, 4) };
  });
}
function findPage(info) {
  return __async(this, null, function* () {
    const seen = /* @__PURE__ */ new Set();
    const wanted = info.titles.map(normalize);
    for (const title of info.titles) {
      let search;
      try {
        search = yield request(BASE + "/?s=" + encodeURIComponent(title), { headers: { Referer: BASE + "/" } });
      } catch (_) {
        continue;
      }
      const results = cards(search).sort((a, b) => Number(wanted.includes(normalize(b.title))) - Number(wanted.includes(normalize(a.title))));
      for (const item of results.slice(0, 30)) {
        if (seen.has(item.link)) continue;
        seen.add(item.link);
        try {
          const html = yield request(item.link, { headers: { Referer: BASE + "/" } });
          const candidates = [item.title, classText(html, "gnrd-fi-title"), classText(html, "gnrd-fi-orig")];
          if (!candidates.some((t) => wanted.includes(normalize(t)))) continue;
          const yr = classText(html, "gnrd-eyebrow").match(/\b(?:19|20)\d{2}\b/);
          if (info.type === "movie" && info.year && (yr || item.year) && (yr ? yr[0] : item.year) !== info.year) continue;
          return { link: item.link, html };
        } catch (_) {
        }
      }
    }
    return null;
  });
}
function episodeLink(html, season, episode) {
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  const pattern = new RegExp("(?:^|[^0-9])0*" + season + "\\s*x\\s*0*" + episode + "(?:[^0-9]|$)|s0*" + season + "[ ._-]*e0*" + episode + "(?:[^0-9]|$)", "i");
  while (m = re.exec(html)) {
    const href = attr(m[1], "href");
    const link = url(href);
    if (href && sameSite(link) && pattern.test(href + " " + plain(m[2]) + " " + attr(m[1], "title"))) return link;
  }
  return "";
}
function unpack(encoded) {
  const binary = atob(encoded);
  const key = [103, 78, 55, 100];
  let bytes = "";
  for (let i = 0; i < binary.length; i++) bytes += "%" + (binary.charCodeAt(i) ^ key[i % key.length]).toString(16).padStart(2, "0");
  return JSON.parse(decodeURIComponent(bytes));
}
function player(page) {
  return __async(this, null, function* () {
    const id = page.html.match(/\b_gnrdPid\s*=\s*(\d+)/);
    const token = page.html.match(/\b_gnrdTok\s*=\s*['"]([a-f\d]+)['"]/i);
    if (!id || !token) return null;
    const api = BASE + "/wp-json/gnrd/v1/player?id=" + encodeURIComponent(id[1]) + "&t=" + encodeURIComponent(token[1]);
    const data = JSON.parse(yield request(api, { headers: { Referer: page.link, Origin: BASE } }));
    return unpack(data.p);
  });
}
function origin(urlText) {
  const m = urlText.match(/^https?:\/\/[^/]+/i);
  return m ? m[0] : "";
}
function savefiles(embed, referer) {
  return __async(this, null, function* () {
    const host = origin(embed);
    const code = embed.match(/\/e\/([^/?#]+)/i);
    if (!code) return null;
    yield request(embed, { headers: { Referer: referer } });
    const body = "op=embed&file_code=" + encodeURIComponent(code[1]) + "&auto=1&referer=" + encodeURIComponent(referer);
    const html = yield request(host + "/dl", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", Origin: host, Referer: referer }, body });
    const m = html.match(/(?:["']?file["']?)\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i);
    if (!m) return null;
    return { url: m[1].replace(/\\\//g, "/").replace(/&amp;/g, "&"), headers: { Referer: host + "/", "User-Agent": UA } };
  });
}
function decodeVoe(value) {
  value = value.replace(/[a-zA-Z]/g, (char) => {
    const code = char.charCodeAt(0), base = code <= 90 ? 65 : 97;
    return String.fromCharCode((code - base + 13) % 26 + base);
  });
  ["@$", "^^", "~@", "%?", "*~", "!!", "#&"].forEach((marker) => {
    value = value.split(marker).join("_");
  });
  value = atob(value.split("_").join(""));
  value = Array.from(value).map((char) => String.fromCharCode((char.charCodeAt(0) - 3 + 256) % 256)).reverse().join("");
  return JSON.parse(atob(value));
}
function voe(embed) {
  return __async(this, null, function* () {
    let current = embed;
    let html = yield request(current);
    const redirect = html.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/i);
    if (redirect && /^https?:\/\//i.test(redirect[1])) {
      current = redirect[1];
      html = yield request(current);
    }
    const script = html.match(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!script) return null;
    const payload = JSON.parse(script[1].trim().replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    if (!Array.isArray(payload) || !payload[0]) return null;
    const decoded = decodeVoe(payload[0]);
    if (!decoded || !/^https?:\/\//i.test(decoded.source || "")) return null;
    return { url: decoded.source, headers: { Referer: origin(current) + "/", "User-Agent": UA } };
  });
}
function resolve(server, referer) {
  return __async(this, null, function* () {
    const source = server && server.src || "";
    if (/^https?:\/\/[^/]+\.m3u8(?:[?#]|$)/i.test(source) || /^https?:\/\/[^\s]+\.m3u8(?:[?#][^\s]*)?$/i.test(source)) return { url: source, headers: { Referer: referer, "User-Agent": UA } };
    if (/^https?:\/\/(?:[^/]+\.)?savefiles\.com\//i.test(source)) return savefiles(source, referer);
    if (/^https?:\/\/(?:[^/]+\.)?voe\.(?:sx|[a-z]{2,})(?::\d+)?\//i.test(source)) return voe(source);
    return null;
  });
}
function getStreams(tmdbId, mediaType, season, episode) {
  return __async(this, null, function* () {
    if (!/^\d+$/.test(String(tmdbId || "")) || !["movie", "tv"].includes(mediaType)) return [];
    if (mediaType === "tv" && (!Number.isInteger(Number(season)) || Number(season) < 0 || !Number.isInteger(Number(episode)) || Number(episode) < 1 || season == null || episode == null)) return [];
    try {
      const info = yield details(tmdbId, mediaType);
      if (!info || !info.titles.length) return [];
      let page = yield findPage(info);
      if (!page) return [];
      if (mediaType === "tv") {
        const link = episodeLink(page.html, Number(season), Number(episode));
        if (!link) return [];
        page = { link, html: yield request(link, { headers: { Referer: page.link } }) };
      }
      const data = yield player(page);
      if (!data || !Array.isArray(data.langs)) return [];
      const jobs = [];
      data.langs.forEach((language) => (Array.isArray(language.servers) ? language.servers : []).forEach((server) => jobs.push((() => __async(null, null, function* () {
        try {
          const stream = yield resolve(server, page.link);
          if (!stream || !/^https?:\/\//i.test(stream.url)) return null;
          return { name: "GnulaHD", title: (language.label || language.name || "Idioma desconocido") + " \xB7 " + (server.name || "HLS"), quality: "Unknown", url: stream.url, headers: stream.headers, type: "hls" };
        } catch (_) {
          return null;
        }
      }))())));
      const seen = /* @__PURE__ */ new Set();
      return (yield Promise.all(jobs)).filter((x) => {
        if (!x) return false;
        const key = x.url + "|" + x.title;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    } catch (error) {
      console.log("[GnulaHD] " + (error.message || error));
      return [];
    }
  });
}
module.exports = { getStreams };
