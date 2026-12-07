import type { RequestContext } from "../env";
import { JOURNAL_ACCESS } from "../db/access";
import type {
  CreateJournalInput,
  InviteRow,
  JournalRow,
  MemberRow,
  Window,
} from "./contracts";

const journalColumns =
  "j.id,j.kind,j.owner_id,j.title,j.revision,j.created_at,j.deleted_at";

export async function findJournal(
  ctx: RequestContext,
  id: string,
): Promise<JournalRow | null> {
  return ctx.db
    .prepare(
      `SELECT ${journalColumns} FROM journals j WHERE j.id=? AND ${JOURNAL_ACCESS}`,
    )
    .bind(id, ctx.actor.userId, ctx.actor.userId)
    .first<JournalRow>();
}

export async function insertJournal(
  ctx: RequestContext,
  input: CreateJournalInput,
): Promise<JournalRow | null> {
  return ctx.db
    .prepare(
      "INSERT INTO journals (id,kind,owner_id,title,revision,created_at,updated_at) VALUES (?,?,?,?,1,?,?) ON CONFLICT DO NOTHING RETURNING id,kind,owner_id,title,revision,created_at,deleted_at",
    )
    .bind(input.id, input.kind, ctx.actor.userId, input.title, ctx.now, ctx.now)
    .first<JournalRow>();
}

export async function findCreateRetry(
  ctx: RequestContext,
  input: CreateJournalInput,
): Promise<JournalRow | null> {
  // An occupied proposed ID takes precedence over the personal-book singleton fallback.
  const occupied = await ctx.db
    .prepare(
      "SELECT id,kind,owner_id,title,revision,created_at,deleted_at FROM journals WHERE id=?",
    )
    .bind(input.id)
    .first<JournalRow>();
  if (occupied)
    return occupied.owner_id === ctx.actor.userId &&
      occupied.kind === input.kind &&
      occupied.deleted_at === null
      ? occupied
      : null;
  if (input.kind !== "personal") return null;
  return ctx.db
    .prepare(
      "SELECT id,kind,owner_id,title,revision,created_at,deleted_at FROM journals WHERE owner_id=? AND kind='personal' AND deleted_at IS NULL LIMIT 1",
    )
    .bind(ctx.actor.userId)
    .first<JournalRow>();
}

export async function selectJournals(
  ctx: RequestContext,
  window: Window,
): Promise<JournalRow[]> {
  const result = await ctx.db
    .prepare(
      `SELECT ${journalColumns} FROM journals j WHERE j.id IN (SELECT id FROM journals WHERE owner_id=? AND deleted_at IS NULL UNION SELECT journal_id FROM journal_members WHERE user_id=?) AND ${JOURNAL_ACCESS} AND (? IS NULL OR (j.created_at,j.id)<(?,?)) ORDER BY j.created_at DESC,j.id DESC LIMIT ?`,
    )
    .bind(
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      window.cursor?.time ?? null,
      window.cursor?.time ?? null,
      window.cursor?.id ?? null,
      window.limit + 1,
    )
    .all<JournalRow>();
  return result.results;
}

export async function updateJournal(
  ctx: RequestContext,
  id: string,
  title: string,
  expectedRevision: number,
): Promise<JournalRow | null> {
  return ctx.db
    .prepare(
      "UPDATE journals SET title=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND deleted_at IS NULL AND revision=? RETURNING id,kind,owner_id,title,revision,created_at,deleted_at",
    )
    .bind(title, ctx.now, id, ctx.actor.userId, expectedRevision)
    .first<JournalRow>();
}

export async function tombstoneJournal(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      "UPDATE journals SET deleted_at=?,updated_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND deleted_at IS NULL AND revision=?",
    )
    .bind(ctx.now, ctx.now, id, ctx.actor.userId, expectedRevision)
    .run();
  return result.meta.changes === 1;
}

export async function selectMembers(
  ctx: RequestContext,
  journalId: string,
  window: Window,
): Promise<MemberRow[]> {
  const result = await ctx.db
    .prepare(
      `SELECT m.user_id,u.name,m.joined_at FROM journal_members m JOIN journals j ON j.id=m.journal_id JOIN user u ON u.id=m.user_id WHERE j.id=? AND ${JOURNAL_ACCESS} AND (? IS NULL OR (m.joined_at,m.user_id)<(?,?)) ORDER BY m.joined_at DESC,m.user_id DESC LIMIT ?`,
    )
    .bind(
      journalId,
      ctx.actor.userId,
      ctx.actor.userId,
      window.cursor?.time ?? null,
      window.cursor?.time ?? null,
      window.cursor?.id ?? null,
      window.limit + 1,
    )
    .all<MemberRow>();
  return result.results;
}

export async function selectOwner(
  ctx: RequestContext,
  journalId: string,
): Promise<{ userId: string; name: string } | null> {
  return ctx.db
    .prepare(
      `SELECT u.id AS userId,u.name FROM journals j JOIN user u ON u.id=j.owner_id WHERE j.id=? AND ${JOURNAL_ACCESS}`,
    )
    .bind(journalId, ctx.actor.userId, ctx.actor.userId)
    .first<{ userId: string; name: string }>();
}

export async function deleteMembership(
  ctx: RequestContext,
  journalId: string,
  userId: string,
): Promise<void> {
  await ctx.db
    .prepare(
      "DELETE FROM journal_members WHERE journal_id=? AND user_id=? AND EXISTS (SELECT 1 FROM journals j WHERE j.id=journal_members.journal_id AND j.deleted_at IS NULL AND j.kind='shared' AND j.owner_id<>? AND (j.owner_id=? OR journal_members.user_id=?))",
    )
    .bind(journalId, userId, userId, ctx.actor.userId, ctx.actor.userId)
    .run();
}

export async function insertInvite(
  ctx: RequestContext,
  journalId: string,
  id: string,
  username: string,
  tokenHash: string,
  expiresAt: number,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      "INSERT INTO journal_invites (id,journal_id,invited_username,token_hash,expires_at,created_at) SELECT ?,j.id,?,?,?,? FROM journals j WHERE j.id=? AND j.owner_id=? AND j.kind='shared' AND j.deleted_at IS NULL AND EXISTS (SELECT 1 FROM user u WHERE u.username=?)",
    )
    .bind(id, username, tokenHash, expiresAt, ctx.now, journalId, ctx.actor.userId, username)
    .run();
  return result.meta.changes === 1;
}

export async function selectInvites(
  ctx: RequestContext,
  journalId: string,
  window: Window,
): Promise<InviteRow[]> {
  const result = await ctx.db
    .prepare(
      "SELECT i.id,i.invited_username,i.expires_at,i.created_at FROM journal_invites i JOIN journals j ON j.id=i.journal_id WHERE j.id=? AND j.owner_id=? AND j.deleted_at IS NULL AND i.revoked_at IS NULL AND i.accepted_at IS NULL AND i.expires_at>? AND (? IS NULL OR (i.created_at,i.id)<(?,?)) ORDER BY i.created_at DESC,i.id DESC LIMIT ?",
    )
    .bind(
      journalId,
      ctx.actor.userId,
      ctx.now,
      window.cursor?.time ?? null,
      window.cursor?.time ?? null,
      window.cursor?.id ?? null,
      window.limit + 1,
    )
    .all<InviteRow>();
  return result.results;
}

export async function markInviteRevoked(
  ctx: RequestContext,
  journalId: string,
  inviteId: string,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      "UPDATE journal_invites SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND journal_id=? AND EXISTS (SELECT 1 FROM journals j WHERE j.id=journal_invites.journal_id AND j.owner_id=? AND j.deleted_at IS NULL)",
    )
    .bind(ctx.now, inviteId, journalId, ctx.actor.userId)
    .run();
  return result.meta.changes === 1;
}

export async function consumeInvite(
  ctx: RequestContext,
  tokenHash: string,
): Promise<string | null> {
  const results = await ctx.db.batch<{ journal_id: string }>([
    ctx.db
      .prepare(
        "UPDATE journal_invites SET accepted_at=?,accepted_by=? WHERE token_hash=? AND invited_username=? AND expires_at>? AND revoked_at IS NULL AND accepted_at IS NULL AND EXISTS (SELECT 1 FROM user u WHERE u.id=? AND u.username=journal_invites.invited_username) AND EXISTS (SELECT 1 FROM journals j WHERE j.id=journal_invites.journal_id AND j.kind='shared' AND j.deleted_at IS NULL) RETURNING journal_id",
      )
      .bind(
        ctx.now,
        ctx.actor.userId,
        tokenHash,
        ctx.actor.username,
        ctx.now,
        ctx.actor.userId,
      ),
    // Must immediately follow the consume UPDATE: zero rows is not a batch failure.
    ctx.db
      .prepare(
        "INSERT INTO journal_members (journal_id,user_id,joined_at) SELECT i.journal_id,?,? FROM journal_invites i JOIN journals j ON j.id=i.journal_id WHERE changes()=1 AND i.token_hash=? AND i.accepted_by=? AND i.accepted_at=? AND j.kind='shared' AND j.deleted_at IS NULL AND j.owner_id<>? ON CONFLICT (journal_id,user_id) DO NOTHING",
      )
      .bind(
        ctx.actor.userId,
        ctx.now,
        tokenHash,
        ctx.actor.userId,
        ctx.now,
        ctx.actor.userId,
      ),
  ]);
  if (results[0].meta.changes !== 1) {
    if (results[1].meta.changes !== 0)
      throw new Error("Invite batch guard failed");
    return null;
  }
  if (results[1].meta.changes !== 0 && results[1].meta.changes !== 1)
    throw new Error("Unexpected invite membership count");
  const accepted = results[0].results[0];
  if (!accepted) throw new Error("Missing accepted invite result");
  return accepted.journal_id;
}
