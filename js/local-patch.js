(function() {
  const fixImg = (u) => {
    u = String(u || "").trim();
    if (!u || u.includes("banner-default")) return u;
    if (u.startsWith("https://wsrv.nl")) {
      const dec = decodeURIComponent(u);
      const m = dec.match(/(https?:\/\/anichin\.[^\s&"']+)/i);
      if (m) u = m[1];
    }
    if (u.startsWith("//")) u = "https:" + u;
    if (u.startsWith("/wp-content/")) u = "https://anichin.moe" + u;
    if (u.includes("anichin.")) {
      const p = new URL("https://wsrv.nl");
      p.searchParams.set("url", u);
      p.searchParams.set("output", "webp");
      return p.toString();
    }
    return u;
  };

  // Pastikan simpanan tempatan sentiasa memilih 'donghua' (bukan 'anime')
  try {
    Object.keys(localStorage).forEach(k => {
      const v = String(localStorage.getItem(k) || "");
      if (v === "anime" || v === '"anime"') localStorage.setItem(k, "donghua");
      if (v.includes('"tab":"anime"')) localStorage.setItem(k, v.replace('"tab":"anime"', '"tab":"donghua"'));
    });
  } catch (e) {}

  let _dbCache = null;
  async function getLocalDb() {
    if (_dbCache) return _dbCache;
    const res = await fetch("/data/donghua.json?t=" + Date.now());
    _dbCache = await res.json();
    (_dbCache.items || []).forEach(it => {
      it.image = fixImg(it.image);
      it.poster = fixImg(it.poster);
    });
    return _dbCache;
  }

  if (typeof API !== "undefined") {
    const _origDetail = API.detail.bind(API);
    API.detail = async function(slug, opt = {}) {
      try {
        const db = await getLocalDb();
        const clean = String(slug || "").replace(/^\/+|\/+$/g, "");
        const hit = (db.items || []).find(i => i.slug === clean || i.slug.includes(clean) || clean.includes(i.slug));
        if (hit && Array.isArray(hit.episodes) && hit.episodes.length > 0) {
          const img = fixImg(hit.poster || hit.image);
          return {
            slug: hit.slug,
            title: hit.title,
            image: img,
            poster: img,
            banner: img,
            type: hit.type || "Donghua",
            status: hit.status || "Ongoing",
            rating: hit.rating || "8.5",
            studio: hit.studio || "Anichin",
            synopsis: hit.synopsis || "Tidak ada sinopsis.",
            genres: hit.genres || [],
            latestEpisode: hit.latestEpisode,
            episodeCount: hit.episodes.length,
            src: "anichin-custom",
            episodes: hit.episodes.map(e => ({
              slug: e.slug,
              title: e.title || e.episode,
              episode: e.episode || e.title,
              date: "Tersedia"
            }))
          };
        }
      } catch (e) {}
      return _origDetail(slug, opt);
    };

    const _origWatch = API.watch.bind(API);
    API.watch = async function(epSlug, opt = {}) {
      try {
        const db = await getLocalDb();
        const clean = String(epSlug || "").replace(/^\/+|\/+$/g, "");
        for (const item of (db.items || [])) {
          const epIdx = (item.episodes || []).findIndex(e => e.slug === clean);
          if (epIdx !== -1) {
            const ep = item.episodes[epIdx];
            const prevEp = item.episodes[epIdx + 1] ? item.episodes[epIdx + 1].slug : "";
            const nextEp = epIdx > 0 ? item.episodes[epIdx - 1].slug : "";
            const streams = (ep.servers || ep.streams || []).map(s => ({
              server: s.title || s.server || s.name || "Server",
              resolution: s.quality || s.resolution || "1080p",
              url: s.url
            }));
            return {
              slug: ep.slug,
              title: item.title + " - " + (ep.title || ep.episode),
              animeSlug: item.slug,
              animeTitle: item.title,
              poster: fixImg(item.poster || item.image),
              streamUrl: ep.streamUrl || (streams[0] ? streams[0].url : ""),
              streams: streams,
              downloads: ep.downloads || [],
              prev: prevEp,
              next: nextEp
            };
          }
        }
      } catch (e) {}
      return _origWatch(epSlug, opt);
    };
  }

  // Kemaskan susun atur bar atas & pastikan tab Donghua terus aktif
  const style = document.createElement("style");
  style.textContent = `
    .topbar { z-index: 50 !important; }
    .mode-switch, .home-tabs, [class*="seg"] { margin-top: 64px !important; position: relative !important; z-index: 10 !important; }
  `;
  document.head.appendChild(style);

  setInterval(() => {
    document.querySelectorAll("button, .pill, .tab").forEach(b => {
      const t = b.textContent.trim();
      if (t === "Anime") b.style.display = "none";
      if (t === "Donghua" && !b.classList.contains("active") && !b.classList.contains("on")) {
        b.click();
      }
    });
  }, 500);
})();
