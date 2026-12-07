import { afterAll, beforeAll, expect, test } from "vitest";
import { runtime, type Runtime } from "./helpers/runtime";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
test("anonymous is denied and private error is not cacheable", async () => {
  const res = await r.request("/v1/me");
  expect(res.status).toBe(401);
  expect(res.headers.get("cache-control")).toContain("no-store");
});
test("persisted signed session identifies user and revocation is immediate", async () => {
  const user = await r.user("alice");
  let res = await r.request("/v1/me", user.cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ user: { id: user.id } });
  await r.db
    .prepare("DELETE FROM session WHERE token=?")
    .bind(user.token)
    .run();
  res = await r.request("/v1/me", user.cookie);
  expect(res.status).toBe(401);
});
test("expired session and untrusted mutation origin are denied", async () => {
  const user = await r.user("expired");
  await r.db
    .prepare("UPDATE session SET expiresAt=0 WHERE token=?")
    .bind(user.token)
    .run();
  expect((await r.request("/v1/me", user.cookie)).status).toBe(401);
  const response = await r.request(
    "/v1/me/preferences",
    undefined,
    "PATCH",
    { theme: "dark" },
    { Origin: "https://evil.example" },
  );
  expect(response.status).toBe(403);
});
test("D1 batch constraint failure rolls back and zero-row guard prevents dependent insert", async () => {
  await r.db.exec(
    "CREATE TABLE atomic_test (id TEXT PRIMARY KEY, value INTEGER NOT NULL CHECK(value>=0));",
  );
  await expect(
    r.db.batch([
      r.db.prepare("INSERT INTO atomic_test VALUES ('x',1)"),
      r.db.prepare("UPDATE atomic_test SET value=-1 WHERE id='x'"),
    ]),
  ).rejects.toThrow();
  expect(
    await r.db.prepare("SELECT * FROM atomic_test WHERE id='x'").first(),
  ).toBeNull();
  await r.db.batch([
    r.db.prepare("UPDATE atomic_test SET value=1 WHERE id='missing'"),
    r.db.prepare("INSERT INTO atomic_test SELECT 'y',1 WHERE changes()=1"),
  ]);
  expect(
    await r.db.prepare("SELECT * FROM atomic_test WHERE id='y'").first(),
  ).toBeNull();
});
