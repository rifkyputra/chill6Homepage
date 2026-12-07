import type { Page, PageInput, RequestContext } from "../env";
import { AppError, notFound } from "../http/errors";
import {
  journalView,
  pagination,
  pageResult,
  type CreateJournalInput,
  type CreatedInvite,
  type InviteView,
  type JournalCreation,
  type JournalView,
  type MemberView,
} from "./contracts";
import * as store from "./store";

export async function getJournal(
  ctx: RequestContext,
  id: string,
): Promise<JournalView> {
  const row = await store.findJournal(ctx, id);
  if (!row) notFound();
  return journalView(row, ctx.actor.userId);
}

export async function createJournal(
  ctx: RequestContext,
  input: CreateJournalInput,
): Promise<JournalCreation> {
  const inserted = await store.insertJournal(ctx, input);
  if (inserted)
    return { journal: journalView(inserted, ctx.actor.userId), created: true };
  const existing = await store.findCreateRetry(ctx, input);
  if (!existing) throw new AppError("ID_CONFLICT", 409, "ID tidak tersedia.");
  return { journal: journalView(existing, ctx.actor.userId), created: false };
}

export async function listJournals(
  ctx: RequestContext,
  input: PageInput,
): Promise<Page<JournalView>> {
  const window = pagination(input, "journals", ctx.actor.userId);
  const rows = await store.selectJournals(ctx, window);
  const hasMore = rows.length > window.limit;
  if (hasMore) rows.pop();
  const last = rows.at(-1);
  return pageResult(
    rows.map((row) => journalView(row, ctx.actor.userId)),
    window,
    last && { time: last.created_at, id: last.id },
    hasMore,
  );
}

async function requireOwner(
  ctx: RequestContext,
  id: string,
  shared = false,
): Promise<JournalView> {
  const journal = await getJournal(ctx, id);
  if (
    journal.ownerId !== ctx.actor.userId ||
    (shared && journal.kind !== "shared")
  )
    throw new AppError("FORBIDDEN", 403, "Tindakan tidak diizinkan.");
  return journal;
}

export async function renameJournal(
  ctx: RequestContext,
  id: string,
  title: string,
  expectedRevision: number,
): Promise<JournalView> {
  const changed = await store.updateJournal(ctx, id, title, expectedRevision);
  if (changed) return journalView(changed, ctx.actor.userId);
  await requireOwner(ctx, id);
  throw new AppError("REVISION_CONFLICT", 412, "Revisi telah berubah.");
}

export async function deleteJournal(
  ctx: RequestContext,
  id: string,
  expectedRevision: number,
): Promise<void> {
  if (await store.tombstoneJournal(ctx, id, expectedRevision)) return;
  await requireOwner(ctx, id);
  throw new AppError("REVISION_CONFLICT", 412, "Revisi telah berubah.");
}

export async function listMembers(
  ctx: RequestContext,
  id: string,
  input: PageInput,
): Promise<Page<MemberView> & { owner: MemberView }> {
  const window = pagination(input, "members", ctx.actor.userId, id);
  const owner = await store.selectOwner(ctx, id);
  if (!owner) notFound();
  const rows = await store.selectMembers(ctx, id, window);
  const hasMore = rows.length > window.limit;
  if (hasMore) rows.pop();
  const last = rows.at(-1);
  return {
    ...pageResult(
      rows.map((row) => ({ userId: row.user_id, name: row.name })),
      window,
      last && { time: last.joined_at, id: last.user_id },
      hasMore,
    ),
    owner,
  };
}

export async function removeMember(
  ctx: RequestContext,
  journalId: string,
  userId: string,
): Promise<void> {
  const journal = await getJournal(ctx, journalId);
  if (
    journal.kind !== "shared" ||
    userId === journal.ownerId ||
    (journal.ownerId !== ctx.actor.userId && userId !== ctx.actor.userId)
  ) {
    throw new AppError("FORBIDDEN", 403, "Tindakan tidak diizinkan.");
  }
  // A repeated owner removal is successful without recreating or touching contributions.
  await store.deleteMembership(ctx, journalId, userId);
}

async function tokenDigest(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createInvite(
  ctx: RequestContext,
  journalId: string,
  username: string,
): Promise<CreatedInvite> {
  await requireOwner(ctx, journalId, true);
  const id = crypto.randomUUID();
  const token = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const expiresAt = ctx.now + 7 * 24 * 60 * 60 * 1000;
  const inserted = await store.insertInvite(
    ctx,
    journalId,
    id,
    username,
    await tokenDigest(token),
    expiresAt,
  );
  if (!inserted) notFound();
  return { id, token, expiresAt };
}

export async function listInvites(
  ctx: RequestContext,
  journalId: string,
  input: PageInput,
): Promise<Page<InviteView>> {
  await requireOwner(ctx, journalId, true);
  const window = pagination(input, "invites", ctx.actor.userId, journalId);
  const rows = await store.selectInvites(ctx, journalId, window);
  const hasMore = rows.length > window.limit;
  if (hasMore) rows.pop();
  const last = rows.at(-1);
  return pageResult(
    rows.map((row) => ({
      id: row.id,
      username: row.invited_username,
      expiresAt: row.expires_at,
    })),
    window,
    last && { time: last.created_at, id: last.id },
    hasMore,
  );
}

export async function revokeInvite(
  ctx: RequestContext,
  journalId: string,
  inviteId: string,
): Promise<void> {
  await requireOwner(ctx, journalId, true);
  if (!(await store.markInviteRevoked(ctx, journalId, inviteId))) notFound();
}

export async function acceptInvite(
  ctx: RequestContext,
  token: string,
): Promise<JournalView> {
  const journalId = await store.consumeInvite(ctx, await tokenDigest(token));
  if (!journalId)
    throw new AppError("INVITE_UNAVAILABLE", 404, "Undangan tidak tersedia.");
  // Also proves the zero-insert outcome was an existing member or the book owner.
  return getJournal(ctx, journalId);
}
