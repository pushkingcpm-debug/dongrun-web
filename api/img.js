// Vercel function — image proxy (/api/img?u=<url>). Fetches poster images
// server-side so hotlink protection / referrer / mixed-content don't blank them.
module.exports = async (req, res) => {
  try {
    const u = String((req.query && req.query.u) || "");
    const url = new URL(u);
    if (!/^https?:$/.test(url.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(url.hostname)) {
      res.status(400).end("bad url"); return;
    }
    const r = await fetch(url.href, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
        Referer: url.origin + "/",
        Accept: "image/avif,image/webp,image/*,*/*;q=0.8",
      },
    });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) { res.status(404).end("not an image"); return; }
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400");
    res.status(200).send(buf);
  } catch (e) {
    res.status(502).end("proxy error");
  }
};
