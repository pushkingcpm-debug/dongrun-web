// v60 — Vercel function: /sitemap.xml → halaman utama + setiap siri (/anime/:slug) daripada senarai sumber
// dan data/donghua.json. Di-cache di CDN 12 jam; kalau sumber gagal, sitemap tetap sah (cache pendek).
const fs = require("fs");
const path = require("path");
const Sanka = require("../js/sanka.js");
const { fetchUpstream, ORIGIN } = require("./sanka.js");

const SITE = "https://dongrun-tv.vercel.app";
// [laluan sumber, awalan slug app] — satu demi satu (mesra had anti-spam sumber)
const LISTS = [
  ["/donghua/ongoing/1", ""], ["/donghua/latest/1", ""], ["/donghua/completed/1", ""],
  ["/oploverz/ongoing", "anime~"], ["/oploverz/completed", "anime~"],
  ["/donghua/ongoing/2", ""], ["/donghua/completed/2", ""], ["/donghua/completed/3", ""],
];

function localSlugs() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "donghua.json"), "utf8"));
    return (d.items || []).filter((i) => i && i.slug && !i.noEp && (i.src === "sanka" || i.locked)).map((i) => i.slug);
  } catch (_) { return []; }
}

module.exports = async (req, res) => {
  const slugs = new Set(localSlugs());
  let live = 0;
  const deadline = Date.now() + 22000;
  for (const [p, prefix] of LISTS) {
    if (Date.now() > deadline - 6000) break;
    try {
      const out = await Promise.race([fetchUpstream(ORIGIN + p), new Promise((ok) => setTimeout(() => ok(null), 6000))]);
      if (!out || out.status !== 200) continue;
      Sanka.normList(JSON.parse(out.body)).forEach((x) => { slugs.add(prefix + x.slug); live++; });
    } catch (_) {}
  }
  const urls = [SITE + "/", ...[...slugs].slice(0, 45000).map((s) => SITE + "/anime/" + encodeURIComponent(s))];
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${u.replace(/&/g, "&amp;")}</loc></url>`).join("\n") + "\n</urlset>\n";
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", live ? "public, max-age=0, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=0, s-maxage=300");
  res.status(200).send(xml);
};
