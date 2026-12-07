import { afterAll, beforeAll, expect, test } from "vitest";
import { runtime, type Runtime, type TestUser } from "./helpers/runtime";
import type { Page } from "../src/env";
import type { JournalView, MemberView } from "../src/journals/contracts";
type MemberPage = Page<MemberView> & { owner: MemberView };

let rt: Runtime;
beforeAll(async () => {
  rt = await runtime();
}, 30000);
afterAll(async () => {
  await rt.close();
});
const user = () => rt.user(crypto.randomUUID());
async function book(owner: TestUser, kind = "shared") {
  const id = crypto.randomUUID();
  const response = await rt.request("/v1/journals", owner.cookie, "POST", {
    id,
    kind,
    title: "Memories",
  });
  expect(response.status).toBe(201);
  return id;
}
async function member(journalId: string, person: TestUser, joinedAt = 1) {
  await rt.db
    .prepare(
      "INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,?)",
    )
    .bind(journalId, person.id, joinedAt)
    .run();
}

test("concurrent_personal_create_returns_one_book", async () => {
  const owner = await user();
  const responses = await Promise.all(
    [1, 2].map(() =>
      rt.request("/v1/journals", owner.cookie, "POST", {
        id: crypto.randomUUID(),
        kind: "personal",
        title: "Mine",
      }),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
  const books = await Promise.all(responses.map((r) => r.json<JournalView>()));
  expect(books[0].id).toBe(books[1].id);
  expect(
    (
      await rt.db
        .prepare(
          "SELECT COUNT(*) AS n FROM journals WHERE owner_id=? AND kind='personal' AND deleted_at IS NULL",
        )
        .bind(owner.id)
        .first<{ n: number }>()
    )?.n,
  ).toBe(1);
});

test("retry_shared_create_does_not_overwrite", async () => {
  const owner = await user(),
    id = await book(owner);
  const retry = await rt.request("/v1/journals", owner.cookie, "POST", {
    id,
    kind: "shared",
    title: "Overwrite",
  });
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({
    id,
    title: "Memories",
    revision: 1,
  });
  expect(retry.headers.get("ETag")).toBe('"1"');
});

test("create_conflicts_do_not_reveal_foreign_or_deleted_books", async () => {
  const owner = await user(),
    outsider = await user(),
    id = await book(owner);
  for (const [person, kind] of [
    [outsider, "shared"],
    [owner, "personal"],
  ] as const) {
    expect(
      (
        await rt.request("/v1/journals", person.cookie, "POST", {
          id,
          kind,
          title: "Other",
        })
      ).status,
    ).toBe(409);
  }
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        owner.cookie,
        "DELETE",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(204);
  expect(
    (
      await rt.request("/v1/journals", owner.cookie, "POST", {
        id,
        kind: "shared",
        title: "Resurrect",
      })
    ).status,
  ).toBe(409);
});

test("outsider_cannot_read_or_rename", async () => {
  const owner = await user(),
    outsider = await user(),
    id = await book(owner);
  expect((await rt.request(`/v1/journals/${id}`, outsider.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        outsider.cookie,
        "PATCH",
        { title: "Stolen" },
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        outsider.cookie,
        "DELETE",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(404);
  expect(
    (await rt.request(`/v1/journals/${id}/members`, outsider.cookie)).status,
  ).toBe(404);
});

test("owner_rename_and_delete_require_current_revision", async () => {
  const owner = await user(),
    id = await book(owner);
  expect(
    (
      await rt.request(`/v1/journals/${id}`, owner.cookie, "PATCH", {
        title: "New",
      })
    ).status,
  ).toBe(428);
  expect(
    (await rt.request(`/v1/journals/${id}`, owner.cookie, "DELETE")).status,
  ).toBe(428);
  const renamed = await rt.request(
    `/v1/journals/${id}`,
    owner.cookie,
    "PATCH",
    { title: "New" },
    { "If-Match": '"1"' },
  );
  expect(renamed.status).toBe(200);
  expect(renamed.headers.get("ETag")).toBe('"2"');
  expect(await renamed.json()).toMatchObject({ title: "New", revision: 2 });
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        owner.cookie,
        "PATCH",
        { title: "Stale" },
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(412);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        owner.cookie,
        "DELETE",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(412);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        owner.cookie,
        "DELETE",
        undefined,
        { "If-Match": '"2"' },
      )
    ).status,
  ).toBe(204);
  expect((await rt.request(`/v1/journals/${id}`, owner.cookie)).status).toBe(
    404,
  );
});

test("personal_book_rejects_members_even_via_sql", async () => {
  const owner = await user(),
    other = await user(),
    personal = await book(owner, "personal"),
    shared = await book(owner);
  await expect(member(personal, other)).rejects.toThrow();
  await member(shared, other);
  await expect(
    rt.db
      .prepare(
        "UPDATE journal_members SET journal_id=? WHERE journal_id=? AND user_id=?",
      )
      .bind(personal, shared, other.id)
      .run(),
  ).rejects.toThrow();
  await expect(member(shared, owner)).rejects.toThrow();
  await expect(
    rt.db
      .prepare("UPDATE journals SET kind='shared' WHERE id=?")
      .bind(personal)
      .run(),
  ).rejects.toThrow();
  await expect(
    rt.db
      .prepare("UPDATE journals SET owner_id=? WHERE id=?")
      .bind(other.id, shared)
      .run(),
  ).rejects.toThrow();
  expect(
    (
      await rt.request(
        `/v1/journals/${personal}/invites`,
        owner.cookie,
        "POST",
        { username: other.username },
      )
    ).status,
  ).toBe(403);
});

test("personal_unique_constraint_allows_new_book_only_after_deletion", async () => {
  const owner = await user(),
    id = await book(owner, "personal");
  await expect(
    rt.db
      .prepare(
        "INSERT INTO journals (id,kind,owner_id,title,revision,created_at,updated_at) VALUES (?,'personal',?,'Duplicate',1,1,1)",
      )
      .bind(crypto.randomUUID(), owner.id)
      .run(),
  ).rejects.toThrow();
  await rt.request(`/v1/journals/${id}`, owner.cookie, "DELETE", undefined, {
    "If-Match": '"1"',
  });
  expect(await book(owner, "personal")).not.toBe(id);
});

test("owner_cannot_leave", async () => {
  const owner = await user(),
    id = await book(owner);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${owner.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(403);
  expect((await rt.request(`/v1/journals/${id}`, owner.cookie)).status).toBe(
    200,
  );
});

test("member_cannot_invite_or_remove_another", async () => {
  const owner = await user(),
    first = await user(),
    second = await user(),
    id = await book(owner);
  await member(id, first);
  await member(id, second);
  expect(
    (
      await rt.request(`/v1/journals/${id}/invites`, first.cookie, "POST", {
        username: second.username,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${second.id}`,
        first.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        first.cookie,
        "PATCH",
        { title: "No" },
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}`,
        first.cookie,
        "DELETE",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(403);
  const view = await (
    await rt.request(`/v1/journals/${id}`, first.cookie)
  ).json<JournalView>();
  expect(view.capabilities).toMatchObject({
    canRename: false,
    canDelete: false,
    canInvite: false,
    canLeave: true,
  });
});

test("leaving_and_owner_removal_revoke_access_immediately", async () => {
  const owner = await user(),
    first = await user(),
    second = await user(),
    id = await book(owner);
  await member(id, first);
  await member(id, second);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${first.id}`,
        first.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect((await rt.request(`/v1/journals/${id}`, first.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${second.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect((await rt.request(`/v1/journals/${id}`, second.cookie)).status).toBe(
    404,
  );
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${second.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
});

test("book_member_invite_lists_are_bounded_and_cursor_stable", async () => {
  const owner = await user(),
    outsider = await user();
  const ids = [
    "10000000-0000-4000-8000-000000000001",
    "10000000-0000-4000-8000-000000000002",
    "10000000-0000-4000-8000-000000000003",
  ];
  for (const id of ids)
    await rt.db
      .prepare(
        "INSERT INTO journals (id,kind,owner_id,title,revision,created_at,updated_at) VALUES (?,'shared',?,'Page',1,100,100)",
      )
      .bind(id, owner.id)
      .run();
  await book(outsider);
  const first = await (
    await rt.request("/v1/journals?limit=2", owner.cookie)
  ).json<Page<JournalView>>();
  expect(first.items.map((item: { id: string }) => item.id)).toEqual([
    ids[2],
    ids[1],
  ]);
  const next = await (
    await rt.request(
      `/v1/journals?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`,
      owner.cookie,
    )
  ).json<Page<JournalView>>();
  expect(next.items.map((item: { id: string }) => item.id)).toEqual([ids[0]]);
  expect(next.nextCursor).toBeNull();
  expect(
    (
      await rt.request(
        `/v1/journals?cursor=${encodeURIComponent(first.nextCursor!)}`,
        outsider.cookie,
      )
    ).status,
  ).toBe(400);
  const people = await Promise.all([user(), user(), user()]);
  for (const person of people) await member(ids[0], person, 100);
  const memberPage = await (
    await rt.request(`/v1/journals/${ids[0]}/members?limit=2`, owner.cookie)
  ).json<MemberPage>();
  const lastPage = await (
    await rt.request(
      `/v1/journals/${ids[0]}/members?limit=2&cursor=${encodeURIComponent(memberPage.nextCursor!)}`,
      owner.cookie,
    )
  ).json<MemberPage>();
  expect(
    [...memberPage.items, ...lastPage.items].map(
      (item: { userId: string }) => item.userId,
    ),
  ).toEqual(
    people
      .map((p) => p.id)
      .sort()
      .reverse(),
  );
  expect(memberPage.owner).toEqual({
    userId: owner.id,
    name: owner.name,
  });
  expect(lastPage.nextCursor).toBeNull();
  expect(memberPage.items.every((item: object) => !("email" in item))).toBe(
    true,
  );
  expect(
    (
      await rt.request(
        `/v1/journals/${ids[1]}/members?cursor=${encodeURIComponent(memberPage.nextCursor!)}`,
        owner.cookie,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await rt.request(
        `/v1/journals/${ids[0]}/members?cursor=${encodeURIComponent(first.nextCursor!)}`,
        owner.cookie,
      )
    ).status,
  ).toBe(400);
});

test("closed_inputs_reject_authority_kind_changes_and_invalid_pagination", async () => {
  const owner = await user(),
    id = await book(owner);
  for (const body of [
    { title: "" },
    { title: "x".repeat(81) },
    { title: "Good", kind: "personal" },
    { title: "Good", ownerId: owner.id },
  ]) {
    expect(
      (
        await rt.request(`/v1/journals/${id}`, owner.cookie, "PATCH", body, {
          "If-Match": '"1"',
        })
      ).status,
    ).toBe(400);
  }
  for (const query of [
    "limit=0",
    "limit=51",
    "limit=1.5",
    "cursor=garbage",
    "unexpected=true",
  ]) {
    expect(
      (await rt.request(`/v1/journals?${query}`, owner.cookie)).status,
    ).toBe(400);
  }
  expect(
    (
      await rt.request("/v1/journals", owner.cookie, "POST", {
        id: crypto.randomUUID(),
        kind: "shared",
        title: "No",
        ownerId: owner.id,
      })
    ).status,
  ).toBe(400);
});

test("book_and_member_lists_default_to_twenty_and_cap_at_fifty", async () => {
  const owner = await user(),
    guest = await user(),
    foreign = await user();
  const ids = Array.from({ length: 52 }, () => crypto.randomUUID())
    .sort()
    .reverse();
  await rt.db.batch(
    ids.map((id) =>
      rt.db
        .prepare(
          "INSERT INTO journals (id,kind,owner_id,title,revision,created_at,updated_at) VALUES (?,'shared',?,'Bounded',1,100,100)",
        )
        .bind(id, owner.id),
    ),
  );
  await member(ids[0], guest);
  expect(
    (
      await (
        await rt.request("/v1/journals", owner.cookie)
      ).json<Page<JournalView>>()
    ).items,
  ).toHaveLength(20);
  const page = await (
    await rt.request("/v1/journals?limit=50", owner.cookie)
  ).json<Page<JournalView>>();
  expect(page.items.map((item: { id: string }) => item.id)).toEqual(
    ids.slice(0, 50),
  );
  const end = await (
    await rt.request(
      `/v1/journals?limit=50&cursor=${encodeURIComponent(page.nextCursor!)}`,
      owner.cookie,
    )
  ).json<Page<JournalView>>();
  expect(end.items.map((item: { id: string }) => item.id)).toEqual(
    ids.slice(50),
  );
  expect(end.nextCursor).toBeNull();
  expect(
    (
      await (
        await rt.request("/v1/journals", guest.cookie)
      ).json<Page<JournalView>>()
    ).items.map((item: { id: string }) => item.id),
  ).toEqual([ids[0]]);
  expect(
    await (await rt.request("/v1/journals", foreign.cookie)).json(),
  ).toEqual({ items: [], nextCursor: null });
  const people = [guest];
  for (let n = 0; n < 51; n++) people.push(await user());
  await rt.db.batch(
    people
      .slice(1)
      .map((person) =>
        rt.db
          .prepare(
            "INSERT INTO journal_members (journal_id,user_id,joined_at) VALUES (?,?,1)",
          )
          .bind(ids[0], person.id),
      ),
  );
  const ordered = people
    .map((person) => person.id)
    .sort()
    .reverse();
  expect(
    (
      await (
        await rt.request(`/v1/journals/${ids[0]}/members`, owner.cookie)
      ).json<MemberPage>()
    ).items,
  ).toHaveLength(20);
  const members = await (
    await rt.request(`/v1/journals/${ids[0]}/members?limit=50`, owner.cookie)
  ).json<MemberPage>();
  const last = await (
    await rt.request(
      `/v1/journals/${ids[0]}/members?limit=50&cursor=${encodeURIComponent(members.nextCursor!)}`,
      owner.cookie,
    )
  ).json<MemberPage>();
  expect(members.items.map((item: { userId: string }) => item.userId)).toEqual(
    ordered.slice(0, 50),
  );
  expect(last.items.map((item: { userId: string }) => item.userId)).toEqual(
    ordered.slice(50),
  );
  expect(last.nextCursor).toBeNull();
});

test("book_titles_count_unicode_characters_and_reject_empty_or_nul", async () => {
  const owner = await user(),
    id = crypto.randomUUID();
  expect(
    (
      await rt.request("/v1/journals", owner.cookie, "POST", {
        id,
        kind: "shared",
        title: "\u{1F331}".repeat(80),
      })
    ).status,
  ).toBe(201);
  for (const title of ["\u{1F331}".repeat(81), " \t\n ", "Title\0hidden"]) {
    expect(
      (
        await rt.request(
          `/v1/journals/${id}`,
          owner.cookie,
          "PATCH",
          { title },
          { "If-Match": '"1"' },
        )
      ).status,
    ).toBe(400);
  }
});

test("concurrent_renames_only_one_can_commit_the_same_revision", async () => {
  const owner = await user(),
    id = await book(owner);
  const responses = await Promise.all(
    ["First", "Second"].map((title) =>
      rt.request(
        `/v1/journals/${id}`,
        owner.cookie,
        "PATCH",
        { title },
        { "If-Match": '"1"' },
      ),
    ),
  );
  expect(responses.map((response) => response.status).sort()).toEqual([
    200, 412,
  ]);
  expect(
    await (await rt.request(`/v1/journals/${id}`, owner.cookie)).json(),
  ).toMatchObject({ revision: 2 });
});
