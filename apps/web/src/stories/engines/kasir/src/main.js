import style from "./style.css?inline";
import view from "../view.html?raw";
import { cond, resolveNext, availableChoices, applyEffect, scanTotal } from "./logic.js";
import { createAudio } from "../../shared/audio.js";
import { createScope } from "../../shared/lifecycle.js";

export function mount(root, story) {
const scope = createScope();
const { setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame } = scope;
const host = root.host;
const previousMood = host.getAttribute("data-mood");
const previousFont = host.style.getPropertyValue("--fs");
const previousFontPriority = host.style.getPropertyPriority("--fs");
const stylesheet = document.createElement("style");
stylesheet.textContent = style;
const template = document.createElement("template");
template.innerHTML = view;
root.replaceChildren(stylesheet, template.content);
host.dataset.mood = "night";

const S = story.nodes;
const KEY = story.id + ".save", SKEY = story.id + ".settings", EKEY = story.id + ".endings";
const UI = story.ui || {};
// Label antarmuka dari story.ui.labels, dengan bawaan engine.
const L = Object.assign({
  till: "Selisih laci", wallet: "Dompet", queue: "Antrean", customers: "Pembeli", sales: "Penjualan",
  empty: "Belum ada pembeli", atCounter: "Di depan kasir:", roll: "Struk malam ini", cash: "Tunai",
  change: "Kembalian", short: "Kurang", total: "Total", count: "Hitung laci", scanHint: "Ketuk setiap barang untuk memindai"
}, UI.labels);
const END_UI = Object.assign({
  kicker: "Akhir", found: "Akhir ditemukan: {n}/{total}", locked: "belum ditemukan", customersTitle: "Pembeli", showCustomers: true,
  stats: [{ key: "till" }, { key: "wallet" }, { key: "customers" }, { key: "sales" }]
}, UI.end);
const END_BTN = Object.assign({ review: "Lihat lagi", again: "Main lagi", home: "← Semua cerita" }, END_UI.buttons);
const fillT = (t, vars) => String(t).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : "{" + k + "}"));
const START_TIME = UI.startTime || "22:00";
const STORE = UI.storeName || "Minimarket";
const LIMIT = story.tillLimit ?? -20000;
const ENDINGS = Object.values(S).filter((n) => n.end).map((n) => n.end);
const $ = (id) => root.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const rp = (n) => (n < 0 ? "−Rp " : "Rp ") + Math.abs(n).toLocaleString("id-ID");
const signed = (n) => (n > 0 ? "+" : "") + rp(n);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// Ikon barang (kind) sederhana, 24×24.
const ICON = {
  bottle: (c) => `<path d="M10 2h4v3l2 3v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V8l2-3z" fill="${c}"/><rect x="8" y="11" width="8" height="5" fill="#fff" opacity=".5"/>`,
  box: (c) => `<rect x="4" y="6" width="16" height="14" rx="1.5" fill="${c}"/><path d="M4 9h16" stroke="#000" stroke-opacity=".25"/><rect x="7" y="12" width="10" height="4" rx="1" fill="#fff" opacity=".5"/>`,
  pack: (c) => `<path d="M5 4h14l-1 2 1 2v10l-1 2 1 2H5l1-2-1-2V8l1-2z" fill="${c}"/><circle cx="12" cy="13" r="3.5" fill="#fff" opacity=".5"/>`,
  can: (c) => `<rect x="7" y="4" width="10" height="17" rx="2" fill="${c}"/><rect x="7" y="9" width="10" height="5" fill="#fff" opacity=".45"/><path d="M8 4h8" stroke="#ccc" stroke-width="1.5"/>`,
  cup: (c) => `<path d="M5 7h14l-2 14H7z" fill="${c}"/><rect x="4" y="5" width="16" height="3" rx="1" fill="#ddd"/><rect x="7" y="12" width="10" height="4" fill="#fff" opacity=".5"/>`,
  sachet: (c) => `<path d="M6 5h12v14H6z" fill="${c}"/><path d="M6 5l1.5-1.5L9 5l1.5-1.5L12 5l1.5-1.5L15 5l1.5-1.5L18 5M6 19l1.5 1.5L9 19l1.5 1.5L12 19l1.5 1.5L15 19l1.5 1.5L18 19" fill="none" stroke="${c}" stroke-width="1.5"/><rect x="8" y="10" width="8" height="4" fill="#fff" opacity=".5"/>`,
  bar: (c) => `<rect x="3" y="8" width="18" height="9" rx="1.5" fill="${c}"/><path d="M9 8v9M15 8v9M3 12.5h18" stroke="#000" stroke-opacity=".3"/>`,
  tube: (c) => `<path d="M8 3h8l1 15H7z" fill="${c}"/><rect x="10" y="18" width="4" height="3" rx=".5" fill="#ddd"/><rect x="9" y="8" width="6" height="4" fill="#fff" opacity=".5"/>`,
  carton: (c) => `<path d="M7 7l2-4h6l2 4v14H7z" fill="${c}"/><path d="M7 7h10" stroke="#000" stroke-opacity=".25"/><rect x="9" y="11" width="6" height="5" fill="#fff" opacity=".5"/>`,
  cig: (c) => `<rect x="6" y="4" width="12" height="17" rx="1" fill="${c}"/><rect x="6" y="4" width="12" height="5" fill="#fff" opacity=".7"/><rect x="8" y="12" width="8" height="5" fill="#000" opacity=".25"/>`,
  strip: (c) => `<rect x="3" y="7" width="18" height="10" rx="2" fill="${c}"/><circle cx="8" cy="12" r="2" fill="#fff" opacity=".6"/><circle cx="16" cy="12" r="2" fill="#fff" opacity=".6"/>`
};
const icon = (it) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(ICON[it.kind] || ICON.box)(it.color || "#8aa0b8")}</svg>`;

// ---------- pengaturan ----------
const settings = Object.assign({ fs: 17, autoscan: false, auto: false, sound: true, haptic: true, speed: 1 }, JSON.parse(localStorage.getItem(SKEY) || "{}"));
const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify(settings));
const audio = createAudio(settings, story.audio?.theme || "toko");
const buzz = (p) => settings.haptic && navigator.vibrate && navigator.vibrate(p);

// ---------- state ----------
let st;
function fresh() {
  return { node: null, idx: 0, flags: {}, till: 0, wallet: story.wallet || 0, sales: 0, log: [], replay: [], fast: false, busy: false,
    waiting: null, customers: [], cust: null, scan: null, queue: 0, ended: false, time: START_TIME, mood: "night" };
}

const feed = $("feed"), choicesEl = $("choices"), hint = $("hint");
let timer = null;
let shownAt = 0;
const tooSoon = () => performance.now() - shownAt < 450;

function save() {
  localStorage.setItem(KEY, JSON.stringify({ v: story.version, log: st.log, time: st.time, ended: st.ended, t: Date.now() }));
}

// ---------- HUD ----------
const tillCls = (v) => (v >= 0 ? "ok" : v >= LIMIT ? "warn" : "bad");
let lastTill = 0, lastWallet = 0;
function hud() {
  $("clock").textContent = st.time;
  $("till").textContent = st.till === 0 ? "Rp 0" : signed(st.till);
  $("tillBox").className = "meter " + tillCls(st.till);
  $("wallet").textContent = rp(st.wallet);
  if (!st.fast) {
    if (st.till !== lastTill) bump($("tillBox"));
    if (st.wallet !== lastWallet) bump($("wallet").parentElement);
  }
  lastTill = st.till;
  lastWallet = st.wallet;
  const q = $("queue");
  q.replaceChildren();
  if (!st.queue) q.textContent = "–";
  else for (let i = 0; i < Math.min(st.queue, 5); i++) q.append(el("i"));
  q.setAttribute("aria-label", st.queue + " orang");
}
function bump(box) {
  box.classList.remove("bump");
  void box.offsetWidth;
  box.classList.add("bump");
}
function setStatus(s) { $("status").textContent = s; }
function setMood(m) {
  st.mood = m;
  host.dataset.mood = m;
  if (!st.fast) audio.setMood(m);
}

// ---------- meja kasir ----------
function renderCounter() {
  const cust = $("cust"), items = $("items"), total = $("total");
  cust.className = "cust" + (st.cust ? "" : " empty");
  cust.replaceChildren();
  if (st.cust) cust.append(L.atCounter + " ", el("b", "", st.cust.who));
  else cust.textContent = L.empty;
  items.replaceChildren();
  total.hidden = true;
  const sc = st.scan;
  if (!sc) return;
  sc.m.items.forEach((it, i) => {
    const done = sc.done[i];
    const b = el("button", "item" + (done ? " done" : ""));
    b.type = "button";
    b.dataset.i = i;
    b.innerHTML = icon(it);
    b.append(el("span", "nm", (it.qty > 1 ? it.qty + "× " : "") + it.name));
    if (done) b.append(el("span", "pr", rp(it.price * (it.qty || 1))));
    b.setAttribute("aria-label", done ? it.name + ", terpindai" : "Pindai " + it.name);
    if (done) b.disabled = true;
    else b.addEventListener("click", (e) => { e.stopPropagation(); scanItem(i); }, { signal: scope.signal });
    items.append(b);
  });
  if (sc.done.every(Boolean)) {
    total.hidden = false;
    total.replaceChildren(el("span", "", L.total), el("b", "", rp(st.cust.total)));
  }
}

function receiptEl(c) {
  const r = el("div", "receipt");
  r.append(el("div", "rh", STORE + " · " + c.time));
  for (const ln of c.lines) {
    const d = el("div", "ln " + (ln.cls || ""));
    d.append(el("span", "", ln.name), el("span", "", ln.val));
    r.append(d);
  }
  return r;
}
function rcptLine(name, val, cls) {
  const c = st.cust;
  c.lines.push({ name, val, cls });
  if (c.el) {
    const d = el("div", "ln " + (cls || ""));
    d.append(el("span", "", name), el("span", "", val));
    c.el.append(d);
  }
  renderRoll();
}
function renderRoll() {
  for (const box of [$("rollList"), $("sideRoll")]) {
    box.replaceChildren();
    const withItems = st.customers.filter((c) => c.lines.length);
    if (!withItems.length) box.append(el("p", "none", "Belum ada transaksi."));
    for (const c of [...withItems].reverse()) box.append(receiptEl(c));
  }
}

function startScan(m) {
  if (!st.cust) newCustomer("Pembeli");
  st.scan = { m, done: m.items.map(() => false) };
  const c = st.cust;
  c.el = receiptEl(c);
  push(c.el);
  renderCounter();
  if (st.fast) {
    m.items.forEach((_, i) => scanItem(i));
    return;
  }
  st.waiting = "scan";
  shownAt = performance.now();
  hint.hidden = false;
  hint.textContent = L.scanHint;
  hint.classList.add("scan");
  if (settings.autoscan) autoScan();
}
function autoScan() {
  const i = st.scan?.done.indexOf(false);
  if (i == null || i < 0) return;
  setTimeout(() => { if (st.scan && !st.scan.done[i]) { scanItem(i); autoScan(); } }, 450);
}
function scanItem(i) {
  const sc = st.scan;
  if (!sc || sc.done[i]) return;
  sc.done[i] = true;
  const it = sc.m.items[i];
  rcptLine((it.qty > 1 ? it.qty + "× " : "") + it.name, rp(it.price * (it.qty || 1)));
  if (!st.fast) {
    audio.sfx("scan");
    buzz(12);
    const ctr = $("counter");
    ctr.classList.remove("zap");
    void ctr.offsetWidth;
    ctr.classList.add("zap");
  }
  renderCounter();
  if (!st.fast) $("items").children[i]?.classList.add("flash");
  if (it.note) push(el("p", "think", it.note));
  if (sc.done.every(Boolean)) finishScan();
}
function finishScan() {
  // Total di struk = total berjalan pembeli ini (setelah barang yang dibatalkan).
  const total = scanTotal(st.scan.m);
  st.sales += total;
  st.cust.total += total;
  rcptLine(L.total, rp(st.cust.total), "tot");
  renderCounter();
  if (st.waiting === "scan") {
    st.waiting = null;
    hint.textContent = "Ketuk untuk lanjut · tahan untuk mempercepat";
    hint.classList.remove("scan");
    hud();
    schedule(0);
    if (!st.fast) setTimeout(() => { if (!st.waiting) advance(); }, 700);
  }
}

function newCustomer(who) {
  st.cust = { who, time: st.time, lines: [], total: 0, el: null };
  st.customers.push(st.cust);
  st.scan = null;
  push(el("div", "door", who));
  if (!st.fast) { audio.sfx("door"); buzz(20); }
}

// ---------- feed ----------
// Feed selalu menempel di bawah: saat pesan baru masuk, dan saat dock (pilihan) atau meja berubah tinggi.
const toEnd = (smooth) => requestAnimationFrame(() => feed.scrollTo({ top: feed.scrollHeight, behavior: smooth && !reduced.matches ? "smooth" : "auto" }));
const resizeObserver = new ResizeObserver(() => { if (!st?.fast) toEnd(false); });
resizeObserver.observe(feed);
function push(node) {
  if (!st.fast && !reduced.matches) node.classList.add("in");
  feed.append(node);
  if (!st.fast) toEnd(true);
}
function ledger(t, till, wallet) {
  const d = el("div", "ledger");
  if (t) d.append(el("span", "lt", t));
  if (till) d.append(el("span", till < 0 ? "neg" : "pos", L.till + " " + signed(till)));
  if (wallet) d.append(el("span", wallet < 0 ? "neg" : "pos", L.wallet + " " + signed(wallet)));
  push(d);
}

function show(m) {
  if (m.mood) setMood(m.mood);
  switch (m.f) {
    case "narr":
      push(el("p", "narr", m.t));
      break;
    case "think":
      push(el("p", "think", m.t));
      break;
    case "say": {
      const d = el("div", "bub them");
      d.append(el("span", "who", m.who), el("span", "", m.t));
      push(d);
      if (!st.fast) audio.sfx("recv");
      break;
    }
    case "me":
      push(el("div", "bub me", m.t));
      break;
    case "scan":
      startScan(m);
      break;
    case "pay": {
      if (!st.cust) newCustomer("Pembeli");
      const total = m.total ?? st.cust.total;
      rcptLine(L.cash, rp(m.given));
      const diff = m.given - total;
      if (diff < 0) rcptLine(L.short, rp(-diff), "short");
      else rcptLine(L.change, rp(diff), "chg");
      if (!st.cust.el) { st.cust.el = receiptEl(st.cust); push(st.cust.el); }
      if (!st.fast) { audio.sfx(diff < 0 ? "deleted" : "drawer"); buzz(diff < 0 ? [60, 40, 60] : 20); }
      if (m.t) push(el("p", "narr", m.t));
      break;
    }
    case "void": {
      if (!st.cust) newCustomer("Pembeli");
      st.sales -= m.amount;
      st.cust.total -= m.amount;
      rcptLine((m.label || "Batal") + " " + m.name, signed(-m.amount), "short");
      if (!st.fast) audio.sfx("deleted");
      break;
    }
    case "ledger":
      ledger(m.t, m.till, m.wallet);
      if (!st.fast) audio.sfx("drawer");
      break;
    case "count": {
      const d = el("div", "countbox " + tillCls(st.till));
      d.append(el("span", "", m.t || L.count), el("b", "", st.till === 0 ? "Rp 0" : signed(st.till)));
      push(d);
      if (!st.fast) audio.sfx("drawer");
      break;
    }
  }
  hud();
}

// ---------- mesin ----------
function enter(id) {
  const n = S[id];
  st.node = id;
  st.idx = 0;
  if (n.time && n.time !== st.time) { st.time = n.time; push(el("div", "tmark", n.time)); }
  if (n.mood) setMood(n.mood);
  setStatus(n.status || STORE);
  if (n.queue != null) st.queue = n.queue;
  if ("customer" in n) {
    if (n.customer) newCustomer(n.customer);
    else { st.cust = null; st.scan = null; }
  }
  applyEffect(n, st);
  renderCounter();
  hud();
  if (st.fast) return run();
  hint.hidden = false;
  st.busy = true;
  setTimeout(() => { st.busy = false; advance(); }, 380);
}

function nextMsg() {
  const msgs = S[st.node].msgs || [];
  while (st.idx < msgs.length && !cond(msgs[st.idx], st)) st.idx++;
  return msgs[st.idx];
}

function schedule(ms) {
  clearTimeout(timer);
  if (settings.auto && !st.waiting) timer = setTimeout(advance, ms + 1400 * settings.speed);
}

function advance() {
  if (st.busy || st.waiting || st.ended) return;
  clearTimeout(timer);
  const m = nextMsg();
  if (m) {
    st.idx++;
    applyEffect(m, st);
    show(m);
    if (!st.fast && !st.waiting) schedule(Math.min(2200, 400 + (m.t || "").length * 18));
    return;
  }
  finish();
}

function run() {
  while (st.fast) {
    const m = nextMsg();
    if (!m) return finish();
    st.idx++;
    applyEffect(m, st);
    show(m);
  }
}

function finish() {
  const n = S[st.node];
  if (n.end) return showEnd(n);
  if (n.choices) {
    if (st.replay.length) return choose(st.replay.shift(), true);
    if (st.fast) stopFast();
    return showChoices(n);
  }
  enter(resolveNext(n, st));
}

function stopFast() {
  st.fast = false;
  audio.setMood(st.mood);
  toEnd(false);
}

function fxText(c) {
  const parts = [];
  if (c.till) parts.push(L.till + " " + signed(c.till));
  if (c.wallet) parts.push(L.wallet + " " + signed(c.wallet));
  return parts.join(" · ");
}
function showChoices(n) {
  hint.hidden = true;
  choicesEl.replaceChildren();
  availableChoices(n, st).forEach((c, i) => {
    const b = el("button", "choice", c.label);
    b.type = "button";
    b.dataset.i = i;
    const fx = fxText(c);
    if (fx) b.append(el("span", "fx", fx));
    b.addEventListener("click", (e) => { e.stopPropagation(); if (!tooSoon()) choose(i); }, { signal: scope.signal });
    choicesEl.append(b);
  });
  choicesEl.hidden = false;
  toEnd(false);
  st.waiting = "choice";
  shownAt = performance.now();
  if (!st.fast) buzz(15);
}

function echo(label) {
  if (label.startsWith("“")) {
    const said = label.replace(/\s*\([^)]*\)\s*$/, "").replace(/^“|”$/g, "");
    push(el("div", "bub me", said));
  } else push(el("div", "act", "→ " + label));
}

function choose(i, replaying = false) {
  const n = S[st.node];
  const c = availableChoices(n, st)[i];
  if (!c) return;
  st.log.push(i);
  st.waiting = null;
  choicesEl.hidden = true;
  echo(c.label);
  applyEffect(c, st);
  if (c.till || c.wallet) {
    ledger("", c.till, c.wallet);
    if (!st.fast) audio.sfx("drawer");
  }
  hud();
  if (!replaying) save();
  enter(c.to);
}

// ---------- akhir ----------
function foundEndings() { return JSON.parse(localStorage.getItem(EKEY) || "[]"); }
function showEnd(n) {
  st.ended = true;
  stopFast();
  hint.hidden = true;
  save();
  const found = new Set(foundEndings());
  found.add(n.end.id);
  localStorage.setItem(EKEY, JSON.stringify([...found]));
  const end = n.end, tone = end.tone || "neutral";
  $("endTitle").textContent = end.title;
  $("endText").textContent = end.text;
  $("endbox").dataset.tone = tone;
  $("endKicker").textContent = end.kicker || END_UI.kicker;
  const img = $("endImg");
  img.hidden = !end.img;
  if (end.img) { img.src = end.img; img.alt = end.imgAlt || ""; }
  const stats = $("endStats");
  stats.replaceChildren();
  for (const sDef of END_UI.stats) {
    const v = endStat(sDef.key);
    if (!v) continue;
    const d = el("div", "stat " + v.cls);
    d.append(el("span", "", sDef.label || v.label), el("b", "", v.value));
    stats.append(d);
  }
  stats.hidden = !stats.children.length;
  $("custTitle").hidden = $("endCust").hidden = !END_UI.showCustomers;
  $("endCust").replaceChildren(...st.customers.map((c) => {
    const li = el("li");
    li.append(el("span", "", c.time + " · " + c.who), el("b", "", c.total ? rp(c.total) : "–"));
    return li;
  }));
  renderEndings();
  $("end").hidden = false;
  shownAt = performance.now();
  audio.sfx("end-" + tone);
  buzz(tone === "bad" ? [80, 60, 80] : [30, 60, 30]);
}

// Statistik layar akhir (ui.end.stats): till, wallet, customers, sales, endings.
function endStat(key) {
  return {
    till: { label: L.till, value: st.till === 0 ? "Rp 0" : signed(st.till), cls: st.till >= LIMIT ? "good" : "bad" },
    wallet: { label: L.wallet, value: rp(st.wallet), cls: "" },
    customers: { label: L.customers, value: String(st.customers.length), cls: "" },
    sales: { label: L.sales, value: rp(st.sales), cls: "" },
    endings: { label: "Akhir", value: foundEndings().length + "/" + ENDINGS.length, cls: "" }
  }[key];
}
function renderEndings() {
  const found = new Set(foundEndings());
  const txt = fillT(END_UI.found, { n: found.size, total: ENDINGS.length });
  $("endFound").textContent = txt;
  $("startFound").textContent = found.size ? txt : "";
  $("sideFound").textContent = found.size ? txt : "";
  $("endList").replaceChildren(...ENDINGS.map((e) => el("li", found.has(e.id) ? "got" : "", found.has(e.id) ? "✓ " + e.title : "• " + END_UI.locked)));
}
$("reviewBtn").addEventListener("click", () => { if (!tooSoon()) $("end").hidden = true; }, { signal: scope.signal });
$("againBtn").addEventListener("click", () => { if (!tooSoon()) restart(); }, { signal: scope.signal });

// ---------- lembar (struk, pengaturan) ----------
function openSheet(which) {
  $("rollSec").hidden = which !== "roll";
  $("setSec").hidden = which !== "set";
  $("cover").hidden = false;
}
function closeSheet() { $("cover").hidden = true; $("app").focus({ preventScroll: true }); }
$("rollBtn").addEventListener("click", (e) => { e.stopPropagation(); openSheet("roll"); }, { signal: scope.signal });
$("setBtn").addEventListener("click", (e) => { e.stopPropagation(); openSheet("set"); }, { signal: scope.signal });
$("closeRoll").addEventListener("click", closeSheet, { signal: scope.signal });
$("closeSet").addEventListener("click", closeSheet, { signal: scope.signal });
$("cover").addEventListener("click", (e) => { if (e.target === $("cover")) closeSheet(); }, { signal: scope.signal });

function applySettings() {
  host.style.setProperty("--fs", settings.fs + "px");
  $("fs").value = settings.fs;
  for (const k of ["autoscan", "auto", "sound", "haptic"]) $(k).checked = settings[k];
  $("soundBtn").classList.toggle("muted", !settings.sound);
  $("soundBtn").setAttribute("aria-pressed", String(settings.sound));
}
$("fs").addEventListener("input", () => { settings.fs = +$("fs").value; saveSettings(); applySettings(); }, { signal: scope.signal });
for (const k of ["autoscan", "auto", "sound", "haptic"]) {
  $(k).addEventListener("change", () => {
    settings[k] = $(k).checked;
    saveSettings();
    applySettings();
    if (k === "sound") audio.volume();
    if (k === "auto" && settings.auto && !st.waiting) schedule(0);
    if (k === "autoscan" && settings.autoscan && st.waiting === "scan") autoScan();
  }, { signal: scope.signal });
}
$("soundBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  settings.sound = !settings.sound;
  saveSettings();
  applySettings();
  audio.init();
  audio.volume();
}, { signal: scope.signal });
$("restartBtn").addEventListener("click", () => { closeSheet(); restart(); }, { signal: scope.signal });


// ---------- input: ketuk, tahan, keyboard ----------
let holdT = null, ffT = null;
const app = $("app");
function isUi(t) { return t.closest("button, input, select, label, a, .cover, .sheet"); }
app.addEventListener("pointerdown", (e) => {
  if (isUi(e.target) || st.waiting) return;
  holdT = setTimeout(() => {
    app.classList.add("ff");
    ffT = setInterval(() => { if (!st.waiting && !st.ended) advance(); else stopFf(); }, 160);
  }, 420);
}, { signal: scope.signal });
function stopFf() { clearTimeout(holdT); clearInterval(ffT); ffT = null; app.classList.remove("ff"); }
app.addEventListener("pointerup", (e) => {
  const wasFf = !!ffT;
  stopFf();
  if (wasFf || isUi(e.target) || !$("start").hidden || !$("end").hidden) return;
  advance();
}, { signal: scope.signal });
app.addEventListener("pointercancel", stopFf, { signal: scope.signal });
app.addEventListener("pointerleave", stopFf, { signal: scope.signal });
root.addEventListener("keydown", (e) => {
  if (!$("start").hidden || !$("cover").hidden) {
    if (e.key === "Escape" && !$("cover").hidden) closeSheet();
    return;
  }
  if (st.waiting === "scan" && (e.key === " " || e.key === "Enter")) {
    e.preventDefault();
    scanItem(st.scan.done.indexOf(false));
    return;
  }
  if (st.waiting === "choice" && /^[1-9]$/.test(e.key)) {
    const b = choicesEl.children[+e.key - 1];
    if (b) choose(+b.dataset.i);
    return;
  }
  if ((e.key === " " || e.key === "Enter") && root.activeElement?.tagName !== "BUTTON") {
    e.preventDefault();
    advance();
  }
}, { signal: scope.signal });

// ---------- mulai, lanjut, ulang ----------
function reset() {
  clearTimeout(timer);
  st = fresh();
  lastTill = 0;
  lastWallet = st.wallet;
  feed.replaceChildren();
  choicesEl.hidden = true;
  $("end").hidden = true;
  hint.textContent = "Ketuk untuk lanjut · tahan untuk mempercepat";
  hint.classList.remove("scan");
  setStatus(STORE);
  setMood("night");
  renderCounter();
  renderRoll();
  hud();
}
function begin(log) {
  reset();
  audio.init();
  $("start").hidden = true;
  if (log && log.length) {
    st.replay = [...log];
    st.fast = true;
  }
  push(el("div", "tmark", st.time));
  enter(story.start);
  if (!st.fast && !st.waiting) setTimeout(() => { if (!st.ended) $("app").focus({ preventScroll: true }); }, 0);
}
function restart() {
  localStorage.removeItem(KEY);
  begin(null);
}
$("goBtn").addEventListener("click", () => { localStorage.removeItem(KEY); begin(null); }, { signal: scope.signal });
$("resumeBtn").addEventListener("click", () => {
  const s = JSON.parse(localStorage.getItem(KEY) || "null");
  begin(s?.log || null);
}, { signal: scope.signal });

// Layar awal dari cerita. {wallet} dan {limit} di lede menjadi angka yang ditebalkan.
function fillStoryText() {
  const S0 = UI.start || {};
  $("startKicker").textContent = S0.kicker || "";
  const h1 = $("startTitle");
  h1.replaceChildren();
  (S0.titleLines || [story.meta.title]).forEach((line, i) => { if (i) h1.append(document.createElement("br")); h1.append(line); });
  const vars = { wallet: rp(story.wallet || 0), limit: rp(Math.abs(LIMIT)) };
  const rich = (target, text) => {
    target.replaceChildren();
    String(text || "").split(/(\{wallet\}|\{limit\})/).forEach((part) => {
      const m = part.match(/^\{(wallet|limit)\}$/);
      target.append(m ? el("b", "", vars[m[1]]) : part);
    });
  };
  rich($("startLede"), S0.lede);
  $("startHow").replaceChildren(...(S0.how || []).map(([b, rest]) => { const li = el("li"); li.append(el("b", "", b), " "); const s = el("span"); rich(s, rest); li.append(s); return li; }));
  $("startTip").textContent = S0.tip || "";
  $("goBtn").textContent = S0.button || "Mulai";
  $("custTitle").textContent = END_UI.customersTitle;
  $("reviewBtn").textContent = END_BTN.review;
  $("againBtn").textContent = END_BTN.again;
  $("tillLab").textContent = L.till;
  $("walletLab").textContent = L.wallet;
  $("queueLab").textContent = L.queue;
  $("rollTitle").textContent = $("sideTitle").textContent = L.roll;
  $("clock").textContent = START_TIME;
}
fillStoryText();
applySettings();
st = fresh();
lastWallet = st.wallet;
setStatus(STORE);
renderCounter();
renderRoll();
hud();
renderEndings();
{
  const s = JSON.parse(localStorage.getItem(KEY) || "null");
  if (s && s.v === story.version && s.log?.length && !s.ended) {
    $("resumeBtn").hidden = false;
    $("resumeBtn").textContent = "Lanjutkan dari " + s.time;
    $("goBtn").textContent = "Mulai dari awal";
    $("goBtn").className = "ghost";
    $("resumeBtn").className = "primary";
    $("resumeBtn").parentElement.prepend($("resumeBtn"));
  } else if (s && s.v !== story.version) localStorage.removeItem(KEY);
}

for (const sel of ["#setSec .acts", "#start .acts", "#end .acts"]) {
  const a = el("a", "ghost homeLink", END_BTN.home);
  a.href = "/cerita";
  a.addEventListener("click", (e) => { if (tooSoon()) e.preventDefault(); }, { signal: scope.signal });
  root.querySelector(sel).append(a);
}

let disposed = false;
return () => {
  if (disposed) return;
  disposed = true;
  scope.dispose();
  resizeObserver.disconnect();
  audio.dispose();
  root.replaceChildren();
  if (previousMood === null) host.removeAttribute("data-mood");
  else host.setAttribute("data-mood", previousMood);
  if (previousFont) host.style.setProperty("--fs", previousFont, previousFontPriority);
  else host.style.removeProperty("--fs");
};
}
