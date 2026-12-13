import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { readFile, readdir } from "node:fs/promises";
import { createHmac, randomUUID } from "node:crypto";
import { join } from "node:path";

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
export interface RuntimeOptions {
  /** Replaces shared/lounge-rules.json in the bundle, to exercise registry-driven effects. */
  loungeRules?: unknown;
  origin?: string;
  authUrl?: string;
  host?: string;
  port?: number;
  /** Persists D1, R2 and Durable Objects under this directory instead of memory. */
  persistRoot?: string;
  /** Synthetic environment values for isolated handler tests and local smoke runs. */
  bindings?: Record<string, string>;
  /** Stops before later migrations so upgrade tests can seed a real legacy database. */
  migrationsThrough?: string;
}
export async function runtime(options: RuntimeOptions = {}): Promise<Runtime> {
  const rules = options.loungeRules;
  const bundled = await build({
    entryPoints: ["src/index.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    conditions: ["workerd", "worker", "browser"],
    external: ["node:*", "cloudflare:*"],
    plugins: rules
      ? [
          {
            name: "lounge-rules",
            setup(plugin) {
              plugin.onLoad({ filter: /lounge-rules\.json$/ }, () => ({
                contents: JSON.stringify(rules),
                loader: "json",
              }));
            },
          },
        ]
      : [],
  });
  const root = options.persistRoot;
  const mf = new Miniflare({
    unsafeTriggerHandlers: true,
    modules: true,
    script: bundled.outputFiles[0].text,
    compatibilityDate: "2026-07-01",
    compatibilityFlags: ["nodejs_compat"],
    host: options.host,
    port: options.port,
    d1Databases: ["DB"],
    r2Buckets: ["MEDIA"],
    durableObjects: { ISLAND_ROOM: { className: "IslandRoom", useSQLite: true } },
    ...(root && {
      d1Persist: join(root, "d1"),
      r2Persist: join(root, "r2"),
      durableObjectsPersist: join(root, "do"),
    }),
    bindings: {
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: options.authUrl ?? "http://localhost",
      ALLOWED_ORIGIN: options.origin ?? origin,
      PUSH_SINK: "1",
      ...options.bindings,
    },
  });
  // Miniflare and Workers publish separate structural binding types.
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  for (const file of (await readdir("migrations"))
    .filter((f) => f.endsWith(".sql") && (!options.migrationsThrough || f <= options.migrationsThrough))
    .sort())
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  await db.exec("CREATE TABLE IF NOT EXISTS moment_push_sink(body TEXT NOT NULL)");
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
