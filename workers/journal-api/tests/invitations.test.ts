import { afterAll, beforeAll, expect, test } from "vitest";
import { runtime, type Runtime, type TestUser } from "./helpers/runtime";
import type { Page } from "../src/env";
import type { InviteView } from "../src/journals/contracts";
interface ErrorBody {
  error: { code: string };
}

let rt: Runtime;
beforeAll(async () => {
  rt = await runtime();
}, 30000);
afterAll(async () => {
  await rt.close();
});
const user = () => rt.user(crypto.randomUUID());
async function setup() {
  const owner = await user(),
    guest = await user(),
    id = crypto.randomUUID();
  expect(
    (
      await rt.request("/v1/journals", owner.cookie, "POST", {
        id,
        kind: "shared",
        title: "Together",
      })
    ).status,
  ).toBe(201);
  return { owner, guest, id };
}
interface Invite {
  id: string;
  token: string;
  expiresAt: number;
}
async function invite(
  owner: TestUser,
  journalId: string,
  username: string,
): Promise<Invite> {
  const response = await rt.request(
    `/v1/journals/${journalId}/invites`,
    owner.cookie,
    "POST",
    { username },
  );
  expect(response.status).toBe(201);
  return response.json();
}
async function accept(person: TestUser, token: string) {
  return rt.request("/v1/invites/accept", person.cookie, "POST", { token });
}
async function unavailable(response: Response) {
  expect(response.status).toBe(404);
  expect((await response.json<ErrorBody>()).error.code).toBe(
    "INVITE_UNAVAILABLE",
  );
}

test("wrong_username_and_expired_invite_are_unavailable", async () => {
  const { owner, guest, id } = await setup(),
    wrong = await user();
  const invitation = await invite(owner, id, guest.username);
  await unavailable(await accept(wrong, invitation.token));
  await rt.db
    .prepare("UPDATE journal_invites SET expires_at=? WHERE id=?")
    .bind(Date.now() - 1, invitation.id)
    .run();
  await unavailable(await accept(guest, invitation.token));
  await unavailable(await accept(guest, "a".repeat(64)));
  expect((await rt.request(`/v1/journals/${id}`, guest.cookie)).status).toBe(
    404,
  );
});

test("concurrent_accept_grants_one_membership", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
  const responses = await Promise.all([
    accept(guest, invitation.token),
    accept(guest, invitation.token),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
  expect(
    (
      await rt.db
        .prepare(
          "SELECT COUNT(*) AS n FROM journal_members WHERE journal_id=? AND user_id=?",
        )
        .bind(id, guest.id)
        .first<{ n: number }>()
    )?.n,
  ).toBe(1);
  expect(
    await rt.db
      .prepare("SELECT accepted_by FROM journal_invites WHERE id=?")
      .bind(invitation.id)
      .first(),
  ).toEqual({ accepted_by: guest.id });
});

test("revoked_invite_cannot_accept", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/invites/${invitation.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/invites/${invitation.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  await unavailable(await accept(guest, invitation.token));
});

test("consumed_invite_cannot_readd_removed_member", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
  expect((await accept(guest, invitation.token)).status).toBe(200);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${guest.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  await unavailable(await accept(guest, invitation.token));
  expect((await rt.request(`/v1/journals/${id}`, guest.cookie)).status).toBe(
    404,
  );
  const fresh = await invite(owner, id, guest.username);
  expect((await accept(guest, fresh.token)).status).toBe(200);
});

test("deleted_book_rejects_pending_invite", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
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
  await unavailable(await accept(guest, invitation.token));
  expect(
    await rt.db
      .prepare(
        "SELECT user_id FROM journal_members WHERE journal_id=? AND user_id=?",
      )
      .bind(id, guest.id)
      .first(),
  ).toBeNull();
});

test("already_member_acceptance_consumes_without_duplicate_and_revoke_preserves_membership", async () => {
  const { owner, guest, id } = await setup();
  const first = await invite(owner, id, guest.username),
    second = await invite(owner, id, guest.username);
  expect((await accept(guest, first.token)).status).toBe(200);
  expect((await accept(guest, second.token)).status).toBe(200);
  await unavailable(await accept(guest, second.token));
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/invites/${second.id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect((await rt.request(`/v1/journals/${id}`, guest.cookie)).status).toBe(
    200,
  );
  expect(
    (
      await rt.db
        .prepare(
          "SELECT COUNT(*) AS n FROM journal_members WHERE journal_id=? AND user_id=?",
        )
        .bind(id, guest.id)
        .first<{ n: number }>()
    )?.n,
  ).toBe(1);
});

test("owner_acceptance_consumes_without_creating_owner_membership", async () => {
  const { owner, id } = await setup(),
    invitation = await invite(owner, id, owner.username);
  expect((await accept(owner, invitation.token)).status).toBe(200);
  expect(
    await rt.db
      .prepare(
        "SELECT user_id FROM journal_members WHERE journal_id=? AND user_id=?",
      )
      .bind(id, owner.id)
      .first(),
  ).toBeNull();
  await unavailable(await accept(owner, invitation.token));
});

test("token_is_random_hash_only_and_target_username_is_canonical", async () => {
  const { owner, guest, id } = await setup();
  const first = await invite(owner, id, `  ${guest.username.toUpperCase()}  `),
    second = await invite(owner, id, guest.username);
  expect(first.token).toMatch(/^[a-f0-9]{64}$/);
  expect(first.token).not.toBe(second.token);
  const hash = [
    ...new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(first.token),
      ),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const row = await rt.db
    .prepare("SELECT * FROM journal_invites WHERE id=?")
    .bind(first.id)
    .first();
  expect(row).toMatchObject({
    token_hash: hash,
    invited_username: guest.username,
  });
  expect(JSON.stringify(row)).not.toContain(first.token);
  expect(first.expiresAt - Number(row?.created_at)).toBe(7 * 86400000);
  expect((await accept(guest, first.token)).status).toBe(200);
  expect((await rt.request(`/v1/journals/${id}/invites`, owner.cookie, "POST", { username: "unregistered_reader" })).status).toBe(404);
});

test("username_identity_accepts_without_verified_email_and_cannot_be_reassigned", async () => {
  const { owner, guest, id } = await setup();
  const invitation = await invite(owner, id, guest.username);
  expect(await rt.db.prepare("SELECT emailVerified FROM user WHERE id=?").bind(guest.id).first()).toEqual({ emailVerified: 0 });
  await expect(rt.db.prepare("UPDATE user SET username=? WHERE id=?").bind("stolen_identity", guest.id).run()).rejects.toThrow();
  await expect(rt.db.prepare("UPDATE user SET username=NULL WHERE id=?").bind(guest.id).run()).rejects.toThrow();
  expect((await accept(guest, invitation.token)).status).toBe(200);
  expect(await rt.db.prepare("SELECT user_id FROM journal_members WHERE journal_id=? AND user_id=?").bind(id, guest.id).first()).toEqual({ user_id: guest.id });
});

test("members_cannot_list_pending_invite_targets", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
  expect((await accept(guest, invitation.token)).status).toBe(200);
  const pending = await invite(owner, id, (await user()).username);
  expect(
    (await rt.request(`/v1/journals/${id}/invites`, guest.cookie)).status,
  ).toBe(403);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/invites/${pending.id}`,
        guest.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(403);
  const outsider = await user();
  expect(
    (await rt.request(`/v1/journals/${id}/invites`, outsider.cookie)).status,
  ).toBe(404);
});

test("invite_list_never_returns_token_or_hash_and_paginates_only_pending_book_records", async () => {
  const { owner, guest, id } = await setup();
  const invitations: Invite[] = [];
  for (let n = 0; n < 6; n++)
    invitations.push(await invite(owner, id, guest.username));
  await rt.db
    .prepare("UPDATE journal_invites SET created_at=100 WHERE journal_id=?")
    .bind(id)
    .run();
  await rt.db
    .prepare("UPDATE journal_invites SET expires_at=1 WHERE id=?")
    .bind(invitations[0].id)
    .run();
  await rt.request(
    `/v1/journals/${id}/invites/${invitations[1].id}`,
    owner.cookie,
    "DELETE",
  );
  await accept(guest, invitations[2].token);
  const other = await setup();
  await invite(other.owner, other.id, other.guest.username);
  const page = await (
    await rt.request(`/v1/journals/${id}/invites?limit=2`, owner.cookie)
  ).json<Page<InviteView>>();
  const next = await (
    await rt.request(
      `/v1/journals/${id}/invites?limit=2&cursor=${encodeURIComponent(page.nextCursor!)}`,
      owner.cookie,
    )
  ).json<Page<InviteView>>();
  const all = [...page.items, ...next.items];
  expect(all.map((item: { id: string }) => item.id)).toEqual(
    invitations
      .slice(3)
      .map((i) => i.id)
      .sort()
      .reverse(),
  );
  for (const item of all)
    expect(Object.keys(item).sort()).toEqual(["expiresAt", "id", "username"]);
  expect(next.nextCursor).toBeNull();
  expect(
    (await rt.request(`/v1/journals/${id}/invites?limit=51`, owner.cookie))
      .status,
  ).toBe(400);
  const secondId = crypto.randomUUID();
  await rt.request("/v1/journals", owner.cookie, "POST", {
    id: secondId,
    kind: "shared",
    title: "Other",
  });
  expect(
    (
      await rt.request(
        `/v1/journals/${secondId}/invites?cursor=${encodeURIComponent(page.nextCursor!)}`,
        owner.cookie,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await rt.request(
        `/v1/journals/${secondId}/invites/${invitations[3].id}`,
        owner.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(404);
});

test("personal_book_rejects_invites_even_via_sql", async () => {
  const { owner, guest, id } = await setup(),
    personal = crypto.randomUUID();
  await rt.request("/v1/journals", owner.cookie, "POST", {
    id: personal,
    kind: "personal",
    title: "Private",
  });
  await expect(
    rt.db
      .prepare(
        "INSERT INTO journal_invites (id,journal_id,invited_username,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        personal,
        guest.username,
        "a".repeat(64),
        Date.now() + 10000,
        Date.now(),
      )
      .run(),
  ).rejects.toThrow();
  const invitation = await invite(owner, id, guest.username);
  await expect(
    rt.db
      .prepare("UPDATE journal_invites SET journal_id=? WHERE id=?")
      .bind(personal, invitation.id)
      .run(),
  ).rejects.toThrow();
});

test("membership_constraint_failure_rolls_back_invite_consumption", async () => {
  const { owner, guest, id } = await setup(),
    invitation = await invite(owner, id, guest.username);
  await rt.db.exec(
    `CREATE TRIGGER reject_test_membership BEFORE INSERT ON journal_members WHEN NEW.journal_id='${id}' BEGIN SELECT RAISE(ABORT,'fixture membership failure'); END;`,
  );
  try {
    expect((await accept(guest, invitation.token)).status).toBe(500);
    expect(
      await rt.db
        .prepare(
          "SELECT accepted_at,accepted_by FROM journal_invites WHERE id=?",
        )
        .bind(invitation.id)
        .first(),
    ).toEqual({ accepted_at: null, accepted_by: null });
    expect(
      await rt.db
        .prepare(
          "SELECT user_id FROM journal_members WHERE journal_id=? AND user_id=?",
        )
        .bind(id, guest.id)
        .first(),
    ).toBeNull();
  } finally {
    await rt.db.exec("DROP TRIGGER reject_test_membership;");
  }
  expect((await accept(guest, invitation.token)).status).toBe(200);
});

test("invite_lists_default_to_twenty_and_cap_at_fifty", async () => {
  const { owner, id } = await setup();
  const ids = Array.from({ length: 52 }, () => crypto.randomUUID())
    .sort()
    .reverse();
  const expires = Date.now() + 86400000;
  await rt.db.batch(
    ids.map((inviteId, index) =>
      rt.db
        .prepare(
          "INSERT INTO journal_invites (id,journal_id,invited_username,token_hash,expires_at,created_at) VALUES (?,?,?,?,?,1)",
        )
        .bind(
          inviteId,
          id,
          "target@example.test",
          index.toString(16).padStart(64, "0"),
          expires,
        ),
    ),
  );
  expect(
    (
      await (
        await rt.request(`/v1/journals/${id}/invites`, owner.cookie)
      ).json<Page<InviteView>>()
    ).items,
  ).toHaveLength(20);
  const page = await (
    await rt.request(`/v1/journals/${id}/invites?limit=50`, owner.cookie)
  ).json<Page<InviteView>>();
  const next = await (
    await rt.request(
      `/v1/journals/${id}/invites?limit=50&cursor=${encodeURIComponent(page.nextCursor!)}`,
      owner.cookie,
    )
  ).json<Page<InviteView>>();
  expect(page.items.map((item: { id: string }) => item.id)).toEqual(
    ids.slice(0, 50),
  );
  expect(next.items.map((item: { id: string }) => item.id)).toEqual(
    ids.slice(50),
  );
  expect(next.nextCursor).toBeNull();
});

test("invitation_inputs_cannot_assign_membership_or_acceptance_identity", async () => {
  const { owner, guest, id } = await setup();
  for (const body of [
    { username: "not@a_username" },
    { username: guest.username, role: "owner" },
    { username: guest.username, expiresAt: Date.now() + 1000000000 },
  ]) {
    expect(
      (
        await rt.request(
          `/v1/journals/${id}/invites`,
          owner.cookie,
          "POST",
          body,
        )
      ).status,
    ).toBe(400);
  }
  const invitation = await invite(owner, id, guest.username);
  expect(
    (
      await rt.request("/v1/invites/accept", guest.cookie, "POST", {
        token: invitation.token,
        userId: owner.id,
      })
    ).status,
  ).toBe(400);
  expect((await accept(guest, invitation.token)).status).toBe(200);
});

test("joining_exposes_published_history_and_leaving_retains_attributed_contributions", async () => {
  const { owner, guest, id } = await setup();
  const document = {
    schemaVersion: 1,
    style: { paper: "plain", font: "sans" },
    blocks: [{ type: "paragraph", text: "A shared memory" }],
  };
  const historical = crypto.randomUUID(),
    contribution = crypto.randomUUID();
  expect(
    (
      await rt.request(`/v1/journals/${id}/entries`, owner.cookie, "POST", {
        id: historical,
        title: "Before joining",
        entryDate: "2026-12-04",
        timezone: "UTC",
        document,
      })
    ).status,
  ).toBe(201);
  expect(
    (
      await rt.request(
        `/v1/entries/${historical}/publish`,
        owner.cookie,
        "POST",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(200);
  const invitation = await invite(owner, id, guest.username);
  expect((await accept(guest, invitation.token)).status).toBe(200);
  expect(
    (await rt.request(`/v1/entries/${historical}`, guest.cookie)).status,
  ).toBe(200);
  expect(
    (
      await rt.request(`/v1/journals/${id}/entries`, guest.cookie, "POST", {
        id: contribution,
        title: "My contribution",
        entryDate: "2026-12-04",
        timezone: "UTC",
        document,
      })
    ).status,
  ).toBe(201);
  expect(
    (await rt.request(`/v1/entries/${contribution}`, owner.cookie)).status,
  ).toBe(404);
  expect(
    (
      await rt.request(
        `/v1/entries/${contribution}/publish`,
        guest.cookie,
        "POST",
        undefined,
        { "If-Match": '"1"' },
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await rt.request(
        `/v1/journals/${id}/members/${guest.id}`,
        guest.cookie,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  expect(
    (await rt.request(`/v1/entries/${contribution}`, guest.cookie)).status,
  ).toBe(404);
  const retained = await rt.request(
    `/v1/entries/${contribution}`,
    owner.cookie,
  );
  expect(retained.status).toBe(200);
  expect(await retained.json()).toMatchObject({
    id: contribution,
    authorId: guest.id,
    state: "published",
  });
  await unavailable(await accept(guest, invitation.token));
  const rejoin = await invite(owner, id, guest.username);
  expect((await accept(guest, rejoin.token)).status).toBe(200);
  expect(
    (await rt.request(`/v1/entries/${contribution}`, guest.cookie)).status,
  ).toBe(200);
});
