(function() {

  try {
    Object.keys(localStorage).forEach(k => {
      if (String(localStorage.getItem(k)).includes("anime")) localStorage.removeItem(k);
    });
  } catch (e) {}
  window.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => {
      const btns = Array.from(document.querySelectorAll("button, .pill, .tab"));
      const animeBtn = btns.find(b => b.textContent.trim() === "Anime");
      const donghuaBtn = btns.find(b => b.textContent.trim() === "Donghua");
      if (animeBtn) animeBtn.style.display = "none";
      if (donghuaBtn && !donghuaBtn.classList.contains("active")) donghuaBtn.click();
    }, 300);
  });

  const fixImg = (u) => {
    u = String(u || "").trim();
    if (!u || u.includes("banner-default")) return u;
    if (u.startsWith("https://wsrv.nl")) {
      const m = u.match(/(https?:\/\/anichin\.[^\s&"']+)/i);
      if (m) u = m[1];
      else {
        const dec = decodeURIComponent(u);
        const m2 = dec.match(/(https?:\/\/anichin\.[^\s&"']+)/i);
        if (m2) u = m2[1];
      }
    }
    if (u.startsWith("//")) u = "https:" + u;
    if (u.startsWith("/wp-content/")) u = "https://anichin.moe" + u;
    if (u.includes("anichin.")) {
      const proxy = new URL("https://wsrv.nl");
      proxy.searchParams.set("url", u);
      proxy.searchParams.set("output", "webp");
      return proxy.toString();
    }
    return u;
  };

  let _dbCache = null;
  async function getLocalDb() {
    if (_dbCache) return _dbCache;
    const res = await fetch("data/donghua.json?t=" + Date.now());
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
})();
