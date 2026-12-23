/* Scan Translate \u2014 version \u00ab favori \u00bb : s'ex\u00e9cute dans la page du chapitre, dans TON navigateur.
   Les images sont lues par ton navigateur (pas par le serveur), donc les sites qui bloquent les robots passent. */
(function () {
if (window.__stRun) { window.__stRun(); return; }
var ORIGIN = (document.currentScript && document.currentScript.src ? new URL(document.currentScript.src).origin : "") || window.__stOrigin;
var LANG_KEY = "st_lang", TO_KEY = "st_to";
var GT = { eng:"en", jpn:"ja", jpn_vert:"ja", kor:"ko", chi_sim:"zh-CN", chi_tra:"zh-TW", spa:"es" };
var CJK = "\\u3000-\\u9fff\\uac00-\\ud7af";
function prepare(img) {
  const w = img.naturalWidth, h = img.naturalHeight;
  // Agrandit les petites pages pour l\u2019OCR, sans d\u00e9passer les limites de canvas d\u2019iOS (~16 Mpx, 16384 px).
  let s = Math.max(1, Math.min(2, Math.sqrt(5e6 / (w * h))));
  s = Math.min(s, Math.sqrt(16e6 / (w * h)), 16000 / h, 16000 / w);
  const c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height), d = px.data;
  const rgb = new Uint8ClampedArray(d); // couleurs d\u2019origine, pour recopier la couleur des bulles
  for (let i = 0; i < d.length; i += 4) {
    let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g = Math.max(0, Math.min(255, (g - 128) * 1.3 + 128));
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(px, 0, 0);
  return { c, rgb, gray: d };
}

/* ---------- D\u00e9tection des bulles ----------
   Une bulle = une zone claire et unie, entour\u00e9e d\u2019un contour sombre, qui contient
   plusieurs petites taches sombres (les lettres). Tout le reste (dessin, motifs,
   ombres) est ignor\u00e9 : c\u2019est ce qui \u00e9vitait de \u00ab traduire \u00bb le d\u00e9cor. */
const DARK = 100;

function segment(P) {
  const W = P.c.width, H = P.c.height, d = P.gray;
  const f = Math.max(1, Math.ceil(Math.sqrt(W * H / 3e6)));
  const w = Math.ceil(W / f), h = Math.ceil(H / f), n = w * h;
  const mn = new Uint8Array(n).fill(255), sm = new Uint32Array(n), ct = new Uint16Array(n);
  for (let y = 0; y < H; y++) {
    const r = ((y / f) | 0) * w;
    for (let x = 0; x < W; x++) {
      const i = r + ((x / f) | 0), v = d[(y * W + x) * 4];
      if (v < mn[i]) mn[i] = v;
      sm[i] += v; ct[i]++;
    }
  }
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) dark[i] = mn[i] < DARK ? 1 : 0;

  const lab = new Int32Array(n).fill(-1), stack = new Int32Array(n), comps = [];
  for (let s = 0; s < n; s++) {
    if (lab[s] >= 0) continue;
    const id = comps.length, cls = dark[s];
    let sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, sq = 0;
    stack[sp++] = s; lab[s] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const a = sm[p] / ct[p]; sum += a; sq += a * a;
      if (x > 0 && lab[p - 1] < 0 && dark[p - 1] === cls) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && lab[p + 1] < 0 && dark[p + 1] === cls) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && lab[p - w] < 0 && dark[p - w] === cls) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && lab[p + w] < 0 && dark[p + w] === cls) { lab[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, cls, area, x0, y0, x1, y1, sum, sq, parent: -1 });
  }
  // Pour chaque tache sombre : dans quelle zone claire est-elle pos\u00e9e ?
  for (let p = 0; p < n; p++) {
    if (!dark[p]) continue;
    const k = comps[lab[p]];
    if (k.parent >= 0) continue;
    const x = p % w, y = (p / w) | 0;
    if (x > 0 && !dark[p - 1]) k.parent = lab[p - 1];
    else if (x < w - 1 && !dark[p + 1]) k.parent = lab[p + 1];
    else if (y > 0 && !dark[p - w]) k.parent = lab[p - w];
    else if (y < h - 1 && !dark[p + w]) k.parent = lab[p + w];
  }
  return { W, H, f, w, h, n, lab, comps, d };
}

// Regroupe les lettres proches en blocs de texte : deux bulles coll\u00e9es (en forme de 8) ou une bulle \u00e0
// plusieurs paragraphes donnent des blocs s\u00e9par\u00e9s, lus et traduits chacun pour soi.
function textBlocks(g, mh) {
  const p = g.map((_, i) => i);
  const find = (i) => (p[i] === i ? i : (p[i] = find(p[i])));
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const a = g[i], b = g[j];
    const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
    const dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
    if (dx < mh * 1.6 && dy < mh * 1.2) p[find(i)] = find(j);
  }
  const m = new Map();
  g.forEach((k, i) => { const r = find(i); if (!m.has(r)) m.set(r, []); m.get(r).push(k); });
  return [...m.values()].filter((ks) => ks.length >= 2).map((ks) => ({
    kids: ks,
    gb: { x0: Math.min(...ks.map((k) => k.x0)), y0: Math.min(...ks.map((k) => k.y0)),
          x1: Math.max(...ks.map((k) => k.x1)), y1: Math.max(...ks.map((k) => k.y1)) },
  })).sort((a, b) => a.gb.y0 - b.gb.y0 || a.gb.x0 - b.gb.x0);
}

function findBubbles(S) {
  const { comps, n } = S;
  const kids = new Map();
  for (const k of comps) {
    if (k.cls !== 1 || k.parent < 0 || k.area < 3 || k.area > n * 0.004) continue;
    const P = comps[k.parent];
    if (k.x0 < P.x0 || k.y0 < P.y0 || k.x1 > P.x1 || k.y1 > P.y1) continue; // contour : pas une lettre
    if (!kids.has(P.id)) kids.set(P.id, []);
    kids.get(P.id).push(k);
  }
  const out = [];
  for (const [pid, gl] of kids) {
    const P = comps[pid];
    if (P.cls !== 0 || P.area < Math.max(300, n * 0.0004) || P.area > n * 0.35) continue;
    const g = gl.filter((k) => k.y1 - k.y0 >= 2 || k.x1 - k.x0 >= 2);
    if (g.length < 2) continue;
    const gArea = g.reduce((a, k) => a + k.area, 0);
    const bw = P.x1 - P.x0 + 1, bh = P.y1 - P.y0 + 1;
    const mean = P.sum / P.area, std = Math.sqrt(Math.max(0, P.sq / P.area - mean * mean));
    const fill = (P.area + gArea) / (bw * bh), ink = gArea / (P.area + gArea);
    if (mean < 120 || std > 32 || fill < 0.45 || ink < 0.01 || ink > 0.45) continue;
    // les lettres ont une taille homog\u00e8ne (le bruit d\u2019un d\u00e9cor, non)
    const hs = g.map((k) => k.y1 - k.y0 + 1).sort((a, b) => a - b), mh = hs[hs.length >> 1];
    if (g.filter((k) => { const t = k.y1 - k.y0 + 1; return t >= mh * 0.4 && t <= mh * 2.5; }).length < g.length * 0.6) continue;
    const blocks = textBlocks(g, mh);
    if (blocks.length) out.push({ P, mh, fill, blocks });
  }
  // sens de lecture : de haut en bas, puis de gauche \u00e0 droite (de droite \u00e0 gauche pour le japonais)
  out.sort((a, b) => a.P.y0 - b.P.y0 || a.P.x0 - b.P.x0);
  return out.slice(0, 40);
}

function bubbleColor(S, rgb, b) {
  const { P } = b, { f, w, lab, W } = S, r = [], g = [], bl = [];
  const stepX = Math.max(1, ((P.x1 - P.x0) / 12) | 0), stepY = Math.max(1, ((P.y1 - P.y0) / 12) | 0);
  for (let y = P.y0; y <= P.y1; y += stepY) for (let x = P.x0; x <= P.x1; x += stepX) {
    if (lab[y * w + x] !== P.id) continue;
    const o = ((y * f) * W + x * f) * 4;
    r.push(rgb[o]); g.push(rgb[o + 1]); bl.push(rgb[o + 2]);
  }
  if (!r.length) return [255, 255, 255];
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  return [med(r), med(g), med(bl)];
}

// Recadre la bulle : tout ce qui n\u2019est pas la bulle ou ses lettres devient blanc (contour, dessin).
function cropBubble(S, b, blk) {
  const { W, H, f, w, lab, comps, d, n } = S, { P } = b;
  const memb = new Uint8Array(comps.length);
  for (const k of comps) {
    if (k.id === P.id) memb[k.id] = 1;
    else if (k.cls === 1 && k.parent === P.id) memb[k.id] = 1;
    else if (k.cls === 0 && k.area < n * 0.0003 && k.x0 >= P.x0 && k.y0 >= P.y0 && k.x1 <= P.x1 && k.y1 <= P.y1) memb[k.id] = 1; // int\u00e9rieur des lettres (o, a, e\u2026)
  }
  const pad = Math.max(2, Math.round(b.mh * f * 0.5)), G = blk.gb;
  const X0 = Math.max(0, Math.max(P.x0, G.x0) * f - pad), Y0 = Math.max(0, Math.max(P.y0, G.y0) * f - pad);
  const X1 = Math.min(W, (Math.min(P.x1, G.x1) + 1) * f + pad), Y1 = Math.min(H, (Math.min(P.y1, G.y1) + 1) * f + pad);
  const cw = X1 - X0, ch = Y1 - Y0;
  const base = document.createElement("canvas");
  base.width = cw; base.height = ch;
  const bctx = base.getContext("2d"), im = bctx.createImageData(cw, ch), o = im.data;
  for (let y = 0; y < ch; y++) {
    const ry = Math.min(S.h - 1, ((Y0 + y) / f) | 0) * w;
    for (let x = 0; x < cw; x++) {
      const i = (y * cw + x) * 4;
      const v = memb[lab[ry + Math.min(w - 1, ((X0 + x) / f) | 0)]] ? d[((Y0 + y) * W + X0 + x) * 4] : 255;
      o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255;
    }
  }
  bctx.putImageData(im, 0, 0);
  // Tesseract lit mieux des lettres hautes d\u2019environ 30 px
  const textH = Math.max(4, b.mh * f);
  let s = Math.max(0.6, Math.min(3, 30 / textH));
  s = Math.min(s, Math.sqrt(4e6 / (cw * ch)));
  const out = document.createElement("canvas");
  out.width = Math.max(16, Math.round(cw * s)); out.height = Math.max(16, Math.round(ch * s));
  const octx = out.getContext("2d");
  octx.fillStyle = "#fff"; octx.fillRect(0, 0, out.width, out.height);
  octx.imageSmoothingQuality = "high";
  octx.drawImage(base, 0, 0, out.width, out.height);
  return out;
}

const LET = " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const MARKS = ".,!?'\u2019\"\u201c\u201d\u2026:;-\u2013\u2014()";
const WHITELIST = { eng: LET + MARKS, spa: LET + "\u00c1\u00c9\u00cd\u00d3\u00da\u00d1\u00dc\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1\u00fc\u00bf\u00a1" + MARKS };

const PUNCT = /[\s.,!?'\u2019"\u201c\u201d\u00ab\u00bb\u2026:;\-\u2013\u2014~()\[\]\u00a1\u00bf]/g;
function goodText(text, lang) {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || /[\u00ae\u00a9\u2122|\\_<>{}=#@^*]/.test(t)) return false;
  const core = t.replace(PUNCT, "");
  if (!core) return false;
  if (/^(jpn|jpn_vert|kor|chi_sim|chi_tra)$/.test(lang)) {
    const cjk = (core.match(new RegExp("[" + CJK + "]", "g")) || []).length;
    return cjk >= 1 && cjk / core.length >= 0.6;
  }
  const letters = (core.match(/\p{L}/gu) || []).length;
  return letters >= 2 && letters / core.length >= 0.85 && /\p{L}{2}/u.test(core);
}

function cleanText(raw, lang) {
  let t = raw.replace(/(^|\s)\|(?=['\u2019\s]|$)/g, "$1I").replace(/[~_^`]+/g, " ").replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
  if (/^(jpn|jpn_vert|kor|chi_sim|chi_tra)$/.test(lang)) t = t.replace(new RegExp("([" + CJK + "])\\s+(?=[" + CJK + "])", "g"), "$1");
  return t;
}
/* ---------- Interface dans la page ---------- */
var css = document.createElement("style");
css.textContent =
  ".st-layer{position:absolute;z-index:2147483000;pointer-events:none;container-type:inline-size}" +
  ".st-bub{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;background:#fff;color:#111;border-radius:.9em;padding:.1em .3em;line-height:1.15;font:600 12px/1.15 -apple-system,system-ui,sans-serif;word-break:normal;overflow-wrap:normal;hyphens:manual;overflow:hidden;pointer-events:auto}" +
  ".st-bub.peek{opacity:0}" +
  "#st-bar{position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:2147483647;display:flex;gap:8px;align-items:center;padding:8px 12px;background:rgba(15,17,21,.94);color:#eceef2;border-radius:14px;font:14px/1.3 -apple-system,system-ui,sans-serif}" +
  "#st-bar span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
  "#st-bar button,#st-bar select{min-height:34px;border-radius:9px;border:1px solid #2b2f39;background:#1a1d24;color:#eceef2;font:inherit;padding:0 10px}" +
  "body.st-orig .st-layer{display:none}";
document.head.appendChild(css);
var bar = document.createElement("div");
bar.id = "st-bar";
bar.innerHTML = '<span id="st-status">D\u00e9marrage\u2026</span><select id="st-src" aria-label="Scan"><option value="eng">EN</option><option value="jpn">JA</option><option value="jpn_vert">JA\u2195</option><option value="kor">KO</option><option value="chi_sim">ZH</option><option value="chi_tra">ZH-T</option><option value="spa">ES</option></select><select id="st-to" aria-label="Vers"><option value="fr">FR</option><option value="en">EN</option><option value="es">ES</option></select><button id="st-orig" type="button">Original</button><button id="st-x" type="button" aria-label="Fermer">\u2715</button>';
document.body.appendChild(bar);
function $(id) { return document.getElementById(id); }
function status(t) { $("st-status").textContent = t; }
$("st-src").value = (function () { try { return localStorage.getItem(LANG_KEY) || "eng"; } catch (_) { return "eng"; } })();
$("st-to").value = (function () { try { return localStorage.getItem(TO_KEY) || "fr"; } catch (_) { return "fr"; } })();

var layers = [], worker = null, gen = 0, running = false;
function loadScript(src) {
  return new Promise(function (res, rej) {
    var s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = function () { rej(new Error("script bloqu\u00e9 : " + src.split("/")[2])); };
    document.head.appendChild(s);
  });
}
async function getWorker(lang) {
  if (worker) return worker;
  if (!window.Tesseract) await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js");
  worker = await Tesseract.createWorker(lang, 1, {
    logger: function (m) { if (m.status && m.status.indexOf("loading") === 0) status("T\u00e9l\u00e9chargement de la langue " + Math.round((m.progress || 0) * 100) + " %"); },
  });
  return worker;
}
async function translateAll(texts, from, to) {
  var out = [];
  for (var i = 0; i < texts.length; i += 30) {
    var r = await fetch(ORIGIN + "/api/tr", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: texts.slice(i, i + 30), from: from, to: to }) });
    if (!r.ok) throw new Error("Traduction indisponible (" + r.status + ")");
    out.push.apply(out, (await r.json()).out);
  }
  return out;
}
// Lit les pixels de l'image sans passer par le serveur ; sinon essaie via le relais.
function loadReadable(img) {
  var src = img.currentSrc || img.src;
  function tryLoad(u, cors) {
    return new Promise(function (res, rej) {
      var im = new Image();
      if (cors) im.crossOrigin = "anonymous";
      im.onload = function () {
        try { var c = document.createElement("canvas"); c.width = c.height = 1; var x = c.getContext("2d"); x.drawImage(im, 0, 0); x.getImageData(0, 0, 1, 1); res(im); }
        catch (e) { rej(e); }
      };
      im.onerror = function () { rej(new Error("image illisible")); };
      im.src = u;
    });
  }
  return tryLoad(src, false).catch(function () {
    return tryLoad(src, true);
  }).catch(function () {
    return tryLoad(ORIGIN + "/api/img?u=" + encodeURIComponent(src) + "&r=" + encodeURIComponent(location.href), true);
  });
}
function makeLayer(img) {
  var l = document.createElement("div");
  l.className = "st-layer";
  document.body.appendChild(l);
  var pos = function () {
    var r = img.getBoundingClientRect();
    l.style.left = (r.left + scrollX) + "px"; l.style.top = (r.top + scrollY) + "px";
    l.style.width = r.width + "px"; l.style.height = r.height + "px";
  };
  pos(); l._pos = pos; layers.push(l);
  return l;
}
function draw(layer, items, out, S) {
  layer.innerHTML = "";
  var Wd = layer.clientWidth, k = Wd / S.W;
  items.forEach(function (it, i) {
    if (!out[i]) return;
    var P = it.P, gb = it.gb, f = it.f;
    var X0 = P.x0 * f, Y0 = P.y0 * f, X1 = (P.x1 + 1) * f, Y1 = (P.y1 + 1) * f;
    var bw = X1 - X0, bh = Y1 - Y0;
    var gw = (gb.x1 + 1 - gb.x0) * f, gh = (gb.y1 + 1 - gb.y0) * f;
    var ex = Math.max(gw * 0.12, bw * 0.02), ey = Math.max(gh * 0.1, bh * 0.015);
    var x0 = Math.max(X0 + bw * 0.05, gb.x0 * f - ex), y0 = Math.max(Y0 + bh * 0.03, gb.y0 * f - ey);
    var x1 = Math.min(X1 - bw * 0.05, (gb.x1 + 1) * f + ex), y1 = Math.min(Y1 - bh * 0.03, (gb.y1 + 1) * f + ey);
    var d = document.createElement("div");
    d.className = "st-bub"; d.textContent = out[i];
    d.style.left = (x0 / S.W * 100) + "%"; d.style.top = (y0 / S.H * 100) + "%";
    d.style.width = ((x1 - x0) / S.W * 100) + "%"; d.style.height = ((y1 - y0) / S.H * 100) + "%";
    d.style.background = "rgb(" + it.color.join(",") + ")";
    d.addEventListener("click", function () { d.classList.toggle("peek"); });
    layer.appendChild(d);
    var boxH = (y1 - y0) * k, px = Math.min(Wd * 0.07, Math.max(9, boxH * 0.9));
    for (var t = 0; t < 24; t++) {
      d.style.fontSize = px + "px";
      if ((d.scrollHeight <= d.clientHeight + 1 && d.scrollWidth <= d.clientWidth + 1) || px <= 7) break;
      px *= 0.92;
    }
    if (d.scrollWidth > d.clientWidth + 1) d.style.overflowWrap = "anywhere";
    d.style.fontSize = (px / Wd * 100) + "cqw";
  });
}
async function processImg(img, my, lang, to) {
  var ok = await loadReadable(img);
  var P = prepare(ok), S = segment(P), bubbles = findBubbles(S);
  var w = await getWorker(lang);
  await w.setParameters({ tessedit_pageseg_mode: lang === "jpn_vert" ? "5" : "6", tessedit_char_whitelist: WHITELIST[lang] || "" });
  var items = [], texts = [];
  for (var bi = 0; bi < bubbles.length; bi++) {
    var b = bubbles[bi], color = bubbleColor(S, P.rgb, b);
    for (var ki = 0; ki < b.blocks.length; ki++) {
      if (my !== gen) return 0;
      var blk = b.blocks[ki];
      var data = (await w.recognize(cropBubble(S, b, blk))).data;
      var text = cleanText(data.text || "", lang);
      if (data.confidence < 40 || !goodText(text, lang)) continue;
      if (/^(eng|spa)$/.test(lang) && text.replace(/[^A-Za-z\u00c0-\u00ff]/g, "").length <= 3 && !/[AEIOUYaeiouy\u00c0-\u00ff]/.test(text) && data.confidence < 85) continue;
      items.push({ P: b.P, gb: blk.gb, f: S.f, color: color }); texts.push(text);
    }
  }
  if (!items.length) return 0;
  var out = await translateAll(texts, GT[lang], to);
  for (var tr = 0; tr < 3 && my === gen; tr++) {
    var miss = [];
    out.forEach(function (o, i) { if (!o) miss.push(i); });
    if (!miss.length || miss.length === out.length && tr === 2) break;
    await new Promise(function (r) { setTimeout(r, 1200 * (tr + 1)); });
    try {
      var again = await translateAll(miss.map(function (i) { return texts[i]; }), GT[lang], to);
      miss.forEach(function (i, j) { out[i] = again[j] || out[i]; });
    } catch (_) {}
  }
  if (my !== gen) return 0;
  if (!out.some(Boolean)) throw new Error("traduction indisponible, r\u00e9essaie dans un moment");
  draw(makeLayer(img), items, out, S);
  return items.length;
}
var seen = new WeakSet(), stats = { pages: 0, bubbles: 0, errs: 0, firstErr: null }, timer = null;
// La page que tu regardes passe en premier, puis les plus proches de l'\u00e9cran.
function dist(i) { var r = i.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - innerHeight / 2); }
function candidates() {
  return Array.prototype.slice.call(document.images).filter(function (i) {
    return !seen.has(i) && i.complete && i.naturalWidth >= 300 && i.naturalHeight >= 300 && i.getBoundingClientRect().width >= 200;
  }).sort(function (p, q) { return dist(p) - dist(q); });
}
// Beaucoup de sites ne chargent les pages qu'au d\u00e9filement : on force le chargement de toutes les images.
function eagerLoad() {
  Array.prototype.forEach.call(document.querySelectorAll("img"), function (i) {
    try {
      if (i.loading === "lazy") i.loading = "eager";
      var d = i.dataset || {}, real = d.src || d.lazySrc || d.original || d.url;
      var cur = i.getAttribute("src") || "";
      if (real && (!cur || /^data:|placeholder|blank|loading|spacer/i.test(cur))) i.src = real;
    } catch (_) {}
  });
}
function report(idle) {
  if (stats.firstErr && !stats.bubbles && !stats.pages) { status("Erreur : " + stats.firstErr.message); return; }
  status(stats.bubbles + " bulles traduites, " + stats.pages + " pages lues" + (stats.errs ? " (" + stats.errs + " illisibles)" : "") + (idle ? "" : "\u2026"));
}
async function pump() {
  if (running) return;
  running = true;
  var my = gen;
  try {
    var c;
    while (my === gen && (c = candidates()).length) {
      var img = c[0];
      seen.add(img);
      status("Page " + (stats.pages + stats.errs + 1) + " / " + (stats.pages + stats.errs + c.length) + "\u2026 (" + stats.bubbles + " bulles)");
      try { stats.bubbles += await processImg(img, my, $("st-src").value, $("st-to").value); stats.pages++; }
      catch (e) {
        if (my !== gen) return;
        stats.errs++;
        if (!stats.firstErr) stats.firstErr = e;
        if (e && e.name === "SecurityError") stats.firstErr = new Error("ce site interdit la lecture de ses images");
      }
    }
    if (my === gen) report(true);
  } finally { running = false; }
}
function run() {
  gen++; seen = new WeakSet();
  stats = { pages: 0, bubbles: 0, errs: 0, firstErr: null };
  layers.forEach(function (l) { l.remove(); }); layers = [];
  status("Chargement des pages\u2026");
  eagerLoad();
  setTimeout(pump, 50);
  if (!timer) timer = setInterval(function () { eagerLoad(); pump(); }, 2000);
}
window.__stRun = run;
addEventListener("resize", function () { layers.forEach(function (l) { l._pos && l._pos(); }); });
$("st-to").addEventListener("change", function () { try { localStorage.setItem(TO_KEY, $("st-to").value); } catch (_) {} run(); });
$("st-src").addEventListener("change", function () { try { localStorage.setItem(LANG_KEY, $("st-src").value); } catch (_) {} if (worker) { worker.terminate(); worker = null; } run(); });
$("st-orig").addEventListener("click", function () {
  var on = document.body.classList.toggle("st-orig");
  $("st-orig").textContent = on ? "Traduit" : "Original";
});
$("st-x").addEventListener("click", function () {
  gen++; clearInterval(timer); layers.forEach(function (l) { l.remove(); }); layers = []; bar.remove(); css.remove();
  document.body.classList.remove("st-orig"); window.__stRun = null;
});
run();
})();
