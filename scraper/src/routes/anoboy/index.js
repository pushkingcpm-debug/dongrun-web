/**
 * Route scraper Anoboy.
 *
 * Modul ini menyediakan:
 * - daftar home/update
 * - detail anime
 * - detail episode (stream candidate)
 *
 * Catatan: endpoint placeholder di bagian bawah adalah fallback sederhana
 * yang bisa diganti implementasi real jika struktur sumber berubah.
 */
import express from "express";
import * as cheerio from "cheerio";
import { permintaan } from "../../utils/request.js";

const rute = express.Router();
const URL_DASAR = "https://anoboy.be/";

const responsSukses = (data) => ({
  status: "success",
  creator: "nonoya",
  source: "Anoboy",
  ...data,
});

const dapatkanSlugDariUrl = (url) => {
  if (!url) return "";
  const bagian = url.split("/").filter(Boolean);
  return bagian.pop();
};

/**
 * GET /anime/anoboy/home
 * Mengambil daftar update anime dari halaman utama/pagination Anoboy.
 */
rute.get("/home", async (req, res) => {
  const halaman = req.query.page || 1;
  const url = halaman > 1 ? `${URL_DASAR}page/${halaman}` : URL_DASAR;

  try {
    const html = await permintaan(url);
    if (!html || html.includes("404")) {
      return res
        .status(503)
        .json(
          responsSukses({
            anime_list: [],
            pagination: {
              hasNext: false,
              hasPrev: false,
              currentPage: halaman,
            },
            message: "Gagal mengambil konten.",
          }),
        );
    }

    const $ = cheerio.load(html);
    const daftarAnime = [];

    // Tema baru Anoboy (Sora/WordPress): setiap card adalah article.bs
    $("article.bs").each((i, el) => {
      const elemen = $(el);
      const elemenTautan = elemen.find(".bsx a[itemprop='url']").first();
      const urlAnime = elemenTautan.attr("href");

      // Ambil gambar — bisa dari src atau data-src (lazy load)
      const elImg = elemenTautan.find("img");
      const poster = elImg.attr("src") || elImg.attr("data-src") || "";

      // Judul dari attr title atau teks dalam .tt h2
      const judul =
        elemenTautan.attr("title") ||
        elemen.find(".bsx .tt h2").text().trim() ||
        elemen.find(".tt").text().trim();

      // Badge episode: .epx (mis. "Ep 11"), badge tipe: .typez (mis. "TV")
      const episode = elemen.find(".limit .epx").text().trim();
      const tipe = elemen.find(".limit .typez").text().trim() || "TV";

      if (judul && urlAnime) {
        daftarAnime.push({
          title: judul,
          slug: dapatkanSlugDariUrl(urlAnime),
          poster,
          episode,
          type: tipe,
          url: urlAnime,
        });
      }
    });

    // Pagination: cari link next (bukan span.current) di .pagination
    const semuaLinkHalaman = $(".pagination a.page-numbers");
    const halamanSaatIni = parseInt(halaman);
    let tautanBerikutnya = null;
    let tautanSebelumnya = null;

    semuaLinkHalaman.each((i, el) => {
      const href = $(el).attr("href");
      if (!href) return;
      // Ekstrak nomor halaman dari URL (mis. /page/3/)
      const kecocokan = href.match(/\/page\/(\d+)\//);
      if (kecocokan) {
        const noHalaman = parseInt(kecocokan[1]);
        if (noHalaman === halamanSaatIni + 1) tautanBerikutnya = href;
        if (noHalaman === halamanSaatIni - 1) tautanSebelumnya = href;
      }
    });

    // Fallback: cek ada link dengan teks "Next" / "Prev"
    if (!tautanBerikutnya) {
      $(".pagination a.next, .navigation a.next, .nav-links a.next").each((i, el) => {
        tautanBerikutnya = tautanBerikutnya || $(el).attr("href");
      });
    }
    if (!tautanSebelumnya) {
      $(".pagination a.prev, .navigation a.prev, .nav-links a.prev").each((i, el) => {
        tautanSebelumnya = tautanSebelumnya || $(el).attr("href");
      });
    }

    const navigasiHalaman = {
      hasNext: !!tautanBerikutnya,
      hasPrev: !!tautanSebelumnya,
      currentPage: parseInt(halaman),
    };

    res.json(
      responsSukses({
        anime_list: daftarAnime,
        pagination: navigasiHalaman,
      }),
    );
  } catch (kesalahan) {
    console.error(`Kesalahan pada scraping home Anoboy: ${kesalahan.message}`);
    res
      .status(500)
      .json({
        status: "error",
        creator: "nonoya",
        source: "Anoboy",
        message: kesalahan.message,
      });
  }
});

/**
 * GET /anime/anoboy/anime/:slug
 * Mengambil metadata anime, genre, dan daftar episode.
 */
rute.get("/anime/:slug", async (req, res) => {
  const slug = req.params.slug;
  // URL format Anoboy: /anime/{slug}/
  const urlDetail = `${URL_DASAR}anime/${slug}/`;

  try {
    const html = await permintaan(urlDetail);
    if (!html || html.includes("404")) {
      return res
        .status(503)
        .json(
          responsSukses({ detail: null, message: "Detail tidak ditemukan." }),
        );
    }

    const $ = cheerio.load(html);

    // Metadata: .infox .spe span — setiap span berisi label + nilai
    const info = {};
    $(".infox .spe span").each((i, el) => {
      const teks = $(el).text().trim();
      const titikDua = teks.indexOf(":");
      if (titikDua > -1) {
        const k = teks.slice(0, titikDua).trim().toLowerCase();
        const v = teks.slice(titikDua + 1).trim();
        if (k && v) info[k] = v;
      }
    });

    // Genre: .genxed a[rel="tag"]
    const daftarGenre = [];
    $(".genxed a[rel='tag']").each((i, el) => {
      const urlGenre = $(el).attr("href");
      daftarGenre.push({
        name: $(el).text().trim(),
        slug: dapatkanSlugDariUrl(urlGenre),
        url: urlGenre,
      });
    });

    // Daftar episode: .eplister ul li
    const daftarEpisode = [];
    $(".eplister ul li").each((i, el) => {
      const elemenTautan = $(el).find("a").first();
      const urlEpisode = elemenTautan.attr("href");
      const nomorEpisode = elemenTautan.find(".epl-num").text().trim();
      const judulEpisode = elemenTautan.find(".epl-title").text().trim();
      const tanggalRilis = elemenTautan.find(".epl-date").text().trim();

      if (urlEpisode) {
        daftarEpisode.push({
          slug: dapatkanSlugDariUrl(urlEpisode),
          title: judulEpisode,
          episode: nomorEpisode,
          release_date: tanggalRilis,
          url: urlEpisode,
        });
      }
    });

    // Poster: .thumb img[itemprop="image"]
    const posterEl = $(".thumb img[itemprop='image']");
    const poster =
      posterEl.attr("src") || posterEl.attr("data-src") || "";

    // Sinopsis: .entry-content[itemprop="description"] p
    const sinopsis =
      $(".entry-content[itemprop='description']").text().trim() ||
      $(".entry-content p").first().text().trim();

    const detailData = {
      title: $("h1.entry-title").text().trim() || $(".infox h1").text().trim(),
      poster,
      synopsis: sinopsis,
      info: {
        status: info["status"] || "",
        studio: info["studio"] || "",
        released: info["released"] || info["dirilis"] || "",
        duration: info["duration"] || info["durasi"] || "",
        season: info["season"] || info["musim"] || "",
        type: info["type"] || info["tipe"] || "",
        episodes: info["episodes"] || info["total episode"] || "",
      },
      genres: daftarGenre,
      episode_list: daftarEpisode.reverse(),
    };

    res.json(responsSukses({ detail: detailData }));
  } catch (kesalahan) {
    console.error(
      `Kesalahan pada scraping detail Anoboy: ${kesalahan.message}`,
    );
    res
      .status(500)
      .json({
        status: "error",
        creator: "nonoya",
        source: "Anoboy",
        message: kesalahan.message,
      });
  }
});

/**
 * GET /anime/anoboy/episode/:slug
 * Mengambil detail episode serta kandidat link stream/iframe.
 */
rute.get("/episode/:slug", async (req, res) => {
  const slug = req.params.slug;
  const urlEpisode = `${URL_DASAR}${slug}`;

  try {
    const html = await permintaan(urlEpisode);
    if (!html || html.includes("404")) {
      return res.status(503).json(
        responsSukses({
          title: "Episode Tidak Ditemukan",
          streams: [],
          downloads: [],
        }),
      );
    }

    const $ = cheerio.load(html);

    const judul =
      $(".entry-title").text().trim() ||
      $("h1.entry-title").text().trim() ||
      slug.replace(/-/g, " ");

    const daftarStream = [];
    const sumberIframeUtama =
      $("#mediaplayer iframe").attr("src") ||
      $(".player-area iframe").attr("src") ||
      $("#embed_holder iframe").attr("src");

    if (sumberIframeUtama) {
      daftarStream.push({
        name: "Stream Utama",
        url: sumberIframeUtama,
      });
    }

    const daftarUnduhan = [];

    const dataRespons = {
      title: judul,
      streams: daftarStream,
      downloads: daftarUnduhan,
    };

    res.json(responsSukses(dataRespons));
  } catch (kesalahan) {
    console.error(
      `Kesalahan pada scraping episode Anoboy: ${kesalahan.message}`,
    );
    res
      .status(500)
      .json({
        status: "error",
        creator: "nonoya",
        source: "Anoboy",
        message: kesalahan.message,
      });
  }
});

// Placeholder endpoint pencarian ketika implementasi sumber belum diaktifkan penuh.
rute.get("/search/:keyword", (req, res) =>
  res.json(
    responsSukses({
      msg: `Placeholder Pencarian Anoboy untuk ${req.params.keyword}`,
    }),
  ),
);
// Placeholder endpoint detail fallback.
rute.get("/anime/:slug", (req, res) =>
  res.json(
    responsSukses({
      msg: `Placeholder Detail Anoboy untuk ${req.params.slug}`,
    }),
  ),
);

export default rute;
