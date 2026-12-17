// Vercel function — /api/frameok?u=<url>&o=<origin>: boleh tidaknya sebuah embed dimuat dalam iframe (lihat _worker.js)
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
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const q = req.query || {}, origin = String(q.o || "");
    const t = new URL(String(q.u || ""));
    if (!/^https?:$/.test(t.protocol) || PRIVATE.test(t.hostname)) { res.status(400).json({ embeddable: true, why: "bad url" }); return; }
    const r = await fetch(t.href, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36", Accept: "text/html,*/*;q=0.8", Referer: origin || t.origin + "/" }, signal: AbortSignal.timeout(6000) });
    try { r.body && r.body.cancel(); } catch (_) {}
    res.setHeader("Cache-Control", "public, s-maxage=1800");
    res.status(200).json(frameVerdict(r.headers, r.status, origin));
  } catch (_) { res.setHeader("Cache-Control", "no-store"); res.status(200).json({ embeddable: true, why: "unreachable-from-edge" }); }
};
