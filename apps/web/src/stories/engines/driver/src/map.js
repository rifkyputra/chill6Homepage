// Peta kota sederhana (SVG) yang digambar dari nama rute: jalan, titik jemput/antar, mobil.
// Seed dari nama tempat, jadi rute yang sama selalu terlihat sama.
const NS = "http://www.w3.org/2000/svg";
const W = 400, H = 200;

function seedOf(s) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}
function node(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.append(e);
  return e;
}
const short = (s) => (s.length > 22 ? s.slice(0, 21) + "…" : s);

const caches = new WeakMap();

export function drawMap(box, trip, progress, offer) {
  const route = offer ? { from: offer.from, to: offer.to, preview: true } : trip;
  const key = route ? route.from + "→" + route.to + (route.preview ? "?" : "") : "idle";
  let cache = caches.get(box);
  if (cache?.key !== key) {
    cache = build(box, route, key);
    caches.set(box, cache);
  }
  place(cache, progress, route);
}

function build(box, route, key) {
  const rnd = seedOf(key === "idle" ? "Palmerah" : key);
  const svg = node("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "xMidYMid slice", role: "img" });
  node("title", {}, svg).textContent = route ? `Rute dari ${route.from} ke ${route.to}` : "Peta sekitar, menunggu order";
  // Blok kota
  const xs = [0], ys = [0];
  for (let x = 30 + rnd() * 30; x < W; x += 45 + rnd() * 40) xs.push(x);
  for (let y = 25 + rnd() * 20; y < H; y += 35 + rnd() * 30) ys.push(y);
  xs.push(W); ys.push(H);
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) {
      const park = rnd() < 0.08;
      node("rect", { x: xs[i] + 4, y: ys[j] + 4, width: Math.max(0, xs[i + 1] - xs[i] - 8), height: Math.max(0, ys[j + 1] - ys[j] - 8), rx: 3, class: park ? "park" : "blk" }, svg);
    }
  // Jalan besar diagonal (tol / flyover)
  const y0 = 20 + rnd() * 160;
  node("path", { d: `M0 ${y0} C ${W * 0.35} ${y0 + 60 - rnd() * 120}, ${W * 0.65} ${y0 - 60 + rnd() * 120}, ${W} ${20 + rnd() * 160}`, class: "hwy" }, svg);

  let path = null, car = null, len = 0;
  if (route) {
    const pick = (arr, lo, hi) => arr[Math.max(1, Math.min(arr.length - 2, Math.floor(lo + rnd() * (hi - lo))))];
    const ax = pick(xs, 1, xs.length / 3), ay = pick(ys, 1, ys.length - 1);
    const bx = pick(xs, (xs.length * 2) / 3, xs.length - 1), by = pick(ys, 1, ys.length - 1);
    const mx = pick(xs, xs.length / 3, (xs.length * 2) / 3);
    const d = `M${ax} ${ay} H${mx} V${by} H${bx}`;
    node("path", { d, class: "route-bg" }, svg);
    path = node("path", { d, class: route.preview ? "route preview" : "route" }, svg);
    for (const [x, y, cls, label, anchor] of [[ax, ay, "pin a", route.from, "start"], [bx, by, "pin b", route.to, "end"]]) {
      node("circle", { cx: x, cy: y, r: 6, class: cls }, svg);
      const t = node("text", { x: anchor === "start" ? Math.max(6, x - 6) : Math.min(W - 6, x + 6), y: y < 30 ? y + 20 : y - 11, "text-anchor": anchor, class: "plabel" }, svg);
      t.textContent = short(label);
    }
    len = 0;
  }
  car = node("g", { class: "car" }, svg);
  node("circle", { r: 13, class: "halo" }, car);
  node("circle", { r: 6.5, class: "body" }, car);
  box.replaceChildren(svg);
  return { key, svg, path, car, len: path ? path.getTotalLength() : 0, idle: !route, preview: route?.preview };
}

function place(cache, progress, route) {
  const { path, car, len } = cache;
  let x = W / 2, y = H / 2;
  if (path && len) {
    const p = path.getPointAtLength(cache.preview ? 0 : len * Math.max(0, Math.min(1, progress)));
    x = p.x; y = p.y;
  }
  car.style.transform = `translate(${x}px, ${y}px)`;
  car.classList.toggle("waiting", !route);
}
