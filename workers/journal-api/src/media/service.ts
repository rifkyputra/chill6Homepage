import type { RequestContext } from "../env";
import { AppError, notFound } from "../http/errors";
import { readImage } from "./images";
import {
  abandonUpload,
  claimUpload,
  finishUpload,
  insertReservation,
  markUnusedDeleting,
  readableAsset,
  visibleAsset,
  visibleEntry,
} from "./store";

export interface MediaView {
  id: string;
  state: "ready";
  mime: string;
  byteSize: number;
}
export async function reserveMedia(
  ctx: RequestContext,
  entryId: string,
): Promise<{ id: string; expiresAt: number }> {
  const id = crypto.randomUUID(),
    expiresAt = ctx.now + 3600000;
  // IDs are API handles, not object keys or bearer capabilities.
  if (
    await insertReservation(
      ctx,
      entryId,
      id,
      `images/${crypto.randomUUID()}`,
      expiresAt,
    )
  )
    return { id, expiresAt };
  const entry = await visibleEntry(ctx, entryId);
  if (!entry) notFound();
  if (entry.author_id !== ctx.actor.userId)
    throw new AppError(
      "FORBIDDEN",
      403,
      "Only the entry author may add images.",
    );
  throw new AppError(
    "ASSET_LIMIT",
    409,
    "An entry can reserve at most 20 images.",
  );
}
export async function uploadMedia(
  ctx: RequestContext,
  id: string,
  request: Request,
  bucket: R2Bucket,
): Promise<MediaView> {
  // Claim before reading an expensive body: concurrent PUTs cannot overwrite each other.
  const asset = await claimUpload(ctx, id);
  if (!asset) {
    const visible = await visibleAsset(ctx, id);
    if (!visible) notFound();
    if (visible.author_id !== ctx.actor.userId)
      throw new AppError(
        "FORBIDDEN",
        403,
        "Only the entry author may upload images.",
      );
    throw new AppError(
      "ASSET_UNAVAILABLE",
      409,
      "The image slot is expired or already claimed.",
    );
  }
  try {
    const image = await readImage(request);
    const object = await bucket.put(asset.object_key, image.bytes, {
      httpMetadata: { contentType: image.mime, contentDisposition: "inline" },
    });
    if (!object) throw new Error("R2 did not persist the image");
    if (
      !(await finishUpload(
        ctx,
        id,
        ctx.now,
        image.mime,
        image.bytes.byteLength,
        Math.max(ctx.now, Date.now()),
      ))
    ) {
      const visible = await visibleAsset(ctx, id);
      if (!visible) notFound();
      throw new AppError(
        "ASSET_UNAVAILABLE",
        409,
        "The image slot is no longer available.",
      );
    }
    return {
      id,
      state: "ready",
      mime: image.mime,
      byteSize: image.bytes.byteLength,
    };
  } catch (error) {
    // The put may have succeeded despite an error. Never discard the row or reuse its
    // key; cleanup deletes it idempotently. If D1 is down, the original claim remains
    // durable, and cleanup retains its marker rather than risking an untracked put.
    await abandonUpload(ctx, id, ctx.now, Math.max(ctx.now, Date.now()));
    throw error;
  }
}
export async function deleteMedia(
  ctx: RequestContext,
  id: string,
): Promise<void> {
  if (await markUnusedDeleting(ctx, id)) return;
  const asset = await visibleAsset(ctx, id);
  if (!asset) notFound();
  if (asset.author_id !== ctx.actor.userId)
    throw new AppError(
      "FORBIDDEN",
      403,
      "Only the entry author may delete images.",
    );
  throw new AppError(
    "ASSET_IN_USE",
    409,
    "Remove the image from the entry before deleting it.",
  );
}
export async function readMedia(
  ctx: RequestContext,
  id: string,
  request: Request,
  bucket: R2Bucket,
): Promise<Response> {
  // Authorization precedes R2, Range parsing and every conditional/304 path.
  const asset = await readableAsset(ctx, id);
  if (!asset) notFound();
  const object = await bucket.head(asset.object_key);
  if (
    !object ||
    !asset.mime ||
    asset.byte_size === null ||
    object.size !== asset.byte_size
  )
    notFound();
  const headers = new Headers({
    "Content-Type": asset.mime,
    "Content-Length": String(object.size),
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    ETag: object.httpEtag,
    "Last-Modified": object.uploaded.toUTCString(),
  });
  const modified = Math.floor(object.uploaded.getTime() / 1000) * 1000;
  const ifMatch = request.headers.get("If-Match");
  if (
    ifMatch &&
    ifMatch !== "*" &&
    !ifMatch.split(",").some((tag) => tag.trim() === object.httpEtag)
  ) {
    headers.set("Content-Length", "0");
    return new Response(null, { status: 412, headers });
  }
  const unmodifiedSince = request.headers.get("If-Unmodified-Since");
  if (!ifMatch && unmodifiedSince && modified > Date.parse(unmodifiedSince)) {
    headers.set("Content-Length", "0");
    return new Response(null, { status: 412, headers });
  }
  const noneMatch = request.headers.get("If-None-Match");
  const modifiedSince = request.headers.get("If-Modified-Since");
  if (
    (noneMatch &&
      (noneMatch.trim() === "*" ||
        noneMatch
          .split(",")
          .some(
            (tag) => tag.trim().replace(/^W\//, "") === object.httpEtag,
          ))) ||
    (!noneMatch && modifiedSince && modified <= Date.parse(modifiedSince))
  ) {
    headers.delete("Content-Length");
    return new Response(null, { status: 304, headers });
  }
  let rangeHeader = request.headers.get("Range");
  const ifRange = request.headers.get("If-Range");
  if (
    ifRange &&
    ifRange !== object.httpEtag &&
    (!Number.isFinite(Date.parse(ifRange)) || modified > Date.parse(ifRange))
  )
    rangeHeader = null;
  let offset = 0,
    length = object.size;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    let valid = !!match && !!(match[1] || match[2]);
    if (valid && match) {
      if (!match[1]) {
        const suffix = Number(match[2]);
        valid = Number.isSafeInteger(suffix) && suffix > 0;
        offset = Math.max(0, object.size - suffix);
        length = object.size - offset;
      } else {
        offset = Number(match[1]);
        const end = match[2] ? Number(match[2]) : object.size - 1;
        valid =
          Number.isSafeInteger(offset) &&
          Number.isSafeInteger(end) &&
          offset < object.size &&
          end >= offset;
        length = Math.min(end, object.size - 1) - offset + 1;
      }
    }
    if (!valid) {
      headers.set("Content-Range", `bytes */${object.size}`);
      headers.set("Content-Length", "0");
      return new Response(null, { status: 416, headers });
    }
    headers.set(
      "Content-Range",
      `bytes ${offset}-${offset + length - 1}/${object.size}`,
    );
    headers.set("Content-Length", String(length));
  }
  const status = rangeHeader ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });
  const content = await bucket.get(
    asset.object_key,
    rangeHeader ? { range: { offset, length } } : undefined,
  );
  if (!content || !("body" in content)) notFound();
  return new Response(content.body, { status, headers });
}
