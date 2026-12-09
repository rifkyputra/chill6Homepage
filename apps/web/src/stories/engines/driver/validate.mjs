// Validator Narik Malam: cek struktur, lalu telusuri SEMUA kombinasi pilihan
// (termasuk terima/lewati order) sambil menghitung flag dan uang.
// Dari apps/web: node src/stories/engines/driver/validate.mjs src/stories/content/<cerita>/story.json [paths.json]
// Argumen kedua (opsional) menulis contoh urutan pilihan per ending, dipakai tes browser.
import { writeFileSync, readFileSync } from "node:fs";
import { resolveNext, runNode, availableChoices, applyEffect } from "./src/logic.js";
import { checkEndings } from "../shared/check-endings.mjs";

if (!process.argv[2]) { console.error("Pakai: node src/stories/engines/driver/validate.mjs src/stories/content/<cerita>/story.json [paths.json]"); process.exit(2); }
const story = JSON.parse(readFileSync(process.argv[2], "utf8"));
for (const k of ["id", "meta", "target", "group", "start", "nodes"]) if (!story[k]) { console.error(`story.json tidak punya "${k}"`); process.exit(1); }

const S = story.nodes;
const errors = [];
const TYPES = new Set(["narr", "say", "me", "chat", "group", "sms", "pay", "cash", "alert"]);

for (const [id, n] of Object.entries(S)) {
  const exits = [n.offer, n.choices, n.next, n.end].filter(Boolean).length;
  if (exits !== 1) errors.push(`${id}: harus punya tepat satu dari offer/choices/next/end (ada ${exits})`);
  for (const m of n.msgs || []) {
    if (!TYPES.has(m.f)) errors.push(`${id}: jenis pesan "${m.f}" tidak dikenal`);
    if (["say", "group", "sms", "chat"].includes(m.f) && !m.who) errors.push(`${id}: pesan ${m.f} tanpa who`);
    if (m.f !== "pay" && !m.t) errors.push(`${id}: pesan ${m.f} tanpa teks`);
  }
  const targets = [
    ...(n.offer ? [n.offer.accept, n.offer.skip] : []),
    ...(n.choices || []).map((c) => c.to),
    ...(typeof n.next === "string" ? [n.next] : Array.isArray(n.next) ? n.next.map((b) => b.to) : [])
  ];
  for (const t of targets) if (!S[t]) errors.push(`${id}: target "${t}" tidak ada`);
  if (Array.isArray(n.next)) {
    const last = n.next[n.next.length - 1];
    if (last.if || last.ifnot || last.minCash != null || last.maxCash != null) errors.push(`${id}: cabang next terakhir harus tanpa syarat`);
  }
}
if (!S[story.start]) errors.push(`start "${story.start}" tidak ada`);
errors.push(...checkEndings(story, process.argv[2], ["earnings", "target", "gap", "passengers", "rating", "endings"]));

const visited = new Set();
const endings = {};
let paths = 0;
function walk(id, st, choices, depth) {
  if (depth > 100) return errors.push("kemungkinan loop di " + id);
  const n = S[id];
  visited.add(id);
  st = { flags: { ...st.flags }, cash: st.cash };
  runNode(n, st);
  if (n.end) {
    paths++;
    const e = (endings[n.end.id] ||= { title: n.end.title, count: 0, cash: [Infinity, -Infinity], examples: [] });
    e.count++;
    e.cash = [Math.min(e.cash[0], st.cash), Math.max(e.cash[1], st.cash)];
    if (e.examples.length < 2 || choices.length < e.examples[0].length) {
      e.examples.push(choices);
      e.examples.sort((a, b) => a.length - b.length);
      e.examples = e.examples.slice(0, 2);
    }
    return;
  }
  if (n.offer || n.choices) {
    const avail = availableChoices(n, st);
    if (!avail.length) errors.push(`${id}: tidak ada pilihan tersedia untuk ${JSON.stringify(st.flags)}`);
    avail.forEach((c, i) => {
      const s2 = { flags: { ...st.flags }, cash: st.cash };
      applyEffect(c, s2);
      walk(c.to, s2, [...choices, i], depth + 1);
    });
    return;
  }
  const nx = resolveNext(n, st);
  if (!nx) return errors.push(`${id}: next tidak menghasilkan target`);
  walk(nx, st, choices, depth + 1);
}
walk(story.start, { flags: {}, cash: 0 }, [], 0);
for (const id of Object.keys(S)) if (!visited.has(id)) errors.push(`${id}: tidak pernah terjangkau`);

const rp = (n) => "Rp " + n.toLocaleString("id-ID");
console.log(`Node: ${Object.keys(S).length} · Jalur lengkap: ${paths} · Ending: ${Object.keys(endings).length}`);
for (const [id, e] of Object.entries(endings)) console.log(`  ${e.title} (${id}): ${e.count} jalur, uang ${rp(e.cash[0])} s.d. ${rp(e.cash[1])}`);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(endings).map(([k, e]) => [k, e.examples])), null, 1));
if (errors.length) {
  console.error("\nMASALAH:\n  " + [...new Set(errors)].join("\n  "));
  process.exit(1);
}
console.log("OK: tidak ada jalan buntu, target hilang, atau node tak terjangkau.");
