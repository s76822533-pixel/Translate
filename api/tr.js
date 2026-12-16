const LANGS = new Set(["auto", "en", "fr", "es", "ja", "ko", "zh-CN", "zh-TW"]);

async function viaGoogle(q, from, to) {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=" +
    encodeURIComponent(from) + "&tl=" + encodeURIComponent(to) + "&q=" + encodeURIComponent(q);
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("google " + r.status);
  const j = await r.json();
  return (j[0] || []).map((x) => x[0] || "").join("");
}

async function viaMyMemory(q, from, to) {
  const url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(q.slice(0, 450)) +
    "&langpair=" + encodeURIComponent(from === "auto" ? "en" : from) + "|" + encodeURIComponent(to);
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("mymemory " + r.status);
  const j = await r.json();
  if (j.responseStatus && Number(j.responseStatus) !== 200) throw new Error("mymemory " + j.responseStatus);
  return (j.responseData && j.responseData.translatedText) || "";
}

// Limite le nombre de requêtes simultanées pour éviter d'être bloqué (429).
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).setHeader("Allow", "POST").end();
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const { texts } = body || {};
    const from = LANGS.has(body && body.from) ? body.from : "auto";
    const to = LANGS.has(body && body.to) && body.to !== "auto" ? body.to : "fr";
    if (!Array.isArray(texts) || texts.length > 40) return res.status(400).json({ error: "texts invalide" });
    const one = async (t) => {
      const q = String(t).slice(0, 1500).trim();
      if (!q) return "";
      try { return await viaGoogle(q, from, to); } catch (_) {}
      try { return await viaMyMemory(q, from, to); } catch (_) {}
      return "";
    };
    res.json({ out: await pool(texts, 6, one) });
  } catch (e) {
    res.status(400).json({ error: "Requête invalide" });
  }
};
