import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runtime, origin, type Runtime } from "./helpers/runtime";

describe("HTTP security boundaries", () => {
  let r: Runtime;
  beforeAll(async () => {
    r = await runtime();
  });
  afterAll(async () => {
    await r.close();
  });
  it("shares Better Auth limits across separately created auth instances", async () => {
    const headers = { "CF-Connecting-IP": "192.0.2.31" };
    for (let i = 0; i < 60; i++) {
      const response = await r.request(
        "/api/auth/get-session",
        undefined,
        "GET",
        undefined,
        headers,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(
      (
        await r.request(
          "/api/auth/get-session",
          undefined,
          "GET",
          undefined,
          headers,
        )
      ).status,
    ).toBe(429);
    expect(
      (
        await r.request("/api/auth/get-session", undefined, "GET", undefined, {
          "CF-Connecting-IP": "192.0.2.32",
        })
      ).status,
    ).toBe(200);
  });
  it("limits writes per user without consuming a different user quota", async () => {
    const a = await r.user("flood-a"),
      b = await r.user("flood-b");
    for (let i = 0; i < 60; i++)
      expect(
        (
          await r.request("/v1/me/preferences", a.cookie, "PATCH", {
            theme: i % 2 ? "dark" : "light",
          })
        ).status,
      ).toBe(200);
    expect(
      (
        await r.request("/v1/me/preferences", a.cookie, "PATCH", {
          theme: "dark",
        })
      ).status,
    ).toBe(429);
    expect(
      (
        await r.request("/v1/me/preferences", b.cookie, "PATCH", {
          theme: "dark",
        })
      ).status,
    ).toBe(200);
    expect((await r.request("/v1/me", a.cookie)).status).toBe(200);
  });
  it("caps authentication payloads before Better Auth parses them", async () => {
    const response = await r.request(
      "/api/auth/sign-in/username",
      undefined,
      "POST",
      { username: "bounded_reader", password: "x".repeat(33 * 1024) },
    );
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("never grants wildcard or cross-origin credential access", async () => {
    const response = await r.request(
      "/v1/me",
      undefined,
      "OPTIONS",
      undefined,
      { Origin: "https://untrusted.example" },
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    const allowed = await r.request("/v1/me", undefined, "OPTIONS");
    expect(allowed.headers.get("access-control-allow-origin")).toBe(origin);
    expect(allowed.headers.get("access-control-allow-credentials")).toBe(
      "true",
    );
  });
  it("shares the hourly invitation allowance across books", async () => {
    const a = await r.user("invite-limit"),
      target = await r.user("invite-recipient"),
      first = crypto.randomUUID(),
      second = crypto.randomUUID();
    for (const id of [first, second])
      expect(
        (
          await r.request("/v1/journals", a.cookie, "POST", {
            id,
            kind: "shared",
            title: "Quota",
          })
        ).status,
      ).toBe(201);
    for (let i = 0; i < 10; i++)
      expect(
        (
          await r.request(`/v1/journals/${first}/invites`, a.cookie, "POST", {
            username: target.username,
          })
        ).status,
      ).toBe(201);
    expect(
      (
        await r.request(`/v1/journals/${second}/invites`, a.cookie, "POST", {
          username: target.username,
        })
      ).status,
    ).toBe(429);
  });
  it("shares the hourly image allowance across entries, separately from slot capacity", async () => {
    const a = await r.user("media-limit"),
      journal = crypto.randomUUID();
    expect(
      (
        await r.request("/v1/journals", a.cookie, "POST", {
          id: journal,
          kind: "personal",
          title: "Images",
        })
      ).status,
    ).toBe(201);
    const entries = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    const document = {
      schemaVersion: 1,
      style: { paper: "plain", font: "sans" },
      blocks: [],
    };
    for (const id of entries)
      expect(
        (
          await r.request(`/v1/journals/${journal}/entries`, a.cookie, "POST", {
            id,
            title: "",
            entryDate: "2026-12-04",
            timezone: "Asia/Jakarta",
            document,
          })
        ).status,
      ).toBe(201);
    for (let i = 0; i < 20; i++)
      expect(
        (
          await r.request(
            `/v1/entries/${entries[i % 2]}/media`,
            a.cookie,
            "POST",
            {},
          )
        ).status,
      ).toBe(201);
    expect(
      (await r.request(`/v1/entries/${entries[2]}/media`, a.cookie, "POST", {}))
        .status,
    ).toBe(429);
  });
  it("scheduled counter cleanup is bounded and preserves live allowance state", async () => {
    const now = Date.now();
    await r.db.batch(
      Array.from({ length: 101 }, (_, i) =>
        r.db
          .prepare(
            "INSERT INTO request_limits(key,count,expires_at) VALUES (?,1,?)",
          )
          .bind(`expired-${i}`, now - 10000),
      ),
    );
    await r.db
      .prepare(
        "INSERT INTO request_limits(key,count,expires_at) VALUES (?,7,?)",
      )
      .bind("live-counter", now + 3600000)
      .run();
    const response = await r.mf.dispatchFetch(
      "http://localhost/cdn-cgi/handler/scheduled?format=json",
    );
    expect(response.status).toBe(200);
    expect(
      await r.db
        .prepare("SELECT COUNT(*) AS n FROM request_limits WHERE expires_at<?")
        .bind(now)
        .first(),
    ).toEqual({ n: 1 });
    expect(
      await r.db
        .prepare("SELECT count FROM request_limits WHERE key=?")
        .bind("live-counter")
        .first(),
    ).toEqual({ count: 7 });
  });
});
