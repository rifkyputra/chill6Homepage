import { afterAll, beforeAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { runtime, type Runtime } from "./helpers/runtime";
import type { EntryView } from "../src/entries/contracts";
let r: Runtime;
beforeAll(async () => {
  r = await runtime();
}, 30000);
afterAll(async () => {
  await r?.close();
});
const document = {
  schemaVersion: 1,
  style: { paper: "warm", font: "serif" },
  blocks: [{ type: "paragraph", text: "A shared memory" }],
};
const editable = {
  title: "Memory",
  entryDate: "2026-12-04",
  timezone: "Asia/Jakarta",
  document,
};
const match = (n: number) => ({ "If-Match": `"${n}"` });
async function setup() {
  const owner = await r.user(randomUUID()),
    member = await r.user(randomUUID()),
    outsider = await r.user(randomUUID());
  const journalId = randomUUID(),
    id = randomUUID();
  expect(
    (
      await r.request("/v1/journals", owner.cookie, "POST", {
        id: journalId,
        kind: "shared",
        title: "Our book",
      })
    ).status,
  ).toBe(201);
  await r.db
    .prepare(
      "INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,?)",
    )
    .bind(journalId, member.id, Date.now())
    .run();
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries`,
        member.cookie,
        "POST",
        { id, ...editable },
      )
    ).status,
  ).toBe(201);
  return { owner, member, outsider, journalId, id };
}

test("shared owner and outsider cannot read a member draft; publish exposes it only to current members", async () => {
  const { owner, member, outsider, id } = await setup();
  expect((await r.request(`/v1/entries/${id}`, owner.cookie)).status).toBe(404);
  expect((await r.request(`/v1/entries/${id}`, outsider.cookie)).status).toBe(
    404,
  );
  expect(
    (await r.request(`/v1/entries/${id}`, member.cookie)).headers.get("ETag"),
  ).toBe('"1"');
  const published = await r.request(
    `/v1/entries/${id}/publish`,
    member.cookie,
    "POST",
    undefined,
    match(1),
  );
  expect(published.status).toBe(200);
  const view = (await published.json()) as EntryView;
  expect(view.state).toBe("published");
  expect(view.publishedAt).toBeTypeOf("number");
  expect(view.revision).toBe(2);
  expect(published.headers.get("ETag")).toBe('"2"');
  expect((await r.request(`/v1/entries/${id}`, owner.cookie)).status).toBe(200);
  expect((await r.request(`/v1/entries/${id}`, outsider.cookie)).status).toBe(
    404,
  );
  const changed = await r.request(
    `/v1/entries/${id}`,
    member.cookie,
    "PUT",
    { ...editable, title: "Still published" },
    match(2),
  );
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject({
    state: "published",
    publishedAt: view.publishedAt,
    revision: 3,
  });
});

test("only the author can edit, publish or delete a visible entry; hidden drafts disclose no revision", async () => {
  const { owner, member, outsider, id } = await setup();
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        owner.cookie,
        "PUT",
        editable,
        match(500),
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await r.request(
        `/v1/entries/${id}/publish`,
        member.cookie,
        "POST",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        owner.cookie,
        "PUT",
        editable,
        match(2),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        owner.cookie,
        "DELETE",
        undefined,
        match(2),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await r.request(
        `/v1/entries/${id}/publish`,
        owner.cookie,
        "POST",
        undefined,
        match(2),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        outsider.cookie,
        "DELETE",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(404);
});

test("removed author loses reads and writes while published contribution remains", async () => {
  const { owner, member, journalId, id } = await setup();
  await r.request(
    `/v1/entries/${id}/publish`,
    member.cookie,
    "POST",
    undefined,
    match(1),
  );
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/members/${member.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect((await r.request(`/v1/entries/${id}`, member.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "PUT",
        editable,
        match(2),
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "DELETE",
        undefined,
        match(2),
      )
    ).status,
  ).toBe(404);
  expect((await r.request(`/v1/entries/${id}`, owner.cookie)).status).toBe(200);
});

test("concurrent saves produce one revision winner and stale save/publish/delete cannot overwrite", async () => {
  const { member, id } = await setup();
  const saves = await Promise.all(
    ["First", "Second"].map((title) =>
      r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "PUT",
        { ...editable, title },
        match(1),
      ),
    ),
  );
  expect(saves.map((s) => s.status).sort()).toEqual([200, 412]);
  const winner = (await saves
    .find((s) => s.status === 200)!
    .json()) as EntryView;
  expect(
    (
      await r.request(
        `/v1/entries/${id}/publish`,
        member.cookie,
        "POST",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(412);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "DELETE",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(412);
  expect(
    await (await r.request(`/v1/entries/${id}`, member.cookie)).json(),
  ).toMatchObject({ title: winner.title, revision: 2, state: "draft" });
});

test("mutations require strong If-Match and immutable destination/author/server fields are rejected", async () => {
  const { member, id } = await setup();
  for (const [suffix, method, body] of [
    ["", "PUT", editable],
    ["", "DELETE", undefined],
    ["/publish", "POST", undefined],
  ] as const) {
    expect(
      (
        await r.request(
          `/v1/entries/${id}${suffix}`,
          member.cookie,
          method,
          body,
        )
      ).status,
    ).toBe(428);
  }
  for (const header of ["1", 'W/"1"', "*", '"1", "2"']) {
    expect(
      (
        await r.request(`/v1/entries/${id}`, member.cookie, "PUT", editable, {
          "If-Match": header,
        })
      ).status,
    ).toBe(400);
  }
  for (const field of [
    "journalId",
    "authorId",
    "revision",
    "content_text",
    "state",
  ]) {
    expect(
      (
        await r.request(
          `/v1/entries/${id}`,
          member.cookie,
          "PUT",
          { ...editable, [field]: "forged" },
          match(1),
        )
      ).status,
    ).toBe(400);
  }
});

test("retry create returns current entry without overwrite; IDs conflict across authors and destinations", async () => {
  const { owner, member, journalId, id } = await setup();
  const retry = await r.request(
    `/v1/journals/${journalId}/entries`,
    member.cookie,
    "POST",
    { id, ...editable, title: "Do not replace" },
  );
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({ title: "Memory", revision: 1 });
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries`,
        owner.cookie,
        "POST",
        { id, ...editable },
      )
    ).status,
  ).toBe(409);
  const other = randomUUID();
  await r.request("/v1/journals", member.cookie, "POST", {
    id: other,
    kind: "personal",
    title: "Private",
  });
  expect(
    (
      await r.request(`/v1/journals/${other}/entries`, member.cookie, "POST", {
        id,
        ...editable,
      })
    ).status,
  ).toBe(409);
});

test("entry and book tombstones immediately hide content and never resurrect on create retry", async () => {
  const { owner, member, journalId, id } = await setup();
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "DELETE",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(204);
  expect((await r.request(`/v1/entries/${id}`, member.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries`,
        member.cookie,
        "POST",
        { id, ...editable },
      )
    ).status,
  ).toBe(409);
  const next = randomUUID();
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries`,
        member.cookie,
        "POST",
        { id: next, ...editable },
      )
    ).status,
  ).toBe(201);
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}`,
        owner.cookie,
        "DELETE",
        undefined,
        match(1),
      )
    ).status,
  ).toBe(204);
  expect((await r.request(`/v1/entries/${next}`, member.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await r.request(
        `/v1/entries/${next}`,
        member.cookie,
        "PUT",
        editable,
        match(1),
      )
    ).status,
  ).toBe(404);
});

test("publish rejects blank titles and empty or sticker-only content; published replacement cannot empty it", async () => {
  const { member, id } = await setup();
  for (const body of [
    { ...editable, title: "" },
    {
      ...editable,
      document: {
        ...document,
        blocks: [
          { type: "paragraph", text: " \n " },
          { type: "sticker", stickerId: "heart" },
        ],
      },
    },
  ]) {
    const current = (await (
      await r.request(`/v1/entries/${id}`, member.cookie)
    ).json()) as EntryView;
    const save = await r.request(
      `/v1/entries/${id}`,
      member.cookie,
      "PUT",
      body,
      match(current.revision),
    );
    expect(save.status).toBe(200);
    expect(
      (
        await r.request(
          `/v1/entries/${id}/publish`,
          member.cookie,
          "POST",
          undefined,
          match(current.revision + 1),
        )
      ).status,
    ).toBe(400);
  }
  const current = (await (
    await r.request(`/v1/entries/${id}`, member.cookie)
  ).json()) as EntryView;
  await r.request(
    `/v1/entries/${id}`,
    member.cookie,
    "PUT",
    editable,
    match(current.revision),
  );
  expect(
    (
      await r.request(
        `/v1/entries/${id}/publish`,
        member.cookie,
        "POST",
        undefined,
        match(current.revision + 1),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "PUT",
        { ...editable, title: "" },
        match(current.revision + 2),
      )
    ).status,
  ).toBe(400);
});

test("image saves require same-entry ready assets and image-only publication is valid", async () => {
  const { member, journalId, id } = await setup();
  const foreignEntry = randomUUID();
  await r.request(`/v1/journals/${journalId}/entries`, member.cookie, "POST", {
    id: foreignEntry,
    ...editable,
  });
  const ready = randomUUID(),
    uploading = randomUUID(),
    deleting = randomUUID(),
    foreign = randomUUID();
  for (const [assetId, entryId, state] of [
    [ready, id, "ready"],
    [uploading, id, "uploading"],
    [deleting, id, "deleting"],
    [foreign, foreignEntry, "ready"],
  ]) {
    await r.db
      .prepare(
        "INSERT INTO media_assets (id,entry_id,uploader_id,object_key,state,mime,byte_size,created_at,expires_at,upload_started_at) VALUES (?,?,?,?,?,?,?,?,?,NULL)",
      )
      .bind(
        assetId,
        entryId,
        member.id,
        randomUUID(),
        state,
        "image/png",
        100,
        Date.now(),
        Date.now() + 3600000,
      )
      .run();
  }
  const imageBody = (assetId: string) => ({
    ...editable,
    document: {
      ...document,
      blocks: [{ type: "image", assetId, caption: "" }],
    },
  });
  for (const assetId of [uploading, deleting, foreign, randomUUID()]) {
    expect(
      (
        await r.request(
          `/v1/entries/${id}`,
          member.cookie,
          "PUT",
          imageBody(assetId),
          match(1),
        )
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await r.request(
        `/v1/entries/${id}`,
        member.cookie,
        "PUT",
        imageBody(ready),
        match(1),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await r.request(
        `/v1/entries/${id}/publish`,
        member.cookie,
        "POST",
        undefined,
        match(2),
      )
    ).status,
  ).toBe(200);
});

test("concurrent create retries create one draft and same-date entries remain distinct", async () => {
  const { member, journalId } = await setup();
  const id = randomUUID();
  const responses = await Promise.all([
    r.request(`/v1/journals/${journalId}/entries`, member.cookie, "POST", {
      id,
      ...editable,
      title: "First proposal",
    }),
    r.request(`/v1/journals/${journalId}/entries`, member.cookie, "POST", {
      id,
      ...editable,
      title: "Second proposal",
    }),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([
    200, 201,
  ]);
  const views = await Promise.all(
    responses.map((response) => response.json() as Promise<EntryView>),
  );
  expect(views[0].title).toBe(views[1].title);
  expect(views[0].revision).toBe(1);
  const anotherId = randomUUID();
  expect(
    (
      await r.request(
        `/v1/journals/${journalId}/entries`,
        member.cookie,
        "POST",
        { id: anotherId, ...editable },
      )
    ).status,
  ).toBe(201);
  const rows = await r.db
    .prepare("SELECT id FROM entries WHERE journal_id=? AND entry_date=?")
    .bind(journalId, "2026-12-04")
    .all<{ id: string }>();
  expect(rows.results.map((row) => row.id)).toEqual(
    expect.arrayContaining([id, anotherId]),
  );
});

test("database rejects entry ownership changes and preserves foreign keys", async () => {
  const { owner, member, journalId, id } = await setup();
  const otherJournal = randomUUID();
  await r.request("/v1/journals", member.cookie, "POST", {
    id: otherJournal,
    kind: "shared",
    title: "Other",
  });
  await expect(
    r.db
      .prepare("UPDATE entries SET journal_id=? WHERE id=?")
      .bind(otherJournal, id)
      .run(),
  ).rejects.toThrow();
  await expect(
    r.db
      .prepare("UPDATE entries SET author_id=? WHERE id=?")
      .bind(owner.id, id)
      .run(),
  ).rejects.toThrow();
  await expect(
    r.db.prepare("DELETE FROM journals WHERE id=?").bind(journalId).run(),
  ).rejects.toThrow();
  expect(
    await (await r.request(`/v1/entries/${id}`, member.cookie)).json(),
  ).toMatchObject({ journalId, authorId: member.id, revision: 1 });
});
