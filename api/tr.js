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

// LibreTranslate : gratuit si on l'héberge soi-même (ou via un serveur dont on a la clé).
// Configuré par variables d'environnement Vercel : LIBRETRANSLATE_URL (obligatoire pour l'activer)
// et LIBRETRANSLATE_KEY (si le serveur en demande une). Sans URL, cette étape est simplement ignorée.
const LT_LANG = { auto: "auto", en: "en", fr: "fr", es: "es", ja: "ja", ko: "ko", "zh-CN": "zh" };
let ltDownUntil = 0;
async function viaLibre(q, from, to) {
  const base = (process.env.LIBRETRANSLATE_URL || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) throw new Error("libretranslate non configuré");
  const source = LT_LANG[from], target = LT_LANG[to];
  if (!source || !target || target === "auto") throw new Error("langue non gérée");
  if (Date.now() < ltDownUntil) throw new Error("libretranslate en pause");
  const body = { q, source, target, format: "text" };
  if (process.env.LIBRETRANSLATE_KEY) body.api_key = process.env.LIBRETRANSLATE_KEY;
  let r;
  try {
    r = await fetch(base + "/translate", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  } catch (e) { ltDownUntil = Date.now() + 60000; throw e; }
  // clé refusée, quota ou panne : on met le service de côté une minute pour ne pas ralentir chaque phrase
  if (r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500) ltDownUntil = Date.now() + 60000;
  if (!r.ok) throw new Error("libretranslate " + r.status);
  const j = await r.json();
  return (j && j.translatedText) || "";
}

async function viaMyMemory(q, from, to) {
  const url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(q.slice(0, 450)) +
    "&langpair=" + encodeURIComponent(from === "auto" ? "en" : from) + "|" + encodeURIComponent(to);
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("mymemory " + r.status);
  const j = await r.json();
  if (j.responseStatus && Number(j.responseStatus) !== 200) throw new Error("mymemory " + j.responseStatus);
  const t = (j.responseData && j.responseData.translatedText) || "";
  // MyMemory renvoie parfois un message de quota ou d'erreur à la place de la traduction.
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID (LANGUAGE|EMAIL)|PLEASE SELECT TWO DISTINCT/i.test(t)) throw new Error("mymemory quota");
  return t;
}

// Les scans sont presque toujours en MAJUSCULES, que les traducteurs automatiques comprennent mal
// (ils prennent les mots pour des sigles ou des noms propres). On repasse en casse de phrase avant de traduire.
function sentenceCase(q, from) {
  if (!/\p{L}{2}/u.test(q) || /\p{Ll}/u.test(q)) return q; // déjà en casse normale, ou pas de lettres
  if (/^(ja|ko|zh-CN|zh-TW)$/.test(from)) return q;
  let t = q.toLowerCase();
  if (from === "en" || from === "auto") t = t.replace(/\bi\b/g, "I").replace(/\bi(?=['’](?:m|ll|ve|d)\b)/g, "I");
  return t.replace(/(^|[.!?…]+\s+|["“¿¡]\s*)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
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
  // Le favori tourne sur le site du chapitre : il doit pouvoir appeler cette API d'un autre domaine.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).setHeader("Allow", "POST").end();
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const { texts } = body || {};
    const from = LANGS.has(body && body.from) ? body.from : "auto";
    const to = LANGS.has(body && body.to) && body.to !== "auto" ? body.to : "fr";
    if (!Array.isArray(texts) || texts.length > 40) return res.status(400).json({ error: "texts invalide" });
    const one = async (t) => {
      const q = sentenceCase(String(t).slice(0, 1500).trim(), from);
      if (!q) return "";
      // Un résultat identique au texte d'origine = non traduit : on essaie l'autre service avant de l'accepter.
      const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      let same = "";
      let first = true;
      for (const svc of [viaLibre, viaGoogle, viaGoogle, viaMyMemory]) {
        if (svc === viaGoogle && !first) await new Promise((r) => setTimeout(r, 400)); // petite pause avant le 2e essai
        if (svc === viaGoogle) first = false;
        try {
          const r = await svc(q, from, to);
          if (!r) continue;
          if (from !== to && norm(r) === norm(q)) { same = r; continue; }
          return r;
        } catch (_) {}
      }
      // Rien n'a pu traduire cette phrase : on n'affiche pas d'anglais déguisé (sauf interjections et noms courts).
      return q.split(/\s+/).length <= 2 ? same : "";
    };
    res.json({ out: await pool(texts, 6, one) });
  } catch (e) {
    res.status(400).json({ error: "Requête invalide" });
  }
};
