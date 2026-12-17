// v96 — Cloudflare Worker: /?u=<url halaman embed> → {ok, url, kind, via}
// Port dari api/resolve.js (fungsi Vercel sedia ada) ke Cloudflare Workers, supaya ada
// endpoint resolve KEDUA yang jalan dari edge Cloudflare (IP keluar berbeza daripada Vercel —
// berguna kalau satu-satu host embed mula sekat IP Vercel, macam SankaVollerei dulu).
// Logik pengekstrakan SAMA PERSIS dengan api/resolve.js (HOSTS khusus per hos + generic() untuk
// StreamWish/Filemoon/VidHide/Vidguard/RPMShare/Terabox/dll. yang dibungkus p.a.c.k.e.r) — kekalkan
// kedua-dua fail segerak kalau salah satu diubah.
//
// Deploy (perlu akaun Cloudflare percuma, tak perlu kad kredit utk had free tier):
//   npm i -g wrangler
//   cd worker && wrangler deploy
// Lepas deploy, wrangler bagi URL macam https://dongrun-resolve.<subdomain>.workers.dev
// Tampal URL tu dalam index.html: window.DR_PROXY2 = "https://dongrun-resolve.<subdomain>.workers.dev";
// (DR_PROXY2 = resolver edge Cloudflare, dicuba SELEPAS DR_PROXY/Vercel gagal — lihat js/app.js resolveOne)

const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const cache = new Map(); // url → { t, v } — hidup selagi isolate Worker ni panas (best-effort, sama macam cache Vercel)
const TTL = 5 * 60 * 1000;

async function get(url, referer, ms = 5000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/json,*/*", "Accept-Language": "id-ID,id;q=0.9,en;q=0.8", ...(referer ? { Referer: referer } : {}) }, redirect: "follow", signal: ac.signal });
    if (!r.ok) return "";
    const txt = await r.text();
    return txt.length > 2_000_000 ? txt.slice(0, 2_000_000) : txt;
  } catch (_) { return ""; } finally { clearTimeout(timer); }
}

// Dean Edwards p.a.c.k.e.r. — banyak pemain embed membungkus JS-nya begini
function unpack(src) {
  const out = [];
  const re = /\}\s*\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:[^'\\]|\\.)*)'\.split\('\|'\)/g;
  let m;
  while ((m = re.exec(src))) {
    const payload = m[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\"), base = +m[2], words = m[4].split("|");
    const enc = (n) => (n < base ? "" : enc(Math.floor(n / base))) + ((n %= base) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
    const dict = {};
    let c = +m[3];
    while (c--) dict[enc(c)] = words[c] || enc(c);
    out.push(payload.replace(/\b\w+\b/g, (w) => dict[w] || w));
  }
  return out.join("\n");
}

const clean = (u) => u.replace(/\\u0026/g, "&").replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/\\+$/, "");
function findMedia(text) {
  const t = clean(text);
  const found = new Set();
  const re = /https?:\/\/[^\s"'<>\\()]+?\.(m3u8|mp4)(?:\?[^\s"'<>\\()]*)?/gi;
  let m;
  while ((m = re.exec(t))) found.add(m[0]);
  // pola "file":"…", sources:[{src:"…"}] tanpa sambungan jelas
  const re2 = /["'](?:file|src|source|hls|url)["']\s*:\s*["'](https?:\/\/[^"']+)["']/gi;
  while ((m = re2.exec(t))) if (/m3u8|mp4|\/hls\/|videoplayback/i.test(m[1])) found.add(m[1]);
  const list = [...found].filter((u) => !/\.(jpg|png|webp|vtt|srt)\b/i.test(u) && !/\/ads?\/|preroll|doubleclick/i.test(u));
  const hls = list.find((u) => /\.m3u8/i.test(u));
  return hls ? { url: hls, kind: "hls" } : list[0] ? { url: list[0], kind: "file" } : null;
}

const HOSTS = [
  { // Dailymotion: metadata awam → HLS
    test: /(^|\.)(dailymotion\.com|dai\.ly)$/i,
    async run(u) {
      const id = (u.pathname.match(/\/(?:embed\/)?video\/([a-z0-9]+)/i) || u.pathname.match(/^\/([a-z0-9]+)$/i) || [])[1];
      if (!id) return null;
      const j = await get("https://www.dailymotion.com/player/metadata/video/" + id, "https://www.dailymotion.com/");
      try {
        const q = JSON.parse(j).qualities || {};
        const a = (q.auto || [])[0];
        if (a && a.url) return { url: a.url, kind: "hls", via: "dailymotion" };
      } catch (_) {}
      return null;
    },
  },
];

const unesc = (t) => String(t).replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\\u0026/g, "&").replace(/\\\//g, "/");
// v96: Workers runtime tak ada Buffer node — atob() + TextDecoder (keduanya standard Web API, wujud dalam Workers)
function b64(t) {
  try {
    const bin = atob(String(t));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch (_) { return ""; }
}

HOSTS.push(
  { // VK Video: video_ext.php?oid&id&hash → playerParams berisi "url144…url1080" (mp4) dan "hls" → fail langsung (ambil kualiti tertinggi ≤1080p).
    test: /(^|\.)(vk\.com|vk\.ru|vkvideo\.ru)$/i,
    async run(u) {
      const html = await get(u.href, "https://vk.com/", 8000);
      if (!html) return null;
      const t = unesc(html);
      const files = [...t.matchAll(/"url(144|240|360|480|720|1080)"\s*:\s*"(https?:[^"]+)"/g)].map((x) => ({ q: +x[1], u: x[2] })).sort((a, b) => b.q - a.q);
      if (files[0]) { const f = files[0].u; return { url: /\.mp4(\?|#|$)/i.test(f) ? f : f + "#.mp4", kind: "file", via: "vk", ref: "https://vk.com" }; }
      const hls = (t.match(/"hls(?:_ondemand)?"\s*:\s*"(https?:[^"]+)"/) || [])[1];
      if (hls) return { url: /\.m3u8(\?|#|$)/i.test(hls) ? hls : hls + "#.m3u8", kind: "hls", via: "vk", ref: "https://vk.com" };
      return null;
    },
  },
  { // Krakenfiles: /view/<id>/file.html atau /embed-video/<id> → halaman embed berisi <source src="//…"> / data-src
    test: /(^|\.)krakenfiles\.com$/i,
    async run(u) {
      const id = (u.pathname.match(/\/(?:view|embed-video)\/([A-Za-z0-9]+)/) || [])[1];
      if (!id) return null;
      for (const page of [u.origin + "/embed-video/" + id, u.origin + "/view/" + id + "/file.html"]) {
        const html = await get(page, u.origin + "/");
        if (!html) continue;
        const src = (html.match(/<source[^>]+src=["']([^"']+)["']/i) || html.match(/data-src-url=["']([^"']+)["']/i) || [])[1];
        const hit = src ? { url: new URL(unesc(src), page).href, kind: /\.m3u8/i.test(src) ? "hls" : "file" } : (findMedia(html) || findMedia(unpack(html)));
        if (hit) return { ...hit, via: "krakenfiles", ref: u.origin };
      }
      return null;
    },
  },
  { // Pixeldrain: /u/<id> atau /api/file/<id> → fail langsung (menyokong Range)
    test: /(^|\.)pixeldrain\.(com|net|dev)$/i,
    async run(u) {
      const id = (u.pathname.match(/\/(?:u|api\/file)\/([A-Za-z0-9_-]+)/) || [])[1];
      return id ? { url: u.origin + "/api/file/" + id, kind: "file", via: "pixeldrain", ref: u.origin } : null;
    },
  },
  { // OK.ru: <div data-options="{…flashvars:{metadata:'{…hlsManifestUrl…}'}}">
    test: /(^|\.)(ok\.ru|odnoklassniki\.ru)$/i,
    async run(u) {
      const html = await get(u.href, u.origin + "/");
      const m = html.match(/data-options="([^"]+)"/);
      if (!m) return null;
      try {
        const opt = JSON.parse(unesc(m[1]));
        const meta = typeof opt.flashvars.metadata === "string" ? JSON.parse(opt.flashvars.metadata) : opt.flashvars.metadata;
        const hls = meta.hlsMasterPlaylistUrl || meta.hlsManifestUrl || meta.ondemandHls;
        if (hls) return { url: hls, kind: "hls", via: "ok.ru", ref: u.origin };
        const vids = (meta.videos || []).filter((v) => v.url);
        const order = ["full", "hd", "sd", "low", "lowest", "mobile"];
        vids.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
        if (vids[0]) return { url: vids[0].url, kind: "file", via: "ok.ru", ref: u.origin };
      } catch (_) {}
      return null;
    },
  },
  { // Blogger video: VIDEO_CONFIG = {"streams":[{"play_url":"…","format_id":22}]}
    test: /(^|\.)blogger\.com$/i,
    async run(u) {
      const html = await get(u.href, "https://www.blogger.com/");
      const ORDER = [37, 22, 59, 18], rank = (f) => { const i = ORDER.indexOf(f); return i < 0 ? ORDER.length : i; };
      const urls = [...html.matchAll(/"play_url"\s*:\s*"([^"]+)"(?:\s*,\s*"format_id"\s*:\s*(\d+))?/g)]
        .map((x) => ({ u: unesc(x[1].replace(/\\u003d/g, "=").replace(/\\u0026/g, "&")), f: +x[2] || 0 }))
        .sort((a, b) => rank(a.f) - rank(b.f)).map((x) => x.u);
      return urls[0] ? { url: urls[0], kind: "file", via: "blogger" } : null;
    },
  },
  { // Streamtape: innerHTML = '//streamtape.com/get_video?id=…' + ('xcdb…').substring(N)
    test: /(^|\.)(streamtape\.[a-z]+|strtape\.[a-z]+|tapecontent\.net|shavetape\.[a-z]+)$/i,
    async run(u) {
      const html = await get(u.href, u.origin + "/");
      const all = [...html.matchAll(/getElementById\(['"](?:ideoooolink|robotlink|norobotlink)['"]\)\.innerHTML\s*=\s*([^;]+);/g)].map((x) => x[1]);
      for (const expr of all.reverse()) {
        const m = expr.match(/['"](\/\/[^'"]+)['"]\s*\+\s*\(?\s*['"]([^'"]*)['"]\s*\)?\.substring\((\d+)\)/);
        if (m) return { url: "https:" + m[1] + m[2].substring(+m[3]), kind: "file", via: "streamtape", ref: u.origin };
      }
      return null;
    },
  },
  { // Mp4Upload: player.src({type:"video/mp4",src:"https://…/video.mp4"}) — fail menolak tanpa Referer hos → ref dipulangkan
    test: /(^|\.)mp4upload\.com$/i,
    async run(u) {
      const html = await get(u.href, u.origin + "/");
      const hit = findMedia(html) || findMedia(unpack(html));
      return hit ? { ...hit, via: "mp4upload", ref: u.origin } : null;
    },
  },
);

async function generic(u, depth = 0) {
  const html = await get(u.href, u.origin + "/");
  if (!html) return null;
  let hit = findMedia(html) || findMedia(unpack(html));
  if (!hit) { // URL disembunyikan sebagai atob("…") / <source src>
    const decoded = [...html.matchAll(/atob\(\s*["']([A-Za-z0-9+\/=]{20,})["']\s*\)/g)].map((x) => b64(x[1])).join("\n");
    hit = (decoded && findMedia(decoded)) || findMedia([...html.matchAll(/<(?:source|video)[^>]+src=["']([^"']+)["']/gi)].map((x) => { try { return new URL(unesc(x[1]), u.href).href; } catch (_) { return ""; } }).join("\n"));
  }
  if (hit) return { ...hit, via: "page", ref: u.origin };
  if (depth < 1) { // satu lapis iframe bersarang
    const fr = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
    if (fr) { try { const n = new URL(fr[1].replace(/&amp;/g, "&"), u.href); if (/^https?:$/.test(n.protocol) && !PRIVATE.test(n.hostname)) return generic(n, depth + 1); } catch (_) {} }
  }
  return null;
}

const JSON_HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...JSON_HEADERS, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" } });
    }
    const q = new URL(request.url).searchParams;
    if (q.has("probe")) return new Response(null, { status: 204, headers: JSON_HEADERS });
    let u;
    try { u = new URL(String(q.get("u") || "")); } catch (_) { return json({ ok: false, error: "bad url" }, 400); }
    if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname)) return json({ ok: false, error: "bad url" }, 400);
    const hit = cache.get(u.href);
    if (hit && Date.now() - hit.t < TTL) return json(hit.v);
    let r = null;
    try {
      const h = HOSTS.find((x) => x.test.test(u.hostname));
      if (h) r = await h.run(u);
      if (!r) r = await generic(u);
    } catch (_) {}
    const v = r && r.url ? { ok: true, url: r.url, kind: r.kind, via: r.via, ref: r.ref || u.origin } : { ok: false };
    if (cache.size > 300) cache.clear();
    cache.set(u.href, { t: Date.now(), v: v.ok ? v : { ok: false } });
    return json(v);
  },
};
