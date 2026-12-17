// v54 — Vercel function: /api/stream?u=<url> — proksi PEMUTARAN (inline, bukan muat turun) untuk fail video yang menolak
// pemain di pelayar (hotlink / Referer / "Video blocked"). Pemain DongRun hanya memakainya SEBAGAI CADANGAN setelah
// laluan langsung gagal. Menyokong Range/206 (.mp4) dan menulis semula .m3u8 supaya segmen turut lalu proksi.
const { Readable } = require("stream");
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isM3u8 = (u, ct) => /\.m3u8(\?|#|$)/i.test(u) || /mpegurl/i.test(ct || "");
function rewriteM3u8(text, base, self, refQ = "") {
  const wrap = (u) => { try { return self + "?u=" + encodeURIComponent(new URL(u, base).href) + refQ; } catch (_) { return u; } };
  return text.split(/\r?\n/).map((ln) => {
    if (!ln.trim()) return ln;
    if (ln.startsWith("#")) return ln.replace(/URI="([^"]+)"/g, (_, u) => `URI="${wrap(u)}"`);
    return wrap(ln.trim());
  }).join("\n");
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "*"); res.status(204).end(); return; }
  const q = req.query || {};
  if (q.probe) { res.setHeader("X-DR-STREAM", "1"); res.setHeader("Cache-Control", "no-store"); res.status(204).end(); return; }
  let t;
  try { t = new URL(String(q.u || "")); } catch { res.status(400).end("bad url"); return; }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) { res.status(400).end("bad url"); return; }
  const range = req.headers.range;
  const self = "/api/stream";
  // sebahagian host mahu Referer-nya sendiri, sebahagian menolak; sebahagian mahu Origin
  // v71: ?ref=<origin> (pilihan) → dicuba sebagai Referer/Origin tambahan; tiada lagi nilai lalai senplay
  let ref = ""; try { ref = q.ref ? new URL(String(q.ref)).origin : ""; } catch (_) {}
  const variants = [{ Referer: t.origin + "/", Origin: t.origin }, {}, { Referer: t.origin + "/" }];
  if (ref) variants.unshift({ Referer: ref + "/", Origin: ref }); // v71: ref dari /api/resolve (hos embed) dicuba dahulu
  // v65: /api/stream?u=<url>&dbg=1 → laporan JSON (status & jenis tiap varian Referer) tanpa mengalirkan video, untuk cari punca "Mencuba laluan alternatif…"
  if (q.dbg) {
    const rows = [];
    for (let i = 0; i < variants.length; i++) {
      try {
        const r = await fetch(t.href, { headers: { "User-Agent": UA, Accept: "*/*", Range: "bytes=0-1023", ...variants[i] }, redirect: "follow", signal: AbortSignal.timeout(10000) });
        const head = (await r.text()).slice(0, 120);
        rows.push({ variant: Object.keys(variants[i]).join("+") || "tanpa-header", referer: variants[i].Referer || null, status: r.status, type: r.headers.get("content-type"), len: r.headers.get("content-length"), range: r.headers.get("accept-ranges"), head: /^#EXTM3U/.test(head) ? "#EXTM3U…" : head.replace(/[^\x20-\x7e]/g, "·") });
      } catch (e) { rows.push({ variant: Object.keys(variants[i]).join("+") || "tanpa-header", error: String(e.message) }); }
    }
    res.setHeader("Cache-Control", "no-store"); res.status(200).json({ host: t.host, rows });
    return;
  }
  for (let i = 0; i < variants.length; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 12000);
    try {
      const h = { "User-Agent": UA, Accept: "*/*", "Accept-Language": "id-ID,id;q=0.9,en;q=0.8", ...variants[i] };
      if (range) h.Range = range;
      const r = await fetch(t.href, { headers: h, redirect: "follow", signal: ac.signal });
      clearTimeout(timer);
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      const m3 = isM3u8(t.pathname, ct);
      if (!(r.status === 200 || r.status === 206) || (!m3 && /text\/html|json|xml/.test(ct))) { try { await r.body.cancel(); } catch (_) {} if (r.status === 429) await sleep(300); continue; }
      if (m3) {
        const txt = await r.text();
        if (!/^#EXTM3U/.test(txt.trimStart())) continue;
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Cache-Control", "no-store");
        res.status(200).send(rewriteM3u8(txt, r.url || t.href, self, ref ? "&ref=" + encodeURIComponent(ref) : ""));
        return;
      }
      res.statusCode = r.status;
      res.setHeader("Content-Type", ct.split(";")[0] || "video/mp4");
      res.setHeader("Accept-Ranges", r.headers.get("accept-ranges") || "bytes");
      res.setHeader("Cache-Control", /\.(ts|m4s|aac)(\?|$)/i.test(t.pathname) ? "public, max-age=3600" : "no-store");
      for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) res.setHeader(k, v); }
      if (req.method === "HEAD") { try { await r.body.cancel(); } catch (_) {} res.end(); return; }
      const src = Readable.fromWeb(r.body);
      res.on("close", () => src.destroy());
      src.on("error", () => res.destroy());
      src.pipe(res);
      return;
    } catch (_) { clearTimeout(timer); }
  }
  res.status(502).end("sumber video tidak bisa diambil");
};
