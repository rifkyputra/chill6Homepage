// Validator engine kasir: cek struktur, lalu telusuri SEMUA kombinasi pilihan
// sambil menghitung flag, selisih laci (till), dan dompet (wallet).
// From apps/web/src/stories: node engines/kasir/validate.mjs content/<slug>/story.json [paths.json]
// Argumen kedua (opsional) menulis 2 contoh urutan pilihan per akhir, dipakai tes browser.
import { writeFileSync, readFileSync } from "node:fs";
import { resolveNext, runNode, availableChoices, applyEffect } from "./src/logic.js";
import { checkEndings } from "../shared/check-endings.mjs";

if (!process.argv[2]) { console.error("Usage: node engines/kasir/validate.mjs content/<slug>/story.json [paths.json]"); process.exit(2); }
const story = JSON.parse(readFileSync(process.argv[2], "utf8"));
for (const k of ["id", "meta", "start", "nodes"]) if (!story[k]) { console.error(`story.json tidak punya "${k}"`); process.exit(1); }

const S = story.nodes;
const errors = [];
const TYPES = new Set(["narr", "think", "say", "me", "scan", "pay", "ledger", "count", "void"]);

for (const [id, n] of Object.entries(S)) {
  const exits = [n.choices, n.next, n.end].filter(Boolean).length;
  if (exits !== 1) errors.push(`${id}: harus punya tepat satu dari choices/next/end (ada ${exits})`);
  if ("customer" in n && n.customer !== null && typeof n.customer !== "string") errors.push(`${id}: customer harus string atau null`);
  for (const m of n.msgs || []) {
    if (!TYPES.has(m.f)) errors.push(`${id}: jenis pesan "${m.f}" tidak dikenal`);
    if (m.f === "say" && !m.who) errors.push(`${id}: pesan say tanpa who`);
    if (["narr", "think", "say", "me"].includes(m.f) && !m.t) errors.push(`${id}: pesan ${m.f} tanpa teks`);
    if (m.f === "scan") {
      if (!Array.isArray(m.items) || !m.items.length) errors.push(`${id}: scan tanpa items`);
      for (const it of m.items || []) if (!it.name || typeof it.price !== "number") errors.push(`${id}: barang scan butuh name dan price (angka)`);
    }
    if (m.f === "pay" && typeof m.given !== "number") errors.push(`${id}: pay butuh given (uang yang diberikan)`);
    if (m.f === "void" && (!m.name || typeof m.amount !== "number")) errors.push(`${id}: void butuh name dan amount (angka)`);
    if (m.f === "ledger" && !m.till && !m.wallet) errors.push(`${id}: ledger tanpa till/wallet`);
  }
  for (const c of n.choices || []) if (!c.label || !c.to) errors.push(`${id}: pilihan butuh label dan to`);
  const targets = [
    ...(n.choices || []).map((c) => c.to),
    ...(typeof n.next === "string" ? [n.next] : Array.isArray(n.next) ? n.next.map((b) => b.to) : [])
  ];
  for (const t of targets) if (!S[t]) errors.push(`${id}: target "${t}" tidak ada`);
  if (Array.isArray(n.next)) {
    const last = n.next[n.next.length - 1];
    if (["if", "ifnot", "minTill", "maxTill", "minWallet", "maxWallet"].some((k) => last[k] != null)) errors.push(`${id}: cabang next terakhir harus tanpa syarat`);
  }
}
if (!S[story.start]) errors.push(`start "${story.start}" tidak ada`);
errors.push(...checkEndings(story, process.argv[2], ["till", "wallet", "customers", "sales", "endings"]));

const visited = new Set();
const endings = {};
let paths = 0;
const range = (r, v) => [Math.min(r[0], v), Math.max(r[1], v)];
function walk(id, st, choices, depth) {
  if (depth > 150) return errors.push("kemungkinan loop di " + id);
  const n = S[id];
  visited.add(id);
  st = { ...st, flags: { ...st.flags } };
  runNode(n, st);
  if (n.end) {
    paths++;
    const e = (endings[n.end.id] ||= { title: n.end.title, count: 0, till: [Infinity, -Infinity], wallet: [Infinity, -Infinity], examples: [] });
    e.count++;
    e.till = range(e.till, st.till);
    e.wallet = range(e.wallet, st.wallet);
    if (e.examples.length < 2 || choices.length < e.examples[e.examples.length - 1].length) {
      e.examples.push(choices);
      e.examples.sort((a, b) => a.length - b.length);
      e.examples = e.examples.slice(0, 2);
    }
    return;
  }
  if (n.choices) {
    const avail = availableChoices(n, st);
    if (!avail.length) errors.push(`${id}: tidak ada pilihan tersedia untuk ${JSON.stringify(st.flags)}`);
    avail.forEach((c, i) => {
      const s2 = { ...st, flags: { ...st.flags } };
      applyEffect(c, s2);
      walk(c.to, s2, [...choices, i], depth + 1);
    });
    return;
  }
  const nx = resolveNext(n, st);
  if (!nx) return errors.push(`${id}: next tidak menghasilkan target`);
  walk(nx, st, choices, depth + 1);
}
walk(story.start, { flags: {}, till: 0, wallet: story.wallet || 0, sales: 0 }, [], 0);
for (const id of Object.keys(S)) if (!visited.has(id)) errors.push(`${id}: tidak pernah terjangkau`);

const rp = (n) => (n < 0 ? "−Rp " : "Rp ") + Math.abs(n).toLocaleString("id-ID");
console.log(`Node: ${Object.keys(S).length} · Jalur lengkap: ${paths} · Ending: ${Object.keys(endings).length}`);
for (const [id, e] of Object.entries(endings)) console.log(`  ${e.title} (${id}): ${e.count} jalur, laci ${rp(e.till[0])} s.d. ${rp(e.till[1])}, dompet ${rp(e.wallet[0])} s.d. ${rp(e.wallet[1])}`);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(endings).map(([k, e]) => [k, e.examples])), null, 1));
if (errors.length) {
  console.error("\nMASALAH:\n  " + [...new Set(errors)].join("\n  "));
  process.exit(1);
}
console.log("OK: tidak ada jalan buntu, target hilang, atau node tak terjangkau.");
