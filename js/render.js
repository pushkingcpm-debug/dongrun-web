/* DongRun render helpers — pure functions returning HTML strings */
const DongRunRender = (() => {
  const PLACEHOLDER =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 300'><defs><radialGradient id='g' cx='50%' cy='38%' r='70%'><stop offset='0' stop-color='#3a0a12'/><stop offset='1' stop-color='#0a0a0c'/></radialGradient></defs><rect width='200' height='300' fill='url(#g)'/><path d='M78 112l60 38-60 38z' fill='#f00122' opacity='.9'/><path d='M92 132l26 18-26 18z' fill='#0a0a0c'/></svg>`
    );

  function esc(str = "") {
    return String(str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function slugToTitle(slug = "") {
    return slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }

  // ---------- images ----------
  const IMG_RE = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;
  function findImg(o, depth = 0) {
    if (!o || depth > 2) return "";
    if (typeof o === "string") return IMG_RE.test(o) || /^(https?:)?\/\/.+(image|img|poster|thumb|cover|cdn)/i.test(o) ? o : "";
    if (typeof o !== "object") return "";
    const keys = Object.keys(o);
    // v76: dulu "thumbnail"/"thumb" (biasanya gambar KECIL dari API) boleh terpilih dulu daripada "poster"/"cover"/
    // "banner" (biasanya gambar BESAR) semata² sebab urutan field dalam objek — poster jadi kabur bila diregangkan
    // besar di kad. Sekarang field "besar" diutamakan dulu, "thumb/thumbnail" ditinggalkan ke belakang kumpulan.
    const BIG_FIRST = ["poster", "cover", "banner", "backdrop", "image", "img", "photo", "picture", "thumbnail", "thumb"];
    const rankKey = (k) => { const i = BIG_FIRST.findIndex((p) => new RegExp("^" + p, "i").test(k)); return i < 0 ? BIG_FIRST.length : i; };
    const pref = keys.filter((k) => /^(image|img|poster|thumbnail|thumb|cover|banner|photo|picture)/i.test(k)).sort((a, b) => rankKey(a) - rankKey(b));
    for (const k of [...pref, ...keys.filter((k) => !pref.includes(k))]) {
      const v = o[k];
      const hit = typeof v === "string" ? (pref.includes(k) || IMG_RE.test(v) ? v : "") : findImg(v, depth + 1);
      if (hit) return hit;
    }
    return "";
  }
  function imgOf(item) {
    if (!item) return "";
    return fixUrl(findImg(item));
  }
  function fixUrl(u) {
    u = String(u || "").trim();
    if (!u || u.includes("banner-default")) return PLACEHOLDER;
    if (u.startsWith("data:")) return u;
    if (u.startsWith("//")) u = "https:" + u;
    if (u.startsWith("/wp-content/")) u = "https://anichin.moe" + u;
    u = u.replace(/^http:\/\//i, "https://");
    if (u.includes("anichin.")) {
      return "https://wsrv.nl" + encodeURIComponent(u) + "&output=webp";
    }
    return u;
  }
  // goes through our own image proxy (see /api/img) — beats hotlink protection
  const EXTP = String((typeof window !== "undefined" && window.DR_PROXY) || "").replace(/\/+$/, "");
  function viaProxy(u) { return /^https?:\/\//i.test(u) ? "/api/img?u=" + encodeURIComponent(u) : u; }
  function viaExt(u) { return /^https?:\/\//i.test(u) ? EXTP + "/api/img?u=" + encodeURIComponent(u) : u; }
  // <img> that never stays blank: direct → proxy → series detail image → placeholder
  // v82: poster HD — banyak sumber memberi versi kecil (WordPress "-300x450.jpg", Jetpack/weserv "?resize=…&w=…").
  // Buang penanda saiz supaya dapat fail asal; kalau versi HD tak wujud (404), imgFail jatuh balik ke URL asal (data-thumb).
  function hd(u) {
    u = String(u || "");
    if (!/^https?:\/\//i.test(u)) return u;
    try {
      const x = new URL(u.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp)(?:$|[?#]))/i, ""));
      ["resize", "fit", "w", "h", "width", "height"].forEach((k) => x.searchParams.delete(k));
      return x.href;
    } catch (_) { return u; }
  }
  function pic(item, cls = "") {
    const thumb = imgOf(item);
    const src = hd(thumb);
    const slug = item && item.slug ? esc(item.slug) : "";
    return `<img class="${cls}" ${src ? `src="${esc(src)}" data-orig="${esc(src)}" data-thumb="${esc(thumb)}"` : `src="${PLACEHOLDER}" data-need="1"`} data-slug="${slug}" data-title="${esc((item && item.title) || "")}" alt="${esc((item && item.title) || "")}" decoding="async" loading="${/hero|d-full|d-poster|d-bg/.test(cls) ? "eager" : "lazy"}" referrerpolicy="no-referrer" onerror="DongRunRender.imgFail(this)">`;
  }
  // 2 lapis cadangan terakhir: halaman detail (donghive/animexin) → cari judul sama di Animexin
  const detailCache = new Map();
  function fetchImage(slug, title) {
    const key = slug || ("t:" + title);
    if (!detailCache.has(key)) {
      detailCache.set(key, (async () => {
        let u = "";
        if (slug) { try { u = imgOf(await DongRunAPI.detail(slug, { bg: true })); } catch (_) {} }
        return u;
      })());
    }
    return detailCache.get(key);
  }
  const viaWeserv = (u) => "https://images.weserv.nl/?url=" + encodeURIComponent(String(u).replace(/^https?:\/\//i, ""));
  // rantai: langsung → proxy sendiri (/api/img) → weserv → gambar dari detail/pencarian → placeholder
  function imgFail(el) {
    const step = +(el.dataset.step || 0);
    el.dataset.step = step + 1;
    const orig = el.dataset.orig || "";
    const thumb = el.dataset.thumb;
    if (thumb && thumb !== orig) { el.dataset.thumb = ""; el.dataset.orig = thumb; el.dataset.step = 0; el.src = thumb; return; }
    const chain = [...(EXTP ? [viaExt] : []), viaProxy, viaWeserv]; // v46: langsung → proxy luar → /api/img → weserv
    if (orig && step < chain.length) { el.src = chain[step](orig); return; }
    if (step <= chain.length && (el.dataset.slug || el.dataset.title)) {
      el.dataset.step = chain.length + 1;
      fetchImage(el.dataset.slug, el.dataset.title).then((u) => {
        if (u && u !== orig) { el.dataset.orig = u; el.dataset.step = 0; el.src = u; } else { el.onerror = null; el.src = PLACEHOLDER; }
      });
      return;
    }
    el.onerror = null; el.src = PLACEHOLDER;
  }
  // gambar yang datanya kosong dari awal: isi dari detail/pencarian
  function hydrate(root = document) {
    fillMissing(root);
    root.querySelectorAll("img[data-need]").forEach((el) => {
      el.removeAttribute("data-need");
      if (!el.dataset.slug && !el.dataset.title) return;
      fetchImage(el.dataset.slug, el.dataset.title).then((u) => { if (u) { el.dataset.orig = u; el.dataset.step = 0; el.src = u; } });
    });
  }

  // ---------- small bits ----------
  function badgeClass(status = "") {
    const s = status.toLowerCase();
    if (s.includes("ongoing")) return "b-ongoing";
    if (s.includes("complet")) return "b-completed";
    return "b-upcoming";
  }
  const ICON = {
    chev: `<svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`,
    fire: `<svg class="fire" viewBox="0 0 24 24"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/></svg>`,
    play: `<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>`,
    bell: `<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0"/></svg>`,
    more: `<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>`,
    star: `<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/></svg>`,
    back: `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>`,
    shuffle: `<svg viewBox="0 0 24 24"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>`,
    bookmark: `<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>`,
    plus: `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`,
    share: `<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/></svg>`,
    trash: `<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`,
    close: `<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    check: `<svg class="ck" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
    camera: `<svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 11h16"/></svg>`,
    down: `<svg class="dn" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>`,
    verified: `<svg class="vf" viewBox="0 0 24 24"><path d="M12 2.5l2.4 1.8 3 .1.9 2.9 2.4 1.8-.9 2.8.9 2.8-2.4 1.8-.9 2.9-3 .1L12 21.5l-2.4-1.8-3-.1-.9-2.9-2.4-1.8.9-2.8-.9-2.8 2.4-1.8.9-2.9 3-.1z"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8" class="tick"/></svg>`,
  };

  // ---------- cards ----------
  // v52: setiap poster ada lencana + kapsul. Status sebenar tak diketahui → lencana jenis (tak teka status).
  function statusKind(v) {
    const s = String(v || "");
    return /complet|tamat|finished|\bend(ed)?\b/i.test(s) ? "completed" : /on-?going|tayang|airing/i.test(s) ? "ongoing" : "";
  }
  function statusTag(item) {
    const k = statusKind(item.status);
    if (k) return `<span class="st st-${k}">${k.toUpperCase()}</span>`;
    const t = /upcoming/i.test(item.status || "") ? "UPCOMING" : DongRunAPI.isAnime(item.slug) ? "ANIME" : "DONGHUA";
    return `<span class="st st-unknown">${t}</span>`;
  }
  // v82: utamakan nombor selepas "Ep/Episode/S2E" — dulu nombor PERTAMA dalam teks diambil ("Season 2 Episode 5" jadi "Ep 2" yang salah)
  const epNum = (v) => {
    const s = String(v == null ? "" : v);
    const k = s.match(/(?:\bep(?:isode|s)?\.?\s*|\bs\d+\s*e)(\d+(?:\.\d+)?)/i);
    const n = k ? k[1] : (s.match(/\d+(\.\d+)?/) || [])[0];
    return n && parseFloat(n) > 0 ? n : "";
  };
  const knownEp = new Map(); // v86: nombor episod yang sudah dijumpai kekal bila senarai dilukis semula
  function epTag(item) {
    const n = epNum(item.latestEpisode) || epNum(item.episodeCount) || knownEp.get(item.slug);
    if (n) return `<span class="ep-pill">Ep ${n}</span>`;
    return /movie|film/i.test((item.type || "") + " " + (item.format || "")) ? `<span class="ep-pill">Movie</span>` : `<span class="ep-pill unk">Ep —</span>`;
  }
  // isi status/episod yang belum diketahui: hanya kad yang kelihatan, satu demi satu (mesra had sumber), maks 40 per sesi
  const queue = [];
  let filling = false, budget = 400, io = null, pauseUntil = 0; // v61: bajet lebih besar, sekatan hanya jeda sementara
  async function worker() {
    while (queue.length && budget > 0) {
      const el = queue.shift();
      if (!el.isConnected) continue;
      if (Date.now() < pauseUntil) { queue.unshift(el); await new Promise((r) => setTimeout(r, pauseUntil - Date.now())); continue; }
      budget--;
      try {
        const d = await DongRunAPI.detail(el.dataset.fill, { bg: true });
        const k = statusKind(d.status), eps = d.episodes || [];
        const nums = eps.map((e) => parseFloat(epNum(e.episode))).filter(Number.isFinite);
        const n = (nums.length ? Math.max(...nums) : eps.length) || parseFloat(epNum(d.latestEpisode)) || 0;
        if (n) knownEp.set(el.dataset.fill, n);
        document.querySelectorAll("a[data-fill]").forEach((a) => { // judul sama di beberapa rel
          if (a.dataset.fill !== el.dataset.fill) return;
          const st = a.querySelector(".st"), ep = a.querySelector(".ep-pill");
          if (k && st) { st.className = "st st-" + k; st.textContent = k.toUpperCase(); }
          if (n && ep) { ep.textContent = "Ep " + n; ep.classList.remove("unk"); }
        });
      } catch (e) {
        if (e && e.blocked) pauseUntil = Date.now() + 8000; // v61: jeda 8s, bukan henti terus
        // v75: dulu hanya 1 percubaan ulang — kalau gagal 2x (lazim bila sumber sibuk), lencana kekal "Ep —"
        // selama-lamanya walau data sebenarnya ada. Sekarang cuba sampai 3x dengan jeda makin panjang.
        const tries = +(el.dataset.retry || 0);
        if (tries < 3 && el.isConnected) { el.dataset.retry = String(tries + 1); queue.push(el); await new Promise((r) => setTimeout(r, 900 * (tries + 1))); }
      }
      await new Promise((r) => setTimeout(r, 300)); // v82: jeda 700 → 300ms
    }
  }
  async function pump() { // v57: dua serentak
    if (filling) return;
    filling = true;
    await Promise.all([worker(), worker(), worker()]); // v82: 2 → 3 serentak
    filling = false;
  }
  function fillMissing(root) {
    if (!("IntersectionObserver" in window)) return;
    io = io || new IntersectionObserver((es) => {
      es.forEach((x) => { if (x.isIntersecting) { io.unobserve(x.target); queue.push(x.target); } });
      pump();
    }, { rootMargin: "900px" }); // v82: isi lencana lebih awal sebelum kad masuk skrin
    root.querySelectorAll("a[data-fill]:not([data-seen])").forEach((a) => {
      a.dataset.seen = "1";
      if (a.querySelector(".st-unknown") || a.querySelector(".ep-pill").textContent === "Ep —") io.observe(a);
    });
  }
  // v50: semua kad poster seragam — lencana status (kiri atas), kapsul Ep (bawah poster), tajuk maks 2 baris di bawah poster
  function posterCard(cls, item) {
    return `
      <a class="${cls}" href="#/anime/${encodeURIComponent(item.slug)}" data-fill="${esc(item.slug)}">
        <div class="c-poster">
          ${pic(item)}
          ${statusTag(item)}
          ${epTag(item)}
        </div>
        <div class="g-title" title="${esc(item.title)}">${esc(item.title)}</div>
      </a>`;
  }
  function card(item) { return posterCard("card", item); }
  // poster with title beneath (grids)
  function gridCard(item) { return posterCard("gcard", item); }
  // v38: kartu beranda — grid 4 lajur; lencana merah HD (kiri) & EP n (kanan) di penjuru atas, judul + episode di bawah
  function homeCard(item) { return posterCard("hcard", item); }
  // v40: beranda kembali ke rail geser ke kanan (±4 kartu kelihatan + intipan kartu berikut)
  function homeGrid(items = [], max = 20) {
    if (!items.length) return empty("Belum ada judul di kategori ini.");
    return `<div class="hrail">${items.slice(0, max).map(homeCard).join("")}</div>`;
  }
  function rail(items = []) {
    if (!items.length) return empty("Belum ada judul di kategori ini.");
    return `<div class="rail">${items.map(card).join("")}</div>`;
  }
  function grid(items = []) {
    if (!items.length) return empty("Tidak ada judul yang cocok.");
    return `<div class="grid">${items.map(gridCard).join("")}</div>`;
  }
  // numbered list row (Popular Saat Ini)
  function rankRow(item, i) {
    const meta = [item.type || "Donghua", item.latestEpisode ? `${item.latestEpisode} Episode` : item.status].filter(Boolean).join(" • ");
    return `
      <a class="row" href="#/anime/${encodeURIComponent(item.slug)}">
        <span class="rank">${i + 1}</span>
        <div class="row-card">
          <div class="thumb">${pic(item)}</div>
          <div class="row-info"><b>${esc(item.title)}</b><small>${esc(meta)}</small></div>
          ${i === 0 ? ICON.fire : ICON.chev}
        </div>
      </a>`;
  }
  function rankList(items = []) {
    if (!items.length) return empty("Belum ada data.");
    return `<div class="rank-list">${items.map(rankRow).join("")}</div>`;
  }

  // ---------- states ----------
  function loading(msg = "Memuat…") {
    return `<div class="state"><div class="ring"></div><p>${esc(msg)}</p></div>`;
  }
  function empty(msg = "Tidak ada data.") {
    return `<div class="state"><h3>Kosong</h3><p>${esc(msg)}</p></div>`;
  }
  // v59: mesej teknis (HTTP / JSON / timeout) tidak ditunjuk ke pengguna; butang "Coba lagi" memuat semula halaman semasa tanpa reload penuh
  const TECH = /\bAPI\b|HTTP|JSON|fetch|Failed|Timeout|aborted|NetworkError|Bukan JSON|\b[45]\d\d\b|terjangkau|diblokir|undefined|Unexpected|kosong/i;
  function error(msg = "Terjadi kesalahan saat memuat data.") {
    const m = String(msg || ""), tech = !m || TECH.test(m);
    if (tech && m) console.warn("[DongRun]", m);
    return `<div class="state"><h3>Belum bisa dimuat</h3><p>${esc(tech ? "Server sumber sedang sibuk atau koneksi lambat. Tekan Coba lagi — biasanya langsung jalan." : m)}</p>${tech && m ? `<p class="muted" style="font-size:11px;opacity:.7">${esc(m.slice(0, 90))}</p>` : ""}<button class="btn btn-ghost" onclick="window.dispatchEvent(new Event('dr:retry'))">Coba lagi</button></div>`;
  }
  function pager(page, hasMore, prev, next) {
    return `
      <div class="pager">
        <button ${prev} ${page <= 1 ? "disabled" : ""}>&larr; Sebelumnya</button>
        <span>Hal. ${page}</span>
        <button ${next} ${hasMore ? "" : "disabled"}>Berikutnya &rarr;</button>
      </div>`;
  }
  function chips(items, isActive, href, cls = "") {
    return `<div class="chips ${cls}">${items.map((it) => `<a href="${href(it)}" class="chip${isActive(it) ? " active" : ""}">${esc(it.label)}</a>`).join("")}</div>`;
  }
  function pageHead(title, back = true, right = "") {
    return `<div class="page-head">${back ? `<button class="icon-btn" onclick="history.length>1?history.back():(location.hash='#/')" aria-label="Kembali">${ICON.back}</button>` : ""}<h1>${esc(title)}</h1>${right ? `<span class="ph-r">${right}</span>` : ""}</div>`;
  }
  function sectionHead(title, href, label = "Lihat Semua", icon = "") {
    return `<div class="sec-head"><h2>${esc(title)}${icon}</h2>${href ? `<a href="${href}">${label} ${ICON.chev}</a>` : ""}</div>`;
  }

  return { esc, slugToTitle, imgOf, fixUrl, pic, imgFail, hydrate, badgeClass, ICON, PLACEHOLDER, card, gridCard, homeCard, homeGrid, rail, grid, rankRow, rankList, loading, empty, error, pager, chips, pageHead, sectionHead };
})();
