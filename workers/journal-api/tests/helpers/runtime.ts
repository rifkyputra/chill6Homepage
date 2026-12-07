import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { readFile, readdir } from "node:fs/promises";
import { createHmac, randomUUID } from "node:crypto";

export const secret = "isolated-test-secret-never-use-in-production-000000";
export const origin = "http://localhost:3001";
export interface TestUser {
  id: string;
  token: string;
  cookie: string;
  username: string;
  name: string;
}
export interface Runtime {
  mf: Miniflare;
  db: D1Database;
  user(name: string): Promise<TestUser>;
  request(
    path: string,
    cookie?: string,
    method?: string,
    body?: unknown,
    extra?: Record<string, string>,
  ): Promise<Response>;
  close(): Promise<void>;
}
export async function runtime(): Promise<Runtime> {
  const bundled = await build({
    entryPoints: ["src/index.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    conditions: ["workerd", "worker", "browser"],
    external: ["node:*", "cloudflare:*"],
  });
  const mf = new Miniflare({
    unsafeTriggerHandlers: true,
    modules: true,
    script: bundled.outputFiles[0].text,
    compatibilityDate: "2026-07-01",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    r2Buckets: ["MEDIA"],
    bindings: {
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: "http://localhost",
      ALLOWED_ORIGIN: origin,
    },
  });
  // Miniflare and Workers publish separate structural binding types.
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  for (const file of (await readdir("migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  async function user(name: string) {
    const id = randomUUID(),
      token = randomUUID(),
      now = Date.now();
    const username = `${name.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 20)}_${id.slice(0, 8)}`;
    await db
      .prepare(
        "INSERT INTO user (id,name,email,emailVerified,username,createdAt,updatedAt) VALUES (?,?,?,0,?,?,?)",
      )
      .bind(id, name, `${id}@journal.invalid`, username, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO session (id,token,userId,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?)",
      )
      .bind(randomUUID(), token, id, now + 86400000, now, now)
      .run();
    const signature = createHmac("sha256", secret)
      .update(token)
      .digest("base64");
    const cookie = `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
    return { id, token, cookie, username, name };
  }
  async function request(
    path: string,
    cookie?: string,
    method = "GET",
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    const headers: Record<string, string> = { Origin: origin, ...extra };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return (await mf.dispatchFetch(`http://localhost${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })) as unknown as Response;
  }
  return { mf, db, user, request, close: () => mf.dispose() };
}
