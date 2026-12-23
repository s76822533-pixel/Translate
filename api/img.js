const { UA, safeFetch } = require("./_lib");

// Vercel refuse les réponses de fonction > 4,5 Mo : au-delà, on renvoie 413
// et la page charge l'image directement depuis le site d'origine.
const MAX = 4.4 * 1024 * 1024;

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const headers = { "user-agent": UA, accept: "image/avif,image/webp,image/*,*/*;q=0.8" };
    const ref = String(req.query.r || "");
    if (/^https?:\/\//i.test(ref)) headers.referer = ref;
    const { res: r } = await safeFetch(req.query.u, headers);
    const type = (r.headers.get("content-type") || "").split(";")[0].trim();
    if (!r.ok || !type.startsWith("image/") || type === "image/svg+xml") {
      return res.status(502).end("Image indisponible");
    }
    if (Number(r.headers.get("content-length")) > MAX) return res.status(413).end("Image trop lourde");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX) return res.status(413).end("Image trop lourde");
    res.setHeader("Content-Type", type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.end(buf);
  } catch (e) {
    res.status(e.status || 502).end(e.status ? e.message : "Image indisponible");
  }
};
