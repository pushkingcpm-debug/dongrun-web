/* DongRun local store — watchlist, riwayat, profil, pengaturan (localStorage) */
const DongRunStore = (() => {
  const mem = {};
  function read(key, def) {
    try {
      const v = localStorage.getItem("dongrun:" + key);
      return v == null ? def : JSON.parse(v);
    } catch (_) {
      return key in mem ? mem[key] : def;
    }
  }
  function write(key, val) {
    mem[key] = val;
    try { localStorage.setItem("dongrun:" + key, JSON.stringify(val)); } catch (_) {}
  }

  const authUser = () => (typeof DongRunAuth !== "undefined" ? DongRunAuth.user() : null); // akun masuk → nama = username akun
  const prof = () => ({ name: "Tetamu", avatar: "", banner: "", frame: 0, ...read("profile", {}), ...(authUser() ? { name: authUser().name } : {}) });
  const slim = (i) => ({ slug: i.slug, title: i.title, image: i.image, type: i.type, status: i.status, latestEpisode: i.latestEpisode });

  const S_level = () => Math.min(99, 1 + Math.floor(read("seen", read("history", []).map((h) => h.episodeSlug)).length / 5));

  return {
    // watchlist
    watchlist: () => read("watchlist", []),
    inWatchlist: (slug) => read("watchlist", []).some((i) => i.slug === slug),
    toggleWatchlist(item) {
      let list = read("watchlist", []);
      const has = list.some((i) => i.slug === item.slug);
      list = has ? list.filter((i) => i.slug !== item.slug) : [slim(item), ...list];
      write("watchlist", list);
      return !has;
    },
    // history: newest first, one entry per series
    history: () => read("history", []),
    addHistory(entry) {
      const seen = read("seen", read("history", []).map((h) => h.episodeSlug));
      if (!seen.includes(entry.episodeSlug)) seen.push(entry.episodeSlug);
      write("seen", seen);
      const list = read("history", []).filter((h) => h.slug !== entry.slug);
      list.unshift({ ...entry, t: Date.now() });
      write("history", list.slice(0, 60));
    },
    isSeen: (epSlug) => read("seen", read("history", []).map((h) => h.episodeSlug)).includes(epSlug), // v61
    seenList: () => read("seen", read("history", []).map((h) => h.episodeSlug)),
    // v62: semua komentar sendiri merentas siri
    myComments() {
      const out = [];
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("dongrun:comments:")) { const slug = k.slice(17); (JSON.parse(localStorage.getItem(k)) || []).forEach((c) => out.push({ ...c, slug })); } } } catch (_) {}
      Object.keys(mem).filter((k) => k.startsWith("comments:") && !out.length).forEach((k) => (mem[k] || []).forEach((c) => out.push({ ...c, slug: k.slice(9) })));
      return out.sort((a, b) => (b.t || 0) - (a.t || 0));
    },
    clearHistory: () => write("history", []),
    // reminders (bell on schedule)
    reminders: () => read("reminders", []),
    toggleReminder(slug) {
      let r = read("reminders", []);
      const has = r.includes(slug);
      r = has ? r.filter((s) => s !== slug) : [...r, slug];
      write("reminders", r);
      return !has;
    },
    // statistik profil
    totalWatched: () => read("seen", read("history", []).map((h) => h.episodeSlug)).length,
    watchMinutes: () => Math.floor(read("watchsec", 0) / 60),
    addWatchSeconds: (n) => write("watchsec", read("watchsec", 0) + n),
    // profile & settings
    profile: prof,
    setProfile: (p) => write("profile", p),
    settings: () => ({ notif: true, quality: "auto", lang: "id", theme: "dark", rating: 0, skipIntro: false, introSec: 85, ...read("settings", {}) }),
    setSetting(k, v) { write("settings", { ...read("settings", {}), [k]: v }); },
    autoNext: () => read("autonext", true),
    setAutoNext: (v) => write("autonext", !!v),
    // level akun (v48): naik tiap 5 episode ditonton, maks Lv. 99 — Developer selalu "MAX" (ditentukan di tampilan)
    level: () => Math.min(99, 1 + Math.floor(read("seen", read("history", []).map((h) => h.episodeSlug)).length / 5)),
    // komentar (lokal, per perangkat) — dipakai halaman Detail & Tonton
    comments: (slug) => read("comments:" + slug, []),
    addComment(slug, text, ep) {
      const c = read("comments:" + slug, []);
      const u = authUser();
      c.unshift({ name: u ? prof().display || (u.role === "dev" ? "DONGRUNMU" : u.name) : prof().name, role: u && u.role === "dev" ? "dev" : "", lv: S_level(), ep: ep || "", likes: 0, liked: false, text, t: Date.now() });
      write("comments:" + slug, c.slice(0, 50));
    },
    likeComment(slug, t) {
      const c = read("comments:" + slug, []);
      const m = c.find((x) => x.t === t);
      if (!m) return null;
      m.liked = !m.liked;
      m.likes = Math.max(0, (m.likes || 0) + (m.liked ? 1 : -1));
      write("comments:" + slug, c);
      return m;
    },
    // laporan masalah video (disimpan lokal; belum ada server penerima)
    addReport(r) { write("reports", [{ ...r, t: Date.now() }, ...read("reports", [])].slice(0, 30)); },
    resetAll() {
      try { Object.keys(localStorage).filter((k) => k.startsWith("dongrun:comments:")).forEach((k) => localStorage.removeItem(k)); } catch (_) {}
      Object.keys(mem).filter((k) => k.startsWith("comments:")).forEach((k) => delete mem[k]);
      ["seen", "watchsec", "watchlist", "history", "reminders", "profile", "autonext", "settings", "reports"].forEach((k) => { delete mem[k]; try { localStorage.removeItem("dongrun:" + k); } catch (_) {} });
    },
  };
})();
