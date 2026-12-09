import type { RequestContext } from "../env";
import { AppError, invalid, notFound } from "../http/errors";
import { readBytes, readStream } from "../http/input";
import * as store from "./store";

const MAX_GUESTS = 50;
const MAX_COMPRESSED = 1024 * 1024;
const MAX_INFLATED = 6 * 1024 * 1024;
// Private R2 key; never returned to clients.
const islandKey = (ownerId: string) => `lounge/islands/${ownerId}.json.gz`;

export async function addGuest(
  ctx: RequestContext,
  username: string,
): Promise<{ guest: store.GuestView; created: boolean }> {
  const addedAt = await store.insertGuest(ctx, username, MAX_GUESTS);
  if (addedAt !== null) return { guest: { username, addedAt }, created: true };
  const candidate = await store.findGuestCandidate(ctx, username);
  if (!candidate)
    throw new AppError("USER_NOT_FOUND", 404, "Pengguna tidak ditemukan.");
  if (candidate.id === ctx.actor.userId)
    invalid("Kamu tidak bisa menambahkan dirimu sendiri.");
  if (candidate.added_at !== null)
    return { guest: { username, addedAt: candidate.added_at }, created: false };
  throw new AppError(
    "GUEST_LIMIT",
    409,
    `Tamu paling banyak ${MAX_GUESTS} orang.`,
  );
}

export async function removeGuest(
  ctx: RequestContext,
  username: string,
  rooms: DurableObjectNamespace,
): Promise<void> {
  const guestId = await store.deleteGuest(ctx, username);
  // Sent even for a repeated removal, so a retry after a failed disconnect still disconnects.
  if (guestId && guestId !== ctx.actor.userId) {
    const response = await rooms
      .get(rooms.idFromName(ctx.actor.userId))
      .fetch("https://island-room/kick", {
        method: "POST",
        body: JSON.stringify({ userId: guestId }),
      });
    if (!response.ok) throw new Error("Room disconnect failed");
  }
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  try {
    return await readStream(stream, MAX_INFLATED);
  } catch (error) {
    if (error instanceof AppError) throw error;
    invalid("Berkas pulau harus gzip yang valid.");
  }
}

export async function uploadIsland(
  ctx: RequestContext,
  request: Request,
  bucket: R2Bucket,
): Promise<{ updatedAt: number; byteSize: number }> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/gzip"
  )
    invalid("Content-Type harus application/gzip.");
  const bytes = await readBytes(request, MAX_COMPRESSED);
  if (bytes.byteLength < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b)
    invalid("Berkas pulau harus gzip yang valid.");
  const inflated = await inflate(bytes);
  let config: unknown;
  try {
    config = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(inflated),
    );
  } catch {
    invalid("Konfigurasi pulau bukan JSON yang valid.");
  }
  // The server only checks the envelope; browsers validate the scene with validateConfig.
  if (
    typeof config !== "object" ||
    config === null ||
    (config as { format?: unknown }).format !== "chill6.lounge"
  )
    invalid("Format konfigurasi pulau tidak dikenali.");
  await bucket.put(islandKey(ctx.actor.userId), bytes, {
    httpMetadata: { contentType: "application/gzip" },
  });
  return {
    updatedAt: await store.upsertIsland(ctx, bytes.byteLength),
    byteSize: bytes.byteLength,
  };
}

export async function readIsland(
  ctx: RequestContext,
  owner: string,
  bucket: R2Bucket,
): Promise<Response> {
  const visible = await store.visibleOwner(ctx, owner);
  if (!visible?.island) notFound();
  const object = await bucket.get(islandKey(visible.id));
  if (!object) notFound();
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Length": String(object.size),
    },
  });
}

export interface SeatIdentity {
  id: string;
  username: string;
  role: "owner" | "guest";
  ownerId: string;
  owner: string;
}

/** Forwards an authorized upgrade to the owner's room; the room trusts only these fields. */
export async function openRoom(
  ctx: RequestContext,
  owner: string,
  rooms: DurableObjectNamespace,
): Promise<Response> {
  const visible = await store.visibleOwner(ctx, owner);
  if (!visible) notFound();
  const seat: SeatIdentity = {
    id: ctx.actor.userId,
    username: ctx.actor.username,
    role: visible.id === ctx.actor.userId ? "owner" : "guest",
    ownerId: visible.id,
    owner,
  };
  return rooms.get(rooms.idFromName(visible.id)).fetch(
    "https://island-room/connect",
    { headers: { Upgrade: "websocket", "X-Lounge-Seat": JSON.stringify(seat) } },
  );
}
