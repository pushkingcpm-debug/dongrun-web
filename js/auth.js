/* DongRun akun (v38) — Masuk / Daftar lewat /auth/* (Cloudflare Pages worker). Tetamu tetap bisa menonton tanpa akun.
 * Peran (user | dev) selalu datang dari server (token ditandatangani) dan diperbarui tiap aplikasi dibuka; mengubah localStorage tidak memberi lencana asli. */
const DongRunAuth = (() => {
  const KEY = "dongrun:auth";
  let sess = null;
  try { sess = JSON.parse(localStorage.getItem(KEY)); } catch (_) {}
  if (!sess || !sess.token || !sess.name) sess = null;
  const save = () => { try { sess ? localStorage.setItem(KEY, JSON.stringify(sess)) : localStorage.removeItem(KEY); } catch (_) {} };

  async function call(path, body) {
    let res, j;
    try {
      res = await fetch("/auth/" + path, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", ...(sess ? { Authorization: "Bearer " + sess.token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (_) { throw Object.assign(new Error("Tidak bisa terhubung ke server. Cek koneksi."), { net: true }); }
    try { j = await res.json(); }
    catch (_) { throw Object.assign(new Error("Fitur akun belum aktif di hosting ini (butuh Upstash Redis). Kamu tetap bisa menonton sebagai tetamu."), { nobackend: true }); }
    if (!res.ok || !j || j.ok === false) throw Object.assign(new Error((j && j.message) || "Gagal (" + res.status + ")"), { status: res.status });
    return j;
  }
  const api = {
    call, // dipakai untuk level, komen & leaderboard
    user: () => (sess ? { name: sess.name, role: sess.role } : null),
    isDev: () => !!sess && sess.role === "dev",
    async login(username, password) { const j = await call("login", { username, password }); sess = { token: j.token, name: j.name, role: j.role }; save(); return api.user(); },
    async register(username, password) { const j = await call("register", { username, password }); sess = { token: j.token, name: j.name, role: j.role }; save(); return api.user(); },
    logout() { sess = null; save(); },
    // cek sesi ke server (peran dari server menimpa salinan lokal). Offline → sesi lama dipertahankan; 401 → keluar otomatis.
    async refresh() {
      if (!sess) return null;
      try { const j = await call("me"); sess = { ...sess, name: j.name, role: j.role }; save(); }
      catch (e) { if (e.status === 401 || e.status === 403) { sess = null; save(); } }
      return api.user();
    },
  };
  return api;
})();
