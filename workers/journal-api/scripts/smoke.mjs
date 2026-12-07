import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runtime, origin } from "../tests/helpers/runtime.ts";

const r = await runtime();
const results = [];
const passed = (name) => results.push({ name, status: "passed" });
try {
  const base = await r.mf.ready;
  assert(
    ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname),
    "Smoke must use isolated local runtime",
  );
  async function request(user, path, method = "GET", body, revision) {
    const headers = { Origin: origin, "CF-Connecting-IP": "192.0.2.60" };
    if (user) headers.Cookie = user.cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (revision) headers["If-Match"] = `"${revision}"`;
    return fetch(new URL(path, base), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  }
  const cookies = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  async function register(username) {
    const password = crypto.randomUUID() + crypto.randomUUID();
    const signup = await request(null, "/api/auth/sign-up/username", "POST", { username, password });
    assert.equal(signup.status, 200);
    const profile = (await signup.json()).user;
    const registration = { cookie: cookies(signup) };
    assert.equal((await request(registration, "/api/auth/sign-out", "POST", {})).status, 200);
    assert.equal((await request(registration, "/v1/me")).status, 401);
    const login = await request(null, "/api/auth/sign-in/username", "POST", { username, password });
    assert.equal(login.status, 200);
    await login.json();
    return { id: profile.id, username, cookie: cookies(login) };
  }
  const a = await register("smoke_owner"),
    b = await register("smoke_member"),
    c = await register("smoke_outsider");
  assert.equal((await request(null, "/v1/me")).status, 401);
  const me = await request(a, "/v1/me");
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, a.id);
  passed(
    "Real username signup, password login and logout; anonymous requests denied",
  );

  const personal = crypto.randomUUID(),
    shared = crypto.randomUUID(),
    entry = crypto.randomUUID();
  assert.equal(
    (
      await request(a, "/v1/journals", "POST", {
        id: personal,
        kind: "personal",
        title: "Private",
      })
    ).status,
    201,
  );
  assert.equal((await request(c, `/v1/journals/${personal}`)).status, 404);
  assert.equal(
    (
      await request(a, "/v1/journals", "POST", {
        id: shared,
        kind: "shared",
        title: "Together",
      })
    ).status,
    201,
  );
  const invitationResponse = await request(
    a,
    `/v1/journals/${shared}/invites`,
    "POST",
    { username: b.username },
  );
  assert.equal(invitationResponse.status, 201);
  const invitation = await invitationResponse.json();
  assert.equal(
    (
      await request(c, "/v1/invites/accept", "POST", {
        token: invitation.token,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request(b, "/v1/invites/accept", "POST", {
        token: invitation.token,
      })
    ).status,
    200,
  );
  passed("Personal isolation and username-targeted shared invitation");

  const document = {
    schemaVersion: 1,
    style: { paper: "sage", font: "serif" },
    blocks: [{ type: "paragraph", text: "A memorable afternoon" }],
  };
  const editable = {
    title: "Afternoon",
    entryDate: "2026-12-04",
    timezone: "Asia/Jakarta",
    document,
  };
  assert.equal(
    (
      await request(b, `/v1/journals/${shared}/entries`, "POST", {
        id: entry,
        ...editable,
      })
    ).status,
    201,
  );
  assert.equal((await request(a, `/v1/entries/${entry}`)).status, 404);
  const reservation = await request(
    b,
    `/v1/entries/${entry}/media`,
    "POST",
    {},
  );
  assert.equal(reservation.status, 201);
  const asset = await reservation.json();
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const upload = await fetch(new URL(`/v1/media/${asset.id}/content`, base), {
    method: "PUT",
    headers: { Origin: origin, Cookie: b.cookie, "Content-Type": "image/png" },
    body: png,
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(upload.status, 200);
  assert.equal((await request(a, `/v1/media/${asset.id}/content`)).status, 404);
  const withImage = {
    ...editable,
    document: {
      ...document,
      blocks: [
        ...document.blocks,
        { type: "image", assetId: asset.id, caption: "Our afternoon" },
      ],
    },
  };
  assert.equal(
    (await request(b, `/v1/entries/${entry}`, "PUT", withImage, 1)).status,
    200,
  );
  assert.equal(
    (await request(b, `/v1/entries/${entry}/publish`, "POST", undefined, 2))
      .status,
    200,
  );
  const picture = await request(a, `/v1/media/${asset.id}/content`);
  assert.equal(picture.status, 200);
  assert.match(picture.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), png);
  assert.equal((await request(c, `/v1/media/${asset.id}/content`)).status, 404);
  passed(
    "Author-private draft and real private R2 image become shared only after publication",
  );

  const search = await request(
    a,
    `/v1/journals/${shared}/entries/search`,
    "POST",
    { query: "memorable" },
  );
  assert.equal(search.status, 200);
  assert.deepEqual(
    (await search.json()).items.map((item) => item.id),
    [entry],
  );
  const timeline = await request(
    a,
    `/v1/journals/${shared}/entries?from=2026-12-04&to=2026-12-04`,
  );
  assert.equal(timeline.status, 200);
  assert.deepEqual(
    (await timeline.json()).items.map((item) => item.id),
    [entry],
  );
  const writes = await Promise.all(
    ["First edit", "Second edit"].map((title) =>
      request(b, `/v1/entries/${entry}`, "PUT", { ...withImage, title }, 3),
    ),
  );
  assert.deepEqual(
    writes.map((response) => response.status).sort(),
    [200, 412],
  );
  assert.equal(
    (await request(a, `/v1/entries/${entry}`, "PUT", withImage, 4)).status,
    403,
  );
  assert.equal(
    (
      await request(a, "/v1/me/preferences", "PATCH", {
        theme: "dark",
        palette: "sage",
      })
    ).status,
    200,
  );
  assert.deepEqual(
    (await (await request(b, `/v1/entries/${entry}`)).json()).document.style,
    document.style,
  );
  passed(
    "Authorized search/date recall, one concurrent write winner, author-only edits and independent viewer theme",
  );

  assert.equal(
    (await request(a, `/v1/journals/${shared}/members/${b.id}`, "DELETE"))
      .status,
    204,
  );
  assert.equal((await request(b, `/v1/entries/${entry}`)).status, 404);
  for (const method of ["GET", "HEAD"])
    assert.equal(
      (await request(b, `/v1/media/${asset.id}/content`, method)).status,
      404,
    );
  const revokedRange = await fetch(
    new URL(`/v1/media/${asset.id}/content`, base),
    {
      headers: { Origin: origin, Cookie: b.cookie, Range: "bytes=0-9" },
      signal: AbortSignal.timeout(10000),
    },
  );
  assert.equal(revokedRange.status, 404);
  assert.equal(
    (
      await request(b, "/v1/invites/accept", "POST", {
        token: invitation.token,
      })
    ).status,
    404,
  );
  assert.equal((await request(a, `/v1/entries/${entry}`)).status, 200);
  passed(
    "Member removal revokes entry, GET, HEAD and Range; consumed invite cannot restore membership",
  );

  const object = await r.db
    .prepare("SELECT object_key FROM media_assets WHERE id=?")
    .bind(asset.id)
    .first();
  assert.equal(
    (await request(a, `/v1/journals/${shared}`, "DELETE", undefined, 1)).status,
    204,
  );
  assert.equal((await request(a, `/v1/entries/${entry}`)).status, 404);
  assert.equal((await request(a, `/v1/media/${asset.id}/content`)).status, 404);
  const cron = await fetch(
    new URL("/cdn-cgi/handler/scheduled?format=json", base),
    { signal: AbortSignal.timeout(10000) },
  );
  assert.equal(cron.status, 200);
  assert.equal(
    await (await r.mf.getR2Bucket("MEDIA")).head(object.object_key),
    null,
  );
  assert.equal(
    await r.db
      .prepare("SELECT id FROM media_assets WHERE id=?")
      .bind(asset.id)
      .first(),
    null,
  );
  assert.equal(
    await r.db.prepare("SELECT id FROM entries WHERE id=?").bind(entry).first(),
    null,
  );
  assert.equal(
    await r.db
      .prepare("SELECT id FROM journals WHERE id=?")
      .bind(shared)
      .first(),
    null,
  );
  passed(
    "Book deletion hides immediately; actual scheduled handler purges R2 before D1 metadata",
  );

  assert.equal((await request(a, "/api/auth/sign-out", "POST", {})).status, 200);
  assert.equal((await request(a, "/v1/me")).status, 401);
  passed("Persisted session revocation takes effect on the next HTTP request");
  const report = {
    surface: "Actual TCP HTTP -> workerd -> Better Auth -> D1 + private R2",
    results,
  };
  if (process.env.BB_THREAD_STORAGE)
    await writeFile(
      join(process.env.BB_THREAD_STORAGE, "journal-smoke.json"),
      JSON.stringify(report, null, 2),
    );
  console.log(JSON.stringify(report));
} finally {
  await r.close();
}
