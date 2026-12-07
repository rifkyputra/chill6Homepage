import { afterAll, beforeAll, expect, test } from "vitest";
import { runtime, type Runtime } from "./helpers/runtime";
import { consumeLimit } from "../src/http/limits";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
test("concurrent requests share atomic quota and independent users do not", async () => {
  const outcomes = await Promise.allSettled(
    Array.from({ length: 8 }, () =>
      consumeLimit(r.db, "user-a:invite", 2, 60000, 100000),
    ),
  );
  expect(outcomes.filter((x) => x.status === "fulfilled")).toHaveLength(2);
  expect(outcomes.filter((x) => x.status === "rejected")).toHaveLength(6);
  await expect(
    consumeLimit(r.db, "user-b:invite", 2, 60000, 100000),
  ).resolves.toBeUndefined();
  await expect(
    consumeLimit(r.db, "user-a:invite", 2, 60000, 160000),
  ).resolves.toBeUndefined();
});
