// Vercel function — /api/dl?u=<url>&n=<nama>: muat turun fail video (.mp4 dll) terus ke Download peranti.
//   • stream + Content-Disposition: attachment (+ Range/206) — selaras dengan proxy/deno-proxy.ts
//   • Vercel ada had masa fungsi (lihat vercel.json → maxDuration). Fail BESAR (> MAX_PROXY_MB) tak dialir lewat fungsi
//     tetapi dialihkan (302) terus ke pautan asal → telefon muat turun terus dari host asal tanpa had masa Vercel.
//   • /api/dl?probe=1 → 204 (dipakai app untuk tahu fungsi ini wujud).
const { Readable } = require("stream");
const UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const MAX_PROXY_MB = Number(process.env.DL_MAX_PROXY_MB || 90); // ≈ muat dlm 60s pada ±12 Mbps; naikkan jika akaun Vercel kamu izinkan masa lebih lama

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Content-Disposition");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"); res.setHeader("Access-Control-Allow-Headers", "*"); res.status(204).end(); return; }
  const q = req.query || {};
  if (q.probe) { res.setHeader("X-DR-DL", "1"); res.setHeader("Cache-Control", "no-store"); res.status(204).end(); return; }
  let t;
  try { t = new URL(String(q.u || "")); } catch { res.status(400).end("bad url"); return; }
  if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) { res.status(400).end("bad url"); return; }
  let name = String(q.n || "video.mp4").replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "video.mp4";
  if (!/\.(mp4|m4v|webm|mkv|mov)$/i.test(name)) name += ".mp4";
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  const range = req.headers.range;

  for (const ref of [undefined, t.origin + "/"]) { // sebahagian host mahu Referer, sebahagian menolaknya
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 12000); // hanya menunggu header
    try {
      const h = { "User-Agent": UA, Accept: "*/*" };
      if (ref) h.Referer = ref;
      if (range) h.Range = range;
      const r = await fetch(t.href, { headers: h, redirect: "follow", signal: ac.signal });
      clearTimeout(timer);
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      if ((r.status !== 200 && r.status !== 206) || /text\/html|json|text\/plain|xml/.test(ct)) { try { await r.body.cancel(); } catch (_) {} continue; }
      const total = Number((r.headers.get("content-range") || "").split("/")[1] || r.headers.get("content-length") || 0);
      if (total > MAX_PROXY_MB * 1048576 && req.method !== "HEAD") { // terlalu besar untuk had masa fungsi → terus ke sumber asal
        try { await r.body.cancel(); } catch (_) {}
        res.setHeader("Cache-Control", "no-store"); res.setHeader("X-DR-DL", "redirect");
        res.redirect(302, t.href); return;
      }
      res.statusCode = r.status;
      res.setHeader("Content-Type", ct.startsWith("video/") ? ct.split(";")[0] : "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader("Accept-Ranges", r.headers.get("accept-ranges") || "bytes");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) res.setHeader(k, v); }
      if (req.method === "HEAD") { try { await r.body.cancel(); } catch (_) {} res.end(); return; }
      const src = Readable.fromWeb(r.body);
      res.on("close", () => src.destroy());
      src.on("error", () => res.destroy());
      src.pipe(res);
      return;
    } catch (_) { clearTimeout(timer); /* coba varian berikutnya */ }
  }
  res.status(502).end("fail tidak bisa diambil dari sumber");
};
