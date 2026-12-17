// v60 — Vercel function: /anime/:slug → index.html dengan tajuk, description, canonical & OpenGraph siri tersebut.
// Google dan pratonton link (WhatsApp/Telegram/Facebook) membaca tag ini tanpa perlu menjalankan JavaScript.
// Hasil di-cache di CDN (1 hari). Kalau sumber lambat/gagal, tajuk diambil daripada slug.
const fs = require("fs");
const path = require("path");
const Sanka = require("../js/sanka.js");
const { fetchUpstream, ORIGIN } = require("./sanka.js");

const SITE = "https://dongrun-tv.vercel.app";
const SOURCES = [["anime~", "/oploverz/anime/"], ["kuindo~", "/animekuindo/detail/"], ["hub~", "/donghub/detail/"], ["", "/donghua/detail/"]];
const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fromSlug = (s) => s.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const timeout = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);

let template = null;
const readTemplate = () => template || (template = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8"));

module.exports = async (req, res) => {
  const slug = String((req.query && req.query.slug) || "");
  if (!/^[A-Za-z0-9~._%-]{1,200}$/.test(slug) || /^\.+$/.test(slug)) { res.status(404).end("not found"); return; }
  const [prefix, base] = SOURCES.find(([p]) => slug.startsWith(p));
  const raw = slug.slice(prefix.length);

  let detail = null, missing = false;
  try {
    const out = await timeout(fetchUpstream(ORIGIN + base + encodeURIComponent(raw)), 7000);
    if (out && out.status === 200) { const d = Sanka.normDetail(JSON.parse(out.body)); if (d.title) detail = d; }
    else if (out && out.status === 404) missing = true;
  } catch (_) {}

  const name = (detail ? detail.title : fromSlug(raw)).replace(/\s*(subtitle indonesia|sub indo)\s*$/i, "");
  const synopsis = detail ? Sanka.cleanSynopsis(detail.synopsis, detail.title).replace(/\s+/g, " ").trim() : "";
  const title = `${name} Sub Indo — Nonton di DongRun`;
  const desc = (synopsis || `Nonton ${name} subtitle Indonesia, daftar episode lengkap di DongRun.`).slice(0, 160);
  const image = detail && /^https?:\/\//i.test(detail.image) ? detail.image : SITE + "/img/banner-default.jpg";
  const url = SITE + "/anime/" + encodeURIComponent(slug);
  const ld = { "@context": "https://schema.org", "@type": "TVSeries", name, description: desc, image, url, inLanguage: "id" };
  if (detail && detail.genres.length) ld.genre = detail.genres;

  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
${missing ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:type" content="video.tv_show">
<meta property="og:site_name" content="DongRun">
<meta property="og:locale" content="id_ID">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
  const body = `<noscript><h1>${esc(name)}</h1><p>${esc(synopsis || desc)}</p><p><a href="/">DongRun</a></p></noscript>`;

  const html = readTemplate()
    .replace(/<!-- SEO:START[\s\S]*?<!-- SEO:END -->/, () => head)
    .replace("<body>", () => "<body>\n" + body);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", detail ? "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800" : "public, max-age=0, s-maxage=120");
  res.status(missing ? 404 : 200).send(html);
};
