import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtime, type Runtime } from "./helpers/runtime";

let r: Runtime;
beforeAll(async () => { r = await runtime(); }, 30000);
afterAll(async () => { await r?.close(); });
const document = { schemaVersion: 1, style: { paper: "plain", font: "sans" }, blocks: [{ type: "paragraph", text: "garden" }] };
async function setup() {
  const owner = await r.user(randomUUID()), member = await r.user(randomUUID()), outsider = await r.user(randomUUID());
  const id = randomUUID();
  expect((await r.request("/v1/journals", owner.cookie, "POST", { id, kind: "shared", title: "Calendar" })).status).toBe(201);
  await r.db.prepare("INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,?)").bind(id, member.id, Date.now()).run();
  return { id, owner, member, outsider };
}
async function seed(book: string, author: string, date: string, state = "published", title = "garden", deleted = false) {
  await r.db.prepare("INSERT INTO entries (id,journal_id,author_id,state,title,entry_date,timezone,document_json,content_text,revision,created_at,updated_at,published_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?,1,1,1,?,?)")
    .bind(randomUUID(), book, author, state, title, date, "Pacific/Honolulu", JSON.stringify(document), "garden", state === "published" ? 1 : null, deleted ? 2 : null).run();
}
const calendar = (id: string, cookie?: string, body: unknown = { from: "2026-12-01", to: "2026-12-31" }) => r.request(`/v1/journals/${id}/entries/calendar`, cookie, "POST", body);

test("calendar counts all entries beyond paging without leaking another author's drafts", async () => {
  const { id, owner, member, outsider } = await setup();
  for (let n = 0; n < 53; n++) await seed(id, member.id, "2026-12-04");
  await seed(id, owner.id, "2026-12-04", "draft");
  await seed(id, member.id, "2026-12-05", "draft");
  await seed(id, owner.id, "2026-12-06", "published", "deleted", true);
  await seed(id, owner.id, "2026-11-30");
  const response = await calendar(id, owner.cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await response.json()).toEqual({ days: [{ date: "2026-12-04", count: 54 }] });
  expect(await (await calendar(id, member.cookie)).json()).toEqual({ days: [{ date: "2026-12-04", count: 53 }, { date: "2026-12-05", count: 1 }] });
  expect((await calendar(id, outsider.cookie)).status).toBe(404);
  expect((await calendar(id)).status).toBe(401);
  await r.db.prepare("DELETE FROM journal_members WHERE journal_id=? AND user_id=?").bind(id, member.id).run();
  expect((await calendar(id, member.cookie)).status).toBe(404);
  await r.db.prepare("UPDATE journals SET deleted_at=2 WHERE id=?").bind(id).run();
  expect((await calendar(id, owner.cookie)).status).toBe(404);
});

test("calendar search matches authorized literal FTS results and inclusive civil dates", async () => {
  const { id, owner, member } = await setup();
  await seed(id, owner.id, "2028-02-29", "published", "Orchid");
  await seed(id, owner.id, "2028-03-01", "published", "Orchid");
  await seed(id, owner.id, "2028-03-02", "published", "Orchid");
  await seed(id, member.id, "2028-02-29", "draft", "Orchid");
  await seed(id, owner.id, "2028-02-29", "published", "Other");
  const response = await calendar(id, owner.cookie, { from: "2028-02-29", to: "2028-03-01", query: "Orchid" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ days: [{ date: "2028-02-29", count: 1 }, { date: "2028-03-01", count: 1 }] });
  expect(await (await calendar(id, owner.cookie, { from: "2028-02-29", to: "2028-03-01", query: "Orchid OR Other" })).json()).toEqual({ days: [] });
  expect(await (await calendar(id, owner.cookie, { from: "2028-04-01", to: "2028-04-30" })).json()).toEqual({ days: [] });
});

test("calendar accepts at most 42 inclusive days and rejects malformed filters", async () => {
  const { id, owner } = await setup();
  for (const body of [
    {}, { from: "2026-12-01" }, { from: "2026-12-31", to: "2026-12-01" },
    { from: "2027-02-29", to: "2027-03-01" }, { from: "0000-01-01", to: "0000-01-02" },
    { from: "2026-12-01", to: "2027-01-12" }, { from: "2026-12-01", to: "2026-12-31", query: "" },
    { from: "2026-12-01", to: "2026-12-31", query: "one two three four five six seven eight nine" },
    { from: "2026-12-01", to: "2026-12-31", limit: 1 },
  ]) expect((await calendar(id, owner.cookie, body)).status).toBe(400);
  expect((await calendar(id, owner.cookie, { from: "2026-12-01", to: "2027-01-11" })).status).toBe(200);
  expect((await calendar(id, owner.cookie, { from: "2028-02-29", to: "2028-02-29" })).status).toBe(200);
});

test("calendar navigation does not exhaust the publication write allowance", async () => {
  const { id, owner } = await setup();
  for (let n = 0; n < 61; n++) expect((await calendar(id, owner.cookie)).status).toBe(200);
  expect((await r.request(`/v1/journals/${id}/entries`, owner.cookie, "POST", {
    id: randomUUID(), title: "After navigation", entryDate: "2026-12-04", timezone: "Asia/Jakarta", document,
  })).status).toBe(201);
});
