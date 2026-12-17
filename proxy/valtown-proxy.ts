// DongRun proxy untuk VAL TOWN (val.town, percuma, daftar masih buka) — kod sama dgn deno-proxy.ts, cuma pintu masuk beza.
// Deploy: val.town → New Val → jenis HTTP → tempel fail ini → Save → salin URL *.val.run ke js/config.js (window.DR_PROXY).
// Uji dulu: <URL>/api/health  (sanka.status mesti 200, bukan 403/503).
//   /sanka/*        → https://www.sankavollerei.web.id/anime/*   (JSON + CORS)
//   /api/img?u=URL  → proxy gambar poster
//   /api/dl?u=URL&n=NAMA → muat turun fail video (.mp4 dll) terus: stream + Content-Disposition: attachment (+Range), tanpa buka tab baru
//   /api/health     → diagnostik
// Deploy: dash.deno.com → New Playground → tempel fail ini → Save & Deploy → salin URL *.deno.dev ke js/config.js
const ORIGIN = "https://www.sankavollerei.web.id/anime";
const UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Disposition" };
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const BLOCKED = /banned|suspicious activity|ip address has been|attention required|just a moment|access denied/i;
const json = (o: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });

// cache memori sederhana (isolate Deno hidup sebentar, tapi cukup meredam lonjakan)
const mem = new Map<string, { t: number; type: string; body: string }>();
const ttl = (p: string) => (/\/(schedule|ongoing|latest|home)(\/|$)/.test(p) ? 300 : 1800);

const good = (type: string, body: string) => {
  if (/text\/html/i.test(type)) return false;
  const t = body.trimStart();
  if (t[0] !== "{" && t[0] !== "[") return false;
  try { const j = JSON.parse(body); if (j && !Array.isArray(j) && (j.status === "error" || j.error) && !j.data) return false; } catch { return false; }
  return true;
};

async function api(url: URL): Promise<Response> {
  const rest = url.pathname.slice("/sanka".length) || "/";
  const target = ORIGIN + rest + url.search;
  const hit = mem.get(target);
  if (hit && Date.now() - hit.t < ttl(rest) * 1000) return new Response(hit.body, { headers: { ...CORS, "Content-Type": hit.type, "X-DR-Cache": "HIT" } });
  try {
    const r = await fetch(target, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
    const body = await r.text();
    const type = r.headers.get("content-type") || "application/json";
    if (BLOCKED.test(body.slice(0, 2000)) || (r.ok && !good(type, body))) return json({ status: "error", message: "sumber menolak/memblokir IP proxy ini" }, 503, { "Retry-After": "600" });
    if (r.ok) { if (mem.size > 300) mem.clear(); mem.set(target, { t: Date.now(), type, body }); }
    return new Response(body, { status: r.status, headers: { ...CORS, "Content-Type": type, "Cache-Control": "public, max-age=60" } });
  } catch (e) { return json({ status: "error", message: "upstream tidak terjangkau: " + (e as Error).message }, 502); }
}

const sniff = (u: Uint8Array) => {
  if (u[0] === 0xff && u[1] === 0xd8) return "image/jpeg";
  if (u[0] === 0x89 && u[1] === 0x50) return "image/png";
  if (u[0] === 0x47 && u[1] === 0x49) return "image/gif";
  if (u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57) return "image/webp";
  if (u[4] === 0x66 && u[5] === 0x74 && u[6] === 0x79 && u[7] === 0x70) return "image/avif";
  return "";
};
async function img(url: URL): Promise<Response> {
  let t: URL;
  try { t = new URL(url.searchParams.get("u") || ""); } catch { return new Response("bad url", { status: 400, headers: CORS }); }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) return new Response("bad url", { status: 400, headers: CORS });
  for (const headers of [{ "User-Agent": UA, Referer: t.origin + "/", Accept: "image/*,*/*;q=0.8" }, { "User-Agent": UA, Accept: "image/*,*/*;q=0.8" }]) {
    try {
      const r = await fetch(t.href, { headers, signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.length < 64 || buf.length > 15e6) continue;
      let type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!type.startsWith("image/")) type = sniff(buf);
      if (!type) continue;
      return new Response(buf, { headers: { ...CORS, "Content-Type": type, "Cache-Control": "public, max-age=86400, s-maxage=604800", "X-Content-Type-Options": "nosniff" } });
    } catch { /* coba header berikutnya */ }
  }
  return new Response("not an image", { status: 404, headers: CORS });
}

// v49 — muat turun langsung. Browser tak boleh fetch() fail host lain (CORS) dan atribut download diabaikan lintas-origin,
// jadi proxy menstream fail dan menambah Content-Disposition: attachment → telefon terus menyimpan ke Download tanpa pindah halaman.
// Hanya membalas fail (bukan HTML/JSON/teks) supaya tak jadi proxy web terbuka.
async function dl(req: Request, url: URL): Promise<Response> {
  let t: URL;
  try { t = new URL(url.searchParams.get("u") || ""); } catch { return new Response("bad url", { status: 400, headers: CORS }); }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) return new Response("bad url", { status: 400, headers: CORS });
  let name = (url.searchParams.get("n") || "video.mp4").replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "video.mp4";
  if (!/\.(mp4|m4v|webm|mkv|mov)$/i.test(name)) name += ".mp4";
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  const range = req.headers.get("range");
  for (const ref of [undefined, t.origin + "/"]) { // sebahagian host (Odcdn dll) mahu Referer, sebahagian menolaknya
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 15000); // hanya menunggu header; badan fail bebas panjang
    try {
      const h: Record<string, string> = { "User-Agent": UA, Accept: "*/*" };
      if (ref) h.Referer = ref;
      if (range) h.Range = range;
      const r = await fetch(t.href, { headers: h, redirect: "follow", signal: ac.signal });
      clearTimeout(timer);
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      if ((r.status !== 200 && r.status !== 206) || /text\/html|json|text\/plain|xml/.test(ct)) { await r.body?.cancel(); continue; }
      const out: Record<string, string> = {
        ...CORS,
        "Content-Type": ct.startsWith("video/") ? ct.split(";")[0] : "application/octet-stream",
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Accept-Ranges": r.headers.get("accept-ranges") || "bytes",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) out[k] = v; }
      return new Response(req.method === "HEAD" ? null : r.body, { status: r.status, headers: out });
    } catch { clearTimeout(timer); /* coba varian berikutnya */ }
  }
  return new Response("fail tidak bisa diambil dari sumber", { status: 502, headers: CORS });
}

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: CORS });
  if (url.pathname.startsWith("/sanka")) return api(url);
  if (url.pathname === "/api/img") return img(url);
  if (url.pathname === "/api/dl") return dl(req, url);
  if (url.pathname === "/api/health") {
    let sanka: unknown;
    try { const r = await fetch(ORIGIN + "/donghua/ongoing/1", { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(8000) }); sanka = { status: r.status, snippet: (await r.text()).slice(0, 160) }; } catch (e) { sanka = { error: String((e as Error).message) }; }
    return json({ proxy: "aktif", sanka });
  }
  return json({ ok: true, service: "dongrun-proxy" });
}

export default handle; // Val Town: fungsi default = pengendali HTTP
