// Pemeriksaan bersama untuk akhir cerita (dipakai validator tiap engine):
// end.tone harus good/neutral/bad, end.img harus ada di assets/ dan punya imgAlt,
// ui.end.stats hanya boleh memakai key yang dikenal engine.
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { THEMES } from "./audio.js";

const TONES = new Set(["good", "neutral", "bad"]);
export function checkEndings(story, storyFile, statKeys) {
  const errors = [];
  const assets = resolve(dirname(storyFile), "assets");
  for (const [id, n] of Object.entries(story.nodes)) {
    if (!n.end) continue;
    const e = n.end;
    for (const k of ["id", "title", "text"]) if (!e[k]) errors.push(`${id}: end tanpa ${k}`);
    if (e.tone && !TONES.has(e.tone)) errors.push(`${id}: end.tone "${e.tone}" harus good / neutral / bad`);
    if (e.img) {
      if (!existsSync(resolve(assets, e.img.replace(/^\//, "")))) errors.push(`${id}: end.img ${e.img} tidak ada di assets/`);
      if (!e.imgAlt) errors.push(`${id}: end.img tanpa imgAlt`);
    }
  }
  // Tema suara (story.audio.theme) harus salah satu tema di engines/shared/audio.js.
  if (story.audio?.theme && !THEMES.includes(story.audio.theme)) errors.push(`audio.theme "${story.audio.theme}" tidak dikenal (pilihan: ${THEMES.join(", ")})`);
  for (const s of story.ui?.end?.stats || []) if (!statKeys.includes(s.key)) errors.push(`ui.end.stats: key "${s.key}" tidak dikenal (pilihan: ${statKeys.join(", ")})`);
  return errors;
}
