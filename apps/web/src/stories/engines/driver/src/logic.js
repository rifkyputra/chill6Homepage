// Fungsi murni yang dipakai mesin cerita (main.js) dan validator.
export const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Syarat: if (semua flag nyala), ifnot (tidak ada yang nyala), minCash / maxCash (uang malam ini).
export function cond(obj, st) {
  if (!asList(obj.if).every((f) => st.flags[f])) return false;
  if (asList(obj.ifnot).some((f) => st.flags[f])) return false;
  if (obj.minCash != null && st.cash < obj.minCash) return false;
  if (obj.maxCash != null && st.cash > obj.maxCash) return false;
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

// Uang yang dihasilkan satu pesan (setoran, tip, patungan).
export function cashOf(m) {
  if (m.f === "pay") return (m.fare || 0) + (m.tip || 0);
  if (m.f === "cash") return m.amount || 0;
  return 0;
}

// Terapkan satu efek (node, pesan, atau pilihan) ke state: flag + uang.
export function applyEffect(obj, st) {
  for (const f of asList(obj.set)) st.flags[f] = true;
  if (obj.cash) st.cash += obj.cash;
}

// Pilihan yang tersedia di node (dipakai untuk indeks di log maupun di validator).
export function availableChoices(node, st) {
  if (node.offer) return [{ label: "Terima", to: node.offer.accept }, { label: "Lewati", to: node.offer.skip }];
  return (node.choices || []).filter((c) => cond(c, st));
}

// Jalankan semua pesan sebuah node secara instan (untuk validator & replay).
export function runNode(node, st) {
  applyEffect(node, st);
  for (const m of node.msgs || []) {
    if (!cond(m, st)) continue;
    applyEffect(m, st);
    st.cash += cashOf(m);
  }
}
