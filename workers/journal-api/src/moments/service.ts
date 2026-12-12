import type { RequestContext } from "../env";
import { AppError, invalid } from "../http/errors";
import { jakartaDate } from "./day";
import { MOMENT_LIFE_MS, type MomentView } from "./types";

export async function saveToday(ctx: RequestContext, input: { text: string | null; mediaId: string | null }): Promise<{ moment: MomentView; created: boolean }> {
  const text = input.text?.trim() || null;
  if ((text === null && input.mediaId === null) || (text !== null && Array.from(text).length > 140)) invalid();

  const id = crypto.randomUUID();
  // Jakarta has no daylight-saving transitions: these bounds describe its civil date.
  const start = Date.parse(`${jakartaDate(ctx.now)}T00:00:00+07:00`);
  // Select-or-insert is one SQL statement so concurrent saves cannot create two today's rows.
  // On replacement only content/updated_at change; the original lifetime never slides.
  const moment = await ctx.db.prepare(
    `INSERT INTO moments (id,owner_id,text,media_id,created_at,updated_at,expires_at)
     SELECT COALESCE((SELECT id FROM moments WHERE owner_id=? AND expires_at>?
       AND created_at>=? AND created_at<? ORDER BY created_at DESC,id DESC LIMIT 1),?),?,?,?,?,?,?
     WHERE (? IS NULL OR EXISTS (SELECT 1 FROM moment_media
       WHERE id=? AND owner_id=? AND state='ready' AND expires_at>?))
     ON CONFLICT(id) DO UPDATE SET text=excluded.text,media_id=excluded.media_id,updated_at=excluded.updated_at
       WHERE moments.owner_id=?
     RETURNING id,created_at AS createdAt,expires_at AS expiresAt,text,media_id AS mediaId`,
  ).bind(
    ctx.actor.userId, ctx.now, start, start + 86400000, id,
    ctx.actor.userId, text, input.mediaId, ctx.now, ctx.now, ctx.now + MOMENT_LIFE_MS,
    input.mediaId, input.mediaId, ctx.actor.userId, ctx.now, ctx.actor.userId,
  ).first<MomentView>();
  if (!moment) throw new AppError("MEDIA_NOT_READY", 409, "Foto belum siap.");
  return { moment, created: moment.id === id };
}

export async function deleteMoment(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.prepare("DELETE FROM moments WHERE id=? AND owner_id=?")
    .bind(id, ctx.actor.userId).run();
}

export async function listOwn(ctx: RequestContext): Promise<MomentView[]> {
  const { results } = await ctx.db.prepare(
    `SELECT id,created_at AS createdAt,expires_at AS expiresAt,text,media_id AS mediaId
     FROM moments WHERE owner_id=? AND expires_at>? ORDER BY created_at,id`,
  ).bind(ctx.actor.userId, ctx.now).all<MomentView>();
  return results;
}
