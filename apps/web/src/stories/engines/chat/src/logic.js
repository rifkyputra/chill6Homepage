// Logika cerita murni (tanpa DOM): dipakai oleh mesin cerita dan oleh scripts/validate-story.mjs.

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Syarat tampil: semua flag di "if" aktif, dan tidak satu pun flag di "ifnot" aktif.
export function cond(obj, flags) {
  return asList(obj.if).every((f) => flags[f]) && !asList(obj.ifnot).some((f) => flags[f]);
}

// "next" bisa berupa id node, atau daftar cabang [{if, ifnot, to}, ..., {to}] yang dicek berurutan.
export function resolveNext(node, flags) {
  if (typeof node.next === "string") return node.next;
  if (Array.isArray(node.next)) {
    const branch = node.next.find((b) => cond(b, flags));
    return branch ? branch.to : null;
  }
  return null;
}

// Flag yang aktif setelah semua pesan sebuah node tampil (untuk validator).
export function flagsFrom(node, flags) {
  let f = { ...flags };
  for (const s of asList(node.set)) f[s] = true;
  for (const m of node.msgs || []) if (m.set && cond(m, f)) for (const s of asList(m.set)) f[s] = true;
  return f;
}

export { asList };
