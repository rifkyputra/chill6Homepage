// Tes sentuh headless untuk engine kasir: mainkan setiap akhir lewat jalur dari validator
// (memindai setiap barang dengan ketukan), di HP dan tablet; plus lanjut setelah reload,
// ukuran sentuh, dan error console / 404.
// From apps/web/src/stories: STORY=content/<slug>/story.json PATHS=<validator paths.json>
// PW=/path/to/playwright-core CHROME=/path/to/chrome BASE=http://127.0.0.1:5173/cerita/<slug> node engines/kasir/tests/play.mjs
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PW || "playwright-core");
const BASE = process.env.BASE || "http://127.0.0.1:5173/cerita/kembalian";
const OUT = process.env.OUT_DIR || new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const STORY = JSON.parse(readFileSync(process.env.STORY || new URL("../../../content/kembalian/story.json", import.meta.url), "utf8"));
const paths = JSON.parse(readFileSync(process.env.PATHS, "utf8"));
const LONGEST = Object.values(paths).flat().sort((a, b) => b.length - a.length)[0];
const FIRST = Object.keys(paths)[0];
const resumeOnly = process.argv.includes("--resume-only");
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
};
const results = [];
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const player = (page) => page.locator("[data-story-player]");
const tap = (page, selector) => player(page).locator(selector).tap();
const snapshot = (page) => player(page).evaluate((host) => {
  const root = host.shadowRoot;
  const state = Object.fromEntries(["till", "wallet", "clock", "queue", "cust", "choices"].map((id) => [id, root.getElementById(id).textContent]));
  // Saves replay choices, not the order in which the player scanned goods.
  // Preserve receipt chronology and every line/duplicate, ignoring scan order.
  state.receipts = [...root.querySelectorAll("#sideRoll .receipt")].map((receipt) => ({
    heading: receipt.querySelector(".rh").textContent,
    lines: [...receipt.querySelectorAll(".ln")].map((line) => line.textContent).sort()
  }));
  return state;
});

async function open(dev, startShot) {
  const ctx = await browser.newContext(DEVICES[dev]);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${dev}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${dev}: ${e.message}`));
  page.on("response", (r) => r.status() >= 400 && errors.push(`${dev}: ${r.status()} ${r.url()}`));
  await page.goto(BASE);
  await player(page).locator("#goBtn").waitFor({ state: "visible" });
  if (startShot) await page.screenshot({ path: OUT + startShot });
  await tap(page, "#goBtn");
  await tap(page, "#setBtn");
  for (const id of ["sound", "haptic", "auto", "autoscan"]) await player(page).locator("#" + id).setChecked(false);
  await tap(page, "#restartBtn");
  return { ctx, page };
}
const ui = (page) => player(page).evaluate((host) => {
  const root = host.shadowRoot;
  const hint = root.getElementById("hint");
  return {
    end: !root.getElementById("end").hidden,
    waiting: !root.getElementById("choices").hidden ? "choice" : !hint.hidden && hint.classList.contains("scan") ? "scan" : null,
    hint: !hint.hidden,
    clock: root.getElementById("clock").textContent
  };
});

// Mainkan sampai akhir: pindai barang dengan ketukan, pilih sesuai urutan indeks.
async function play(page, choices, shots = {}, stopAfter = Infinity) {
  let k = 0;
  for (let step = 0; step < 1500; step++) {
    const u = await ui(page);
    if (u.end) return k;
    if (k >= stopAfter && u.waiting === "choice") return k;
    if (u.waiting === "scan") {
      if (shots.scan && !shots.scanDone) { await page.screenshot({ path: OUT + shots.scan }); shots.scanDone = true; }
      await sleep(470);
      const item = player(page).locator("#items .item:not(.done)").first();
      const index = await item.getAttribute("data-i");
      const bounds = await item.boundingBox();
      if (!bounds || bounds.width < 44 || bounds.height < 44) throw new Error("scan target below 44px");
      const lines = player(page).locator("#feed .receipt").last().locator(".ln");
      const before = await lines.count();
      await item.tap();
      if (!await player(page).locator(`#items .item[data-i="${index}"]`).isDisabled()) throw new Error("scan did not disable item");
      if (await lines.count() <= before) throw new Error("scan did not print a receipt line");
      continue;
    }
    if (u.waiting === "choice") {
      if (shots.choice && !shots.choiceDone && k >= 3) { await page.screenshot({ path: OUT + shots.choice }); shots.choiceDone = true; }
      await sleep(470);
      if (choices[k] == null) throw new Error("unexpected extra choice");
      await tap(page, `#choices button[data-i="${choices[k]}"]`);
      k++;
      continue;
    }
    if (u.hint) await player(page).locator("#feed").tap({ timeout: 600, position: { x: 20, y: 20 } });
    else await sleep(60);
  }
  throw new Error("did not reach ending; last clock " + (await ui(page)).clock);
}

for (const dev of resumeOnly ? [] : ["phone", "tablet"]) {
  for (const [ending, examples] of Object.entries(paths)) {
    for (const [n, choices] of examples.entries()) {
      if (dev === "tablet" && n > 0) continue;
      const { ctx, page } = await open(dev);
      const t0 = Date.now();
      try {
        const shots = n === 0 && ending === FIRST ? { scan: `${dev}-scan.png`, choice: `${dev}-choice.png` } : {};
        const chosen = await play(page, choices, shots);
        const got = await player(page).locator("#endTitle").textContent();
        const text = await player(page).locator("#endText").textContent();
        const expected = Object.values(STORY.nodes).find((node) => node.end?.id === ending).end;
        const found = await page.evaluate((id) => JSON.parse(localStorage.getItem(id + ".endings") || "[]"), STORY.id);
        const pass = chosen === choices.length && got === expected.title && text === expected.text && found.includes(ending);
        results.push({ dev, ending, variant: n + 1, pass, got, choices: choices.join(""), ms: Date.now() - t0 });
        await page.screenshot({ path: `${OUT}${dev}-end-${ending}-${n + 1}.png` });
        if (ending === FIRST && n === 0) {
          await sleep(470);
          await tap(page, "#reviewBtn");
          await sleep(300);
          await page.screenshot({ path: `${OUT}${dev}-review.png` });
        }
      } catch (e) {
        results.push({ dev, ending, variant: n + 1, pass: false, error: e.message });
        await page.screenshot({ path: `${OUT}${dev}-fail-${ending}-${n + 1}.png` });
      }
      await ctx.close();
    }
  }
}

// Layar awal + lanjut setelah reload
{
  const { ctx, page } = await open("phone", "phone-start.png");
  const taken = await play(page, LONGEST, {}, Math.min(4, LONGEST.length - 1));
  const before = await snapshot(page);
  await page.reload();
  await player(page).locator("#resumeBtn").waitFor({ state: "visible" });
  await tap(page, "#resumeBtn");
  await player(page).locator("#choices").waitFor({ state: "visible" });
  const after = await snapshot(page);
  results.push({ dev: "phone", test: "progres lanjut setelah reload", pass: JSON.stringify(before) === JSON.stringify(after), before, after });
  const chosen = await play(page, LONGEST.slice(taken));
  const ending = Object.entries(paths).find(([, examples]) => examples.includes(LONGEST))[0];
  const expected = Object.values(STORY.nodes).find((node) => node.end?.id === ending).end;
  const got = await player(page).locator("#endTitle").textContent();
  const text = await player(page).locator("#endText").textContent();
  const found = await page.evaluate((id) => JSON.parse(localStorage.getItem(id + ".endings") || "[]"), STORY.id);
  results.push({ dev: "phone", test: "lanjut setelah reload sampai akhir", pass: chosen + taken === LONGEST.length && got === expected.title && text === expected.text && found.includes(ending), got, ending });
  await ctx.close();
}

// Ukuran sentuh: semua tombol (termasuk barang di meja) >= 44px
if (!resumeOnly) {
  const { ctx, page } = await open("phone");
  await play(page, LONGEST, {}, 1);
  const small = await player(page).evaluate((host) => [...host.shadowRoot.querySelectorAll("button")].filter((b) => b.offsetParent && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).map((b) => b.id || b.textContent.slice(0, 20)));
  results.push({ dev: "phone", test: "target sentuh >= 44px", pass: small.length === 0, small });
  await ctx.close();
}

await browser.close();
writeFileSync(OUT + "report.json", JSON.stringify({ results, errors }, null, 1));
for (const r of results) console.log(`${r.pass ? "LULUS" : "GAGAL"} ${r.dev} ${r.test || r.ending + " #" + r.variant} ${r.choices ? "(" + r.choices + ")" : ""} ${r.ms ? (r.ms / 1000).toFixed(1) + "s" : ""} ${r.error || ""}`);
const uniq = [...new Set(errors)];
console.log(uniq.length ? "Error console / 404:\n  " + uniq.join("\n  ") : "Tanpa error console atau 404.");
const failed = results.filter((r) => !r.pass).length;
console.log(failed || uniq.length ? "ADA YANG GAGAL" : "SEMUA LULUS");
process.exit(failed || uniq.length ? 1 : 0);
