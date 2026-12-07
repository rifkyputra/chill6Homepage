import { afterAll, beforeAll, expect, test } from "vitest";
import { runtime, type Runtime } from "./helpers/runtime";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
test("viewer preferences are isolated and reject unknown fields", async () => {
  const a = await r.user("theme-a"),
    b = await r.user("theme-b");
  expect(
    (
      await r.request("/v1/me/preferences", a.cookie, "PATCH", {
        theme: "light",
        palette: "rose",
      })
    ).status,
  ).toBe(200);
  expect(await (await r.request("/v1/me", a.cookie)).json()).toMatchObject({
    preferences: { theme: "light", palette: "rose" },
  });
  expect(await (await r.request("/v1/me", b.cookie)).json()).toMatchObject({
    preferences: { theme: "system", palette: "neutral" },
  });
  expect(
    (
      await r.request("/v1/me/preferences", a.cookie, "PATCH", {
        theme: "dark",
        userId: b.id,
      })
    ).status,
  ).toBe(400);
});
