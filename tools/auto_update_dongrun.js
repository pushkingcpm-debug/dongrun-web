const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const API_URL = 'http://localhost:5000';
const API_KEY = 'donghua123';
const DB_FILE = path.join(__dirname, '../data/donghua.json');

const server = spawn('node', ['server.js'], {
  cwd: path.join(__dirname, '../scraper'),
  env: { ...process.env, API_KEYS: API_KEY },
  stdio: 'ignore'
});

async function fetchJson(ep) {
  try {
    const r = await fetch(API_URL + ep, { headers: { 'x-api-key': API_KEY } });
    return await r.json();
  } catch (e) { return {}; }
}

function extractItems(obj) {
  let out = [];
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) return obj;
  for (const v of Object.values(obj)) {
    if (Array.isArray(v)) out = out.concat(v);
    else if (typeof v === 'object') out = out.concat(extractItems(v));
  }
  return out;
}

async function run() {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const h1 = await fetchJson('/donghua/home/1');
  const h2 = await fetchJson('/donghua/home/2');
  const recent = [...extractItems(h1.data), ...extractItems(h2.data)];
  const slugs = [...new Set(recent.map(x => {
    let s = x.slug || (x.url ? x.url.replace(/\/$/, '').split('/').pop() : '');
    return s ? s.replace(/-episode-\d+.*$/i, '') : '';
  }).filter(Boolean))];

  for (const slug of slugs) {
    const det = await fetchJson('/donghua/detail/' + slug);
    const info = det.data || det;
    const epList = extractItems(info).filter(x => x && (x.slug || x.url || x.episode || x.title));
    let item = db.items.find(i => i.slug === slug);
    if (!item) {
      item = {
        slug,
        title: info.judul || info.title || slug,
        image: info.poster || info.image || '/img/banner-default.jpg',
        type: info.tipe || 'Donghua',
        status: info.status || 'Ongoing',
        synopsis: info.sinopsis || '',
        genres: info.genre || [],
        locked: true,
        src: 'anichin-custom',
        episodes: []
      };
      db.items.unshift(item);
    }
    const existSlugs = new Set((item.episodes || []).map(e => e.slug));
    for (const ep of epList) {
      const epSlug = ep.slug || (ep.url ? ep.url.replace(/\/$/, '').split('/').pop() : '');
      if (!epSlug || epSlug === slug || existSlugs.has(epSlug)) continue;
      const stRes = await fetchJson('/donghua/episode/' + epSlug);
      const st = stRes.data || stRes;
      let streams = Array.isArray(st.servers) ? st.servers : (Array.isArray(st.streams) ? st.streams : []);
      item.episodes.unshift({
        slug: epSlug,
        title: ep.judul || ep.title || epSlug,
        episode: ep.episode || epSlug,
        streams,
        rawStream: st
      });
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
