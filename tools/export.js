#!/usr/bin/env node
/* Tarik katalog Donghua dari SankaVollerei ke data/donghua.json TANPA menimpa isian manual.
 *   node tools/export.js            (Node 18+)
 *
 * Sumber (https://www.sankavollerei.web.id/anime/donghua), keutamaan rendah -> tinggi (yang kemudian menang kalau slug sama):
 *   /az-list/:huruf/:page   (A–Z + 0-9, semua judul lama & baru, dihalaman sampai habis)
 *   /completed/:page        (dihalaman sampai habis)
 *   /latest/:page           (2 halaman)
 *   /ongoing/:page          (dihalaman sampai habis)
 *   /schedule               (disimpan ke "schedule" sebagai cadangan; klien ambil jadwal terus dari API)
 * Lepas itu setiap judul dipanggil /detail/:slug untuk poster asli, jumlah episod, status & jenis (Movie dll).
 *
 * Peraturan:
 * - Judul baru ditambah (bertanda "src":"sanka"); judul sedia ada tidak dibuang.
 * - Judul lama tanpa "src" (daripada sumber Anichin, slug-nya tidak dikenal API baru) dibuang, kecuali "locked": true.
 * - Medan manual (episodes, synopsis, genres, popular, ...) tidak disentuh. "locked": true = tidak dikemas kini langsung.
 * - episodeCount yang diisi sendiri (tanpa "epAuto") tidak ditimpa; yang diisi skrip ("epAuto": true) dikemas kini.
 * - Anti-spam: semua request melalui satu antrian dengan jeda 1.5–2 saat. Kalau API membalas "IP banned" skrip berhenti
 *   serta-merta (data yang sudah ditarik disimpan), TIDAK mencuba lagi — mencuba lagi hanya memperpanjang ban.
 * - "detailAt" = tarikh /detail terakhir berjaya. Skrip boleh disambung: jalankan lagi, ia teruskan yang belum.
 *
 * Env pilihan:
 *   API_BASE         lalai https://www.sankavollerei.web.id/anime/donghua
 *   REFRESH_ALL=1    tarik semula /detail untuk SEMUA judul (bukan yang baru/ongoing sahaja)
 *   DETAIL_MAX=N     had bilangan /detail setiap larian (0 = tiada had)
 *   CONCURRENCY=1    bilangan /detail serentak (lalai 1; SankaVollerei ada anti-spam, jangan naikkan)
 *   REQ_DELAY_MIN=1500  jeda minimum (ms) ANTARA setiap request ke API (semua endpoint, bukan hanya /detail)
 *   REQ_DELAY_MAX=2000  jeda maksimum (ms); jeda sebenar dipilih rawak antara MIN dan MAX
 *   TIME_BUDGET_MIN  henti tarik /detail selepas N minit (lalai 45), simpan, boleh disambung
 *   MAX_PAGES=200    had halaman setiap senarai
 *   LETTERS=         huruf A–Z yang ditarik (lalai: 0-9 + A–Z). Contoh: LETTERS=A,B untuk uji
 */
const fs = require("fs");
const path = require("path");
const Sanka = require("../js/sanka.js");

const BASE = (process.env.API_BASE || "https://www.sankavollerei.web.id/anime/donghua").replace(/\/+$/, "");
const FILE = path.join(__dirname, "..", "data", "donghua.json");
const SRC = "sanka";
const AUTO = ["title", "type", "status", "latestEpisode"]; // image diurus berasingan (poster asli dari /detail)
const REFRESH = /^(1|true|yes)$/i.test(process.env.REFRESH_ALL || "");
const DETAIL_MAX = parseInt(process.env.DETAIL_MAX || "0", 10) || 0;
const CONC = Math.max(1, parseInt(process.env.CONCURRENCY || "1", 10) || 1);
const DELAY_MIN = Math.max(0, parseInt(process.env.REQ_DELAY_MIN || "1500", 10) || 1500);
const DELAY_MAX = Math.max(DELAY_MIN, parseInt(process.env.REQ_DELAY_MAX || "2000", 10) || 2000);
const BUDGET_MS = (parseFloat(process.env.TIME_BUDGET_MIN || "45") || 45) * 60000;
const MAX_PAGES = parseInt(process.env.MAX_PAGES || "200", 10) || 200;
const LETTERS = (process.env.LETTERS ? process.env.LETTERS.split(",").map((x) => x.trim()).filter(Boolean) : ["0-9", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]);
const HEADERS = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};
const JUNK = /shortlink|cara[\s-]+melewati/i;
const isJunk = (o) => JUNK.test((o && o.title) || "") || JUNK.test((o && o.slug) || "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

// ---------- throttle global + pengesan ban ----------
// Semua request (senarai, jadwal, /detail) lalu satu antrian: selang rawak DELAY_MIN..DELAY_MAX ms antara permulaan dua request,
// walaupun CONCURRENCY > 1. Ini yang menjaga IP supaya tidak dikenakan "suspicious activity" oleh SankaVollerei.
let gate = Promise.resolve(), nextAt = 0;
const throttle = () => {
  const turn = gate.then(async () => {
    const wait = nextAt - Date.now();
    if (wait > 0) await sleep(wait);
    nextAt = Date.now() + DELAY_MIN + Math.random() * (DELAY_MAX - DELAY_MIN);
  });
  gate = turn.catch(() => {});
  return turn;
};
let banned = "";
const BAN_RE = /banned|suspicious activity|ip address has been/i;

let lastHttp = "";
async function getJson(p, quiet = false) {
  let err = "";
  for (let n = 0; n < 3; n++) {
    if (banned) return null;
    await throttle();
    try {
      const r = await fetch(BASE + p, { headers: HEADERS, signal: AbortSignal.timeout(25000) });
      const body = await r.text();
      if (BAN_RE.test(body.slice(0, 2000))) { // ban boleh datang sebagai 403 ATAU 200 — jangan ulang, hentikan semua
        banned = body.slice(0, 160).replace(/\s+/g, " ");
        err = "IP DIBAN: " + banned;
        console.error("\n!! SankaVollerei: " + banned + "\n!! Skrip dihentikan supaya tidak memperburuk ban.");
        break;
      }
      if (r.ok) { try { return JSON.parse(body); } catch (_) { err = "bukan JSON"; break; } }
      err = "HTTP " + r.status;
      if (r.status === 429) { await sleep(8000 * (n + 1)); continue; } // kena rate-limit: tunggu lama, bukan 1 saat
      if (r.status < 500) break; // 403/404 dll. tak guna diulang
    } catch (e) { err = (e && e.message) || String(e); }
    await sleep(3000 * (n + 1));
  }
  lastHttp = err;
  if (!quiet) console.warn("gagal:", p, "-", err);
  return null;
}

function normItem(i) {
  const f = Sanka.normItem(i);
  if (!f.type && /\b(movie|film)\b/i.test(f.title)) f.type = "Movie";
  return f;
}

// tarik satu senarai berhalaman: /x, /x/2, /x/3 ... Berhenti bila halaman kosong / tiada slug baru / pagination.hasNext === false.
async function collect(label, base, { maxPages = MAX_PAGES, status = "", quiet = false } = {}) {
  const out = new Map();
  let ok = false;
  for (let page = 1; page <= maxPages; page++) {
    if (banned) break;
    const j = await getJson(base + (page > 1 ? "/" + page : ""), quiet);
    if (!j) break;
    ok = true;
    let fresh = 0;
    for (const raw of Sanka.findRows(j)) {
      const f = normItem(raw);
      if (!f.slug || !f.title || isJunk(f)) continue;
      if (!f.status && status) f.status = status;
      if (!out.has(f.slug)) { out.set(f.slug, f); fresh++; }
    }
    if (!fresh || Sanka.pageInfo(j).hasNext === false) break;
  }
  console.log(`${label.padEnd(16)} ${ok ? out.size + " judul" : "GAGAL / tiada respons"}`);
  return { label, ok, list: [...out.values()] };
}

// gabung banyak sumber: yang kemudian menang untuk medan yang tidak kosong
function combine(sources) {
  const by = new Map();
  for (const s of sources) for (const f of s.list) {
    const cur = by.get(f.slug);
    if (!cur) { by.set(f.slug, { ...f }); continue; }
    for (const k of Object.keys(f)) if (f[k] !== "" && f[k] != null && !(Array.isArray(f[k]) && !f[k].length)) cur[k] = f[k];
  }
  return [...by.values()];
}

function merge(db, fresh) {
  const by = new Map(db.items.map((i) => [i.slug, i]));
  let added = 0, updated = 0;
  for (const f of fresh) {
    if (!f || !f.slug || !f.title || isJunk(f)) continue;
    const cur = by.get(f.slug);
    if (!cur) {
      const n = { slug: f.slug, src: SRC };
      ["title", "image", "type", "status", "latestEpisode"].forEach((k) => f[k] != null && f[k] !== "" && (n[k] = f[k]));
      db.items.push(n); by.set(f.slug, n); added++; continue;
    }
    if (cur.locked) continue;
    let ch = false;
    if (cur.src !== SRC) { cur.src = SRC; ch = true; }
    AUTO.forEach((k) => { if (f[k] != null && f[k] !== "" && cur[k] !== f[k]) { cur[k] = f[k]; ch = true; } });
    if (!cur.image && f.image) { cur.image = f.image; ch = true; } // gambar senarai hanya mengisi yang kosong; poster asli datang dari /detail
    if (ch) updated++;
  }
  return { added, updated };
}
module.exports = { merge };

// ---------- /detail: poster asli + jumlah episod ----------
const maxEp = (eps) => {
  const n = (eps || []).map((e) => parseFloat((String(e.episode).match(/\d+(\.\d+)?/) || [])[0])).filter(Number.isFinite);
  const m = n.length ? Math.floor(Math.max(...n)) : 0;
  return m > 0 && m <= 3000 ? m : 0;
};
function applyDetail(it, d) {
  let changed = false;
  if (d.image && it.image !== d.image) { it.image = d.image; changed = true; }
  let n = maxEp(d.episodes);
  if (!n) { const t = parseInt(d.totalEpisodes, 10); if (t > 0 && t <= 3000) n = t; }
  const hasManualList = Array.isArray(it.episodes) && it.episodes.length;
  if (n && !hasManualList && (!it.episodeCount || it.epAuto) && it.episodeCount !== n) { it.episodeCount = n; it.epAuto = true; changed = true; }
  if (n && !it.latestEpisode) { it.latestEpisode = String(n); changed = true; }
  if (d.status && it.status !== d.status) { it.status = d.status; changed = true; } // status /detail lebih tepat daripada senarai A–Z
  if (!it.type && d.type) { it.type = d.type; changed = true; }
  if (!it.type && /\b(movie|film)\b/i.test(it.title || "")) { it.type = "Movie"; changed = true; }
  if (!(it.genres && it.genres.length) && d.genres && d.genres.length) { it.genres = d.genres.slice(0, 5); changed = true; }
  if (!it.synopsis && d.synopsis) { it.synopsis = d.synopsis.slice(0, 600); changed = true; }
  // v38: judul yang mengklaim "Episode N" tapi array episodenya kosong (mis. induk "Apotheosis" 130 ep) → noEp:true; klien menyembunyikannya.
  // Upcoming memang tanpa episode → tidak ditandai. Tanda dicabut otomatis kalau episode sudah muncul.
  const claimed = parseFloat(it.latestEpisode) || parseInt(d.totalEpisodes, 10) || 0;
  const empty = !hasManualList && !(d.episodes && d.episodes.length) && claimed > 0 && !/upcoming/i.test(it.status || d.status || "");
  if (empty && !it.noEp) { it.noEp = true; changed = true; }
  else if (!empty && it.noEp) { delete it.noEp; changed = true; }
  it.detailAt = today();
  return changed;
}
const needsDetail = (it) => !it.locked && (REFRESH || !it.detailAt || /ongoing/i.test(it.status || ""));

async function fillDetails(db, save) {
  const queue = db.items.filter(needsDetail)
    .sort((a, b) => (!a.detailAt - !b.detailAt) || (/ongoing/i.test(b.status || "") - /ongoing/i.test(a.status || "")));
  const todo = DETAIL_MAX ? queue.slice(0, DETAIL_MAX) : queue;
  const res = { total: todo.length, done: 0, changed: 0, failed: 0, left: 0 };
  if (!todo.length) return res;
  console.log(`\n/detail: ${todo.length} judul (serentak ${CONC}, jeda ${DELAY_MIN}-${DELAY_MAX}ms, anggaran ~${Math.ceil(todo.length * (DELAY_MIN + DELAY_MAX) / 2 / 60000)} min, bajet ${Math.round(BUDGET_MS / 60000)} min)`);
  const t0 = Date.now();
  let idx = 0, streak = 0, stop = "";
  const worker = async () => {
    while (!stop) {
      if (banned) { stop = "IP kena ban SankaVollerei"; break; }
      if (Date.now() - t0 > BUDGET_MS) { stop = "bajet masa habis"; break; }
      const it = todo[idx++];
      if (!it) break;
      const j = await getJson("/detail/" + encodeURIComponent(it.slug));
      const d = j && Sanka.normDetail(j);
      if (!d || !d.title) {
        if (banned) { stop = "IP kena ban SankaVollerei"; break; }
        res.failed++; streak++;
        if (streak >= 8) stop = "terlalu banyak gagal berturut-turut (API sekat / down?)";
      } else {
        streak = 0;
        if (applyDetail(it, d)) res.changed++;
        res.done++;
        if (res.done % 25 === 0) { console.log(`  ... ${res.done}/${todo.length}`); save(); }
      }
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  res.left = Math.max(0, todo.length - idx);
  if (stop) { console.warn("\n/detail dihentikan awal:", stop); res.stop = stop; }
  return res;
}

if (require.main === module) (async () => {
  const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { items: [] };
  db.items = db.items || [];
  const save = () => { db.updated = today(); db.source = "sankavollerei"; fs.writeFileSync(FILE, JSON.stringify(db, null, 2) + "\n"); };

  console.log("API:", BASE, "\n");
  // bersihkan sisa lama: artikel "shortlink" + judul sumber lama tanpa src (slug tidak dikenal API baru)
  const before = db.items.length;
  db.items = db.items.filter((i) => i.locked || (!isJunk(i) && i.src === SRC));
  if (db.items.length !== before) console.log(`dibuang: ${before - db.items.length} judul lama (shortlink / bukan dari SankaVollerei)`);

  const sources = [];
  for (const l of LETTERS) sources.push(await collect("/az-list/" + l, "/az-list/" + encodeURIComponent(l), { quiet: true }));
  sources.push(await collect("/completed", "/completed", { status: "Completed" }));
  sources.push(await collect("/latest", "/latest", { maxPages: 2 }));
  sources.push(await collect("/ongoing", "/ongoing", { status: "Ongoing" }));

  const fresh = combine(sources);
  if (!fresh.length && banned) { console.error("\nRALAT: IP kena ban — tukar IP / tunggu, lalu jalankan lagi. data/donghua.json tidak disentuh."); process.exit(1); }
  if (!fresh.length) {
    console.error(`\nRALAT: tiada satu pun senarai berjaya ditarik (${lastHttp || "tiada respons"}).`);
    if (/403|429/.test(lastHttp)) console.error("API nampaknya menyekat IP GitHub Actions. Cuba jalankan skrip ini dari komputer / Termux sendiri.");
    process.exit(1);
  }
  const r = merge(db, fresh);

  // jadwal → salinan cadangan (klien ambil terus dari /schedule)
  const sj = banned ? null : await getJson("/schedule");
  if (sj) {
    const sch = Sanka.normSchedule(sj);
    if (Sanka.EN.some((k) => sch[k].length)) {
      db.schedule = {};
      Sanka.EN.forEach((k) => (db.schedule[k] = sch[k].filter((x) => x.slug).map((x) => ({ slug: x.slug, ...(x.time ? { time: x.time } : {}), ...(x.episode ? { episode: x.episode } : {}) }))));
      // slug jadwal yang belum ada dalam katalog ikut ditambah
      merge(db, Sanka.EN.flatMap((k) => sch[k]).map((x) => ({ slug: x.slug, title: x.title, image: x.image, type: x.type, status: x.status || "Ongoing", latestEpisode: x.latestEpisode })));
    }
  }
  save();
  const d = banned ? { total: 0, done: 0, changed: 0, failed: 0, left: 0, stop: "IP kena ban SankaVollerei" } : await fillDetails(db, save);
  save();

  const by = (re) => db.items.filter((i) => re.test(i.status || "")).length;
  const noImg = db.items.filter((i) => !i.image).length;
  const noEp = db.items.filter((i) => !i.episodeCount && !(i.episodes && i.episodes.length)).length;
  const lines = [
    `selesai: +${r.added} baru, ${r.updated} dikemas kini, total ${db.items.length}`,
    `movie: ${db.items.filter((i) => /movie|film/i.test(i.type || "")).length}`,
    `status: ${by(/ongoing/i)} ongoing · ${by(/complet|tamat|finish/i)} completed · ${by(/upcoming/i)} upcoming`,
    `/detail: ${d.done}/${d.total} berjaya (${d.changed} berubah, ${d.failed} gagal)` + (d.stop ? ` — henti: ${d.stop}` : ""),
    `disembunyikan (noEp, episode kosong): ${db.items.filter((i) => i.noEp).length}`,
    `masih tanpa poster: ${noImg} · masih tanpa jumlah episod: ${noEp}`,
    `jadwal: ${db.schedule && Sanka.EN.some((k) => (db.schedule[k] || []).length) ? Sanka.EN.map((k) => k.slice(0, 3) + " " + (db.schedule[k] || []).length).join(" · ") : "tidak ditarik"}`,
    ...sources.map((s) => `${s.label}: ${s.ok ? s.list.length : "GAGAL"}`),
  ];
  console.log("\n" + lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Update Donghua\n" + lines.map((l) => "- " + l).join("\n") + "\n"); } catch (_) {}
  }
  if (d.stop || d.left) console.log("\nAda judul belum siap — tekan Run sekali lagi untuk sambung.");
})();
