// ===== DongRun Relay — proxy /sanka/* (API) + /api/img (gambar) + /api/health =====
// Drop-in pengganti _worker.js untuk host yang IP-nya TIDAK diblokir SankaVollerei. Semua jalur & header CORS sama persis.
const ORIGIN = (typeof Deno !== "undefined" ? Deno.env.get("UPSTREAM") : process.env.UPSTREAM) || "https://www.sankavollerei.web.id/anime";
const UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };
const BLOCKED = /banned|suspicious activity|ip address has been|attention required|just a moment|cf-browser-verification|access denied/i;
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const ttl = (p) => (/\/(schedule|ongoing|latest|home|ongoing-anime)(\/|$)/.test(p) ? 300 : /\/episode\//.test(p) ? 120 : 1800);
const mem = new Map(); // cache sederhana di memori (hilang kalau instance restart)
const memGet = (k) => { const e = mem.get(k); if (!e) return null; if (e.x < Date.now()) { mem.delete(k); return null; } return e; };
const memSet = (k, v, sec) => { if (mem.size > 400) mem.delete(mem.keys().next().value); mem.set(k, { v, x: Date.now() + sec * 1000 }); };
const J = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
const looksGood = (type, body) => {
  if (!body || body.length < 2 || /text\/html/i.test(type)) return false;
  const t = body.trimStart(); if (t[0] !== "{" && t[0] !== "[") return false;
  try { const j = JSON.parse(body); if (j && !Array.isArray(j) && (j.status === "error" || j.error) && !j.data) return false; } catch (_) { return false; }
  return true;
};
async function api(req, url) {
  const rest = url.pathname.slice("/sanka".length) || "/", target = ORIGIN + rest + url.search;
  const hit = memGet(target); if (hit) return new Response(hit.v, { headers: { ...CORS, "Content-Type": "application/json", "X-DR-Cache": "HIT", "Cache-Control": "public, max-age=60" } });
  const ua = req.headers.get("user-agent") || UA;
  let res = null, body = "", err = "";
  for (const h of [{ Accept: "application/json", "User-Agent": ua }, { Accept: "application/json", "User-Agent": UA }]) {
    try {
      res = await fetch(target, { headers: h, redirect: "follow", signal: AbortSignal.timeout(12000) });
      body = await res.text();
      if (res.ok && !BLOCKED.test(body.slice(0, 2000)) && looksGood(res.headers.get("content-type") || "", body)) break;
      err = "upstream " + res.status; if (res.status === 404) break;
    } catch (e) { err = String(e && e.message || e); res = null; }
  }
  if (!res) return J({ status: "error", message: "upstream tidak terjangkau: " + err }, 502);
  if (BLOCKED.test(body.slice(0, 2000)) || (res.ok && /text\/html/i.test(res.headers.get("content-type") || ""))) return J({ status: "error", message: "sumber memblokir IP relay ini" }, 503, { "Retry-After": "600" });
  const type = res.headers.get("content-type") || "application/json", good = res.ok && looksGood(type, body);
  if (good) memSet(target, body, ttl(rest));
  return new Response(body, { status: res.status, headers: { ...CORS, "Content-Type": type, "Cache-Control": good ? "public, max-age=" + Math.min(ttl(rest), 120) : "no-store", "X-DR-Cache": "MISS" } });
}
const sniff = (u) => {
  if (u.length < 4) return "";
  if (u[0] === 0xff && u[1] === 0xd8) return "image/jpeg";
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e) return "image/png";
  if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return "image/gif";
  if (u.length > 12 && u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42) return "image/webp";
  if (u.length > 12 && u[4] === 0x66 && u[5] === 0x74 && u[6] === 0x79 && u[7] === 0x70) return "image/avif";
  return "";
};
async function img(req, url) {
  let t; try { t = new URL(url.searchParams.get("u") || ""); } catch (_) { return new Response("bad url", { status: 400, headers: CORS }); }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) return new Response("bad url", { status: 400, headers: CORS });
  const ua = req.headers.get("user-agent") || UA;
  for (const h of [{ "User-Agent": ua, Referer: t.origin + "/", Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, { "User-Agent": UA, Accept: "image/*,*/*;q=0.8" }]) {
    try {
      const r = await fetch(t.href, { headers: h, redirect: "follow", signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.length < 64 || buf.length > 15e6) continue;
      let type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!type.startsWith("image/")) type = sniff(buf);
      if (!type) continue;
      return new Response(buf, { headers: { ...CORS, "Content-Type": type, "Cache-Control": "public, max-age=86400, s-maxage=604800", "X-Content-Type-Options": "nosniff" } });
    } catch (_) {}
  }
  return new Response("not an image", { status: 404, headers: { ...CORS, "Cache-Control": "public, max-age=60" } });
}
async function health(url) {
  const probe = async (u, h) => { try { const r = await fetch(u, { headers: h, signal: AbortSignal.timeout(8000) }); return { status: r.status, type: r.headers.get("content-type"), snippet: (await r.text()).slice(0, 160).replace(/\s+/g, " ") }; } catch (e) { return { error: String(e && e.message || e) }; } };
  const out = { relay: "aktif", time: new Date().toISOString(), sanka: await probe(ORIGIN + "/oploverz/home", { Accept: "application/json", "User-Agent": UA }) };
  out.donghua = await probe(ORIGIN + "/donghua/ongoing/1", { Accept: "application/json", "User-Agent": UA });
  const u = url.searchParams.get("u"); if (u) out.image = await probe(u, { "User-Agent": UA, Accept: "image/*" });
  return J(out);
}
async function handle(req) {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: CORS });
  if (url.pathname === "/" ) return J({ relay: "DongRun", ok: true, paths: ["/sanka/*", "/api/img?u=", "/api/health"] });
  if (url.pathname.startsWith("/sanka")) return api(req, url);
  if (url.pathname === "/api/img") return img(req, url);
  if (url.pathname === "/api/health") return health(url);
  return new Response("not found", { status: 404, headers: CORS });
}

// ---- Node 18+ (Render / Koyeb / Railway / Fly / VPS): node server.mjs ----
import http from "node:http";
const PORT = +process.env.PORT || 8787;
http.createServer(async (rq, rs) => {
  try {
    const url = `http://${rq.headers.host || "localhost"}${rq.url}`;
    const r = await handle(new Request(url, { method: rq.method, headers: rq.headers }));
    rs.writeHead(r.status, Object.fromEntries(r.headers));
    rs.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { rs.writeHead(500, { "Access-Control-Allow-Origin": "*" }); rs.end("relay error"); }
}).listen(PORT, () => console.log("DongRun relay on :" + PORT));
