## v74 — Winbu ikut bentuk JSON sebenar
- `/winbu/episode/:id` → `data.streams[] = {resolution, server, data:{post,nume,type}}`; `/winbu/server?post&nume&type` → `{embed_url, html}`. Kod kini baca tepat bentuk ini: satu server per nama (resolusi terbaik 720>1080>480>360), disusun Pixeldrain → Blogspot → VidHide → Kraken → MEGA supaya `/api/resolve` boleh ekstrak yang mudah dahulu.
- Resolver: tambah Krakenfiles (embed-video/view → `<source>`).

