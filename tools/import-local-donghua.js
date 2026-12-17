#!/usr/bin/env node
/* Tukar backup lokal (hasil scrape Anichin, cth. donghua-streams.json) ke data/donghua.json.
 *   node tools/import-local-donghua.js /path/ke/donghua-streams.json
 *
 * Kenapa skrip ini wujud: sumber lama donghua (SankaVollerei /anime/donghua, asalnya Anichin)
 * selalu kena block IP ("403 permanently banned") — lihat nota v45 di js/api.js. Backup ini
 * tarik terus dari anichin.co, lengkap dengan senarai episod + pautan server sedia ada, jadi
 * data/donghua.json jadi SUMBER TUNGGAL utk kategori "donghua": list / detail / episode semua
 * dibaca dari fail ini, js/api.js tidak lagi call API SankaVollerei utk donghua.
 *
 * Setiap judul ditanda "locked": true supaya tools/export.js (kalau dijalankan lagi utk sumber lain)
 * tidak sentuh / buang entri ini.
 * Episod diberi slug sendiri "<slug-judul>-episode-<no>" (tak bergantung kepada laman asal).
 * Status "Ongoing" / "Completed" diteka daripada tarikh episod terbaru (≤ 21 hari = Ongoing).
 * Senarai server (nama dibuang, hanya pautan) dikekalkan IKUT URUTAN ASAL dalam fail sumber.
 *
 * Judul yang gagal ditarik (senarai "errors" dalam fail sumber, cth. 404 di sumber asal)
 * dilangkau — tidak masuk data/donghua.json, supaya tidak ada kad patah tanpa episod.
 */
const fs = require("fs");
const path = require("path");

const SRC_FILE = process.argv[2] || path.join(__dirname, "..", "..", "donghua-backup", "donghua-streams.json");
const OUT_FILE = path.join(__dirname, "..", "data", "donghua.json");
const ONGOING_DAYS = 21; // episod terbaru dalam tempoh ini → anggap masih tayang

function slugify(s) {
  return String(s || "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function parseDate(s) {
  const d = new Date(String(s || ""));
  return isNaN(d) ? null : d;
}
function maxDate(episodes) {
  let m = null;
  for (const e of episodes || []) {
    const d = parseDate(e.date);
    if (d && (!m || d > m)) m = d;
  }
  return m;
}
function guessType(title) {
  return /\b(movie|film)\b/i.test(title || "") ? "Movie" : "";
}
function guessStatus(episodes) {
  const d = maxDate(episodes);
  if (!d) return "";
  const days = (Date.now() - d.getTime()) / 86400000;
  return days <= ONGOING_DAYS ? "Ongoing" : "Completed";
}

function convertItem(raw) {
  const slug = raw.slug || slugify(raw.title);
  if (!slug || !raw.title) return null;
  const episodesSrc = Array.isArray(raw.episodes) ? raw.episodes : [];
  // fail sumber: episod terbaru dulu (descending) — data/donghua.json & UI mengharap urutan menaik (1, 2, 3 ...)
  const asc = episodesSrc.slice().sort((a, b) => (parseFloat(a.episode) || 0) - (parseFloat(b.episode) || 0));
  const episodes = asc.map((e) => ({
    episode: e.episode,
    slug: `${slug}-episode-${e.episode}`,
    title: e.title || "",
    date: e.date || "",
    // urutan server DIKEKALKAN sepertimana fail sumber; nama server dibuang (js/api.js hanya pakai pautan)
    servers: (e.servers || []).map((s) => s && s.link).filter(Boolean),
  })).filter((e) => e.servers.length); // episod tanpa satu pun server tak berguna

  if (!episodes.length) return null;
  const totalEpisodes = raw.totalEpisodes || episodes.length;

  return {
    slug,
    title: raw.title,
    image: raw.cover || "",
    cover: raw.cover || "",
    type: guessType(raw.title),
    status: guessStatus(episodesSrc),
    locked: true, // tools/export.js (sumber lain) tak boleh sentuh/buang entri ini
    src: "local-backup",
    episodeCount: totalEpisodes,
    latestEpisode: String(totalEpisodes),
    genres: [],
    synopsis: "",
    episodes,
  };
}

function main() {
  const raw = JSON.parse(fs.readFileSync(SRC_FILE, "utf8"));
  const list = Array.isArray(raw) ? raw : raw.data || [];
  const items = [];
  let skipped = 0;
  for (const it of list) {
    const c = convertItem(it);
    if (c) items.push(c);
    else skipped++;
  }
  const out = {
    updated: new Date().toISOString().slice(0, 10),
    source: "local-backup (anichin.co, tools/import-local-donghua.js)",
    episodeSlugTemplate: "",
    items,
    schedule: null,
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + "\n");
  console.log(`selesai: ${items.length} judul ditulis ke ${path.relative(process.cwd(), OUT_FILE)} (${skipped} dilangkau — tiada episod/server sah)`);
}

main();
