// Tes sentuh headless: mainkan setiap ending lewat jalur dari validator (tests/paths.json),
// di HP dan tablet; plus batas waktu order, lanjut setelah reload, dan error console.
// Run from apps/web: STORY=src/stories/content/<slug>/story.json PATHS=<validator paths.json> PW=/path/to/playwright-core CHROME=/path/to/chrome BASE=http://127.0.0.1:5190/cerita/<slug> node src/stories/engines/driver/tests/play.mjs
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PW || "playwright-core");
const BASE = process.env.BASE || "http://127.0.0.1:5190/cerita/narik-malam";
const OUT = process.env.OUT_DIR || new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const paths = JSON.parse(readFileSync(process.env.PATHS));
// Cerita yang dites (bawaan Narik Malam): id-nya untuk kunci penyimpanan, node-nya untuk mencocokkan akhir.
const STORY = JSON.parse(readFileSync(process.env.STORY || new URL("../../../content/narik-malam/story.json", import.meta.url), "utf8"));
const ID = STORY.id;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
};
// Jalur terpanjang dari validator, dipakai tes reload dan ukuran sentuh (tidak bergantung nama akhir).
const LONGEST = Object.values(paths).flat().sort((a, b) => b.length - a.length)[0];
const FIRST = Object.keys(paths)[0]; // akhir pertama: tempat screenshot offer/perjalanan
const results = [];
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(dev, { timer = false } = {}) {
  const ctx = await browser.newContext(DEVICES[dev]);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${dev}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${dev}: ${e.message}`));
  await page.addInitScript(([t, id]) => {
    if (!localStorage.getItem(id + ".settings")) localStorage.setItem(id + ".settings", JSON.stringify({ timer: t, sound: false }));
  }, [timer, ID]);
  await page.goto(BASE);
  await page.locator("[data-story-player] #goBtn").waitFor({ state: "visible" });
  return { ctx, page };
}
const visible = (page, sel) => page.locator("[data-story-player]").locator(sel).isVisible();

// Mainkan sampai ending, memilih sesuai urutan indeks; berhenti lebih awal jika stopAfter tercapai.
async function ui(page) {
  return page.evaluate(() => {
    const root = document.querySelector("[data-story-player]").shadowRoot;
    const v = (id) => !root.getElementById(id).hidden;
    return { end: v("end"), offer: v("offer"), choices: v("choices"), hint: v("hint") };
  });
}
async function play(page, choices, shots = {}, stopAfter = Infinity) {
  let k = 0;
  for (let step = 0; step < 900; step++) {
    const u = await ui(page);
    if (u.end) return k;
    if (k >= stopAfter && (u.offer || u.choices)) return k;
    if (u.offer) {
      if (shots.offer && !shots.offerDone) { await page.screenshot({ path: OUT + shots.offer }); shots.offerDone = true; }
      await sleep(470);
      await page.tap(choices[k] === 0 ? "#oAccept" : "#oSkip");
      k++;
      continue;
    }
    if (u.choices) {
      if (shots.choice && !shots.choiceDone && k >= 4) { await page.screenshot({ path: OUT + shots.choice }); shots.choiceDone = true; }
      await sleep(470);
      await page.tap(`#choices button[data-i="${choices[k]}"]`);
      k++;
      continue;
    }
    if (u.hint) await page.tap("#hint", { timeout: 600 }).catch(() => {});
    else await sleep(60);
  }
  throw new Error("tidak sampai ending; UI terakhir " + JSON.stringify(await ui(page)));
}

async function snapshot(page) {
  return page.locator("[data-story-player]").evaluate((host) => {
    const root = host.shadowRoot;
    const text = (id) => root.getElementById(id).textContent;
    return {
      cash: text("cash"), rating: text("rating"), clock: text("clock"),
      feed: text("feed"), group: text("groupList"),
      decision: root.getElementById("offer").hidden ? text("choices") : text("oFrom") + " → " + text("oTo")
    };
  });
}

for (const dev of ["phone", "tablet"]) {
  for (const [ending, examples] of Object.entries(paths)) {
    for (const [n, choices] of examples.entries()) {
      if (dev === "tablet" && n > 0) continue;
      const { ctx, page } = await open(dev);
      const t0 = Date.now();
      try {
        await page.tap("#goBtn");
        const shots = n === 0 && ending === FIRST ? { offer: `${dev}-offer.png`, choice: `${dev}-trip.png` } : {};
        await play(page, choices, shots);
        const title = await page.textContent("[data-story-player] #endTitle");
        const text = await page.textContent("[data-story-player] #endText");
        const expected = Object.values(STORY.nodes).find((node) => node.end?.id === ending).end;
        const found = await page.evaluate((id) => JSON.parse(localStorage.getItem(id + ".endings") || "[]"), ID);
        const pass = title === expected.title && text === expected.text && found.includes(ending);
        results.push({ dev, ending, variant: n + 1, pass, title, choices: choices.join(""), ms: Date.now() - t0 });
        await page.screenshot({ path: `${OUT}${dev}-end-${ending}-${n + 1}.png` });
        if (ending === FIRST && n === 0) {
          await sleep(470);
          await page.tap("#reviewBtn");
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

// Layar awal, grup, batas waktu order
{
  const { ctx, page } = await open("phone", { timer: true });
  await page.screenshot({ path: OUT + "phone-start.png" });
  await page.tap("#goBtn");
  for (let i = 0; i < 40 && !(await visible(page, "#choices")); i++) { if (await visible(page, "#hint")) await page.tap("#hint", { timeout: 600 }).catch(() => {}); await sleep(25); }
  await sleep(470);
  await page.tap("#choices button[data-i='0']");
  for (let i = 0; i < 30 && !(await visible(page, "#offer")); i++) { if (await visible(page, "#hint")) await page.tap("#hint", { timeout: 600 }).catch(() => {}); await sleep(60); }
  await sleep((STORY.ui?.offerSeconds || 15) * 1000 + 1500);
  const txt = await page.textContent("[data-story-player] #feed");
  results.push({ dev: "phone", test: "batas waktu order: order dialihkan setelah batas waktu", pass: txt.includes("Order dialihkan ke driver lain") && !(await visible(page, "#offer")) });
  for (let i = 0; i < 20; i++) { if (await visible(page, "#hint")) await page.tap("#hint", { timeout: 600 }).catch(() => {}); await sleep(25); }
  await page.tap("#groupBtn");
  await sleep(300);
  await page.screenshot({ path: OUT + "phone-group.png" });
  results.push({ dev: "phone", test: "grup driver terbuka dan berisi pesan", pass: (await page.locator("#groupList li").count()) >= 1 });
  await ctx.close();
}

// Lanjut setelah reload
{
  const { ctx, page } = await open("phone");
  await page.tap("#goBtn");
  const consumed = await play(page, LONGEST, {}, Math.min(6, LONGEST.length - 1));
  const before = await snapshot(page);
  await page.reload();
  await page.waitForSelector("#resumeBtn", { state: "visible" });
  await page.tap("#resumeBtn");
  await sleep(300);
  const after = await snapshot(page);
  results.push({ dev: "phone", test: "progres lanjut setelah reload", pass: JSON.stringify(before) === JSON.stringify(after), before, after });
  const remaining = await play(page, LONGEST.slice(consumed));
  results.push({ dev: "phone", test: "lanjut setelah reload sampai akhir", pass: remaining === LONGEST.length - consumed && (await ui(page)).end });
  await ctx.close();
}

// Ukuran sentuh: semua tombol >= 44px
{
  const { ctx, page } = await open("phone");
  await page.tap("#goBtn");
  await play(page, LONGEST, {}, Math.min(3, LONGEST.length - 1));
  const small = await page.locator("[data-story-player]").evaluate((host) => [...host.shadowRoot.querySelectorAll("button")].filter((b) => b.offsetParent && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).map((b) => b.id || b.textContent.slice(0, 20)));
  results.push({ dev: "phone", test: "target sentuh >= 44px", pass: small.length === 0, small });
  await ctx.close();
}

await browser.close();
const passed = results.every((r) => r.pass) && errors.length === 0;
writeFileSync(OUT + "report.json", JSON.stringify({ passed, results, errors }, null, 1));
for (const r of results) console.log(r.pass ? "LULUS" : "GAGAL", r.dev, r.ending ? `${r.ending} #${r.variant} (${r.choices || r.error})` : r.test, r.ms ? `${(r.ms / 1000).toFixed(1)}s` : "");
console.log(errors.length ? "Error console:\n  " + errors.join("\n  ") : "Tanpa error console.");
console.log(passed ? "SEMUA LULUS" : "ADA YANG GAGAL");
process.exit(passed ? 0 : 1);
