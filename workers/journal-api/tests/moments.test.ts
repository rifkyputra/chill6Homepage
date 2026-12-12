import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { jakartaDate } from "../src/moments/day";
import * as momentService from "../src/moments/service";
import { readPhoto } from "../src/moments/media";
import { cleanupMoments } from "../src/moments/cleanup";
import { deliverMomentPush } from "../src/moments/deliver";
import { AppError } from "../src/http/errors";
import type { AppEnv, Env, RequestContext } from "../src/env";
import type { MomentView } from "../src/moments/types";
import { MAX_IMAGE_BYTES } from "../src/media/images";
import { runtime, origin, type Runtime, type TestUser } from "./helpers/runtime";
import { Hono } from "hono";
import { momentRoutes } from "../src/moments/routes";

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

const png = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=",
  "base64",
));
async function reservePhoto(owner: TestUser) {
  const response = await rt.request("/v1/moments/media", owner.cookie, "POST", {});
  expect(response.status).toBe(201);
  return response.json<{ id: string; expiresAt: number }>();
}
function uploadPhoto(owner: TestUser, id: string, bytes: Uint8Array = png, type = "image/png") {
  return rt.mf.dispatchFetch(`http://localhost/v1/moments/media/${id}/content`, {
    method: "PUT",
    headers: { Origin: origin, Cookie: owner.cookie, "Content-Type": type },
    body: bytes,
  });
}

const life = 259200000;
describe("moments", () => {

  async function queued(owner: TestUser) {
    const { results } = await rt.db.prepare(
      "SELECT body FROM moment_push_sink WHERE json_extract(body,'$.ownerId')=? ORDER BY rowid",
    ).bind(owner.id).all<{ body: string }>();
    return results.map(({ body }) => JSON.parse(body));
  }
  async function message(owner: TestUser, moment: MomentView, kind: "created" | "replaced") {
    const row = await rt.db.prepare("SELECT updated_at FROM moments WHERE id=?")
      .bind(moment.id).first<{ updated_at: number }>();
    return { v: 1, momentId: moment.id, ownerId: owner.id, kind, updatedAt: row!.updated_at };
  }

  test("queues only changed saves, with metadata only and a fresh id after deletion", async () => {
    const owner = await user();
    const created = await save(owner, { text: "first" });
    expect(created.status).toBe(201);
    const first = await created.json<MomentView>();
    const firstMessage = await message(owner, first, "created");
    expect(await queued(owner)).toEqual([firstMessage]);
    expect((await queued(owner))[0]).not.toHaveProperty("text");

    const replaced = await save(owner, { text: "second" });
    expect(replaced.status).toBe(200);
    const second = await replaced.json<MomentView>();
    expect(second.id).toBe(first.id);
    const replacementMessage = await message(owner, second, "replaced");
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage]);
    expect((await save(owner, { text: "  second  " })).status).toBe(200);
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage]);
    expect((await rt.request(`/v1/moments/${first.id}`, owner.cookie, "DELETE")).status).toBe(204);
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage]);

    const recreated = await save(owner, { text: "second" });
    expect(recreated.status).toBe(201);
    const next = await recreated.json<MomentView>();
    expect(next.id).not.toBe(first.id);
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage, await message(owner, next, "created")]);
  });

  test("a new photo publishes a replacement even when the sentence is unchanged", async () => {
    const owner = await user();
    const first = await (await save(owner, { text: "same" })).json<MomentView>();
    const firstMessage = await message(owner, first, "created");
    const photo = await reservePhoto(owner);
    expect((await uploadPhoto(owner, photo.id)).status).toBe(200);
    const replacement = await save(owner, { text: "same", mediaId: photo.id });
    expect(replacement.status).toBe(200);
    const next = await replacement.json<MomentView>();
    const replacementMessage = await message(owner, next, "replaced");
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage]);
    expect((await save(owner, { text: "same", mediaId: photo.id })).status).toBe(200);
    expect(await queued(owner)).toEqual([firstMessage, replacementMessage]);
  });

  test("unchanged saves preserve versions; same-millisecond real saves publish distinct stored identities and all ring", async () => {
    const owner = await user(), guest = await user();
    await rt.db.prepare("INSERT INTO lounge_guests(owner_id,guest_id,added_at) VALUES (?,?,?)")
      .bind(owner.id, guest.id, Date.now()).run();
    await rt.db.prepare("INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth,created_at) VALUES (?,?,?, ?,?)")
      .bind("https://push.invalid/synthetic", guest.id, "key", "auth", Date.now()).run();
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {c.set("actor", {userId:owner.id, username:owner.username}); await next();});
    app.route("/", momentRoutes);
    const env = {DB:rt.db, PUSH_SINK:"1"} as Env;
    const fixed = Date.now(), clock = vi.spyOn(Date, "now").mockReturnValue(fixed);
    try {
      for (const [index, text] of ["first version", "first version", "second version"].entries()) {
        const response = await app.fetch(new Request("http://localhost/v1/moments/today", {
          method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({text}),
        }), env);
        expect(response.status).toBe(index === 0 ? 201 : 200);
      }
    } finally {clock.mockRestore();}
    const events = await queued(owner);
    expect(events.map(event => event.updatedAt)).toEqual([fixed, fixed + 1]);
    const row = await rt.db.prepare("SELECT updated_at FROM moments WHERE owner_id=?").bind(owner.id).first("updated_at");
    expect(row).toBe(events[1].updatedAt);
    let attempts = 0;
    for (const event of events)
      await deliverMomentPush(env, event, {async send() {attempts++;}}, fixed + 2);
    expect(attempts).toBe(2);
    await save(owner, {text:"second version"});
    expect(await queued(owner)).toEqual(events);
    expect(await rt.db.prepare("SELECT updated_at FROM moments WHERE owner_id=?").bind(owner.id).first("updated_at")).toBe(row);
  });

  test.each(["delete", "detach", "expire"])("guest photo GET/HEAD revokes on %s and cleanup removes the object", async action => {
    const owner = await user(), guest = await user();
    const photo = await reservePhoto(owner);
    expect((await uploadPhoto(owner, photo.id)).status).toBe(200);
    const moment = await (await save(owner, {mediaId:photo.id})).json<MomentView>();
    await save(guest, {text:"window"});
    await rt.db.prepare("INSERT INTO lounge_guests(owner_id,guest_id,added_at) VALUES (?,?,?)")
      .bind(owner.id, guest.id, Date.now()).run();
    const path = `/v1/moments/media/${photo.id}/content`;
    expect((await rt.request(path, guest.cookie)).status).toBe(200);
    if (action === "delete") await rt.request(`/v1/moments/${moment.id}`, owner.cookie, "DELETE");
    if (action === "detach") await save(owner, {text:"without photo"});
    if (action === "expire") await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?").bind(Date.now()-1, moment.id).run();
    for (const method of ["GET", "HEAD"])
      expect((await rt.request(path, guest.cookie, method)).status).toBe(404);
    const bucket = await rt.mf.getR2Bucket("MEDIA");
    await cleanupMoments({DB:rt.db, MEDIA:bucket} as unknown as Env, Date.now());
    expect(await bucket.head(`moments/${owner.id}/${photo.id}`)).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(photo.id).first()).toBeNull();
  });

  test("detaching/deleting one reference preserves another living photo reference", async () => {
    const owner = await user(), guest = await user();
    const photo = await reservePhoto(owner);
    await uploadPhoto(owner, photo.id);
    const moment = await (await save(owner, {mediaId:photo.id})).json<MomentView>();
    const olderId = crypto.randomUUID(), now = Date.now();
    await rt.db.prepare("INSERT INTO moments(id,owner_id,media_id,created_at,updated_at,expires_at) VALUES (?,?,?,?,?,?)")
      .bind(olderId, owner.id, photo.id, now-86400000, now, now+86400000).run();
    await save(guest, {text:"window"});
    await rt.db.prepare("INSERT INTO lounge_guests(owner_id,guest_id,added_at) VALUES (?,?,?)").bind(owner.id, guest.id, now).run();
    await save(owner, {text:"detached"});
    await rt.request(`/v1/moments/${moment.id}`, owner.cookie, "DELETE");
    const bucket = await rt.mf.getR2Bucket("MEDIA");
    await cleanupMoments({DB:rt.db, MEDIA:bucket} as unknown as Env, now);
    expect((await rt.request(`/v1/moments/media/${photo.id}/content`, guest.cookie)).status).toBe(200);
    expect(await bucket.head(`moments/${owner.id}/${photo.id}`)).not.toBeNull();
  });

  test("concurrent identical saves publish only the creation", async () => {
    const owner = await user();
    const responses = await Promise.all([save(owner, { text: "same" }), save(owner, { text: "same" })]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);
    const moments = await Promise.all(responses.map((response) => response.json<MomentView>()));
    expect(moments[0].id).toBe(moments[1].id);
    const events = await queued(owner);
    expect(events).toEqual([{
      v: 1, momentId: moments[0].id, ownerId: owner.id, kind: "created",
      updatedAt: moments[responses.findIndex(({ status }) => status === 201)].createdAt,
    }]);
  });

  test("a queue failure occurs after commit, keeps the save readable, and is not replayed", async () => {
    const owner = await user();
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("actor", { userId: owner.id, username: owner.username });
      c.set("requestId", crypto.randomUUID());
      await next();
    });
    app.route("/", momentRoutes);
    let sends = 0;
    let committed = false;
    const env = {
      ...await rt.mf.getBindings(),
      DB: rt.db,
      PUSH_SINK: undefined,
      MOMENT_PUSH: {
        async send(message: { momentId: string; ownerId: string }) {
          sends++;
          const row = await rt.db.prepare("SELECT id FROM moments WHERE id=? AND owner_id=?")
            .bind(message.momentId, message.ownerId).first();
          committed = row !== null;
          throw new Error("queue unavailable");
        },
      },
    } as unknown as Env;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await app.fetch(new Request("http://localhost/v1/moments/today", {
        method: "PUT",
        headers: { Origin: origin, Cookie: owner.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ text: "saved despite failure" }),
      }), env);
      expect(response.status).toBe(201);
      const moment = await response.json<MomentView>();
      expect(await list(owner)).toEqual({ items: [moment] });
      expect(committed).toBe(true);
      expect(sends).toBe(1);
      expect(log.mock.calls).toHaveLength(1);
      expect(log.mock.calls[0]).toHaveLength(1);
      expect(JSON.parse(log.mock.calls[0][0])).toEqual({
        code: "MOMENT_PUSH_FAILED", requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
      expect((await save(owner, { text: "saved despite failure" })).status).toBe(200);
      expect(await queued(owner)).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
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

  test("a ready photo alone saves and streams privately from its moment object key", async () => {
    const owner = await user(), other = await user();
    const reserved = await reservePhoto(owner);
    expect((await save(owner, { mediaId: reserved.id })).status).toBe(409);
    expect((await uploadPhoto(other, reserved.id)).status).toBe(404);
    const uploaded = await uploadPhoto(owner, reserved.id);
    expect(uploaded.status).toBe(200);
    expect(await uploaded.json()).toEqual({
      id: reserved.id, state: "ready", mime: "image/png", byteSize: png.byteLength,
    });
    expect((await uploadPhoto(owner, reserved.id)).status).toBe(409);
    const response = await save(owner, { mediaId: reserved.id });
    expect(response.status).toBe(201);
    const moment = await response.json<MomentView>();
    expect(moment.text).toBeNull();
    expect(moment.mediaId).toBe(reserved.id);
    expect(moment.expiresAt - moment.createdAt).toBe(life);
    expect(await list(owner)).toEqual({ items: [moment] });
    expect((await save(other, { mediaId: reserved.id })).status).toBe(409);
    for (const method of ["GET", "HEAD"]) {
      const path = `/v1/moments/media/${reserved.id}/content`;
      expect((await rt.request(path, other.cookie, method)).status).toBe(404);
      expect((await rt.request(path, undefined, method)).status).toBe(401);
      const content = await rt.request(path, owner.cookie, method);
      expect(content.status).toBe(200);
      expect(content.headers.get("Content-Type")).toBe("image/png");
      expect(content.headers.get("Content-Length")).toBe(String(png.byteLength));
      expect(content.headers.get("Cache-Control")).toContain("no-store");
      expect(new Uint8Array(await content.arrayBuffer())).toEqual(method === "HEAD" ? new Uint8Array() : png);
    }
    const bucket = await rt.mf.getR2Bucket("MEDIA");
    const object = await bucket.get(`moments/${owner.id}/${reserved.id}`);
    expect(object).not.toBeNull();
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(png);
    expect(await rt.db.prepare("SELECT id FROM media_assets WHERE id=?").bind(reserved.id).first()).toBeNull();
    expect((await rt.request(`/v1/media/${reserved.id}/content`, owner.cookie)).status).toBe(404);
  });

  test("island lists and photos require a current guest with any living own moment", async () => {
    const owner = await user(), guest = await user(), stranger = await user();
    const islandPath = `/v1/lounge/islands/${owner.username}/moments`;
    const { id } = await reservePhoto(owner);
    expect((await uploadPhoto(owner, id)).status).toBe(200);
    const moment = await (await save(owner, { mediaId: id })).json<MomentView>();
    const photoPath = `/v1/moments/media/${id}/content`;
    expect((await rt.request("/v1/lounge/guests", owner.cookie, "POST", { username: guest.username })).status).toBe(201);

    async function denied(viewer: TestUser, status: number, code: string) {
      for (const [path, method] of [[islandPath, "GET"], [photoPath, "GET"], [photoPath, "HEAD"]]) {
        const response = await rt.request(path, viewer.cookie, method);
        expect(response.status).toBe(status);
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        if (method !== "HEAD")
          expect((await response.json<{ error: { code: string } }>()).error.code).toBe(code);
        else expect((await response.arrayBuffer()).byteLength).toBe(0);
      }
    }
    async function allowed(viewer: TestUser) {
      const response = await rt.request(islandPath, viewer.cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ items: [moment] });
      for (const method of ["GET", "HEAD"]) {
        const photo = await rt.request(photoPath, viewer.cookie, method);
        expect(photo.status).toBe(200);
        expect(photo.headers.get("Content-Type")).toBe("image/png");
        expect(photo.headers.get("Cache-Control")).toContain("no-store");
        const bytes = new Uint8Array(await photo.arrayBuffer());
        expect(method === "HEAD" ? bytes.length === 0 : bytes.length === png.length && bytes.every((value, i) => value === png[i])).toBe(true);
      }
    }

    // The owner is exempt from both the guest-row and caller-window requirements.
    await allowed(owner);
    await denied(guest, 403, "MOMENT_WINDOW");
    await denied(stranger, 404, "NOT_FOUND");
    expect((await save(stranger, { text: "stranger window" })).status).toBe(201);
    await denied(stranger, 404, "NOT_FOUND");

    const own = await (await save(guest, { text: "guest window" })).json<MomentView>();
    await allowed(guest);
    // A living moment from yesterday opens the window even with an expired row today.
    await rt.db.prepare("UPDATE moments SET created_at=? WHERE id=?")
      .bind(own.createdAt - 86400000, own.id).run();
    const expiredToday = await (await save(guest, { text: "expired today" })).json<MomentView>();
    await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?")
      .bind(Date.now() - 1, expiredToday.id).run();
    await allowed(guest);
    await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?")
      .bind(Date.now() - 1, own.id).run();
    await denied(guest, 403, "MOMENT_WINDOW");
    await allowed(owner);
    expect((await save(guest, { text: "new window" })).status).toBe(201);
    await allowed(guest);
    expect((await rt.request(`/v1/lounge/guests/${guest.username}`, owner.cookie, "DELETE")).status).toBe(204);
    await denied(guest, 404, "NOT_FOUND");
  });
  test.each(
    ["remove guest", "expire caller moment"].flatMap((revocation) =>
      ["list", "empty list", "GET", "HEAD"].map((surface) => ({ revocation, surface })),
    ),
  )("$surface rejects access lost after the window check: $revocation", async ({ revocation, surface }) => {
    const owner = await user(), guest = await user();
    const { id } = await reservePhoto(owner);
    expect((await uploadPhoto(owner, id)).status).toBe(200);
    if (surface !== "empty list")
      expect((await save(owner, { mediaId: id })).status).toBe(201);
    const own = await (await save(guest, { text: "window fixture" })).json<MomentView>();
    expect((await rt.request("/v1/lounge/guests", owner.cookie, "POST", { username: guest.username })).status).toBe(201);
    let interleaved = false;
    // Keep real D1 statements; pause only after the preliminary window result exists.
    const db = new Proxy(rt.db, {
      get(target, key) {
        if (key !== "prepare") {
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        }
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.startsWith("SELECT 1 FROM moments ")) return statement;
          function wrap(statement: D1PreparedStatement): D1PreparedStatement {
            return new Proxy(statement, {
              get(target, key) {
                if (key === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
                if (key === "first") return async () => {
                  const result = await target.first();
                  if (!interleaved) {
                    interleaved = true;
                    if (revocation === "remove guest")
                      await rt.db.prepare("DELETE FROM lounge_guests WHERE owner_id=? AND guest_id=?")
                        .bind(owner.id, guest.id).run();
                    else
                      await rt.db.prepare("UPDATE moments SET expires_at=? WHERE id=?")
                        .bind(own.createdAt - 1, own.id).run();
                  }
                  return result;
                };
                const value = Reflect.get(target, key);
                return typeof value === "function" ? value.bind(target) : value;
              },
            });
          }
          return wrap(statement);
        };
      },
    });
    const ctx: RequestContext = {
      db, actor: { userId: guest.id, username: guest.username }, now: Date.now(),
    };
    let outcome = { status: 200, code: "" };
    try {
      if (surface === "list" || surface === "empty list")
        await momentService.listIsland(ctx, owner.username);
      else
        await readPhoto(ctx, id, new Request(`http://localhost/v1/moments/media/${id}/content`, { method: surface }),
          await rt.mf.getR2Bucket("MEDIA") as unknown as R2Bucket);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      outcome = { status: error.status, code: error.code };
    }
    expect(interleaved).toBe(true);
    // Assert only the denial outcome, so failures cannot print content or photo bytes.
    expect(outcome).toEqual(revocation === "remove guest"
      ? { status: 404, code: "NOT_FOUND" }
      : { status: 403, code: "MOMENT_WINDOW" });
  });


  test("owners may list an empty island and island reads hide unknown owners", async () => {
    const owner = await user();
    const path = `/v1/lounge/islands/${owner.username}/moments`;
    const empty = await rt.request(path, owner.cookie);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ items: [] });
    expect((await rt.request(path)).status).toBe(401);
    expect((await rt.request("/v1/lounge/islands/unknown_owner/moments", owner.cookie)).status).toBe(404);
  });

  test("momentGuests returns the newest five with username tie-breaking without removing the sixth", async () => {
    const owner = await user();
    const guests = await Promise.all(["oldest", "bravo", "charlie", "delta", "zulu", "alpha"].map((name) => rt.user(name)));
    const now = Date.now();
    for (const [index, guest] of guests.entries())
      await rt.db.prepare("INSERT INTO lounge_guests (owner_id,guest_id,added_at) VALUES (?,?,?)")
        .bind(owner.id, guest.id, now + Math.min(index, 4)).run();
    const expected = [guests[5], guests[4], guests[3], guests[2], guests[1]]
      .map(({ id, username }) => ({ id, username }));
    expect(await momentService.momentGuests(rt.db, owner.id)).toEqual(expected);
    expect(await rt.db.prepare("SELECT count(*) AS count FROM lounge_guests WHERE owner_id=?")
      .bind(owner.id).first()).toEqual({ count: 6 });
    expect((await rt.mf.dispatchFetch("http://localhost/v1/lounge/island", {
      method:"PUT", headers:{Origin:origin,Cookie:owner.cookie,"Content-Type":"application/gzip"},
      body:gzipSync(JSON.stringify({format:"chill6.lounge",version:2})),
    })).status).toBe(200);
    // Older memberships still visit the island, but cannot read moments/photos.
    const photo = await reservePhoto(owner);
    expect((await uploadPhoto(owner, photo.id)).status).toBe(200);
    await save(owner, { mediaId: photo.id });
    for (const [index, guest] of guests.entries()) {
      await save(guest, { text: "window" });
      const expectedStatus = index === 0 ? 404 : 200;
      expect((await rt.request(`/v1/lounge/islands/${owner.username}/moments`, guest.cookie)).status).toBe(expectedStatus);
      for (const method of ["GET", "HEAD"])
        expect((await rt.request(`/v1/moments/media/${photo.id}/content`, guest.cookie, method)).status).toBe(expectedStatus);
      expect((await rt.request(`/v1/lounge/islands/${owner.username}`, guest.cookie)).status).toBe(200);
    }
    expect(await momentService.momentGuests(rt.db, guests[0].id)).toEqual([]);
  });

  test("rejects non-images and 11 MiB uploads without making them attachable", async () => {
    const owner = await user();
    for (const [bytes, type, status] of [
      [new TextEncoder().encode("not an image"), "image/png", 400],
      [new Uint8Array(MAX_IMAGE_BYTES + 1024 * 1024), "image/png", 413],
      [png, "image/jpeg", 400],
    ] as const) {
      const { id } = await reservePhoto(owner);
      expect((await uploadPhoto(owner, id, bytes, type)).status).toBe(status);
      const response = await save(owner, { mediaId: id });
      expect(response.status).toBe(409);
      expect((await response.json<{ error: { code: string } }>()).error.code).toBe("MEDIA_NOT_READY");
      expect((await rt.request(`/v1/moments/media/${id}/content`, owner.cookie)).status).toBe(404);
      expect(await (await rt.mf.getR2Bucket("MEDIA")).get(`moments/${owner.id}/${id}`)).toBeNull();
    }
    expect(await list(owner)).toEqual({ items: [] });
  });

  test("replaces a photo without sliding the original moment lifetime", async () => {
    const owner = await user();
    const firstPhoto = await reservePhoto(owner);
    expect((await uploadPhoto(owner, firstPhoto.id)).status).toBe(200);
    const first = await (await save(owner, { text: "first", mediaId: firstPhoto.id })).json<MomentView>();
    const secondPhoto = await reservePhoto(owner);
    expect((await uploadPhoto(owner, secondPhoto.id)).status).toBe(200);
    const replacement = await save(owner, { mediaId: secondPhoto.id });
    expect(replacement.status).toBe(200);
    const next = { ...first, text: null, mediaId: secondPhoto.id };
    expect(await replacement.json()).toEqual(next);
    expect(await list(owner)).toEqual({ items: [next] });
    expect((await save(owner, { text: "🌴".repeat(141), mediaId: secondPhoto.id })).status).toBe(400);
    expect(await list(owner)).toEqual({ items: [next] });
    const textOnly = await save(owner, { text: "text again" });
    expect(textOnly.status).toBe(200);
    expect(await textOnly.json()).toEqual({ ...first, text: "text again", mediaId: null });
  });

  test("expired moment photos cannot be read, uploaded, or attached", async () => {
    const owner = await user();
    const { id } = await reservePhoto(owner);
    expect((await uploadPhoto(owner, id)).status).toBe(200);
    await rt.db.prepare("UPDATE moment_media SET expires_at=? WHERE id=?").bind(Date.now() - 1, id).run();
    expect((await save(owner, { mediaId: id })).status).toBe(409);
    for (const method of ["GET", "HEAD"])
      expect((await rt.request(`/v1/moments/media/${id}/content`, owner.cookie, method)).status).toBe(404);
    expect((await uploadPhoto(owner, id)).status).toBe(409);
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
    const island = await rt.request(`/v1/lounge/islands/${owner.username}/moments`, owner.cookie);
    expect(island.status).toBe(200);
    expect(await island.json()).toEqual({ items: [older, today] });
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
      ["/v1/moments/media", "POST", {}],
      ["/v1/moments/media/00000000-0000-4000-8000-000000000000/content", "PUT", undefined],
      [`/v1/moments/${moment.id}`, "DELETE", undefined],
    ] as const)
      expect((await rt.request(path, undefined, method, body)).status).toBe(401);
    for (const body of [{ text: 12 }, { text: "ok", extra: true }, { text: "ok", mediaId: "invalid" }])
      expect((await save(owner, body)).status).toBe(400);
    expect((await rt.request("/v1/moments/today", owner.cookie, "PUT", { text: "cross-site" }, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await rt.request(`/v1/moments/${moment.id}`, owner.cookie, "DELETE", undefined, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await rt.request("/v1/moments/media", owner.cookie, "POST", {}, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await rt.request("/v1/moments/media", owner.cookie, "POST", { extra: true })).status).toBe(400);
    await rt.request(`/v1/moments/${moment.id}`, other.cookie, "DELETE");
    expect(await list(owner)).toEqual({ items: [moment] });
    expect(await list(other)).toEqual({ items: [] });
  });
});
