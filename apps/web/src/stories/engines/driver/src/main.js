import style from "./style.css?inline";
import view from "../view.html?raw";
import { cond, resolveNext, availableChoices, applyEffect, cashOf } from "./logic.js";
import { createAudio } from "../../shared/audio.js";
import { createScope } from "../../shared/lifecycle.js";
import { drawMap } from "./map.js";

export function mount(root, story) {
const scope = createScope();
const { setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame } = scope;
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
// Teks antarmuka dari cerita (story.ui), dengan bawaan engine.
const UI = story.ui || {};
const L = Object.assign({ earnings: "Pendapatan", target: "Target", passengers: "Penumpang", rating: "Rating" }, UI.labels);
// Layar akhir: label, tombol, statistik, daftar penumpang, semuanya dari story.ui.end.
const END_UI = Object.assign({
  kicker: "Akhir", found: "Akhir ditemukan: {n}/{total}", locked: "belum ditemukan", passengersTitle: "Penumpang", showPassengers: true,
  stats: [{ key: "earnings" }, { key: "target" }, { key: "passengers" }, { key: "rating" }]
}, UI.end);
const END_BTN = Object.assign({ review: "Lihat lagi", again: "Main lagi", home: "← Semua cerita" }, END_UI.buttons);
const fillT = (t, vars) => String(t).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : "{" + k + "}"));
const APP = UI.appName || "Aplikasi";
const START_TIME = UI.startTime || "22:00";
const OFFER_MS = (UI.offerSeconds || 15) * 1000;
const ENDINGS = Object.values(S).filter((n) => n.end).map((n) => n.end);
const $ = (id) => root.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const rp = (n) => (n < 0 ? "−Rp " : "Rp ") + Math.abs(n).toLocaleString("id-ID");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- pengaturan ----------
const settings = Object.assign({ fs: 17, timer: true, auto: false, sound: true, haptic: true, speed: 1 }, JSON.parse(localStorage.getItem(SKEY) || "{}"));
const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify(settings));
const audio = createAudio(settings, story.audio?.theme || "jalan");
const buzz = (p) => settings.haptic && navigator.vibrate && navigator.vibrate(p);

// ---------- state ----------
let st;
function fresh() {
  return { node: null, idx: 0, flags: {}, cash: 0, log: [], replay: [], fast: false, busy: false, waiting: null,
    group: [], unread: 0, pax: [], trip: null, progress: 0, offer: null, ended: false, time: START_TIME, mood: "night" };
}

const feed = $("feed"), choicesEl = $("choices"), hint = $("hint");
let timer = null, offerT = null;
let shownAt = 0;
const tooSoon = () => performance.now() - shownAt < 450;

function save() {
  localStorage.setItem(KEY, JSON.stringify({ v: story.version, log: st.log, time: st.time, ended: st.ended, cash: st.cash, t: Date.now() }));
}

// ---------- HUD ----------
function hud() {
  $("clock").textContent = st.time;
  $("cash").textContent = rp(st.cash);
  $("cash").classList.toggle("neg", st.cash < 0);
  const pct = Math.max(0, Math.min(100, (st.cash / story.target) * 100));
  $("mfill").style.width = pct + "%";
  $("mbar").setAttribute("aria-valuenow", String(Math.round(pct)));
  $("mbar").classList.toggle("done", st.cash >= story.target);
  const rated = st.pax.filter((p) => p.rating);
  $("rating").textContent = rated.length ? "★ " + (rated.reduce((a, p) => a + p.rating, 0) / rated.length).toFixed(1).replace(".", ",") : "★ –";
  const b = $("badge");
  b.hidden = !st.unread;
  b.textContent = st.unread > 9 ? "9+" : String(st.unread);
}
function setStatus(s) { $("status").textContent = s; }
function setMood(m) {
  st.mood = m;
  host.dataset.mood = m;
  if (!st.fast) audio.setMood(m);
}
function map() { drawMap($("map"), st.trip, st.progress, st.offer); }

// ---------- feed ----------
function push(node) {
  if (!st.fast && !reduced.matches) node.classList.add("in");
  feed.append(node);
  if (!st.fast) feed.scrollTo({ top: feed.scrollHeight, behavior: reduced.matches ? "auto" : "smooth" });
}
function timeMark(t) {
  push(el("div", "tmark", t));
}

function toast(title, text) {
  if (st.fast) return;
  const t = $("toast");
  t.replaceChildren(el("b", "", title), el("span", "", text));
  t.classList.remove("off");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add("off"), 2600);
}

function addGroup(who, text) {
  const item = { who, text, time: st.time };
  st.group.push(item);
  if (who !== "Kamu" && $("cover").hidden !== false) st.unread++;
  for (const list of [$("groupList"), $("sideList")]) list.append(groupItem(item));
  const side = $("sideList");
  side.scrollTop = side.scrollHeight;
}
function groupItem(g) {
  const li = el("li", g.who === "Kamu" ? "me" : "");
  li.append(el("b", "", g.who), el("p", "", g.text), el("time", "", g.time));
  return li;
}

function show(m) {
  if (m.mood) setMood(m.mood);
  switch (m.f) {
    case "narr":
      push(el("p", "narr", m.t));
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
    case "chat": {
      const d = el("div", "bub chat");
      d.append(el("span", "who", "Chat · " + m.who), el("span", "", m.t));
      push(d);
      if (!st.fast) { audio.sfx("recv"); buzz(20); }
      break;
    }
    case "group": {
      addGroup(m.who, m.t);
      const d = el("button", "notif grp" + (m.who === "Kamu" ? " mine" : ""));
      d.type = "button";
      d.append(el("span", "src", "Grup · " + story.group.name), el("b", "", m.who), el("span", "txt", m.t));
      d.addEventListener("click", (e) => { e.stopPropagation(); openSheet("group"); });
      push(d);
      if (!st.fast && m.who !== "Kamu") { audio.sfx("notif"); toast(m.who + " · grup", m.t); }
      break;
    }
    case "sms": {
      const d = el("div", "notif sms");
      d.append(el("span", "src", "WhatsApp"), el("b", "", m.who), el("span", "txt", m.t));
      push(d);
      if (!st.fast) { audio.sfx("notif"); buzz([30, 60, 30]); toast(m.who, m.t); }
      break;
    }
    case "alert": {
      const d = el("div", "notif alert");
      d.append(el("span", "src", "⚠ " + APP), el("span", "txt", m.t));
      push(d);
      if (!st.fast) { audio.sfx("deleted"); buzz([80, 40, 80]); }
      break;
    }
    case "pay": {
      st.cash += cashOf(m);
      st.progress = 1;
      const who = st.trip?.name || "Penumpang";
      st.pax.push({ name: who, fare: cashOf(m), rating: m.rating });
      const d = el("div", "receipt");
      const top = el("div", "rt");
      top.append(el("span", "", "Perjalanan selesai · " + who), el("b", "", "+" + rp(cashOf(m))));
      d.append(top);
      if (m.tip) d.append(el("span", "mut", "termasuk tip " + rp(m.tip)));
      d.append(el("span", "stars", "★".repeat(m.rating) + "☆".repeat(5 - m.rating)));
      if (m.note) d.append(el("span", "rnote", "“" + m.note + "”"));
      push(d);
      if (!st.fast) { audio.sfx("send"); audio.tone && audio.ctx && settings.sound && audio.tone(1318, 0.05, 0.25, 0.05); }
      break;
    }
    case "cash": {
      st.cash += cashOf(m);
      const d = el("div", "receipt in-money");
      const top = el("div", "rt");
      top.append(el("span", "", m.t), el("b", "", (m.amount > 0 ? "+" : "") + rp(m.amount)));
      d.append(top);
      push(d);
      if (!st.fast) audio.sfx("notif");
      break;
    }
  }
  if (st.trip && m.f !== "pay" && st.progress < 0.9) st.progress = Math.min(0.9, st.progress + 0.13);
  hud();
  map();
}

// ---------- mesin ----------
function enter(id) {
  const n = S[id];
  st.node = id;
  st.idx = 0;
  if (n.time && n.time !== st.time) { st.time = n.time; timeMark(n.time); }
  if (n.mood) setMood(n.mood);
  if (n.status) setStatus(n.status);
  if (n.route) {
    st.trip = { from: n.route.from, to: n.route.to, name: n.route.pax || st.lastOffer || "Penumpang" };
    st.progress = 0.05;
  } else if (n.status && n.status.startsWith("Menunggu")) {
    st.trip = null;
    st.progress = 0;
  }
  applyEffect(n, st);
  hud();
  map();
  if (st.fast) return run();
  // Pesan pertama node muncul sendiri; berikutnya dengan ketukan.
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
  hint.hidden = false;
  if (settings.auto) timer = setTimeout(advance, ms + 1400 * settings.speed);
}

// Satu langkah: tampilkan pesan berikutnya, atau selesaikan node.
function advance() {
  if (st.busy || st.waiting || st.ended) return;
  clearTimeout(timer);
  const m = nextMsg();
  if (m) {
    st.idx++;
    applyEffect(m, st);
    show(m);
    if (!st.fast) schedule(Math.min(2200, 400 + (m.t || "").length * 18));
    return;
  }
  finish();
}

// Mode cepat (replay): jalankan sampai ada keputusan yang belum ada di log.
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
  if (n.offer || n.choices) {
    if (st.replay.length) {
      const i = st.replay.shift();
      return choose(i, true);
    }
    if (st.fast) stopFast();
    return n.offer ? showOffer(n.offer) : showChoices(n);
  }
  const nx = resolveNext(n, st);
  enter(nx);
}

function stopFast() {
  st.fast = false;
  audio.setMood(st.mood);
  feed.scrollTop = feed.scrollHeight;
}


function showChoices(n) {
  hint.hidden = true;
  choicesEl.replaceChildren();
  availableChoices(n, st).forEach((c, i) => {
    const b = el("button", "choice", c.label);
    b.type = "button";
    b.dataset.i = i;
    b.addEventListener("click", (e) => { e.stopPropagation(); if (!tooSoon()) choose(i); });
    choicesEl.append(b);
  });
  choicesEl.hidden = false;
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
  const avail = availableChoices(n, st);
  const c = avail[i];
  if (!c) return;
  st.log.push(i);
  st.waiting = null;
  choicesEl.hidden = true;
  closeOffer();
  if (n.offer) {
    const accepted = i === 0;
    if (accepted) st.lastOffer = n.offer.name;
    push(el("div", "act " + (accepted ? "ok" : "no"), accepted ? "✓ Order diterima · " + n.offer.name : (st.timedOut ? "⏱ Order dialihkan ke driver lain" : "✕ Order dilewati")));
    st.timedOut = false;
    if (accepted && !st.fast) { audio.sfx("send"); buzz(25); }
    st.offer = null;
  } else echo(c.label);
  applyEffect(c, st);
  hud();
  if (!replaying) save();
  enter(c.to);
}

// ---------- order masuk ----------
function showOffer(o) {
  st.offer = o;
  map();
  hint.hidden = true;
  $("oFare").textContent = rp(o.fare);
  $("oKm").textContent = String(o.km).replace(".", ",") + " km";
  $("oFrom").textContent = o.from;
  $("oTo").textContent = o.to;
  $("oNote").textContent = o.note ? "“" + o.note + "”" : "";
  $("oPax").textContent = o.name + " · ★ " + o.rating.toFixed(1).replace(".", ",");
  $("offer").hidden = false;
  st.waiting = "offer";
  shownAt = performance.now();
  audio.sfx("notif");
  setTimeout(() => audio.sfx("notif"), 600);
  buzz([60, 80, 60, 80, 60]);
  startCountdown();
  $("oAccept").focus({ preventScroll: true });
}
function startCountdown() {
  cancelAnimationFrame(offerT);
  const fill = $("otFill"), lab = $("otLab");
  if (!settings.timer) {
    fill.style.width = "100%";
    lab.textContent = "Batas waktu order dimatikan di pengaturan";
    return;
  }
  const total = OFFER_MS;
  let left = total, last = performance.now();
  const tick = (now) => {
    // Waktu hanya berjalan saat layar terlihat dan tidak ada lembar yang terbuka.
    if (!document.hidden && $("cover").hidden) left -= now - last;
    last = now;
    fill.style.width = Math.max(0, (left / total) * 100) + "%";
    lab.textContent = "Dialihkan ke driver lain dalam " + Math.max(0, Math.ceil(left / 1000)) + " detik";
    if (left <= 0) {
      st.timedOut = true;
      return choose(1);
    }
    offerT = requestAnimationFrame(tick);
  };
  offerT = requestAnimationFrame(tick);
}
function closeOffer() {
  cancelAnimationFrame(offerT);
  $("offer").hidden = true;
}
$("oAccept").addEventListener("click", (e) => { e.stopPropagation(); if (!tooSoon()) choose(0); });
$("oSkip").addEventListener("click", (e) => { e.stopPropagation(); if (!tooSoon()) choose(1); });

// ---------- akhir ----------
function foundEndings() { return JSON.parse(localStorage.getItem(EKEY) || "[]"); }
function showEnd(n) {
  st.ended = true;
  stopFast();
  hint.hidden = true;
  setStatus("Offline");
  save();
  const found = new Set(foundEndings());
  found.add(n.end.id);
  localStorage.setItem(EKEY, JSON.stringify([...found]));
  $("endTitle").textContent = n.end.title;
  $("endText").textContent = n.end.text;
  const end = n.end, tone = end.tone || "neutral";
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
  $("paxTitle").hidden = $("endPax").hidden = !END_UI.showPassengers;
  const pax = $("endPax");
  pax.replaceChildren(...st.pax.map((p) => {
    const li = el("li");
    li.append(el("span", "", p.name), el("span", "mut", "★".repeat(p.rating || 0)), el("b", "", rp(p.fare)));
    return li;
  }));
  renderEndings();
  $("end").hidden = false;
  shownAt = performance.now();
  audio.sfx("end-" + tone);
  buzz(tone === "bad" ? [80, 60, 80] : [30, 60, 30]);
}

// Statistik yang bisa dipilih cerita lewat ui.end.stats: [{key, label?}].
function endStat(key) {
  const rated = st.pax.filter((p) => p.rating);
  const avg = rated.length ? "★ " + (rated.reduce((a, p) => a + p.rating, 0) / rated.length).toFixed(1).replace(".", ",") : "–";
  const gap = st.cash - story.target;
  return {
    earnings: { label: L.earnings, value: rp(st.cash), cls: st.cash >= story.target ? "good" : "bad" },
    target: { label: L.target, value: rp(story.target), cls: "" },
    gap: { label: gap >= 0 ? "Lebih" : "Kurang", value: rp(Math.abs(gap)), cls: gap >= 0 ? "good" : "bad" },
    passengers: { label: L.passengers, value: String(st.pax.length), cls: "" },
    rating: { label: L.rating, value: avg, cls: "" },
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
// Ketukan yang memunculkan layar akhir jangan sampai ikut "mengklik" tombolnya.
$("reviewBtn").addEventListener("click", () => { if (!tooSoon()) $("end").hidden = true; });
$("againBtn").addEventListener("click", () => { if (!tooSoon()) restart(); });

// ---------- lembar (grup, pengaturan) ----------
function openSheet(which) {
  $("groupSec").hidden = which !== "group";
  $("setSec").hidden = which !== "set";
  $("cover").hidden = false;
  if (which === "group") {
    st.unread = 0;
    hud();
    $("groupList").scrollTop = $("groupList").scrollHeight;
  }
}
function closeSheet() { $("cover").hidden = true; $("app").focus({ preventScroll: true }); }
$("groupBtn").addEventListener("click", (e) => { e.stopPropagation(); openSheet("group"); });
$("setBtn").addEventListener("click", (e) => { e.stopPropagation(); openSheet("set"); });
$("closeGroup").addEventListener("click", closeSheet);
$("closeSet").addEventListener("click", closeSheet);
$("cover").addEventListener("click", (e) => { if (e.target === $("cover")) closeSheet(); });

function applySettings() {
  host.style.setProperty("--fs", settings.fs + "px");
  $("fs").value = settings.fs;
  $("timer").checked = settings.timer;
  $("auto").checked = settings.auto;
  $("sound").checked = settings.sound;
  $("haptic").checked = settings.haptic;
  $("soundBtn").classList.toggle("muted", !settings.sound);
  $("soundBtn").setAttribute("aria-pressed", String(settings.sound));
}
$("fs").addEventListener("input", () => { settings.fs = +$("fs").value; saveSettings(); applySettings(); });
for (const k of ["timer", "auto", "sound", "haptic"]) {
  $(k).addEventListener("change", () => {
    settings[k] = $(k).checked;
    saveSettings();
    applySettings();
    if (k === "sound") audio.volume();
    if (k === "auto" && settings.auto && !st.waiting) schedule(0);
  });
}
$("soundBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  settings.sound = !settings.sound;
  saveSettings();
  applySettings();
  audio.init();
  audio.volume();
});
$("restartBtn").addEventListener("click", () => { closeSheet(); restart(); });

// ---------- input: ketuk, tahan, keyboard ----------
let holdT = null, ffT = null;
const app = $("app");
function isUi(t) { return t.closest("a, button, input, select, label, .offer, .cover, .sheet"); }
app.addEventListener("pointerdown", (e) => {
  if (isUi(e.target) || st.waiting) return;
  holdT = setTimeout(() => {
    app.classList.add("ff");
    ffT = setInterval(() => { if (!st.waiting && !st.ended) advance(); else stopFf(); }, 160);
  }, 420);
});
function stopFf() { clearTimeout(holdT); clearInterval(ffT); ffT = null; app.classList.remove("ff"); }
app.addEventListener("pointerup", (e) => {
  const wasFf = !!ffT;
  stopFf();
  if (wasFf || isUi(e.target) || !$("start").hidden || !$("end").hidden) return;
  advance();
});
app.addEventListener("pointercancel", stopFf);
app.addEventListener("pointerleave", stopFf);
root.addEventListener("keydown", (e) => {
  if (!$("start").hidden || !$("cover").hidden) {
    if (e.key === "Escape" && !$("cover").hidden) closeSheet();
    return;
  }
  if (e.target.closest("a, input, select, textarea") || e.target.isContentEditable) return;
  if (st.waiting === "offer") {
    if (e.key === "Enter" && root.activeElement?.tagName !== "BUTTON") choose(0);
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
  closeOffer();
  st = fresh();
  feed.replaceChildren();
  $("groupList").replaceChildren();
  $("sideList").replaceChildren();
  choicesEl.hidden = true;
  $("end").hidden = true;
  setStatus("Offline");
  setMood("night");
  hud();
  map();
}
function begin(log) {
  reset();
  audio.init();
  $("start").hidden = true;
  if (log && log.length) {
    st.replay = [...log];
    st.fast = true;
  }
  timeMark(st.time);
  enter(story.start);
  if (!st.fast && !st.waiting) setTimeout(() => { if (!st.ended) $("app").focus({ preventScroll: true }); }, 0);
}
function restart() {
  localStorage.removeItem(KEY);
  begin(null);
}
$("goBtn").addEventListener("click", () => { localStorage.removeItem(KEY); begin(null); });
$("resumeBtn").addEventListener("click", () => {
  const s = JSON.parse(localStorage.getItem(KEY) || "null");
  begin(s?.log || null);
});

// Awal: isi layar dari cerita
function fillStoryText() {
  const S0 = UI.start || {};
  $("startKicker").textContent = S0.kicker || "";
  const h1 = $("startTitle");
  h1.replaceChildren();
  (S0.titleLines || [story.meta.title]).forEach((line, i) => { if (i) h1.append(document.createElement("br")); h1.append(line); });
  // {target} di lede menjadi angka target yang ditebalkan.
  const lede = $("startLede");
  lede.replaceChildren();
  (S0.lede || "").split("{target}").forEach((part, i) => { if (i) lede.append(el("b", "", rp(story.target))); lede.append(part); });
  $("startHow").replaceChildren(...(S0.how || []).map(([b, rest]) => { const li = el("li"); li.append(el("b", "", b), " " + rest); return li; }));
  $("startTip").textContent = S0.tip || "";
  $("goBtn").textContent = S0.button || "Mulai";
  $("paxTitle").textContent = END_UI.passengersTitle;
  $("reviewBtn").textContent = END_BTN.review;
  $("againBtn").textContent = END_BTN.again;
  $("timerLabel").textContent = `Batas waktu order (${OFFER_MS / 1000} detik)`;
  $("clock").textContent = START_TIME;
}
fillStoryText();
$("target").textContent = rp(story.target);
$("groupName").textContent = story.group.name;
$("groupMembers").textContent = story.group.members + " anggota";
$("sideName").textContent = story.group.name;
applySettings();
st = fresh();
hud();
map();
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

// Home navigation belongs to the containing site.
for (const sel of ["#setSec .acts", "#start .acts", "#end .acts"]) {
  const a = el("a", "ghost homeLink", END_BTN.home);
  a.href = "/cerita";
  a.addEventListener("click", (e) => { if (tooSoon()) e.preventDefault(); });
  root.querySelector(sel).append(a);
}

let disposed = false;
return () => {
  if (disposed) return;
  disposed = true;
  scope.dispose();
  audio.dispose();
  if (previousMood === null) host.removeAttribute("data-mood");
  else host.setAttribute("data-mood", previousMood);
  if (previousFont) host.style.setProperty("--fs", previousFont, previousFontPriority);
  else host.style.removeProperty("--fs");
  root.replaceChildren();
};
}
