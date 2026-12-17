/* DongRun — hash router + halaman */
(() => {
  const app = document.getElementById("app");
  const R = DongRunRender;
  const API = DongRunAPI;
  const S = DongRunStore;
  const I = R.ICON;
  const Auth = DongRunAuth;
  // v38: lencana emas khusus akun Owner/Developer (peran dari server, lihat js/auth.js)
  const DEV_BADGE = `<span class="dev-badge" title="Owner / Developer DongRun">✓ Developer</span>`;

  const DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const DAY_SHORT = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
  const DAY_FULL = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

  let heroTimer = null;
  let msgHandler = null;
  let livePlayer = null; // pemain custom (js/player.js) yang sedang aktif
  // v58: pemain mini terapung (hanya pemain DongRun; iframe akan dimuat semula bila dipindah)
  let mini = null, resume = null;
  function closeMini() { if (!mini) return; const m = mini; mini = null; try { m.pl.destroy(); } catch (_) {} m.box.remove(); }
  function floatPlayer() {
    const pl = livePlayer;
    if (!pl || !pl.host || pl.engine === "vk" || !mini && (!pl.art.video || pl.art.video.paused)) return; // VK = iframe, dipindah akan dimuat semula → tiada mini
    livePlayer = null;
    if (pl.isFs()) pl.toggleFs();
    const v = pl.art.video, box = document.createElement("div");
    box.id = "mini";
    box.innerHTML = `<button type="button" class="mini-open" aria-label="Besarkan"></button><button type="button" class="mini-x" aria-label="Tutup">✕</button><i class="mini-bar"></i>`;
    pl.host.classList.remove("pl-hfake", "pl-hrot"); document.documentElement.classList.remove("pl-noscroll");
    box.prepend(pl.host); document.body.appendChild(box);
    mini = { pl, box, hash: playingHash };
    v.addEventListener("timeupdate", () => { box.querySelector(".mini-bar").style.width = (v.currentTime / v.duration || 0) * 100 + "%"; });
    box.querySelector(".mini-x").onclick = closeMini;
    box.querySelector(".mini-open").onclick = () => { resume = { hash: mini.hash, t: v.currentTime }; location.hash = mini.hash; };
    v.play().catch(() => {});
  }
  let playingHash = "";
  const killPlayer = () => { if (livePlayer) { try { livePlayer.destroy(); } catch (_) {} livePlayer = null; } };
  const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-presentation";
  let nav = 0; // naik setiap pindah halaman
  let lastHash = ""; // hash sebelum route() semasa — dipakai kesan tukar episode dalam skrin tonton yang sama
  // v76: palang tipis di atas skrin — ganti skrin "Menyiapkan pemutar…" penuh bila tukar episode ke episode (video lama terus main sementara yang baru dimuat)
  let epBarEl = null;
  function epBar(show) {
    if (show) {
      if (!epBarEl) { epBarEl = document.createElement("div"); epBarEl.className = "ep-bar"; document.body.appendChild(epBarEl); }
      epBarEl.classList.remove("done");
      requestAnimationFrame(() => epBarEl && epBarEl.classList.add("on"));
    } else if (epBarEl) {
      const el = epBarEl; epBarEl = null;
      el.classList.add("done");
      setTimeout(() => el.remove(), 350);
    }
  }

  // ---------- utils ----------
  const qs = (o) => { const p = new URLSearchParams(); Object.entries(o).forEach(([k, v]) => v != null && p.set(k, v)); return p.toString(); };
  const num = (v) => { const m = String(v ?? "").match(/[\d.]+/); return m ? parseFloat(m[0]) : NaN; };
  function setTab(key) {
    document.querySelectorAll("[data-tab]").forEach((a) => a.classList.toggle("active", a.dataset.tab === key));
  }
  function mode(m) { document.body.dataset.mode = m; } // "" (tanpa topbar) | "home" (topbar transparan di atas hero) | "bare"
  function done() { R.hydrate(app); [1000, 5000].forEach((ms) => setTimeout(fixDuplicates, ms)); }

  // judul berbeda tapi gambarnya sama → cari gambar milik judul itu sendiri
  const ownImg = new Map();
  const imgKey = (u) => String(u).split("?")[0].split("/").pop().replace(/-\d+x\d+(?=\.)/, "").toLowerCase();
  function fixDuplicates() {
    const groups = {};
    app.querySelectorAll("img[data-orig][data-title]").forEach((el) => {
      if (normT(el.dataset.title)) (groups[imgKey(el.dataset.orig)] ||= []).push(el);
    });
    Object.entries(groups).forEach(([dup, els]) => {
      if (new Set(els.map((el) => normT(el.dataset.title))).size < 2) return;
      els.forEach(async (el) => {
        const key = el.dataset.title + "|" + dup;
        if (!ownImg.has(key)) ownImg.set(key, findOwn(el.dataset.title, el.dataset.slug, dup));
        const u = await ownImg.get(key);
        if (u) { el.dataset.orig = u; el.dataset.thumb = u; el.dataset.step = 0; el.src = u; }
      });
    });
  }
  async function findOwn(title, slug, dup) {
    const same = (list) => list.filter((i) => normT(i.title) === normT(title));
    const sources = [
      async () => same(await API.search(title)),
      async () => (slug ? [await API.detail(slug)] : []),
    ];
    for (const get of sources) {
      try {
        const u = (await get()).map(R.imgOf).find((x) => x && imgKey(x) !== dup);
        if (u) return u;
      } catch (_) {}
    }
    return "";
  }
  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 1800);
  }
  const GENRE_LABEL = { Action: "Aksi", Fantasy: "Fantasi", Adventure: "Petualangan", Comedy: "Komedi", "Martial Arts": "Seni Bela Diri", Historical: "Sejarah", Mystery: "Misteri", Game: "Game", War: "Perang" };

  const normT = (t = "") => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  // v42: buang nombor episod pendua ("1" & "01", "2" & "02" …) — satu nombor = satu butang, dipaparkan tanpa sifar di depan (1, 2, 3…).
  // Susunan asal dikekalkan. Pendua yang dibuang disimpan di `alts` (slug-nya) supaya riwayat lama / pautan lama ke "…-01" tetap dikenali.
  function dedupeEpisodes(list) {
    const keyOf = (e) => { const s = String(e.episode ?? "").trim(); return /^\d+(\.\d+)?$/.test(s) ? "n" + parseFloat(s) : "s" + s.toLowerCase(); };
    const out = [], byKey = new Map();
    (list || []).forEach((e) => {
      const k = keyOf(e), s = String(e.episode ?? "").trim();
      const clean = /^\d+(\.\d+)?$/.test(s) ? String(parseFloat(s)) : e.episode;
      const prev = byKey.get(k);
      if (!prev) { const n = { ...e, episode: clean, alts: [] }; byKey.set(k, n); out.push(n); return; }
      if (e.slug !== prev.slug) prev.alts.push(e.slug);
      if (!prev.date && e.date) prev.date = e.date;
    });
    return out;
  }
  const sameEp = (e, slug) => !!e && (e.slug === slug || (e.alts || []).includes(slug));
  // v59: susun nombor episod benar 1, 2, 3 … (ascending). "Episode 28" / "28" / "12.5" dibaca; yang tiada nombor (Movie, OVA…) di belakang ikut urutan asal.
  const epVal = (e) => { const m = String(e && e.episode != null ? e.episode : "").trim().match(/^(?:episode|eps?)?[\s._-]*(\d+(?:\.\d+)?)(?!\d)/i); return m ? parseFloat(m[1]) : NaN; };
  const sortEps = (list) => (list || []).map((e, i) => [e, i, epVal(e)]).sort((a, b) => { const x = a[2], y = b[2], nx = Number.isNaN(x), ny = Number.isNaN(y); if (nx && ny) return a[1] - b[1]; if (nx) return 1; if (ny) return -1; return x - y || a[1] - b[1]; }).map((t) => t[0]);
  // v60: cache senarai episod gabungan (30 siri terakhir) → Detail/Tonton dibuka semula terus penuh, disegarkan di latar
  const DET = "dr:det:", DET_IDX = "dr:det-idx", DET_MAX = 30;
  const readJson = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) || def; } catch (_) { return def; } };
  const detMem = new Map();
  const detGet = (slug) => detMem.get(slug) || readJson(DET + slug, null);
  function detPut(slug, d) {
    detMem.set(slug, d);
    try {
      const idx = [slug, ...readJson(DET_IDX, []).filter((s) => s !== slug)];
      idx.splice(DET_MAX).forEach((s) => localStorage.removeItem(DET + s));
      localStorage.setItem(DET_IDX, JSON.stringify(idx));
      localStorage.setItem(DET + slug, JSON.stringify(d));
    } catch (_) {}
  }
  // episod daripada sumber kembar tetap milik siri asal (riwayat, Next/Prev, senarai)
  const OWN = "dr:own";
  const ownerOf = (epSlug) => readJson(OWN, {})[epSlug] || "";
  function setOwner(seriesSlug, list) {
    const m = readJson(OWN, {});
    let changed = false;
    list.forEach((e) => { if (e.twin && m[e.slug] !== seriesSlug) { m[e.slug] = seriesSlug; changed = true; } });
    if (!changed) return;
    try { localStorage.setItem(OWN, JSON.stringify(Object.fromEntries(Object.entries(m).slice(-4000)))); } catch (_) {}
  }
  // ganti episod pudar (dijana) dengan episod nyata; tambah nombor yang tiada (maks 5 lebih baharu daripada sumber utama)
  function mergeEps(main, extra) {
    if (!extra || !extra.length) return main;
    const byNum = new Map();
    extra.forEach((e) => { const n = epVal(e); if (!Number.isNaN(n) && !e.synth && !byNum.has(n)) byNum.set(n, e); });
    const realNums = main.filter((e) => !e.synth).map(epVal).filter((n) => !Number.isNaN(n));
    if (realNums.length && !realNums.some((n) => byNum.has(n)) && !main.some((e) => e.twin)) return main; // penomboran tak sepadan → jangan campur
    const have = new Set(), max = Math.max(0, ...main.map(epVal).filter((n) => !Number.isNaN(n)));
    const out = main.map((e) => {
      const n = epVal(e), r = byNum.get(n);
      have.add(n);
      return e.synth && r ? { ...r, episode: e.episode, synth: false, twin: true, alts: [e.slug, ...(e.alts || [])] } : e;
    });
    byNum.forEach((e, n) => { if (!have.has(n) && (!max || n <= max + 5)) out.push({ ...e, episode: String(n), twin: true, alts: [] }); });
    return sortEps(out);
  }
  const needsTwin = (d) => {
    const eps = d.episodes || [], nums = eps.map(epVal).filter((n) => !Number.isNaN(n));
    return !eps.length || eps.some((e) => e.synth) || (nums.length && new Set(nums).size < Math.floor(Math.max(...nums)));
  };
  const epSig = (d) => (d.episodes || []).map((e) => e.slug + (e.synth ? "*" : "")).join("|");
  const detFlight = new Map();
  function fullDetail(slug, opt = {}) {
    if (detFlight.has(slug)) { if (!opt.bg) API.detail(slug).catch(() => {}); return detFlight.get(slug); } // panggilan kedua menaikkan keutamaan
    const p = (async () => {
      let d = await API.detail(slug, opt);
      if (!d || !Array.isArray(d.episodes)) return d;
      d = { ...d, episodes: sortEps(dedupeEpisodes(d.episodes)) };
      const old = detGet(slug);
      if (old && old.episodes) d.episodes = mergeEps(d.episodes, old.episodes.filter((e) => !e.synth));
      detPut(slug, d);
      setOwner(slug, d.episodes);
      return d;
    })().finally(() => detFlight.delete(slug));
    detFlight.set(slug, p);
    return p;
  }
  // pusingan kedua: sumber kembar. Pulang detail baharu hanya kalau senarai berubah.
  const twinFlight = new Map();
  function upgradeDetail(slug, d) {
    if (!d || !needsTwin(d)) return Promise.resolve(null);
    if (twinFlight.has(slug)) return twinFlight.get(slug);
    const p = API.twinEpisodes(slug, d.title).then((extra) => {
      const eps = mergeEps(d.episodes || [], sortEps(dedupeEpisodes(extra)));
      const next = { ...d, episodes: eps };
      if (epSig(next) === epSig(d)) return null;
      detPut(slug, next);
      setOwner(slug, eps);
      return next;
    }).catch(() => null).finally(() => twinFlight.delete(slug));
    twinFlight.set(slug, p);
    return p;
  }

  // cek apakah sebuah server benar-benar bisa diputar.
  //  - Dailymotion: tanya API publiknya (video masih ada, tidak private, boleh di-embed).
  //  - Host lain: cek host-nya bisa dijangkau (no-cors); gagal jaringan/timeout = server mati.
  // Kalau pengecekan sendiri tidak bisa dilakukan, server dianggap bisa supaya tidak salah buang.
  const probe = new Map();
  function isPlayable(url) {
    url = String(url);
    if (probe.has(url)) return probe.get(url);
    const m = url.match(/[?&]video=([a-z0-9]+)/i) || url.match(/dailymotion\.com\/(?:embed\/)?video\/([a-z0-9]+)/i);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 5000);
    let p;
    if (m) {
      p = fetch(`https://api.dailymotion.com/video/${m[1]}?fields=embeddable,private,status`, { signal: ctl.signal })
        .then(async (r) => {
          if (r.status === 404 || r.status === 403) return false;
          if (!r.ok) return true;
          const j = await r.json();
          return j.embeddable !== false && j.private !== true && (!j.status || j.status === "published");
        })
        .catch(() => true);
    } else {
      const direct = Sanka.isDirect(url);
      // fail langsung: cukup tunggu header lalu batalkan, supaya .mp4 besar tak ikut terunduh
      const reach = fetch(url, { mode: "no-cors", signal: ctl.signal, cache: "no-store" }).then(() => { if (direct) ctl.abort(); return true; }).catch(() => false);
      // fail langsung tak perlu cek iframe; embed → tanya proxy /api/frameok (baca X-Frame-Options / frame-ancestors dari sisi server).
      // Endpoint tak ada / error / timeout → dianggap boleh (jangan buang server hanya karena pengecekan gagal).
      const frame = direct ? Promise.resolve(true)
        : fetch("/api/frameok?u=" + encodeURIComponent(url) + "&o=" + encodeURIComponent(location.origin), { signal: AbortSignal.timeout(6000) })
          .then((r) => (r.ok ? r.json() : null)).then((j) => !(j && j.embeddable === false)).catch(() => true);
      p = Promise.all([reach, frame]).then(([a, b]) => a && b);
    }
    p = p.finally(() => clearTimeout(t));
    probe.set(url, p);
    return p;
  }

  // v38: cek pelan-pelan judul di layar yang belum pernah dicek; yang ternyata tanpa episode langsung dicabut dari tampilan
  function sweep(items, max = 6) {
    const my = nav;
    API.probe(items, max).then((gone) => {
      if (!gone.length || my !== nav) return;
      const set = new Set(gone);
      app.querySelectorAll("a.card, a.gcard, a.hcard, a.row").forEach((a) => {
        const m = (a.getAttribute("href") || "").match(/#\/anime\/([^/?]+)/);
        if (m && set.has(decodeURIComponent(m[1]))) a.remove();
      });
    }).catch(() => {});
  }
  const safe = (p) => p.catch(() => []);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // v59: retry senyap bertingkat (jeda 2s / 4s / 7s, maks 3 kali per halaman dalam 90s). Sekatan (403/429/503) hanya 1 kali selepas 6s.
  // 404 sebenar tidak diulang. Selepas habis → R.error() dengan butang "Coba lagi" (mesej teknis disembunyikan).
  const retryLog = new Map();
  function quietRetry(e, opt = {}) {
    if (e && e.terminal) return false;
    const h = location.hash, now = Date.now(), r = retryLog.get(h);
    const rec = r && now - r.t < 90000 ? r : { n: 0, t: now };
    const max = opt.max || (e && e.blocked ? 1 : 3);
    if (rec.n >= max) return false;
    rec.n++; retryLog.set(h, rec);
    const my = nav;
    app.innerHTML = R.loading("Masih menyambung… (" + rec.n + "/" + max + ")");
    setTimeout(() => { if (my === nav) route(); }, opt.wait || (e && e.blocked ? 6000 : [1500, 3000, 5000][rec.n - 1]));
    return true;
  }
  window.addEventListener("dr:retry", () => { retryLog.delete(location.hash); route(); });
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------- HOME ----------
  // v52: tapisan Semua | Donghua | Anime (dikongsi Home & Explore, pilihan diingat)
  const CATS = [["all", "Semua"], ["donghua", "Donghua"], ["donghua", "Anime"]];
  let cat = "all";
  try { const c = localStorage.getItem("dr:cat"); if (CATS.some(([k]) => k === c)) cat = c; } catch (_) {}
  const catTabs = () => `<div class="cat-tabs" role="tablist">${CATS.map(([k, l]) => `<button type="button" role="tab" data-cat="${k}" aria-selected="${k === cat}" class="${k === cat ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const bindCatTabs = (redraw) => app.querySelectorAll("[data-cat]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.cat === cat) return;
    cat = b.dataset.cat;
    try { localStorage.setItem("dr:cat", cat); } catch (_) {}
    redraw();
  }));
  const section = (title, href, items, icon) => (items && items.length ? R.sectionHead(title, href, "Lihat Semua", icon) + R.homeGrid(items) : "");

  // v60: semua senarai (Donghua + Anime) dimuat serentak sekali gus, apa pun tab yang aktif. Disimpan dalam memori &
  // localStorage, jadi tukar tab Semua/Donghua/Anime terus keluar; setiap rel diisi sebaik datanya sampai.
  const HOME_KEY = "dr:home", HOME_TTL = 5 * 60 * 1000;
  const HOME_SRC = { // turutan = turutan permintaan: Donghua & Anime diselang-seli
    latest: () => API.list("latest", 1),
    aOn: () => API.list("donghua", 1),
    popular: () => API.popular("all", 1),
    aPop: () => API.list("kuindo-popular", 1),
    ongoing: () => API.list("ongoing", 1),
    aDone: () => API.list("anime-completed", 1),
    completed: () => API.list("completed", 1),
  };
  const ANIME_KEYS = ["aOn", "aPop", "aDone"];
  const home = { data: (readJson(HOME_KEY, {}).data) || {}, at: {}, busy: {}, paint: null };
  const warmed = new Set();
  function warmPosters(list) { // muat poster Anime awal supaya tab Anime tak kosong
    (list || []).slice(0, 8).forEach((x) => {
      const u = R.imgOf(x);
      if (!u || warmed.has(u)) return;
      warmed.add(u);
      const im = new Image(); im.referrerPolicy = "no-referrer"; im.src = u;
    });
  }
  function loadHome() {
    Object.entries(HOME_SRC).forEach(([k, get]) => {
      if (home.busy[k] || (home.at[k] && Date.now() - home.at[k] < HOME_TTL)) return;
      home.busy[k] = get().then((list) => {
        if (list && list.length) {
          home.data[k] = list; home.at[k] = Date.now();
          try { localStorage.setItem(HOME_KEY, JSON.stringify({ data: home.data })); } catch (_) {}
          if (ANIME_KEYS.includes(k)) warmPosters(list);
        }
      }).catch(() => {}).finally(() => { home.busy[k] = null; if (home.paint) home.paint(); });
    });
  }

  async function viewHome() {
    const my = ++nav;
    clearInterval(heroTimer);
    setTab("home"); mode("home");
    const cont = S.history().find((h) => cat === "all" || API.isAnime(h.slug) === (cat === "donghua"));
    app.innerHTML = `<div id="hHero"></div>${catTabs()}${cont ? continueHtml(cont) : ""}<div id="hSecs"></div>`;
    bindCatTabs(viewHome);
    const heroBox = document.getElementById("hHero"), secs = document.getElementById("hSecs");
    const sigs = {};
    let swept = false;
    const paint = () => {
      if (my !== nav) return;
      const wantD = cat !== "donghua", wantA = cat !== "donghua";
      const val = (k) => ((ANIME_KEYS.includes(k) ? wantA : wantD) ? home.data[k] || [] : []);
      const [latest, popular, ongoing, completed, aOn, aDone, aPop] = ["latest", "popular", "ongoing", "completed", "aOn", "aDone", "aPop"].map(val);
      const pending = Object.keys(HOME_SRC).some((k) => (ANIME_KEYS.includes(k) ? wantA : wantD) && home.busy[k]);
      // v61: senarai "popular"/"ongoing" kerap tiada nombor episod → ambil dari senarai lain (latest/aOn…) bagi slug yang sama
      const epHint = new Map();
      [latest, popular, ongoing, completed, aOn, aDone, aPop].forEach((l) => (l || []).forEach((x) => { if (x && x.slug && parseFloat(x.latestEpisode) > 0 && !epHint.has(x.slug)) epHint.set(x.slug, x.latestEpisode); }));
      [popular, ongoing, aOn, aPop, latest].forEach((l) => (l || []).forEach((x) => { if (x && !(parseFloat(x.latestEpisode) > 0) && epHint.has(x.slug)) x.latestEpisode = epHint.get(x.slug); }));
      const seenD = new Set(), seenA = new Set();
      const trending = API.exclude(popular.length ? popular : latest, seenD).slice(0, 10);
      const onAir = API.exclude(ongoing, seenD);
      const animeNow = API.exclude(aOn, seenA);
      const animePop = API.exclude(aPop, seenA);
      // Spotlight: selang-seli Donghua & Anime
      const heroes = [];
      const aHero = animeNow.length ? animeNow : animePop;
      for (let i = 0; i < 5 && heroes.length < 5; i++) [trending[i], aHero[i]].forEach((x) => { if (x && heroes.length < 5) heroes.push(x); });
      const rows = [
        ["Trending Donghua", "#/jelajah/populer", trending, I.fire],
        ["Anime Sedang Tayang", "#/browse/anime", animeNow],
        ["Update Donghua Terbaru", "#/browse/latest", API.dedupe(latest)],
        ["Donghua Sedang Tayang", "#/browse/ongoing", onAir],
        ["Anime Popular", "#/browse/kuindo-popular", animePop],
        ["Donghua Tamat", "#/browse/completed", API.dedupe(completed)],
        ["Anime Tamat", "#/browse/anime-completed", API.dedupe(aDone)],
      ];
      if (!secs.childElementCount) secs.innerHTML = rows.map((_, i) => `<div data-sec="${i}"></div>`).join("") + `<div data-sec="state"></div>`;
      let changed = false;
      rows.forEach(([t, h, items, icon], i) => {
        const sig = items.map((x) => x.slug + ":" + (x.latestEpisode || "")).join("|");
        if (sigs[i] === sig) return;
        sigs[i] = sig; changed = true;
        secs.querySelector(`[data-sec="${i}"]`).innerHTML = section(t, h, items, icon);
      });
      const any = rows.some((r) => r[2].length);
      // hero dibina sekali bila kedua-dua jenis sudah ada (atau tiada lagi yang ditunggu) supaya tidak melompat
      const heroReady = heroes.length && (!pending || ((!wantD || trending.length) && (!wantA || aHero.length)));
      if (heroReady && !heroBox.childElementCount) { heroBox.innerHTML = heroHtml(heroes); startHero(heroes.length); changed = true; }
      const st = secs.querySelector('[data-sec="state"]');
      if (!any && !pending) {
        if (quietRetry({})) return;
        st.innerHTML = R.error("Server sedang lambat.");
      } else st.innerHTML = !any ? R.loading("Menyiapkan beranda…") : "";
      if (changed) done();
      if (!swept && trending.length) { swept = true; sweep(trending); }
      if (!pending) prefetchSeries(heroes);
    };
    home.paint = paint;
    loadHome();
    paint();
  }
  // siri yang berkemungkinan besar dibuka (sambung tonton + spotlight) disiapkan di latar
  let prefetched = false;
  function prefetchSeries(heroes) {
    if (prefetched || !heroes.length) return;
    prefetched = true;
    const slugs = [...new Set([...S.history().slice(0, 2).map((h) => h.slug), ...heroes.slice(0, 2).map((h) => h.slug)])];
    setTimeout(async () => { for (const s of slugs) { try { await upgradeDetail(s, await fullDetail(s, { bg: true })); } catch (_) {} } }, 1500);
  }

  function heroHtml(items) {
    return `
      <section class="hero" id="hero">
        ${items.map((it, i) => `
          <div class="hero-slide${i === 0 ? " on" : ""}">
            ${R.pic(it, "hero-back")}
            ${R.pic(it, "hero-img")}
            <div class="hero-shade"></div>
            <div class="hero-body">
              <h1>${R.esc(it.title)}</h1>
              <p><span class="tag">SPOTLIGHT · ${API.isAnime(it.slug) ? "ANIME" : "DONGHUA"}</span></p>
              <div class="hero-cta">
                <a class="btn btn-red" href="#/anime/${encodeURIComponent(it.slug)}">${I.play} Tonton Sekarang</a>
                <button class="btn-round" data-wl='${R.esc(JSON.stringify({ slug: it.slug, title: it.title, image: R.imgOf(it), type: it.type, status: it.status, latestEpisode: it.latestEpisode }))}' aria-label="Watchlist">${S.inWatchlist(it.slug) ? I.bookmark : I.plus}</button>
              </div>
            </div>
          </div>`).join("")}
        <span class="hero-count" id="heroCount">1 / ${items.length}</span>
        <div class="dots">${items.map((_, i) => `<i class="${i === 0 ? "on" : ""}" data-i="${i}"></i>`).join("")}</div>
      </section>`;
  }
  function startHero(n) {
    clearInterval(heroTimer);
    const hero = document.getElementById("hero");
    if (!hero) return;
    const slides = hero.querySelectorAll(".hero-slide"), dots = hero.querySelectorAll(".dots i");
    let cur = 0;
    const go = (i) => {
      cur = (i + n) % n;
      slides.forEach((s, k) => s.classList.toggle("on", k === cur));
      dots.forEach((d, k) => d.classList.toggle("on", k === cur));
      const c = document.getElementById("heroCount"); if (c) c.textContent = (cur + 1) + " / " + n;
    };
    dots.forEach((d) => d.addEventListener("click", () => go(+d.dataset.i)));
    let x0 = null;
    hero.addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true });
    hero.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1)); x0 = null; });
    if (n > 1) heroTimer = setInterval(() => go(cur + 1), 5500);
  }
  function continueHtml(h) {
    return `
      ${R.sectionHead("Lanjutkan Menonton", "#/history")}
      <a class="cont" href="#/watch/${encodeURIComponent(h.episodeSlug)}">
        <div class="cont-thumb">${R.pic({ image: h.image, slug: h.slug, title: h.title })}</div>
        <div class="cont-info"><b>${R.esc(h.title)}</b><small>Episode ${R.esc(h.episode)}</small></div>
        <span class="cont-play">${I.play}</span>
        <i class="cont-bar"><u></u></i>
      </a>`;
  }

  // ---------- EXPLORE ----------
  const POP_SEARCH = [["Soul Land 2", "Soul Land 2"], ["Perfect World", "Perfect World"], ["BTTH", "Battle Through the Heavens"]];
  async function viewExplore(params) {
    const my = ++nav;
    setTab("explore"); mode("");
    app.innerHTML = `
      <form class="searchbar" id="exSearch"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/></svg><input id="exInput" type="search" placeholder="Cari donghua & anime..." autocomplete="off"></form>
      ${catTabs()}
      <div class="sec-head tight"><h2>Pencarian Populer</h2></div>
      <div class="chips wrap">${POP_SEARCH.map(([l, q]) => `<a class="chip" href="#/search?${qs({ q })}">${R.esc(l)}</a>`).join("")}</div>
      <div id="exList">${R.loading()}</div>`;
    bindExSearch(params);
    bindCatTabs(() => viewExplore(new URLSearchParams()));
    const [d, a] = await Promise.all([
      cat !== "donghua" ? safe(API.list("ongoing", 1)) : [],
      cat !== "donghua" ? safe(API.list("donghua", 1)) : [],
    ]);
    if (my !== nav) return;
    const block = (title, href, items) => (items.length ? R.sectionHead(title, href) + R.grid(items.slice(0, cat === "all" ? 9 : 24)) : "");
    document.getElementById("exList").innerHTML = block("Donghua Sedang Tayang", "#/browse/ongoing", d) + block("Anime Sedang Tayang", "#/browse/anime", a)
      || R.error("Server sedang lambat.");
    done();
  }
  function bindExSearch(params) {
    const f = document.getElementById("exSearch"), inp = document.getElementById("exInput");
    if (!f) return;
    f.addEventListener("submit", (e) => { e.preventDefault(); const q = inp.value.trim(); if (q) location.hash = `#/search?${qs({ q })}`; });
    if (params.get("focus")) setTimeout(() => inp.focus(), 60);
  }

  async function viewPopular(period) {
    const my = nav;
    setTab("explore"); mode("");
    app.innerHTML = `${R.pageHead("Populer")}<div id="pl">${R.loading()}</div>`;
    try { const data = await API.popular("all", 1); if (my !== nav) return; document.getElementById("pl").innerHTML = R.rankList(data); done(); }
    catch (e) { if (my !== nav) return; document.getElementById("pl").innerHTML = R.error(e.message); }
  }

  // ---------- BROWSE / GENRE / SEARCH ----------
  const BROWSE_TABS = [
    { key: "latest", label: "Terbaru" }, { key: "ongoing", label: "Ongoing" }, { key: "completed", label: "Tamat" }, { key: "movie", label: "Movie" },
    { key: "hub-popular", label: "Popular" }, { key: "hub-latest", label: "Donghua Baru" }, { key: "hub-genre", label: "Genre Donghub", href: "#/genre-hub" },
    { key: "az", label: "A–Z", href: "#/az/A" },
    { key: "donghua", label: "Anime" }, { key: "anime-completed", label: "Anime Tamat" },
    { key: "anime-list", label: "Daftar Anime" }, { key: "kuindo-latest", label: "Anime Baru" }, { key: "kuindo-popular", label: "Anime Popular" }, { key: "kuindo-movie", label: "Anime Movie" }, { key: "anime-genre", label: "Genre Anime", href: "#/genre-anime" }, { key: "anime-jadwal", label: "Jadwal Anime", href: "#/schedule?s=anime" },
  ];
  const tabHref = (t) => t.href || `#/browse/${t.key}`;
  const EMPTY_MSG = { movie: "Belum ada judul bertipe Movie. Jalankan workflow Update Donghua dulu.", completed: "Belum ada donghua tamat.", anime: "Anime belum bisa dimuat dari server.", "anime-completed": "Anime tamat belum bisa dimuat dari server.", "anime-list": "Daftar Anime belum bisa dimuat dari server.", "hub-popular": "Popular Donghub belum bisa dimuat dari server.", "hub-latest": "Donghub belum bisa dimuat dari server.", "kuindo-latest": "Anime baru belum bisa dimuat dari server.", "kuindo-popular": "Anime popular belum bisa dimuat dari server.", "kuindo-movie": "Anime movie belum bisa dimuat dari server." };
  // Daftar panjang (Anime / Anime Tamat / Genre): halaman 1, 2, 3 … dimuat otomatis saat mendekati bawah + tombol "Muat Lebih Banyak".
  // Berhenti kalau halaman kosong, API bilang hasNext === false, halaman hanya berisi judul yang sudah tampil 3x berturut-turut, atau 300 halaman.
  function infiniteList(load, emptyMsg) {
    const my = nav, seen = new Set();
    const g = document.getElementById("ig"), btn = document.getElementById("igb"), st = document.getElementById("igs"), box = document.getElementById("igm");
    if (!g || !btn) return;
    let page = 0, busy = false, end = false, dry = 0, obs = null, stall = false; // stall: halaman gagal → tak auto-ulang, tunggu tombol
    const finish = (msg) => { end = true; btn.hidden = true; st.textContent = msg; if (obs) obs.disconnect(); };
    const near = () => box.getBoundingClientRect().top < window.innerHeight + 700;
    const more = async () => {
      if (busy || end || my !== nav) return;
      busy = true; btn.disabled = true; st.textContent = "Memuat halaman " + (page + 1) + "…";
      try {
        const data = (await load(page + 1)) || [];
        if (my !== nav) return;
        page++;
        const fresh = API.exclude(data, seen);
        if (fresh.length) { g.insertAdjacentHTML("beforeend", fresh.map(R.gridCard).join("")); R.hydrate(g); dry = 0; } else dry++;
        if (page === 1 && !fresh.length) { g.outerHTML = R.empty(emptyMsg || "Belum ada judul."); return finish(""); }
        if (!data.length || data.hasNext === false) return finish(`Sudah habis · ${seen.size} judul`);
        if (dry >= 3 || page >= 300) return finish(`Selesai · ${seen.size} judul`);
        st.textContent = `${seen.size} judul dimuat`;
      } catch (e) {
        if (my !== nav) return;
        if (page === 0) { g.outerHTML = R.error(e.message); return finish(""); }
        stall = true; st.textContent = "Gagal memuat — tekan tombol untuk coba lagi"; // halaman berikutnya gagal: tombol tetap ada
      } finally {
        busy = false; btn.disabled = false;
        if (!end && !stall && my === nav) setTimeout(() => { if (!end && !stall && my === nav && near()) more(); }, 350); // masih terlihat di layar → lanjut otomatis (jeda kecil, ramah anti-spam)
      }
    };
    btn.addEventListener("click", () => { stall = false; more(); });
    if ("IntersectionObserver" in window) {
      obs = new IntersectionObserver((es) => { if (my !== nav) return obs.disconnect(); if (!stall && es.some((e) => e.isIntersecting)) more(); }, { rootMargin: "700px" });
      obs.observe(box);
    }
    more();
  }
  const infiniteShell = `<div class="grid" id="ig"></div><div class="more" id="igm"><button type="button" class="btn btn-ghost" id="igb">Muat Lebih Banyak</button><small id="igs"></small></div>`;

  async function viewBrowse(cat, page) {
    const my = nav;
    page = Math.max(1, parseInt(page || "1", 10));
    setTab("explore"); mode("");
    const head = `${R.pageHead("Jelajah")}${R.chips(BROWSE_TABS, (t) => t.key === cat, tabHref, "scroll")}`;
    if (cat === "donghua" || cat === "anime-completed" || cat === "anime-list" || cat === "hub-popular" || cat === "hub-latest" || cat === "movie" || cat.startsWith("kuindo-")) { // katalog Anime: auto-load sampai habis
      app.innerHTML = head + infiniteShell;
      infiniteList((p) => API.list(cat, p), EMPTY_MSG[cat]);
      return;
    }
    app.innerHTML = head + R.loading();
    try {
      const data = await API.list(cat, page);
      if (my !== nav) return;
      if (page === 1 && !(data && data.length)) { app.innerHTML = head + R.empty(EMPTY_MSG[cat] || "Belum ada judul."); done(); return; }
      app.innerHTML = head + R.grid(data) + R.pager(page, data && data.length > 0, `onclick="location.hash='#/browse/${cat}/${page - 1}'"`, `onclick="location.hash='#/browse/${cat}/${page + 1}'"`);
      done();
      sweep(data, 8);
    } catch (e) { if (my !== nav || quietRetry(e)) return; app.innerHTML = head + R.error(e.message); }
  }
  // Genre Anime — chip genre (live /genre, cadangan senarai bawaan) + katalog genre dengan auto-load
  async function viewAnimeGenre(slug) {
    const my = nav;
    setTab("explore"); mode("");
    slug = String(slug || "").toLowerCase();
    const top = `${R.pageHead("Jelajah")}${R.chips(BROWSE_TABS, (t) => t.key === "anime-genre", tabHref, "scroll")}`;
    app.innerHTML = top + R.loading("Memuat genre…");
    const genres = await API.animeGenres();
    if (my !== nav) return;
    const chips = R.chips(genres.map((g) => ({ label: g.name, key: g.slug })), (t) => t.key === slug, (t) => `#/genre-anime/${encodeURIComponent(t.key)}`, "wrap");
    if (!slug) { app.innerHTML = top + `<p class="muted">Pilih genre Anime:</p>` + chips; return; }
    const cur = genres.find((g) => g.slug === slug);
    app.innerHTML = top + chips + `<h2 class="gen-title">Anime ${R.esc(cur ? cur.name : slug)}</h2>` + infiniteShell;
    infiniteList((p) => API.list("anime-genre:" + slug, p), "Belum ada anime untuk genre ini.");
  }
  // Genre Donghub — /donghub/genre/:slug dengan auto-load
  async function viewHubGenre(slug) {
    const my = nav;
    setTab("explore"); mode("");
    slug = String(slug || "").toLowerCase();
    const top = `${R.pageHead("Jelajah")}${R.chips(BROWSE_TABS, (t) => t.key === "hub-genre", tabHref, "scroll")}`;
    const genres = API.hubGenres();
    if (my !== nav) return;
    const chips = R.chips(genres.map((g) => ({ label: g.name, key: g.slug })), (t) => t.key === slug, (t) => `#/genre-hub/${encodeURIComponent(t.key)}`, "wrap");
    if (!slug) { app.innerHTML = top + `<p class="muted">Pilih genre Donghua:</p>` + chips; return; }
    const cur = genres.find((g) => g.slug === slug);
    app.innerHTML = top + chips + `<h2 class="gen-title">Donghua ${R.esc(cur ? cur.name : slug)}</h2>` + infiniteShell;
    infiniteList((p) => API.list("hub-genre:" + slug, p), "Belum ada donghua untuk genre ini.");
  }
  // Daftar A–Z (semua judul lama & baru) — /az-list/:huruf/:page
  const LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  async function viewAz(letter, page) {
    const my = nav;
    letter = String(letter || "A").toUpperCase(); if (!LETTERS.includes(letter)) letter = "A";
    page = Math.max(1, parseInt(page || "1", 10));
    setTab("explore"); mode("");
    const head = `${R.pageHead("Jelajah")}${R.chips(BROWSE_TABS, (t) => t.key === "az", tabHref, "scroll")}${R.chips(LETTERS.map((l) => ({ label: l, key: l })), (t) => t.key === letter, (t) => `#/az/${encodeURIComponent(t.key)}`, "scroll")}`;
    app.innerHTML = head + R.loading();
    try {
      const data = await API.list("az:" + letter, page);
      if (my !== nav) return;
      if (page === 1 && !(data && data.length)) { app.innerHTML = head + R.empty(`Tidak ada judul berawalan “${letter}”.`); done(); return; }
      const base = `#/az/${encodeURIComponent(letter)}`;
      app.innerHTML = head + R.grid(data) + R.pager(page, data && data.length > 0, `onclick="location.hash='${base}/${page - 1}'"`, `onclick="location.hash='${base}/${page + 1}'"`);
      done();
    } catch (e) { if (my !== nav || quietRetry(e)) return; app.innerHTML = head + R.error(e.message); }
  }
  async function viewSearch(q) {
    const my = nav;
    setTab("explore"); mode("");
    app.innerHTML = `${R.pageHead("Hasil Pencarian")}<form class="searchbar" id="exSearch"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/></svg><input id="exInput" type="search" value="${R.esc(q)}" placeholder="Cari donghua & anime..."></form><div id="sr">${R.loading("Mencari…")}</div>`;
    bindExSearch(new URLSearchParams());
    // v75: Serial (ada episode) dan Movie dipisah jadi dua bahagian
    const isMovie = (i) => /movie|film/i.test((i.type || "") + " " + (i.format || ""));
    const section = (title, items) => (items.length ? `<div class="sec-head"><h2>${R.esc(title)} <small class="muted">(${items.length})</small></h2></div>${R.grid(items)}` : "");
    const render = (data, pending) => {
      const el = document.getElementById("sr"); if (!el || my !== nav) return;
      const movies = data.filter(isMovie), series = data.filter((i) => !isMovie(i));
      el.innerHTML = data.length
        ? `<p class="muted">${data.length} judul untuk “${R.esc(q)}”${pending ? " · masih mencari sumber lain…" : ""}</p>${section("Serial", series)}${section("Movie", movies)}`
        : `<p class="muted">0 judul untuk “${R.esc(q)}”</p>${R.empty("Tidak ada judul yang cocok.")}`;
      R.hydrate(el); // v86: lencana diisi terus, tak tunggu semua sumber siap
    };
    try {
      // v78: hasil tampil progresif begitu satu sumber siap (tak perlu tunggu sumber paling lambat)
      let data = await API.search(q, { strict: true, onPart: (d) => { if (d.length) render(d, true); } });
      // nama lain: cari juga dengan judul asli
      const NAME = "The Sovereign of All Realms", ALT = ["Wan Jie Du Zun", "Ten Thousand Worlds"];
      if (normT(q).includes("sovereignofall")) {
        const found = (await Promise.all(ALT.map((t) => safe(API.search(t))))).flat()
          .filter((i) => ALT.some((t) => normT(i.title).includes(normT(t))));
        if (my !== nav) return;
        const renamed = found.map((i) => ({ ...i, title: `${NAME} (${i.title})` }));
        const slugs = new Set(renamed.map((i) => i.slug));
        data = renamed.concat(data.filter((i) => !slugs.has(i.slug)));
      }
      if (my !== nav) return;
      render(data, false);
      done();
    } catch (e) {
      if (my !== nav) return;
      const el = document.getElementById("sr");
      if (el) { el.innerHTML = R.error(e && e.message); }
    }
  }

  // ---------- DETAIL ----------
  const typeLabel = (t) => (!t || /^ona$/i.test(t) ? "Donghua" : t);
  async function viewDetail(slug, params) {
    const my = nav;
    setTab(""); mode("bare");
    let tab = params.get("t") || "detail";
    const cached = detGet(slug);
    let shown = null;
    const paint = (d) => {
      shown = d;
      setSeo(seriesSeo(slug, d));
      let eps = d.episodes || [];
      const item = { slug, title: d.title, image: R.imgOf(d), type: d.type, status: d.status, latestEpisode: ([...eps].reverse().find((e) => !Number.isNaN(epVal(e))) || eps[eps.length - 1] || {}).episode };
      const hist = S.history().find((h) => h.slug === slug);
      const playLabel = (list) => {
        const playEp = hist ? list.find((e) => sameEp(e, hist.episodeSlug)) || list[0] : list[0];
        return playEp ? `<a class="btn btn-red" href="#/watch/${encodeURIComponent(playEp.slug)}">${I.play} ${hist ? "Lanjut" : "Tonton"} Eps ${R.esc(playEp.episode)}</a>` : `<span class="btn btn-ghost disabled">Belum ada episode</span>`;
      };
      const saved = S.inWatchlist(slug);
      const synopsis = Sanka.cleanSynopsis(d.synopsis, d.title) || "Sinopsis belum tersedia.";
      const genres = d.genres || [];

      app.innerHTML = `
        <section class="d-hero">
          ${R.pic(item, "d-full")}
          <div class="d-shade"></div>
          <div class="d-bar">
            <button class="icon-btn glass" onclick="history.length>1?history.back():(location.hash='#/')" aria-label="Kembali">${I.back}</button>
            <span class="d-bar-r">
              <button class="icon-btn glass" id="shareBtn" aria-label="Bagikan">${I.share}</button>
              <button class="icon-btn glass" id="moreBtn" aria-label="Lainnya">${I.more}</button>
            </span>
          </div>
          <div class="pop" id="pop" hidden>
            <button id="popCopy">Salin link</button>
            <button id="popWl">${saved ? "Hapus dari Watchlist" : "Tambah ke Watchlist"}</button>
          </div>
          <div class="d-main">
            <h1>${R.esc(d.title)}</h1>
            <div class="chips">${d.rating ? `<span class="chip solid">★ ${R.esc(d.rating)}</span>` : ""}<span class="chip solid">${R.esc(typeLabel(d.type))}</span>${genres.slice(0, 2).map((g) => `<span class="chip solid">${R.esc(GENRE_LABEL[g] || g)}</span>`).join("")}</div>
            <div class="d-cta">
              <span id="dPlay">${playLabel(eps)}</span>
              <button type="button" class="btn btn-ghost" id="wlBtn">🔔 Watchlist</button>
            </div>
          </div>
        </section>

        <div class="d-body">
          <p class="d-short">${R.esc(synopsis)}</p>
          <div class="tabs3">
            <a href="#/anime/${encodeURIComponent(slug)}" class="${tab === "detail" ? "active" : ""}">Detail</a>
            <a href="#/anime/${encodeURIComponent(slug)}?t=episode" class="${tab === "episode" ? "active" : ""}">Episode</a>
            <a href="#/anime/${encodeURIComponent(slug)}?t=komentar" class="${tab === "komentar" ? "active" : ""}">Komentar</a>
          </div>
          <div id="dTab"></div>
        </div>`;

      const wl = document.getElementById("wlBtn"), popWl = document.getElementById("popWl"), pop = document.getElementById("pop");
      wl.classList.toggle("on", saved);
      const toggleWl = () => { const on = S.toggleWatchlist(item); wl.classList.toggle("on", on); popWl.textContent = on ? "Hapus dari Watchlist" : "Tambah ke Watchlist"; toast(on ? "Ditambahkan ke Watchlist" : "Dihapus dari Watchlist"); };
      wl.addEventListener("click", toggleWl);
      popWl.addEventListener("click", () => { pop.hidden = true; toggleWl(); });
      document.getElementById("moreBtn").addEventListener("click", (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; });
      document.getElementById("popCopy").addEventListener("click", async () => { pop.hidden = true; try { await navigator.clipboard.writeText(shareUrl(slug)); toast("Link disalin"); } catch (_) { toast("Gagal menyalin link"); } });
      document.querySelector(".d-body").addEventListener("click", () => { pop.hidden = true; });
      document.getElementById("shareBtn").addEventListener("click", async () => {
        try { if (navigator.share) await navigator.share({ title: d.title, url: shareUrl(slug) }); else { await navigator.clipboard.writeText(shareUrl(slug)); toast("Link disalin"); } } catch (_) {}
      });

      const box = document.getElementById("dTab");
      if (tab === "episode") {
        box.innerHTML = `<div id="dEps">${episodeGrid(eps, hist && hist.episodeSlug)}</div>`;
      } else if (tab === "komentar") {
        box.innerHTML = commentsHtml(slug);
        bindComments(slug, box);
      } else {
        const info = [["Status", d.status], ["Studio", d.studio], ["Durasi", d.duration], ["Tipe", typeLabel(d.type)], ["Rilis", d.released], ["Episode", d.totalEpisodes ?? (eps.length || null)], ["Negara", d.country]].filter((r) => r[1]);
        box.innerHTML = `
          <dl class="info-rows">${info.map(([k, v]) => `<div><dt>${k}</dt><dd>: ${R.esc(v)}</dd></div>`).join("")}</dl>
          <div class="sec-head"><h2>Sinopsis</h2><button class="more-link" id="synBtn">Lihat Selengkapnya <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></div>
          <p class="syn clamp" id="syn">${R.esc(synopsis)}</p>
          <div class="chips wrap">${genres.map((g) => `<span class="chip">${R.esc(GENRE_LABEL[g] || g)}</span>`).join("")}</div>
          ${eps.length ? `<div class="sec-head"><h2>Episode Terbaru</h2><a href="#/anime/${encodeURIComponent(slug)}?t=episode">Semua ${I.chev}</a></div><div id="dEps" data-last="10">${episodeGrid(eps.slice(-10), hist && hist.episodeSlug)}</div>` : ""}`;
        const sb = document.getElementById("synBtn"), sy = document.getElementById("syn");
        sb.addEventListener("click", () => { const open = sy.classList.toggle("clamp") === false; sb.classList.toggle("open", open); sb.firstChild.textContent = open ? "Ringkas " : "Lihat Selengkapnya "; });
      }
      shown.update = (next) => { // kemas kini senarai episod sahaja (skrol & tab kekal)
        eps = next.episodes || [];
        const p = document.getElementById("dPlay"), g = document.getElementById("dEps");
        if (p) p.innerHTML = playLabel(eps);
        if (g) g.innerHTML = episodeGrid(g.dataset.last ? eps.slice(-10) : eps, hist && hist.episodeSlug);
      };
      done();
    };
    const apply = (d) => {
      if (my !== nav || !d) return;
      if (!shown || !document.getElementById("dPlay") || (!(shown.episodes || []).length && d.episodes.length)) return paint(d);
      if (epSig(d) !== epSig(shown)) { shown.update(d); d.update = shown.update; shown = d; }
    };
    if (cached) paint(cached); else app.innerHTML = R.loading("Memuat detail…");
    try {
      const d = await fullDetail(slug);
      if (my !== nav) return;
      apply(d);
      apply(await upgradeDetail(slug, d));
    } catch (e) { if (my !== nav || shown || quietRetry(e)) return; app.innerHTML = R.pageHead("Detail") + R.error(e.message); }
  }
  function episodeGrid(eps, curSlug, cls = "") {
    if (!eps.length) return R.empty("Belum ada episode yang tayang.");
    const seenSet = new Set(S.seenList());
    const wasSeen = (e) => seenSet.has(e.slug) || (e.alts || []).some((a) => seenSet.has(a));
    return `<div class="ep-nums ${cls}">${eps.map((e) => `<a href="#/watch/${encodeURIComponent(e.slug)}" class="${sameEp(e, curSlug) ? "on" : ""}${wasSeen(e) ? " seen" : ""}${e.synth ? " syn" : ""}" title="${R.esc(e.synth ? "Dijana dari pola — mungkin belum tersedia di sumber" : (e.date || ""))}">${R.esc(e.episode ?? "")}</a>`).join("")}</div>`;
  }
  // v55: komentar — penapis Top Comment / Terbaru; Developer = dua lencana (Lv. MAX + ✓ Developer)
  let cmtSort = "top";
  const LV_DEV = `<span class="lv-badge dev">Lv. MAX</span>${DEV_BADGE}`;
  const lvBadge = (c) => (c.role === "dev" ? LV_DEV : `<span class="lv-badge">Lv. ${c.lv || 1}</span>`);
  const rankOf = (c) => (c.role === "dev" ? "👑 Maharaja" : [[500, "Immortal"], [100, "Legenda"], [50, "Master"], [10, "Pendekar"], [0, "Pemula"]].find((r) => (c.lv || 1) >= r[0])[1]);
  const HEART = `<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.3-9.4C1.5 8 3.7 4.5 7 4.5c2 0 3.4 1 5 3 1.6-2 3-3 5-3 3.3 0 5.5 3.5 4.3 7.1C19.5 16.4 12 21 12 21z"/></svg>`;
  function ago(t) {
    const m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return "baru saja";
    if (m < 60) return m + " mnt lalu";
    const h = Math.floor(m / 60);
    if (h < 24) return h + " jam lalu";
    const d = Math.floor(h / 24);
    return d < 30 ? d + " hari lalu" : new Date(t).toLocaleDateString("id-ID");
  }
  function commentsHtml(slug) {
    const raw = S.comments(slug);
    const list = raw.slice().sort(cmtSort === "top"
      ? (a, b) => (b.likes || 0) - (a.likes || 0) || (b.role === "dev") - (a.role === "dev") || b.t - a.t
      : (a, b) => b.t - a.t);
    const item = (c) => `
      <div class="cmt">
        <span class="av${c.role === "dev" ? " dev" : ""}">${R.esc(c.name.charAt(0).toUpperCase())}</span>
        <div class="cmt-main">
          <div class="cmt-top"><b>${R.esc(c.name)}</b>${c.id ? `<small class="cmt-id">#${R.esc(c.id)}</small>` : ""}<time>${ago(c.t)}</time></div>
          <div class="cmt-lv">${c.role === "dev" ? DEV_BADGE : ""}${c.role === "dev" ? `<span class="lv-badge dev">Lv. MAX</span>` : lvBadge(c)}</div>
          <p>${R.esc(c.text)}</p>
          <div class="cmt-act"><button type="button" class="like${c.liked ? " on" : ""}" data-t="${c.t}" aria-label="Suka">${HEART}<span>${c.likes || ""}</span></button>${c.ep ? `<span class="cmt-ep">Ep ${R.esc(c.ep)}</span>` : ""}<span class="cmt-rank${c.role === "dev" ? " dev" : ""}">${rankOf(c)}</span></div>
        </div>
      </div>`;
    return `
      <div class="cmt-head">
        <h2>Komentar <small>${raw.length}</small></h2>
        <div class="cmt-sort" role="tablist"><button type="button" data-s="top" class="${cmtSort === "top" ? "on" : ""}">Top Comment</button><button type="button" data-s="new" class="${cmtSort === "new" ? "on" : ""}">Terbaru</button></div>
      </div>
      <form class="cmt-form" id="cmtForm"><input id="cmtIn" maxlength="300" placeholder="Tulis komentar…" autocomplete="off"><button class="btn btn-red" type="submit">Kirim</button></form>
      <div class="cmts">${list.length ? list.map(item).join("") : `<p class="muted">Belum ada komentar. Jadi yang pertama!</p>`}</div>`;
  }
  async function syncComments(slug, box, epNo) {
    try {
      const j = await Auth.call("comments?slug=" + encodeURIComponent(slug));
      if (!box.isConnected) return;
      localStorage.setItem("dongrun:comments:" + slug, JSON.stringify(j.list));
      const typed = box.querySelector("#cmtIn")?.value || "";
      box.innerHTML = commentsHtml(slug); bindComments(slug, box, epNo, true);
      box.querySelector("#cmtIn").value = typed;
    } catch (_) {}
  }
  function bindComments(slug, box, epNo, synced) {
    if (!synced) syncComments(slug, box, epNo);
    const redraw = (keep) => { box.innerHTML = commentsHtml(slug); bindComments(slug, box, epNo); if (keep) box.querySelector("#cmtIn").value = keep; };
    const typed = () => box.querySelector("#cmtIn").value;
    box.querySelector("#cmtForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = typed().trim();
      if (!v) return;
      if (!Auth.user()) return toast("Masuk dulu untuk komen");
      Auth.call("comments", { slug, text: v, ep: String(epNo || "") }).then(() => syncComments(slug, box, epNo)).catch((err) => toast(err.message));
      S.addComment(slug, v, epNo);
      cmtSort = "new"; // komentar baru langsung kelihatan di atas
      redraw();
    });
    box.querySelector(".cmt-sort").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-s]");
      if (!b || b.dataset.s === cmtSort) return;
      cmtSort = b.dataset.s; redraw(typed());
    });
    box.querySelector(".cmts").addEventListener("click", (e) => {
      const b = e.target.closest("button.like");
      if (!b) return;
      if (!Auth.user()) return toast("Masuk dulu untuk suka komen");
      Auth.call("like", { slug, t: +b.dataset.t }).catch((err) => toast(err.message));
      S.likeComment(slug, +b.dataset.t);
      redraw(typed());
    });
  }

  // ---------- WATCH ----------
  async function viewWatch(epSlug, opt = {}) {
    const my = nav;
    setTab(""); mode("bare");
    // v76: tukar episode dalam skrin tonton yang sama → skip skrin kosong "Menyiapkan pemutar…";
    // skrin/video episode SEBELUM ini kekal kelihatan (dan terus main) sementara episode baru dimuat di latar,
    // lalu bertukar terus ke pemain baru sebaik data sedia — bukan tunggu skrin kosong dulu.
    const fast = !!(opt.fast && document.querySelector(".player-top"));
    if (fast) epBar(true); else app.innerHTML = R.loading("Menyiapkan pemutar…");
    try {
      const ep = await API.episode(epSlug);
      if (my !== nav) return;
      const seriesSlug = ownerOf(epSlug) || (ep.series && ep.series.slug);
      let sd = null;
      if (seriesSlug) {
        const c = detGet(seriesSlug);
        if (c && (c.episodes || []).some((e) => sameEp(e, epSlug))) { sd = c; fullDetail(seriesSlug, { bg: true }).catch(() => {}); } // cache → terus tayang
        else { try { sd = await fullDetail(seriesSlug); } catch (_) {} }
      }
      if (my !== nav) return;
      let sorted = sortEps((sd && sd.episodes) || []);
      const idx = sorted.findIndex((e) => sameEp(e, epSlug));
      const cur = idx >= 0 ? sorted[idx] : null;
      const epNo = (cur && cur.episode) ?? (/^\d+(\.\d+)?$/.test(String(ep.episode ?? "").trim()) ? String(parseFloat(ep.episode)) : ep.episode) ?? "";
      let next = idx >= 0 ? sorted.slice(idx + 1, idx + 6) : [];
      let prev = idx > 0 ? sorted[idx - 1] : null;
      let order = "old";
      try { if (localStorage.getItem("dr:eporder") === "new") order = "new"; } catch (_) {}
      const epList = () => (sorted.length ? episodeGrid(order === "new" ? sorted.slice().reverse() : sorted, epSlug, "round") : R.empty("Daftar episode tidak tersedia."));
      const navHtml = () => `
            ${prev ? `<a class="w-step" href="#/watch/${encodeURIComponent(prev.slug)}">${I.back}<span>Ep ${R.esc(prev.episode)}</span></a>` : `<span class="w-step off">${I.back}<span>Sebelumnya</span></span>`}
            <button type="button" class="w-step" id="fsBtn">${ICO.fs}<span>Layar Penuh</span></button>
            ${next[0] ? `<a class="w-step go" href="#/watch/${encodeURIComponent(next[0].slug)}"><span>Next Ep</span>${I.chev}</a>` : `<span class="w-step off"><span>Next Ep</span>${I.chev}</span>`}`;
      const image = R.imgOf(sd) || R.imgOf(ep.series);

      // servers: primary stream + alternates (if API gives them)
      const servers = [];
      const add = (url) => {
        url = Sanka.fixStream(R.fixUrl(url)); if (!url) return;
        const d = Sanka.unwrapDirect(url); // v40: embed yang membawa fail .mp4/.m3u8 → fail itu juga jadi server (pemain DongRun)
        [d, url].forEach((u) => { if (u && !servers.some((s) => s.url === u)) servers.push({ url: u }); });
      };
      add(ep.stream && ep.stream.url);
      add(ep.source && ep.source.player);
      [].concat(ep.servers || ep.mirrors || []).forEach((s) => typeof s === "string" ? add(s) : add(s.url || s.embed));
      (ep.players || []).forEach((u) => add(u));
      // server bawaan Anichin menolak (403) dimuat dalam iframe → tak guna dicuba; tawarkan tab baru. Ubah regex kalau host-nya lain.
      const BLOCKED_EMBED = /anichin|nunadrama|desustream/i; // host yang menolak (403) dimuat di iframe; tambah nama host lain dipisah "|"
      const hostOf = (u) => { try { return new URL(u, location.href).hostname; } catch (_) { return ""; } };
      const isBlocked = (u) => !DongRunPlayer.isDirect(u) && BLOCKED_EMBED.test(hostOf(u));
      const onlyBlocked = () => servers.length > 0 && servers.every((s) => isBlocked(s.url));
      if (!servers.length && quietRetry({}, { max: 1, wait: 2500 })) return; // v59: tiada sumber sama sekali → cuba ambil semula sekali sebelum menunjuk ralat
      servers.sort((x, y) => Sanka.rankStream(x.url) - Sanka.rankStream(y.url)); // fail langsung → embed yang dikenal → lain-lain → yang menolak iframe (desustream dll.) paling belakang; stabil
      const withApi = (u) => (/dailymotion\.com/.test(u) && !/api=/.test(u) ? u + (u.includes("?") ? "&" : "?") + "api=postMessage" : u);
      // v76: label server dipermudah — tiada lagi nama sumber/jenama ("ArtPlayer", "DONGRUN Server N") yang terdedah ke pengguna.
      // Slot pertama (server utama / custom) sentiasa dipanggil "DR"; selebihnya sekadar nombor polos 1, 2, 3, …
      // v79: nama "DR 1, DR 2, DR 3…". Nama TETAP melekat pada URL-nya sebaik ada percubaan gagal / pengguna memilih sendiri,
      // supaya urutan senarai berubah (yang gagal ke belakang, server baharu naik) tidak lagi menukar "DR 1" ke server lain.
      // Sebelum itu (belum ada yang dimainkan/gagal) nama mengikut kedudukan, jadi senarai selalu DR 1, DR 2, DR 3 berurutan.
      const labelOf = new Map(), badUrls = new Set(); let frozen = false;
      const relabel = () => {
        if (!frozen) { labelOf.clear(); servers.forEach((s, i) => labelOf.set(s.url, i + 1)); return; }
        let n = Math.max(0, ...labelOf.values());
        servers.forEach((s) => { if (!labelOf.has(s.url)) labelOf.set(s.url, ++n); });
      };
      const srvName = (i) => { if (!labelOf.size || (servers[i] && !labelOf.has(servers[i].url))) relabel(); return "DR " + ((servers[i] && labelOf.get(servers[i].url)) || i + 1); };
      const qOf = (u) => { const m = String(u).match(/(?:^|[^\d])(2160|1440|1080|720|480|360)p?(?:[^\d]|$)/); return m ? m[1] + "p" : ""; };
      const srvOpts = () => { relabel(); return servers.map((s, i) => `<option value="${i}">${srvName(i)}${qOf(s.url) ? " • " + qOf(s.url) : ""}${badUrls.has(s.url) ? " ✕" : ""}</option>`).join(""); };
      const syncSrv = () => { const sel = document.getElementById("srvSel"), l = document.getElementById("srvLbl"); if (!sel || !l) return; const i = +sel.value || 0, q = servers[i] ? qOf(servers[i].url) : ""; l.textContent = srvName(i) + (q ? " • " + q : ""); };

      if (seriesSlug && sd) S.addHistory({ slug: seriesSlug, title: sd.title, image, episode: epNo, episodeSlug: epSlug });

      const title = Sanka.noDup((sd && sd.title) || ep.title || "");
      const synopsis = sd ? Sanka.cleanSynopsis(sd.synopsis, sd.title) : "";
      const dlList = (ep.downloads || []).filter((d) => d && d.url);
      const ICO = {
        srv: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/></svg>`,
        dl: `<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>`,
        flag: `<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>`,
        fs: `<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`,
      };

      if (fast) killPlayer(); // pemain episode lama dimatikan tepat sebelum ditukar — bukan serta-merta lepas ditekan
      epBar(false);
      app.innerHTML = `
        <div class="player-top">
          <div class="player" id="player">
            ${servers.length ? "" : R.error("Sumber video tidak tersedia untuk episode ini.")}
            <button class="icon-btn glass p-back" onclick="history.length>1?history.back():(location.hash='#/')" aria-label="Kembali">${I.back}</button>
          </div>
        </div>
        <div class="w-body">
          <h1>${R.esc(title)}</h1>
          <p class="w-ep"><b>Episode ${R.esc(epNo)}</b></p>
          ${synopsis ? `<p class="w-syn clamp" id="wSyn">${R.esc(synopsis)}</p>${synopsis.length > 110 ? `<button type="button" class="w-more" id="wSynBtn">Baca semua</button>` : ""}` : ""}

          <div class="w-acts">
            <label class="w-pill srv">${ICO.srv}<span id="srvLbl">Server 1</span>${I.down}<select id="srvSel" aria-label="Server dan kualitas">${srvOpts()}</select></label>
            <button type="button" class="w-pill" id="dlBtn">${ICO.dl}<span>Download</span></button>
            <button type="button" class="w-pill" id="repBtn">${ICO.flag}<span>Report</span></button>
          </div>
          <p class="muted w-hint">Video tidak jalan? Pilih server lain, atau <a class="lnk" id="openSrc" target="_blank" rel="noopener" href="${R.esc(servers[0] ? servers[0].url : "#")}" ${servers.length ? "" : "hidden"}>buka pemutar di tab baru</a>.</p>

          <div class="w-nav3" id="wNav">${navHtml()}</div>
          <div class="toggle-row card-row"><span><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/></svg>Auto Next Episode</span><label class="sw"><input type="checkbox" id="autoNext" ${S.autoNext() ? "checked" : ""}><i></i></label></div>

          <div class="sec-head w-sec"><h2>Episode</h2>${seriesSlug ? `<a href="#/anime/${encodeURIComponent(seriesSlug)}">Detail siri ${I.chev}</a>` : ""}</div>
          <div class="ep-order" id="wOrder" role="group" aria-label="Susunan episode">${[["old", "Terlama"], ["new", "Terbaru"]].map(([k, l]) => `<button type="button" data-o="${k}" class="${k === order ? "on" : ""}" aria-pressed="${k === order}">${l}</button>`).join("")}</div>
          <div id="wEps">${epList()}</div>

          <div class="w-cmt" id="wCmt"></div>
          <div id="wSimilar" class="w-similar"></div>
        </div>`;

      // daftar episode mendatar: bawa episod yang sedang ditonton ke tengah
      const epsBox = document.getElementById("wEps");
      const showEps = () => { // bawa episod semasa ke tengah
        epsBox.innerHTML = epList();
        const row = epsBox.querySelector(".ep-nums"), cur = epsBox.querySelector(".on");
        if (!row) return;
        row.scrollLeft = cur ? Math.max(0, cur.offsetLeft - (row.clientWidth - cur.offsetWidth) / 2) : 0;
      };
      showEps();
      document.getElementById("wOrder").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-o]");
        if (!b || b.dataset.o === order) return;
        order = b.dataset.o;
        try { localStorage.setItem("dr:eporder", order); } catch (_) {}
        document.querySelectorAll("#wOrder button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
        showEps();
      });
      // sumber kembar melengkapkan episod pudar tanpa melengahkan pemutar
      if (seriesSlug && sd) upgradeDetail(seriesSlug, sd).then((d) => {
        if (!d || my !== nav) return;
        sorted = sortEps(d.episodes);
        const i = sorted.findIndex((e) => sameEp(e, epSlug));
        if (i >= 0) { next = sorted.slice(i + 1, i + 6); prev = i > 0 ? sorted[i - 1] : null; document.getElementById("wNav").innerHTML = navHtml(); }
        showEps();
      });
      // Rekomendasi Serupa: hanya dimuat bila pengguna menghampiri bahagian bawah
      const simBox = document.getElementById("wSimilar");
      const loadSimilar = () => API.similar(seriesSlug || epSlug, title, sd && sd.genres).then((list) => {
        if (my !== nav || !list.length) return;
        simBox.innerHTML = R.sectionHead("Rekomendasi Serupa", "") + R.grid(list);
        R.hydrate(simBox);
      }).catch(() => {});
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); if (my === nav) loadSimilar(); } }, { rootMargin: "600px" });
        io.observe(simBox);
      } else loadSimilar();
      setSeo({ title: `Nonton ${title} Episode ${epNo} Sub Indo — DongRun`, desc: `Streaming ${title} episode ${epNo} subtitle Indonesia di DongRun.`, image, path: seriesSlug ? "/anime/" + encodeURIComponent(seriesSlug) : "/" });
      const synBtn = document.getElementById("wSynBtn");
      if (synBtn) synBtn.addEventListener("click", () => { const open = document.getElementById("wSyn").classList.toggle("clamp") === false; synBtn.textContent = open ? "Ringkas" : "Baca semua"; });
      const cBox = document.getElementById("wCmt");
      cBox.innerHTML = commentsHtml(seriesSlug || epSlug);
      bindComments(seriesSlug || epSlug, cBox, epNo);

      // lembar bawah (download / report)
      const openSheet = (ttl, inner) => {
        const old = document.getElementById("sheet"); if (old) old.remove();
        const el = document.createElement("div");
        el.id = "sheet"; el.className = "sheet-bg";
        el.innerHTML = `<div class="sheet" role="dialog" aria-label="${R.esc(ttl)}"><h3>${R.esc(ttl)}</h3>${inner}</div>`;
        el.addEventListener("click", (e) => { if (e.target === el) el.remove(); });
        document.body.appendChild(el);
        return el;
      };
      // v49 — Download: fail langsung (.mp4 / Odcdn) diunduh terus lewat proxy /api/dl (tanpa tab baru); HLS (.m3u8) tak bisa jadi fail → dilewati
      // v51: /api/dl kini juga ada di Vercel (api/dl.js) → tanpa DR_PROXY dipakai same-origin; kalau fungsi tiada (hos lain) → fail dibuka di tab baru
      const dlBase = String(window.DR_PROXY || "").replace(/\/+$/, "");
      let dlProbe;
      const dlReady = () => dlProbe || (dlProbe = fetch(dlBase + "/api/dl?probe=1", { cache: "no-store" }).then((r) => r.status === 204).catch(() => false));
      const qNum = (v) => { const m = String(v || "").match(/(\d{3,4})\s*p?/); return m ? +m[1] : 0; };
      const dlCands = () => {
        const seen = new Set(), out = [];
        const add = (url, label, prov) => {
          url = R.fixUrl(url);
          if (!url || seen.has(url) || !Sanka.isDirect(url) || Sanka.isHlsUrl(url)) return;
          seen.add(url);
          const q = label || qOf(url);
          out.push({ url, q: qNum(q), label: q || "Video", prov: prov || "" });
        };
        dlList.forEach((d) => add(d.url, d.language || d.quality, d.provider));
        servers.forEach((s) => add(s.url, "", "Server"));
        return out.sort((x, y) => y.q - x.q);
      };
      const startDl = async (c) => {
        if (!(await dlReady())) { window.open(c.url, "_blank", "noopener"); toast("Fungsi muat turun belum ada di hos ini — fail dibuka di tab baru"); return; }
        const name = (title + " Episode " + epNo + (c.q ? " " + c.q + "p" : "")).trim() + ".mp4";
        const a = document.createElement("a");
        a.href = dlBase + "/api/dl?u=" + encodeURIComponent(c.url) + "&n=" + encodeURIComponent(name);
        a.download = name; a.rel = "noopener"; a.style.display = "none";
        document.body.appendChild(a); a.click(); a.remove();
        toast("Muat turun dimulakan… lihat notifikasi / folder Download");
      };
      document.getElementById("dlBtn").addEventListener("click", () => {
        const c = dlCands();
        const others = dlList.filter((d) => !Sanka.isDirect(d.url));
        if (c.length === 1 && !others.length) return startDl(c[0]);
        if (!c.length && !others.length) return toast("Link download belum tersedia untuk episode ini");
        const el = openSheet("Download Episode " + epNo,
          (c.length ? `<small class="dl-note">Muat turun terus ke peranti</small>${c.map((x, i) => `<button type="button" class="dl-opt" data-i="${i}"><span>${R.esc(x.label)}${x.prov ? " • " + R.esc(x.prov) : ""}</span><em>MP4</em></button>`).join("")}` : `<small class="dl-note">Tiada fail langsung untuk episode ini — hanya link situs luar.</small>`) +
          (others.length ? `<small class="dl-note">Link lain (buka tab baru)</small><div class="dl-btns">${others.map((d) => `<a class="dl" href="${R.esc(d.url)}" target="_blank" rel="noopener noreferrer">${R.esc(d.provider || "Link")}${d.language ? " · " + R.esc(d.language) : ""}</a>`).join("")}</div>` : ""));
        el.addEventListener("click", (e) => { const b = e.target.closest("button.dl-opt"); if (!b) return; el.remove(); startDl(c[+b.dataset.i]); });
      });
      document.getElementById("repBtn").addEventListener("click", () => {
        sheet("Laporkan masalah", [{ v: "Video tidak jalan", l: "Video tidak jalan" }, { v: "Subtitle salah / hilang", l: "Subtitle salah / hilang" }, { v: "Episode salah", l: "Episode salah" }, { v: "Lainnya", l: "Lainnya" }], "", (why) => {
          S.addReport({ ep: epSlug, series: seriesSlug || "", why });
          toast("Laporan dicatat. Makasih!");
        });
      });

      const playerBox = document.getElementById("player");
      const goEp = (e) => { location.hash = `#/watch/${encodeURIComponent(e.slug)}`; };
      const goNext = () => { if (next[0]) { toast("Lanjut ke Episode " + next[0].episode); goEp(next[0]); } };
      // v59: semua server gagal → kad "Coba lagi" (kosongkan senarai gagal & mula dari Server 1), bukan sekadar toast
      const allFailed = () => {
        killPlayer(); playerBox.querySelector(".p-blocked")?.remove(); playerBox.classList.remove("is-art");
        const bx = document.createElement("div"); bx.className = "p-blocked";
        bx.innerHTML = `<b>Video belum bisa diputar</b><span>Server sedang sibuk. Coba lagi — biasanya berhasil setelah beberapa detik.</span><button type="button" class="btn btn-red p-open">Coba lagi</button>${servers[0] ? `<a class="p-try" target="_blank" rel="noopener" href="${R.esc(servers[0].url)}">Buka di Tab Baru</a>` : ""}`;
        bx.querySelector(".p-open").onclick = () => { failed.clear(); badUrls.clear(); bx.remove(); const sel = document.getElementById("srvSel"); if (sel) sel.value = "0"; syncSrv(); if (servers[0]) setSource(servers[0].url); };
        playerBox.appendChild(bx);
      };
      const failover = (url, id) => {
        if (mini) return closeMini();
        if (id !== nav2) return;
        failed.add(url); // v57: pindah senyap, cuba setiap server sekali
        try { Object.keys(localStorage).filter((k) => k.startsWith("dr:rs:") && JSON.parse(localStorage.getItem(k) || "{}").u === url).forEach((k) => localStorage.removeItem(k)); } catch (_) {} // v89: link mati jangan dipakai lagi
        frozen = true; badUrls.add(url); // v79: kunci nama server supaya "DR N" yang gagal tidak berpindah ke server lain
        // v81: mesej "Server DR N gagal … Cek sebab · Salin" dibuang — pindah ke server seterusnya secara senyap
        // v91: bila gagal, cuba server berlabel HD (720p/1080p) dulu, baru ikut urutan biasa
        const hd = (u) => { const n = parseInt(qOf(u), 10) || 0; return n >= 720 ? n : 0; };
        const next1 = servers.filter((s) => !failed.has(s.url)).sort((a, b) => hd(b.url) - hd(a.url))[0];
        const ni = next1 ? servers.indexOf(next1) : -1;
        if (ni < 0) return allFailed();
        const sel = document.getElementById("srvSel"); if (sel) { sel.innerHTML = srvOpts(); sel.value = String(ni); } // v79: tanda ✕ pada yang gagal
        syncSrv(); trackSwitch(servers[ni].url); setSource(servers[ni].url);
      };
      // sumber langsung (.m3u8/.mp4) → pemain custom; selain itu (embed) → iframe
      const setSource = (url) => {
        curUrl = url;
        killPlayer();
        playerBox.querySelector("iframe")?.remove();
        playerBox.querySelector(".state")?.remove();
        playerBox.querySelector(".p-blocked")?.remove();
        playerBox.classList.remove("is-art");
        const o = document.getElementById("openSrc"); if (o) { o.href = url; o.hidden = false; }
        if (DongRunPlayer.isDirect(url) || Sanka.isVK(url)) {
          playerBox.classList.add("is-art");
          const id = ++nav2;
          DongRunPlayer.mount(playerBox, {
            url, engine: Sanka.isVK(url) ? "vk" : undefined, title, episode: epNo, hasPrev: !!prev, hasNext: !!next[0],
            onPrev: () => prev && goEp(prev), onNext: () => next[0] && goEp(next[0]),
            onEnded: () => { if (mini) return; if (S.autoNext() && next[0]) goNext(); },
            onBack: () => (history.length > 1 ? history.back() : (location.hash = "#/")),
            onError: () => failover(url, id),
          }).then((pl) => { if (id !== nav2 || my !== nav) pl.destroy(); else {
              livePlayer = pl; playingHash = location.hash;
              { const cfg = S.settings(); if (cfg.skipIntro && !(resume && resume.hash === location.hash)) { const v = pl.art.video, to = +cfg.introSec || 85, go = () => { if (v.currentTime < 1 && (v.duration || 0) > to + 120) v.currentTime = to; }; if (v.readyState) go(); else v.addEventListener("loadedmetadata", go, { once: true }); } } // v62
              if (resume && resume.hash === location.hash) { const t = resume.t, v = pl.art.video; resume = null; const go = () => { v.currentTime = t; }; if (v.readyState) go(); else v.addEventListener("loadedmetadata", go, { once: true }); }
            } })
            .catch(() => failover(url, id)); // v59: pemain gagal dimuat → server berikutnya (iframe) / kad Coba lagi
          return;
        }
        if (onlyBlocked() && isBlocked(url) && !setSource.force) {
          const bx = document.createElement("div");
          bx.className = "p-blocked";
          bx.innerHTML = `<b>Server ini tidak bisa diputar di sini</b><span>Sumbernya memblokir pemutar tertanam (403).</span><a class="btn btn-red p-open" target="_blank" rel="noopener" href="${R.esc(url)}">Buka di Tab Baru</a><button type="button" class="p-try">Coba putar di sini</button>`;
          bx.querySelector(".p-try").onclick = () => { setSource.force = true; setSource(url); setSource.force = false; };
          playerBox.appendChild(bx);
          return;
        }
        const fr = document.createElement("iframe");
        fr.id = "frame"; fr.setAttribute("sandbox", SANDBOX);
        fr.allow = "autoplay; fullscreen; picture-in-picture"; fr.allowFullscreen = true; fr.referrerPolicy = "strict-origin-when-cross-origin";
        fr.src = withApi(url);
        playerBox.prepend(fr);
      };
      const failed = new Set();
      let picked = false, curUrl = "";
      let nav2 = 0; // token supaya mount lama yang telat tidak menimpa yang baru
      // v60: sumber kembar diminta serentak. Kalau sumber utama tiada fail langsung, tunggu sekejap (maks 2.5s)
      // supaya ArtPlayer terus jadi Server 1, bukan iframe dahulu kemudian bertukar.
      // v63: embed (iframe) → minta /api/resolve cari fail langsung (.m3u8/.mp4); berjaya → naik jadi Server ArtPlayer, gagal → kekal iframe
      const RBASE = String(window.DR_PROXY || "").replace(/\/+$/, "");
      // v96: resolver KEDUA (Cloudflare Worker, worker/resolve-worker.js) — jalan dari edge berbeza
      // daripada Vercel, dicuba bila RBASE gagal/tiada hasil. Isi window.DR_PROXY2 selepas deploy
      // (lihat nota atas worker/resolve-worker.js). Kosong/tak diisi → langkau senyap, tiada kesan.
      const RBASE2 = String(window.DR_PROXY2 || "").replace(/\/+$/, "");
      // v75: dulu host yang menolak iframe (anichin/nunadrama/desustream) DIKECUALIKAN dari /api/resolve —
      // padahal /api/resolve mengambil halaman dari SERVER (bukan iframe di browser pengguna), jadi sekatan
      // 403 iframe itu tidak berlaku untuknya. Akibatnya judul yang semua servernya dari host itu (co. Supreme
      // God Emperor) tidak pernah dicuba sama sekali → terus kena kad "tidak bisa diputar di sini". Sekarang
      // host begitu TETAP dicuba lewat resolve; kalau berjaya dapat fail .m3u8/.mp4 langsung, ArtPlayer main
      // terus dan kad blokir itu tidak muncul sama sekali.
      // v83: hasil resolve disimpan 20 minit di peranti → episod yang pernah dibuka terus dapat fail langsung (tanpa tunggu server)
      const resolveOne = (embed) => {
        const ck = "dr:rs:" + embed;
        const markVK = (x) => { (window.DR_VK = window.DR_VK || {})[x] = 1; try { (window.DR_VK)[Sanka.fixStream(R.fixUrl(x))] = 1; } catch (_) {} };
        try { const c = JSON.parse(localStorage.getItem(ck) || "null"); if (c && c.u && Date.now() - c.t < 20 * 60 * 1000) { (window.DR_REFS = window.DR_REFS || {})[c.u] = c.r || ""; if (c.v === "vk") markVK(c.u); return Promise.resolve(c.u); } } catch (_) {}
        const ask = (url) => fetch(url, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const qs = "?u=" + encodeURIComponent(embed);
        // v96: RBASE (Vercel) dulu; kosong/gagal/tiada video → RBASE2 (Cloudflare Worker, worker/resolve-worker.js) sebagai edge kedua
        const p = RBASE ? ask(RBASE + "/api/resolve" + qs).then((j) => (j && j.ok && j.url ? j : RBASE2 ? ask(RBASE2 + "/" + qs) : null)) : RBASE2 ? ask(RBASE2 + "/" + qs) : Promise.resolve(null);
        return p.then((j) => { if (j && j.ok && j.url) { (window.DR_REFS = window.DR_REFS || {})[j.url] = j.ref || ""; if (j.via === "vk") markVK(j.url); try { localStorage.setItem(ck, JSON.stringify({ u: j.url, r: j.ref || "", v: j.via || "", t: Date.now() })); } catch (_) {} return j.url; } return null; });
      };
      const resolveEach = servers.filter((x) => !DongRunPlayer.isDirect(x.url)).slice(0, 5).map((x) => resolveOne(x.url));
      const resolveP = Promise.all(resolveEach).then((l) => l.filter(Boolean));
      // v83: fail langsung dari /api/resolve naik SERTA-MERTA bila siap — tak lagi menunggu pencarian sumber kembar (boleh sampai >10s)
      const normU = (arr) => [...new Set((arr || []).map((u) => Sanka.fixStream(R.fixUrl(u))).filter(Boolean))];
      const resolvedP = resolveP.then(normU).catch(() => []);
      const twinP = API.extraServers(epSlug, title, epNo).catch(() => []).then(normU).catch(() => []);
      // v61: terus buka server pertama (tiada skrin tunggu); fail langsung dari sumber kembar menyusul & naik taraf senyap di bawah
      // v85: tiada lagi tukar player di tengah jalan. Kalau server pertama cuma iframe, tunggu fail langsung (maks 4s) SEBELUM papar apa-apa.
      let holding = servers.length > 0 && !DongRunPlayer.isDirect(servers[0].url) && resolveEach.length > 0; // v95: VK pun ditunggu resolve dahulu (fail langsung VK → pemain DongRun penuh); gagal → iframe VK
      if (holding) document.getElementById("player").insertAdjacentHTML("afterbegin", R.loading("Menyediakan video…"));
      else if (servers.length) setSource(servers[0].url);
      // v54: belajar server mana yang jalan di peranti ini → host yang ditinggalkan <25 dtk dianggap gagal, yang dipilih manual dianggap baik
      let srcSince = Date.now();
      const trackSwitch = (toUrl) => { if (curUrl && curUrl !== toUrl && Date.now() - srcSince < 25000 && !DongRunPlayer.isDirect(curUrl)) Sanka.noteServer(curUrl, false); if (picked) Sanka.noteServer(toUrl, true); srcSince = Date.now(); };
      document.getElementById("srvSel").addEventListener("change", (e) => { picked = true; frozen = true; syncSrv(); const s = servers[+e.target.value]; if (s) { trackSwitch(s.url); setSource(s.url); } });
      document.getElementById("wNav").addEventListener("click", async (ev) => {
        if (!ev.target.closest("#fsBtn")) return;
        if (livePlayer) return livePlayer.toggleFs();
        const box = document.getElementById("player"), go = box.requestFullscreen || box.webkitRequestFullscreen;
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        const portrait = () => window.innerHeight > window.innerWidth;
        if (document.fullscreenElement === box || document.webkitFullscreenElement === box) { try { await exit.call(document); } catch (_) {} box.classList.remove("fr-rot"); try { screen.orientation.unlock(); } catch (_) {} return; }
        const fake = () => { // iPhone / pelayar tanpa Fullscreen API: putar dengan CSS
          box.classList.add("fr-fake", "fr-rot");
          const x = document.createElement("button"); x.className = "fr-x"; x.textContent = "✕";
          x.onclick = () => { box.classList.remove("fr-fake", "fr-rot"); x.remove(); };
          box.appendChild(x);
        };
        if (!go) return fake();
        try { await go.call(box, { navigationUI: "hide" }); } catch (_) { return fake(); }
        let locked = false;
        try { await screen.orientation.lock("landscape"); locked = true; } catch (_) {}
        // kunci ditolak / layar masih portrait → putar CSS 90° supaya video tetap melintang
        const check = () => { if (portrait() && (document.fullscreenElement === box || document.webkitFullscreenElement === box)) box.classList.add("fr-rot"); else box.classList.remove("fr-rot"); };
        setTimeout(check, locked ? 700 : 50);
        const onFs = () => { if (!(document.fullscreenElement === box || document.webkitFullscreenElement === box)) { box.classList.remove("fr-rot"); try { screen.orientation.unlock(); } catch (_) {} ["fullscreenchange", "webkitfullscreenchange"].forEach((n) => document.removeEventListener(n, onFs)); window.removeEventListener("resize", check); } };
        ["fullscreenchange", "webkitfullscreenchange"].forEach((n) => document.addEventListener(n, onFs));
        window.addEventListener("resize", check);
      });
      document.getElementById("autoNext").addEventListener("change", (e) => S.setAutoNext(e.target.checked));

      // auto-next: dengarkan event "ended" dari pemutar (jika embed mendukung)
      if (msgHandler) window.removeEventListener("message", msgHandler);
      syncLevel();
      msgHandler = (ev) => {
        const raw = typeof ev.data === "string" ? ev.data : JSON.stringify(ev.data || "");
        if (!/event=end|"event":"end|"event":"ended|video_end|event=ended/i.test(raw)) return;
        if (S.autoNext() && next[0]) goNext();
      };
      window.addEventListener("message", msgHandler);

      // pilih server yang benar-benar bisa diputar → jadi server utama "DR"; sisanya Server 2, 3, …
      const finalize = async (urls) => {
        const uniq = [...new Set(urls.map((u) => Sanka.fixStream(R.fixUrl(u))).filter(Boolean))];
        if (!uniq.length) return;
        const ok = await Promise.all(uniq.map(isPlayable));
        if (my !== nav) return;
        // v40: fail langsung tidak dibuang walau cek no-cors gagal (sering kena CORS/Referer padahal tetap boleh diputar) — dicuba dulu, gagal → server berikut
        let list = uniq.filter((u, i) => ok[i] || Sanka.isDirect(u));
        if (!list.length) list = uniq; // tidak ada yang terverifikasi → pertahankan semua
        servers.forEach((x) => { if (!list.includes(x.url)) list.push(x.url); }); // v83: server yang naik semasa pengesahan (fail langsung) jangan hilang
        list = list.map((u, i) => [u, i]).sort((x, y) => Sanka.rankStream(x[0]) - Sanka.rankStream(y[0]) || x[1] - y[1]).map((x) => x[0]); // yang menolak iframe di belakang
        list = [...list.filter((u) => !failed.has(u)), ...list.filter((u) => failed.has(u))]; // yang sudah gagal ke belakang
        const prevMain = curUrl || (servers[0] && servers[0].url);
        if (picked && prevMain) list = [...new Set([...servers.map((x) => x.url), ...list])]; // jangan ubah urutan pilihan pengguna
        const playing = picked ? (servers[+(document.getElementById("srvSel") || {}).value] || {}).url : (betterThanCurrent(list[0]) ? list[0] : curUrl);
        const chosen = Math.max(0, list.indexOf(playing));
        servers.length = 0;
        list.forEach((u) => servers.push({ url: u }));
        const sel = document.getElementById("srvSel");
        if (!sel) return; // halaman sudah berganti
        sel.innerHTML = srvOpts();
        sel.value = String(chosen);
        syncSrv();
        if (!picked && betterThanCurrent(servers[0].url)) setSource(servers[0].url);
      };
      // jangan ganggu tontonan: tukar sendiri hanya untuk naik taraf ke fail langsung atau keluar dari server yang tak boleh dimuat
      const betterThanCurrent = (u) => !holding && u !== curUrl && (!curUrl || (isBlocked(curUrl) && !isBlocked(u))); // v85: iframe yang sudah jalan tidak diganti
      syncSrv();
      // v55: tambah server dari sumber kembar (Anichin ↔ Donghub) tanpa melengahkan pemutar
      const applyFresh = (more) => {
        const sel = document.getElementById("srvSel");
        if (my !== nav || !sel) return;
        const fresh = more.filter((u) => !servers.some((s) => s.url === u));
        if (!fresh.length) return;
        if (!picked) { // v59: fail langsung dari sumber kembar pun naik jadi Server 1 (ArtPlayer); yang sudah gagal di belakang
          const all = [...servers.map((x) => x.url), ...fresh].map((u, i) => [u, i]).sort((x, y) => Sanka.rankStream(x[0]) - Sanka.rankStream(y[0]) || x[1] - y[1]).map((x) => x[0]);
          const ordered = [...all.filter((u) => !failed.has(u)), ...all.filter((u) => failed.has(u))];
          servers.length = 0; ordered.forEach((u) => servers.push({ url: u }));
          sel.innerHTML = srvOpts();
          if (betterThanCurrent(servers[0].url)) { sel.value = "0"; setSource(servers[0].url); }
          else sel.value = String(Math.max(0, servers.findIndex((s) => s.url === curUrl)));
          syncSrv();
          return;
        }
        const chosen = sel.value;
        fresh.forEach((u) => servers.push({ url: u }));
        sel.innerHTML = srvOpts(); sel.value = chosen; syncSrv();
      };
      const finalize_done = finalize(servers.map((x) => x.url)).catch(() => {});
      resolvedP.then(applyFresh).catch(() => {}); // v83: terus, tanpa tunggu finalize / sumber kembar
      twinP.then((m) => finalize_done.then(() => applyFresh(m))).catch(() => {});
      if (holding) {
        const firstDirect = Promise.any(resolveEach.map((p) => p.then((u) => u || Promise.reject()))).catch(() => null);
        const lead = Sanka.isVK(servers[0].url) ? resolveEach[0] : firstDirect; // server pertama VK → tunggu resolve VK itu sendiri (bukan hos lain)
        Promise.race([lead, sleep(Sanka.isVK(servers[0].url) ? 6000 : 4000)]).then((u) => {
          holding = false;
          if (my !== nav) return;
          if (u) applyFresh(normU([u]));
          if (!curUrl && servers[0]) { const sel = document.getElementById("srvSel"); if (sel) sel.value = "0"; syncSrv(); setSource(servers[0].url); }
        });
      }
      done();
    } catch (e) { if (my !== nav || quietRetry(e)) return; app.innerHTML = R.pageHead("Nonton") + R.error(e.message); }
  }

  // ---------- SCHEDULE ----------
  async function viewSchedule(params) {
    const my = nav;
    setTab("schedule"); mode("");
    const now = new Date();
    const todayIdx = (now.getDay() + 6) % 7; // Mon=0
    const sel = params.get("d") != null ? Math.min(6, Math.max(0, +params.get("d"))) : todayIdx;
    const monday = new Date(now); monday.setDate(now.getDate() - todayIdx);
    const src = params.get("s") === "donghua" ? "donghua" : "donghua", sq = src === "donghua" ? "&s=anime" : "";
    const srcChips = R.chips([{ label: "Donghua", key: "donghua" }, { label: "Anime", key: "donghua" }], (t) => t.key === src, (t) => `#/schedule?d=${sel}${t.key === "donghua" ? "&s=anime" : ""}`);
    const strip = DAY_SHORT.map((s, i) => { const dt = new Date(monday); dt.setDate(monday.getDate() + i); return `<a href="#/schedule?d=${i}${sq}" class="${i === sel ? "on" : ""}"><small>${s}</small><b>${String(dt.getDate()).padStart(2, "0")}</b></a>`; }).join("");
    app.innerHTML = `${R.pageHead("Jadwal Tayang", true, `<a class="icon-btn" href="#/schedule${sq ? "?s=anime" : ""}" aria-label="Hari ini">${I.calendar}</a>`)}${srcChips}<div class="week">${strip}</div><div id="sch">${R.loading("Memuat jadwal…")}</div>${src === "donghua" ? `<div id="upc"></div>` : ""}`;
    if (src === "donghua") { // v38: "Akan Tayang" pindah dari beranda ke sini (bawah daftar hari)
      API.list("upcoming", 1).then((up) => {
        if (my !== nav) return;
        const box = document.getElementById("upc"), list = API.dedupe(up || []);
        if (!box || !list.length) return;
        box.innerHTML = R.sectionHead("Akan Tayang", "#/browse/upcoming") + R.rail(list);
        R.hydrate(box);
      }).catch(() => {});
    }
    try {
      const data = await API.schedule(src);
      if (my !== nav) return;
      const items = ((data.schedule || data || {})[DAY_ORDER[sel]]) || [];
      const rem = S.reminders();
      document.getElementById("sch").innerHTML = `<p class="muted">${DAY_FULL[sel]} • ${items.length} judul</p>` + (items.length ? `<div class="sch-list">${items.map((it) => `
        <div class="sch-row">
          <a class="sch-link" href="#/anime/${encodeURIComponent(it.slug)}">
            <div class="thumb wide">${R.pic(it)}</div>
            <div class="row-info"><b>${R.esc(it.title)}</b><small>${R.esc(it.time || "—")} WIB${it.episode ? " • Ep " + R.esc(it.episode) : ""}</small></div>
          </a>
          <button class="bell${rem.includes(it.slug) ? " on" : ""}" data-slug="${R.esc(it.slug)}" aria-label="Ingatkan">${I.bell}</button>
        </div>`).join("")}</div>` : R.empty(data.liveFailed ? "Jadwal tambahan gagal dimuat (server lambat). Coba lagi nanti." : "Tidak ada jadwal di hari ini."));
      document.querySelectorAll(".bell").forEach((b) => b.addEventListener("click", () => {
        if (!S.settings().notif) { toast("Notifikasi dimatikan di Pengaturan"); return; }
        const on = S.toggleReminder(b.dataset.slug); b.classList.toggle("on", on); toast(on ? "Pengingat aktif" : "Pengingat dimatikan");
      }));
      done();
    } catch (e) { if (my !== nav) return; document.getElementById("sch").innerHTML = R.error(e.message); }
  }

  // ---------- WATCHLIST / HISTORY ----------
  function viewWatchlist(editing = false) {
    setTab("watchlist"); mode("");
    const list = S.watchlist();
    app.innerHTML = `
      <div class="page-head wl-head"><span class="wl-ico">${I.bookmark}</span><h1>Watchlist</h1>${list.length ? `<button class="icon-btn${editing ? " on" : ""}" id="wlTrash" aria-label="Hapus">${I.trash}</button>` : ""}</div>
      ${list.length ? `<div class="wl-grid${editing ? " edit" : ""}">${list.map((it) => `
        <div class="wcard">
          <a href="#/anime/${encodeURIComponent(it.slug)}"><div class="c-poster">${R.pic(it)}<div class="c-over"><span>${R.esc(it.title)}</span></div></div></a>
          <button class="wx" data-slug="${R.esc(it.slug)}" aria-label="Hapus ${R.esc(it.title)}">${I.close}</button>
        </div>`).join("")}</div>
        ${editing ? `<button class="btn btn-ghost wide" id="wlClear">Hapus Semua</button>` : ""}` : R.empty("Belum ada donghua di watchlist. Tekan ikon bookmark di halaman detail.")}`;
    const tr = document.getElementById("wlTrash");
    if (tr) tr.addEventListener("click", () => viewWatchlist(!editing));
    document.querySelectorAll(".wx").forEach((b) => b.addEventListener("click", () => {
      const it = list.find((x) => x.slug === b.dataset.slug);
      if (it) { S.toggleWatchlist(it); viewWatchlist(true); }
    }));
    const cl = document.getElementById("wlClear");
    if (cl) cl.addEventListener("click", () => { if (confirm("Hapus semua dari watchlist?")) { list.forEach((it) => S.toggleWatchlist(it)); viewWatchlist(false); } });
    done();
  }
  function viewHistory() {
    setTab("profile"); mode("");
    const list = S.history();
    app.innerHTML = `${R.pageHead("Riwayat Tontonan")}${list.length ? `<div class="wl-list">${list.map((h) => `
      <a class="wl-row sch-link" href="#/watch/${encodeURIComponent(h.episodeSlug)}"><div class="thumb">${R.pic({ image: h.image, slug: h.slug, title: h.title })}</div>
      <div class="row-info"><b>${R.esc(h.title)}</b><small>Episode ${R.esc(h.episode)}</small></div>${I.chev}</a>`).join("")}</div><button class="btn btn-ghost wide" id="clrH">Hapus Riwayat</button>` : R.empty("Belum ada riwayat tontonan.")}`;
    const c = document.getElementById("clrH");
    if (c) c.addEventListener("click", () => { if (confirm("Hapus semua riwayat?")) { S.clearHistory(); viewHistory(); } });
    done();
  }

  // ---------- PROFILE ----------
  const QUALITIES = [{ v: "auto", l: "Otomatis" }, { v: "1080p", l: "1080P" }, { v: "720p", l: "720P" }, { v: "480p", l: "480P" }, { v: "360p", l: "360P" }];
  const LANGS = [{ v: "ms", l: "Bahasa Melayu" }, { v: "id", l: "Bahasa Indonesia" }];
  const THEMES = [{ v: "dark", l: "Gelap" }, { v: "amoled", l: "Hitam AMOLED" }];
  const labelOf = (arr, v) => (arr.find((x) => x.v === v) || arr[0]).l;

  // Minit tontonan: hitung saat video diputar; pemutar iframe dihitung selama halaman nonton terbuka
  setInterval(() => {
    if (document.hidden || !location.hash.startsWith("#/watch/")) return;
    const v = document.querySelector("video");
    if (v ? !v.paused : document.querySelector("iframe")) S.addWatchSeconds(15);
  }, 15000);

  function applyTheme() { document.documentElement.dataset.theme = S.settings().theme || "dark"; }

  function sheet(title, opts, cur, pick) {
    const old = document.getElementById("sheet"); if (old) old.remove();
    const el = document.createElement("div");
    el.id = "sheet"; el.className = "sheet-bg";
    el.innerHTML = `<div class="sheet" role="dialog" aria-label="${R.esc(title)}"><h3>${R.esc(title)}</h3>${opts.map((o) => `<button data-v="${R.esc(o.v)}" class="${o.v === cur ? "on" : ""}"><span>${R.esc(o.l)}</span>${o.v === cur ? I.check : ""}</button>`).join("")}</div>`;
    el.addEventListener("click", (e) => {
      if (e.target === el) { el.remove(); return; }
      const b = e.target.closest("button[data-v]");
      if (b) { el.remove(); pick(b.dataset.v); }
    });
    document.body.appendChild(el);
  }
  function fileToDataUrl(file, w, h) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onerror = rej;
      r.onload = () => {
        const img = new Image();
        img.onerror = rej;
        img.onload = () => {
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          const k = Math.max(w / img.width, h / img.height), iw = img.width * k, ih = img.height * k;
          c.getContext("2d").drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
          res(c.toDataURL("image/jpeg", 0.82));
        };
        img.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  const shownName = (p) => (Auth.user() ? p.display || (Auth.isDev() ? "DONGRUNMU" : Auth.user().name) : p.name || "Tetamu");
  // v56: bingkai berornamen (SVG + animasi CSS), dibuka ikut Level; Developer buka semua
  const P = (d, fill, x = "") => `<path d="${d}" fill="${fill}" ${x}/>`;
  const ORB = (r, c, x) => `<circle cx="80" cy="80" r="${r}" fill="none" stroke="${c}" ${x}/>`;
  const mirror = (g, cls) => `<g class="${cls}">${g}</g><g transform="matrix(-1 0 0 1 160 0)"><g class="${cls}">${g}</g></g>`;
  const around = (n, g) => Array.from({ length: n }, (_, i) => `<g transform="rotate(${(360 / n) * i} 80 80)">${g}</g>`).join("");
  const FRAME_LIST = [
    ["Asas", 1, () => `<g class="fx-spin">${ORB(55, "#ff2a45", 'stroke-width="4" stroke-dasharray="60 27"')}</g>`],
    ["Bilah Perak", 10, () => `<g class="fx-spin">${around(6, P("M80 6L88 27 80 36 76 26Z", "#eef3fa") + P("M80 6L76 26 80 36 70 29Z", "#8593a8"))}</g>${ORB(55, "#c9d3e3", 'stroke-width="4"')}`],
    ["Lingkaran Rune", 50, () => `<g class="fx-spin">${ORB(66, "#8d6bff", 'stroke-width="1.5"')}${around(8, P("M80 8L85 14 80 20 75 14ZM80 11V23M76 20L84 23", "#1b1140", 'stroke="#c7b5ff" stroke-width="1.5"'))}</g><g class="fx-rev">${ORB(58, "#5ee7ff", 'stroke-width="3" stroke-dasharray="3 9 14 9"')}</g>`],
    ["Sayap Api", 100, () => mirror(P("M32 112C6 100 0 70 6 30 12 48 18 52 25 54 18 40 20 26 27 14 28 34 36 42 42 46 27 66 24 90 32 112Z", "#ff3d14") + P("M31 102C15 88 13 72 14 52 21 66 26 68 31 68 27 80 27 90 31 102Z", "#ffc21f"), "fx-flap") + ORB(55, "#ff7a18", 'stroke-width="4"')],
    ["Tanduk Naga", 500, () => mirror(P("M42 42C16 38 8 20 15 3 20 19 34 22 56 29Z", "#19c98a", 'stroke="#c8ffe8" stroke-width="1.5"') + P("M29 66L9 61 26 80ZM27 92L8 98 31 107Z", "#0c8f63"), "fx-breathe") + ORB(55, "#19c98a", 'stroke-width="5" stroke-dasharray="11 3"') + P("M70 134L80 154 90 134 80 140Z", "#19c98a")],
    ["Mahkota Developer", Infinity, () => `<g class="fx-spin">${around(12, P("M80 9L83 21 80 27 77 21Z", "#ffd45a"))}</g>${mirror(P("M29 100C10 92 5 72 9 54 17 68 24 71 30 73 25 82 25 90 29 100Z", "#d80f2a", 'stroke="#ffd45a" stroke-width="2"'), "fx-flap")}${ORB(56, "#ffd45a", 'stroke-width="5"')}${ORB(61, "#d80f2a", 'stroke-width="3"')}<g class="fx-float">${P("M52 30L49 3 66 16 80 0 94 16 111 3 108 30Q80 20 52 30Z", "#ffd45a", 'stroke="#8a5a00" stroke-width="2"')}${P("M80 10L86 18 80 25 74 18Z", "#e3102e")}</g>`],
  ];
  FRAME_LIST.push(
    ["Mahkota Kristal Ais", 200, () => `<g class="fx-spin">${around(8, P("M80 10L86 24 80 33 74 24Z", "#d9f6ff", 'stroke="#53c7ff"'))}</g>${ORB(55, "#8fe3ff", 'stroke-width="5"')}<g class="fx-float">${P("M54 32L50 10 66 20 70 2 80 16 90 2 94 20 110 10 106 32Q80 22 54 32Z", "#b8ecff", 'stroke="#2b8fd6" stroke-width="2"')}</g>`],
    ["Api Merah Membara", 1000, () => `<g class="fx-breathe">${around(12, P("M71 26Q66 12 80 0Q78 12 89 17Q92 22 89 27Z", "#e3102e") + P("M75 26Q74 17 81 11Q80 19 85 26Z", "#ff9d1f"))}</g>${ORB(55, "#ff2a1f", 'stroke-width="6"')}`],
    ["Aura Naga Biru-Hitam", 2500, () => `<g class="fx-spin">${[0, 180].map((r) => `<g transform="rotate(${r} 80 80)">${P("M80 14C118 14 146 44 146 80L134 70 138 88C128 52 108 30 74 28L62 14 76 19Z", "#0b1430", 'stroke="#2f8bff" stroke-width="2.5"')}<circle cx="73" cy="20" r="2.5" fill="#7fe0ff"/></g>`).join("")}</g>${ORB(55, "#1f5bff", 'stroke-width="4"')}`],
    ["Cincin Petir Kosmik", 5000, () => `<g class="fx-spin">${around(6, P("M82 2L72 22H80L74 38 92 16H83L90 2Z", "#ffe95c", 'stroke="#a15bff" stroke-width="1.5"'))}</g><g class="fx-rev">${ORB(63, "#a15bff", 'stroke-width="3" stroke-dasharray="22 8 4 8"')}</g>${ORB(55, "#5ee7ff", 'stroke-width="3"')}`],
    ["Mahkota Agung Developer", Infinity, () => `<g class="fx-spin">${around(16, P("M80 2L83 20 80 28 77 20Z", "#ffe27a"))}</g><g class="fx-rev">${around(8, P("M80 14L86 22 80 30 74 22Z", "#e3102e", 'stroke="#ffd45a"'))}</g>${mirror(P("M30 108C4 98-4 62 8 34 10 52 18 58 25 60 14 40 18 24 28 14 27 36 34 44 43 46 26 64 22 88 30 108Z", "#ffd45a", 'stroke="#b30d24" stroke-width="2"'), "fx-flap")}${ORB(56, "#ffd45a", 'stroke-width="6"')}<g class="fx-float">${P("M44 30L38-2 60 14 66-8 80 8 94-8 100 14 122-2 116 30Q80 16 44 30Z", "#ffd45a", 'stroke="#8a5a00" stroke-width="2"')}${P("M80 4L88 14 80 23 72 14Z", "#e3102e", 'stroke="#fff"')}<circle cx="60" cy="19" r="3.5" fill="#4fd8ff"/><circle cx="100" cy="19" r="3.5" fill="#4fd8ff"/></g>`],
  );
  // v59: 4 bingkai baharu (Lv. 300 / 750 / 1500 / 3500)
  const sparkle = (x, y, d, f = "#fff", z = 9) => `<path class="star" style="animation-delay:${d}s" d="M${x} ${y - z}Q${x} ${y} ${x + z} ${y}Q${x} ${y} ${x} ${y + z}Q${x} ${y} ${x - z} ${y}Q${x} ${y} ${x} ${y - z}Z" fill="${f}"/>`;
  const WING_FEATHERS = [["M36 56C24 40 14 24 12 4 24 14 36 30 44 48Z", "#1a0b2e"], ["M34 70C18 58 6 42 2 22 16 30 30 44 40 60Z", "#2d1457"], ["M33 84C16 76 4 62 0 46 14 50 28 60 38 74Z", "#1a0b2e"], ["M33 98C18 94 8 84 5 70 16 72 26 78 35 88Z", "#2d1457"], ["M34 110C24 110 16 104 12 96 22 96 30 100 36 104Z", "#1a0b2e"]];
  const wingL = `<g transform="translate(-10 0)">${P("M40 52L31 58 30 108 42 98Z", "#120720")}${WING_FEATHERS.map(([d, c]) => P(d, c, 'stroke="#d5dcee" stroke-width="1.2"')).join("")}</g>`;
  const flapStyle = 'style="transform-box:view-box;transform-origin:32px 100px;animation:fxFlap 3.8s ease-in-out infinite alternate"';
  const SWORD = P("M80-8L77 6V12H80Z", "#fffbe8") + P("M80-8L83 6V12H80Z", "#ffd45a") + P("M72 12H88V15H72Z", "#ffcc33", 'stroke="#a8710a" stroke-width=".8"') + P("M78.5 15H81.5V19.5H78.5Z", "#8a5a00") + '<circle cx="80" cy="21.5" r="2.4" fill="#ffe27a"/>';
  const BOLT = P("M83 0L74 12H80L72 24 88 9H81L87 0Z", "#08020f", 'stroke="#b266ff" stroke-width="1.4"');
  const HORN = P("M56 34L36 30 20 14 14-6 32 6 46 14 60 22Z", "#6a1fb5", 'stroke="#e3a5ff" stroke-width="1.3"') + P("M54 31L40 21 28 4 33 7 46 15 56 24Z", "#d0123c") + P("M34 62L14 58 6 44 24 52Z", "#8a1c6b", 'stroke="#ff9bd5" stroke-width="1.2"');
  FRAME_LIST.push(
    ["Gerhana Bulan Darah", 300, () => `<g class="fx-rev"><g class="fx-breathe">${around(10, P("M80 1Q74 11 80 20Q86 11 80 1Z", "#ff5a1f") + P("M80 6Q77 12 80 17Q83 12 80 6Z", "#ffd36a"))}</g></g><g class="fx-spin">${P("M14.3 86A66 66 0 1 1 145.7 86A66 66 0 0 0 14.3 86Z", "#d3103f", 'stroke="#ff8fa8" stroke-width="1.5"')}</g>${ORB(53, "#7a0a26", 'stroke-width="3"')}${sparkle(30, 24, 0.3, "#ff9d1f", 6)}${sparkle(132, 22, 1.1, "#ff5a1f", 6)}${sparkle(142, 120, 1.7, "#ffd36a", 5)}`],
    ["Sayap Malaikat Jatuh", 750, () => `<g class="fx-shine"><g ${flapStyle}>${wingL}</g><g transform="matrix(-1 0 0 1 160 0)"><g ${flapStyle}>${wingL}</g></g></g>${ORB(55, "#d7dcec", 'stroke-width="2" stroke-dasharray="1 8" stroke-linecap="round"')}${ORB(53, "#3b1c70", 'stroke-width="3"')}<g class="fx-float"><ellipse cx="80" cy="9" rx="24" ry="6.5" fill="none" stroke="#0d0418" stroke-width="6"/><ellipse cx="80" cy="9" rx="24" ry="6.5" fill="none" stroke="#a66bff" stroke-width="1.6"/></g>`],
    ["Pedang Dewa Langit", 1500, () => `<g class="fx-rev">${ORB(57, "#ffe9a8", 'stroke-width="1.4" stroke-dasharray="4 10"')}</g><g class="fx-spin">${around(6, SWORD)}</g>${ORB(53, "#fff3c4", 'stroke-width="2.5"')}`],
    ["Raja Iblis Abadi", 3500, () => `<g class="fx-pulse">${[0, 100, 150, 210, 260].map((r) => `<g transform="rotate(${r} 80 80)">${BOLT}</g>`).join("")}</g><g class="fx-rev">${ORB(60, "#e3102e", 'stroke-width="1.5" stroke-dasharray="3 7"')}</g>${ORB(55, "#8a1fc2", 'stroke-width="5" stroke-dasharray="14 4"')}${mirror(HORN, "fx-breathe")}${sparkle(22, 74, 0.2, "#ffb3e6", 7)}${sparkle(140, 92, 0.9, "#d6a8ff", 7)}${sparkle(80, 150, 1.4, "#ff8fa8", 7)}${sparkle(98, 8, 1.7, "#fff", 6)}`],
  );
  const STAR = [[18, 34, 0], [142, 46, .5], [132, 132, 1], [28, 128, 1.5]].map(([x, y, d]) => `<path class="star" style="animation-delay:${d}s" d="M${x} ${y - 9}Q${x} ${y} ${x + 9} ${y}Q${x} ${y} ${x} ${y + 9}Q${x} ${y} ${x - 9} ${y}Q${x} ${y} ${x} ${y - 9}Z" fill="#fff"/>`).join("");
  const GLOW = ["#ff2a45", "#dfe8ff", "#9b7bff", "#ff7a18", "#19c98a", "#ffd45a", "#5ed6ff", "#ff1a1a", "#2f8bff", "#b266ff", "#ffc400", "#e3102e", "#a66bff", "#ffe27a", "#c0206a"];
  const frameSvg = (i) => `<svg class="orn" style="--glow:${GLOW[i]}" viewBox="0 0 160 160" aria-hidden="true">${FRAME_LIST[i][2]()}${STAR}</svg>`;
  const myLevel = () => Math.max(cloudLv, 1 + S.totalWatched());
  const frameOpen = (i) => Auth.isDev() || (!!FRAME_LIST[i] && myLevel() >= FRAME_LIST[i][1]);
  const avatarHtml = (p, cls = "") => { const i = frameOpen(p.frame || 0) ? p.frame || 0 : 0; return `<span class="avatar frm ${cls}">${p.avatar ? `<img src="${R.esc(p.avatar)}" alt="">` : `<i class="ini">${R.esc([...shownName(p)][0].toUpperCase())}</i>`}${frameSvg(i)}</span>`; };
  const bannerCss = (p) => `background-image:url('${(p.banner || "/img/banner-default.jpg").replace(/'/g, "%27")}')`;

  const preset = (a, b) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="400"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="900" height="400" fill="url(#g)"/><circle cx="700" cy="120" r="190" fill="#f00122" opacity=".18"/><path d="M0 400L420 130 520 400zM300 400L690 190 900 400z" fill="#000" opacity=".45"/></svg>`);
  const BANNERS = ["", preset("#8a0018", "#0a0a0c"), preset("#000000", "#5c0011"), preset("#c4001b", "#2a0007"), preset("#2b2b33", "#000000")];
  // ID tampilan saja (turunan username), bukan ID server
  const userId = (n) => "DR-" + String([...n.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 1000000).padStart(6, "0");

  // Pilih banner: preset, URL (GIF boleh), atau upload
  function bannerPicker(done_) {
    const el = document.createElement("div");
    el.id = "sheet"; el.className = "sheet-bg";
    el.innerHTML = `<div class="sheet" role="dialog" aria-label="Tukar Banner"><h3>Tukar Banner</h3>
      <div class="bn-grid">${BANNERS.map((b, i) => `<button data-i="${i}" aria-label="Preset ${i + 1}" style="${bannerCss({ banner: b })}"></button>`).join("")}</div>
      <label class="pe-name"><small>URL gambar atau GIF</small><input id="bnUrl" type="url" placeholder="https://…/banner.gif"></label>
      <button class="btn btn-red wide" id="bnUse">Pakai URL</button>
      <button class="btn btn-ghost wide" id="bnUp">Upload dari perangkat</button>
      <input type="file" accept="image/*" id="bnFile" hidden></div>`;
    const pick = (v) => { el.remove(); done_(v); };
    el.addEventListener("click", (e) => {
      if (e.target === el) return el.remove();
      const b = e.target.closest("button[data-i]");
      if (b) return pick(BANNERS[+b.dataset.i]);
      if (e.target.closest("#bnUp")) el.querySelector("#bnFile").click();
      if (e.target.closest("#bnUse")) {
        let u; try { u = new URL(el.querySelector("#bnUrl").value.trim()); } catch (_) {}
        if (!u || u.protocol !== "https:") return toast("Masukkan URL https yang benar");
        const img = new Image();
        img.onload = () => pick(u.href);
        img.onerror = () => toast("Gambar tidak bisa dimuat. Pakai link gambar langsung.");
        img.src = u.href;
      }
    });
    el.querySelector("#bnFile").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        if (f.type !== "image/gif") return pick(await fileToDataUrl(f, 900, 400));
        if (f.size > 1.5e6) return toast("GIF maksimal 1,5 MB. Untuk yang besar, pakai URL.");
        const r = new FileReader();
        r.onload = () => pick(r.result);
        r.readAsDataURL(f);
      } catch (_) { toast("Gambar tidak bisa dibaca"); }
    });
    const old = document.getElementById("sheet"); if (old) old.remove();
    document.body.appendChild(el);
  }

  // Level: Lv. 1 + 1 per episode berbeza yang ditonton, maksimum 100.000. Developer (peran dari server) = MAX.
  let cloudLv = 1;
  async function syncLevel() {
    if (!Auth.user()) return;
    try { cloudLv = (await Auth.call("progress", { episodes: S.history().map((h) => h.episodeSlug).reverse(), frame: S.profile().frame || 0 })).level; } catch (_) {}
  }
  let lbPeriod = "d";
  async function viewLeaderboard() {
    const my = nav, period = lbPeriod;
    const head = R.pageHead("Leaderboard XP") + `<div class="cat-tabs lb-tabs">${[["d", "Harian"], ["w", "Mingguan"], ["m", "Bulanan"]].map(([k, l]) => `<button type="button" data-p="${k}" class="${k === period ? "on" : ""}">${l}</button>`).join("")}</div>`;
    const show = (body) => {
      app.innerHTML = head + body;
      app.querySelectorAll(".lb-tabs button").forEach((x) => x.addEventListener("click", () => { lbPeriod = x.dataset.p; nav++; viewLeaderboard(); }));
    };
    show(R.loading("Memuatkan ranking…"));
    await syncLevel();
    let top;
    try { top = (await Auth.call("leaderboard?period=" + period)).top || []; }
    catch (e) { if (my === nav) show(R.error(e.message)); return; }
    if (my !== nav) return;
    const xp = (u) => Number(u.xp || 0).toLocaleString("id-ID") + " XP";
    const pod = [1, 0, 2].map((i) => { const u = top[i]; return `<div class="pod p${i + 1}">${u ? `<span class="avatar frm"><i class="ini">${R.esc([...u.name][0].toUpperCase())}</i>${frameSvg(FRAME_LIST[u.frame] ? u.frame : 0)}</span><span class="pod-n">${R.esc(u.name)}</span><small>${xp(u)}</small>` : `<small>Kosong</small>`}<b>#${i + 1}</b></div>`; }).join("");
    const rest = top.slice(3).map((u, i) => `<li><b>#${i + 4}</b><span>${R.esc(u.name)}<small>Lv. ${u.level}</small></span><em>${xp(u)}</em></li>`).join("");
    show(`<div class="pod-row">${pod}</div><ol class="lb-list">${rest}</ol>${top.length ? "" : `<p class="muted">Belum ada XP untuk tempoh ini. Tonton satu episod untuk mula.</p>`}`);
  }
  const levelBadge = () => {
    if (Auth.isDev()) return `<span class="lv lv-dev">Lv. MAX</span>${DEV_BADGE}`;
    const lv = Math.min(100000, Math.max(cloudLv, 1 + S.totalWatched()));
    const tier = lv >= 50000 ? 5 : lv >= 10000 ? 4 : lv >= 1000 ? 3 : lv >= 100 ? 2 : 1;
    return `<span class="lv lv-${tier}">Lv. ${lv.toLocaleString("id-ID")}</span>`;
  };

  function viewProfile(params) {
    setTab("profile"); mode("");
    const sub = params.get("p");
    if (sub === "edit") return viewProfileEdit();
    if (sub === "me") return viewProfileFull();
    if (sub === "leaderboard") return viewLeaderboard();
    if (sub === "settings") return viewSettings();
    if (sub === "login") return viewAuth(params.get("m") === "reg");
    if (sub === "download") { app.innerHTML = `${R.pageHead("Download")}${R.empty("Belum ada unduhan. Tautan unduh tersedia di tab Info pada halaman nonton, jika sumber menyediakannya.")}`; return; }
    if (sub === "data") return viewData();
    if (sub === "about") {
      app.innerHTML = `${R.pageHead("Tentang DONGRUN")}<div class="about"><img src="/img/logo.png" alt="DongRun"><p>Nonton Donghua Tanpa Batas.</p><p class="muted">Data judul, episode, dan tautan putar diambil dari API pihak ketiga. DongRun tidak meng-hosting berkas video apa pun.</p><p class="muted">Versi 1.0.0</p></div>`;
      return;
    }
    return viewProfileMain(params);
  }

  // ===== v62: Profil (Bahagian 1) + Profil Penuh (Bahagian 2), tema merah delima =====
  const bannerRarity = (p) => {
    const b = p.banner || "", i = BANNERS.indexOf(b);
    if (!b) return "Rare";
    if (i === 1 || i === 2) return "Rare";
    if (i > 2) return "Mythic";
    return /\.gif(\?|$)|^data:image\/gif/i.test(b) ? "Mythic" : "Rare";
  };
  const rarityTag = (p) => { const r = bannerRarity(p); return `<span class="rar rar-${r.toLowerCase()}">${r}</span>`; };
  const myXp = () => S.totalWatched() * 10;
  const nextFrame = (lv) => FRAME_LIST.find((f) => f[1] > lv && f[1] !== Infinity);
  function xpBar() {
    if (Auth.isDev()) return { pct: 100, txt: "Level maksimum" };
    const lv = myLevel(), nf = nextFrame(lv);
    if (!nf) return { pct: 100, txt: "Semua bingkai terbuka" };
    return { pct: Math.min(100, Math.round((lv / nf[1]) * 100)), txt: `Lv. ${lv.toLocaleString("id-ID")} / ${nf[1].toLocaleString("id-ID")} → bingkai "${nf[0]}"` };
  }
  const xpLabel = () => (Auth.isDev() ? "MAX XP" : myXp().toLocaleString("id-ID") + " XP");
  const lvPill = () => (Auth.isDev() ? `<span class="pill pill-lv">Lv. MAX</span>` : `<span class="pill pill-lv">Lv. ${Math.min(100000, myLevel()).toLocaleString("id-ID")}</span>`);
  const swRow = (id, label, on, sub) => `<div class="set-row"><span>${label}${sub ? `<small>${sub}</small>` : ""}</span><label class="sw"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><i></i></label></div>`;
  const linkRow = (act, label, val) => `<a class="set-row" href="#/profile" data-act="${act}"><span>${label}</span>${val ? `<em>${R.esc(val)}</em>` : ""}${I.chev}</a>`;

  function viewProfileMain(params) {
    const p = S.profile(), st = S.settings(), bar = xpBar();
    if (!p.joined) S.setProfile({ ...S.profile(), joined: Date.now() });
    app.innerHTML = `
      <section class="pm">
        <a class="pm-card" href="#/profile?p=me" style="${bannerCss(p)}" aria-label="Buka profil penuh">
          ${rarityTag(p)}
          <div class="pm-ov"></div>
          <div class="pm-row">
            ${avatarHtml(p)}
            <div class="pm-id"><h1>${R.esc(shownName(p))}</h1><div class="pm-badges">${Auth.isDev() ? DEV_BADGE : ""}${p.private ? `<span class="pill">🔒 Private</span>` : ""}</div></div>
            <span class="pm-go">${I.chev}</span>
          </div>
        </a>
        <div class="pm-xp">
          <div class="pm-pills"><span class="pill pill-xp">${xpLabel()}</span>${lvPill()}<a class="pill pill-lb" href="#/profile?p=leaderboard">Leaderboard XP ${I.chev}</a></div>
          <div class="xpbar" role="progressbar" aria-valuenow="${bar.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${bar.pct}%"></i></div>
          <small class="xp-txt">${R.esc(bar.txt)}</small>
        </div>
        <h3 class="set-h">PROFIL</h3>
        <div class="set-grp">
          ${linkRow("name", "Nama profil", shownName(p))}
          ${linkRow("frame", "Banner &amp; Bingkai", "")}
          ${swRow("sPriv", "Profil private", !!p.private, "Sembunyikan profil dari orang lain")}
        </div>
        <h3 class="set-h">PEMUTARAN</h3>
        <div class="set-grp">
          ${swRow("sAuto", "Auto play episode berikutnya", S.autoNext())}
          ${swRow("sSkip", "Skip intro", !!st.skipIntro)}
          ${linkRow("intro", "Durasi intro default", st.introSec + " detik")}
          ${linkRow("quality", "Kualitas default", labelOf(QUALITIES, st.quality))}
        </div>
        <h3 class="set-h">LAINNYA</h3>
        <div class="set-grp">
          ${linkRow("more", "Pengaturan lanjutan", "")}
          ${linkRow("hist", "Sejarah Tontonan", "")}
          ${Auth.user() ? linkRow("logout", "Keluar", "") : linkRow("login", "Masuk / Daftar", "")}
        </div>
      </section>`;
    const again = () => viewProfileMain(params);
    document.getElementById("sPriv").addEventListener("change", (e) => S.setProfile({ ...S.profile(), private: e.target.checked }));
    document.getElementById("sAuto").addEventListener("change", (e) => S.setAutoNext(e.target.checked));
    document.getElementById("sSkip").addEventListener("change", (e) => S.setSetting("skipIntro", e.target.checked));
    app.querySelectorAll(".set-row[data-act]").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      const act = a.dataset.act;
      if (act === "name") {
        const cur = shownName(S.profile()), v = (prompt("Nama profil", cur) || "").trim().slice(0, 24);
        if (!v || v === cur) return;
        S.setProfile({ ...S.profile(), ...(Auth.user() ? { display: v } : { name: v }) });
        toast("Nama profil dikemas kini"); again();
      }
      if (act === "frame") bannerFrameSheet(again);
      if (act === "intro") sheet("Durasi intro default", [60, 75, 85, 90, 105, 120].map((n) => ({ v: String(n), l: n + " detik" })), String(S.settings().introSec), (v) => { S.setSetting("introSec", +v); again(); });
      if (act === "quality") sheet("Kualitas default", QUALITIES, S.settings().quality, (v) => { S.setSetting("quality", v); again(); });
      if (act === "more") location.hash = "#/profile?p=settings";
      if (act === "hist") location.hash = "#/history";
      if (act === "login") location.hash = "#/profile?p=login";
      if (act === "logout" && confirm("Keluar dari akun? (watchlist & riwayat di perangkat ini tetap tersimpan)")) { Auth.logout(); toast("Berhasil keluar"); viewProfileMain(new URLSearchParams()); }
    }));
    const lv0 = cloudLv;
    syncLevel().then(() => { if (cloudLv !== lv0 && location.hash.startsWith("#/profile") && !params.get("p")) again(); });
    done();
  }
  function bannerFrameSheet(after) {
    sheet("Banner & Bingkai", [{ v: "banner", l: "Pilih banner" }, { v: "frame", l: "Pilih bingkai avatar" }], "", (v) => {
      if (v === "banner") bannerPicker((b) => { S.setProfile({ ...S.profile(), banner: b }); after(); });
      else location.hash = "#/profile?p=edit";
    });
  }

  let meTab = "komentar";
  function viewProfileFull() {
    const p = S.profile(), hist = S.history(), wl = S.watchlist(), cms = S.myComments();
    const lv = Auth.isDev() ? 1e9 : myLevel();
    const title = Auth.isDev() ? "👑 Maharaja" : rankOf({ lv });
    const months = Math.max(1, Math.ceil((Date.now() - (p.joined || Date.now())) / (30 * 864e5)));
    const info = (slug) => hist.find((h) => h.slug === slug) || wl.find((w) => w.slug === slug) || { slug, title: slug.replace(/-/g, " ") };
    app.innerHTML = `
      <section class="pf">
        <div class="pf-banner" style="${bannerCss(p)}">
          <button type="button" class="pf-back" aria-label="Kembali" onclick="history.length>1?history.back():(location.hash='#/profile')">${I.back}</button>
          ${rarityTag(p)}
          <button type="button" class="pf-bn" id="pfBn" aria-label="Tukar banner">${I.camera}</button>
        </div>
        <div class="pf-av"><a href="#/profile?p=edit" aria-label="Edit profil">${avatarHtml(p, "big")}</a><span class="pf-cam" aria-hidden="true">${I.camera}</span></div>
        <h1 class="pf-name">${R.esc(shownName(p))}</h1>
        <p class="pf-id">#${R.esc(Auth.user() ? userId(Auth.user().name).slice(3) : "TETAMU")}${Auth.isDev() ? " " + DEV_BADGE : ""}</p>
        <div class="pm-pills pf-pills"><span class="pill pill-title">${R.esc(title)}</span>${lvPill()}${p.private ? `<span class="pill">🔒 Private</span>` : ""}</div>
        <div class="pf-stats">
          <div><b>${months}</b><small>Bulan</small></div>
          <div><b>${cms.length}</b><small>Komentar</small></div>
          <div><b>${S.totalWatched()}</b><small>Riwayat</small></div>
          <div><b>${S.watchMinutes()}</b><small>Minit Tontonan</small></div>
        </div>
        <div class="cat-tabs pf-tabs">${[["komentar", "Komentar"], ["favorit", "Favorit"], ["riwayat", "Riwayat"]].map(([k, l]) => `<button type="button" data-t="${k}" class="${k === meTab ? "on" : ""}">${l}</button>`).join("")}</div>
        <div id="pfBody"></div>
      </section>`;
    const body = document.getElementById("pfBody");
    const draw = () => {
      app.querySelectorAll(".pf-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === meTab));
      if (meTab === "komentar") body.innerHTML = cms.length ? `<div class="pf-cms">${cms.slice(0, 50).map((c) => { const it = info(c.slug); return `
        <a class="pf-cm" href="#/anime/${encodeURIComponent(c.slug)}"><div class="thumb">${R.pic({ image: it.image, slug: it.slug, title: it.title })}</div>
        <div class="pf-cm-t"><b>${R.esc(it.title)}</b>${c.ep ? `<small>Episode ${R.esc(c.ep)}</small>` : ""}<p>${R.esc(c.text)}</p><small>${ago(c.t)}</small></div></a>`; }).join("")}</div>` : R.empty("Belum ada komentar. Tulis komentar di halaman nonton.");
      else if (meTab === "favorit") { body.innerHTML = R.grid(wl); R.hydrate(body); }
      else body.innerHTML = hist.length ? `<div class="wl-list">${hist.map((h) => `
        <a class="wl-row sch-link" href="#/watch/${encodeURIComponent(h.episodeSlug)}"><div class="thumb">${R.pic({ image: h.image, slug: h.slug, title: h.title })}</div>
        <div class="row-info"><b>${R.esc(h.title)}</b><small>Episode ${R.esc(h.episode)}</small></div>${I.chev}</a>`).join("")}</div>` : R.empty("Belum ada riwayat tontonan.");
    };
    app.querySelectorAll(".pf-tabs button").forEach((b) => b.addEventListener("click", () => { meTab = b.dataset.t; draw(); }));
    document.getElementById("pfBn").addEventListener("click", () => bannerPicker((v) => { S.setProfile({ ...S.profile(), banner: v }); viewProfileFull(); }));
    draw();
    done();
  }
  const GEAR = `<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14 3h-4l-.6 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2L10 21h4l.6-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>`;

  // ---------- MASUK / DAFTAR (v38) ----------
  function viewAuth(reg) {
    setTab("profile"); mode("");
    if (Auth.user()) { location.hash = "#/profile"; return; }
    // latar kolaj: poster daripada senarai terkini; sementara/gagal → gradien gelap
    const posters = Promise.all([safe(API.list("latest", 1)), safe(API.list("donghua", 1))]).then(([d, a]) => [...(d || []), ...(a || [])].filter((x) => x.image).slice(0, 18));
    const fillCollage = () => posters.then((list) => {
      const bg = document.getElementById("authBg");
      if (!bg || !list.length || bg.childElementCount) return;
      bg.innerHTML = Array.from({ length: 18 }, (_, i) => `<div>${R.pic(list[i % list.length])}</div>`).join("");
      R.hydrate(bg);
    });
    const draw = () => {
      app.innerHTML = `<div class="auth-bg" id="authBg" aria-hidden="true"></div>${R.pageHead(reg ? "Daftar Akun" : "Masuk")}
        <div class="auth">
          <img class="auth-logo" src="/img/logo.png" alt="DongRun">
          <div class="auth-tabs"><button type="button" data-m="login" class="${reg ? "" : "on"}">Masuk</button><button type="button" data-m="reg" class="${reg ? "on" : ""}">Daftar</button></div>
          <form id="authForm" novalidate>
            <label class="pe-name"><small>Username</small><input id="auU" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
            <label class="pe-name"><small>Password</small><input id="auP" type="password" maxlength="128" autocomplete="${reg ? "new-password" : "current-password"}"></label>
            ${reg ? `<label class="pe-name"><small>Ulangi password</small><input id="auP2" type="password" maxlength="128" autocomplete="new-password"></label>` : ""}
            <p class="auth-err" id="auErr" hidden></p>
            <button class="btn btn-red wide" id="auGo" type="submit">${reg ? "Daftar" : "Masuk"}</button>
          </form>
          ${reg ? `<p class="muted auth-note">Username 3–20 karakter (huruf, angka, _). Password minimal 8 karakter.</p>` : ""}
          <a class="btn btn-ghost wide" href="#/profile">Lanjut sebagai tetamu</a>
        </div>`;
      app.querySelectorAll(".auth-tabs button").forEach((b) => b.addEventListener("click", () => { reg = b.dataset.m === "reg"; draw(); }));
      fillCollage();
      const err = document.getElementById("auErr"), go = document.getElementById("auGo");
      const show = (m) => { err.textContent = m; err.hidden = !m; };
      document.getElementById("authForm").addEventListener("submit", async (e) => {
        e.preventDefault(); show("");
        const u = document.getElementById("auU").value.trim(), p = document.getElementById("auP").value;
        if (!/^[A-Za-z0-9_]{3,20}$/.test(u)) return show("Username 3–20 karakter: huruf, angka, atau _.");
        if (p.length < 8) return show("Password minimal 8 karakter.");
        if (reg && p !== document.getElementById("auP2").value) return show("Password tidak sama.");
        go.disabled = true; go.textContent = "Memproses…";
        try {
          const me = await (reg ? Auth.register(u, p) : Auth.login(u, p));
          toast(me.role === "dev" ? "Selamat datang, Developer!" : "Berhasil masuk");
          location.hash = "#/profile";
        } catch (er) { show(er.message); go.disabled = false; go.textContent = reg ? "Daftar" : "Masuk"; }
      });
    };
    draw();
  }

  function viewProfileEdit(synced) {
    if (!synced && Auth.user() && !Auth.isDev()) { const my = nav; syncLevel().then(() => { if (my === nav) viewProfileEdit(true); }); }
    const draft = { ...S.profile() };
    app.innerHTML = `
      <div class="pe">
        <div class="pe-top">${R.pageHead("Kustomisasi Profil")}</div>
        <div class="pe-banner" id="peBanner" style="${bannerCss(draft)}"></div>
        <div class="pe-av"><span id="peAv">${avatarHtml(draft)}</span><button class="cam" id="peCam" aria-label="Ganti avatar">${I.camera}</button></div>
        <div class="pe-btns"><button class="btn btn-ghost" id="peAvBtn">Ubah Avatar</button><button class="btn btn-ghost" id="peBnBtn">Ubah Banner</button></div>
        <input type="file" accept="image/*" id="peAvIn" hidden>
        ${Auth.user()
          ? `<label class="pe-name"><small>Nama paparan</small><input id="peDisplay" maxlength="24" value="${R.esc(shownName(draft))}" autocomplete="off"><small class="pe-hint">Nama ini yang dilihat orang di profil dan komen.</small></label>`
          : `<label class="pe-name"><small>Nama</small><input id="peName" maxlength="24" value="${R.esc(draft.name)}" autocomplete="off"></label>`}
        <label class="pe-name"><small>Bio ringkas</small><input id="peBio" maxlength="100" value="${R.esc(draft.bio || "")}"></label>
        <h3 class="pe-h">Pilih Bingkai Avatar</h3>
        <div class="frames" id="peFrames">${FRAME_LIST.map(([name, req], i) => { const open = frameOpen(i), lock = req === Infinity ? "Developer" : "Lv. " + req; return `<button type="button" class="${(draft.frame || 0) === i ? "on" : ""}${open ? "" : " locked"}" data-f="${i}" aria-label="${name}${open ? "" : ", terkunci: " + lock}">${avatarHtml({ ...draft, frame: i }).replace(/<svg[\s\S]*<\/svg>/, () => frameSvg(i))}<b>${name}</b><small>${open ? (Auth.isDev() ? "Terbuka" : lock) : "🔒 " + lock}</small></button>`; }).join("")}</div>
        <button class="btn btn-red wide" id="peSave">Simpan Perubahan</button>
      </div>`;
    const redraw = () => {
      document.getElementById("peAv").innerHTML = avatarHtml(draft);
      document.getElementById("peBanner").setAttribute("style", bannerCss(draft));
      document.querySelectorAll("#peFrames button").forEach((b) => { b.classList.toggle("on", (draft.frame || 0) === +b.dataset.f); });
    };
    const pickFile = (btnIds, inId, w, h, key) => {
      btnIds.forEach((id) => document.getElementById(id).addEventListener("click", () => document.getElementById(inId).click()));
      document.getElementById(inId).addEventListener("change", async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try { draft[key] = await fileToDataUrl(f, w, h); redraw(); } catch (_) { toast("Gambar tidak bisa dibaca"); }
      });
    };
    pickFile(["peAvBtn", "peCam"], "peAvIn", 256, 256, "avatar");
    document.getElementById("peBnBtn").addEventListener("click", () => bannerPicker((v) => { draft.banner = v; redraw(); }));
    document.getElementById("peFrames").addEventListener("click", (e) => { const b = e.target.closest("button[data-f]"); if (!b) return; if (!frameOpen(+b.dataset.f)) return toast(FRAME_LIST[+b.dataset.f][1] === Infinity ? "Khas untuk Developer" : "Capai Lv. " + FRAME_LIST[+b.dataset.f][1] + " untuk buka bingkai ini"); draft.frame = +b.dataset.f; redraw(); });
    document.getElementById("peSave").addEventListener("click", async () => {
      setTimeout(syncLevel, 800); // v58: hantar bingkai pilihan ke server
      draft.name = Auth.user() ? "" : document.getElementById("peName").value.trim().slice(0, 24) || "Tetamu";
      draft.bio = document.getElementById("peBio").value.trim();
      const d = document.getElementById("peDisplay");
      if (d) {
        draft.display = d.value.trim();
        try { await Auth.call("profile", { display: draft.display }); } catch (e) { if (e.status === 409) return toast(e.message); }
      }
      S.setProfile(draft);
      toast("Profil disimpan");
      location.hash = "#/profile";
    });
  }

  function viewSettings() {
    const st = S.settings();
    const rows = [
      ["Notifikasi", `<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0"/>`, "notif", st.notif ? "Aktif" : "Nonaktif"],
      ["Kualitas Video", `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 11h2v4M14 11h2v4"/>`, "quality", labelOf(QUALITIES, st.quality)],
      ["Penggunaan Data", `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`, "data", ""],
      ["Bahasa", `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>`, "lang", labelOf(LANGS, st.lang)],
      ["Tema Aplikasi", `<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>`, "theme", labelOf(THEMES, st.theme)],
      ["Auto Next Episode", `<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>`, "auto", ""],
      ["Beri Kami Penilaian", `<path d="M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6L12 17.3 6.7 20l1-6L3.3 9.9l6-.9z"/>`, "rate", ""],
      ["Tentang DONGRUN", `<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>`, "about", ""],
      ["Versi Aplikasi", `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`, "ver", "v1.0.0"],
    ];
    app.innerHTML = `${R.pageHead("Pengaturan")}
      <div class="menu set">${rows.map(([t, ic, act, val]) => `
        <a href="#/profile?p=settings" data-act="${act}"><svg viewBox="0 0 24 24">${ic}</svg><span>${t}</span>${act === "auto" ? `<label class="sw" onclick="event.stopPropagation()"><input type="checkbox" id="sAuto" ${S.autoNext() ? "checked" : ""}><i></i></label>` : `${val ? `<em>${R.esc(val)}</em>` : ""}${act === "ver" ? "" : I.chev}`}</a>`).join("")}</div>
      <img src="/img/logo.png" alt="DongRun" class="set-logo"><p class="set-tag">Nonton Donghua Tanpa Batas</p>`;
    const again = () => viewSettings();
    document.getElementById("sAuto").addEventListener("change", (e) => S.setAutoNext(e.target.checked));
    app.querySelectorAll(".menu a").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      const act = a.dataset.act;
      if (act === "notif") sheet("Notifikasi Pengingat", [{ v: "1", l: "Aktif" }, { v: "0", l: "Nonaktif" }], st.notif ? "1" : "0", (v) => { S.setSetting("notif", v === "1"); again(); });
      if (act === "quality") sheet("Kualitas Video", QUALITIES, st.quality, (v) => { S.setSetting("quality", v); again(); });
      if (act === "lang") sheet("Bahasa", LANGS, st.lang, (v) => { S.setSetting("lang", v); again(); });
      if (act === "theme") sheet("Tema Aplikasi", THEMES, st.theme, (v) => { S.setSetting("theme", v); applyTheme(); again(); });
      if (act === "data") location.hash = "#/profile?p=data";
      if (act === "about") location.hash = "#/profile?p=about";
      if (act === "rate") sheet("Beri Kami Penilaian", [5, 4, 3, 2, 1].map((n) => ({ v: String(n), l: "★".repeat(n) + "☆".repeat(5 - n) })), String(st.rating || ""), (v) => { S.setSetting("rating", +v); toast("Terima kasih atas penilaianmu!"); });
    }));
  }

  function viewData() {
    app.innerHTML = `${R.pageHead("Penggunaan Data")}
      <div class="menu"><div class="kv"><span>Watchlist</span><b>${S.watchlist().length} judul</b></div><div class="kv"><span>Riwayat tontonan</span><b>${S.history().length} judul</b></div><div class="kv"><span>Pengingat jadwal</span><b>${S.reminders().length} judul</b></div></div>
      <p class="muted">Semua data disimpan lokal di perangkat ini dan tidak dikirim ke server.</p>
      <button class="btn btn-ghost wide" id="sReset">Reset Semua Data Lokal</button>`;
    document.getElementById("sReset").addEventListener("click", () => { if (confirm("Hapus watchlist, riwayat, dan profil di perangkat ini?")) { S.resetAll(); applyTheme(); toast("Data direset"); location.hash = "#/profile"; } });
  }

  function view404() { setTab(""); mode(""); app.innerHTML = R.pageHead("Oops") + R.empty("Halaman tidak ditemukan."); }

  // ---------- SEO (tajuk & meta dinamik) ----------
  const SITE = "https://dongrun-tv.vercel.app";
  const SEO_HOME = { title: "DongRun — Nonton Donghua & Anime Sub Indo", desc: "DongRun: nonton donghua dan anime subtitle Indonesia. Update episode terbaru, ongoing, tamat, jadwal rilis, dan pencarian cepat.", path: "/" };
  const shareUrl = (slug) => location.origin + "/anime/" + encodeURIComponent(slug);
  function setSeo({ title, desc, image, path }) {
    const img = image && /^https?:/.test(image) ? image : SITE + "/img/banner-default.jpg";
    const url = SITE + (path || "/");
    document.title = title;
    const set = (sel, attr, val) => { const el = document.head.querySelector(sel); if (el) el.setAttribute(attr, val); };
    set('meta[name="description"]', "content", desc);
    set('link[rel="canonical"]', "href", url);
    set('meta[property="og:title"]', "content", title);
    set('meta[property="og:description"]', "content", desc);
    set('meta[property="og:url"]', "content", url);
    set('meta[property="og:image"]', "content", img);
    set('meta[name="twitter:title"]', "content", title);
    set('meta[name="twitter:description"]', "content", desc);
    set('meta[name="twitter:image"]', "content", img);
  }
  function seriesSeo(slug, d) {
    const name = Sanka.noDup(d.title || "").replace(/\s*(subtitle indonesia|sub indo)\s*$/i, "");
    const syn = Sanka.cleanSynopsis(d.synopsis, d.title).replace(/\s+/g, " ").trim();
    return { title: `${name} Sub Indo — Nonton di DongRun`, desc: (syn || `Nonton ${name} subtitle Indonesia, daftar episode lengkap di DongRun.`).slice(0, 160), image: R.imgOf(d), path: "/anime/" + encodeURIComponent(slug) };
  }

  // ---------- router ----------
  const parts0 = (h) => h.split("?")[0].split("/").filter(Boolean)[0];
  // v60: laluan sebenar /anime/:slug (untuk Google & pratonton link) dibuka terus; navigasi dalam app kekal pakai #
  const pathSlug = () => (location.pathname.match(/^\/anime\/([^/]+)\/?$/) || [])[1] || "";
  function route() {
    if (location.hash && pathSlug()) history.replaceState(history.state, "", "/" + location.hash);
    const hash = location.hash.replace(/^#/, "") || (pathSlug() ? "/anime/" + pathSlug() : "/");
    home.paint = null;
    if (parts0(hash) !== "donghua" && parts0(hash) !== "watch") setSeo(SEO_HOME);
    const [path, q] = hash.split("?");
    const parts = path.split("/").filter(Boolean);
    const params = new URLSearchParams(q || "");
    // v76: tukar episode → episode (keduanya laluan "watch") kekal "panas": pemain lama terus main, tak dipotong serta-merta
    const epToEp = parts0(hash) === "watch" && parts0(lastHash) === "watch";
    lastHash = hash;
    nav++;
    epBar(false); // navigasi baru bermula → palang tukar-episode yang masih tergantung (kalau ada) dibersihkan
    clearInterval(heroTimer);
    const openSheet = document.getElementById("sheet"); if (openSheet) openSheet.remove();
    if (msgHandler) { window.removeEventListener("message", msgHandler); msgHandler = null; }
    if (parts0(hash) === "watch") closeMini(); else floatPlayer();
    if (!epToEp) killPlayer();
    window.scrollTo(0, 0);

    const [a, b, c] = parts;
    if (!a) return viewHome();
    if (a === "explore") return viewExplore(params);
    if (a === "jelajah") return viewPopular();
    if (a === "browse") return viewBrowse(b || "latest", c);
    if (a === "az") return viewAz(decodeURIComponent(b || "A"), c);
    if (a === "genre-anime") return viewAnimeGenre(decodeURIComponent(b || ""));
    if (a === "genre-hub") return viewHubGenre(decodeURIComponent(b || ""));
    if (a === "donghua") return viewDetail(decodeURIComponent(b || ""), params);
    if (a === "watch") return viewWatch(decodeURIComponent(b || ""), { fast: epToEp });
    if (a === "schedule") return viewSchedule(params);
    if (a === "watchlist") return viewWatchlist();
    if (a === "history") return viewHistory();
    if (a === "profile") return viewProfile(params);
    if (a === "search") return viewSearch(params.get("q") || "");
    return view404();
  }

  // quick watchlist toggle on hero
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-wl]");
    if (!b) return;
    const item = JSON.parse(b.dataset.wl);
    const on = S.toggleWatchlist(item);
    b.innerHTML = on ? I.bookmark : I.plus;
    toast(on ? "Ditambahkan ke Watchlist" : "Dihapus dari Watchlist");
  });

  // ---------- boot ----------
  window.addEventListener("hashchange", route);
  window.addEventListener("DOMContentLoaded", () => {
    applyTheme();
    route();
    Auth.refresh().then((u) => { if (u && /^#\/profile/.test(location.hash)) route(); }); // peran dari server (non-blocking)
    // v52: splash 1.5 saat (sekali per sesi)
    const splash = document.getElementById("splash");
    let seen = false;
    try { seen = sessionStorage.getItem("dr:splash") === "1"; sessionStorage.setItem("dr:splash", "1"); } catch (_) {}
    if (seen) { splash.remove(); return; }
    setTimeout(() => { splash.classList.add("hide"); setTimeout(() => splash.remove(), 350); }, 2400);
  });
})();
