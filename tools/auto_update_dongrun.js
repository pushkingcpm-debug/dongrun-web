const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const API_URL = "http://localhost:5000";
const API_KEY = "donghua123";
const DB_FILE = path.join(__dirname, "../data/donghua.json");
const domain = ["https", "://", "anichin", ".", "moe"].join("");
const proxyHost = ["https", "://", "wsrv", ".", "nl"].join("");

const server = spawn("node", ["server.js"], {
  cwd: path.join(__dirname, "../scraper"),
  env: { ...process.env, API_KEYS: API_KEY },
  stdio: "ignore"
});

function makeCleanImg(u) {
  if (!u || typeof u !== "string") return "/img/banner-default.jpg";
  let clean = u.trim();
  if (clean.startsWith("//")) clean = "https:" + clean;
  if (clean.startsWith("/")) clean = domain + clean;
  if (clean.includes("anichin")) {
    const p = new URL(proxyHost);
    p.searchParams.set("url", clean);
    p.searchParams.set("output", "webp");
    return p.toString();
  }
  return clean;
}

async function fetchJson(ep) {
  try {
    const r = await fetch(API_URL + ep, { headers: { "x-api-key": API_KEY } });
    return await r.json();
  } catch (e) { return {}; }
}

function extractItems(obj) {
  let out = [];
  if (!obj || typeof obj !== "object") return out;
  if (Array.isArray(obj)) return obj;
  for (const v of Object.values(obj)) {
    if (Array.isArray(v)) out = out.concat(v);
    else if (typeof v === "object") out = out.concat(extractItems(v));
  }
  return out;
}

async function run() {
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  const h1 = await fetchJson("/donghua/home/1");
  const h2 = await fetchJson("/donghua/home/2");
  const recent = [...extractItems(h1.data), ...extractItems(h2.data)];
  const slugs = [...new Set(recent.map(x => {
    let s = x.slug || (x.url ? x.url.replace(/\/$/, "").split("/").pop() : "");
    return s ? s.replace(/-episode-\d+.*$/i, "") : "";
  }).filter(Boolean))];

  for (const slug of slugs) {
    const det = await fetchJson("/donghua/detail/" + slug);
    const info = det.data || det;
    if (!info || !info.title) continue;
    const imgUrl = makeCleanImg(info.poster || info.image);
    const epList = extractItems(info).filter(x => x && x.slug && (x.slug.includes("episode") || x.slug.includes("ep-")));
    let item = db.items.find(i => i.slug === slug);
    if (!item) {
      item = {
        slug,
        title: info.title,
        image: imgUrl,
        poster: imgUrl,
        type: "Donghua",
        status: info.status || "Ongoing",
        rating: info.rating || "8.5",
        studio: info.studio || "Anichin",
        synopsis: info.synopsis || "",
        genres: (info.genres || []).map(g => typeof g === "string" ? g : g.name).filter(Boolean),
        locked: true,
        src: "sanka",
        episodes: []
      };
      db.items.unshift(item);
    } else {
      item.image = imgUrl;
      item.poster = imgUrl;
    }
    const existSlugs = new Set((item.episodes || []).map(e => e.slug));
    for (const ep of epList) {
      if (ep.slug === slug || existSlugs.has(ep.slug)) continue;
      const stRes = await fetchJson("/donghua/episode/" + ep.slug);
      const st = stRes.data || stRes;
      const urls = [];
      if (st.streamUrl && st.streamUrl.startsWith("http")) urls.push(st.streamUrl);
      if (Array.isArray(st.servers)) {
        st.servers.forEach(s => { if (s && s.url && s.url.startsWith("http") && !urls.includes(s.url)) urls.push(s.url); });
      }
      if (urls.length > 0) {
        const m = String(ep.episode || ep.slug).match(/(\d+(?:\.\d+)?)/);
        const epNum = m ? m[1] : String(item.episodes.length + 1);
        item.episodes.unshift({
          slug: ep.slug,
          title: "Episode " + epNum,
          episode: epNum,
          streams: urls,
          servers: urls.slice(1)
        });
      }
    }
    item.episodeCount = item.episodes.length;
    item.latestEpisode = item.episodes[0]?.episode || String(item.episodes.length);
  }
  db.updated = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  server.kill();
  process.exit(0);
}
setTimeout(run, 3000);
