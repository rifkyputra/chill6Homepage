import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtime, type Runtime } from "./helpers/runtime";
import type { EntrySummary } from "../src/entries/contracts";
import type { Page } from "../src/env";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
const document = (text: string) => ({
  schemaVersion: 1,
  style: { paper: "plain", font: "sans" },
  blocks: [{ type: "paragraph", text }],
});
async function setup() {
  const owner = await r.user(randomUUID()),
    member = await r.user(randomUUID()),
    outsider = await r.user(randomUUID());
  const journalId = randomUUID();
  await r.request("/v1/journals", owner.cookie, "POST", {
    id: journalId,
    kind: "shared",
    title: "Memories",
  });
  await r.db
    .prepare(
      "INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,?)",
    )
    .bind(journalId, member.id, Date.now())
    .run();
  return { owner, member, outsider, journalId };
}
async function entry(
  journalId: string,
  cookie: string,
  title: string,
  text: string,
  date = "2026-12-04",
  published = false,
) {
  const id = randomUUID();
  expect(
    (
      await r.request(`/v1/journals/${journalId}/entries`, cookie, "POST", {
        id,
        title,
        entryDate: date,
        timezone: "Asia/Jakarta",
        document: document(text),
      })
    ).status,
  ).toBe(201);
  if (published)
    expect(
      (
        await r.request(
          `/v1/entries/${id}/publish`,
          cookie,
          "POST",
          undefined,
          { "If-Match": '"1"' },
        )
      ).status,
    ).toBe(200);
  return id;
}
async function search(
  journalId: string,
  cookie: string,
  query: string,
  extra: Record<string, unknown> = {},
) {
  return r.request(`/v1/journals/${journalId}/entries/search`, cookie, "POST", {
    query,
    ...extra,
  });
}

test("same-date keyset pagination returns every visible ID once with summaries only", async () => {
  const { owner, member, journalId } = await setup();
  const ids: string[] = [];
  for (let i = 0; i < 5; i++)
    ids.push(
      await entry(journalId, owner.cookie, `Page ${i}`, "🌸".repeat(300)),
    );
  await entry(journalId, member.cookie, "Hidden", "Private memory");
  const found: string[] = [];
  let cursor: string | null = null;
  do {
    const response = await r.request(
      `/v1/journals/${journalId}/entries?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      owner.cookie,
    );
    expect(response.status).toBe(200);
    const page = (await response.json()) as Page<EntrySummary>;
    expect(page.items.length).toBeLessThanOrEqual(2);
    for (const item of page.items) {
      expect(item).not.toHaveProperty("document");
      expect(item).not.toHaveProperty("document_json");
      expect(item).not.toHaveProperty("email");
      expect(item.author).toEqual({
        userId: owner.id,
        name: owner.name,
      });
      expect([...item.excerpt]).toHaveLength(240);
      found.push(item.id);
    }
    cursor = page.nextCursor;
  } while (cursor);
  expect(found).toEqual(ids.sort().reverse());
});

test("inclusive date filters and cursors are bound to actor, journal, query and filters", async () => {
  const { owner, member, journalId } = await setup();
  await entry(journalId, owner.cookie, "Before", "garden", "2026-12-01", true);
  const second = await entry(
    journalId,
    owner.cookie,
    "Start",
    "garden",
    "2026-12-02",
    true,
  );
  const first = await entry(
    journalId,
    owner.cookie,
    "End",
    "garden",
    "2026-12-03",
    true,
  );
  await entry(journalId, owner.cookie, "After", "garden", "2026-12-04", true);
  const page = (await (
    await r.request(
      `/v1/journals/${journalId}/entries?from=2026-12-02&to=2026-12-03&limit=1`,
      owner.cookie,
    )
  ).json()) as Page<EntrySummary>;
  expect(page.items.map((e) => e.id)).toEqual([first]);
  expect(page.nextCursor).toBeTypeOf("string");
  const next = (await (
    await r.request(
      `/v1/journals/${journalId}/entries?from=2026-12-02&to=2026-12-03&limit=1&cursor=${encodeURIComponent(page.nextCursor!)}`,
      owner.cookie,
    )
  ).json()) as Page<EntrySummary>;
  expect(next.items.map((e) => e.id)).toEqual([second]);
  expect(next.nextCursor).toBeNull();
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries?limit=1&cursor=${encodeURIComponent(page.nextCursor!)}`,
        owner.cookie,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries?from=2026-12-02&to=2026-12-03&cursor=${encodeURIComponent(page.nextCursor!)}`,
        member.cookie,
      )
    ).status,
  ).toBe(400);
  const otherJournal = randomUUID();
  await r.request("/v1/journals", owner.cookie, "POST", {
    id: otherJournal,
    kind: "shared",
    title: "Other",
  });
  expect(
    (
      await r.request(
        `/v1/journals/${otherJournal}/entries?from=2026-12-02&to=2026-12-03&cursor=${encodeURIComponent(page.nextCursor!)}`,
        owner.cookie,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await search(journalId, owner.cookie, "garden", {
        cursor: page.nextCursor,
      })
    ).status,
  ).toBe(400);
  const found = (await (
    await search(journalId, owner.cookie, "garden", { limit: 1 })
  ).json()) as Page<EntrySummary>;
  expect(
    (
      await search(journalId, owner.cookie, "changed", {
        cursor: found.nextCursor,
      })
    ).status,
  ).toBe(400);
});

test("search filters other authors drafts before pagination and new members see published history only", async () => {
  const { owner, member, outsider, journalId } = await setup();
  const visible = await entry(
    journalId,
    member.cookie,
    "Published",
    "needle",
    "2026-12-01",
    true,
  );
  await entry(
    journalId,
    member.cookie,
    "Private draft",
    "needle",
    "2026-12-04",
  );
  const own = await entry(
    journalId,
    owner.cookie,
    "Own draft",
    "needle",
    "2026-12-02",
  );
  const page = (await (
    await search(journalId, owner.cookie, "needle", { limit: 1 })
  ).json()) as Page<EntrySummary>;
  expect(page.items.map((e) => e.id)).toEqual([own]);
  const next = (await (
    await search(journalId, owner.cookie, "needle", {
      limit: 1,
      cursor: page.nextCursor,
    })
  ).json()) as Page<EntrySummary>;
  expect(next.items.map((e) => e.id)).toEqual([visible]);
  expect(next.nextCursor).toBeNull();
  expect((await search(journalId, outsider.cookie, "needle")).status).toBe(404);
  await r.db
    .prepare(
      "INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,?)",
    )
    .bind(journalId, outsider.id, Date.now())
    .run();
  const joined = (await (
    await search(journalId, outsider.cookie, "needle")
  ).json()) as Page<EntrySummary>;
  expect(joined.items.map((e) => e.id)).toEqual([visible]);
});

test("FTS follows replacement, publication and tombstones; revoked or deleted books never leak matches", async () => {
  const { owner, member, journalId } = await setup();
  const id = await entry(
    journalId,
    member.cookie,
    "Oldword",
    "oldbody",
    "2026-12-04",
    true,
  );
  expect(
    (
      (await (
        await search(journalId, owner.cookie, "oldbody")
      ).json()) as Page<EntrySummary>
    ).items.map((e) => e.id),
  ).toEqual([id]);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "PUT",
        {
          title: "Newword",
          entryDate: "2026-12-04",
          timezone: "Asia/Jakarta",
          document: document("newbody"),
        },
        { "If-Match": '"2"' },
      )
    ).status,
  ).toBe(200);
  expect(
    await (await search(journalId, owner.cookie, "oldbody")).json(),
  ).toEqual({ items: [], nextCursor: null });
  expect(
    await (await search(journalId, owner.cookie, "oldword")).json(),
  ).toEqual({ items: [], nextCursor: null });
  expect(
    (
      (await (
        await search(journalId, owner.cookie, "newbody")
      ).json()) as Page<EntrySummary>
    ).items[0].revision,
  ).toBe(3);
  expect(
    (
      await r.request(`/v1/entries/${id}`, member.cookie, "DELETE", undefined, {
        "If-Match": '"3"',
      })
    ).status,
  ).toBe(204);
  expect(
    await (await search(journalId, owner.cookie, "newbody")).json(),
  ).toEqual({ items: [], nextCursor: null });
  await entry(
    journalId,
    owner.cookie,
    "Retained",
    "needle",
    "2026-12-04",
    true,
  );
  await r.request(
    `/v1/journals/${journalId}/members/${member.id}`,
    owner.cookie,
    "DELETE",
  );
  expect((await search(journalId, member.cookie, "needle")).status).toBe(404);
  expect(
    (await r.request(`/v1/journals/${journalId}/entries`, member.cookie))
      .status,
  ).toBe(404);
  await r.request(
    `/v1/journals/${journalId}`,
    owner.cookie,
    "DELETE",
    undefined,
    { "If-Match": '"1"' },
  );
  expect((await search(journalId, owner.cookie, "needle")).status).toBe(404);
});

test("FTS operators are literal tokens, never executable query grammar", async () => {
  const { owner, journalId } = await setup();
  await entry(journalId, owner.cookie, "Both", "alpha beta");
  await entry(journalId, owner.cookie, "Prefix", "alphabet");
  expect(
    await (await search(journalId, owner.cookie, "alpha OR beta")).json(),
  ).toEqual({ items: [], nextCursor: null });
  expect(await (await search(journalId, owner.cookie, "alph*")).json()).toEqual(
    { items: [], nextCursor: null },
  );
  for (const query of ['"', "NEAR(alpha)", "title:alpha", "(alpha) NOT beta"]) {
    expect((await search(journalId, owner.cookie, query)).status).toBe(200);
  }
});

test("query bounds, unknown filters and invalid cursor shapes reject; empty results have null cursor", async () => {
  const { owner, journalId } = await setup();
  expect(
    await (
      await r.request(`/v1/journals/${journalId}/entries`, owner.cookie)
    ).json(),
  ).toEqual({ items: [], nextCursor: null });
  for (const query of [
    "",
    " ",
    "a".repeat(101),
    "one two three four five six seven eight nine",
  ])
    expect((await search(journalId, owner.cookie, query)).status).toBe(400);
  for (const query of [
    "limit=0",
    "limit=51",
    "limit=1.5",
    "cursor=not-base64",
    "from=2023-02-29",
    "from=2026-12-04&to=2026-12-01",
    "unknown=true",
  ]) {
    expect(
      (
        await r.request(
          `/v1/journals/${journalId}/entries?${query}`,
          owner.cookie,
        )
      ).status,
    ).toBe(400);
  }
  expect(
    (await search(journalId, owner.cookie, "needle", { limit: 51 })).status,
  ).toBe(400);
});
