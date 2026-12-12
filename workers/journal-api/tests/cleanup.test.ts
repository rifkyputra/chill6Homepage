import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { runtime, type Runtime } from "./helpers/runtime";
import { cleanupMedia } from "../src/media/cleanup";
import { uploadMedia } from "../src/media/service";
import type { Env } from "../src/env";

const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=",
    "base64",
  ),
);
let rt: Runtime, bucket: R2Bucket;
beforeAll(async () => {
  rt = await runtime();
  bucket = (await rt.mf.getR2Bucket("MEDIA")) as unknown as R2Bucket;
}, 30000);
afterAll(async () => {
  await rt.close();
});
function env(media = bucket): Env {
  return {
    DB: rt.db,
    MEDIA: media,
    // Cleanup never touches rooms or the moment queue.
    ISLAND_ROOM: undefined as unknown as DurableObjectNamespace,
    MOMENT_PUSH: undefined as unknown as Env["MOMENT_PUSH"],
    BETTER_AUTH_SECRET: "",
    BETTER_AUTH_URL: "",
    ALLOWED_ORIGIN: "",
  };
}
async function fixture(state = "ready", expiresAt = Date.now() - 1000) {
  const author = await rt.user(randomUUID()),
    owner = await rt.user(randomUUID()),
    journalId = randomUUID(),
    entryId = randomUUID(),
    id = randomUUID(),
    key = `private/${randomUUID()}`,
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
      "INSERT INTO entries(id,journal_id,author_id,state,title,entry_date,timezone,document_json,content_text,revision,created_at,updated_at) VALUES (?,?,?,'draft','Day','2026-12-04','UTC',?,'',1,?,?)",
    )
    .bind(
      entryId,
      journalId,
      author.id,
      JSON.stringify({
        schemaVersion: 1,
        style: { paper: "plain", font: "sans" },
        blocks: [],
      }),
      now,
      now,
    )
    .run();
  await rt.db
    .prepare(
      "INSERT INTO media_assets(id,entry_id,uploader_id,object_key,state,mime,byte_size,created_at,expires_at,upload_started_at) VALUES (?,?,?,?,?,?,?,?,?,NULL)",
    )
    .bind(
      id,
      entryId,
      author.id,
      key,
      state,
      state === "ready" ? "image/png" : null,
      state === "ready" ? png.length : null,
      now - 86400001,
      expiresAt,
    )
    .run();
  if (state === "ready") await bucket.put(key, png);
  return { author, journalId, entryId, id, key };
}
async function reference(entryId: string, id: string) {
  await rt.db
    .prepare("UPDATE entries SET document_json=? WHERE id=?")
    .bind(
      JSON.stringify({
        schemaVersion: 1,
        style: { paper: "plain", font: "sans" },
        blocks: [{ type: "image", assetId: id, caption: "" }],
      }),
      entryId,
    )
    .run();
}
function faultBucket(options: {
  beforePut?: () => Promise<void>;
  afterPut?: () => Promise<void>;
  beforeDelete?: () => Promise<void>;
  afterDelete?: () => Promise<void>;
  failDelete?: boolean;
}): R2Bucket {
  return new Proxy(bucket, {
    get(target, property) {
      if (property === "put")
        return async (...args: Parameters<R2Bucket["put"]>) => {
          await options.beforePut?.();
          const result = await target.put(...args);
          await options.afterPut?.();
          return result;
        };
      if (property === "delete")
        return async (key: string | string[]) => {
          await options.beforeDelete?.();
          if (options.failDelete) throw new Error("Injected R2 delete outage");
          await target.delete(key);
          await options.afterDelete?.();
        };
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("durable bounded media cleanup", () => {
  it("preserves metadata across R2 delete failures and retries idempotently", async () => {
    const f = await fixture(),
      now = Date.now();
    await cleanupMedia(env(faultBucket({ failDelete: true })), now);
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("deleting");
    expect(await bucket.head(f.key)).not.toBeNull();
    await cleanupMedia(env(), now + 120000);
    expect(await bucket.head(f.key)).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(f.id)
        .first(),
    ).toBeNull();
  });

  it("does not delete a referenced live image even if its ready expiry has passed", async () => {
    const f = await fixture();
    await reference(f.entryId, f.id);
    await cleanupMedia(env(), Date.now());
    expect(await bucket.head(f.key)).not.toBeNull();
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("ready");
  });

  it("rejects an attachment once cleanup claims the asset, before deleting its bytes", async () => {
    const f = await fixture();
    let attempted = false;
    const intercepted = faultBucket({
      beforeDelete: async () => {
        if (attempted) return;
        attempted = true;
        const response = await rt.request(
          `/v1/entries/${f.entryId}`,
          f.author.cookie,
          "PUT",
          {
            title: "Day",
            entryDate: "2026-12-04",
            timezone: "UTC",
            document: {
              schemaVersion: 1,
              style: { paper: "plain", font: "sans" },
              blocks: [{ type: "image", assetId: f.id, caption: "" }],
            },
          },
          { "If-Match": '"1"' },
        );
        expect(response.status).toBe(400);
      },
    });
    await cleanupMedia(env(intercepted), Date.now());
    expect(attempted).toBe(true);
    expect(await bucket.head(f.key)).toBeNull();
  });

  it("tracks an ambiguous R2 put failure without exposing or reusing its key", async () => {
    const f = await fixture("uploading", Date.now() + 3600000);
    const ctx = {
      db: rt.db,
      actor: { userId: f.author.id, username: f.author.username },
      now: Date.now(),
    };
    const request = () =>
      new Request("http://localhost/upload", {
        method: "PUT",
        body: png,
        headers: { "Content-Type": "image/png" },
      });
    await expect(
      uploadMedia(
        ctx,
        f.id,
        request(),
        faultBucket({
          afterPut: async () => {
            throw new Error("Injected ambiguous R2 failure");
          },
        }),
      ),
    ).rejects.toThrow("Injected ambiguous R2 failure");
    expect(await bucket.head(f.key)).not.toBeNull();
    expect(
      (await rt.request(`/v1/media/${f.id}/content`, f.author.cookie)).status,
    ).toBe(404);
    await expect(
      uploadMedia(ctx, f.id, request(), bucket),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("deleting");
    await cleanupMedia(env(), Date.now());
    expect(await bucket.head(f.key)).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(f.id)
        .first(),
    ).toBeNull();
  });

  it("keeps a successful R2 write unreadable and tracked when the ready D1 commit fails", async () => {
    const f = await fixture("uploading", Date.now() + 3600000);
    await rt.db.exec(
      "CREATE TRIGGER fail_media_ready BEFORE UPDATE OF state ON media_assets WHEN NEW.state='ready' BEGIN SELECT RAISE(ABORT,'injected ready failure'); END;",
    );
    try {
      await expect(
        uploadMedia(
          {
            db: rt.db,
            actor: { userId: f.author.id, username: f.author.username },
            now: Date.now(),
          },
          f.id,
          new Request("http://localhost/upload", {
            method: "PUT",
            body: png,
            headers: { "Content-Type": "image/png" },
          }),
          bucket,
        ),
      ).rejects.toThrow();
    } finally {
      await rt.db.exec("DROP TRIGGER fail_media_ready;");
    }
    expect(
      (await rt.request(`/v1/media/${f.id}/content`, f.author.cookie)).status,
    ).toBe(404);
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("deleting");
    await cleanupMedia(env(), Date.now() + 120000);
    expect(await bucket.head(f.key)).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(f.id)
        .first(),
    ).toBeNull();
  });

  it("rechecks current membership after R2 put before marking ready", async () => {
    const f = await fixture("uploading", Date.now() + 3600000);
    const intercepted = faultBucket({
      afterPut: async () => {
        await rt.db
          .prepare(
            "DELETE FROM journal_members WHERE journal_id=? AND user_id=?",
          )
          .bind(f.journalId, f.author.id)
          .run();
      },
    });
    await expect(
      uploadMedia(
        {
          db: rt.db,
          actor: { userId: f.author.id, username: f.author.username },
          now: Date.now(),
        },
        f.id,
        new Request("http://localhost/upload", {
          method: "PUT",
          body: png,
          headers: { "Content-Type": "image/png" },
        }),
        intercepted,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("deleting");
    await cleanupMedia(env(), Date.now() + 120000);
    expect(await bucket.head(f.key)).toBeNull();
  });

  it("retains in-flight tombstones through cleanup and clears them only after put settles", async () => {
    const f = await fixture("uploading", Date.now() + 3600000);
    const intercepted = faultBucket({
      afterPut: async () => {
        await rt.db
          .prepare("UPDATE entries SET deleted_at=? WHERE id=?")
          .bind(Date.now(), f.entryId)
          .run();
        await cleanupMedia(env(), Date.now());
        expect(
          await rt.db
            .prepare("SELECT state FROM media_assets WHERE id=?")
            .bind(f.id)
            .first("state"),
        ).toBe("deleting");
        expect(
          await rt.db
            .prepare("SELECT id FROM entries WHERE id=?")
            .bind(f.entryId)
            .first(),
        ).not.toBeNull();
      },
    });
    await expect(
      uploadMedia(
        {
          db: rt.db,
          actor: { userId: f.author.id, username: f.author.username },
          now: Date.now(),
        },
        f.id,
        new Request("http://localhost/upload", {
          method: "PUT",
          body: png,
          headers: { "Content-Type": "image/png" },
        }),
        intercepted,
      ),
    ).rejects.toThrow();
    expect(
      await rt.db
        .prepare("SELECT upload_started_at FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("upload_started_at"),
    ).toBeNull();
    await cleanupMedia(env(), Date.now() + 120000);
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(f.id)
        .first(),
    ).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM entries WHERE id=?")
        .bind(f.entryId)
        .first(),
    ).toBeNull();
  });

  it("does not starve newer candidates behind retained interrupted-upload tombstones", async () => {
    const stuck = await fixture("uploading", 1),
      other = await fixture("uploading", 2),
      now = Date.now();
    await rt.db
      .prepare("UPDATE media_assets SET upload_started_at=1 WHERE id=?")
      .bind(stuck.id)
      .run();
    await cleanupMedia(env(), now, 1);
    await cleanupMedia(env(), now, 1);
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(stuck.id)
        .first("state"),
    ).toBe("deleting");
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(other.id)
        .first(),
    ).toBeNull();
    // This interrupted-upload marker deliberately survives; isolate it from later expiry tests.
    await rt.db
      .prepare("UPDATE media_assets SET upload_started_at=NULL WHERE id=?")
      .bind(stuck.id)
      .run();
    await cleanupMedia(env(), now + 120000);
  });

  it("purges objects before tombstoned entries and books, including member-authored content", async () => {
    const f = await fixture("ready", Date.now() + 86400000);
    await reference(f.entryId, f.id);
    await rt.db
      .prepare("UPDATE journals SET deleted_at=? WHERE id=?")
      .bind(Date.now(), f.journalId)
      .run();
    await cleanupMedia(env(faultBucket({ failDelete: true })), Date.now());
    expect(
      await rt.db
        .prepare("SELECT id FROM journals WHERE id=?")
        .bind(f.journalId)
        .first(),
    ).not.toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM entries WHERE id=?")
        .bind(f.entryId)
        .first(),
    ).not.toBeNull();
    await cleanupMedia(env(), Date.now() + 120000);
    expect(await bucket.head(f.key)).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM entries WHERE id=?")
        .bind(f.entryId)
        .first(),
    ).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM journals WHERE id=?")
        .bind(f.journalId)
        .first(),
    ).toBeNull();
  });

  it("retains metadata if a late put settles between object deletion and row removal", async () => {
    const f = await fixture("uploading", Date.now() + 3600000);
    let signalPut: () => void = () => {
      throw new Error("Put barrier not initialized");
    };
    let releasePut: () => void = () => {
      throw new Error("Put barrier not initialized");
    };
    const putStarted = new Promise<void>((resolve) => {
      signalPut = resolve;
    });
    const putAllowed = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    const writing = uploadMedia(
      {
        db: rt.db,
        actor: { userId: f.author.id, username: f.author.username },
        now: Date.now(),
      },
      f.id,
      new Request("http://localhost/upload", {
        method: "PUT",
        body: png,
        headers: { "Content-Type": "image/png" },
      }),
      faultBucket({
        beforePut: async () => {
          signalPut();
          await putAllowed;
        },
      }),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    await putStarted;
    await rt.db
      .prepare("UPDATE entries SET deleted_at=? WHERE id=?")
      .bind(Date.now(), f.entryId)
      .run();
    await cleanupMedia(
      env(
        faultBucket({
          afterDelete: async () => {
            releasePut();
            expect(await writing).toMatchObject({ status: 404 });
          },
        }),
      ),
      Date.now(),
    );
    expect(await bucket.head(f.key)).not.toBeNull();
    expect(
      await rt.db
        .prepare("SELECT state FROM media_assets WHERE id=?")
        .bind(f.id)
        .first("state"),
    ).toBe("deleting");
    await cleanupMedia(env(), Date.now() + 120000);
    expect(await bucket.head(f.key)).toBeNull();
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(f.id)
        .first(),
    ).toBeNull();
  });

  it("bounds each cleanup invocation to at most 100 objects even with a larger requested limit", async () => {
    const f = await fixture("uploading", 1);
    for (let index = 0; index < 100; index++) {
      await rt.db
        .prepare(
          "INSERT INTO media_assets(id,entry_id,uploader_id,object_key,state,created_at,expires_at) VALUES (?,?,?,?,'uploading',0,1)",
        )
        .bind(randomUUID(), f.entryId, f.author.id, `private/${randomUUID()}`)
        .run();
    }
    const result = await cleanupMedia(env(), Date.now(), 1000);
    expect(result.deleted).toBe(100);
    expect(result.remaining).toBe(true);
    expect(
      await rt.db
        .prepare("SELECT count(*) AS count FROM media_assets WHERE entry_id=?")
        .bind(f.entryId)
        .first("count"),
    ).toBe(1);
    await cleanupMedia(env(), Date.now());
  });
  it("waits for upload and ready expiry while preserving referenced images at any age", async () => {
    const now = Date.now(),
      pending = await fixture("uploading", now + 3600000),
      ready = await fixture("ready", now + 86400000);
    await cleanupMedia(env(), now + 3599999);
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(pending.id)
        .first(),
    ).not.toBeNull();
    expect(await bucket.head(ready.key)).not.toBeNull();
    await cleanupMedia(env(), now + 3600000);
    expect(
      await rt.db
        .prepare("SELECT id FROM media_assets WHERE id=?")
        .bind(pending.id)
        .first(),
    ).toBeNull();
    expect(await bucket.head(ready.key)).not.toBeNull();
    await cleanupMedia(env(), now + 86400000);
    expect(await bucket.head(ready.key)).toBeNull();
  });
});
