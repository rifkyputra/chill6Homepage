import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtime, type Runtime } from "./helpers/runtime";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
test("private book, shared draft, publication, conflict and removal preserve access boundaries", async () => {
  const a = await r.user("owner"),
    b = await r.user("member"),
    c = await r.user("outsider");
  const personal = randomUUID(),
    shared = randomUUID(),
    entry = randomUUID();
  expect(
    (
      await r.request("/v1/journals", a.cookie, "POST", {
        id: personal,
        kind: "personal",
        title: "Private",
      })
    ).status,
  ).toBe(201);
  expect((await r.request(`/v1/journals/${personal}`, b.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await r.request("/v1/journals", a.cookie, "POST", {
        id: shared,
        kind: "shared",
        title: "Memories",
      })
    ).status,
  ).toBe(201);
  const inviteResponse = await r.request(
    `/v1/journals/${shared}/invites`,
    a.cookie,
    "POST",
    { username: b.username },
  );
  expect(inviteResponse.status).toBe(201);
  const invite = (await inviteResponse.json()) as { token: string };
  expect(
    (
      await r.request("/v1/invites/accept", b.cookie, "POST", {
        token: invite.token,
      })
    ).status,
  ).toBe(200);
  const input = {
    id: entry,
    title: "Meetup",
    entryDate: "2026-12-04",
    timezone: "Asia/Jakarta",
    document: {
      schemaVersion: 1,
      style: { paper: "warm", font: "serif" },
      blocks: [{ type: "paragraph", text: "A memory together" }],
    },
  };
  expect(
    (await r.request(`/v1/journals/${shared}/entries`, b.cookie, "POST", input))
      .status,
  ).toBe(201);
  expect((await r.request(`/v1/entries/${entry}`, a.cookie)).status).toBe(404);
  expect(
    (
      await r.request(
        `/v1/entries/${entry}/publish`,
        b.cookie,
        "POST",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(200);
  expect((await r.request(`/v1/entries/${entry}`, a.cookie)).status).toBe(200);
  expect((await r.request(`/v1/entries/${entry}`, c.cookie)).status).toBe(404);
  const { id, ...editable } = input;
  expect(
    (
      await r.request(`/v1/entries/${entry}`, b.cookie, "PUT", editable, {
        "If-Match": '"1"',
      })
    ).status,
  ).toBe(412);
  expect(
    (
      await r.request(
        `/v1/journals/${shared}/members/${b.id}`,
        a.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect((await r.request(`/v1/entries/${entry}`, b.cookie)).status).toBe(404);
  expect(
    (
      await r.request("/v1/invites/accept", b.cookie, "POST", {
        token: invite.token,
      })
    ).status,
  ).toBe(404);
  expect((await r.request(`/v1/entries/${entry}`, a.cookie)).status).toBe(200);
});
