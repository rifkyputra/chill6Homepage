// Fungsi murni yang dipakai mesin cerita (main.js) dan validator.
// State: flags (tidak pernah padam), till (selisih laci kas), wallet (uang di dompet pemain).
export const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Syarat: if (semua flag nyala), ifnot (tidak ada yang nyala), minTill/maxTill, minWallet/maxWallet.
export function cond(obj, st) {
  if (!asList(obj.if).every((f) => st.flags[f])) return false;
  if (asList(obj.ifnot).some((f) => st.flags[f])) return false;
  if (obj.minTill != null && st.till < obj.minTill) return false;
  if (obj.maxTill != null && st.till > obj.maxTill) return false;
  if (obj.minWallet != null && st.wallet < obj.minWallet) return false;
  if (obj.maxWallet != null && st.wallet > obj.maxWallet) return false;
  return true;
}

export function resolveNext(node, st) {
  if (typeof node.next === "string") return node.next;
  if (Array.isArray(node.next)) {
    const b = node.next.find((b) => cond(b, st));
    return b ? b.to : null;
  }
  return null;
}

// Efek satu objek (node, pesan, atau pilihan): flag + uang laci + uang dompet.
export function applyEffect(obj, st) {
  for (const f of asList(obj.set)) st.flags[f] = true;
  if (obj.till) st.till += obj.till;
  if (obj.wallet) st.wallet += obj.wallet;
}

// Total belanja satu pesan scan.
export const scanTotal = (m) => (m.items || []).reduce((a, it) => a + (it.price || 0) * (it.qty || 1), 0);

export function availableChoices(node, st) {
  return (node.choices || []).filter((c) => cond(c, st));
}

// Jalankan semua pesan sebuah node secara instan (untuk validator & replay).
export function runNode(node, st) {
  applyEffect(node, st);
  for (const m of node.msgs || []) {
    if (!cond(m, st)) continue;
    applyEffect(m, st);
    if (m.f === "scan") st.sales += scanTotal(m);
    if (m.f === "void") st.sales -= m.amount || 0;
  }
}
