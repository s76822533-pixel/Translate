const { UA, safeFetch } = require("./_lib");

const ATTRS = ["data-src", "data-lazy-src", "data-original", "data-url", "data-srcset", "srcset", "src"];
const SKIP = /\.(svg|gif|ico)(\?|#|$)|logo|avatar|icon|banner|sprite|favicon|emoji/i;

const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&#0*38;/g, "&").replace(/&quot;/g, '"').replace(/&#0*39;/g, "'").trim();

// Pour un srcset, on garde la plus grande variante.
function pick(v, attr) {
  if (!/srcset/.test(attr)) return v;
  let best = "", bestW = -1;
  for (const part of v.split(/,\s+/)) {
    const [src, d] = part.trim().split(/\s+/);
    const w = parseFloat(d) || 0;
    if (src && w > bestW) { best = src; bestW = w; }
  }
  return best;
}

module.exports = async (req, res) => {
  try {
    const { res: r, url } = await safeFetch(req.query.u, {
      "user-agent": UA,
      accept: "text/html,application/xhtml+xml",
      "accept-language": "fr,en;q=0.8",
    });
    if (!r.ok) {
      const hint = r.status === 403 || r.status === 503 ? " (le site bloque les accès automatiques)" : "";
      return res.status(502).json({ error: "Le site a répondu " + r.status + hint });
    }
    const html = await r.text();
    const out = [];
    const seen = new Set();
    const add = (s) => {
      try {
        const a = new URL(decode(s), url).href;
        if (!/^https?:/.test(a) || seen.has(a) || SKIP.test(a)) return;
        seen.add(a);
        out.push(a);
      } catch (_) {}
    };

    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      for (const a of ATTRS) {
        const v = m[0].match(new RegExp("\\s" + a + "\\s*=\\s*(?:\"([^\"]+)\"|'([^']+)')", "i"));
        const val = v && (v[1] || v[2]);
        if (val && !val.trim().startsWith("data:")) { add(pick(val, a)); break; }
      }
    }
    if (out.length < 3) {
      const flat = html.replace(/\\\//g, "/");
      for (const m of flat.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:jpe?g|png|webp|avif)(?:\?[^"'\s<>\\]*)?/gi)) add(m[0]);
    }

    const t = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    res.setHeader("Cache-Control", "public, s-maxage=300");
    res.json({ title: t ? decode(t[1]) : "", page: url, images: out.slice(0, 200) });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.status ? e.message : "Impossible de lire cette page" });
  }
};
