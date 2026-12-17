/**
 * Route scraper LK21 — tv11.lk21official.cc
 *
 * Endpoint yang tersedia:
 *  GET /film/lk21/home             — Daftar film terbaru (/latest)
 *  GET /film/lk21/trending         — Film trending (/trending)
 *  GET /film/lk21/movie/:slug      — Detail film / episode series
 *  GET /film/lk21/genre/:genre     — Daftar film berdasarkan genre
 *  GET /film/lk21/search/:keyword  — Pencarian film via Google site:
 *
 * Catatan struktur HTML (per inspeksi Juni 2026):
 *  - Grid container  : .gallery-grid
 *  - Card item       : .gallery-grid article / article.movies
 *  - Card link       : article a[itemprop="url"]
 *  - Poster img      : picture img / img (bisa lazy: data-src)
 *  - Judul           : attr title / h3.poster-title
 *  - Tahun           : .year
 *  - Rating          : .rating span[itemprop="ratingValue"]
 *  - Badge kualitas  : .poster span.label
 *  - Pagination      : .pagination-wrapper ul.pagination li a / .page-numbers a
 *
 *  CATATAN PENTING — Search:
 *  LK21 TIDAK memiliki server-side search. `/?s=keyword` selalu mengembalikan
 *  homepage biasa karena filter dijalankan 100% di browser (JavaScript).
 *  Solusi: scrape hasil Google dengan operator site:tv11.lk21official.cc
 */

import express from "express";
import * as cheerio from "cheerio";
import { permintaan } from "../../utils/request.js";

const rute = express.Router();
const URL_DASAR = "https://tv11.lk21official.cc";

// ─── Helpers ────────────────────────────────────────────────────────────────

const responsSukses = (data) => ({
  status: "success",
  creator: "nonoya",
  source: "LK21",
  ...data,
});

const responGagal = (res, kode, pesan) =>
  res.status(kode).json({
    status: "error",
    creator: "nonoya",
    source: "LK21",
    message: pesan,
  });

const dapatkanSlugDariUrl = (url) => {
  if (!url) return "";
  return url.replace(/\/$/, "").split("/").filter(Boolean).pop() || "";
};

/**
 * Normalisasi URL relatif menjadi absolute.
 * LK21 kadang mengembalikan href seperti "/slug" tanpa base URL.
 */
const resolveUrl = (href) => {
  if (!href) return "";
  if (href.startsWith("http://") || href.startsWith("https://")) return href;
  if (href.startsWith("/")) return `${URL_DASAR}${href}`;
  return `${URL_DASAR}/${href}`;
};

/**
 * Ambil URL poster dari elemen img — mendukung lazy-load.
 */
const ambilSrcGambar = ($img) => {
  if (!$img || !$img.length) return "";
  return (
    $img.attr("src") ||
    $img.attr("data-src") ||
    $img.attr("data-lazy-src") ||
    $img.attr("data-srcset")?.split(" ")[0] ||
    ""
  );
};

/**
 * Mencari link video langsung (.m3u8 atau .mp4) dari halaman player iframe
 */
const resolveVideoSource = async (iframeUrl) => {
  if (!iframeUrl) return null;
  try {
    const html = await permintaan(iframeUrl, {
      headers: {
        "Referer": "https://tv11.lk21official.cc/"
      }
    });
    if (!html) return null;

    const matchIframe = html.match(/<iframe\s+src="([^"]+)"/i);
    if (!matchIframe) return null;

    const innerUrl = matchIframe[1];
    const innerHtml = await permintaan(innerUrl, {
      headers: {
        "Referer": iframeUrl
      }
    });
    if (!innerHtml) return null;

    const matchUrlPlay = innerHtml.match(/var\s+urlPlay\s*=\s*'([^']+)'/i) ||
      innerHtml.match(/var\s+urlPlay\s*=\s*"([^"]+)"/i) ||
      innerHtml.match(/data-hash="([^"]+)"/i);
    if (matchUrlPlay) {
      return matchUrlPlay[1];
    }

    const matchM3U8 = innerHtml.match(/https?:\/\/[^\s'"]+\.m3u8[^\s'"]*/i);
    if (matchM3U8) {
      return matchM3U8[0];
    }

    return null;
  } catch (err) {
    console.error(`[LK21] Gagal resolve video source untuk ${iframeUrl}: ${err.message}`);
    return null;
  }
};

/**
 * Parse daftar card artikel dari HTML yang sudah di-load Cheerio.
 * Dipakai bersama oleh /home, /trending, /genre.
 */
const parseKartuFilm = ($) => {
  const daftar = [];

  $(".gallery-grid article, article.movies").each((_, el) => {
    const elemen = $(el);
    const tautan = elemen.find("a[itemprop='url']").first();
    const urlFilm = resolveUrl(tautan.attr("href") || "");

    const img = tautan.find("picture img, img").first();
    const poster = ambilSrcGambar(img);

    const judulRaw =
      elemen.find("h3.poster-title, h3.title, .poster-title").text().trim() ||
      elemen.find("h2, h3").first().text().trim() ||
      tautan.attr("title") ||
      "";

    // Bersihkan prefix/suffix SEO dari attr title LK21
    // Contoh: "Nonton series Naruto (2002) streaming gratis" → "Naruto"
    const judul = judulRaw
      .replace(/^Nonton\s+(series|film|movie)\s+/i, "")
      .replace(/\s+\(\d{4}\)\s+streaming.*/i, "")
      .replace(/\s+streaming gratis.*/i, "")
      .replace(/\s+sub indo.*/i, "")
      .trim();

    const tahun = elemen.find(".year, span.year").first().text().trim();
    const rating = elemen
      .find(".rating span[itemprop='ratingValue'], .imdb span")
      .first()
      .text()
      .trim();
    const kualitas = elemen
      .find(".poster span.label, .poster .quality, span.label")
      .first()
      .text()
      .trim();

    if (judul && urlFilm) {
      daftar.push({
        title: judul,
        slug: dapatkanSlugDariUrl(urlFilm),
        poster,
        year: tahun,
        rating,
        quality: kualitas,
        url: urlFilm,
      });
    }
  });

  return daftar;
};

/**
 * Parse pagination dari halaman listing.
 */
const parsePaginasi = ($, halamanSaatIni) => {
  const no = parseInt(halamanSaatIni) || 1;
  let nextUrl = null;
  let prevUrl = null;

  $(".pagination-wrapper .pagination li a, .page-numbers a").each((_, el) => {
    const $el = $(el);
    const href = $el.attr("href") || "";
    const teks = $el.text().trim().toLowerCase();

    const cocokHalaman = href.match(/\/page\/(\d+)\/?/);
    if (cocokHalaman) {
      const no2 = parseInt(cocokHalaman[1]);
      if (no2 === no + 1) nextUrl = href;
      if (no2 === no - 1) prevUrl = href;
    }

    if (/next|›|»/.test(teks) && !nextUrl) nextUrl = href;
    if (/prev|‹|«/.test(teks) && !prevUrl) prevUrl = href;
  });

  return {
    hasNext: !!nextUrl,
    hasPrev: !!prevUrl,
    currentPage: no,
    nextUrl,
    prevUrl,
  };
};

// ─── Endpoint: Home / Latest ─────────────────────────────────────────────────

/**
 * GET /film/lk21/home?page=1
 * Mengambil film terbaru dari halaman /latest.
 */
rute.get("/home", async (req, res) => {
  const halaman = req.query.page || 1;
  const url =
    parseInt(halaman) > 1
      ? `${URL_DASAR}/latest/page/${halaman}/`
      : `${URL_DASAR}/latest/`;

  try {
    const html = await permintaan(url);
    if (!html) return responGagal(res, 503, "Gagal mengambil konten dari LK21.");

    const $ = cheerio.load(html);
    return res.json(
      responsSukses({
        film_list: parseKartuFilm($),
        pagination: parsePaginasi($, halaman),
      })
    );
  } catch (err) {
    console.error(`[LK21] Error /home: ${err.message}`);
    return responGagal(res, 500, err.message);
  }
});

// ─── Endpoint: Trending ───────────────────────────────────────────────────────

/**
 * GET /film/lk21/trending?page=1
 */
rute.get("/trending", async (req, res) => {
  const halaman = req.query.page || 1;
  const url =
    parseInt(halaman) > 1
      ? `${URL_DASAR}/trending/page/${halaman}/`
      : `${URL_DASAR}/trending/`;

  try {
    const html = await permintaan(url);
    if (!html) return responGagal(res, 503, "Gagal mengambil film trending dari LK21.");

    const $ = cheerio.load(html);
    return res.json(
      responsSukses({
        film_list: parseKartuFilm($),
        pagination: parsePaginasi($, halaman),
      })
    );
  } catch (err) {
    console.error(`[LK21] Error /trending: ${err.message}`);
    return responGagal(res, 500, err.message);
  }
});

// ─── Endpoint: Detail Film ────────────────────────────────────────────────────

/**
 * GET /film/lk21/movie/:slug
 * Mengambil detail film: judul, poster, sinopsis, genre, rating, stream, download.
 */
rute.get("/movie/:slug", async (req, res) => {
  const { slug } = req.params;
  const urlDetail = `${URL_DASAR}/${slug}/`;

  try {
    const html = await permintaan(urlDetail);
    if (!html) return responGagal(res, 404, `Film '${slug}' tidak ditemukan di LK21.`);

    const $ = cheerio.load(html);

    const movieInfo = $(".movie-info");

    const judulRaw =
      movieInfo.find("h1").first().text().trim() ||
      $("h1.entry-title, h1[itemprop='name']").first().text().trim() ||
      $("h1").first().text().trim();

    const judul = judulRaw
      .replace(/^Nonton\s+(series|film|movie)\s+/i, "")
      .replace(/^Nonton\s+/i, "")
      .replace(/\s+\(\d{4}\)\s+streaming.*/i, "")
      .replace(/\s+streaming gratis.*/i, "")
      .replace(/\s+sub indo.*/i, "")
      .replace(/\s+di lk21/i, "")
      .replace(/\s+lk21/i, "")
      .trim();

    const posterImg =
      movieInfo.find("img[itemprop='image']").first().length
        ? movieInfo.find("img[itemprop='image']").first()
        : $(".poster img[itemprop='image'], .thumbnail img, .wp-post-image").first();
    const poster = ambilSrcGambar(posterImg);

    const sinopsis =
      $(".meta-info .synopsis").first().text().trim() ||
      $(".entry-content[itemprop='description'] p, .synopsis p, .overview p")
        .first()
        .text()
        .trim() ||
      $(".entry-content p, article p").first().text().trim();

    const info = {};
    // Parse dari layout baru (.meta-info .detail p)
    $(".meta-info .detail p").each((_, el) => {
      const label = $(el).find("span").first().text().replace(":", "").trim().toLowerCase();
      const value = $(el).clone().children("span").remove().end().text().trim();
      if (label && value) {
        info[label] = value;
      }
    });

    // Parse dari layout lama
    $(".entry-info .info-item, .spe span, table.table tr, .info-content span").each((_, el) => {
      const teks = $(el).text().trim();
      const titikDua = teks.indexOf(":");
      if (titikDua > -1) {
        const k = teks.slice(0, titikDua).trim().toLowerCase();
        const v = teks.slice(titikDua + 1).trim();
        if (k && v && !info[k]) info[k] = v;
      }
    });

    let kualitasInfo = info["kualitas"] || info["quality"] || "";
    let durasiInfo = info["durasi"] || info["duration"] || info["runtime"] || "";
    let tahunInfo = info["tahun"] || info["year"] || info["released"] || "";
    let sutradaraInfo = info["sutradara"] || info["director"] || info["directed by"] || "";
    let negaraInfo = info["negara"] || info["country"] || info["nation"] || "";

    if (!kualitasInfo || !durasiInfo) {
      movieInfo.find(".info-tag span").each((_, el) => {
        const txt = $(el).text().trim();
        if (txt.includes("h ") || (txt.includes("m") && /\d+/.test(txt))) {
          if (!durasiInfo) durasiInfo = txt;
        } else if (!$(el).find("strong").length && txt && txt !== "1080p" && txt !== "720p") {
          if (!kualitasInfo) kualitasInfo = txt;
        }
      });
    }

    if (!tahunInfo) {
      const cocokTahun = judulRaw.match(/\((\d{4})\)/);
      if (cocokTahun) tahunInfo = cocokTahun[1];
    }

    const rating =
      movieInfo.find(".info-tag span strong").first().text().replace(/[^0-9.]/g, "").trim() ||
      $("span[itemprop='ratingValue']").first().text().trim() ||
      $(".imdb span, .rating span").first().text().trim();

    const genre = [];
    movieInfo.find(".tag-list a").each((_, el) => {
      const nm = $(el).text().trim();
      const href = resolveUrl($(el).attr("href") || "");
      const slugGen = dapatkanSlugDariUrl(href);
      if (href.includes("/genre/")) {
        genre.push({ name: nm, slug: slugGen, url: href });
      }
    });

    if (genre.length === 0) {
      $(".entry-info a[rel='category tag'], .genxed a, .genres a, a[rel='tag']").each((_, el) => {
        const nm = $(el).text().trim();
        const href = resolveUrl($(el).attr("href") || "");
        if (nm) genre.push({ name: nm, slug: dapatkanSlugDariUrl(href), url: href });
      });
    }

    if (!negaraInfo) {
      const negaraList = [];
      movieInfo.find(".tag-list a").each((_, el) => {
        const nm = $(el).text().trim();
        const href = resolveUrl($(el).attr("href") || "");
        if (href.includes("/country/")) {
          negaraList.push(nm);
        }
      });
      if (negaraList.length > 0) negaraInfo = negaraList.join(", ");
    }

    const opsiStream = [];
    $("#player-select option[value]").each((_, el) => {
      const urlStream = resolveUrl($(el).attr("value") || "");
      const server = $(el).attr("data-server") || $(el).text().trim();
      if (urlStream && urlStream.startsWith("http")) {
        opsiStream.push({ server, url: urlStream });
      }
    });

    if (opsiStream.length === 0) {
      $("iframe[src]").each((_, el) => {
        const iframeSrc = resolveUrl($(el).attr("src") || "");
        if (iframeSrc) opsiStream.push({ server: "embed", url: iframeSrc });
      });
    }

    const streams = await Promise.all(
      opsiStream.map(async (opt) => {
        const videoUrl = await resolveVideoSource(opt.url);
        return {
          server: opt.server,
          url: opt.url,
          video_url: videoUrl || undefined
        };
      })
    );

    const downloadUrl = resolveUrl(
      $("a.btn.btn-small[href*='dl.lk21'], a.download-btn, a[href*='dl.']")
        .first()
        .attr("href") || ""
    );

    const episodes = [];
    $(".episode-list li, .eplister ul li, .eps-list li").each((_, el) => {
      const tautanEp = $(el).find("a").first();
      const urlEp = resolveUrl(tautanEp.attr("href") || "");
      const judulEp = tautanEp.text().trim();
      if (urlEp) episodes.push({ title: judulEp, slug: dapatkanSlugDariUrl(urlEp), url: urlEp });
    });

    return res.json(
      responsSukses({
        detail: {
          title: judul,
          slug,
          poster,
          synopsis: sinopsis,
          rating,
          info: {
            year: tahunInfo,
            duration: durasiInfo,
            status: info["status"] || "",
            country: negaraInfo,
            director: sutradaraInfo,
            quality: kualitasInfo,
          },
          genres: genre,
          streams,
          download_url: downloadUrl,
          episodes: episodes.length > 0 ? episodes : undefined,
        },
      })
    );
  } catch (err) {
    console.error(`[LK21] Error /movie/${slug}: ${err.message}`);
    return responGagal(res, 500, err.message);
  }
});

// ─── Endpoint: Genre ──────────────────────────────────────────────────────────

/**
 * GET /film/lk21/genre/:genre?page=1
 * Contoh: /film/lk21/genre/action, /film/lk21/genre/horror
 */
rute.get("/genre/:genre", async (req, res) => {
  const { genre } = req.params;
  const halaman = req.query.page || 1;
  const url =
    parseInt(halaman) > 1
      ? `${URL_DASAR}/genre/${genre}/page/${halaman}/`
      : `${URL_DASAR}/genre/${genre}/`;

  try {
    const html = await permintaan(url);
    if (!html) return responGagal(res, 404, `Genre '${genre}' tidak ditemukan.`);

    const $ = cheerio.load(html);
    return res.json(
      responsSukses({
        genre,
        film_list: parseKartuFilm($),
        pagination: parsePaginasi($, halaman),
      })
    );
  } catch (err) {
    console.error(`[LK21] Error /genre/${genre}: ${err.message}`);
    return responGagal(res, 500, err.message);
  }
});

// ─── Endpoint: Search ────────────────────────────────────────────────────────

/**
 * GET /film/lk21/search?s={keyword}
 * Mencari film dengan format URL: /?s={keyword}
 */
rute.get("/search", async (req, res) => {
  const keyword = (req.query.s || "").trim();
  const halaman = req.query.page || 1;
  if (!keyword) {
    return responGagal(res, 400, "Parameter ?s= wajib diisi. Contoh: /film/lk21/search?s=avengers");
  }

  try {
    const urlTemplate = `${URL_DASAR}/search?s=${encodeURIComponent(keyword)}`;
    const htmlTemplate = await permintaan(urlTemplate);
    if (!htmlTemplate) {
      return responGagal(res, 503, "Gagal mengambil template pencarian dari LK21.");
    }

    const $ = cheerio.load(htmlTemplate);
    const bodyEl = $("body");
    const searchUrlHost = bodyEl.attr("data-search_url") || "https://gudangvape.com/";
    const thumbnailUrlHost = bodyEl.attr("data-thumbnail_url") || "https://poster.showcdnx.com/wp-content/uploads/";

    let apiHost = searchUrlHost;
    if (!apiHost.startsWith("http")) {
      apiHost = `https://${apiHost}`;
    }
    apiHost = apiHost.replace(/\/$/, "");

    const urlCari = `${apiHost}/search.php?s=${encodeURIComponent(keyword)}&page=${halaman}`;

    const jsonStr = await permintaan(urlCari, {
      headers: {
        "Referer": `${URL_DASAR}/`,
        "Origin": URL_DASAR,
        "Accept": "application/json, text/plain, */*"
      }
    });

    if (!jsonStr) {
      return responGagal(res, 503, `Gagal mencari film: '${keyword}'.`);
    }

    let dataJson;
    if (typeof jsonStr === "object") {
      dataJson = jsonStr;
    } else {
      dataJson = JSON.parse(jsonStr);
    }

    const items = dataJson.data || dataJson.items || [];
    const totalPages = Number(dataJson.totalPages || dataJson.total_pages || 1) || 1;

    const film_list = items.map((item) => {
      const judulRaw = item.title || "";
      const judul = judulRaw
        .replace(/^Nonton\s+(series|film|movie)\s+/i, "")
        .replace(/\s+\(\d{4}\)\s+streaming.*/i, "")
        .replace(/\s+streaming gratis.*/i, "")
        .replace(/\s+sub indo.*/i, "")
        .trim();

      const poster = item.poster ? `${thumbnailUrlHost}${item.poster}` : "";
      const urlFilm = `${URL_DASAR}/${item.slug}`;

      return {
        title: judul,
        slug: item.slug,
        poster,
        year: item.year ? String(item.year) : "",
        rating: item.rating ? String(item.rating) : "",
        quality: item.quality || "",
        url: urlFilm,
      };
    });

    return res.json(
      responsSukses({
        keyword,
        search_url: urlTemplate,
        total: film_list.length,
        pagination: {
          hasNext: parseInt(halaman) < totalPages,
          hasPrev: parseInt(halaman) > 1,
          currentPage: parseInt(halaman),
          totalPages
        },
        film_list,
      })
    );
  } catch (err) {
    console.error(`[LK21] Error /search: ${err.message}`);
    return responGagal(res, 500, err.message);
  }
});

export default rute;
