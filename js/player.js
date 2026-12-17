/* DongRun — pemain custom: Artplayer (enjin) + hls.js + overlay kontrol sendiri.
   Hanya untuk sumber langsung (.m3u8 / .mp4 / .webm). Embed iframe tidak bisa dikontrol dari luar. */
const DongRunPlayer = (() => {
  const VENDOR = "/js/vendor/";
  const loaded = {};
  const load = (src) => loaded[src] || (loaded[src] = new Promise((ok, err) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; err(new Error("Gagal memuat " + src)); };
    document.head.appendChild(s);
  }));

  // v40: satu pengesan bersama dengan Sanka — termasuk Odcdn & link tanpa sambungan fail
  const isHls = (u) => (window.Sanka && Sanka.isHlsUrl ? Sanka.isHlsUrl(u) : /\.m3u8(\?|#|$)/i.test(u));
  const isFile = (u) => /\.(mp4|webm|m4v|mov|ogv)(\?|#|$)/i.test(u);
  const isDirect = (u) => !!u && (window.Sanka && Sanka.isDirect ? Sanka.isDirect(u) : isHls(u) || isFile(u));

  const SVG = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const IC = {
    back: SVG(`<path d="M15 5l-7 7 7 7"/>`),
    lock: SVG(`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`),
    unlock: SVG(`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.4-2"/>`),
    fit: SVG(`<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 9l-2.5 3L9 15M15 9l2.5 3-2.5 3"/>`),
    fsIn: SVG(`<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`),
    fsOut: SVG(`<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>`),
    prev: SVG(`<path d="M6 5v14"/><path d="M19 5.5v13L9 12z" fill="currentColor"/>`),
    next: SVG(`<path d="M18 5v14"/><path d="M5 5.5v13L15 12z" fill="currentColor"/>`),
    play: SVG(`<path d="M7 4.5v15l13-7.5z" fill="currentColor"/>`),
    pause: SVG(`<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>`),
    sun: SVG(`<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`),
    vol: SVG(`<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>`),
    mute: SVG(`<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/>`),
    link: SVG(`<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`),
    pip: SVG(`<path d="M21 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5"/><rect x="13" y="13" width="8" height="6" rx="1.5" fill="currentColor"/>`),
    gear: SVG(`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3 1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8 1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`),
    back10: SVG(`<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/><text x="12" y="15.6" text-anchor="middle" font-size="7.4" font-weight="700" fill="currentColor" stroke="none">10</text>`),
    fwd10: SVG(`<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.5h-4.5"/><text x="12" y="15.6" text-anchor="middle" font-size="7.4" font-weight="700" fill="currentColor" stroke="none">10</text>`),
  };

  const fmt = (t) => {
    t = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60, p = (n) => String(n).padStart(2, "0");
    return (h ? h + ":" + p(m) : p(m)) + ":" + p(s);
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // kecerahan & volume diingat antar episode
  const PREF = "dr_player";
  const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch (_) { return {}; } })();
  const savePrefs = () => { try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch (_) {} };
  const B_MIN = 20, B_MAX = 150; // kecerahan 20%–150%

  // v94: pemain VK sebagai SERVER UTAMA dengan kawalan DongRun sendiri.
  // Iframe VK dimuat dengan js_api=1 dan dikawal lewat VK.VideoPlayer (https://dev.vk.ru/en/widgets/video).
  // Objek `v` meniru elemen <video> (paused/currentTime/duration/volume/muted/play()/pause()/event) supaya seluruh UI & gestur
  // di bawah dipakai semula tanpa ubahan. VK tiada API kecepatan/kualiti → baris itu disembunyikan.
  async function makeVK(host, o) {
    let u;
    try { u = new URL(o.url, location.href); } catch (_) { throw new Error("URL VK tidak sah"); }
    if (!u.searchParams.has("js_api")) u.searchParams.set("js_api", "1");
    if (!u.searchParams.has("autoplay")) u.searchParams.set("autoplay", "1");
    let ok = false;
    for (const base of [u.origin, "https://vk.ru", "https://vk.com"]) {
      try { await load(base + "/js/api/videoplayer.js"); if (window.VK && VK.VideoPlayer) { ok = true; break; } } catch (_) {}
    }
    if (!ok) throw new Error("API VK tidak dapat dimuat");

    const $p = document.createElement("div");
    $p.style.cssText = "position:absolute;inset:0;background:#000;overflow:hidden";
    const fr = document.createElement("iframe");
    fr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation");
    fr.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media"; fr.allowFullscreen = true;
    fr.referrerPolicy = "strict-origin-when-cross-origin";
    fr.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;background:#000";
    fr.src = u.href;
    $p.appendChild(fr); host.appendChild($p);
    const P = VK.VideoPlayer(fr);

    const ev = document.createElement("div"), emit = (n) => ev.dispatchEvent(new Event(n));
    let st = "unstarted", time = 0, dur = 0, vol = 1, muted = false, ready = false, lastTick = Date.now();
    const sync = (s) => {
      if (!s || typeof s !== "object") return;
      if (typeof s.state === "string") st = s.state;
      if (isFinite(s.time)) { time = s.time; lastTick = Date.now(); }
      if (s.duration > 0 && s.duration !== dur) { dur = s.duration; emit("durationchange"); }
      if (isFinite(s.volume)) vol = s.volume;
      if (typeof s.muted === "boolean") muted = s.muted;
    };
    const playing = (s) => { sync(s); st = "playing"; lastTick = Date.now(); emit("play"); emit("playing"); };
    P.on("inited", (s) => { ready = true; sync(s); if (!dur) { try { dur = P.getDuration() || 0; } catch (_) {} } emit("loadedmetadata"); emit("durationchange"); emit("canplay"); });
    P.on("started", playing);
    P.on("resumed", playing);
    P.on("paused", (s) => { sync(s); st = "paused"; emit("pause"); });
    P.on("ended", (s) => { sync(s); st = "ended"; emit("pause"); emit("ended"); });
    P.on("timeupdate", (s) => { sync(s); emit("timeupdate"); });
    P.on("volumechange", (s) => { sync(s); emit("volumechange"); });
    P.on("error", () => { st = "error"; v.error = new Error("VK: video tidak dapat dimainkan"); emit("error"); });
    P.on("adStarted", () => emit("adstart"));
    P.on("adCompleted", () => emit("adend"));
    const now = () => (st === "playing" ? Math.min(dur || Infinity, time + (Date.now() - lastTick) / 1000) : time);
    const tick = setInterval(() => { if (st === "playing") emit("timeupdate"); }, 250); // VK hanya hantar timeupdate jarang → ditokok sendiri supaya garis kemajuan licin

    const v = {
      error: null, style: fr.style, videoHeight: 0, buffered: { length: 0 }, playbackRate: 1,
      addEventListener: (n, f, opt) => ev.addEventListener(n, f, opt),
      removeEventListener: (n, f, opt) => ev.removeEventListener(n, f, opt),
      setAttribute() {},
      load() {},
      play() { try { P.play(); } catch (_) {} return Promise.resolve(); },
      pause() { try { P.pause(); } catch (_) {} },
      get paused() { return st !== "playing"; },
      get ended() { return st === "ended"; },
      get readyState() { return ready ? 4 : 0; },
      get duration() { return dur; },
      get currentTime() { return now(); },
      set currentTime(t) { time = Math.max(0, +t || 0); lastTick = Date.now(); try { P.seek(Math.floor(time)); } catch (_) {} emit("seeked"); emit("timeupdate"); },
      get volume() { return vol; },
      set volume(x) { vol = x; try { P.setVolume(x); } catch (_) {} emit("volumechange"); },
      get muted() { return muted; },
      set muted(m) { muted = !!m; try { m ? P.mute() : P.unmute(); } catch (_) {} emit("volumechange"); },
    };
    const art = { video: v, hls: null, destroy() { clearInterval(tick); try { P.destroy(); } catch (_) {} $p.remove(); } };
    return { art, $p, v };
  }

  /**
   * mount(box, { url, title, episode, hasPrev, hasNext, onPrev, onNext, onEnded, onBack, onError })
   * → { destroy(), toggleFs(), art }
   */
  async function mount(box, o) {
    const vk = o.engine === "vk"; // v94: server utama = pemain VK (iframe) dengan kawalan sendiri
    if (!vk) {
      await load(VENDOR + "artplayer.min.js");
      if (isHls(o.url)) await load(VENDOR + "hls.min.js").catch(() => {});
    }

    // v54: ArtPlayer secara bawaan pause/play bila video disentuh (1 ketukan di mobile, klik di desktop) dan fullscreen bila dwi-klik.
    // Semua itu dimatikan: 1 ketukan = tunjuk/sorok kawalan; pause hanya lewat butang ⏸ atau double-tap tengah (diurus overlay di bawah).
    try { Artplayer.MOBILE_CLICK_PLAY = false; Artplayer.MOBILE_DBCLICK_PLAY = false; Artplayer.DBCLICK_FULLSCREEN = false; Artplayer.AUTO_PLAYBACK_MAX = 0; } catch (_) {}

    const host = document.createElement("div");
    host.className = "art-host";
    box.appendChild(host);

    // ---------- sumber: langsung dulu; gagal → laluan alternatif /api/stream (Referer/Origin diset server) → baru lapor ralat ----------
    const BASE = String((typeof window !== "undefined" && window.DR_PROXY) || "").replace(/\/+$/, "");
    let streamOk;
    const streamReady = () => streamOk || (streamOk = fetch(BASE + "/api/stream?probe=1", { cache: "no-store" }).then((r) => r.status === 204).catch(() => false));
    const viaProxy = (u) => { const rf = (window.DR_REFS || {})[u]; return BASE + "/api/stream?u=" + encodeURIComponent(u) + (rf ? "&ref=" + encodeURIComponent(rf) : ""); };
    const note = (ok) => { try { window.Sanka && Sanka.noteServer && Sanka.noteServer(o.url, ok); } catch (_) {} };
    let curSrc = o.url, proxied = false, started = false, dead = false, stallT = null;

    let hls = null;
    const startHls = (video, url, a) => {
      if (hls) { try { hls.destroy(); } catch (_) {} hls = null; }
      hls = new Hls({ abrEwmaDefaultEstimate: 5000000, maxBufferLength: 40, startFragPrefetch: true, enableWorker: true, manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3 });
      if (a) a.hls = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => buildLevels());
      hls.on(Hls.Events.LEVEL_SWITCHED, () => updateQ());
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && started) hls.startLoad();
        else if (d.type === Hls.ErrorTypes.MEDIA_ERROR && started) hls.recoverMediaError();
        else failOver(d);
      });
    };
    let vkk = null;
    if (vk) { try { vkk = await makeVK(host, o); } catch (e) { host.remove(); throw e; } }
    const art = vk ? vkk.art : new Artplayer({
      container: host,
      url: o.url,
      type: isHls(o.url) ? "m3u8" : "",
      autoplay: false, muted: false, volume: 1,
      playsInline: true, autoSize: false, autoMini: false, autoOrientation: false,
      setting: false, pip: false, fullscreen: false, fullscreenWeb: false, playbackRate: false,
      aspectRatio: false, flip: false, screenshot: false, subtitleOffset: false, miniProgressBar: false,
      lock: false, gesture: false, fastForward: false, hotkey: false, autoPlayback: false,
      backdrop: false, mutex: true, theme: "#e50914", controls: [], contextmenu: [], layers: [],
      moreVideoAttr: { preload: "auto" },
      customType: {
        m3u8(video, url, a) {
          if (window.Hls && Hls.isSupported()) {
            startHls(video, url, a);
            a.on("destroy", () => { try { hls && hls.destroy(); } catch (_) {} });
          } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = url; // Safari / iOS: HLS native
          } else setTimeout(() => failOver(new Error("HLS tidak didukung")), 0);
        },
      },
    });

    const $p = vk ? vkk.$p : art.template.$player;
    const v = vk ? vkk.v : art.video;
    v.setAttribute("webkit-playsinline", "");
    $p.classList.add("pl-root");
    // pengaman tambahan: klik yang sampai ke <video> tidak dibenarkan menjalankan toggle bawaan ArtPlayer
    $p.addEventListener("click", (e) => { if (e.target === v) e.stopImmediatePropagation(); }, true);
    $p.addEventListener("dblclick", (e) => { if (e.target === v) e.stopImmediatePropagation(); }, true);

    async function failOver(err) {
      if (dead) return;
      if (vk) { note(false); try { console.warn("[DongRun] VK gagal:", o.url, err && err.message); } catch (_) {} o.onError && o.onError(err); return; }
      if (!proxied && o.url && !o.noProxy && (await streamReady())) {
        proxied = true; started = false;
        clearTimeout(stallT);
        toast("Mencuba laluan alternatif…");
        ui.classList.add("pl-wait");
        curSrc = viaProxy(o.url);
        if (isHls(o.url) && window.Hls && Hls.isSupported()) startHls(v, curSrc, art);
        else { v.src = curSrc; v.load(); v.play().catch(() => {}); }
        arm();
        return;
      }
      note(false);
      // v65: tunjuk host + sebab gagal supaya jelas server mana yang bermasalah (dan simpan URL untuk /api/stream?u=…&dbg=1)
      try {
        const why = String((err && (err.message || err.details || err.type)) || err || "gagal");
        console.warn("[DongRun] sumber gagal:", o.url, why);
        localStorage.setItem("dr:lastfail", JSON.stringify({ u: o.url, e: why, t: Date.now() }));
      } catch (_) {}
      o.onError && o.onError(err);
    }
    // sumber yang "diam" (tiada metadata dalam 20 dtk) dianggap gagal juga
    function arm() { clearTimeout(stallT); stallT = setTimeout(() => { if (!started && !dead) failOver(new Error("timeout")); }, vk ? 15000 : 8000); } // v81: 20s → 12s (langsung) + 12s (laluan alternatif); dulu sampai 40s sebelum pindah server

    // ---------- UI ----------
    const ui = document.createElement("div");
    ui.className = "pl-ui pl-show";
    ui.innerHTML = `
      <div class="pl-stage"></div>
      <div class="pl-shade"></div>
      <div class="pl-top pl-grp">
        <button class="pl-ic pl-cb pl-back" aria-label="Kembali">${IC.back}</button>
        <div class="pl-title"><b>${esc(o.title)}</b>${o.episode !== "" && o.episode != null ? `<span>Episode ${esc(o.episode)}</span>` : ""}</div>
        <img class="pl-brand" src="/img/logo.png" alt="DongRun" draggable="false">
        <div class="pl-tr">
          <button class="pl-ic pl-cb pl-linkbtn" aria-label="Salin pautan">${IC.link}</button>
          <button class="pl-ic pl-cb pl-pipbtn" aria-label="Gambar dalam gambar">${IC.pip}</button>
        </div>
      </div>
      <div class="pl-side pl-left" data-k="b">
        <span class="pl-pct">100%</span><div class="pl-vbar"><i></i></div><span class="pl-sico">${IC.sun}</span>
      </div>
      <div class="pl-side pl-right" data-k="v">
        <span class="pl-pct">100%</span><div class="pl-vbar"><i></i></div><span class="pl-sico">${IC.vol}</span>
      </div>
      <div class="pl-rip pl-rl"><span>${IC.back10}</span><b>-10 dtk</b></div>
      <div class="pl-rip pl-rr"><span>${IC.fwd10}</span><b>+10 dtk</b></div>
      <div class="pl-flash"></div>
      <div class="pl-spin"></div>
      <div class="pl-mid pl-grp">
        <button class="pl-ic pl-cb pl-prev" aria-label="Episode sebelumnya">${IC.prev}</button>
        <button class="pl-ic pl-cb pl-play" aria-label="Putar / Jeda">${IC.play}</button>
        <button class="pl-ic pl-cb pl-next" aria-label="Episode berikutnya">${IC.next}</button>
      </div>
      <div class="pl-bot pl-grp">
        <div class="pl-row">
          <span class="pl-time"><span class="pl-cur">00:00</span><span class="pl-sl"> / </span><span class="pl-dur">00:00</span></span>
          <div class="pl-opts">
            <button class="pl-ic pl-volbtn" aria-label="Senyap / bunyi">${IC.vol}</button>
            <div class="pl-qwrap"><button class="pl-ic pl-gear" aria-label="Tetapan">${IC.gear}</button><div class="pl-menu" hidden></div></div>
            <button class="pl-ic pl-fsbtn" aria-label="Layar penuh">${IC.fsIn}</button>
          </div>
        </div>
        <div class="pl-seek"><div class="pl-track"><b class="pl-buf"></b><b class="pl-fill"></b><em class="pl-knob"></em></div></div>
      </div>
      <div class="pl-mini"><i></i></div>
      <button class="pl-ic pl-unlock" aria-label="Buka kunci">${IC.unlock}</button>
      <div class="pl-toast"></div>`;
    $p.appendChild(ui);
    const $ = (s) => ui.querySelector(s);
    const $$ = (s) => [...ui.querySelectorAll(s)];

    // ---------- koordinat tempatan (benar walau pemain diputar 90° di mod layar penuh) ----------
    let rotated = false;
    const loc = (e, el) => {
      const r = el.getBoundingClientRect();
      return rotated
        ? { x: e.clientY - r.top, y: r.right - e.clientX, w: r.height, h: r.width }
        : { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    };

    // ---------- tampil / sembunyi ----------
    // Auto-hide: IDLE ms tanpa sentuhan → kawalan hilang (saat main). Saat pause: kawalan tetap, hanya bar kecerahan/volume/kunci hilang (pl-idle).
    const IDLE = 3000;
    let hideT = null, locked = false, menuOpen = false;
    const showUI = (hold) => {
      ui.classList.add("pl-show");
      ui.classList.remove("pl-idle");
      clearTimeout(hideT);
      if (hold || menuOpen) return;
      hideT = setTimeout(() => {
        if (menuOpen || dragging) return;
        if (v.paused) ui.classList.add("pl-idle"); else ui.classList.remove("pl-show");
      }, IDLE);
    };
    const hideUI = () => { if (menuOpen) closeMenu(); clearTimeout(hideT); ui.classList.remove("pl-show", "pl-idle"); };
    const toast = (msg) => {
      const t = $(".pl-toast"); t.textContent = msg; t.classList.add("on");
      clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("on"), 900);
    };
    const flash = (svg) => { const f = $(".pl-flash"); f.innerHTML = svg; f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); };

    // ---------- play / pause (HANYA butang ⏸ atau double-tap tengah) ----------
    const syncPlay = () => { $(".pl-play").innerHTML = v.paused ? IC.play : IC.pause; ui.classList.toggle("pl-paused", v.paused); };
    const toggle = () => { v.paused ? v.play().catch(() => {}) : v.pause(); };
    $(".pl-play").onclick = () => { toggle(); showUI(); };
    v.addEventListener("play", () => { syncPlay(); showUI(); });
    v.addEventListener("pause", () => { syncPlay(); showUI(); });
    v.addEventListener("waiting", () => ui.classList.add("pl-wait"));
    ["playing", "canplay", "seeked"].forEach((e) => v.addEventListener(e, () => ui.classList.remove("pl-wait")));
    v.addEventListener("playing", () => { if (!started) { started = true; clearTimeout(stallT); if (!proxied) note(true); } });
    v.addEventListener("loadedmetadata", () => { started = true; clearTimeout(stallT); });
    v.addEventListener("ended", () => { showUI(); o.onEnded && o.onEnded(); });
    v.addEventListener("error", () => { if (!hls) failOver(v.error); });
    arm();

    // ---------- prev / next ----------
    const pv = $(".pl-prev"), nx = $(".pl-next");
    pv.disabled = !o.hasPrev; nx.disabled = !o.hasNext;
    pv.onclick = () => o.hasPrev && o.onPrev && o.onPrev();
    nx.onclick = () => o.hasNext && o.onNext && o.onNext();

    // ---------- progress / masa ----------
    const fill = $(".pl-fill"), buf = $(".pl-buf"), knob = $(".pl-knob"), curEl = $(".pl-cur"), durEl = $(".pl-dur"), mini = $(".pl-mini i");
    let dragging = false, dragT = 0;
    const paintTime = () => {
      const d = v.duration || 0, c = dragging ? dragT : v.currentTime;
      const pct = d && isFinite(d) ? clamp(c / d, 0, 1) * 100 : 0;
      fill.style.width = pct + "%"; knob.style.left = pct + "%"; mini.style.width = pct + "%";
      curEl.textContent = fmt(c); durEl.textContent = d && isFinite(d) ? fmt(d) : "--:--";
      try { const b = v.buffered; buf.style.width = d && b.length ? (b.end(b.length - 1) / d) * 100 + "%" : "0%"; } catch (_) {}
    };
    ["timeupdate", "progress", "loadedmetadata", "durationchange"].forEach((e) => v.addEventListener(e, paintTime));
    const seekFrom = (e) => {
      const l = loc(e, $(".pl-track"));
      dragT = clamp(l.x / l.w, 0, 1) * (v.duration || 0);
      paintTime();
    };
    const seekEl = $(".pl-seek");
    seekEl.addEventListener("pointerdown", (e) => { dragging = true; seekEl.setPointerCapture(e.pointerId); seekFrom(e); showUI(true); });
    seekEl.addEventListener("pointermove", (e) => { if (dragging) { seekFrom(e); toast(fmt(dragT) + " / " + fmt(v.duration)); } });
    const endSeek = () => { if (!dragging) return; dragging = false; if (v.duration) v.currentTime = dragT; paintTime(); showUI(); };
    seekEl.addEventListener("pointerup", endSeek);
    seekEl.addEventListener("pointercancel", endSeek);
    const seekBy = (sec) => { if (!v.duration) return; v.currentTime = clamp(v.currentTime + sec, 0, v.duration); paintTime(); };

    // ---------- kecerahan & volume (bar tegak + swipe) ----------
    const sides = {
      b: { el: $(".pl-left"), min: B_MIN, max: B_MAX, get: () => prefs.b ?? 100, set(x) { prefs.b = Math.round(x); v.style.filter = `brightness(${prefs.b / 100})`; } },
      v: { el: $(".pl-right"), min: 0, max: 100, get: () => Math.round((v.muted ? 0 : v.volume) * 100), set(x) { v.muted = x <= 0; v.volume = clamp(x / 100, 0, 1); prefs.v = Math.round(x); } },
    };
    const paintSide = (k) => {
      const s = sides[k], val = s.get(), pct = ((val - s.min) / (s.max - s.min)) * 100;
      s.el.querySelector("i").style.height = clamp(pct, 0, 100) + "%";
      s.el.querySelector(".pl-pct").textContent = val + "%";
      if (k === "v") { const ic = val === 0 ? IC.mute : IC.vol; s.el.querySelector(".pl-sico").innerHTML = ic; $(".pl-volbtn").innerHTML = ic; }
    };
    let sideT = null;
    const flashSide = (k) => { sides[k].el.classList.add("pl-adj"); clearTimeout(sideT); sideT = setTimeout(() => $$(".pl-side").forEach((x) => x.classList.remove("pl-adj")), 900); };
    const setSide = (k, x) => { const s = sides[k]; s.set(clamp(x, s.min, s.max)); paintSide(k); savePrefs(); flashSide(k); };
    sides.b.set(prefs.b ?? 100);
    if (prefs.v != null) { v.volume = clamp(prefs.v / 100, 0, 1); }
    paintSide("b"); paintSide("v");
    v.addEventListener("volumechange", () => paintSide("v"));
    $(".pl-volbtn").onclick = () => {
      if (v.muted || v.volume === 0) { v.muted = false; if (v.volume === 0) v.volume = 0.5; }
      else v.muted = true;
      paintSide("v"); flashSide("v"); showUI();
    };

    $$(".pl-side").forEach((el) => {
      const k = el.dataset.k, bar = el.querySelector(".pl-vbar");
      const at = (e) => { const l = loc(e, bar), s = sides[k]; setSide(k, s.min + (1 - clamp(l.y / l.h, 0, 1)) * (s.max - s.min)); };
      let on = false;
      el.addEventListener("pointerdown", (e) => { on = true; el.setPointerCapture(e.pointerId); at(e); showUI(true); });
      el.addEventListener("pointermove", (e) => { if (on) at(e); });
      const up = () => { if (on) { on = false; showUI(); } };
      el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });

    // ---------- gestur di layar ----------
    //  • 1 ketukan (di mana-mana, termasuk TENGAH)  → hanya tunjuk / sorok kawalan. TIDAK pause.
    //  • double-tap kiri (<35%) = -10 dtk · kanan (>65%) = +10 dtk (ketuk terus-menerus = +10 lagi) · tengah = ▶/⏸
    //  • swipe tegak kiri = kecerahan, kanan = volume · swipe mendatar = cari (seek)
    const stage = $(".pl-stage");
    let g = null, lastTap = { t: 0, side: "" }, accV = 0, accT = null, lastSide = "";
    const ripple = (side, total) => {
      const el = $(side === "l" ? ".pl-rl" : ".pl-rr");
      el.querySelector("b").textContent = (side === "l" ? "-" : "+") + total + " dtk";
      el.classList.remove("go"); void el.offsetWidth; el.classList.add("go");
    };
    stage.addEventListener("pointerdown", (e) => {
      if (menuOpen) closeMenu();
      stage.setPointerCapture(e.pointerId);
      const l = loc(e, stage);
      g = { x: l.x, y: l.y, t: Date.now(), zone: l.x / l.w, w: l.w, h: l.h, mode: null, base: null, from: v.currentTime };
    });
    stage.addEventListener("pointermove", (e) => {
      if (!g || locked) return;
      const l = loc(e, stage), dx = l.x - g.x, dy = l.y - g.y;
      if (!g.mode && Math.hypot(dx, dy) > 12) {
        if (Math.abs(dy) > Math.abs(dx) && (g.zone < 0.4 || g.zone > 0.6)) { g.mode = g.zone < 0.5 ? "b" : "v"; g.base = sides[g.mode].get(); }
        else if (Math.abs(dx) > Math.abs(dy) && v.duration) g.mode = "x";
        else g.mode = "n"; // swipe tegak di tengah — diabaikan
      }
      if (g.mode === "b" || g.mode === "v") {
        const s = sides[g.mode];
        setSide(g.mode, g.base + (-dy / (g.h * 0.75)) * (s.max - s.min));
        showUI(true);
      } else if (g.mode === "x") {
        g.to = clamp(g.from + (dx / g.w) * Math.min(120, v.duration), 0, v.duration);
        toast(fmt(g.to) + " / " + fmt(v.duration));
      }
    });
    const gEnd = (e) => {
      if (!g) return;
      const m = g; g = null;
      if (m.mode === "b" || m.mode === "v") { showUI(); return; }
      if (m.mode === "x") { if (m.to != null) { v.currentTime = m.to; paintTime(); } return; }
      if (m.mode === "n" || Date.now() - m.t > 450) return;
      // ---- ketukan ----
      if (locked) { ui.classList.toggle("pl-unl", !ui.classList.contains("pl-unl")); clearTimeout(gEnd._t); gEnd._t = setTimeout(() => ui.classList.remove("pl-unl"), IDLE); return; }
      const now = Date.now();
      const side = m.zone < 0.35 ? "l" : m.zone > 0.65 ? "r" : "c";
      if (now - lastTap.t < 320 && lastTap.side === side) { // ketukan ke-2 (atau berikutnya) = double-tap
        clearTimeout(gEnd._single);
        lastTap = { t: now, side };
        if (side === "c") { lastTap.t = 0; toggle(); flash(v.paused ? IC.play : IC.pause); showUI(); return; }
        clearTimeout(accT); accV = (lastSide === side ? accV : 0) + 10; lastSide = side; accT = setTimeout(() => { accV = 0; lastSide = ""; }, 800);
        seekBy(side === "l" ? -10 : 10);
        ripple(side, accV);
        showUI();
        return;
      }
      lastTap = { t: now, side };
      clearTimeout(gEnd._single);
      // ketukan tunggal: hanya tunjuk / sorok kawalan (BUKAN pause)
      gEnd._single = setTimeout(() => {
        if (ui.classList.contains("pl-show") && !ui.classList.contains("pl-idle") && !v.paused) hideUI(); else showUI();
      }, 260);
    };
    stage.addEventListener("pointerup", gEnd);
    stage.addEventListener("pointercancel", () => { g = null; });

    // ---------- tetapan (gear): Kualiti · Kecepatan · Skala layar · Kunci layar ----------
    const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
    const gear = $(".pl-gear"), menu = $(".pl-menu");
    let curLevel = -1, spd = 1, fit = false, page = "root", qText = "Auto", qMulti = false;
    const spdTxt = (x) => (x === 1 ? "Normal" : x + "x");
    function renderMenu() {
      if (page === "q") {
        const rows = (hls && hls.levels ? hls.levels : []).map((l, i) => ({ i, label: l.height ? l.height + "p" : Math.round(l.bitrate / 1000) + "k", h: l.height || 0 })).sort((a, b) => b.h - a.h || b.i - a.i);
        menu.innerHTML = `<button data-go="root" class="pl-mh">‹ Kualiti</button><button data-l="-1" class="${curLevel < 0 ? "on" : ""}">Auto</button>` + rows.map((r) => `<button data-l="${r.i}" class="${curLevel === r.i ? "on" : ""}">${esc(r.label)}</button>`).join("");
      } else if (page === "s") {
        menu.innerHTML = `<button data-go="root" class="pl-mh">‹ Kecepatan</button>` + SPEEDS.map((x) => `<button data-s="${x}" class="${x === spd ? "on" : ""}">${spdTxt(x)}</button>`).join("");
      } else {
        menu.innerHTML = (vk ? "" : `<button data-go="q"><span>Kualiti</span><em>${esc(qText)}</em></button><button data-go="s"><span>Kecepatan</span><em>${spdTxt(spd)}</em></button><button data-act="fit"><span>Skala layar</span><em>${fit ? "Fill" : "Fit"}</em></button>`) + `<button data-act="lock"><span>Kunci layar</span></button>`;
      }
    }
    const closeMenu = () => { menu.hidden = true; menuOpen = false; page = "root"; };
    const openMenu = () => { page = "root"; renderMenu(); menu.hidden = false; menuOpen = true; showUI(true); };
    function updateQ() {
      if (hls && hls.levels && hls.levels.length) {
        qText = hls.autoLevelEnabled || curLevel < 0 ? "Auto" : (hls.levels[curLevel] && hls.levels[curLevel].height ? hls.levels[curLevel].height + "p" : "Lv " + (curLevel + 1));
      } else if (v.videoHeight) qText = v.videoHeight + "p";
      qMulti = !!(hls && hls.levels && hls.levels.length > 1);
      if (menuOpen) renderMenu();
    }
    function buildLevels() { updateQ(); }
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.go) {
        if (b.dataset.go === "q" && !qMulti) { toast(v.videoHeight ? "Kualitas: " + v.videoHeight + "p" : "Hanya satu kualitas"); return; }
        page = b.dataset.go; renderMenu(); return;
      }
      if (b.dataset.l != null) { if (!hls) return; curLevel = +b.dataset.l; hls.currentLevel = curLevel; closeMenu(); updateQ(); showUI(); return; }
      if (b.dataset.s) { spd = +b.dataset.s; v.playbackRate = spd; page = "root"; renderMenu(); showUI(true); return; }
      if (b.dataset.act === "fit") { fit = !fit; v.style.objectFit = fit ? "cover" : "contain"; toast(fit ? "Fill" : "Fit"); renderMenu(); showUI(true); return; }
      if (b.dataset.act === "lock") { closeMenu(); setLock(true); }
    });
    gear.addEventListener("click", () => (menuOpen ? (closeMenu(), showUI()) : openMenu()));
    v.addEventListener("loadedmetadata", updateQ);
    v.addEventListener("resize", updateQ);

    // ---------- pautan & gambar-dalam-gambar ----------
    $(".pl-linkbtn").onclick = async () => {
      const u = location.href;
      try { await navigator.clipboard.writeText(u); toast("Pautan disalin"); }
      catch (_) {
        try { const t = document.createElement("textarea"); t.value = u; t.style.cssText = "position:fixed;opacity:0"; ui.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast("Pautan disalin"); }
        catch (__) { toast("Gagal menyalin"); }
      }
      showUI();
    };
    const pipBtn = $(".pl-pipbtn");
    if (!((document.pictureInPictureEnabled && v.requestPictureInPicture) || v.webkitSupportsPresentationMode)) pipBtn.hidden = true;
    pipBtn.onclick = async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else if (v.requestPictureInPicture) await v.requestPictureInPicture();
        else v.webkitSetPresentationMode("picture-in-picture");
      } catch (_) { toast("PiP tidak tersedia"); }
      showUI();
    };

    // ---------- layar penuh WAJIB melintang ----------
    // 1) Fullscreen API + screen.orientation.lock("landscape")  (Android / desktop)
    // 2) kalau lock ditolak ATAU layar masih portrait selepas lock → putar CSS 90° (sama seperti pemain iframe)
    // 3) iPhone (tiada Fullscreen API untuk elemen) → layar penuh semu + putar CSS 90°
    const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const reqFs = box.requestFullscreen || box.webkitRequestFullscreen; // v54: elemen fullscreen = kotak luar; yang diputar ialah `host` di dalamnya (elemen fullscreen sendiri dipaksa 100%×100% oleh pelayar, tak boleh diputar)
    const outFs = document.exitFullscreen || document.webkitExitFullscreen;
    const canFs = !!(reqFs && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
    const coarse = !!(window.matchMedia && matchMedia("(pointer:coarse)").matches);
    const root = document.documentElement;
    let fake = false, lockFailed = false, lockT = null;
    const isFs = () => fsEl() === box || fake;
    const isPortrait = () => window.innerHeight > window.innerWidth;
    const lockLand = async () => {
      lockFailed = true;
      try { if (screen.orientation && screen.orientation.lock) { await screen.orientation.lock("landscape"); lockFailed = false; } } catch (_) {}
      applyRot();
      clearTimeout(lockT);
      lockT = setTimeout(() => { if (isFs() && coarse && isPortrait()) { lockFailed = true; applyRot(); } }, 700); // "berhasil" tapi layar tetap portrait → putar CSS
    };
    const unlockLand = () => { clearTimeout(lockT); try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (_) {} };
    function applyRot() {
      rotated = isFs() && coarse && isPortrait() && (fake || lockFailed);
      host.classList.toggle("pl-hrot", rotated);
    }
    function syncFs() {
      const on = isFs();
      $p.classList.toggle("pl-fs", on);
      host.classList.toggle("pl-hfake", fake);
      root.classList.toggle("pl-noscroll", on);
      $(".pl-fsbtn").innerHTML = on ? IC.fsOut : IC.fsIn;
      if (on && fsEl() === box) lockLand(); else if (!on) { lockFailed = false; unlockLand(); }
      applyRot();
    }
    async function enterFs() {
      fake = false;
      if (canFs) {
        try { await reqFs.call(box, { navigationUI: "hide" }); } catch (_) { fake = true; }
      } else fake = true;
      syncFs();
      if (fsEl() === box) await lockLand(); // dipanggil tepat selepas gesture pengguna
    }
    async function exitFs() {
      if (fsEl() === box && outFs) { try { await outFs.call(document); } catch (_) {} }
      fake = false;
      syncFs();
    }
    const toggleFs = () => (isFs() ? exitFs() : enterFs());
    const onFsChange = () => syncFs(); // termasuk keluar lewat Esc / gesture sistem
    ["fullscreenchange", "webkitfullscreenchange"].forEach((e) => document.addEventListener(e, onFsChange));
    ["resize", "orientationchange"].forEach((e) => window.addEventListener(e, applyRot));
    $(".pl-fsbtn").onclick = () => { toggleFs(); showUI(); };
    $(".pl-back").onclick = () => { if (isFs()) exitFs(); else o.onBack && o.onBack(); };

    // ---------- kunci layar ----------
    const setLock = (on) => {
      locked = on; ui.classList.toggle("pl-locked", on); ui.classList.remove("pl-unl");
      if (on) { closeMenu(); ui.classList.remove("pl-show"); ui.classList.add("pl-unl"); setTimeout(() => ui.classList.remove("pl-unl"), IDLE); toast("Layar dikunci"); }
      else { showUI(); toast("Kunci dibuka"); }
    };
    $(".pl-unlock").onclick = () => setLock(false);

    // ---------- papan kekunci ----------
    const onKey = (e) => {
      if (locked || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ""))) return;
      if (e.code === "Space") { e.preventDefault(); toggle(); showUI(); }
      else if (e.code === "ArrowRight") { seekBy(10); toast("+10 dtk"); showUI(); }
      else if (e.code === "ArrowLeft") { seekBy(-10); toast("-10 dtk"); showUI(); }
      else if (e.code === "KeyF") toggleFs();
    };
    document.addEventListener("keydown", onKey);

    // iklan VK: lapisan kawalan dilepaskan supaya iklan boleh disentuh / dilangkau
    if (vk) {
      v.addEventListener("adstart", () => { ui.style.pointerEvents = "none"; ui.classList.remove("pl-show"); });
      v.addEventListener("adend", () => { ui.style.pointerEvents = ""; showUI(); });
    }
    syncPlay(); paintTime(); updateQ();
    v.play().catch(() => showUI()); // autoplay mungkin diblokir → tampil kontrol

    return {
      art,
      host,
      engine: o.engine || "art",
      isFs,
      toggleFs,
      destroy() {
        dead = true;
        clearTimeout(stallT); clearTimeout(hideT); clearTimeout(sideT);
        document.removeEventListener("keydown", onKey);
        [("fullscreenchange"), ("webkitfullscreenchange")].forEach((e) => document.removeEventListener(e, onFsChange));
        ["resize", "orientationchange"].forEach((e) => window.removeEventListener(e, applyRot));
        if (fsEl() === box && outFs) { try { outFs.call(document); } catch (_) {} }
        fake = false; root.classList.remove("pl-noscroll"); unlockLand();
        try { art.destroy(true); } catch (_) {}
        host.remove();
      },
    };
  }

  return { mount, isDirect, isHls };
})();
