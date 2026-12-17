// Netlify function — image proxy (/api/img?u=<url>), see api/img.js
exports.handler = async (event) => {
  try {
    const url = new URL((event.queryStringParameters || {}).u || "");
    if (!/^https?:$/.test(url.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(url.hostname)) {
      return { statusCode: 400, body: "bad url" };
    }
    const r = await fetch(url.href, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
        Referer: url.origin + "/",
        Accept: "image/avif,image/webp,image/*,*/*;q=0.8",
      },
    });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) return { statusCode: 404, body: "not an image" };
    const buf = Buffer.from(await r.arrayBuffer());
    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400, s-maxage=604800" },
      body: buf.toString("base64"),
    };
  } catch (e) {
    return { statusCode: 502, body: "proxy error" };
  }
};
