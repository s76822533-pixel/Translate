const net = require("net");
const dns = require("dns").promises;

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function privateIp(ip) {
  let h = ip.toLowerCase();
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) h = mapped[1];
  else if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(h)) {
    const [a, b] = h.slice(7).split(":").map((x) => parseInt(x, 16));
    h = [a >> 8, a & 255, b >> 8, b & 255].join(".");
  }
  if (net.isIPv4(h)) {
    return /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|2[3-5]\d\.)/.test(h);
  }
  return h === "::" || h === "::1" || /^(fc|fd|fe[89ab])/.test(h);
}

async function safeUrl(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch (_) { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || /\.(localhost|local|internal)$/.test(h)) return null;
  if (net.isIP(h)) return privateIp(h) ? null : u;
  try {
    const addrs = await dns.lookup(h, { all: true });
    if (!addrs.length || addrs.some((a) => privateIp(a.address))) return null;
  } catch (_) {
    return null;
  }
  return u;
}

async function safeFetch(raw, headers) {
  let u = await safeUrl(raw);
  for (let i = 0; i < 5; i++) {
    if (!u) throw Object.assign(new Error("URL non autorisée"), { status: 400 });
    const r = await fetch(u, { headers, redirect: "manual", signal: AbortSignal.timeout(20000) });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      u = await safeUrl(new URL(loc, u).href);
      continue;
    }
    return { res: r, url: u.href };
  }
  throw Object.assign(new Error("Trop de redirections"), { status: 502 });
}

module.exports = { UA, safeUrl, safeFetch, privateIp };
