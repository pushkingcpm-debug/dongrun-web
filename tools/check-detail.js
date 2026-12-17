#!/usr/bin/env node
/* Periksa array episode sebuah /detail/:slug TANPA menembak banyak request.
 *   node tools/check-detail.js <slug>            → 1 request ke API (delay tidak perlu, hanya satu)
 *   node tools/check-detail.js ./detail.json     → baca fail JSON simpanan (0 request) — tampal hasil curl/browser ke fail
 * Mencetak: struktur kunci, berapa episod yang terbaca Sanka.normDetail, 5 episod pertama/terakhir, dan slug kembar.
 */
const fs = require("fs");
const Sanka = require("../js/sanka.js");
const arg = process.argv[2];
if (!arg) { console.error("pakai: node tools/check-detail.js <slug | fail.json>"); process.exit(1); }
const BASE = (process.env.API_BASE || "https://www.sankavollerei.web.id/anime/donghua").replace(/\/+$/, "");
const shape = (o, dep = 0) => (o && typeof o === "object" && dep < 3
  ? Object.fromEntries(Object.keys(o).slice(0, 30).map((k) => [k, Array.isArray(o[k]) ? `array(${o[k].length})` : typeof o[k] === "object" ? shape(o[k], dep + 1) : typeof o[k]]))
  : typeof o);
(async () => {
  let raw;
  if (fs.existsSync(arg)) raw = JSON.parse(fs.readFileSync(arg, "utf8"));
  else {
    const r = await fetch(BASE + "/detail/" + encodeURIComponent(arg), { headers: { Accept: "application/json" } });
    const t = await r.text();
    if (/banned|suspicious activity/i.test(t.slice(0, 2000))) { console.error("IP kena ban:", t.slice(0, 160)); process.exit(2); }
    if (!r.ok) { console.error("HTTP", r.status); process.exit(2); }
    raw = JSON.parse(t);
  }
  const d = Sanka.normDetail(raw);
  console.log("struktur:", JSON.stringify(shape(raw), null, 1));
  console.log(`\njudul: ${d.title || "(KOSONG)"} · episod terbaca: ${d.episodes.length} · totalEpisodes: ${d.totalEpisodes}`);
  const show = (e) => `  #${e.episode}  ${e.slug}`;
  d.episodes.slice(0, 5).forEach((e) => console.log(show(e)));
  if (d.episodes.length > 10) console.log("  ...");
  d.episodes.slice(-5).forEach((e) => d.episodes.length > 5 && console.log(show(e)));
  if (!d.episodes.length) console.log("\n>> Tiada episod terbaca. Tempel blok \"struktur\" di atas ke saya supaya alias medan ditambah di js/sanka.js.");
})().catch((e) => { console.error(e.message); process.exit(1); });
