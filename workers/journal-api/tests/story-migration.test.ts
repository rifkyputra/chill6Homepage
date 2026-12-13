import { afterAll, beforeAll, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { createStory, deleteMoment, listOwn } from "../src/moments/service";
import type { RequestContext } from "../src/env";
import type { MomentView } from "../src/moments/types";
import { runtime, type Runtime } from "./helpers/runtime";

let rt: Runtime;
beforeAll(async () => {
  rt = await runtime({ migrationsThrough: "0010_moment_media_cleanup.sql" });
}, 30000);
afterAll(async () => { await rt?.close(); });

test("Story migration preserves legacy expiry, versions, delivery history and daily quota", async () => {
  const owner = await rt.user("legacy"), guest = await rt.user("legacy_guest");
  const now = Date.UTC(2026, 11, 12, 10);
  const ctx: RequestContext = { db: rt.db, actor: { userId: owner.id, username: owner.username }, now };
  const legacy: MomentView[] = [-86400000, -3600000, -1800000].map((offset, index) => ({
    id: crypto.randomUUID(), text: `legacy ${index}`, mediaId: null,
    createdAt: now + offset, expiresAt: now + offset + 259200000,
    sticker: null, background: null,
  }));
  for (const row of legacy)
    await rt.db.prepare("INSERT INTO moments(id,owner_id,text,created_at,updated_at,expires_at) VALUES (?,?,?,?,?,?)")
      .bind(row.id, owner.id, row.text, row.createdAt, row.createdAt + 5, row.expiresAt).run();
  await rt.db.prepare("INSERT INTO moment_push_deliveries(moment_id,updated_at,guest_id) VALUES (?,?,?)")
    .bind(legacy[1].id, legacy[1].createdAt + 5, guest.id).run();
  await rt.db.prepare("INSERT INTO moment_push_subscription_deliveries(moment_id,updated_at,guest_id,endpoint) VALUES (?,?,?,?)")
    .bind(legacy[1].id, legacy[1].createdAt + 5, guest.id, "https://push.invalid/legacy").run();

  await rt.db.exec(await readFile("migrations/0011_stories.sql", "utf8"));
  expect(await listOwn(ctx)).toEqual(legacy);
  expect((await rt.db.prepare("SELECT id,updated_at FROM moments WHERE owner_id=? ORDER BY created_at,id")
    .bind(owner.id).all()).results).toEqual(legacy.map(row => ({ id: row.id, updated_at: row.createdAt + 5 })));
  expect(await rt.db.prepare("SELECT updated_at FROM moment_push_deliveries WHERE moment_id=?")
    .bind(legacy[1].id).first("updated_at")).toBe(legacy[1].createdAt + 5);
  expect(await rt.db.prepare("SELECT updated_at FROM moment_push_subscription_deliveries WHERE moment_id=?")
    .bind(legacy[1].id).first("updated_at")).toBe(legacy[1].createdAt + 5);
  expect((await rt.db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);

  const created: MomentView[] = [];
  for (let i = 0; i < 4; i++) {
    const result = await createStory(ctx, { text: `new ${i}`, mediaId: null, sticker: "cloud", background: "mint" });
    created.push(result.moment);
  }
  await expect(createStory(ctx, { text: "full", mediaId: null })).rejects.toMatchObject({ status: 409, code: "STORY_LIMIT" });
  await deleteMoment(ctx, legacy[0].id);
  await expect(createStory(ctx, { text: "still full", mediaId: null })).rejects.toMatchObject({ status: 409, code: "STORY_LIMIT" });
  await deleteMoment(ctx, legacy[1].id);
  const freed = await createStory(ctx, { text: "reclaimed", mediaId: null });
  expect(freed.moment.id).not.toBe(legacy[1].id);
  expect(await listOwn(ctx)).toEqual([
    legacy[2], ...[...created, freed.moment].sort((a, b) => a.id.localeCompare(b.id)),
  ]);
  expect(await rt.db.prepare("SELECT id FROM moments WHERE id=?").bind(legacy[1].id).first()).toBeNull();
  expect((await rt.db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
});
