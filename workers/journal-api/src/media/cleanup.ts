import type { Env } from "../env";
import { MEDIA_REFERENCED, type MediaRow } from "./store";

// A one-minute retry delay also moves retained/error rows behind older candidates.
// Without rotation, 100 interrupted uploads could starve every later deletion.
const RETRY_DELAY = 60000;
const EXPIRED_OR_DELETED = `(e.deleted_at IS NOT NULL OR j.deleted_at IS NOT NULL OR (m.expires_at<=? AND (m.state='uploading' OR (m.state='ready' AND NOT ${MEDIA_REFERENCED}))))`;

export async function cleanupMedia(
  env: Env,
  now: number,
  limit = 100,
): Promise<{ deleted: number; remaining: boolean }> {
  const boundedLimit = Number.isFinite(limit)
    ? Math.min(100, Math.max(1, Math.floor(limit)))
    : 100;
  // One writer statement performs selection and the state transition. Entry saves
  // require ready state in their own write, so exactly one side wins attachment.
  const claimed = await env.DB.prepare(
    `UPDATE media_assets SET state='deleting',expires_at=? WHERE id IN (SELECT m.id FROM media_assets m JOIN entries e ON e.id=m.entry_id JOIN journals j ON j.id=e.journal_id WHERE (m.state='deleting' AND m.expires_at<=?) OR (m.state!='deleting' AND ${EXPIRED_OR_DELETED}) ORDER BY m.expires_at,m.id LIMIT ?) RETURNING *`,
  )
    .bind(now + RETRY_DELAY, now, now, boundedLimit)
    .all<MediaRow>();
  let deleted = 0;
  for (const asset of claimed.results) {
    try {
      await env.MEDIA.delete(asset.object_key);
    } catch {
      // Keep the key and deleting state durably for the next bounded invocation.
      continue;
    }
    // Crucially use the marker observed when claiming, not only its current value:
    // a PUT could complete after the delete above, then clear its marker. Removing
    // metadata in that race would lose the late object. The next pass deletes again.
    // An uploader that dies without settling retains a tracked tombstone indefinitely;
    // elapsed time alone cannot prove an in-flight R2 write is fenced out.
    if (asset.upload_started_at !== null) continue;
    const result = await env.DB.prepare(
      "DELETE FROM media_assets WHERE id=? AND state='deleting' AND upload_started_at IS NULL",
    )
      .bind(asset.id)
      .run();
    deleted += result.meta.changes;
  }
  // Objects always precede metadata. Each additional table purge is bounded too;
  // a very large shared book is reclaimed across invocations, never one huge batch.
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM entries WHERE id IN (SELECT e.id FROM entries e JOIN journals j ON j.id=e.journal_id WHERE (e.deleted_at IS NOT NULL OR j.deleted_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM media_assets m WHERE m.entry_id=e.id) LIMIT ?)",
    ).bind(boundedLimit),
    env.DB.prepare(
      "DELETE FROM journal_invites WHERE id IN (SELECT i.id FROM journal_invites i JOIN journals j ON j.id=i.journal_id WHERE j.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.journal_id=j.id) LIMIT ?)",
    ).bind(boundedLimit),
    env.DB.prepare(
      "DELETE FROM journal_members WHERE (journal_id,user_id) IN (SELECT jm.journal_id,jm.user_id FROM journal_members jm JOIN journals j ON j.id=jm.journal_id WHERE j.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.journal_id=j.id) LIMIT ?)",
    ).bind(boundedLimit),
    env.DB.prepare(
      "DELETE FROM journals WHERE id IN (SELECT j.id FROM journals j WHERE j.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.journal_id=j.id) AND NOT EXISTS (SELECT 1 FROM journal_members jm WHERE jm.journal_id=j.id) AND NOT EXISTS (SELECT 1 FROM journal_invites i WHERE i.journal_id=j.id) LIMIT ?)",
    ).bind(boundedLimit),
  ]);
  const remaining = await env.DB.prepare(
    `SELECT (EXISTS (SELECT 1 FROM media_assets m JOIN entries e ON e.id=m.entry_id JOIN journals j ON j.id=e.journal_id WHERE m.state='deleting' OR ${EXPIRED_OR_DELETED}) OR EXISTS (SELECT 1 FROM entries WHERE deleted_at IS NOT NULL) OR EXISTS (SELECT 1 FROM journals WHERE deleted_at IS NOT NULL)) AS remaining`,
  )
    .bind(now)
    .first<number>("remaining");
  return { deleted, remaining: remaining === 1 };
}
