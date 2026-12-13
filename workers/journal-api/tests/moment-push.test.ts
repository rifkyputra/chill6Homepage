import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { deliverMomentPush, sendWebPush } from "../src/moments/deliver";
import type { PushRequest } from "../src/moments/deliver";
import type { Env } from "../src/env";
import type { MomentPushMessage } from "../src/moments/types";
import { cleanupMoments } from "../src/moments/cleanup";
import { runtime } from "./helpers/runtime";
import type { Runtime, TestUser } from "./helpers/runtime";

let rt: Runtime;
let env: Env;
let owner: { id: string; cookie: string };
const now = Date.UTC(2026, 11, 12, 18, 30); // 01:30 WIB: rings have no quiet hours.
beforeAll(async () => {
  rt = await runtime({ bindings: { VAPID_PUBLIC_KEY: "synthetic-public-key" } });
  env = { DB: rt.db, MEDIA: await rt.mf.getR2Bucket("MEDIA") } as unknown as Env;
  const signup = await rt.request("/api/auth/sign-up/username", undefined, "POST", {
    username: "dina", password: "synthetic-moment-password-2026",
  });
  expect(signup.status).toBe(200);
  const cookie = signup.headers.get("set-cookie")!.match(/(?:^|,\s*)(better-auth\.session_token=[^;]*)/)![1];
  const profile = await (await rt.request("/v1/me", cookie)).json<{ user: { id: string } }>();
  owner = { id: profile.user.id, cookie };
  await rt.db.prepare("UPDATE user SET name='Do not send this' WHERE id=?").bind(owner.id).run();
}, 30000);
afterAll(async () => { await rt?.close(); });

const subscription = (id: string) => ({ endpoint: `https://push.example.invalid/${id}`, p256dh: "test-key", auth: "test-auth" });
async function subscribe(user: TestUser, id = crypto.randomUUID()) {
  const value = subscription(id);
  const response = await rt.request("/v1/push/subscriptions", user.cookie, "PUT", value);
  expect(response.status).toBe(204);
  return value;
}
async function fixture(guestCount = 1) {
  // Reuse the immutable pinned username; each case gets a fresh guest set and id.
  await rt.db.prepare("DELETE FROM lounge_guests WHERE owner_id=?").bind(owner.id).run();
  const momentId = crypto.randomUUID();
  await rt.db.prepare("INSERT INTO moments(id,owner_id,text,created_at,updated_at,expires_at) VALUES (?,?,'rahasia',?,?,?)")
    .bind(momentId, owner.id, now - 1000, now - 1000, now + 86400000).run();
  const guests: TestUser[] = [];
  for (let i = 0; i < guestCount; i++) {
    const guest = await rt.user(crypto.randomUUID());
    await rt.db.prepare("INSERT INTO lounge_guests(owner_id,guest_id,added_at) VALUES (?,?,?)")
      .bind(owner.id, guest.id, now + i).run();
    guests.push(guest);
  }
  const message: MomentPushMessage = { v: 1, momentId, ownerId: owner.id, kind: "created", updatedAt: now - 1000 };
  return { owner, guests, message };
}
async function deliveries(message: MomentPushMessage) {
  return (await rt.db.prepare("SELECT guest_id FROM moment_push_deliveries WHERE moment_id=? AND updated_at=? ORDER BY guest_id")
    .bind(message.momentId, message.updatedAt).all<{ guest_id: string }>()).results.map((row) => row.guest_id);
}
afterEach(async () => {
  vi.restoreAllMocks();
});

describe("moment rings", () => {
  test("keeps push content private at 01:30 WIB and deduplicates live legacy versions", async () => {
    const f = await fixture();
    const sub = await subscribe(f.guests[0]);
    const send = vi.fn(async (_request: PushRequest) => {});
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send).toHaveBeenCalledTimes(1);
    const request = send.mock.calls[0][0];
    expect(request.endpoint).toBe(sub.endpoint);
    expect(Object.keys(request.payload).sort()).toEqual(["body", "title", "url"]);
    expect(request.payload.url).toBe("https://chill6.space/lounge");
    expect(request.payload.body).toContain("dina");
    expect(JSON.stringify(request.payload)).not.toContain("rahasia");
    expect(JSON.stringify(request.payload)).not.toContain("Do not send this");
    expect(await deliveries(f.message)).toEqual([f.guests[0].id]);
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send).toHaveBeenCalledTimes(1);
    const replacement = { ...f.message, kind: "replaced" as const, updatedAt: now };
    await rt.db.prepare("UPDATE moments SET updated_at=? WHERE id=?").bind(now, f.message.momentId).run();
    await deliverMomentPush(env, replacement, { send }, now);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await deliveries(replacement)).toEqual([f.guests[0].id]);
  });

  test("does not deliver an expired, deleted or foreign-owner moment", async () => {
    const f = await fixture();
    await subscribe(f.guests[0]);
    const send = vi.fn(async (_request: PushRequest) => {});
    await deliverMomentPush(env, { ...f.message, ownerId: f.guests[0].id }, { send }, now);
    await deliverMomentPush(env, f.message, { send }, now + 86400000);
    await rt.db.prepare("DELETE FROM moments WHERE id=?").bind(f.message.momentId).run();
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send).not.toHaveBeenCalled();
  });

  test("only current bounded guests receive rings, not strangers or a removed guest", async () => {
    const f = await fixture(7);
    const subs: Omit<PushRequest, "payload">[] = [];
    for (const guest of f.guests) subs.push(await subscribe(guest));
    const stranger = await rt.user(crypto.randomUUID());
    await subscribe(stranger);
    await rt.db.prepare("DELETE FROM lounge_guests WHERE owner_id=? AND guest_id=?")
      .bind(f.owner.id, f.guests[6].id).run();
    const send = vi.fn(async (_request: PushRequest) => {});
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send.mock.calls.map(([request]) => request.endpoint)).toEqual(subs.slice(1, 6).reverse().map((sub) => sub.endpoint));
  });

  test("upserts endpoints, evicts the oldest sixth subscription, and scopes deletion to its user", async () => {
    const f = await fixture();
    const guest = f.guests[0];
    const subs: Omit<PushRequest, "payload">[] = [];
    const createdAt = Date.now() - 10000;
    for (let i = 0; i < 6; i++) {
      subs.push(await subscribe(guest, `cap-${5 - i}-${crypto.randomUUID()}`));
      await rt.db.prepare("UPDATE push_subscriptions SET created_at=? WHERE endpoint=?")
        .bind(createdAt, subs[i].endpoint).run();
    }
    expect((await rt.request("/v1/push/subscriptions", guest.cookie, "PUT", { ...subs[1], auth: "rotated" })).status).toBe(204);
    expect((await rt.request("/v1/push/subscriptions", f.owner.cookie, "DELETE", { endpoint: subs[2].endpoint })).status).toBe(204);
    const send = vi.fn(async (_request: PushRequest) => {});
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send.mock.calls.map(([request]) => request.endpoint).sort()).toEqual(subs.slice(1).map((sub) => sub.endpoint).sort());
    expect(send.mock.calls.find(([request]) => request.endpoint === subs[1].endpoint)![0].auth).toBe("rotated");
    expect((await rt.request("/v1/push/subscriptions", guest.cookie, "DELETE", { endpoint: subs[2].endpoint })).status).toBe(204);
    expect((await rt.request("/v1/push/subscriptions", guest.cookie, "DELETE", { endpoint: subs[2].endpoint })).status).toBe(204);
    const replacement = { ...f.message, updatedAt: now };
    await rt.db.prepare("UPDATE moments SET updated_at=? WHERE id=?").bind(now, f.message.momentId).run();
    send.mockClear();
    await deliverMomentPush(env, replacement, { send }, now);
    expect(send.mock.calls.map(([request]) => request.endpoint).sort()).toEqual([subs[1], ...subs.slice(3)].map((sub) => sub.endpoint).sort());
  });

  test("retains every attempted device when a transport error has ambiguous acceptance", async () => {
    const f = await fixture(3);
    const subs: Omit<PushRequest, "payload">[] = [];
    for (const guest of f.guests) subs.push(await subscribe(guest));
    let failing = true;
    const send = vi.fn(async (request: PushRequest) => {
      if (request.endpoint === subs[1].endpoint && failing) throw new Error("synthetic transport failure");
    });
    await expect(deliverMomentPush(env, f.message, { send }, now)).rejects.toThrow();
    expect(await deliveries(f.message)).toEqual([f.guests[0].id, f.guests[2].id].sort());
    failing = false;
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send).toHaveBeenCalledTimes(3);
    expect(await deliveries(f.message)).toEqual(f.guests.map((guest) => guest.id).sort());
  });

  test.each([503, 429, 400, 410, "network"] as const)(
    "the real sender retries only definite transient rejection (%s), without replaying accepted devices",
    async rejection => {
      const f = await fixture();
      const receiver = await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"}, true, ["deriveBits"]) as CryptoKeyPair;
      const vapid = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"}, true, ["sign","verify"]) as CryptoKeyPair;
      const publicKey = encode(await crypto.subtle.exportKey("raw", vapid.publicKey) as ArrayBuffer);
      const privateKey = (await crypto.subtle.exportKey("jwk", vapid.privateKey) as JsonWebKey).d!;
      const senderEnv = {...env, VAPID_PUBLIC_KEY:publicKey, VAPID_PRIVATE_KEY:privateKey, VAPID_SUBJECT:"mailto:synthetic@example.invalid"};
      const devices = [await subscribe(f.guests[0]), await subscribe(f.guests[0])];
      const p256dh = encode(await crypto.subtle.exportKey("raw", receiver.publicKey) as ArrayBuffer);
      const auth = encode(crypto.getRandomValues(new Uint8Array(16)));
      for (const [index, device] of devices.entries())
        await rt.db.prepare("UPDATE push_subscriptions SET p256dh=?,auth=?,created_at=? WHERE endpoint=?")
          .bind(p256dh, auth, now+index, device.endpoint).run();
      const attempts: number[] = [];
      let rejected = false;
      vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
        const device = devices.findIndex(item => item.endpoint === String(input));
        attempts.push(device);
        if (device === 1 && !rejected) {
          rejected = true;
          if (rejection === "network") throw new Error("synthetic lost response");
          return new Response(null, {status:rejection});
        }
        return new Response(null, {status:201});
      });
      const push = {send:(request: PushRequest) => sendWebPush(senderEnv, request)};
      await expect(deliverMomentPush(env, f.message, push, now)).rejects.toThrow("Moment push delivery failed");
      expect(attempts).toEqual([0,1]);
      const retryable = rejection === 503 || rejection === 429;
      expect(await rt.db.prepare("SELECT count(*) AS n FROM moment_push_subscription_deliveries WHERE moment_id=?")
        .bind(f.message.momentId).first("n")).toBe(retryable ? 1 : 2);
      await deliverMomentPush(env, f.message, push, now);
      await deliverMomentPush(env, f.message, push, now);
      expect(attempts).toEqual(retryable ? [0,1,1] : [0,1]);
      expect(await deliveries(f.message)).toEqual([f.guests[0].id]);
    },
  );

  test.each(["removed", "outside newest five"])("device claim skips a guest %s during another guest's send", async revocation => {
    const f = await fixture(2);
    const devices = [await subscribe(f.guests[0]), await subscribe(f.guests[1])];
    const attempts: number[] = [];
    const push = {async send(request: PushRequest) {
      attempts.push(devices.findIndex(device => device.endpoint === request.endpoint));
      if (revocation === "removed") {
        await rt.db.prepare("DELETE FROM lounge_guests WHERE owner_id=? AND guest_id=?")
          .bind(owner.id, f.guests[0].id).run();
      } else {
        for (let i=0; i<5; i++) {
          const guest = await rt.user(crypto.randomUUID());
          await rt.db.prepare("INSERT INTO lounge_guests(owner_id,guest_id,added_at) VALUES (?,?,?)")
            .bind(owner.id, guest.id, now+10+i).run();
        }
      }
    }};
    // Revocation can leave the old recipient snapshot incomplete; its retry
    // reevaluates recipients, without ever contacting the revoked device.
    await Promise.allSettled([deliverMomentPush(env, f.message, push, now)]);
    await deliverMomentPush(env, f.message, push, now);
    expect(attempts).toEqual([1]);
    expect(await rt.db.prepare(
      "SELECT count(*) AS n FROM moment_push_subscription_deliveries WHERE moment_id=? AND guest_id=?",
    ).bind(f.message.momentId, f.guests[0].id).first("n")).toBe(0);
  });

  test.each([
    ["A-success/B-failure", 1],
    ["A-failure/B-success", 0],
  ] as const)("persists device progress and isolates %s", async (_order, failedDevice) => {
    const f = await fixture();
    const devices = [await subscribe(f.guests[0]), await subscribe(f.guests[0])];
    for (let i = 0; i < devices.length; i++) {
      await rt.db.prepare("UPDATE push_subscriptions SET created_at=? WHERE endpoint=?")
        .bind(now - 2 + i, devices[i].endpoint).run();
    }
    const attempts: number[] = [];
    let failing = true;
    const push = {
      async send(request: PushRequest) {
        const device = devices.findIndex((item) => item.endpoint === request.endpoint);
        attempts.push(device);
        if (device === failedDevice && failing) throw new Error("synthetic device outage");
      },
    };
    await expect(deliverMomentPush(env, f.message, push, now)).rejects.toThrow("Moment push delivery failed");
    expect(attempts).toEqual([0, 1]);
    expect(await deliveries(f.message)).toEqual([]);

    // An ambiguous failed attempt is not resent, even if the provider stays down.
    await deliverMomentPush(env, f.message, push, now);
    expect(attempts).toEqual([0, 1]);
    expect(await deliveries(f.message)).toEqual([f.guests[0].id]);

    failing = false;
    await deliverMomentPush(env, f.message, push, now);
    expect(attempts).toEqual([0, 1]);
    expect(await rt.db.prepare(
      "SELECT count(*) AS n FROM moment_push_subscription_deliveries WHERE moment_id=? AND updated_at=? AND guest_id=?",
    ).bind(f.message.momentId, f.message.updatedAt, f.guests[0].id).first("n")).toBe(2);

    const replacement = { ...f.message, kind: "replaced" as const, updatedAt: now };
    await rt.db.prepare("UPDATE moments SET updated_at=? WHERE id=?").bind(now, f.message.momentId).run();
    attempts.length = 0;
    await deliverMomentPush(env, replacement, push, now);
    expect(attempts).toEqual([0, 1]);
    expect(await deliveries(replacement)).toEqual([f.guests[0].id]);
  });

  test("waits for a subscription added during delivery without replaying the earlier device", async () => {
    const f = await fixture();
    const first = await subscribe(f.guests[0]);
    let second: Omit<PushRequest, "payload"> | undefined;
    const attempts: number[] = [];
    const push = {
      async send(request: PushRequest) {
        attempts.push(request.endpoint === first.endpoint ? 0 : 1);
        if (!second) second = await subscribe(f.guests[0]);
      },
    };
    await expect(deliverMomentPush(env, f.message, push, now)).rejects.toThrow("Moment push delivery failed");
    expect(attempts).toEqual([0]);
    expect(await deliveries(f.message)).toEqual([]);
    await deliverMomentPush(env, f.message, push, now);
    expect(attempts).toEqual([0, 1]);
    expect(await deliveries(f.message)).toEqual([f.guests[0].id]);
  });

  test("a guest-completion outage never replays the already claimed device", async () => {
    const f = await fixture();
    await subscribe(f.guests[0]);
    const send = vi.fn(async (_request: PushRequest) => {});
    await rt.db.exec("CREATE TRIGGER fail_delivery BEFORE INSERT ON moment_push_deliveries BEGIN SELECT RAISE(ABORT,'synthetic ledger outage'); END");
    try {
      await expect(deliverMomentPush(env, f.message, { send }, now)).rejects.toThrow("Moment push delivery failed");
      expect(await deliveries(f.message)).toEqual([]);
    } finally {
      await rt.db.exec("DROP TRIGGER fail_delivery");
    }
    await deliverMomentPush(env, f.message, { send }, now);
    expect(await deliveries(f.message)).toEqual([f.guests[0].id]);
    await deliverMomentPush(env, f.message, { send }, now);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("a device-ledger outage prevents provider calls until its claim is durable", async () => {
    const f = await fixture();
    await subscribe(f.guests[0]);
    let attempts = 0;
    const push = {async send() {
      const row = await rt.db.prepare("SELECT 1 FROM moment_push_subscription_deliveries WHERE moment_id=?")
        .bind(f.message.momentId).first();
      expect(row).not.toBeNull();
      attempts++;
    }};
    await rt.db.exec("CREATE TRIGGER fail_device_claim BEFORE INSERT ON moment_push_subscription_deliveries BEGIN SELECT RAISE(ABORT,'synthetic outage'); END");
    try {
      await expect(deliverMomentPush(env, f.message, push, now)).rejects.toThrow();
      expect(attempts).toBe(0);
    } finally {await rt.db.exec("DROP TRIGGER fail_device_claim");}
    await deliverMomentPush(env, f.message, push, now);
    await deliverMomentPush(env, f.message, push, now);
    expect(attempts).toBe(1);
  });

  test("an interrupted device claim misses that ring instead of sending it again", async () => {
    const f = await fixture();
    const sub = await subscribe(f.guests[0]);
    await rt.db.prepare("INSERT INTO moment_push_subscription_deliveries(moment_id,updated_at,guest_id,endpoint) VALUES (?,?,?,?)")
      .bind(f.message.momentId, f.message.updatedAt, f.guests[0].id, sub.endpoint).run();
    let attempts = 0;
    await deliverMomentPush(env, f.message, {async send() {attempts++;}}, now);
    expect(attempts).toBe(0);
    expect(await deliveries(f.message)).toEqual([f.guests[0].id]);
  });

  test("overlapping consumers claim a device once before provider acceptance", async () => {
    const f = await fixture();
    await subscribe(f.guests[0]);
    let attempts = 0;
    const push = {async send() {attempts++;}};
    await Promise.allSettled([deliverMomentPush(env, f.message, push, now), deliverMomentPush(env, f.message, push, now)]);
    expect(attempts).toBe(1);
  });

  test("authenticates every push route, including the public key", async () => {
    expect((await rt.request("/v1/push/key")).status).toBe(401);
    expect((await rt.request("/v1/push/subscriptions", undefined, "PUT", subscription("anon"))).status).toBe(401);
    expect((await rt.request("/v1/push/subscriptions", undefined, "DELETE", { endpoint: subscription("anon").endpoint })).status).toBe(401);
    const response = await rt.request("/v1/push/key", owner.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ publicKey: "synthetic-public-key" });
  });

  test("the scheduled handler removes expired moments and their photos, preserving live rows and photos", async () => {
    const f = await fixture(0);
    const bucket = env.MEDIA;
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    const mediaIds = [crypto.randomUUID(), crypto.randomUUID()];
    const keys = mediaIds.map((id) => `moments/${f.owner.id}/${id}`);
    const wallNow = Date.now();
    for (let i = 0; i < 2; i++) {
      const expiry = wallNow + (i === 0 ? -1000 : 86400000);
      await rt.db.prepare("INSERT INTO moment_media(id,owner_id,object_key,state,mime,byte_size,created_at,expires_at) VALUES (?,?,?,'ready','image/png',3,?,?)")
        .bind(mediaIds[i], f.owner.id, keys[i], wallNow - 2000, wallNow + 86400000).run();
      await rt.db.prepare("INSERT INTO moments(id,owner_id,text,media_id,created_at,updated_at,expires_at) VALUES (?,?,'keep private',?,?,?,?)")
        .bind(ids[i], f.owner.id, mediaIds[i], wallNow - 2000, wallNow - 2000, expiry).run();
      await bucket.put(keys[i], new Uint8Array([1, 2, 3]));
    }
    const response = await rt.mf.dispatchFetch("http://localhost/cdn-cgi/handler/scheduled?format=json");
    expect(response.status).toBe(200);
    expect(await rt.db.prepare("SELECT id FROM moments WHERE id=?").bind(ids[0]).first()).toBeNull();
    expect(await bucket.head(keys[0])).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(mediaIds[0]).first()).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moments WHERE id=?").bind(ids[1]).first("id")).toBe(ids[1]);
    expect(await bucket.head(keys[1])).not.toBeNull();
  });

  test("cleanup retains failed R2 keys and in-flight uploads for retry", async () => {
    const f = await fixture(0);
    const id = crypto.randomUUID();
    const key = `moments/${f.owner.id}/${id}`;
    await rt.db.prepare("INSERT INTO moment_media(id,owner_id,object_key,state,created_at,expires_at,upload_started_at) VALUES (?,?,?,'uploading',?,?,?)")
      .bind(id, f.owner.id, key, now - 2000, now - 1000, now - 1500).run();
    await env.MEDIA.put(key, new Uint8Array([1, 2, 3]));
    const unavailable = new Proxy(env.MEDIA, {
      get(target, property) {
        if (property === "delete") return async () => { throw new Error("synthetic R2 outage"); };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await cleanupMoments({ ...env, MEDIA: unavailable }, now);
    expect(await env.MEDIA.head(key)).not.toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(id).first("id")).toBe(id);
    await cleanupMoments(env, now + 60000);
    expect(await env.MEDIA.head(key)).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(id).first("id")).toBe(id);
    // The writer settles after a late PUT; the next invocation must delete again.
    await env.MEDIA.put(key, new Uint8Array([4, 5, 6]));
    await rt.db.prepare("UPDATE moment_media SET upload_started_at=NULL WHERE id=?").bind(id).run();
    await cleanupMoments(env, now + 120000);
    expect(await env.MEDIA.head(key)).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(id).first()).toBeNull();
  });

  test.each(["in-flight", "R2 failure"])("cleanup rotates 100 %s rows to reach later expired objects", async mode => {
    const f = await fixture(0);
    const base = Date.now(), ids = Array.from({length:101}, () => crypto.randomUUID());
    await rt.db.batch(ids.map((id, index) => rt.db.prepare(
      "INSERT INTO moment_media(id,owner_id,object_key,state,mime,byte_size,created_at,expires_at,upload_started_at) VALUES (?,?,?,? ,?,?,?, ?,?)",
    ).bind(id, f.owner.id, `moments/${f.owner.id}/${id}`, mode === "in-flight" && index < 100 ? "uploading" : "ready",
      mode === "in-flight" && index < 100 ? null : "image/png", mode === "in-flight" && index < 100 ? null : 3,
      base-10000, base-1000+index, mode === "in-flight" && index < 100 ? base-2000 : null)));
    const lastKey = `moments/${f.owner.id}/${ids[100]}`;
    await env.MEDIA.put(lastKey, new Uint8Array([1,2,3]));
    const failingKeys = new Set(ids.slice(0,100).map(id => `moments/${f.owner.id}/${id}`));
    const bucket = new Proxy(env.MEDIA, {
      get(target, property) {
        if (property === "delete") return async (key: string) => {
          if (mode === "R2 failure" && failingKeys.has(key)) throw new Error("synthetic outage");
          await target.delete(key);
        };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await cleanupMoments({...env, MEDIA:bucket}, base);
    expect(await env.MEDIA.head(lastKey)).not.toBeNull();
    await cleanupMoments({...env, MEDIA:bucket}, base+3600000);
    expect(await env.MEDIA.head(lastKey)).toBeNull();
    expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(ids[100]).first()).toBeNull();
    for (const id of ids.slice(0,100))
      expect(await rt.db.prepare("SELECT id FROM moment_media WHERE id=?").bind(id).first()).not.toBeNull();
    // Retained rows are intentional tombstones, not fixtures for the next case.
    await rt.db.batch(ids.map(id => rt.db.prepare("DELETE FROM moment_media WHERE id=?").bind(id)));
  });
});

const encode = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");
const decode = (value: string) => Uint8Array.from(Buffer.from(value, "base64url"));
const utf8 = new TextEncoder();
async function derive(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

test("the real sender produces a decryptable RFC 8291 payload and audience-bound ES256 VAPID", async () => {
  const receiver = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const p256dh = new Uint8Array(await crypto.subtle.exportKey("raw", receiver.publicKey) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey) as ArrayBuffer);
  const privateKey = await crypto.subtle.exportKey("jwk", vapid.privateKey) as JsonWebKey;
  const payload: PushRequest["payload"] = { title: "chill6", body: "synthetic notification", url: "https://chill6.space/lounge" };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 201 }));
  const request = { endpoint: "https://push.example.invalid/send/synthetic", p256dh: encode(p256dh), auth: encode(auth), payload };
  await sendWebPush({ VAPID_PUBLIC_KEY: encode(publicKey), VAPID_PRIVATE_KEY: privateKey.d!, VAPID_SUBJECT: "mailto:synthetic@example.invalid" } as Env, request);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe(request.endpoint);
  expect(init?.method).toBe("POST");
  const headers = new Headers(init?.headers);
  expect(headers.get("Content-Encoding")).toBe("aes128gcm");
  const authorization = headers.get("Authorization")!;
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(authorization)!;
  expect(match[2]).toBe(encode(publicKey));
  const [head, body, signature] = match[1].split(".");
  expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  expect(claims.aud).toBe("https://push.example.invalid");
  expect(claims.sub).toBe("mailto:synthetic@example.invalid");
  expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
  expect(claims.exp).toBeLessThanOrEqual(Date.now() / 1000 + 86400);
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, vapid.publicKey, decode(signature), utf8.encode(`${head}.${body}`))).toBe(true);
  const encrypted = new Uint8Array(init!.body as ArrayBuffer);
  const salt = encrypted.slice(0, 16);
  expect(new DataView(encrypted.buffer).getUint32(16)).toBe(4096);
  const keyLength = encrypted[20];
  expect(keyLength).toBe(65);
  const senderPublic = encrypted.slice(21, 21 + keyLength);
  const senderKey = await crypto.subtle.importKey("raw", senderPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = { name: "ECDH", public: senderKey };
  const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh, receiver.privateKey, 256));
  const info = new Uint8Array([...utf8.encode("WebPush: info\0"), ...p256dh, ...senderPublic]);
  const ikm = await derive(shared, auth, info, 32);
  const cek = await derive(ikm, salt, utf8.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await derive(ikm, salt, utf8.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, encrypted.slice(21 + keyLength)));
  expect(plain[plain.length - 1]).toBe(2);
  expect(JSON.parse(new TextDecoder().decode(plain.slice(0, -1)))).toEqual(payload);
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(sendWebPush({ VAPID_PUBLIC_KEY: encode(publicKey), VAPID_PRIVATE_KEY: privateKey.d!, VAPID_SUBJECT: "mailto:synthetic@example.invalid" } as Env, request)).rejects.toThrow();
});
