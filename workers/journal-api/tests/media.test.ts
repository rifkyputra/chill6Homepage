import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  runtime,
  origin,
  type Runtime,
  type TestUser,
} from "./helpers/runtime";
import { reserveMedia, uploadMedia } from "../src/media/service";
import type { RequestContext } from "../src/env";
import { readImage } from "../src/media/images";

const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=",
    "base64",
  ),
);
// Genuine 2x2 images encoded with ffmpeg, not signature-only synthetic files.
const jpeg = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjExLjEwMAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABLAAEBAAAAAAAAAAAAAAAAAAAABgEBAAAAAAAAAAAAAAAAAAAABhABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAIAAgMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsAUCX/2Q==",
    "base64",
  ),
);
const webp = Uint8Array.from(
  Buffer.from(
    "UklGRjgAAABXRUJQVlA4ICwAAADQAQCdASoCAAIAAgA0JaACdLoB+AADsAD+8Oj3/yC5YXXI1/5sCua5+agAAA==",
    "base64",
  ),
);
const document = {
  schemaVersion: 1,
  style: { paper: "plain", font: "sans" },
  blocks: [{ type: "paragraph", text: "A memory" }],
};
let rt: Runtime;
beforeAll(async () => {
  rt = await runtime();
}, 30000);
afterAll(async () => {
  await rt.close();
});

async function fixture() {
  const owner = await rt.user(randomUUID()),
    author = await rt.user(randomUUID()),
    outsider = await rt.user(randomUUID());
  const journalId = randomUUID(),
    entryId = randomUUID(),
    now = Date.now();
  await rt.db
    .prepare(
      "INSERT INTO journals(id,kind,owner_id,title,revision,created_at,updated_at) VALUES (?,'shared',?,'Album',1,?,?)",
    )
    .bind(journalId, owner.id, now, now)
    .run();
  await rt.db
    .prepare(
      "INSERT INTO journal_members(journal_id,user_id,joined_at) VALUES (?,?,?)",
    )
    .bind(journalId, author.id, now)
    .run();
  await rt.db
    .prepare(
      "INSERT INTO entries(id,journal_id,author_id,state,title,entry_date,timezone,document_json,content_text,revision,created_at,updated_at) VALUES (?,?,?,'draft','Day','2026-12-04','Asia/Jakarta',?,'A memory',1,?,?)",
    )
    .bind(entryId, journalId, author.id, JSON.stringify(document), now, now)
    .run();
  return { owner, author, outsider, journalId, entryId };
}
async function reserve(entryId: string, user: TestUser) {
  const response = await rt.request(
    `/v1/entries/${entryId}/media`,
    user.cookie,
    "POST",
    {},
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { id: string; expiresAt: number };
  expect(Object.keys(body).sort()).toEqual(["expiresAt", "id"]);
  return body.id;
}
async function upload(
  id: string,
  user: TestUser,
  bytes: Uint8Array = png,
  type = "image/png",
) {
  return rt.mf.dispatchFetch(`http://localhost/v1/media/${id}/content`, {
    method: "PUT",
    headers: { Origin: origin, Cookie: user.cookie, "Content-Type": type },
    body: bytes,
  });
}
async function attach(entryId: string, id: string, user: TestUser) {
  return rt.request(
    `/v1/entries/${entryId}`,
    user.cookie,
    "PUT",
    {
      title: "Day",
      entryDate: "2026-12-04",
      timezone: "Asia/Jakarta",
      document: {
        ...document,
        blocks: [
          ...document.blocks,
          { type: "image", assetId: id, caption: "" },
        ],
      },
    },
    { "If-Match": '"1"' },
  );
}

describe("private media boundary", () => {
  it("keeps draft photos and unreferenced published previews author-only", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author);
    expect((await upload(id, f.owner)).status).toBe(404);
    expect((await upload(id, f.outsider)).status).toBe(404);
    expect((await upload(id, f.author)).status).toBe(200);
    for (const cookie of [undefined, f.owner.cookie, f.outsider.cookie]) {
      expect((await rt.request(`/v1/media/${id}/content`, cookie)).status).toBe(
        cookie ? 404 : 401,
      );
    }
    expect(
      (await rt.request(`/v1/media/${id}/content`, f.author.cookie)).status,
    ).toBe(200);
    await rt.db
      .prepare("UPDATE entries SET state='published',published_at=? WHERE id=?")
      .bind(Date.now(), f.entryId)
      .run();
    expect(
      (await rt.request(`/v1/media/${id}/content`, f.owner.cookie)).status,
    ).toBe(404);
    expect((await attach(f.entryId, id, f.author)).status).toBe(200);
    const response = await rt.request(
      `/v1/media/${id}/content`,
      f.owner.cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    expect(
      (await rt.request(`/v1/media/${id}`, f.author.cookie, "DELETE")).status,
    ).toBe(409);
  });

  it("applies current membership before GET HEAD range and conditional reads", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author);
    expect((await upload(id, f.author)).status).toBe(200);
    expect((await attach(f.entryId, id, f.author)).status).toBe(200);
    await rt.db
      .prepare("UPDATE entries SET state='published',published_at=? WHERE id=?")
      .bind(Date.now(), f.entryId)
      .run();
    const full = await rt.request(`/v1/media/${id}/content`, f.author.cookie);
    const etag = full.headers.get("ETag")!;
    const partial = await rt.request(
      `/v1/media/${id}/content`,
      f.author.cookie,
      "GET",
      undefined,
      { Range: "bytes=1-4" },
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe(
      `bytes 1-4/${png.byteLength}`,
    );
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(
      png.slice(1, 5),
    );
    const head = await rt.request(
      `/v1/media/${id}/content`,
      f.author.cookie,
      "HEAD",
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(String(png.byteLength));
    expect(await head.text()).toBe("");
    expect(
      (
        await rt.request(
          `/v1/media/${id}/content`,
          f.author.cookie,
          "GET",
          undefined,
          { "If-None-Match": etag },
        )
      ).status,
    ).toBe(304);
    await rt.db
      .prepare("DELETE FROM journal_members WHERE journal_id=? AND user_id=?")
      .bind(f.journalId, f.author.id)
      .run();
    for (const method of ["GET", "HEAD"]) {
      for (const headers of [
        {},
        { Range: "bytes=0-3" },
        { "If-None-Match": etag },
      ] as Record<string, string>[]) {
        expect(
          (
            await rt.request(
              `/v1/media/${id}/content`,
              f.author.cookie,
              method,
              undefined,
              headers,
            )
          ).status,
        ).toBe(404);
      }
    }
    expect(
      (
        await rt.request(
          `/v1/entries/${f.entryId}/media`,
          f.author.cookie,
          "POST",
          {},
        )
      ).status,
    ).toBe(404);
    expect(
      (await rt.request(`/v1/media/${id}`, f.author.cookie, "DELETE")).status,
    ).toBe(404);
  });

  it("honors suffix and open ranges, rejects invalid/multiple ranges after authorization", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author);
    expect((await upload(id, f.author)).status).toBe(200);
    for (const [range, start, end] of [
      ["bytes=-4", png.length - 4, png.length],
      ["bytes=4-", 4, png.length],
      ["bytes=0-99999", 0, png.length],
    ] as const) {
      const response = await rt.request(
        `/v1/media/${id}/content`,
        f.author.cookie,
        "GET",
        undefined,
        { Range: range },
      );
      expect(response.status).toBe(206);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(
        png.slice(start, end),
      );
    }
    for (const range of [
      "bytes=0-1,3-4",
      "bytes=999-",
      "bytes=-0",
      "bytes=4-1",
      "invalid",
    ]) {
      const response = await rt.request(
        `/v1/media/${id}/content`,
        f.author.cookie,
        "GET",
        undefined,
        { Range: range },
      );
      expect(response.status).toBe(416);
      expect(response.headers.get("Content-Range")).toBe(
        `bytes */${png.length}`,
      );
      expect(
        (
          await rt.request(
            `/v1/media/${id}/content`,
            f.outsider.cookie,
            "GET",
            undefined,
            { Range: range },
          )
        ).status,
      ).toBe(404);
    }
    const response = await rt.request(
      `/v1/media/${id}/content`,
      f.author.cookie,
      "GET",
      undefined,
      { Range: "bytes=0-3", "If-Range": '"different"' },
    );
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
  });

  it("rejects foreign-entry and not-ready references in the entry mutation", async () => {
    const f = await fixture(),
      other = await fixture(),
      id = await reserve(f.entryId, f.author);
    expect((await attach(f.entryId, id, f.author)).status).toBe(400);
    expect((await upload(id, f.author)).status).toBe(200);
    expect((await attach(other.entryId, id, other.author)).status).toBe(400);
    await rt.db
      .prepare("UPDATE media_assets SET state='deleting' WHERE id=?")
      .bind(id)
      .run();
    expect((await attach(f.entryId, id, f.author)).status).toBe(400);
  });

  it("reserves at most twenty slots atomically across concurrent calls", async () => {
    const f = await fixture();
    // Exercise the SQL guard directly, so the separate hourly HTTP cap cannot mask it.
    const ctx: RequestContext = {
      db: rt.db,
      actor: { userId: f.author.id, username: f.author.username },
      now: Date.now(),
    };
    const responses = await Promise.allSettled(
      Array.from({ length: 21 }, () => reserveMedia(ctx, f.entryId)),
    );
    expect(responses.filter((r) => r.status === "fulfilled")).toHaveLength(20);
    const rejected = responses.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ status: 409 });
    expect(
      await rt.db
        .prepare("SELECT count(*) AS count FROM media_assets WHERE entry_id=?")
        .bind(f.entryId)
        .first("count"),
    ).toBe(20);
  });

  it("allows one concurrent uploader and never overwrites a ready object", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author);
    const responses = await Promise.all([
      upload(id, f.author),
      upload(id, f.author),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await upload(id, f.author, new Uint8Array([1, 2, 3]))).status).toBe(
      409,
    );
    const response = await rt.request(
      `/v1/media/${id}/content`,
      f.author.cookie,
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
  });

  it("rejects spoofed images, truncated containers, invalid dimensions and MIME mismatches", async () => {
    const f = await fixture();
    const zeroDimension = png.slice();
    zeroDimension.fill(0, 16, 20);
    for (const [bytes, mime] of [
      [new TextEncoder().encode("<svg/>"), "image/png"],
      [png.slice(0, 24), "image/png"],
      [zeroDimension, "image/png"],
      [png, "image/jpeg"],
    ] as const) {
      const id = await reserve(f.entryId, f.author);
      expect((await upload(id, f.author, bytes, mime)).status).toBe(400);
      expect(
        (await rt.request(`/v1/media/${id}/content`, f.author.cookie)).status,
      ).toBe(404);
    }
  });

  it("accepts genuine JPEG and WebP while rejecting truncated versions of both", async () => {
    const f = await fixture();
    for (const [bytes, mime] of [
      [jpeg, "image/jpeg"],
      [webp, "image/webp"],
    ] as const) {
      const id = await reserve(f.entryId, f.author);
      const uploaded = await upload(id, f.author, bytes, mime);
      expect(uploaded.status).toBe(200);
      expect(await uploaded.json()).toEqual({
        id,
        state: "ready",
        mime,
        byteSize: bytes.length,
      });
      const response = await rt.request(
        `/v1/media/${id}/content`,
        f.author.cookie,
      );
      expect(response.headers.get("Content-Type")).toBe(mime);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
      const truncatedId = await reserve(f.entryId, f.author);
      expect(
        (await upload(truncatedId, f.author, bytes.slice(0, -2), mime)).status,
      ).toBe(400);
    }
  });

  it("expires unused upload claims after one hour and ready previews after twenty-four hours", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author),
      before = Date.now();
    expect((await upload(id, f.author)).status).toBe(200);
    const ready = await rt.db
      .prepare("SELECT expires_at FROM media_assets WHERE id=?")
      .bind(id)
      .first<{ expires_at: number }>();
    expect(ready!.expires_at).toBeGreaterThanOrEqual(before + 86400000);
    expect(ready!.expires_at).toBeLessThanOrEqual(Date.now() + 86400000);
    const expired = await reserve(f.entryId, f.author);
    await rt.db
      .prepare("UPDATE media_assets SET expires_at=? WHERE id=?")
      .bind(Date.now() - 1, expired)
      .run();
    expect((await upload(expired, f.author)).status).toBe(409);
    expect(
      (await rt.request(`/v1/media/${id}`, f.author.cookie, "DELETE")).status,
    ).toBe(204);
    expect(
      (await rt.request(`/v1/media/${id}`, f.author.cookie, "DELETE")).status,
    ).toBe(204);
    expect(
      (await rt.request(`/v1/media/${id}/content`, f.author.cookie)).status,
    ).toBe(404);
  });

  it("bounds a body without Content-Length while it is read", async () => {
    const f = await fixture(),
      id = await reserve(f.entryId, f.author);
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
        if (++chunks === 11) controller.close();
      },
    });
    const bucket = (await rt.mf.getR2Bucket("MEDIA")) as unknown as R2Bucket;
    const ctx: RequestContext = {
      db: rt.db,
      actor: { userId: f.author.id, username: f.author.username },
      now: Date.now(),
    };
    await expect(
      uploadMedia(
        ctx,
        id,
        new Request("http://localhost/upload", {
          method: "PUT",
          body,
          duplex: "half",
          headers: { "Content-Type": "image/png" },
        } as RequestInit),
        bucket,
      ),
    ).rejects.toMatchObject({ status: 413 });
    expect(
      (await rt.request(`/v1/media/${id}/content`, f.author.cookie)).status,
    ).toBe(404);
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(id)
        .first("state"),
    ).toBe("deleting");
  });
});

it("rejects inaccurate declared image lengths on either side of the boundary", async () => {
  for (const length of [png.byteLength - 1, png.byteLength + 1]) {
    const request = new Request("http://localhost/image", {
      method: "PUT",
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(length),
      },
      body: png,
    });
    await expect(readImage(request)).rejects.toMatchObject({
      code: "INVALID_INPUT",
      status: 400,
    });
  }
});

it("reserves a slot without requiring a synthetic JSON body", async () => {
  const f = await fixture();
  const response = await rt.request(
    `/v1/entries/${f.entryId}/media`,
    f.author.cookie,
    "POST",
  );
  expect(response.status).toBe(201);
  const body = await response.json<{ id: string }>();
  expect(
    await rt.db
      .prepare("SELECT entry_id,state FROM media_assets WHERE id=?")
      .bind(body.id)
      .first(),
  ).toEqual({ entry_id: f.entryId, state: "uploading" });
});
