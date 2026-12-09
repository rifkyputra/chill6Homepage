// Memeriksa file cerita: target yang hilang, jalan buntu, node/ending yang tak terjangkau.
// Menelusuri SEMUA kombinasi pilihan (flag ikut dihitung), lalu mencetak ringkasan jalur.
// Pakai: node apps/web/src/stories/engines/chat/validate.mjs apps/web/src/stories/content/<cerita>/story.json
import { readFileSync, writeFileSync } from "node:fs";
import { cond, resolveNext, flagsFrom } from "./src/logic.js";
import { checkEndings } from "../shared/check-endings.mjs";

const file = process.argv[2];
if (!file) { console.error("Pakai: node apps/web/src/stories/engines/chat/validate.mjs apps/web/src/stories/content/<cerita>/story.json"); process.exit(2); }
const story = JSON.parse(readFileSync(file, "utf8"));
const S = story.nodes;
const errors = [];

// 1. Pemeriksaan statis
const targetsOf = (n) => [
  ...(typeof n.next === "string" ? [n.next] : Array.isArray(n.next) ? n.next.map((b) => b.to) : []),
  ...(n.choices || []).map((c) => c.to)
];
for (const [id, n] of Object.entries(S)) {
  if (!Array.isArray(n.msgs)) errors.push(`${id}: tidak punya msgs`);
  const exits = [n.choices, n.next, n.end].filter(Boolean).length;
  if (exits === 0) errors.push(`${id}: jalan buntu (tidak ada choices/next/end)`);
  if (n.choices && n.next) errors.push(`${id}: punya choices dan next sekaligus`);
  if (n.chapterEnd && !n.next) errors.push(`${id}: chapterEnd tanpa next`);
  if (Array.isArray(n.next) && n.next[n.next.length - 1].if) errors.push(`${id}: cabang next terakhir harus tanpa syarat (default)`);
  for (const t of targetsOf(n)) if (!S[t]) errors.push(`${id}: target "${t}" tidak ada`);
  for (const m of n.msgs || []) if (m.img && !m.alt) errors.push(`${id}: gambar ${m.img} tanpa alt`);
}
if (!S[story.start]) errors.push(`start "${story.start}" tidak ada`);

// Tokoh: setiap chat merujuk tokoh yang ada; fakta merujuk petunjuk/adegan yang ada.
const CH = story.characters || {};
const clueIds = new Set(Object.values(S).flatMap((n) => n.msgs.filter((m) => m.clue).map((m) => m.clue.id)));
for (const ref of [story.contact.unknown, story.contact.revealed]) if (!CH[ref]) errors.push(`contact: tokoh "${ref}" tidak ada`);
for (const [id, n] of Object.entries(S)) {
  for (const ref of [n.chat, ...n.msgs.map((m) => m.chat)].filter(Boolean)) if (typeof ref !== "string" || !CH[ref]) errors.push(`${id}: chat "${ref}" bukan id tokoh`);
}
for (const [id, c] of Object.entries(CH)) {
  for (const k of ["name", "role", "img"]) if (!c[k]) errors.push(`tokoh ${id}: tidak punya ${k}`);
  for (const f of c.facts || []) {
    if (f.clue && !clueIds.has(f.clue)) errors.push(`tokoh ${id}: fakta merujuk petunjuk "${f.clue}" yang tidak ada`);
    if (f.visited && !S[f.visited]) errors.push(`tokoh ${id}: fakta merujuk adegan "${f.visited}" yang tidak ada`);
  }
}

errors.push(...checkEndings(story, file, ["chapter", "clues", "met", "endings"]));

// 2. Telusuri semua jalur
const visited = new Set();
const endings = {};
let paths = 0;
function walk(id, flags, trail, depth, picks = []) {
  if (depth > 200) { errors.push("kemungkinan loop: " + trail.join(" → ")); return; }
  const n = S[id];
  if (!n) return;
  visited.add(id);
  flags = flagsFrom(n, flags);
  trail = [...trail, id];
  if (n.end) {
    paths++;
    (endings[n.end.id] ||= { title: n.end.title, count: 0, example: null }).count++;
    endings[n.end.id].example ||= trail.join(" → ");
    endings[n.end.id].picks ||= picks;
    return;
  }
  if (n.choices) {
    const avail = n.choices.filter((c) => cond(c, flags));
    if (!avail.length) errors.push(`${id}: semua pilihan tersembunyi untuk flag ${JSON.stringify(flags)}`);
    avail.forEach((c, i) => walk(c.to, flagsFrom({ set: c.set }, flags), trail, depth + 1, [...picks, i]));
    return;
  }
  const nx = resolveNext(n, flags);
  if (!nx) { errors.push(`${id}: next tidak menghasilkan target untuk flag ${JSON.stringify(flags)}`); return; }
  walk(nx, flags, trail, depth + 1, picks);
}
walk(story.start, {}, [], 0);

for (const id of Object.keys(S)) if (!visited.has(id)) errors.push(`${id}: tidak pernah terjangkau`);

console.log(`Node: ${Object.keys(S).length} · Jalur lengkap: ${paths} · Ending: ${Object.keys(endings).length}`);
for (const [id, e] of Object.entries(endings)) console.log(`  ${e.title} (${id}): ${e.count} jalur`);
// Argumen kedua (opsional): tulis satu urutan pilihan per ending, untuk tes browser.
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(endings).map(([k, e]) => [k, e.picks]))));
if (errors.length) {
  console.error("\nMASALAH:\n  " + [...new Set(errors)].join("\n  "));
  process.exit(1);
}
console.log("OK: tidak ada jalan buntu, target hilang, atau node tak terjangkau.");
