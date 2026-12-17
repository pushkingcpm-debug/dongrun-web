// Vercel function — /api/health: diagnostik cepat.
//   /api/health                         → IP Vercel diterima SankaVollerei? /api/dl & /api/stream wujud?
//   /api/health?d=<slug>&s=donghua      → semak SATU judul: jumlah episod terbaca, Ep terkecil/terbesar, lubang, kunci respons
//                                         (s = donghua | oploverz | donghub | animekuindo; endpoint detail ikut sumber)
const Sanka = require("../js/sanka.js");
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const SITE = "https://www.sankavollerei.web.id";
const H = { Accept: "application/json", "User-Agent": UA, "Accept-Language": "id-ID,id;q=0.9,en;q=0.8", Referer: SITE + "/", Origin: SITE };
const DETAIL = { donghua: "/donghua/detail/", oploverz: "/oploverz/anime/", donghub: "/donghub/detail/", animekuindo: "/animekuindo/detail/", animasu: "/animasu/detail/", winbu: "/winbu/anime/" };
const shape = (o, dep = 0) => (o && typeof o === "object" && dep < 3
  ? Object.fromEntries(Object.keys(o).slice(0, 30).map((k) => [k, Array.isArray(o[k]) ? `array(${o[k].length})` : o[k] && typeof o[k] === "object" ? shape(o[k], dep + 1) : typeof o[k]]))
  : typeof o);

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Cache-Control", "no-store");
  const q = req.query || {};
  // v71: /api/health?diag=1 → uji SankaVollerei dari pelayan Vercel: senarai (donghua, donghub, oploverz, animekuindo) → detail → episod → fail video (+ cuba /api/resolve-style extractor)
  if (q.diag) {
    const get = async (path, ms = 12000) => {
      const t0 = Date.now();
      try {
        const r = await fetch(SITE + "/anime" + path, { headers: H, signal: AbortSignal.timeout(ms) });
        const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
        return { http: r.status, ms: Date.now() - t0, json: j, snippet: j ? undefined : t.slice(0, 120).replace(/\s+/g, " ") };
      } catch (e) { return { error: String(e.message), ms: Date.now() - t0 }; }
    };
    const P = [["donghua", "/donghua/latest/1", "/donghua/detail/", "/donghua/episode/"], ["donghub", "/donghub/latest", "/donghub/detail/", "/donghub/episode/"], ["oploverz", "/oploverz/ongoing", "/oploverz/anime/", "/oploverz/episode/"], ["animekuindo", "/animekuindo/latest", "/animekuindo/detail/", "/animekuindo/episode/"], ["animasu", "/animasu/latest", "/animasu/detail/", "/animasu/episode/"], ["winbu", "/winbu/latest", "/winbu/anime/", "/winbu/episode/"]];
    const out = {};
    await Promise.all(P.map(async ([n, list, det, epi]) => {
      const r = await get(list), items = r.json ? Sanka.normList(r.json) : [];
      const o = out[n] = { list: { http: r.http, ms: r.ms, error: r.error, snippet: r.snippet, items: items.length, first: items[0] && items[0].slug } };
      if (!items[0]) return;
      const d = await get(det + encodeURIComponent(items[0].slug)), dd = d.json ? Sanka.normDetail(d.json) : null;
      o.detail = { http: d.http, ms: d.ms, error: d.error, title: dd && dd.title, episodes: dd && dd.episodes.length };
      const ep = dd && dd.episodes[0];
      if (!ep) return;
      const e = await get(epi + encodeURIComponent(ep.slug)), w = e.json ? Sanka.normWatch(e.json) : null;
      o.episode = { http: e.http, ms: e.ms, error: e.error, streams: w && w.streams.length, direct: w && w.streams.filter((u) => Sanka.isDirect(u)).length, sample: w && w.streams.slice(0, 3) };
    }));
    res.status(200).json({ version: 71, source: "sankavollerei", ...out });
    return;
  }
  if (q.d) {
    const src = DETAIL[q.s] ? q.s : "donghua";
    try {
      const r = await fetch(SITE + "/anime" + DETAIL[src] + encodeURIComponent(String(q.d)), { headers: H, signal: AbortSignal.timeout(12000) });
      const raw = await r.json();
      const d = Sanka.normDetail(raw);
      const nums = d.episodes.map((e) => parseFloat(e.episode)).filter(Number.isFinite).sort((a, b) => a - b);
      const filled = Sanka.fillEpisodeGaps(d.episodes, d.totalEpisodes);
      res.status(200).json({ http: r.status, title: d.title, episodesRead: d.episodes.length, min: nums[0] ?? null, max: nums[nums.length - 1] ?? null,
        totalEpisodesField: d.totalEpisodes, afterGapFill: filled.length, synthesized: filled.length - d.episodes.length,
        firstSlugs: d.episodes.slice(0, 3).map((e) => e.slug), lastSlugs: d.episodes.slice(-3).map((e) => e.slug), structure: shape(raw) });
    } catch (e) { res.status(200).json({ error: String(e.message) }); }
    return;
  }
  let sanka;
  try {
    const r = await fetch(SITE + "/anime/donghua/ongoing/1", { headers: H, signal: AbortSignal.timeout(8000) });
    sanka = { status: r.status, snippet: (await r.text()).slice(0, 160) };
  } catch (e) { sanka = { error: String(e.message) }; }
  res.status(200).json({ proxy: "aktif (vercel)", version: 70, dl: true, stream: true, sanka });
};
