import type { RequestContext } from "../env";
import { ENTRY_ACCESS } from "../db/access";

export interface MediaRow {
  id: string;
  entry_id: string;
  uploader_id: string;
  object_key: string;
  state: "uploading" | "ready" | "deleting";
  mime: string | null;
  byte_size: number | null;
  created_at: number;
  expires_at: number;
  upload_started_at: number | null;
}
export interface VisibleAsset extends MediaRow {
  author_id: string;
  referenced: number;
}

// The same saved-document predicate gates reads, deletion and cleanup claims.
// Callers bind aliases e (entry), m (asset); incoming documents are checked by entries.
export const MEDIA_REFERENCED = `EXISTS (SELECT 1 FROM json_each(e.document_json,'$.blocks') block WHERE json_extract(block.value,'$.type')='image' AND json_extract(block.value,'$.assetId')=m.id)`;
const AUTHOR_ACCESS = `EXISTS (SELECT 1 FROM entries e JOIN journals j ON j.id=e.journal_id WHERE e.id=media_assets.entry_id AND ${ENTRY_ACCESS} AND e.author_id=?)`;

export async function visibleEntry(
  ctx: RequestContext,
  id: string,
): Promise<{ author_id: string } | null> {
  return ctx.db
    .prepare(
      `SELECT e.author_id FROM entries e JOIN journals j ON j.id=e.journal_id WHERE e.id=? AND ${ENTRY_ACCESS}`,
    )
    .bind(id, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId)
    .first<{ author_id: string }>();
}
export async function visibleAsset(
  ctx: RequestContext,
  id: string,
): Promise<VisibleAsset | null> {
  return ctx.db
    .prepare(
      `SELECT m.*, e.author_id, ${MEDIA_REFERENCED} AS referenced FROM media_assets m JOIN entries e ON e.id=m.entry_id JOIN journals j ON j.id=e.journal_id WHERE m.id=? AND ${ENTRY_ACCESS}`,
    )
    .bind(id, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId)
    .first<VisibleAsset>();
}
export async function readableAsset(
  ctx: RequestContext,
  id: string,
): Promise<MediaRow | null> {
  return ctx.db
    .prepare(
      `SELECT m.* FROM media_assets m JOIN entries e ON e.id=m.entry_id JOIN journals j ON j.id=e.journal_id WHERE m.id=? AND m.state='ready' AND ${ENTRY_ACCESS} AND (${MEDIA_REFERENCED} OR (m.uploader_id=? AND e.author_id=?))`,
    )
    .bind(
      id,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .first<MediaRow>();
}
export async function insertReservation(
  ctx: RequestContext,
  entryId: string,
  id: string,
  key: string,
  expiresAt: number,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      `INSERT INTO media_assets(id,entry_id,uploader_id,object_key,state,created_at,expires_at) SELECT ?,e.id,?,?,'uploading',?,? FROM entries e JOIN journals j ON j.id=e.journal_id WHERE e.id=? AND ${ENTRY_ACCESS} AND e.author_id=? AND (SELECT count(*) FROM media_assets WHERE entry_id=e.id)<20`,
    )
    .bind(
      id,
      ctx.actor.userId,
      key,
      ctx.now,
      expiresAt,
      entryId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .run();
  return result.meta.changes === 1;
}
export async function claimUpload(
  ctx: RequestContext,
  id: string,
): Promise<MediaRow | null> {
  return ctx.db
    .prepare(
      `UPDATE media_assets SET upload_started_at=? WHERE id=? AND state='uploading' AND upload_started_at IS NULL AND expires_at>? AND uploader_id=? AND ${AUTHOR_ACCESS} RETURNING *`,
    )
    .bind(
      ctx.now,
      id,
      ctx.now,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .first<MediaRow>();
}
export async function finishUpload(
  ctx: RequestContext,
  id: string,
  claimTime: number,
  mime: string,
  bytes: number,
  now: number,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      `UPDATE media_assets SET state='ready',mime=?,byte_size=?,expires_at=?,upload_started_at=NULL WHERE id=? AND state='uploading' AND upload_started_at=? AND expires_at>? AND uploader_id=? AND ${AUTHOR_ACCESS}`,
    )
    .bind(
      mime,
      bytes,
      now + 86400000,
      id,
      claimTime,
      now,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .run();
  return result.meta.changes === 1;
}
export async function abandonUpload(
  ctx: RequestContext,
  id: string,
  claimTime: number,
  now: number,
): Promise<void> {
  // Only this upload's settled writer may clear its marker. Cleanup never clears it.
  // An interrupted writer retains a deleting tombstone: time passing cannot fence R2.
  await ctx.db
    .prepare(
      "UPDATE media_assets SET state='deleting',expires_at=?,upload_started_at=NULL WHERE id=? AND state IN ('uploading','deleting') AND upload_started_at=?",
    )
    .bind(now, id, claimTime)
    .run();
}
export async function markUnusedDeleting(
  ctx: RequestContext,
  id: string,
): Promise<boolean> {
  const result = await ctx.db
    .prepare(
      `UPDATE media_assets AS m SET state='deleting',expires_at=? WHERE m.id=? AND EXISTS (SELECT 1 FROM entries e JOIN journals j ON j.id=e.journal_id WHERE e.id=m.entry_id AND ${ENTRY_ACCESS} AND e.author_id=? AND NOT ${MEDIA_REFERENCED})`,
    )
    .bind(
      ctx.now,
      id,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
      ctx.actor.userId,
    )
    .run();
  return result.meta.changes === 1;
}
