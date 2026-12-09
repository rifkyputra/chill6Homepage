import style from "./style.css?inline";
import view from "../view.html?raw";
import { createScope } from "../../shared/lifecycle.js";
import { createAudio } from "../../shared/audio.js";
import { cond, resolveNext, asList } from "./logic.js";

export function mount(root, story) {
const scope = createScope();
const { setTimeout, clearTimeout, setInterval, clearInterval } = scope;
const document = root.ownerDocument;
const stylesheet = document.createElement("style");
stylesheet.textContent = style;
const template = document.createElement("template");
template.innerHTML = view;
root.replaceChildren(stylesheet, template.content);


// ===== Konstanta & util =====
const S = story.nodes;
const CH = story.characters;
const character = (c) => (typeof c === "string" ? { id: c, ...CH[c] } : c);
const ENDINGS = Object.values(S).filter((n) => n.end).map((n) => n.end);
const TOTAL = ENDINGS.length;
const CHAPTERS = Object.keys(story.chapters).length;
const TOTAL_CLUES = new Set(Object.values(story.nodes).flatMap((n) => (n.msgs || []).filter((m) => m.clue).map((m) => m.clue.id))).size;
// Layar akhir: teks & statistik dari story.ui.end, dengan bawaan engine.
const END_UI = Object.assign({ kicker: "Tamat", newBadge: "✨ Ending baru!", found: "{n}/{total} ending ditemukan", stats: [] }, story.ui?.end);
const END_BTN = Object.assign({ again: "Ulangi Bab {chapter}", restart: "Mulai dari awal" }, END_UI.buttons);
const fill = (t, vars) => String(t).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : "{" + k + "}"));
const foundText = () => fill(END_UI.found, { n: readEndings().length, total: TOTAL });
const NS = story.id + ".";
const KEY = NS + "save", SKEY = NS + "settings", EKEY = NS + "endings";
const HINT = "Ketuk untuk lanjut · tahan untuk mempercepat";
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const reducedMotion = () => motionQuery.matches;

const $ = (id) => root.getElementById(id);
const phone = $("phone"), feed = $("feed"), choicesEl = $("choices"), hint = $("hint"), statusEl = $("status");
const lock = $("lock"), recap = $("recap"), cover = $("cover"), lightbox = $("lightbox");

function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === "object" ? v : d; } catch (e) { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* penyimpanan penuh/diblokir: cerita tetap jalan */ } }

// ===== Teks dari file cerita =====
$("storyTitle").textContent = story.meta.title;
$("storyChapter").textContent = CHAPTERS + " bab";
$("lockDate").textContent = story.lock.date;
$("lockTime").textContent = story.lock.time;
$("lockFrom").textContent = CH[story.contact.unknown].name;
$("lockAv").src = CH[story.contact.unknown].img;
$("lockPreview").textContent = story.lock.preview;

// ===== Pengaturan =====
const settings = { fs: 16, speed: 1, auto: false, sound: true, haptic: true };
const savedSet = readJSON(SKEY, null);
if (savedSet) {
  if (Number.isFinite(savedSet.fs) && savedSet.fs >= 14 && savedSet.fs <= 22) settings.fs = savedSet.fs;
  if ([0.5, 1, 1.6].includes(savedSet.speed)) settings.speed = savedSet.speed;
  ["auto", "sound", "haptic"].forEach((k) => { if (typeof savedSet[k] === "boolean") settings[k] = savedSet[k]; });
} else if (window.innerWidth >= 740) settings.fs = 18; // tablet: teks lebih besar

const A = createAudio(settings, story.audio?.theme || "kamar");

function applySettings() {
  phone.style.setProperty("--fs", settings.fs + "px");
  $("fs").value = String(settings.fs);
  $("speed").value = String(settings.speed);
  $("auto").checked = settings.auto;
  $("sound").checked = settings.sound;
  $("haptic").checked = settings.haptic;
  $("soundBtn").textContent = settings.sound ? "🔊" : "🔇";
  $("soundBtn").setAttribute("aria-pressed", String(settings.sound));
  A.volume();
  writeJSON(SKEY, settings);
}

let st, gate = true, replaying = false, typingTimer = 0, typingEl = null, autoTimer = 0, ffTimer = 0, toastTimer = 0, keyboardUser = false;
let choicesShownAt = 0;

function buzz(p) { if (settings.haptic && !replaying && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* tidak didukung */ } } }
function sfx(t) { if (!replaying) A.sfx(t); }

// ===== Preload: gambar adegan sekarang dan semua adegan yang mungkin berikutnya =====
const preloaded = new Set();
function preloadAround(id) {
  const node = S[id];
  const nexts = typeof node.next === "string" ? [node.next] : asList(node.next).map((b) => b.to);
  [id, ...nexts, ...(node.choices || []).map((c) => c.to)].filter((t) => S[t]).forEach((t) => S[t].msgs.forEach((m) => {
    if (m.img && !preloaded.has(m.img)) { preloaded.add(m.img); const im = new Image(); im.src = m.img; }
  }));
}

// ===== Mesin cerita =====
function scroll() { feed.scrollTop = feed.scrollHeight; }
function el(tag, cls, text) { const d = document.createElement(tag); if (cls) d.className = cls; if (text != null) d.textContent = text; return d; }
function bubble(cls, text) { const d = el("div", "msg " + cls, text); feed.appendChild(d); scroll(); return d; }
function avatar(c, cls) {
  const im = el("img", cls); im.src = c.img; im.alt = ""; im.decoding = "async";
  return im;
}
function setHeader(c) {
  $("av").replaceChildren(avatar(c));
  $("name").textContent = c.name;
  statusEl.textContent = "online";
}
function overlayOpen() { return gate || !cover.hidden || !lightbox.hidden; }
function setFlags(v) { for (const f of asList(v)) st.flags[f] = true; }

// Pindah ke percakapan lain. Pertemuan pertama dengan tokoh = kartu perkenalan berpotret;
// sesudahnya cukup pembatas kecil. quiet: tanpa pembatas (misalnya saat nama asli terungkap).
function switchChat(ref, opts = {}) {
  const c = character(ref);
  if (st.chat && st.chat.id === c.id) return;
  const first = !st.chat;
  const met = st.met.includes(c.id);
  st.chat = c;
  if (!met) st.met.push(c.id);
  setHeader(c);
  if (!first) {
    if (!met) {
      const card = el("button", "meet"); card.type = "button";
      card.setAttribute("aria-label", "Profil " + c.name);
      const txt = el("div");
      txt.append(el("small", null, "Tokoh baru"), el("b", null, c.name), el("span", null, c.role));
      card.append(avatar(c), txt);
      card.addEventListener("click", () => openProfile(c.id));
      feed.appendChild(card);
      buzz(10);
    } else if (!opts.quiet) {
      const d = el("div", "divider");
      d.append(avatar(c), document.createTextNode("Chat dengan " + c.name));
      feed.appendChild(d);
    }
  }
  renderCast();
}

function applyPendingChat() {
  if (st.pendingChat) { const c = st.pendingChat; st.pendingChat = null; switchChat(c); }
}

function resetState() {
  clearTimeout(typingTimer); clearTimeout(autoTimer); ffStop();
  st = { flags: {}, clues: [], visited: [], log: [], node: null, queue: [], busy: false, pending: null, ended: false, chat: null, met: [], chapter: 1, checkpoints: {} };
  typingEl = null; feed.replaceChildren(); choicesEl.hidden = true; hint.hidden = false;
  switchChat(story.contact.unknown);
  renderClues(); enter(story.start);
}

function enter(id) {
  const node = S[id];
  if (!node) return;
  st.node = node; st.visited.push(id);
  if (node.chapter) { st.chapter = node.chapter; st.checkpoints[node.chapter] = st.log.length; }
  st.pendingChat = node.chat || null; // diterapkan setelah kartu adegan, lihat applyPendingChat()
  if (node.mood) { phone.dataset.mood = node.mood; A.setMood(node.mood); }
  setFlags(node.set);
  st.queue = node.msgs.slice();
  hint.hidden = false;
  preloadAround(id);
  schedule();
}

// Ambil pesan berikutnya yang syaratnya terpenuhi (dicek saat itu juga, karena pesan sebelumnya bisa menyalakan flag).
function nextMsg() {
  while (st.queue.length) {
    const m = st.queue.shift();
    if (cond(m, st.flags)) return m;
  }
  return null;
}
function hasMore() { return st.queue.some((m) => cond(m, st.flags)); }

function schedule() {
  clearTimeout(autoTimer);
  if (hasMore()) {
    if (settings.auto && !replaying && !overlayOpen()) autoTimer = setTimeout(advance, 900 * settings.speed);
    return;
  }
  st.queue = [];
  if (st.busy) return;
  applyPendingChat();
  hint.hidden = true;
  const node = st.node;
  if (node.choices) return showChoices();
  if (node.chapterEnd) return showChapterEnd(node);
  if (node.end) { if (!st.ended) { st.ended = true; save(); showEnd(node.end); } return; }
  const nx = resolveNext(node, st.flags);
  if (nx) enter(nx);
}

function advance() {
  if (gate) return;
  if (st.busy) { finishTyping(); return; } // ketuk saat mengetik = lewati jeda
  const m = nextMsg();
  if (!m) return;
  st.log.push("a"); save();
  if (m.f !== "scene") applyPendingChat();
  if (m.chat) switchChat(m.chat);
  if (!replaying && m.f === "them" && !reducedMotion()) {
    st.busy = true; st.pending = m;
    statusEl.textContent = m.voice ? "sedang merekam suara…" : "sedang mengetik…";
    typingEl = el("div", "msg them");
    const dots = el("span", "dots");
    for (let i = 0; i < 3; i++) dots.appendChild(el("span"));
    typingEl.appendChild(dots); feed.appendChild(typingEl); scroll();
    const len = m.t ? m.t.length : 40;
    typingTimer = setTimeout(finishTyping, Math.min(2400, 500 + len * 28) * settings.speed);
  } else { show(m); schedule(); }
}

function finishTyping() {
  clearTimeout(typingTimer); if (typingEl) typingEl.remove(); typingEl = null;
  statusEl.textContent = "online";
  const m = st.pending; st.pending = null; st.busy = false;
  if (m) { show(m); schedule(); }
}

function show(m) {
  if (m.reveal) switchChat(story.contact.revealed, { quiet: true });
  let node;
  if (m.f === "scene") {
    node = el("div", "scene");
    node.append(el("b", null, m.t), el("span", null, m.s || ""));
    feed.appendChild(node);
  } else if (m.f === "narr") {
    node = bubble("narr", m.t);
  } else if (m.img) {
    node = el("button", "msg imgmsg " + (m.f === "me" ? "me" : "them")); node.type = "button";
    node.setAttribute("aria-label", (m.alt || "Foto") + ". Ketuk untuk memperbesar.");
    const im = el("img"); im.src = m.img; im.alt = m.alt || ""; im.decoding = "async";
    im.addEventListener("load", scroll, { signal: scope.signal });
    node.appendChild(im); node.addEventListener("click", () => openLightbox(m.img, m.alt, m.caption));
    feed.appendChild(node);
  } else if (m.voice) node = voiceBubble(m.voice);
  else node = bubble(m.f, m.t);
  if (m.f === "them") { sfx("recv"); buzz(12); }
  if (m.f === "me") sfx("send");
  if (m.status) statusEl.textContent = m.status;
  if (m.shake && !replaying) {
    buzz([90, 40, 90]); sfx("thump");
    if (!reducedMotion()) { phone.classList.remove("shake"); void phone.offsetWidth; phone.classList.add("shake"); }
  }
  if (m.del) {
    const doDel = () => { node.className = "msg them deleted"; node.textContent = "Pesan ini telah dihapus"; };
    if (replaying) doDel(); else setTimeout(() => { doDel(); A.sfx("deleted"); buzz(20); }, 1500 * settings.speed);
  }
  setFlags(m.set);
  if (m.clue) addClue(m.clue);
  scroll();
}

function voiceBubble(v) {
  const wrap = el("div", "msg them");
  const row = el("div", "voice");
  const play = el("button", "play", "▶"); play.type = "button"; play.setAttribute("aria-label", "Putar pesan suara");
  const wave = el("div", "wave");
  const prog = el("div", "prog"); wave.appendChild(prog);
  for (let i = 0; i < 28; i++) {
    const b = el("i");
    b.style.height = Math.round(20 + 75 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))) + "%";
    wave.appendChild(b);
  }
  const dur = el("span", "dur", "0:0" + Math.round(v.dur));
  const tr = el("div", "transcript", v.text); tr.hidden = true;
  let playing = false;
  play.addEventListener("click", () => {
    if (playing) return;
    playing = true; play.textContent = "❚❚"; A.init(); A.voice(v.dur); buzz(8);
    if (!reducedMotion()) {
      prog.style.transition = "none"; prog.style.width = "0"; void prog.offsetWidth;
      prog.style.transition = "width " + v.dur + "s linear"; prog.style.width = "100%";
    }
    setTimeout(() => { playing = false; play.textContent = "▶"; prog.style.width = "100%"; tr.hidden = false; scroll(); }, v.dur * 1000);
  });
  row.append(play, wave, dur); wrap.append(row, tr); feed.appendChild(wrap);
  return wrap;
}

function showChoices() {
  choicesEl.replaceChildren();
  st.node.choices.forEach((c, i) => {
    if (!cond(c, st.flags)) return;
    const b = el("button", null, c.label); b.type = "button";
    b.addEventListener("click", () => choose(i));
    choicesEl.appendChild(b);
  });
  choicesEl.hidden = false;
  choicesShownAt = performance.now();
  if (keyboardUser && !replaying) choicesEl.querySelector("button").focus();
}

// Ketukan "lanjut" yang terlambat bisa mendarat di tombol yang baru muncul: abaikan 450 ms pertama.
const tooSoon = () => !replaying && performance.now() - choicesShownAt < 450;

function choose(i) {
  const c = st.node && st.node.choices && st.node.choices[i];
  if (!c || hasMore() || st.busy || !cond(c, st.flags) || tooSoon()) return;
  choicesEl.hidden = true; st.log.push("c" + i); save();
  setFlags(c.set);
  bubble("me", c.label); sfx("send"); buzz(10);
  if (c.note) { feed.appendChild(el("div", "note", c.note)); scroll(); }
  enter(c.to);
  if (!replaying) { phone.focus({ preventScroll: true }); advance(); } // tokoh langsung membalas
}

// ===== Akhir bab =====
function showChapterEnd(node) {
  if (st.chapterCard === node) return;
  st.chapterCard = node;
  const nextId = resolveNext(node, st.flags);
  const nextCh = S[nextId] && S[nextId].chapter;
  const box = el("div", "end chapter");
  const b = el("button", "primary", "Lanjut ke Bab " + nextCh + ": " + story.chapters[nextCh]); b.type = "button";
  b.addEventListener("click", () => { b.disabled = true; nextChapter(); });
  box.append(el("small", null, "Bab " + st.chapter + " selesai"), el("h3", null, node.chapterEnd.title), el("p", null, node.chapterEnd.text), b);
  feed.appendChild(box); scroll();
  choicesShownAt = performance.now();
  buzz([20, 40, 20]);
}
function nextChapter() {
  const node = st.node;
  if (!node.chapterEnd || st.chapterCard !== node || tooSoon()) return;
  st.log.push("n"); save();
  st.chapterCard = null;
  feed.querySelectorAll(".end.chapter button").forEach((b) => { b.disabled = true; });
  enter(resolveNext(node, st.flags));
  if (!replaying) { phone.focus({ preventScroll: true }); advance(); }
}

// ===== Ending =====
function readEndings() { const v = readJSON(EKEY, []); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
function renderEndings() {
  const found = readEndings();
  const t = foundText();
  $("sideFound").textContent = t; $("setFound").textContent = t;
  [$("endList"), $("sideEnds")].forEach((ul) => {
    ul.replaceChildren();
    ENDINGS.forEach((e) => {
      const got = found.includes(e.id);
      const li = el("li", got ? "got" : "", got ? e.title : "???");
      ul.appendChild(li);
    });
  });
}

// Nilai statistik yang bisa dipilih cerita lewat ui.end.stats: [{key, label}].
function endStat(key) {
  const metCount = st.met.filter((id) => !(id === story.contact.unknown && st.met.includes(story.contact.revealed))).length;
  return { chapter: st.chapter + "/" + CHAPTERS, clues: st.clues.length + "/" + TOTAL_CLUES, met: String(metCount), endings: readEndings().length + "/" + TOTAL }[key];
}

function showEnd(e) {
  const list = readEndings(); const isNew = !list.includes(e.id);
  if (isNew) { list.push(e.id); writeJSON(EKEY, list); }
  const tone = e.tone || "neutral";
  const box = el("div", "end final");
  box.dataset.tone = tone;
  if (e.img) {
    const im = el("img", "endimg"); im.src = e.img; im.alt = e.imgAlt || ""; im.decoding = "async";
    box.append(im);
  }
  const again = el("button", "primary", fill(END_BTN.again, { chapter: st.chapter })); again.type = "button";
  again.addEventListener("click", restartChapter);
  const all = el("button", "ghost", END_BTN.restart); all.type = "button";
  all.addEventListener("click", restartGame);
  const acts = el("div", "acts center"); acts.append(again, all);
  box.append(el("small", null, e.kicker || END_UI.kicker), el("h3", null, e.title), el("p", null, e.text));
  if (END_UI.stats.length) {
    const stats = el("div", "endstats");
    for (const s of END_UI.stats) {
      const v = endStat(s.key);
      if (v == null) continue;
      const d = el("div", "stat"); d.append(el("span", null, s.label), el("b", null, v));
      stats.append(d);
    }
    box.append(stats);
  }
  box.append(el("p", "found", (isNew && !replaying ? END_UI.newBadge + " " : "") + foundText()), acts);
  feed.appendChild(box); scroll(); renderEndings();
  if (!replaying) { A.sfx("end-" + tone); buzz(tone === "bad" ? [80, 60, 80] : [30, 60, 30]); }
}

// ===== Petunjuk =====
function addClue(c) {
  if (st.clues.some((x) => x.id === c.id)) return;
  st.clues.push(c); renderClues();
  if (!replaying) toast("🔍 Petunjuk baru: " + c.title);
}
function renderClues() {
  $("clueCount").textContent = st.clues.length ? String(st.clues.length) : "";
  [$("clueList"), $("sideList")].forEach((ul) => {
    ul.replaceChildren();
    if (!st.clues.length) { ul.appendChild(el("li", "empty", "Belum ada petunjuk. Perhatikan setiap pesan.")); return; }
    st.clues.slice().reverse().forEach((c) => {
      const li = el("li");
      li.append(el("strong", null, c.title), el("span", null, c.detail));
      if (c.img) {
        const b = el("button", "ghost", "Lihat foto"); b.type = "button";
        b.addEventListener("click", () => { closeSheet(); openLightbox(c.img, c.title, c.detail); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
  });
}
function toast(text) {
  const t = $("toast"); t.textContent = text; t.classList.remove("off");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("off"), 2400);
}

// Progres = log aksi (a: pesan berikutnya, cN: pilihan ke-N, n: lanjut bab). Versi cerita ikut disimpan
// supaya log lama tidak diputar ulang pada cerita yang strukturnya sudah berubah.
// ch/ended juga dibaca beranda untuk menampilkan progres.
function save() { if (!replaying) writeJSON(KEY, { v: story.version, log: st.log, t: Date.now(), ch: st.chapter, ended: st.ended }); }

function replay(log) {
  resetState();
  gate = false; replaying = true; feed.classList.add("noanim");
  for (const a of log) {
    if (a === "a") advance();
    else if (a === "n") nextChapter();
    else if (typeof a === "string" && a[0] === "c") choose(Number(a.slice(1)));
  }
  replaying = false; feed.classList.remove("noanim");
}

// ===== Layar kunci =====
function showLock() { gate = true; lock.hidden = false; lock.classList.remove("gone"); lock.style.transform = ""; }
function unlock() {
  if (!gate || lock.hidden) return;
  A.init(); A.setMood(phone.dataset.mood); A.sfx("notif"); buzz(15);
  gate = false; lock.style.transform = "";
  if (reducedMotion()) lock.hidden = true;
  else { lock.classList.add("gone"); setTimeout(() => { lock.hidden = true; }, 460); }
  phone.focus({ preventScroll: true });
  setTimeout(advance, 350);
}
let ly = null, ldy = 0;
lock.addEventListener("pointerdown", (e) => { ly = e.clientY; ldy = 0; try { lock.setPointerCapture(e.pointerId); } catch (er) { /* abaikan */ } });
lock.addEventListener("pointermove", (e) => { if (ly === null) return; ldy = Math.min(0, e.clientY - ly); if (!reducedMotion()) lock.style.transform = "translateY(" + ldy + "px)"; });
lock.addEventListener("pointerup", () => { if (ly === null) return; ly = null; if (ldy < -60 || ldy > -8) unlock(); else lock.style.transform = ""; });
lock.addEventListener("pointercancel", () => { ly = null; lock.style.transform = ""; });
lock.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); unlock(); } });

// ===== Rekap "Sebelumnya…" =====
function showRecap() {
  gate = true;
  const lines = [];
  st.visited.forEach((id) => { const r = S[id].recap; if (r && !lines.includes(r)) lines.push(r); });
  const shown = lines.slice(-5);
  if (st.clues.length) shown.push("Kamu sudah mengumpulkan " + st.clues.length + " petunjuk.");
  if (st.ended) shown.push("Kamu sudah sampai di akhir cerita.");
  $("recapChapter").textContent = "Bab " + st.chapter + ": " + story.chapters[st.chapter];
  const ul = $("recapList"); ul.replaceChildren();
  shown.forEach((l) => ul.appendChild(el("li", null, l)));
  recap.hidden = false; $("resumeBtn").focus({ preventScroll: true });
}
$("resumeBtn").addEventListener("click", () => {
  A.init(); A.setMood(phone.dataset.mood);
  recap.hidden = true; gate = false; phone.focus({ preventScroll: true }); scroll(); schedule();
});
$("recapRestart").addEventListener("click", () => { recap.hidden = true; restartGame(); });

// ===== Profil tokoh: fakta terbuka seiring pilihan, petunjuk, dan adegan yang sudah dilalui =====
const factVisible = (f) => cond(f, st.flags) && (!f.clue || st.clues.some((c) => c.id === f.clue)) && (!f.visited || st.visited.includes(f.visited));
function openProfile(id) {
  const c = character(id);
  $("profImg").src = c.img; $("profImg").alt = "Potret " + c.name;
  $("profName").textContent = c.name; $("profRole").textContent = c.role;
  const ul = $("profFacts"); ul.replaceChildren();
  const known = c.facts.filter(factVisible);
  known.forEach((f) => ul.appendChild(el("li", null, f.t)));
  const hidden = c.facts.length - known.length;
  if (hidden > 0) ul.appendChild(el("li", "locked", hidden + " hal lain belum kamu ketahui…"));
  openSheet("profile");
}
function renderCast() {
  [$("castList"), $("sideCast")].forEach((ul) => {
    ul.replaceChildren();
    // Kontak anonim (contact.unknown) disembunyikan begitu identitas aslinya (contact.revealed) sudah ditemui.
    st.met.filter((id) => !(id === story.contact.unknown && st.met.includes(story.contact.revealed))).forEach((id) => {
      const c = character(id);
      const li = el("li"); const b = el("button"); b.type = "button";
      b.append(avatar(c), el("span", null, c.name));
      b.addEventListener("click", () => { openProfile(id); });
      li.appendChild(b); ul.appendChild(li);
    });
  });
}
$("whoBtn").addEventListener("click", () => openProfile(st.chat.id));
$("closeProf").addEventListener("click", closeSheet);

// ===== Lembar bawah & lightbox =====
function openSheet(mode) {
  clearTimeout(autoTimer); ffStop();
  $("setSec").hidden = mode !== "settings"; $("clueSec").hidden = mode !== "clues"; $("profSec").hidden = mode !== "profile";
  $("restartBtn").textContent = "Ulangi Bab " + st.chapter;
  cover.hidden = false;
  ({ settings: $("closeSet"), clues: $("closeClues"), profile: $("closeProf") })[mode].focus({ preventScroll: true });
}
function closeSheet() { if (cover.hidden) return; cover.hidden = true; phone.focus({ preventScroll: true }); schedule(); }
cover.addEventListener("click", (e) => { if (e.target === cover) closeSheet(); });
$("setBtn").addEventListener("click", () => openSheet("settings"));
$("cluesBtn").addEventListener("click", () => openSheet("clues"));
$("closeSet").addEventListener("click", closeSheet);
$("closeClues").addEventListener("click", closeSheet);

function openLightbox(src, alt, caption) {
  clearTimeout(autoTimer);
  $("lbImg").src = src; $("lbImg").alt = alt || ""; $("lbCap").textContent = (caption || "") + " · ketuk untuk menutup";
  lightbox.hidden = false; buzz(8);
}
function closeLightbox() { lightbox.hidden = true; schedule(); }
lightbox.addEventListener("click", closeLightbox);

function closeOverlays() { cover.hidden = true; lightbox.hidden = true; recap.hidden = true; }
function restartGame() {
  try { localStorage.removeItem(KEY); } catch (e) { /* abaikan */ }
  closeOverlays();
  phone.dataset.mood = "night"; resetState(); A.setMood("night"); showLock();
}
// Ulangi bab = putar ulang log sampai titik awal bab ini.
function restartChapter() {
  const cp = st.checkpoints[st.chapter];
  if (!cp) return restartGame();
  const log = st.log.slice(0, cp);
  closeOverlays();
  replay(log);
  save(); lock.hidden = true; gate = false;
  A.init(); A.setMood(phone.dataset.mood);
  phone.focus({ preventScroll: true });
  advance();
}
$("restartBtn").addEventListener("click", restartChapter);
$("restartAllBtn").addEventListener("click", restartGame);

// ===== Kontrol pengaturan =====
$("fs").addEventListener("input", () => { const v = $("fs").valueAsNumber; if (Number.isFinite(v) && v >= 14 && v <= 22) { settings.fs = v; applySettings(); scroll(); } });
$("speed").addEventListener("change", () => { const v = Number($("speed").value); if ([0.5, 1, 1.6].includes(v)) { settings.speed = v; applySettings(); } });
$("auto").addEventListener("change", () => { settings.auto = $("auto").checked; applySettings(); });
$("sound").addEventListener("change", () => { settings.sound = $("sound").checked; A.init(); applySettings(); });
$("haptic").addEventListener("change", () => { settings.haptic = $("haptic").checked; applySettings(); buzz(15); });
$("soundBtn").addEventListener("click", () => { settings.sound = !settings.sound; A.init(); applySettings(); });

// ===== Pasang sebagai aplikasi (PWA) =====
let installEvent = null;
const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; $("installRow").hidden = false; }, { signal: scope.signal });
window.addEventListener("appinstalled", () => { $("installRow").hidden = true; toast("✅ Terpasang. Bisa dibaca offline."); }, { signal: scope.signal });
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  // iOS tidak punya prompt otomatis: beri petunjuk manual
  $("installRow").hidden = false; $("installBtn").hidden = true;
  $("installText").textContent = "Pasang: ketuk Bagikan ⬆︎ lalu \"Tambah ke Layar Utama\"";
}
$("installBtn").addEventListener("click", async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  if (scope.signal.aborted) return;
  installEvent = null; $("installRow").hidden = true;
});

// ===== Sentuhan: ketuk = lanjut, tahan = percepat, geser = scroll =====
function ffStart() {
  if (gate || ffTimer) return;
  hint.textContent = "⏩ Mempercepat… lepas untuk berhenti";
  ffTimer = setInterval(() => {
    if (!choicesEl.hidden || (!hasMore() && !st.busy)) return ffStop();
    advance();
  }, 240);
  buzz(10);
}
function ffStop() { if (ffTimer) { clearInterval(ffTimer); ffTimer = 0; } hint.textContent = HINT; }
let pd = null;
function onDown(e) {
  keyboardUser = false;
  if ((e.button && e.button !== 0) || e.target.closest("button")) return;
  pd = { x: e.clientX, y: e.clientY, moved: false, ff: false };
  pd.timer = setTimeout(() => { if (pd && !pd.moved) { pd.ff = true; ffStart(); } }, 380);
}
function onMove(e) { if (pd && !pd.moved && Math.hypot(e.clientX - pd.x, e.clientY - pd.y) > 10) { pd.moved = true; clearTimeout(pd.timer); } }
function onUp() { if (!pd) return; clearTimeout(pd.timer); if (pd.ff) ffStop(); else if (!pd.moved) advance(); pd = null; }
function onCancel() { if (!pd) return; clearTimeout(pd.timer); ffStop(); pd = null; }
[feed, hint].forEach((x) => {
  x.addEventListener("pointerdown", onDown); x.addEventListener("pointermove", onMove);
  x.addEventListener("pointerup", onUp); x.addEventListener("pointercancel", onCancel); x.addEventListener("pointerleave", onCancel);
  x.addEventListener("contextmenu", (e) => e.preventDefault());
});
root.addEventListener("keydown", (e) => {
  keyboardUser = true;
  if (e.key === "Escape") { if (!lightbox.hidden) closeLightbox(); else closeSheet(); return; }
  if ((e.key === " " || e.key === "Enter") && (e.target === phone || e.target === feed || e.target === root.host)) { e.preventDefault(); advance(); }
}, { signal: scope.signal });

// ===== Mulai: lanjutkan dari progres tersimpan, atau tampilkan layar kunci =====
applySettings(); renderEndings();
const saved = readJSON(KEY, null);
if (saved && saved.v === story.version && Array.isArray(saved.log) && saved.log.length) {
  replay(saved.log);
  lock.hidden = true; // lanjut dari progres: layar kunci tidak dipakai
  showRecap();
} else { resetState(); showLock(); }

const home = document.createElement("a");
home.href = "/cerita"; home.className = "ghost homeLink"; home.textContent = "← Semua cerita";
$("setSec").querySelector(".acts").prepend(home);

return () => {
  if (scope.signal.aborted) return;
  scope.dispose();
  A.dispose();
  installEvent = null;
  root.replaceChildren();
};
}
