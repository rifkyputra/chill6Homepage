import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { jakartaDate } from "../src/moments/day";
import type { MomentView } from "../src/moments/types";
import { runtime, type Runtime, type TestUser } from "./helpers/runtime";

let rt: Runtime;
beforeAll(async () => {
  rt = await runtime();
}, 30000);
afterAll(async () => {
  await rt?.close();
});
const user = () => rt.user(crypto.randomUUID());
const save = (owner: TestUser, body: unknown) =>
  rt.request("/v1/moments/today", owner.cookie, "PUT", body);
async function list(owner: TestUser) {
  const response = await rt.request("/v1/moments", owner.cookie);
  expect(response.status).toBe(200);
  return response.json<{ items: MomentView[] }>();
}

const life = 259200000;
describe("moments", () => {
  test("Jakarta date changes at 17:00 UTC", () => {
    expect(jakartaDate(Date.UTC(2026, 11, 12, 16, 59))).toBe("2026-12-12");
    expect(jakartaDate(Date.UTC(2026, 11, 12, 17, 30))).toBe("2026-12-13");
  });

  test("requires trimmed text of 1–140 Unicode code points", async () => {
    const owner = await user();
    for (const body of [{}, { text: null }, { text: " ".repeat(140) }, { text: "a".repeat(141) }])
      expect((await save(owner, body)).status).toBe(400);
    const created = await save(owner, { text: `  ${"a".repeat(140)}  ` });
    expect(created.status).toBe(201);
    expect((await created.json<MomentView>()).text).toBe("a".repeat(140));
    const replaced = await save(owner, { text: `\n${"🌴".repeat(140)}\t` });
    expect(replaced.status).toBe(200);
    expect((await replaced.json<MomentView>()).text).toBe("🌴".repeat(140));
    expect((await save(owner, { text: "🌴".repeat(141) })).status).toBe(400);
  });

  test("leading-NUL text round-trips on create and same-day replacement", async () => {
    const owner = await user();
    const text = "\u0000hello 🌴";
    const response = await save(owner, { text: `  ${text}  ` });
    expect(response.status).toBe(201);
    const first = await response.json<MomentView>();
    expect(first.text).toBe(text);
    expect(await list(owner)).toEqual({ items: [first] });

    const updated = "\u0000" + "🌴".repeat(139);
    const replacement = await save(owner, { text: updated });
    expect(replacement.status).toBe(200);
    const next = { ...first, text: updated };
    expect(await replacement.json()).toEqual(next);
    expect(await list(owner)).toEqual({ items: [next] });
    expect((await save(owner, { text: "\u0000" + "a".repeat(140) })).status).toBe(400);
    expect(await list(owner)).toEqual({ items: [next] });
  });

  test("create and same-day replacement preserve the original 72-hour lifetime", async () => {
    const owner = await user();
    const response = await save(owner, { text: "first", mediaId: null });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const first = await response.json<MomentView>();
    expect(first.expiresAt - first.createdAt).toBe(life);
    expect(first.mediaId).toBeNull();
    const update = await save(owner, { text: "updated" });
    expect(update.status).toBe(200);
    expect(await update.json()).toEqual({ ...first, text: "updated" });
    expect(await list(owner)).toEqual({ items: [{ ...first, text: "updated" }] });
  });

  test("non-null media is not ready and cannot overwrite saved content", async () => {
    const owner = await user();
    for (const body of [{ mediaId: crypto.randomUUID() }, { text: "photo", mediaId: crypto.randomUUID() }]) {
      const response = await save(owner, body);
      expect(response.status).toBe(409);
      expect((await response.json<{ error: { code: string } }>()).error.code).toBe("MEDIA_NOT_READY");
    }
    expect(await list(owner)).toEqual({ items: [] });
    const created = await save(owner, { text: "keep" });
    const moment = await created.json<MomentView>();
    expect((await save(owner, { text: "replace", mediaId: crypto.randomUUID() })).status).toBe(409);
    expect(await list(owner)).toEqual({ items: [moment] });
  });

  test("delete then save on the same day creates a fresh moment", async () => {
    const owner = await user();
    const first = await (await save(owner, { text: "first" })).json<MomentView>();
    expect((await rt.request(`/v1/moments/${first.id}`, owner.cookie, "DELETE")).status).toBe(204);
    expect(await list(owner)).toEqual({ items: [] });
    const response = await save(owner, { text: "again" });
    expect(response.status).toBe(201);
    const next = await response.json<MomentView>();
    expect(next.id).not.toBe(first.id);
    expect(next.expiresAt - next.createdAt).toBe(life);
    expect(await list(owner)).toEqual({ items: [next] });
  });

  test("lists only unexpired own moments, oldest first, and creates on a new Jakarta date", async () => {
    const owner = await user();
    const previous = await (await save(owner, { text: "yesterday" })).json<MomentView>();
    // Moving creation back a whole day crosses a Jakarta date without a fixed runtime clock.
    const older = { ...previous, createdAt: previous.createdAt - 86400000, expiresAt: previous.expiresAt - 86400000 };
    await rt.db.prepare("UPDATE moments SET created_at=?, expires_at=? WHERE id=?")
      .bind(older.createdAt, older.expiresAt, older.id).run();
    const response = await save(owner, { text: "today" });
    expect(response.status).toBe(201);
    const today = await response.json<MomentView>();
    const expiredId = crypto.randomUUID();
    await rt.db.prepare("INSERT INTO moments (id,owner_id,text,media_id,created_at,updated_at,expires_at) VALUES (?,?,?,NULL,?,?,?)")
      .bind(expiredId, owner.id, "expired", older.createdAt - 86400000, older.createdAt, older.createdAt).run();
    await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?").bind(Date.now() - 1, expiredId).run();
    const other = await user();
    await save(other, { text: "private" });
    expect(await list(owner)).toEqual({ items: [older, today] });
  });

  test("an expired row from today is not replaced", async () => {
    const owner = await user();
    const first = await (await save(owner, { text: "expired" })).json<MomentView>();
    await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?").bind(Date.now() - 1, first.id).run();
    const response = await save(owner, { text: "fresh" });
    expect(response.status).toBe(201);
    const fresh = await response.json<MomentView>();
    expect(fresh.id).not.toBe(first.id);
    expect(await list(owner)).toEqual({ items: [fresh] });
  });

  test("concurrent same-day saves share one live moment", async () => {
    const owner = await user();
    const responses = await Promise.all([save(owner, { text: "one" }), save(owner, { text: "two" })]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    const moments = await Promise.all(responses.map((response) => response.json<MomentView>()));
    expect(moments[0].id).toBe(moments[1].id);
    expect(moments[0].createdAt).toBe(moments[1].createdAt);
    expect(moments[0].expiresAt).toBe(moments[1].expiresAt);
    const { items } = await list(owner);
    expect(items).toEqual([moments[responses.findIndex((response) => response.status === 200)]]);
  });

  test("requires authentication, exact Origin, strict input, and owner-scoped deletion", async () => {
    const owner = await user(), other = await user();
    const moment = await (await save(owner, { text: "private" })).json<MomentView>();
    for (const [path, method, body] of [
      ["/v1/moments", "GET", undefined],
      ["/v1/moments/today", "PUT", { text: "anonymous" }],
      [`/v1/moments/${moment.id}`, "DELETE", undefined],
    ] as const)
      expect((await rt.request(path, undefined, method, body)).status).toBe(401);
    for (const body of [{ text: 12 }, { text: "ok", extra: true }, { text: "ok", mediaId: "invalid" }])
      expect((await save(owner, body)).status).toBe(400);
    expect((await rt.request("/v1/moments/today", owner.cookie, "PUT", { text: "cross-site" }, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await rt.request(`/v1/moments/${moment.id}`, owner.cookie, "DELETE", undefined, { Origin: "https://evil.example" })).status).toBe(403);
    await rt.request(`/v1/moments/${moment.id}`, other.cookie, "DELETE");
    expect(await list(owner)).toEqual({ items: [moment] });
    expect(await list(other)).toEqual({ items: [] });
  });
});
