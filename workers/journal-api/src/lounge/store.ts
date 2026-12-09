import type { RequestContext } from "../env";
import { LOUNGE_ACCESS } from "../db/access";

export interface GuestView {
  username: string;
  addedAt: number;
}
export interface VisitView {
  owner: string;
  updatedAt: number | null;
}

export async function selectGuests(ctx: RequestContext): Promise<GuestView[]> {
  const result = await ctx.db
    .prepare(
      "SELECT u.username,g.added_at AS addedAt FROM lounge_guests g JOIN user u ON u.id=g.guest_id WHERE g.owner_id=? ORDER BY g.added_at DESC,u.username LIMIT 50",
    )
    .bind(ctx.actor.userId)
    .all<GuestView>();
  return result.results;
}

/** Inserts only an existing, different account while the owner is below the cap. */
export async function insertGuest(
  ctx: RequestContext,
  username: string,
  cap: number,
): Promise<number | null> {
  const row = await ctx.db
    .prepare(
      "INSERT INTO lounge_guests (owner_id,guest_id,added_at) SELECT ?,u.id,? FROM user u WHERE u.username=? AND u.id<>? AND (SELECT count(*) FROM lounge_guests WHERE owner_id=?)<? ON CONFLICT (owner_id,guest_id) DO NOTHING RETURNING added_at",
    )
    .bind(
      ctx.actor.userId,
      ctx.now,
      username,
      ctx.actor.userId,
      ctx.actor.userId,
      cap,
    )
    .first<{ added_at: number }>();
  return row?.added_at ?? null;
}

export async function findGuestCandidate(
  ctx: RequestContext,
  username: string,
): Promise<{ id: string; added_at: number | null } | null> {
  return ctx.db
    .prepare(
      "SELECT u.id,g.added_at FROM user u LEFT JOIN lounge_guests g ON g.owner_id=? AND g.guest_id=u.id WHERE u.username=?",
    )
    .bind(ctx.actor.userId, username)
    .first<{ id: string; added_at: number | null }>();
}

/** Returns the account id for the room disconnect, whether or not a row was removed. */
export async function deleteGuest(
  ctx: RequestContext,
  username: string,
): Promise<string | null> {
  const user = await ctx.db
    .prepare("SELECT id FROM user WHERE username=?")
    .bind(username)
    .first<{ id: string }>();
  if (!user) return null;
  await ctx.db
    .prepare("DELETE FROM lounge_guests WHERE owner_id=? AND guest_id=?")
    .bind(ctx.actor.userId, user.id)
    .run();
  return user.id;
}

export async function selectVisits(ctx: RequestContext): Promise<VisitView[]> {
  const result = await ctx.db
    .prepare(
      "SELECT u.username AS owner,i.updated_at AS updatedAt FROM lounge_guests g JOIN user u ON u.id=g.owner_id LEFT JOIN lounge_islands i ON i.owner_id=g.owner_id WHERE g.guest_id=? ORDER BY g.added_at DESC,u.username LIMIT 100",
    )
    .bind(ctx.actor.userId)
    .all<VisitView>();
  return result.results;
}

export async function upsertIsland(
  ctx: RequestContext,
  byteSize: number,
): Promise<number> {
  const row = await ctx.db
    .prepare(
      "INSERT INTO lounge_islands (owner_id,byte_size,updated_at) VALUES (?,?,?) ON CONFLICT (owner_id) DO UPDATE SET byte_size=excluded.byte_size,updated_at=excluded.updated_at RETURNING updated_at",
    )
    .bind(ctx.actor.userId, byteSize, ctx.now)
    .first<{ updated_at: number }>();
  if (!row) throw new Error("Island metadata was not written");
  return row.updated_at;
}

/** The owner's id when the actor is that owner or one of their guests. */
export async function visibleOwner(
  ctx: RequestContext,
  owner: string,
): Promise<{ id: string; island: number } | null> {
  return ctx.db
    .prepare(
      `SELECT u.id,EXISTS (SELECT 1 FROM lounge_islands i WHERE i.owner_id=u.id) AS island FROM user u WHERE u.username=? AND ${LOUNGE_ACCESS}`,
    )
    .bind(owner, ctx.actor.userId, ctx.actor.userId)
    .first<{ id: string; island: number }>();
}

export async function isGuest(
  db: D1Database,
  ownerId: string,
  guestId: string,
): Promise<boolean> {
  return !!(await db
    .prepare("SELECT 1 AS ok FROM lounge_guests WHERE owner_id=? AND guest_id=?")
    .bind(ownerId, guestId)
    .first());
}
