(function() {
  let _dbCache = null;
  async function getLocalDb() {
    if (_dbCache) return _dbCache;
    const res = await fetch("/data/donghua.json?v=" + Date.now());
    _dbCache = await res.json();
    return _dbCache;
  }

  try {
    Object.keys(localStorage).forEach(k => {
      const v = String(localStorage.getItem(k) || "");
      if (v === "anime" || v === '"anime"') localStorage.setItem(k, "donghua");
    });
  } catch (e) {}

  if (typeof API !== "undefined") {
    const _origDetail = API.detail ? API.detail.bind(API) : null;
    API.detail = async function(slug, opt = {}) {
      try {
        const db = await getLocalDb();
        const clean = String(slug || "").replace(/^\/+|\/+$/g, "");
        const hit = (db.items || []).find(i => i.slug === clean || i.slug.includes(clean) || clean.includes(i.slug));
        if (hit && Array.isArray(hit.episodes) && hit.episodes.length > 0) {
          const img = hit.poster || hit.image;
          return {
            slug: hit.slug,
            title: hit.title,
            image: img,
            poster: img,
            banner: img,
            type: "Donghua",
            status: hit.status || "Ongoing",
            rating: hit.rating || "8.5",
            studio: hit.studio || "Anichin",
            synopsis: hit.synopsis || "Tidak ada sinopsis.",
            genres: Array.isArray(hit.genres) ? hit.genres : [],
            latestEpisode: hit.latestEpisode,
            episodeCount: hit.episodes.length,
            src: "anichin-custom",
            episodes: hit.episodes.map((e, idx) => {
              const num = e.epNum || String(hit.episodes.length - idx);
              return {
                slug: e.slug,
                title: "Episode " + num,
                episode: num,
                number: parseFloat(num) || (hit.episodes.length - idx),
                date: "Tersedia"
              };
            })
          };
        }
      } catch (err) { console.error(err); }
      return _origDetail ? _origDetail(slug, opt) : null;
    };

    API.twinEpisodes = async function() { return []; };

    const _origWatch = API.watch ? API.watch.bind(API) : null;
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
              title: item.title + " - Episode " + (ep.epNum || ep.episode),
              animeSlug: item.slug,
              animeTitle: item.title,
              poster: item.poster || item.image,
              streamUrl: ep.streamUrl || (streams[0] ? streams[0].url : ""),
              streams: streams,
              downloads: ep.downloads || [],
              prev: prevEp,
              next: nextEp
            };
          }
        }
      } catch (err) { console.error(err); }
      return _origWatch ? _origWatch(epSlug, opt) : null;
    };
  }

  const style = document.createElement("style");
  style.textContent = ".topbar { z-index: 50 !important; } .mode-switch, .home-tabs, [class*='seg'] { margin-top: 64px !important; position: relative !important; z-index: 10 !important; }";
  document.head.appendChild(style);

  setInterval(() => {
    document.querySelectorAll("button, .pill, .tab").forEach(b => {
      const t = b.textContent.trim();
      if (t === "Anime") b.style.display = "none";
      if (t === "Donghua" && !b.classList.contains("active") && !b.classList.contains("on")) b.click();
    });
  }, 500);
})();
