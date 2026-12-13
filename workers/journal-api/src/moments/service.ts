import type { RequestContext } from "../env";
import { MOMENT_ACCESS } from "../db/access";
import { AppError, invalid, notFound } from "../http/errors";
import { jakartaDate } from "./day";
import { MOMENT_LIFE_MS, type MomentView } from "./types";

export async function createStory(
  ctx: RequestContext,
  input: Pick<MomentView, "text" | "mediaId"> & Partial<Pick<MomentView, "sticker" | "background">>,
): Promise<{ moment: MomentView; updatedAt: number }> {
  const text = input.text?.trim() || null;
  if ((text === null && input.mediaId === null) || (text !== null && Array.from(text).length > 140)) invalid();

  const id = crypto.randomUUID();
  // Jakarta has no daylight-saving transitions: these bounds describe its civil date.
  const start = Date.parse(`${jakartaDate(ctx.now)}T00:00:00+07:00`);
  // Count and insert in one statement: concurrent requests cannot take the same slot.
  // The batch also classifies unavailable media from the same transaction snapshot.
  const [media, saved] = await ctx.db.batch([
    ctx.db.prepare(
      `SELECT (? IS NULL OR EXISTS (SELECT 1 FROM moment_media
       WHERE id=? AND owner_id=? AND state='ready' AND expires_at>?)) AS ready`,
    ).bind(input.mediaId, input.mediaId, ctx.actor.userId, ctx.now),
    ctx.db.prepare(
      `INSERT INTO moments (id,owner_id,text,media_id,created_at,updated_at,expires_at,sticker,background)
       SELECT ?,?,?,?,?,?,?,?,?
       WHERE (SELECT count(*) FROM moments WHERE owner_id=? AND created_at>=? AND created_at<?)<6
       AND (? IS NULL OR EXISTS (SELECT 1 FROM moment_media
         WHERE id=? AND owner_id=? AND state='ready' AND expires_at>?))
       RETURNING id,created_at AS createdAt,expires_at AS expiresAt,text,media_id AS mediaId,
         sticker,background,updated_at AS updatedAt`,
    ).bind(
      id, ctx.actor.userId, text, input.mediaId, ctx.now, ctx.now, ctx.now + MOMENT_LIFE_MS,
      input.sticker ?? null, input.background ?? null,
      ctx.actor.userId, start, start + 86400000,
      input.mediaId, input.mediaId, ctx.actor.userId, ctx.now,
    ),
  ]);
  const readiness = media.results[0] as { ready: number } | undefined;
  if (readiness?.ready !== 1) throw new AppError("MEDIA_NOT_READY", 409, "Foto belum siap.");
  const row = saved.results[0] as (MomentView & { updatedAt: number }) | undefined;
  if (!row) throw new AppError("STORY_LIMIT", 409, "Maksimal 6 Story per hari. Hapus Story hari ini untuk menambah yang baru.");
  const { updatedAt, ...moment } = row;
  return { moment, updatedAt };
}

export async function deleteMoment(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.prepare("DELETE FROM moments WHERE id=? AND owner_id=?")
    .bind(id, ctx.actor.userId).run();
}

export async function listOwn(ctx: RequestContext): Promise<MomentView[]> {
  return listForOwner(ctx, ctx.actor.userId);
}

async function listForOwner(ctx: RequestContext, ownerId: string): Promise<MomentView[]> {
  const { results } = await ctx.db.prepare(
    `SELECT m.id,m.created_at AS createdAt,m.expires_at AS expiresAt,m.text,m.media_id AS mediaId,m.sticker,m.background
     FROM moments m WHERE m.owner_id=? AND m.expires_at>? AND ${MOMENT_ACCESS} ORDER BY m.created_at,m.id`,
  ).bind(ownerId, ctx.now, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId, ctx.now).all<MomentView>();
  // An empty island and revoked access both yield no rows; classify from fresh access.
  if (results.length === 0) await requireMomentRead(ctx, ownerId);
  return results;
}

export async function requireMomentRead(ctx: RequestContext, ownerId: string): Promise<void> {
  if (ownerId === ctx.actor.userId) return;
  const guest = await ctx.db.prepare(
    `SELECT 1 FROM (SELECT g.guest_id FROM lounge_guests g JOIN user u ON u.id=g.guest_id
     WHERE g.owner_id=? ORDER BY g.added_at DESC,u.username ASC LIMIT 5) WHERE guest_id=?`,
  ).bind(ownerId, ctx.actor.userId).first();
  if (!guest) notFound();
  const living = await ctx.db.prepare("SELECT 1 FROM moments WHERE owner_id=? AND expires_at>? LIMIT 1")
    .bind(ctx.actor.userId, ctx.now).first();
  if (!living) throw new AppError("MOMENT_WINDOW", 403, "Buat Story yang masih aktif untuk melihat Story pulau.");
}

export async function listIsland(ctx: RequestContext, ownerUsername: string): Promise<MomentView[]> {
  const owner = await ctx.db.prepare("SELECT id FROM user WHERE username=?")
    .bind(ownerUsername).first<{ id: string }>();
  if (!owner) notFound();
  await requireMomentRead(ctx, owner.id);
  return listForOwner(ctx, owner.id);
}

export async function momentGuests(db: D1Database, ownerId: string): Promise<{ id: string; username: string }[]> {
  const { results } = await db.prepare(
    `SELECT u.id,u.username FROM lounge_guests g JOIN user u ON u.id=g.guest_id
     WHERE g.owner_id=? ORDER BY g.added_at DESC,u.username ASC LIMIT 5`,
  ).bind(ownerId).all<{ id: string; username: string }>();
  return results;
}
