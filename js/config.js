// v46 — alamat proxy luar (egress BUKAN Cloudflare) untuk SankaVollerei + gambar.
// Isi setelah deploy proxy/valtown-proxy.ts (Val Town) atau proxy/deno-proxy.ts, contoh: "https://dongrun-proxy.deno.dev"  (tanpa garis miring di hujung)
// Kosongkan ("") untuk tidak memakai proxy luar.
window.DR_PROXY = "";
// v49: proxy ini juga dipakai butang Download (/api/dl) untuk muat turun .mp4 terus ke peranti. Kosong = fail dibuka di tab baru.
// v51: kalau app dihos di Vercel, biarkan DR_PROXY = "" — /sanka, /api/img & /api/dl semuanya same-origin (api/*.js + vercel.json).

// v96: resolver KEDUA khusus (Cloudflare Worker, worker/resolve-worker.js) — edge/IP berbeza daripada
// Vercel, dicuba SELEPAS /api/resolve (DR_PROXY) gagal/tiada hasil. Deploy dulu (lihat nota atas
// worker/resolve-worker.js: wrangler deploy), lepas tu isi URL yang dipulangkan wrangler di sini.
// Kosongkan ("") kalau tak nak pakai — resolveOne() terus langkau, tiada kesan.
window.DR_PROXY2 = "";
