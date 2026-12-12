import type { Env } from "../env";

export async function cleanupMoments(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    // A later replacement's reservation may outlive its moment. Retire that photo
    // too, unless another living moment still references it. Keep its key for retry.
    env.DB.prepare(
      `UPDATE moment_media SET expires_at=min(expires_at,?) WHERE id IN
       (SELECT media_id FROM moments WHERE expires_at<=? ORDER BY expires_at,id LIMIT 100)
       AND NOT EXISTS (SELECT 1 FROM moments m WHERE m.media_id=moment_media.id AND m.expires_at>?)`,
    ).bind(now, now, now),
    env.DB.prepare(
      "DELETE FROM moments WHERE id IN (SELECT id FROM moments WHERE expires_at<=? ORDER BY expires_at,id LIMIT 100)",
    ).bind(now),
  ]);
  const { results } = await env.DB.prepare(
    `SELECT id,object_key,upload_started_at FROM moment_media WHERE expires_at<=?
     AND NOT EXISTS (SELECT 1 FROM moments m WHERE m.media_id=moment_media.id AND m.expires_at>?)
     ORDER BY expires_at,id LIMIT 100`,
  ).bind(now, now).all<{ id: string; object_key: string; upload_started_at: number | null }>();
  for (const photo of results) {
    try {
      await env.MEDIA.delete(photo.object_key);
    } catch {
      continue; // Retain expired metadata so a later schedule retries the R2 delete.
    }
    // A writer may still be in flight; never lose tracking of a possible late PUT.
    if (photo.upload_started_at !== null) continue;
    await env.DB.prepare(
      `DELETE FROM moment_media WHERE id=? AND expires_at<=? AND upload_started_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM moments m WHERE m.media_id=moment_media.id AND m.expires_at>?)`,
    ).bind(photo.id, now, now).run();
  }
}
