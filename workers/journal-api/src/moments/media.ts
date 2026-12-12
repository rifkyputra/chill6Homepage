import type { RequestContext } from "../env";
import { MOMENT_ACCESS } from "../db/access";
import { AppError, notFound } from "../http/errors";
import { readImage } from "../media/images";
import { MOMENT_LIFE_MS } from "./types";
import { requireMomentRead } from "./service";

interface Photo {
  object_key: string;
  mime: string | null;
  byte_size: number | null;
}

export async function reservePhoto(ctx: RequestContext): Promise<{ id: string; expiresAt: number }> {
  const id = crypto.randomUUID();
  const expiresAt = ctx.now + MOMENT_LIFE_MS;
  await ctx.db.prepare(
    "INSERT INTO moment_media (id,owner_id,object_key,state,created_at,expires_at) VALUES (?,?,?,'uploading',?,?)",
  ).bind(id, ctx.actor.userId, `moments/${ctx.actor.userId}/${id}`, ctx.now, expiresAt).run();
  return { id, expiresAt };
}

export async function uploadPhoto(ctx: RequestContext, id: string, request: Request, bucket: R2Bucket) {
  // Claim before consuming bytes; an immutable ready photo cannot be overwritten.
  const photo = await ctx.db.prepare(
    `UPDATE moment_media SET upload_started_at=? WHERE id=? AND owner_id=?
     AND state='uploading' AND upload_started_at IS NULL AND expires_at>?
     RETURNING object_key`,
  ).bind(ctx.now, id, ctx.actor.userId, ctx.now).first<{ object_key: string }>();
  if (!photo) {
    const own = await ctx.db.prepare("SELECT id FROM moment_media WHERE id=? AND owner_id=?")
      .bind(id, ctx.actor.userId).first();
    if (!own) notFound();
    throw new AppError("MEDIA_NOT_READY", 409, "Foto tidak tersedia untuk diunggah.");
  }
  let putStarted = false;
  try {
    // Shared parser enforces MAX_IMAGE_BYTES, signatures and Content-Type.
    const image = await readImage(request);
    putStarted = true;
    const object = await bucket.put(photo.object_key, image.bytes, {
      httpMetadata: { contentType: image.mime, contentDisposition: "inline" },
    });
    if (!object) throw new Error("R2 did not persist the moment photo");
    const ready = await ctx.db.prepare(
      `UPDATE moment_media SET state='ready',mime=?,byte_size=?,upload_started_at=NULL
       WHERE id=? AND owner_id=? AND state='uploading' AND upload_started_at=? AND expires_at>?
       RETURNING id`,
    ).bind(image.mime, image.bytes.byteLength, id, ctx.actor.userId, ctx.now, Math.max(ctx.now, Date.now())).first();
    if (!ready) throw new AppError("MEDIA_NOT_READY", 409, "Foto belum siap.");
    return { id, state: "ready" as const, mime: image.mime, byteSize: image.bytes.byteLength };
  } catch (error) {
    // Do not release the claim until a possibly persisted object is removed.
    if (putStarted) await bucket.delete(photo.object_key);
    await ctx.db.prepare(
      "UPDATE moment_media SET upload_started_at=NULL WHERE id=? AND owner_id=? AND state='uploading' AND upload_started_at=?",
    ).bind(id, ctx.actor.userId, ctx.now).run();
    throw error;
  }
}

export async function readPhoto(ctx: RequestContext, id: string, request: Request, bucket: R2Bucket): Promise<Response> {
  // Resolve only ownership before the preliminary access/error classification.
  const owner = await ctx.db.prepare(
    "SELECT owner_id FROM moment_media WHERE id=? AND state='ready' AND expires_at>?",
  ).bind(id, ctx.now).first<{ owner_id: string }>();
  if (!owner) notFound();
  await requireMomentRead(ctx, owner.owner_id);
  // Final metadata selection rechecks access atomically, before touching R2.
  const photo = await ctx.db.prepare(
    `SELECT m.object_key,m.mime,m.byte_size FROM moment_media m
     WHERE m.id=? AND m.state='ready' AND m.expires_at>? AND ${MOMENT_ACCESS}
     AND (m.owner_id=? OR EXISTS (SELECT 1 FROM moments living
       WHERE living.media_id=m.id AND living.owner_id=m.owner_id AND living.expires_at>?))`,
  ).bind(id, ctx.now, ctx.actor.userId, ctx.actor.userId, ctx.actor.userId, ctx.now,
    ctx.actor.userId, ctx.now).first<Photo>();
  if (!photo) {
    await requireMomentRead(ctx, owner.owner_id);
    notFound();
  }
  if (!photo.mime || photo.byte_size === null) notFound();
  let body: ReadableStream | null = null;
  if (request.method === "HEAD") {
    const object = await bucket.head(photo.object_key);
    if (!object || object.size !== photo.byte_size) notFound();
  } else {
    const object = await bucket.get(photo.object_key);
    if (!object || object.size !== photo.byte_size) notFound();
    body = object.body;
  }
  const headers = new Headers({
    "Content-Type": photo.mime,
    "Content-Length": String(photo.byte_size),
    "Content-Disposition": "inline",
  });
  return new Response(body, { headers });
}
