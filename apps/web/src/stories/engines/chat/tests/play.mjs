// Tes sentuh headless untuk cerita chat: mainkan setiap akhir lewat urutan pilihan dari validator,
// di HP dan tablet, lalu laporkan akhir yang tercapai, error console, dan file yang 404.
// Pakai: STORY=apps/web/src/stories/content/<slug>/story.json PATHS=<paths.json dari validator> PW=/path/ke/playwright-core
//        CHROME=/path/ke/chrome BASE=http://127.0.0.1:3001/cerita/<slug> node apps/web/src/stories/engines/chat/tests/play.mjs
import { readFileSync, mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PW || "playwright-core");
const BASE = process.env.BASE || "http://127.0.0.1:3001/cerita/nomor-tak-dikenal";
const OUT = process.env.OUT_DIR || new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const ID = JSON.parse(readFileSync(process.env.STORY, "utf8")).id;
const paths = Object.entries(JSON.parse(readFileSync(process.env.PATHS, "utf8")));
const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
};
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const errors = [];
let failed = 0;

for (const dev of ["phone", "tablet"]) {
  for (const [endId, picks] of paths) {
    const ctx = await browser.newContext(DEVICES[dev]);
    const page = await ctx.newPage();
    page.on("console", (m) => m.type() === "error" && errors.push(`${dev}: ${m.text()}`));
    page.on("pageerror", (e) => errors.push(`${dev}: ${e.message}`));
    page.on("response", (r) => r.status() >= 400 && errors.push(`${dev}: ${r.status()} ${r.url()}`));
    await page.goto(BASE);
    const player = page.locator("[data-story-player]");
    await player.locator("#lock").waitFor({ state: "visible" });
    await player.locator("#lock").focus();
    await page.keyboard.press("Enter"); // buka layar kunci
    await page.waitForTimeout(900);
    await player.locator("#setBtn").tap();
    await player.locator("#sound").uncheck();
    await player.locator("#speed").selectOption("0.5");
    await player.locator("#closeSet").tap();
    const t0 = Date.now();
    let k = 0, reached = null;
    for (let i = 0; i < 3000 && !reached; i++) {
      const s = await page.evaluate((id) => {
        const root = document.querySelector("[data-story-player]").shadowRoot;
        const ch = root.getElementById("choices");
        const next = [...root.querySelectorAll("#feed button")].some((x) => /Lanjut ke Bab/.test(x.textContent) && !x.disabled);
        return { ch: ch.hidden ? 0 : ch.children.length, next, ends: JSON.parse(localStorage.getItem(id + ".endings") || "[]") };
      }, ID);
      if (s.ends.length) { reached = s.ends[s.ends.length - 1]; break; }
      if (s.next) { await page.waitForTimeout(500); await player.locator("#feed button", { hasText: "Lanjut ke Bab" }).last().tap(); continue; }
      if (s.ch) { await page.waitForTimeout(500); await player.locator("#choices button").nth(picks[k++]).tap(); continue; }
      if (await player.locator("#hint").isVisible()) await player.locator("#hint").tap({ timeout: 600 }).catch(() => {});
      else await page.waitForTimeout(80);
    }
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}${dev}-${endId}.png` });
    const ok = reached === endId;
    if (!ok) failed++;
    console.log(`${ok ? "LULUS" : "GAGAL"} ${dev} ${endId} (${picks.join("")}) → ${reached ?? "tidak sampai akhir"} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    await ctx.close();
  }
}
await browser.close();
const uniq = [...new Set(errors)];
console.log(uniq.length ? "Error console / 404:\n  " + uniq.join("\n  ") : "Tanpa error console atau 404.");
console.log(failed || uniq.length ? "ADA YANG GAGAL" : "SEMUA LULUS");
process.exit(failed || uniq.length ? 1 : 0);
