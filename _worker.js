/* DongRun — Cloudflare Pages "advanced mode" worker (v38).
 *   /sanka/*   → proxy ke https://www.sankavollerei.web.id/anime/*  (+ CORS *, cache tepi). SATU-SATUNYA jalur js/api.js ke sumber
 *                (browser tidak pernah memanggil SankaVollerei langsung → IP pengguna aman; hasil di-cache di tepi).  Contoh: /sanka/donghua/ongoing/2
 *   /api/frameok → cek server-side apakah sebuah embed boleh dimuat dalam iframe (X-Frame-Options / frame-ancestors)
 *   /auth/*    → akun: register / login / me (v38; butuh KV DR_AUTH + Secret AUTH_SECRET, OWNER_PASS — lihat blok Akun di bawah)
 *   /api/health → diagnostik (buka di browser: dongrun.pages.dev/api/health)
 *   /api/img   → proxy gambar poster (sama seperti api/img.js & netlify/functions/img.js)
 *   lainnya    → fail statik (env.ASSETS)
 * Sumber utama = SankaVollerei. Ganti ORIGIN di bawah kalau alamatnya berubah (juga ORIGINS di js/api.js).
 */
const ORIGIN = "https://www.sankavollerei.web.id/anime";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };

// berapa lama (detik) hasil disimpan di cache tepi, menurut jenis endpoint
const ttl = (p) => (/\/(schedule|ongoing|latest|home|ongoing-anime)(\/|$)/.test(p) ? 300
  : /\/episode\//.test(p) ? 120
  : 1800);

const UA_DEFAULT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const BLOCKED = /banned|suspicious activity|ip address has been|attention required|just a moment|cf-browser-verification|access denied/i;
// balasan 200 yang sebenarnya halaman HTML / error JSON jangan sampai tersimpan di cache tepi (punca "Belum ada episode" yang melekat)
const looksGood = (type, body) => {
  if (!body || body.length < 2) return false;
  if (/text\/html/i.test(type)) return false;
  const t = body.trimStart();
  if (t[0] !== "{" && t[0] !== "[") return false;
  try { const j = JSON.parse(body); if (j && typeof j === "object" && !Array.isArray(j) && (j.status === "error" || j.error) && !j.data) return false; } catch (_) { return false; }
  return true;
};

async function proxyApi(request, url, ctx) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: CORS });
  const rest = url.pathname.slice("/sanka".length) || "/";
  const target = ORIGIN + rest + url.search;
  const cache = caches.default, key = new Request(target, { method: "GET" });
  try { const hit = await cache.match(key); if (hit) return withCors(hit, { "X-DR-Cache": "HIT" }); } catch (_) {}
  const ua = request.headers.get("User-Agent") || UA_DEFAULT; // sama seperti rewrite Netlify: UA pelayar diteruskan
  const attempts = [
    { Accept: "application/json, text/plain, */*", "User-Agent": ua, "Accept-Language": "id-ID,id;q=0.9,en;q=0.8" },
    { Accept: "application/json", "User-Agent": UA_DEFAULT },
  ];
  let res = null, body = "", lastErr = "";
  for (let i = 0; i < attempts.length; i++) {
    try {
      res = await fetch(target, { headers: attempts[i], redirect: "follow", signal: AbortSignal.timeout(12000), cf: { cacheTtl: 0 } });
      body = await res.text();
      if (res.ok && !BLOCKED.test(body.slice(0, 2000)) && looksGood(res.headers.get("content-type") || "", body)) break;
      lastErr = "upstream " + res.status;
      if (res.status === 404) break; // 404 sah, jangan ulang
    } catch (e) { lastErr = String(e && e.message || e); res = null; }
  }
  if (!res) return new Response(JSON.stringify({ status: "error", message: "upstream tidak terjangkau: " + lastErr }), { status: 502, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  // sumber membalas "IP banned / suspicious activity" / tantangan Cloudflare → jangan di-cache, jangan diteruskan sebagai 200
  if (BLOCKED.test(body.slice(0, 2000)) || (res.ok && /text\/html/i.test(res.headers.get("content-type") || ""))) {
    return new Response(JSON.stringify({ status: "error", message: "sumber memblokir IP proxy sementara" }), { status: 503, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "600" } });
  }
  const type = res.headers.get("content-type") || "application/json";
  const good = res.ok && looksGood(type, body);
  if (good) {
    const h = { "Content-Type": type, "Cache-Control": "public, max-age=" + ttl(rest) };
    ctx.waitUntil(cache.put(key, new Response(body, { status: 200, headers: h })));
  }
  return withCors(new Response(body, { status: res.status, headers: { "Content-Type": type } }), { "Cache-Control": good ? "public, max-age=" + Math.min(ttl(rest), 120) : "no-store", "X-DR-Cache": "MISS" });
}
function withCors(res, extra = {}) {
  const h = new Headers(res.headers);
  Object.entries({ ...CORS, ...extra }).forEach(([k, v]) => h.set(k, v));
  return new Response(res.body, { status: res.status, headers: h });
}

function frameVerdict(headers, status, origin) {
  const xfo = (headers.get("x-frame-options") || "").toLowerCase();
  const csp = headers.get("content-security-policy") || "";
  const fa = ((csp.match(/frame-ancestors\s+([^;]+)/i) || [])[1] || "").toLowerCase();
  let host = ""; try { host = new URL(origin).host.toLowerCase(); } catch (_) {}
  if (/deny|sameorigin/.test(xfo)) return { embeddable: false, why: "x-frame-options: " + xfo };
  if (/allow-from/.test(xfo) && !(host && xfo.includes(host))) return { embeddable: false, why: "x-frame-options: " + xfo };
  if (fa && !(/(^|\s)\*(\s|$)/.test(fa) || /(^|\s)https?:(\s|$)/.test(fa) || (host && fa.includes(host)))) return { embeddable: false, why: "frame-ancestors " + fa };
  if (status === 404 || status === 410) return { embeddable: false, why: "HTTP " + status };
  return { embeddable: true };
}
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;

// /api/frameok?u=<url>&o=<origin app>  → {embeddable:bool}. Dibaca di server karena browser tidak bisa melihat header X-Frame-Options lintas-origin.
async function frameOk(url) {
  const h = { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=1800" };
  try {
    const t = new URL(url.searchParams.get("u") || "");
    if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) return new Response(JSON.stringify({ embeddable: true, why: "bad url" }), { status: 400, headers: h });
    const r = await fetch(t.href, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36", Accept: "text/html,*/*;q=0.8", Referer: url.searchParams.get("o") || t.origin + "/" }, signal: AbortSignal.timeout(6000), cf: { cacheTtl: 1800, cacheEverything: true } });
    try { r.body && r.body.cancel(); } catch (_) {}
    return new Response(JSON.stringify(frameVerdict(r.headers, r.status, url.searchParams.get("o") || "")), { headers: h });
  } catch (_) { return new Response(JSON.stringify({ embeddable: true, why: "unreachable-from-edge" }), { headers: { ...h, "Cache-Control": "no-store" } }); }
}

const sniffImg = (u8) => {
  if (!u8 || u8.length < 4) return "";
  const h = (i) => u8[i];
  if (h(0) === 0xff && h(1) === 0xd8) return "image/jpeg";
  if (h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4e && h(3) === 0x47) return "image/png";
  if (h(0) === 0x47 && h(1) === 0x49 && h(2) === 0x46) return "image/gif";
  if (u8.length > 12 && h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46 && h(8) === 0x57 && h(9) === 0x45 && h(10) === 0x42 && h(11) === 0x50) return "image/webp";
  if (u8.length > 12 && h(4) === 0x66 && h(5) === 0x74 && h(6) === 0x79 && h(7) === 0x70) return "image/avif";
  if (h(0) === 0x3c) { const t = new TextDecoder().decode(u8.slice(0, 200)).toLowerCase(); if (t.includes("<svg")) return "image/svg+xml"; }
  return "";
};
const IMG_HEADERS = { "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" };
async function proxyImg(request, url, ctx) {
  let t;
  try { t = new URL(url.searchParams.get("u") || ""); } catch (_) { return new Response("bad url", { status: 400 }); }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) return new Response("bad url", { status: 400 });
  const cache = caches.default, key = new Request(url.origin + "/api/img?u=" + encodeURIComponent(t.href), { method: "GET" });
  try { const hit = await cache.match(key); if (hit) return hit; } catch (_) {}
  const ua = request.headers.get("User-Agent") || UA_DEFAULT;
  // beberapa CDN poster menolak Referer-nya sendiri, yang lain menolak tanpa Referer → cuba keduanya
  const tries = [
    { "User-Agent": ua, Referer: t.origin + "/", Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
    { "User-Agent": UA_DEFAULT, Accept: "image/*,*/*;q=0.8" },
  ];
  for (const headers of tries) {
    try {
      const r = await fetch(t.href, { headers, redirect: "follow", signal: AbortSignal.timeout(10000), cf: { cacheEverything: true, cacheTtl: 604800 } });
      if (!r.ok) continue;
      const buf = await r.arrayBuffer();
      if (buf.byteLength < 64 || buf.byteLength > 15e6) continue;
      let type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      const sniffed = sniffImg(new Uint8Array(buf, 0, Math.min(buf.byteLength, 256)));
      if (!type.startsWith("image/")) type = sniffed; // octet-stream / binary / tanpa type → tentukan dari isi fail
      if (!type) continue;                              // benar-benar bukan gambar (halaman HTML dsb.)
      const out = new Response(buf, { status: 200, headers: { "Content-Type": type, ...IMG_HEADERS } });
      ctx.waitUntil(cache.put(key, out.clone()));
      return out;
    } catch (_) {}
  }
  return new Response("not an image", { status: 404, headers: { "Cache-Control": "public, max-age=60", "Access-Control-Allow-Origin": "*" } });
}

// /api/health → diagnostik: membuktikan _worker.js aktif + apakah sumber data & gambar terjangkau dari Cloudflare
async function health(url) {
  const out = { worker: "aktif", time: new Date().toISOString(), colo: null, sanka: null, image: null };
  const probe = async (u, headers) => {
    try {
      const r = await fetch(u, { headers, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 0 } });
      const txt = (await r.text()).slice(0, 160).replace(/\s+/g, " ");
      return { status: r.status, type: r.headers.get("content-type"), snippet: txt };
    } catch (e) { return { error: String(e && e.message || e) }; }
  };
  out.sanka = await probe(ORIGIN + "/donghua/ongoing/1", { Accept: "application/json", "User-Agent": UA_DEFAULT });
  const img = url.searchParams.get("u");
  if (img) out.image = await probe(img, { "User-Agent": UA_DEFAULT, Accept: "image/*" });
  return new Response(JSON.stringify(out, null, 2), { headers: { ...JH, ...CORS } });
}

// ---------- Akun (v38) — /auth/register · /auth/login · /auth/me ----------
// Butuh di Cloudflare Pages → Settings → Functions/Bindings:  KV namespace `DR_AUTH`  ·  Secret `AUTH_SECRET` (acak ≥32 karakter)
// Akun Owner/Developer:  Secret `OWNER_PASS` = password akun "Zamri". TIDAK ada password di kode/zip — hanya di Secret. Tanpa OWNER_PASS, login Owner nonaktif.
const OWNER = "zamri";
const RESERVED = new Set([OWNER, "admin", "administrator", "owner", "developer", "dev", "dongrun", "moderator", "staff", "support", "system"]);
const JH = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: JH });
const fail = (message, status = 400) => jres({ ok: false, message }, status);
const te = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a, b) => { a = new Uint8Array(a); b = new Uint8Array(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const sha256 = (s) => crypto.subtle.digest("SHA-256", te.encode(s));
async function pbkdf2(pass, salt) {
  const k = await crypto.subtle.importKey("raw", te.encode(pass), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, k, 256); // 100000 = batas Workers
}
async function hmac(secret, data) {
  const k = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, te.encode(data));
}
async function makeToken(env, name, role) {
  const body = b64u(te.encode(JSON.stringify({ n: name, r: role, exp: Date.now() + 30 * 864e5 })));
  return body + "." + b64u(await hmac(env.AUTH_SECRET, body));
}
async function readToken(env, request) {
  const t = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const [body, sig] = t.split(".");
  if (!body || !sig) return null;
  try {
    if (!same(await hmac(env.AUTH_SECRET, body), unb64u(sig))) return null;
    const j = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return j && j.exp > Date.now() ? j : null;
  } catch (_) { return null; }
}
// batas percobaan per IP: 20 per 10 menit (KV; kalau KV tak ada, dilewati)
async function throttled(env, request) {
  if (!env.DR_AUTH) return false;
  const key = "rl:" + (request.headers.get("CF-Connecting-IP") || "x");
  const n = parseInt(await env.DR_AUTH.get(key), 10) || 0;
  if (n >= 20) return true;
  await env.DR_AUTH.put(key, String(n + 1), { expirationTtl: 600 });
  return false;
}
async function authApi(request, env, url) {
  if (!env.AUTH_SECRET) return fail("Akun belum dikonfigurasi di server (AUTH_SECRET belum diisi).", 503);
  const path = url.pathname.slice("/auth".length);
  if (path === "/me" && request.method === "GET") {
    const t = await readToken(env, request);
    return t ? jres({ ok: true, name: t.n, role: t.r }) : fail("Sesi habis, silakan masuk lagi.", 401);
  }
  if (request.method !== "POST" || (path !== "/login" && path !== "/register")) return fail("Not found", 404);
  let b; try { b = await request.json(); } catch (_) { return fail("Permintaan tidak valid."); }
  const name = String((b && b.username) || "").trim(), pass = String((b && b.password) || "");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return fail("Username 3–20 karakter: huruf, angka, atau _.");
  if (pass.length < 8 || pass.length > 128) return fail("Password minimal 8 karakter.");
  const low = name.toLowerCase();
  if (await throttled(env, request)) return fail("Terlalu banyak percobaan. Coba lagi dalam 10 menit.", 429);

  if (path === "/login") {
    if (low === OWNER) { // Owner/Developer: password hanya dari Secret OWNER_PASS
      if (!env.OWNER_PASS) return fail("Login Owner belum diaktifkan di server.", 503);
      if (!same(await sha256(pass), await sha256(env.OWNER_PASS))) return fail("Username atau password salah.", 401);
      return jres({ ok: true, name: "Zamri", role: "dev", token: await makeToken(env, "Zamri", "dev") });
    }
    if (!env.DR_AUTH) return fail("Penyimpanan akun (KV DR_AUTH) belum dipasang.", 503);
    const u = await env.DR_AUTH.get("u:" + low, "json");
    // hash dummy supaya waktu respons sama baik username ada maupun tidak
    const salt = u ? unb64u(u.salt) : new Uint8Array(16);
    const h = await pbkdf2(pass, salt);
    if (!u || !same(h, unb64u(u.hash))) return fail("Username atau password salah.", 401);
    return jres({ ok: true, name: u.name, role: "user", token: await makeToken(env, u.name, "user") });
  }

  // register
  if (RESERVED.has(low)) return fail("Username ini dicadangkan. Pilih yang lain.", 409);
  if (!env.DR_AUTH) return fail("Penyimpanan akun (KV DR_AUTH) belum dipasang.", 503);
  if (await env.DR_AUTH.get("u:" + low)) return fail("Username sudah dipakai.", 409);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.DR_AUTH.put("u:" + low, JSON.stringify({ name, salt: b64u(salt), hash: b64u(await pbkdf2(pass, salt)), created: Date.now() }));
  return jres({ ok: true, name, role: "user", token: await makeToken(env, name, "user") });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/sanka" || url.pathname.startsWith("/sanka/")) return proxyApi(request, url, ctx);
    if (url.pathname.startsWith("/auth/")) return authApi(request, env, url);
    if (url.pathname === "/api/img") return proxyImg(request, url, ctx);
    if (url.pathname === "/api/health") return health(url);
    if (url.pathname === "/api/frameok") return frameOk(url);
    if (/^\/anime\/[^/]+\/?$/.test(url.pathname)) return env.ASSETS.fetch(new Request(url.origin + "/", request)); // v60
    return env.ASSETS.fetch(request);
  },
};
