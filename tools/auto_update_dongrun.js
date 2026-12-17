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

function fixUrl(u) {
  if (!u || typeof u !== 'string') return '/img/banner-default.jpg';
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return 'https://anichin.moe' + u;
  return u;
}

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
    if (!info || !info.title) continue;
    const posterUrl = fixUrl(info.poster || info.image);
    const epList = extractItems(info).filter(x => x && x.slug && (x.slug.includes('episode') || x.slug.includes('ep-')));
    let item = db.items.find(i => i.slug === slug);
    if (!item) {
      item = {
        slug,
        title: info.title,
        image: posterUrl,
        poster: posterUrl,
        type: 'Donghua',
        status: info.status || 'Ongoing',
        rating: info.rating || '8.5',
        studio: info.studio || '',
        synopsis: info.synopsis || '',
        genres: (info.genres || []).map(g => typeof g === 'string' ? g : g.name).filter(Boolean),
        locked: true,
        src: 'anichin-custom',
        episodes: []
      };
      db.items.unshift(item);
    } else {
      item.image = posterUrl;
      item.poster = posterUrl;
    }
    const existSlugs = new Set((item.episodes || []).map(e => e.slug));
    for (const ep of epList) {
      if (ep.slug === slug || existSlugs.has(ep.slug)) continue;
      const stRes = await fetchJson('/donghua/episode/' + ep.slug);
      const st = stRes.data || stRes;
      const servers = (st.servers || []).map(s => ({
        name: (s.title || 'Server') + ' (' + (s.quality || 'HD') + ')',
        title: s.title || 'Server',
        quality: s.quality || 'HD',
        url: s.url
      }));
      if (servers.length > 0 || st.streamUrl) {
        item.episodes.unshift({
          slug: ep.slug,
          title: ep.episode || st.title || ep.slug,
          episode: ep.episode || ep.slug,
          streamUrl: st.streamUrl || (servers[0] ? servers[0].url : ''),
          servers,
          streams: servers,
          downloads: st.downloads || []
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
